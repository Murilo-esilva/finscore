/**
 * js/modules/charts.js
 * ---------------------------------------------------------
 * Módulo da tela de Relatórios: gráficos Chart.js v4
 * (tema dinâmico), ranking por categoria, essenciais vs.
 * não essenciais, projeção de caixa e exportação CSV.
 * ---------------------------------------------------------
 */
import { obterDadosRelatorio, gerarCSVTransacoes } from "../../services/reportService.js";
import { skeletonLinhas } from "../../components/loader.js";
import { showToast } from "../../components/toast.js";
import {
  esc,
  formatarCentavos,
  hojeISO,
  traduzirErroSupabase,
} from "./utils.js";

const PALETA = [
  "#4F46E5",
  "#0EA5A4",
  "#10B981",
  "#F59E0B",
  "#E11D48",
  "#8B5CF6",
  "#06B6D4",
  "#F97316",
  "#64748B",
];

let instanciasChart = {};
let ultimosDados = null;
let listenerTemaRegistrado = false;
let listenerDataRegistrado = false;

function destruirChart(chave) {
  if (instanciasChart[chave]) {
    instanciasChart[chave].destroy();
    delete instanciasChart[chave];
  }
}

function coresTema() {
  const escuro = document.documentElement.getAttribute("data-theme") === "dark";
  return {
    texto: escuro ? "#CBD5E1" : "#334155",
    muted: escuro ? "#8B9BB4" : "#64748B",
    grade: escuro ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)",
    indigo: escuro ? "#6366F1" : "#4F46E5",
    teal: escuro ? "#34D399" : "#059669",
    rose: escuro ? "#FB7185" : "#E11D48",
    amber: escuro ? "#FBBF24" : "#D97706",
  };
}

function calcularPeriodoISO(periodo) {
  const hoje = new Date();
  const fim = hojeISO();
  if (periodo === "month") {
    const inicio = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-01`;
    return { dataInicio: inicio, dataFim: fim };
  }
  if (periodo === "prev_month") {
    const p = new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1);
    const u = new Date(hoje.getFullYear(), hoje.getMonth(), 0);
    return {
      dataInicio: `${p.getFullYear()}-${String(p.getMonth() + 1).padStart(2, "0")}-01`,
      dataFim: `${u.getFullYear()}-${String(u.getMonth() + 1).padStart(2, "0")}-${String(u.getDate()).padStart(2, "0")}`,
    };
  }
  if (periodo === "3m") {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - 2, 1);
    return {
      dataInicio: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`,
      dataFim: fim,
    };
  }
  if (periodo === "12m") {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - 11, 1);
    return {
      dataInicio: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`,
      dataFim: fim,
    };
  }
  const d = new Date(hoje.getFullYear(), hoje.getMonth() - 5, 1);
  return {
    dataInicio: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`,
    dataFim: fim,
  };
}

function renderizarRanking(elId, lista, corBase) {
  const el = document.getElementById(elId);
  if (!el) return;

  if (!lista.length) {
    el.innerHTML = `<p style="font-size:0.8rem;color:var(--fs-text-muted);text-align:center;padding:18px 0;">Sem dados no período selecionado.</p>`;
    return;
  }

  el.innerHTML = lista
    .slice(0, 6)
    .map(
      (item, idx) => `
        <div style="margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:0.8rem;margin-bottom:4px;">
            <span style="display:flex;align-items:center;gap:7px;min-width:0;">
              <span style="width:9px;height:9px;border-radius:3px;background:${PALETA[idx % PALETA.length]};flex-shrink:0;"></span>
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;">${esc(item.nome)}</span>
              ${item.is_essential ? `<span class="fs-badge fs-badge-indigo" style="padding:1px 6px;font-size:0.62rem;">Essencial</span>` : ""}
            </span>
            <span class="fs-mono" style="white-space:nowrap;font-weight:600;color:${corBase};">
              ${formatarCentavos(item.valorCents)} <small style="color:var(--fs-text-muted);">(${item.percentual}%)</small>
            </span>
          </div>
          <div style="height:6px;border-radius:999px;background:var(--fs-surface-2);overflow:hidden;">
            <div style="width:${Math.min(100, item.percentual)}%;height:100%;background:${PALETA[idx % PALETA.length]};border-radius:999px;"></div>
          </div>
        </div>`
    )
    .join("");
}

function renderizarGraficos(dados) {
  if (!window.Chart) return;
  const c = coresTema();

  // 1. Evolução mensal
  destruirChart("evolucao");
  const ctxEvo = document.getElementById("fs-chart-evolucao")?.getContext("2d");
  if (ctxEvo) {
    instanciasChart.evolucao = new window.Chart(ctxEvo, {
      type: "bar",
      data: {
        labels: dados.evolucao.map((m) => m.rotulo),
        datasets: [
          {
            label: "Receitas",
            data: dados.evolucao.map((m) => m.receitasCents / 100),
            backgroundColor: c.teal,
            borderRadius: 6,
          },
          {
            label: "Despesas",
            data: dados.evolucao.map((m) => m.despesasCents / 100),
            backgroundColor: c.rose,
            borderRadius: 6,
          },
          {
            label: "Resultado",
            type: "line",
            data: dados.evolucao.map((m) => m.resultadoCents / 100),
            borderColor: c.indigo,
            backgroundColor: c.indigo,
            tension: 0.3,
            borderWidth: 2.5,
            pointRadius: 3,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: c.texto, font: { size: 12 } } },
        },
        scales: {
          x: { ticks: { color: c.muted }, grid: { display: false } },
          y: { ticks: { color: c.muted }, grid: { color: c.grade } },
        },
      },
    });
  }

  // 2. Despesas por categoria (rosca)
  destruirChart("despesasCat");
  const canvasDesp = document.getElementById("fs-chart-despesas-cat");
  const emptyDesp = document.getElementById("fs-chart-despesas-cat-empty");
  const temDespesasCat = dados.despesasPorCategoria.length > 0;
  if (canvasDesp) canvasDesp.style.display = temDespesasCat ? "block" : "none";
  if (emptyDesp) emptyDesp.hidden = temDespesasCat;
  const ctxDesp = canvasDesp?.getContext("2d");
  if (ctxDesp && temDespesasCat) {
    instanciasChart.despesasCat = new window.Chart(ctxDesp, {
      type: "doughnut",
      data: {
        labels: dados.despesasPorCategoria.map((x) => x.nome),
        datasets: [
          {
            data: dados.despesasPorCategoria.map((x) => x.valorCents / 100),
            backgroundColor: dados.despesasPorCategoria.map((_, i) => PALETA[i % PALETA.length]),
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "66%",
        plugins: { legend: { display: false } },
      },
    });
  }

  // 3. Essenciais vs Não essenciais
  destruirChart("essenciais");
  const ctxEss = document.getElementById("fs-chart-essenciais")?.getContext("2d");
  if (ctxEss) {
    instanciasChart.essenciais = new window.Chart(ctxEss, {
      type: "doughnut",
      data: {
        labels: ["Essenciais", "Não essenciais"],
        datasets: [
          {
            data: [
              dados.resumo.essenciaisCents / 100,
              dados.resumo.naoEssenciaisCents / 100,
            ],
            backgroundColor: [c.indigo, c.amber],
            borderWidth: 0,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "66%",
        plugins: { legend: { labels: { color: c.texto } } },
      },
    });
  }

  // 4. Projeção de caixa
  destruirChart("projecao");
  const ctxProj = document.getElementById("fs-chart-projecao")?.getContext("2d");
  if (ctxProj) {
    const passo = dados.projecao.length > 45 ? 3 : 1;
    const pontos = dados.projecao.filter((_, i) => i % passo === 0 || i === dados.projecao.length - 1);
    instanciasChart.projecao = new window.Chart(ctxProj, {
      type: "line",
      data: {
        labels: pontos.map((p) => p.rotulo),
        datasets: [
          {
            label: "Saldo projetado (R$)",
            data: pontos.map((p) => p.saldoCents / 100),
            borderColor: c.indigo,
            backgroundColor: "rgba(79,70,229,0.12)",
            fill: true,
            tension: 0.25,
            borderWidth: 2.5,
            pointRadius: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: c.muted, maxTicksLimit: 10 }, grid: { display: false } },
          y: { ticks: { color: c.muted }, grid: { color: c.grade } },
        },
      },
    });
  }
}

function renderizarDados(dados) {
  ultimosDados = dados;
  document.getElementById("fs-rep-receitas").textContent = formatarCentavos(dados.resumo.receitasCents);
  document.getElementById("fs-rep-despesas").textContent = formatarCentavos(dados.resumo.despesasCents);
  const resEl = document.getElementById("fs-rep-resultado");
  resEl.textContent = formatarCentavos(dados.resumo.saldoCents);
  resEl.style.color = dados.resumo.saldoCents < 0 ? "var(--fs-rose)" : "var(--fs-teal)";

  const totalEss = dados.resumo.essenciaisCents + dados.resumo.naoEssenciaisCents;
  const pctEss = totalEss > 0 ? Math.round((dados.resumo.essenciaisCents / totalEss) * 100) : 0;
  document.getElementById("fs-rep-essenciais").textContent = `${pctEss}%`;
  document.getElementById("fs-rep-essenciais-sub").textContent =
    `${formatarCentavos(dados.resumo.essenciaisCents)} essenciais · ${formatarCentavos(dados.resumo.naoEssenciaisCents)} variáveis`;

  renderizarRanking("fs-rank-despesas", dados.despesasPorCategoria, "var(--fs-text)");
  renderizarRanking("fs-rank-receitas", dados.receitasPorCategoria, "var(--fs-teal)");
  renderizarGraficos(dados);
}

async function carregarRelatorios() {
  const erro = document.getElementById("fs-reports-erro");
  if (erro) erro.hidden = true;

  const periodo = document.getElementById("fs-rep-periodo")?.value || "month";
  const mesesEvolucao = Number(document.getElementById("fs-rep-evolucao")?.value || 6);
  const horizonte = Number(document.getElementById("fs-rep-horizonte")?.value || 30);
  const { dataInicio, dataFim } = calcularPeriodoISO(periodo);

  try {
    const dados = await obterDadosRelatorio({
      dataInicio,
      dataFim,
      mesesEvolucao,
      horizonteProjecaoDias: horizonte,
    });
    renderizarDados(dados);
  } catch (err) {
    console.error("FinScore Relatórios:", err);
    if (erro) {
      erro.hidden = false;
      erro.textContent = traduzirErroSupabase(err, "Não foi possível carregar os relatórios.");
    }
  }
}

export async function inicializarRelatorios() {
  document.getElementById("fs-rank-despesas").innerHTML = skeletonLinhas(3, 28);
  document.getElementById("fs-rank-receitas").innerHTML = skeletonLinhas(3, 28);

  ["fs-rep-periodo", "fs-rep-evolucao", "fs-rep-horizonte"].forEach((id) => {
    document.getElementById(id)?.addEventListener("change", carregarRelatorios);
  });

  document.getElementById("fs-rep-export-csv")?.addEventListener("click", () => {
    if (!ultimosDados?.transacoesPeriodo?.length) {
      showToast("Não há lançamentos no período para exportar.", "warning");
      return;
    }
    const csv = gerarCSVTransacoes(
      ultimosDados.transacoesPeriodo,
      ultimosDados.contasPorId,
      ultimosDados.categoriasPorId
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `finscore-relatorio-${hojeISO()}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    showToast("CSV exportado com sucesso!", "success");
  });

  if (!listenerTemaRegistrado) {
    listenerTemaRegistrado = true;
    window.addEventListener("finscore:theme-changed", () => {
      if (ultimosDados) renderizarGraficos(ultimosDados);
    });
  }

  if (!listenerDataRegistrado) {
    listenerDataRegistrado = true;
    window.addEventListener("finscore:data-changed", () => carregarRelatorios());
  }

  await carregarRelatorios();
}
