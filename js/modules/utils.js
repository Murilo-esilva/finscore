/**
 * modules/utils.js
 * ---------------------------------------------------------
 * Funções puras e utilitários compartilhados por toda a
 * aplicação FinScore (sem dependências de backend).
 * ---------------------------------------------------------
 */

/** Escapa caracteres especiais HTML para evitar XSS em templates. */
export function esc(valor = "") {
  return String(valor ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/** Formata um valor em reais (número decimal) como moeda. */
export function formatarMoeda(valor, currency = "BRL") {
  const numero = Number(valor) || 0;
  try {
    return numero.toLocaleString("pt-BR", {
      style: "currency",
      currency: currency || "BRL",
    });
  } catch {
    return numero.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }
}

/** Formata um valor em centavos (inteiro) como moeda. */
export function formatarCentavos(cents, currency = "BRL") {
  return formatarMoeda((Number(cents) || 0) / 100, currency);
}

/** Converte texto de moeda PT-BR ou decimal em inteiro de centavos. */
export function parseCentavosInput(valorTexto) {
  if (typeof valorTexto === "number") {
    return Number.isFinite(valorTexto) ? Math.round(valorTexto * 100) : 0;
  }
  const bruto = String(valorTexto ?? "").trim();
  if (!bruto) return 0;

  // Remove símbolos de moeda e espaços
  let limpo = bruto.replace(/[R$\s]/g, "");
  // Se contém vírgula e ponto, assume ponto como milhar e vírgula como decimal
  if (limpo.includes(",") && limpo.includes(".")) {
    limpo = limpo.replaceAll(".", "").replace(",", ".");
  } else if (limpo.includes(",")) {
    limpo = limpo.replace(",", ".");
  }

  const numero = Number(limpo);
  return Number.isFinite(numero) ? Math.round(numero * 100) : 0;
}

/** Retorna a data local atual em formato YYYY-MM-DD (sem desvio UTC). */
export function hojeISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Soma/subtrai dias a partir de uma data ISO local (YYYY-MM-DD) ou de hoje. */
export function adicionarDiasISO(dias, baseISO = null) {
  let ano;
  let mes;
  let dia;
  if (baseISO && /^\d{4}-\d{2}-\d{2}/.test(String(baseISO))) {
    [ano, mes, dia] = String(baseISO).slice(0, 10).split("-").map(Number);
  } else {
    const d = new Date();
    ano = d.getFullYear();
    mes = d.getMonth() + 1;
    dia = d.getDate();
  }
  const data = new Date(ano, mes - 1, dia);
  data.setDate(data.getDate() + Number(dias || 0));
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-${String(data.getDate()).padStart(2, "0")}`;
}

/** Formata YYYY-MM-DD para dd/mm/aaaa sem conversão UTC (evita -1 dia). */
export function formatarDataISO(isoDate) {
  if (!isoDate) return "—";
  const texto = String(isoDate).trim();
  const match = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return formatarData(texto);
}

/** Formata Date ou string ISO como dd/mm/aaaa. */
export function formatarData(data) {
  if (!data) return "—";
  if (typeof data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data.trim())) {
    return formatarDataISO(data);
  }
  const d = normalizarData(data);
  if (!d) return "—";
  return d.toLocaleDateString("pt-BR");
}

/** Formata data e hora como dd/mm/aaaa às HH:mm. */
export function formatarDataHora(data) {
  const d = normalizarData(data);
  if (!d) return "—";
  return `${d.toLocaleDateString("pt-BR")} às ${d.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  })}`;
}

/** Diferença inteira em dias (ateISO - deISO). */
export function diasEntreISO(deISO, ateISO) {
  if (!deISO || !ateISO) return 0;
  const parse = (s) => {
    const [y, m, d] = String(s).slice(0, 10).split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const a = parse(deISO);
  const b = parse(ateISO);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

function normalizarData(data) {
  if (!data) return null;
  if (data instanceof Date) return Number.isNaN(data.getTime()) ? null : data;
  const parsed = new Date(data);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Resolve um caminho relativo à raiz do app (seguro em GitHub Pages e localhost). */
export function resolverRota(caminhoRelativoRaiz = "") {
  const raiz = new URL("../../", import.meta.url);
  const limpo = String(caminhoRelativoRaiz || "").replace(/^\/+/, "");
  return new URL(limpo, raiz).href;
}

/**
 * Gera uma cor de fundo translúcida segura a partir de hex (#rrggbb / #rgb).
 * Nunca concatena sufixo alfa em variáveis CSS (var(...)).
 */
export function corParaBgSuave(hexOuCss, alpha = 0.14) {
  const valor = String(hexOuCss || "").trim();
  const a = Math.max(0, Math.min(1, Number(alpha) || 0.14));

  const hex3 = valor.match(/^#([0-9a-f]{3})$/i);
  if (hex3) {
    const [r, g, b] = hex3[1].split("").map((c) => parseInt(c + c, 16));
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  const hex6 = valor.match(/^#([0-9a-f]{6})$/i);
  if (hex6) {
    const r = parseInt(hex6[1].slice(0, 2), 16);
    const g = parseInt(hex6[1].slice(2, 4), 16);
    const b = parseInt(hex6[1].slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  return "var(--fs-surface-2)";
}

/** Debounce clássico para busca e resize. */
export function debounce(fn, delayMs = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delayMs);
  };
}

/** Gera um id curto para uso em UI. */
export function gerarId(prefixo = "id") {
  return `${prefixo}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Seletores curtos. */
export const qs = (sel, escopo = document) => escopo.querySelector(sel);
export const qsa = (sel, escopo = document) => Array.from(escopo.querySelectorAll(sel));

/** Obtém o tema salvo no localStorage ('light' | 'dark' | 'system'). */
export function obterTemaSalvo() {
  const salvo = localStorage.getItem("fs-theme");
  return salvo === "light" || salvo === "dark" || salvo === "system" ? salvo : "system";
}

/** Obtém o tema efetivo ('light' | 'dark'). */
export function obterTemaEfetivo(tema = null) {
  const escolhido = tema || obterTemaSalvo();
  if (escolhido === "light" || escolhido === "dark") return escolhido;
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

/** Aplica o tema, salva no localStorage e dispara 'finscore:theme-changed'. */
export function aplicarTema(tema) {
  const valido = tema === "light" || tema === "dark" || tema === "system" ? tema : "system";
  const efetivo = obterTemaEfetivo(valido);
  document.documentElement.setAttribute("data-theme", efetivo);
  localStorage.setItem("fs-theme", valido);
  window.dispatchEvent(
    new CustomEvent("finscore:theme-changed", {
      detail: { temaSalvo: valido, temaEfetivo: efetivo },
    })
  );
  return efetivo;
}

let listenerTemaRegistrado = false;

/** Escuta mudanças no esquema de cor do sistema quando o tema estiver em 'system'. */
export function iniciarListenerTemaSistema() {
  if (listenerTemaRegistrado || !window.matchMedia) return;
  listenerTemaRegistrado = true;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const handler = () => {
    if (obterTemaSalvo() === "system") {
      const efetivo = media.matches ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", efetivo);
      window.dispatchEvent(
        new CustomEvent("finscore:theme-changed", {
          detail: { temaSalvo: "system", temaEfetivo: efetivo },
        })
      );
    }
  };
  if (typeof media.addEventListener === "function") {
    media.addEventListener("change", handler);
  }
}

/** Retorna a faixa/cor do FinScore (0–100). */
export function faixaDoScore(score) {
  const valor = Math.max(0, Math.min(100, Number(score) || 0));
  if (valor >= 85) {
    return {
      nome: "Excelente",
      rotulo: "Excelente",
      cor: "var(--fs-score-excelente)",
      descricao: "Suas finanças estão muito equilibradas e previsíveis.",
    };
  }
  if (valor >= 70) {
    return {
      nome: "Bom",
      rotulo: "Bom",
      cor: "var(--fs-score-bom)",
      descricao: "Bom controle financeiro, com espaço para evoluir ainda mais.",
    };
  }
  if (valor >= 50) {
    return {
      nome: "Regular",
      rotulo: "Regular",
      cor: "var(--fs-score-regular)",
      descricao: "Atenção aos compromissos e à margem de economia do mês.",
    };
  }
  if (valor >= 30) {
    return {
      nome: "Atenção",
      rotulo: "Atenção",
      cor: "var(--fs-score-ruim)",
      descricao: "Há pontos críticos pressionando seu caixa ou planejamento.",
    };
  }
  return {
    nome: "Crítico",
    rotulo: "Crítico",
    cor: "var(--fs-score-critico)",
    descricao: "Priorize regularizar atrasos e reforçar a folga de caixa.",
  };
}

/** Atualiza visualmente um elemento .fs-score-ring com o valor do score. */
export function pintarScoreRing(elemento, score) {
  if (!elemento) return;
  const valor = Math.max(0, Math.min(100, Number(score) || 0));
  const { cor } = faixaDoScore(valor);
  elemento.style.setProperty("--value", String(valor));
  elemento.style.setProperty("--ring-color", cor);
  const label = elemento.querySelector(".fs-score-ring__value");
  if (label) label.textContent = String(Math.round(valor));
}

/** Traduz códigos de erro do Supabase/PostgreSQL/RPCs para PT-BR amigável. */
export function traduzirErroSupabase(err, fallback = "Não foi possível concluir a operação. Tente novamente.") {
  const bruto = String(err?.message || err?.details || err?.hint || err || "");
  const msg = bruto.toLowerCase();
  const code = String(err?.code || "");

  const mapa = [
    ["not_authenticated", "Sua sessão expirou. Faça login novamente."],
    ["account_name_required", "Informe o nome da conta."],
    ["account_name_already_exists", "Já existe uma conta ativa com esse nome. Escolha outro nome."],
    ["accounts_active_name_unique", "Já existe uma conta ativa com esse nome. Escolha outro nome."],
    ["account_type_required", "Selecione o tipo da conta."],
    ["account_type_locked_by_history", "O tipo dessa conta não pode ser alterado porque ela já possui histórico financeiro."],
    ["account_not_found_or_already_archived", "Conta não encontrada ou já arquivada."],
    ["account_not_found", "Conta não encontrada ou inativa."],
    ["category_already_exists", "Já existe uma categoria com esse nome nessa natureza."],
    ["categories_unique", "Já existe uma categoria com esse nome nessa natureza."],
    ["category_required_for_expense_commitment", "Selecione uma categoria para a despesa prevista."],
    ["category_required_for_expense", "Selecione uma categoria para a despesa."],
    ["category_nature_mismatch", "A categoria selecionada não corresponde ao tipo de lançamento."],
    ["category_not_found", "Categoria não encontrada ou arquivada."],
    ["category_is_system", "Categorias do sistema não podem ser editadas ou excluídas."],
    ["amount_must_be_positive", "Informe um valor maior que zero."],
    ["description_required", "Informe uma descrição."],
    ["transaction_date_required", "Informe a data do lançamento."],
    ["budget_date_before_occurrence", "A data de orçamento não pode ser anterior à data do lançamento."],
    ["opening_balance_is_system_generated", "Saldo inicial é gerenciado automaticamente pela conta."],
    ["transaction_not_editable", "Este lançamento não pode ser editado diretamente."],
    ["transaction_already_reversed", "Este lançamento já foi revertido anteriormente."],
    ["transaction_not_found", "Lançamento não encontrado."],
    ["transfer_same_account", "Escolha contas diferentes de origem e destino para transferir."],
    ["due_date_required", "Informe a data de vencimento."],
    ["commitment_not_found_or_not_editable", "Este compromisso não pode mais ser editado."],
    ["commitment_not_found_or_not_deletable", "Este compromisso não pode mais ser cancelado."],
    ["commitment_not_found_or_not_settleable", "Este compromisso já foi efetivado ou cancelado."],
    ["start_date_required", "Informe a data inicial da recorrência."],
    ["end_date_before_start_date", "A data final não pode ser anterior à data inicial."],
    ["interval_must_be_positive", "O intervalo de repetição deve ser maior que zero."],
    ["max_occurrences_must_be_between_1_and_120", "O limite de ocorrências deve ficar entre 1 e 120."],
    ["day_of_month_must_be_between_1_and_31", "O dia do mês deve ficar entre 1 e 31."],
    ["invalid_currency", "Moeda inválida. Use BRL, USD ou EUR."],
    ["invalid_theme", "Tema inválido. Use light, dark ou system."],
    ["invalid_horizon", "O horizonte de projeção deve ficar entre 1 e 120 meses."],
    ["network", "Falha de conexão. Verifique sua internet."],
    ["failed to fetch", "Falha de conexão com o servidor. Verifique sua internet."],
  ];

  for (const [chave, traducao] of mapa) {
    if (msg.includes(chave)) return traducao;
  }

  if (code === "23505") return "Já existe um registro igual cadastrado.";
  if (code === "42501") return "Você não tem permissão para realizar esta ação.";
  if (code === "PGRST202") {
    return "Funcionalidade ainda não disponível no banco. Aplique as migrations SQL pendentes (supabase db push).";
  }

  return bruto || fallback;
}
