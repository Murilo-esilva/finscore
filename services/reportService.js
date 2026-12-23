import { exigirSupabase } from "../src/core/supabase/client.js";
import { hojeISO, adicionarDiasISO, formatarDataISO } from "../js/modules/utils.js";
import { listarContas } from "./accountService.js";
import { listarCategorias } from "./categoryService.js";
import { calcularResumoLiquido } from "./expenseService.js";
import { garantirRecorrenciasMaterializadas } from "./recurrenceSync.js";

function mesChave(isoDate) {
  return String(isoDate || "").slice(0, 7);
}

function rotuloMes(yyyyMm) {
  const [ano, mes] = String(yyyyMm).split("-").map(Number);
  const nomes = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  return `${nomes[(mes || 1) - 1]}/${String(ano || 0).slice(-2)}`;
}

function gerarMesesAtras(qtd) {
  const hoje = new Date();
  const meses = [];
  for (let i = qtd - 1; i >= 0; i -= 1) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
    const chave = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    meses.push({ chave, rotulo: rotuloMes(chave), receitasCents: 0, despesasCents: 0, resultadoCents: 0 });
  }
  return meses;
}

export async function obterDadosRelatorio({
  dataInicio,
  dataFim,
  mesesEvolucao = 6,
  horizonteProjecaoDias = 30,
} = {}) {
  const client = exigirSupabase();
  const hoje = hojeISO();
  const inicioEvolucaoDate = new Date();
  inicioEvolucaoDate.setDate(1);
  inicioEvolucaoDate.setMonth(inicioEvolucaoDate.getMonth() - Math.max(mesesEvolucao, 12) + 1);
  const inicioEvolucaoISO = `${inicioEvolucaoDate.getFullYear()}-${String(inicioEvolucaoDate.getMonth() + 1).padStart(2, "0")}-01`;

  const inicioConsulta = dataInicio && dataInicio < inicioEvolucaoISO ? dataInicio : inicioEvolucaoISO;
  const fimProjecaoISO = adicionarDiasISO(Math.max(horizonteProjecaoDias, 30), hoje);

  await garantirRecorrenciasMaterializadas();

  const [contas, categorias, txRes, commRes] = await Promise.all([
    listarContas(),
    listarCategorias({ incluirArquivadas: true }),
    client
      .from("transactions")
      .select(
        "id,account_id,category_id,kind,direction,amount_cents,occurred_on,budget_on,description,transfer_id,original_transaction_id,metadata"
      )
      .gte("occurred_on", inicioConsulta)
      .order("occurred_on", { ascending: true }),
    client
      .from("commitments")
      .select("id,account_id,category_id,kind,status,amount_cents,due_on,description")
      .in("status", ["planned", "confirmed"])
      .lte("due_on", fimProjecaoISO)
      .order("due_on", { ascending: true }),
  ]);

  if (txRes.error) throw txRes.error;
  if (commRes.error) throw commRes.error;

  const contasPorId = new Map(contas.map((c) => [c.id, c]));
  const categoriasPorId = new Map(categorias.map((c) => [c.id, c]));

  const todasTransacoes = (txRes.data || []).map((t) => ({
    ...t,
    amount_cents: Number(t.amount_cents || 0),
    conta: contasPorId.get(t.account_id) || null,
    categoria: categoriasPorId.get(t.category_id) || null,
  }));

  const transacoesPeriodo = todasTransacoes.filter((t) => {
    if (dataInicio && t.occurred_on < dataInicio) return false;
    if (dataFim && t.occurred_on > dataFim) return false;
    return true;
  });

  const resumo = calcularResumoLiquido(transacoesPeriodo);

  // Ranking por categoria (despesas e receitas, líquido de estornos, sem transferências)
  const despesasCatMap = new Map();
  const receitasCatMap = new Map();

  for (const t of transacoesPeriodo) {
    if (
      t.kind === "opening_balance" ||
      t.kind === "transfer" ||
      t.kind === "adjustment" ||
      t.transfer_id
    ) continue;
    const catId = t.category_id || "__sem_categoria__";
    const catNome = t.categoria?.name || "Sem categoria";
    const isEssencial = Boolean(t.categoria?.is_essential);

    const aplicar = (mapa, delta) => {
      if (!mapa.has(catId)) {
        mapa.set(catId, { id: catId, nome: catNome, is_essential: isEssencial, valorCents: 0 });
      }
      mapa.get(catId).valorCents += delta;
    };

    if (t.kind === "reversal") {
      const revKind = t.metadata?.reversed_kind;
      if (revKind === "expense" || (!revKind && t.direction === "credit")) {
        aplicar(despesasCatMap, -t.amount_cents);
      } else if (revKind === "income" || (!revKind && t.direction === "debit")) {
        aplicar(receitasCatMap, -t.amount_cents);
      }
      continue;
    }

    if (t.kind === "expense" || t.direction === "debit") {
      aplicar(despesasCatMap, t.amount_cents);
    } else if (t.kind === "income" || t.direction === "credit") {
      aplicar(receitasCatMap, t.amount_cents);
    }
  }

  const ordenarCategorias = (mapa) => {
    const lista = [...mapa.values()]
      .filter((c) => c.valorCents > 0)
      .sort((a, b) => b.valorCents - a.valorCents);
    const total = lista.reduce((s, c) => s + c.valorCents, 0) || 1;
    return lista.map((c) => ({
      ...c,
      percentual: Math.round((c.valorCents / total) * 1000) / 10,
    }));
  };

  const despesasPorCategoria = ordenarCategorias(despesasCatMap);
  const receitasPorCategoria = ordenarCategorias(receitasCatMap);

  // Evolução mensal
  const evolucao = gerarMesesAtras(mesesEvolucao);
  const evolucaoMap = new Map(evolucao.map((m) => [m.chave, m]));

  for (const t of todasTransacoes) {
    if (
      t.kind === "opening_balance" ||
      t.kind === "transfer" ||
      t.kind === "adjustment" ||
      t.transfer_id
    ) continue;
    const itemMes = evolucaoMap.get(mesChave(t.occurred_on));
    if (!itemMes) continue;

    if (t.kind === "reversal") {
      const revKind = t.metadata?.reversed_kind;
      if (revKind === "income" || (!revKind && t.direction === "debit")) {
        itemMes.receitasCents -= t.amount_cents;
      } else if (revKind === "expense" || (!revKind && t.direction === "credit")) {
        itemMes.despesasCents -= t.amount_cents;
      }
      continue;
    }

    if (t.kind === "income" || t.direction === "credit") {
      itemMes.receitasCents += t.amount_cents;
    } else if (t.kind === "expense" || t.direction === "debit") {
      itemMes.despesasCents += t.amount_cents;
    }
  }

  for (const m of evolucao) {
    m.receitasCents = Math.max(0, m.receitasCents);
    m.despesasCents = Math.max(0, m.despesasCents);
    m.resultadoCents = m.receitasCents - m.despesasCents;
  }

  // Projeção de caixa (saldo atual + compromissos futuros e atrasados dia a dia)
  const saldoInicialCents = contas
    .filter((c) => c.include_in_cash !== false)
    .reduce((s, c) => s + Number(c.balance_cents || 0), 0);

  const compromissos = (commRes.data || []).map((c) => ({
    ...c,
    amount_cents: Number(c.amount_cents || 0),
  }));

  const atrasadosLiquido = compromissos
    .filter((c) => c.due_on < hoje)
    .reduce((s, c) => (c.kind === "income" ? s + c.amount_cents : s - c.amount_cents), 0);

  const porDataProj = new Map();
  for (const c of compromissos.filter((x) => x.due_on >= hoje && x.due_on <= fimProjecaoISO)) {
    const delta = c.kind === "income" ? c.amount_cents : -c.amount_cents;
    porDataProj.set(c.due_on, (porDataProj.get(c.due_on) || 0) + delta);
  }

  const projecao = [];
  let saldoAcumulado = saldoInicialCents + atrasadosLiquido;
  for (let i = 0; i <= horizonteProjecaoDias; i += 1) {
    const dataStr = adicionarDiasISO(i, hoje);
    saldoAcumulado += porDataProj.get(dataStr) || 0;
    projecao.push({
      data: dataStr,
      rotulo: formatarDataISO(dataStr).slice(0, 5),
      saldoCents: saldoAcumulado,
    });
  }

  return {
    contas,
    categorias,
    contasPorId,
    categoriasPorId,
    transacoesPeriodo,
    resumo: {
      ...resumo,
      saldoCents: resumo.receitasCents - resumo.despesasCents,
      saldoDisponivelCents: saldoInicialCents,
    },
    despesasPorCategoria,
    receitasPorCategoria,
    evolucao,
    projecao,
    horizonteProjecaoDias,
  };
}

function escaparCSV(valor) {
  const texto = String(valor ?? "");
  const seguro = /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto;
  return `"${seguro.replaceAll('"', '""')}"`;
}

/**
 * Gera string CSV em UTF-8 com BOM, excluindo transferências e saldo inicial.
 */
export function gerarCSVTransacoes(transacoes = [], contasMap = new Map(), categoriasMap = new Map()) {
  const cabecalho = ["Data", "Descrição", "Tipo", "Categoria", "Essencial", "Conta", "Valor (BRL)"];
  const linhas = [cabecalho.map(escaparCSV).join(";")];

  for (const t of transacoes || []) {
    if (t.kind === "opening_balance" || t.kind === "transfer" || t.transfer_id) continue;
    const contaNome = t.conta?.name || contasMap.get(t.account_id)?.name || "";
    const categoriaObj = t.categoria || categoriasMap.get(t.category_id) || null;
    const categoriaNome = categoriaObj?.name || "Sem categoria";
    const essencial = categoriaObj?.is_essential ? "Sim" : "Não";
    const tipo =
      t.kind === "reversal"
        ? "Estorno"
        : t.kind === "income" || t.direction === "credit"
        ? "Receita"
        : "Despesa";
    const sinal = t.direction === "debit" ? -1 : 1;
    const valorFormatado = ((sinal * Number(t.amount_cents || 0)) / 100).toFixed(2).replace(".", ",");

    linhas.push(
      [
        formatarDataISO(t.occurred_on),
        t.description || "",
        tipo,
        categoriaNome,
        essencial,
        contaNome,
        valorFormatado,
      ]
        .map(escaparCSV)
        .join(";")
    );
  }

  return "\uFEFF" + linhas.join("\r\n");
}
