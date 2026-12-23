import { exigirSupabase } from "../src/core/supabase/client.js";
import { hojeISO, adicionarDiasISO } from "../js/modules/utils.js";
import { listarContas, formatarSaldo } from "./accountService.js";
import { listarCategorias } from "./categoryService.js";
import { calcularResumoLiquido } from "./expenseService.js";
import { garantirRecorrenciasMaterializadas } from "./recurrenceSync.js";

function inicioDoMesISO(data = new Date()) {
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-01`;
}

function fimDoMesDate(data = new Date()) {
  return new Date(data.getFullYear(), data.getMonth() + 1, 0);
}

function fimDoMesISO(data = new Date()) {
  const fim = fimDoMesDate(data);
  return `${fim.getFullYear()}-${String(fim.getMonth() + 1).padStart(2, "0")}-${String(fim.getDate()).padStart(2, "0")}`;
}

export async function obterResumoDashboard() {
  const client = exigirSupabase();

  await garantirRecorrenciasMaterializadas();

  const hoje = new Date();
  const hojeStr = hojeISO();
  const inicioMesStr = inicioDoMesISO(hoje);
  const fimMesStr = fimDoMesISO(hoje);
  const limite30Str = adicionarDiasISO(30, hojeStr);

  const [contas, categorias, transacoesRes, compromissosRes] = await Promise.all([
    listarContas(),
    listarCategorias({ incluirArquivadas: true }),
    client
      .from("transactions")
      .select(
        "id,account_id,category_id,kind,direction,amount_cents,occurred_on,budget_on,description,transfer_id,original_transaction_id,metadata"
      )
      .gte("occurred_on", inicioMesStr)
      .lte("occurred_on", hojeStr)
      .order("occurred_on", { ascending: true }),
    client
      .from("commitments")
      .select(
        "id,account_id,category_id,kind,status,amount_cents,due_on,description,recurrence_rule_id"
      )
      .in("status", ["planned", "confirmed"])
      .order("due_on", { ascending: true }),
  ]);

  if (transacoesRes.error) throw transacoesRes.error;
  if (compromissosRes.error) throw compromissosRes.error;

  const contasPorId = new Map(contas.map((c) => [c.id, c]));
  const categoriasPorId = new Map(categorias.map((c) => [c.id, c]));

  const todasTransacoes = (transacoesRes.data || []).map((t) => ({
    ...t,
    amount_cents: Number(t.amount_cents || 0),
    conta: contasPorId.get(t.account_id) || null,
    categoria: categoriasPorId.get(t.category_id) || null,
  }));

  const realizadosSemAbertura = todasTransacoes.filter(
    (item) =>
      item.kind !== "opening_balance" &&
      item.kind !== "transfer" &&
      item.kind !== "adjustment" &&
      !item.transfer_id
  );

  const realizadosDoMes = realizadosSemAbertura.filter(
    (item) => item.occurred_on >= inicioMesStr && item.occurred_on <= fimMesStr
  );

  let temLancamentos = realizadosSemAbertura.length > 0;
  if (!temLancamentos) {
    const { count } = await client
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .not("kind", "in", "(opening_balance,transfer,adjustment)")
      .limit(1);
    temLancamentos = Number(count || 0) > 0;
  }

  const resumoMes = calcularResumoLiquido(realizadosDoMes);
  const receitasMesCents = resumoMes.receitasCents;
  const despesasMesCents = resumoMes.despesasCents;

  const todosCompromissos = (compromissosRes.data || []).map((c) => ({
    ...c,
    amount_cents: Number(c.amount_cents || 0),
    conta: contasPorId.get(c.account_id) || null,
    categoria: categoriasPorId.get(c.category_id) || null,
  }));

  const compromissosAtrasados = todosCompromissos.filter((item) => item.due_on < hojeStr);
  const compromissosFuturosTodos = todosCompromissos.filter((item) => item.due_on >= hojeStr);
  const compromissos30Dias = compromissosFuturosTodos.filter((item) => item.due_on <= limite30Str);

  const entradasFuturas30Cents = compromissos30Dias
    .filter((item) => item.kind === "income")
    .reduce((total, item) => total + item.amount_cents, 0);

  const saidasFuturas30Cents = compromissos30Dias
    .filter((item) => item.kind === "expense")
    .reduce((total, item) => total + item.amount_cents, 0);

  const comprometido30DiasCents = saidasFuturas30Cents;

  const atrasadosLiquidoCents = compromissosAtrasados.reduce((total, item) => {
    return item.kind === "income" ? total + item.amount_cents : total - item.amount_cents;
  }, 0);

  const saldoDisponivelCents = contas
    .filter((conta) => conta.include_in_cash !== false)
    .reduce((total, conta) => total + Number(conta.balance_cents || 0), 0);

  const patrimonioLiquidoCents = contas
    .filter((conta) => conta.include_in_net_worth !== false)
    .reduce((total, conta) => total + Number(conta.balance_cents || 0), 0);

  const previsao30DiasCents =
    saldoDisponivelCents + entradasFuturas30Cents - saidasFuturas30Cents + atrasadosLiquidoCents;

  // Fluxo diário do mês (líquido de estornos, sem transferências)
  const porDia = new Map();
  for (const item of realizadosDoMes) {
    const dia = Number(item.occurred_on.slice(8, 10));
    if (!porDia.has(dia)) porDia.set(dia, { income: 0, expense: 0 });
    const ac = porDia.get(dia);

    if (item.kind === "reversal") {
      const revKind = item.metadata?.reversed_kind;
      if (revKind === "income" || (!revKind && item.direction === "debit")) {
        ac.income = Math.max(0, ac.income - item.amount_cents);
      } else if (revKind === "expense" || (!revKind && item.direction === "credit")) {
        ac.expense = Math.max(0, ac.expense - item.amount_cents);
      }
      continue;
    }

    if (item.kind === "income" || item.direction === "credit") {
      ac.income += item.amount_cents;
    } else if (item.kind === "expense" || item.direction === "debit") {
      ac.expense += item.amount_cents;
    }
  }

  const diasDoMes = fimDoMesDate(hoje).getDate();
  const fluxo = [];
  for (let dia = 1; dia <= diasDoMes; dia += 1) {
    const valores = porDia.get(dia) || { income: 0, expense: 0 };
    fluxo.push({ day: dia, ...valores });
  }

  return {
    contas,
    categorias,
    saldoDisponivelCents,
    patrimonioLiquidoCents,
    receitasMesCents,
    despesasMesCents,
    despesasEssenciaisMesCents: resumoMes.essenciaisCents,
    despesasNaoEssenciaisMesCents: resumoMes.naoEssenciaisCents,
    comprometido30DiasCents,
    comprometidoCents: comprometido30DiasCents,
    entradasFuturas30Cents,
    saidasFuturas30Cents,
    atrasadosLiquidoCents,
    previsao30DiasCents,
    fluxo,
    compromissosAtrasados,
    compromissosFuturos: compromissosFuturosTodos.slice(0, 6),
    compromissos: compromissosFuturosTodos.slice(0, 6),
    totalCompromissos30Dias: compromissos30Dias.length,
    onboarding: {
      temContas: contas.length > 0,
      temLancamentos,
      temCompromissos: todosCompromissos.length > 0,
    },
    formatarSaldo,
  };
}
