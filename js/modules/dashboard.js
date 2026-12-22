import { obterResumoDashboard } from "../../services/dashboardService.js";
import { rotuloTipoConta, iconeTipoConta } from "../../services/accountService.js";
import { excluirCompromisso } from "../../services/planningService.js";
import { calcularFinScore } from "./score.js";
import { abrirModalEfetivar } from "../../components/settleModal.js";
import { abrirLancamentoRapido } from "../../components/quickEntryModal.js";
import { confirmar } from "../../components/modal.js";
import { showToast } from "../../components/toast.js";
import { skeletonLinhas } from "../../components/loader.js";
import {
  esc,
  formatarCentavos,
  formatarDataISO,
  diasEntreISO,
  hojeISO,
  corParaBgSuave,
  pintarScoreRing,
  traduzirErroSupabase,
} from "./utils.js";

let listenerDataRegistrado = false;
let cacheContasDash = [];
let cacheCategoriasDash = [];

function renderizarOnboarding(onboarding) {
  const container = document.getElementById("fs-onboarding-card");
  if (!container) return;

  const { temContas, temLancamentos, temCompromissos } = onboarding || {};
  if (temContas && temLancamentos) {
    container.hidden = true;
    return;
  }

  container.hidden = false;
  const passos = [
    {
      feito: temContas,
      titulo: "Cadastre sua primeira conta",
      desc: "Defina onde seu dinheiro está (corrente, dinheiro, cartão ou investimentos).",
      acao: `<a href="accounts.html" class="fs-btn fs-btn-sm ${temContas ? "fs-btn-secondary" : "fs-btn-primary"}">${temContas ? "Ver contas" : "Criar conta"}</a>`,
    },
    {
      feito: temLancamentos,
      titulo: "Registre uma receita ou despesa",
      desc: "Veja seu fluxo mensal e seu FinScore ganharem vida automaticamente.",
      acao: `<button type="button" id="fs-onboard-add-tx" class="fs-btn fs-btn-sm ${!temContas ? "fs-btn-secondary" : temLancamentos ? "fs-btn-secondary" : "fs-btn-primary"}" ${!temContas ? "disabled" : ""}>${temLancamentos ? "Novo lançamento" : "Registrar agora"}</button>`,
    },
    {
      feito: temCompromissos,
      titulo: "Adicione um compromisso futuro",
      desc: "Planeje contas fixas para acompanhar a previsão de caixa de 30 dias.",
      acao: `<a href="planning.html" class="fs-btn fs-btn-sm fs-btn-secondary">Planejar</a>`,
    },
  ];

  const concluidos = passos.filter((p) => p.feito).length;
  container.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;flex-wrap:wrap;">
      <div>
        <p class="fs-badge fs-badge-indigo" style="margin-bottom:6px;">Primeiros passos · ${concluidos}/3</p>
        <h2 class="fs-display" style="font-size:1.1rem;font-weight:700;">Configure seu FinScore em 1 minuto</h2>
      </div>
    </div>
    <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
      ${passos
        .map(
          (p) => `
            <div style="padding:14px;border-radius:var(--fs-radius-md);background:var(--fs-surface-2);border:1px solid var(--fs-border);display:flex;flex-direction:column;justify-content:space-between;gap:12px;">
              <div>
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
                  <i data-lucide="${p.feito ? "check-circle-2" : "circle"}" class="w-4 h-4 shrink-0" style="color:${p.feito ? "var(--fs-teal)" : "var(--fs-text-muted)"};"></i>
                  <strong style="font-size:0.84rem;${p.feito ? "text-decoration:line-through;opacity:0.7;" : ""}">${esc(p.titulo)}</strong>
                </div>
                <p style="font-size:0.76rem;color:var(--fs-text-muted);">${esc(p.desc)}</p>
              </div>
              <div>${p.acao}</div>
            </div>`
        )
        .join("")}
    </div>
  `;

  if (window.lucide) window.lucide.createIcons();
  container.querySelector("#fs-onboard-add-tx")?.addEventListener("click", () => {
    abrirLancamentoRapido({ tipo: "expense" });
  });
}

function renderizarScore(resumo) {
  const card = document.getElementById("fs-score-card");
  if (!card) return;

  const resultado = calcularFinScore(resumo);
  const ring = card.querySelector(".fs-score-ring");
  const faixaBadge = document.getElementById("fs-score-faixa");
  const descEl = document.getElementById("fs-score-desc");
  const pilaresEl = document.getElementById("fs-score-pilares");

  if (ring) {
    pintarScoreRing(ring, resultado.suficiente ? resultado.score : 0);
    if (!resultado.suficiente) {
      ring.style.setProperty("--ring-color", "var(--fs-border-strong)");
      const val = ring.querySelector(".fs-score-ring__value");
      if (val) val.textContent = "—";
    }
  }

  if (faixaBadge) {
    faixaBadge.textContent = resultado.faixa.nome;
    faixaBadge.style.color = resultado.faixa.cor;
  }

  if (descEl) {
    descEl.textContent = resultado.suficiente
      ? resultado.faixa.descricao
      : resultado.motivoInsuficiente;
  }

  if (pilaresEl) {
    if (!resultado.suficiente) {
      pilaresEl.innerHTML = `<p style="font-size:0.78rem;color:var(--fs-text-muted);">Os 4 pilares aparecerão aqui assim que você registrar suas primeiras movimentações.</p>`;
      return;
    }

    pilaresEl.innerHTML = resultado.pilares
      .map((p) => {
        const pct = Math.round((p.pontos / p.maximo) * 100);
        const cor =
          p.status === "otimo"
            ? "var(--fs-teal)"
            : p.status === "atencao"
            ? "var(--fs-amber)"
            : "var(--fs-rose)";
        return `
          <div style="padding:10px 12px;border-radius:var(--fs-radius-sm);background:var(--fs-surface-2);">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
              <span style="font-size:0.78rem;font-weight:600;">${esc(p.titulo)}</span>
              <span class="fs-mono" style="font-size:0.76rem;font-weight:700;color:${cor};">${p.pontos}/${p.maximo}</span>
            </div>
            <div style="height:6px;border-radius:999px;background:var(--fs-border);overflow:hidden;margin-bottom:5px;">
              <div style="width:${pct}%;height:100%;background:${cor};border-radius:999px;"></div>
            </div>
            <p style="font-size:0.7rem;color:var(--fs-text-muted);">${esc(p.resumo)} ${esc(p.dica)}</p>
          </div>`;
      })
      .join("");
  }
}

function renderizarFluxo(fluxo) {
  const container = document.getElementById("fs-fluxo-chart");
  const labels = document.getElementById("fs-fluxo-labels");
  if (!container || !labels) return;

  const temMovimento = fluxo.some((item) => item.income > 0 || item.expense > 0);
  if (!temMovimento) {
    container.innerHTML = `
      <div style="width:100%;height:100%;display:grid;place-items:center;text-align:center;color:var(--fs-text-muted);font-size:0.82rem;">
        Sem entradas ou saídas realizadas neste mês ainda.
      </div>`;
    labels.innerHTML = "";
    return;
  }

  const max = Math.max(1, ...fluxo.flatMap((item) => [item.income, item.expense]));

  container.innerHTML = fluxo
    .map((item) => {
      const incomeHeight = item.income > 0 ? Math.max(4, (item.income / max) * 100) : 0;
      const expenseHeight = item.expense > 0 ? Math.max(4, (item.expense / max) * 100) : 0;

      return `
        <div style="flex:1;min-width:4px;height:100%;display:flex;align-items:flex-end;justify-content:center;gap:2px;"
          title="Dia ${item.day}: entradas ${formatarCentavos(item.income)} | saídas ${formatarCentavos(item.expense)}">
          ${incomeHeight ? `<div style="width:45%;height:${incomeHeight}%;background:var(--fs-teal);border-radius:4px 4px 0 0;"></div>` : ""}
          ${expenseHeight ? `<div style="width:45%;height:${expenseHeight}%;background:var(--fs-rose);border-radius:4px 4px 0 0;"></div>` : ""}
        </div>`;
    })
    .join("");

  const totalDias = fluxo.length;
  const pontos = [...new Set([1, 5, 10, 15, 20, 25, totalDias])].filter((d) => d <= totalDias);
  labels.innerHTML = pontos.map((d) => `<span>${d}</span>`).join("");
}

function renderizarContas(contas) {
  const container = document.getElementById("fs-dashboard-contas");
  if (!container) return;

  if (!contas.length) {
    container.innerHTML = `
      <div style="padding:28px 12px;text-align:center;">
        <div class="fs-empty-icon"><i data-lucide="landmark" class="w-5 h-5"></i></div>
        <p style="font-size:0.84rem;font-weight:600;margin-top:10px;">Nenhuma conta cadastrada</p>
        <a href="accounts.html" class="fs-btn fs-btn-secondary fs-btn-sm" style="margin-top:10px;">Cadastrar conta</a>
      </div>`;
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;gap:10px;">
      ${contas
        .slice(0, 5)
        .map(
          (conta) => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid var(--fs-border);">
              <div style="min-width:0;display:flex;align-items:center;gap:10px;">
                <div style="width:36px;height:36px;border-radius:10px;background:${corParaBgSuave(conta.color, 0.14)};color:${esc(conta.color || "var(--fs-indigo)")};display:grid;place-items:center;flex-shrink:0;">
                  <i data-lucide="${iconeTipoConta(conta.type)}" class="w-4 h-4"></i>
                </div>
                <div style="min-width:0;">
                  <p style="font-size:0.84rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(conta.name)}</p>
                  <p style="font-size:0.72rem;color:var(--fs-text-muted);">${esc(rotuloTipoConta(conta.type))}</p>
                </div>
              </div>
              <strong class="fs-mono" style="font-size:0.86rem;white-space:nowrap;">${formatarCentavos(conta.balance_cents)}</strong>
            </div>`
        )
        .join("")}
      ${contas.length > 5 ? `<a href="accounts.html" style="font-size:0.78rem;color:var(--fs-indigo);font-weight:600;padding-top:4px;text-decoration:none;">Ver todas as ${contas.length} contas</a>` : ""}
    </div>`;

  if (window.lucide) window.lucide.createIcons();
}

function renderizarAtrasados(atrasados) {
  const section = document.getElementById("fs-dashboard-atrasados-section");
  const listEl = document.getElementById("fs-dashboard-atrasados-lista");
  const countEl = document.getElementById("fs-dashboard-atrasados-count");
  if (!section || !listEl) return;

  if (!atrasados || !atrasados.length) {
    section.hidden = true;
    return;
  }

  section.hidden = false;
  if (countEl) countEl.textContent = `${atrasados.length} item(ns)`;
  const hoje = hojeISO();

  listEl.innerHTML = atrasados
    .slice(0, 5)
    .map((item) => {
      const dias = diasEntreISO(item.due_on, hoje);
      const isReceita = item.kind === "income";
      return `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid var(--fs-border);flex-wrap:wrap;">
          <div style="min-width:0;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:0.86rem;">${esc(item.description)}</strong>
              <span class="fs-badge fs-badge-rose">${dias} dia(s) em atraso</span>
            </div>
            <p style="font-size:0.72rem;color:var(--fs-text-muted);margin-top:3px;">
              Venceu em ${formatarDataISO(item.due_on)}${item.conta?.name ? ` · ${esc(item.conta.name)}` : ""}
            </p>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong class="fs-mono" style="font-size:0.86rem;color:${isReceita ? "var(--fs-teal)" : "var(--fs-rose)"};">
              ${isReceita ? "+" : "-"} ${formatarCentavos(item.amount_cents)}
            </strong>
            <button type="button" class="fs-btn fs-btn-sm ${isReceita ? "fs-btn-success" : "fs-btn-primary"} fs-dash-settle" data-id="${esc(item.id)}">
              ${isReceita ? "Receber" : "Pagar"}
            </button>
            <button type="button" class="fs-btn fs-btn-sm fs-btn-ghost fs-dash-cancel" data-id="${esc(item.id)}" aria-label="Cancelar compromisso">
              Cancelar
            </button>
          </div>
        </div>`;
    })
    .join("");

  vincularAcoesCompromisso(listEl, atrasados);
}

function renderizarCompromissos(compromissos) {
  const container = document.getElementById("fs-dashboard-compromissos");
  if (!container) return;

  if (!compromissos.length) {
    container.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:170px;text-align:center;">
        <div class="fs-empty-icon"><i data-lucide="calendar-check" class="w-5 h-5"></i></div>
        <p style="font-size:0.84rem;font-weight:600;margin-top:10px;">Nada previsto nos próximos dias</p>
        <a href="planning.html" class="fs-btn fs-btn-secondary fs-btn-sm" style="margin-top:10px;">Abrir planejamento</a>
      </div>`;
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  container.innerHTML = `
    <div style="display:flex;flex-direction:column;">
      ${compromissos
        .map((item) => {
          const isReceita = item.kind === "income";
          return `
            <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:11px 0;border-bottom:1px solid var(--fs-border);">
              <div style="min-width:0;">
                <p style="font-size:0.83rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(item.description)}</p>
                <p style="font-size:0.72rem;color:var(--fs-text-muted);margin-top:2px;">
                  ${formatarDataISO(item.due_on)}${item.categoria?.name ? ` · ${esc(item.categoria.name)}` : ""}
                </p>
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
                <strong class="fs-mono" style="font-size:0.82rem;color:${isReceita ? "var(--fs-teal)" : "var(--fs-text)"};">
                  ${isReceita ? "+" : "-"} ${formatarCentavos(item.amount_cents)}
                </strong>
                <button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-dash-settle" data-id="${esc(item.id)}" style="padding:5px 9px;">
                  ${isReceita ? "Receber" : "Pagar"}
                </button>
              </div>
            </div>`;
        })
        .join("")}
    </div>`;

  vincularAcoesCompromisso(container, compromissos);
  if (window.lucide) window.lucide.createIcons();
}

function vincularAcoesCompromisso(container, lista) {
  container.querySelectorAll(".fs-dash-settle").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = lista.find((c) => String(c.id) === String(btn.dataset.id));
      if (item) {
        abrirModalEfetivar(item, { contas: cacheContasDash, categorias: cacheCategoriasDash });
      }
    });
  });

  container.querySelectorAll(".fs-dash-cancel").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const item = lista.find((c) => String(c.id) === String(btn.dataset.id));
      if (!item) return;

      const ok = await confirmar({
        titulo: "Cancelar compromisso",
        mensagem: `Deseja cancelar "${item.description}" no valor de ${formatarCentavos(item.amount_cents)}?`,
        textoConfirmar: "Cancelar compromisso",
        textoCancelar: "Voltar",
        variante: "danger",
      });
      if (!ok) return;

      btn.disabled = true;
      try {
        await excluirCompromisso(item.id);
        showToast("Compromisso cancelado.", "success");
        await carregarDashboard();
      } catch (err) {
        showToast(traduzirErroSupabase(err, "Não foi possível cancelar."), "error");
      } finally {
        btn.disabled = false;
      }
    });
  });
}

async function carregarDashboard() {
  const erro = document.getElementById("fs-dashboard-erro");
  if (erro) erro.hidden = true;

  try {
    const resumo = await obterResumoDashboard();
    cacheContasDash = resumo.contas || [];
    cacheCategoriasDash = resumo.categorias || [];

    renderizarOnboarding(resumo.onboarding);
    renderizarScore(resumo);
    renderizarAtrasados(resumo.compromissosAtrasados);

    document.getElementById("kpi-saldo").textContent = formatarCentavos(resumo.saldoDisponivelCents);
    document.getElementById("kpi-receitas").textContent = formatarCentavos(resumo.receitasMesCents);
    document.getElementById("kpi-despesas").textContent = formatarCentavos(resumo.despesasMesCents);
    document.getElementById("kpi-comprometido").textContent = formatarCentavos(resumo.comprometido30DiasCents);
    document.getElementById("kpi-previsao").textContent = formatarCentavos(resumo.previsao30DiasCents);

    const prevEl = document.getElementById("kpi-previsao");
    if (prevEl) {
      prevEl.style.color = resumo.previsao30DiasCents < 0 ? "var(--fs-rose)" : "var(--fs-text)";
    }

    renderizarFluxo(resumo.fluxo);
    renderizarContas(resumo.contas);
    renderizarCompromissos(resumo.compromissosFuturos);

    const legenda = document.getElementById("fs-fluxo-legenda");
    if (legenda) legenda.textContent = "Entradas × saídas realizadas no mês (líquido de estornos)";

    const previsaoTexto = document.getElementById("fs-previsao-texto");
    if (previsaoTexto) {
      previsaoTexto.textContent =
        "Saldo disponível + entradas previstas − saídas previstas nos próximos 30 dias (incluindo pendências em atraso).";
    }
  } catch (error) {
    console.error("FinScore Dashboard:", error);
    if (erro) {
      erro.hidden = false;
      erro.textContent = traduzirErroSupabase(error, "Não foi possível carregar os dados financeiros.");
    }
  }
}

export async function inicializarDashboard() {
  const contasEl = document.getElementById("fs-dashboard-contas");
  const compEl = document.getElementById("fs-dashboard-compromissos");
  if (contasEl) contasEl.innerHTML = skeletonLinhas(3, 44);
  if (compEl) compEl.innerHTML = skeletonLinhas(3, 44);

  if (!listenerDataRegistrado) {
    listenerDataRegistrado = true;
    window.addEventListener("finscore:data-changed", () => carregarDashboard());
  }

  await carregarDashboard();
}
