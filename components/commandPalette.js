/**
 * components/commandPalette.js
 * ---------------------------------------------------------
 * Busca global estilo Command Palette (Ctrl+K / Cmd+K ou
 * clique na barra superior). Sem outros atalhos globais.
 * ---------------------------------------------------------
 */
import { listarContas } from "../services/accountService.js";
import { listarCategorias } from "../services/categoryService.js";
import { listarLancamentos, listarLancamentosFuturos } from "../services/expenseService.js";
import { abrirLancamentoRapido } from "./quickEntryModal.js";
import { esc, formatarCentavos, formatarDataISO } from "../js/modules/utils.js";

let paletteEl = null;
let keyGlobalRegistrado = false;
let cacheBusca = null;
let cacheBuscaAt = 0;
const BUSCA_TTL = 15000;

const ACOES_RAPIDAS = [
  { grupo: "Ações rápidas", titulo: "Novo lançamento (Despesa / Receita)", icone: "plus-circle", acao: () => abrirLancamentoRapido({ tipo: "expense" }) },
  { grupo: "Ações rápidas", titulo: "Nova transferência entre contas", icone: "arrow-left-right", acao: () => abrirLancamentoRapido({ tipo: "transfer" }) },
  { grupo: "Ações rápidas", titulo: "Importar extrato (PDF Nubank / Sicoob)", icone: "file-up", href: "import.html" },
  { grupo: "Ações rápidas", titulo: "Nova conta", icone: "landmark", href: "accounts.html?novo=1" },
];

const PAGINAS = [
  { grupo: "Navegação", titulo: "Dashboard", icone: "layout-dashboard", href: "dashboard.html" },
  { grupo: "Navegação", titulo: "Contas", icone: "landmark", href: "accounts.html" },
  { grupo: "Navegação", titulo: "Lançamentos", icone: "arrow-left-right", href: "expenses.html" },
  { grupo: "Navegação", titulo: "Importar extrato", icone: "file-up", href: "import.html" },
  { grupo: "Navegação", titulo: "Planejamento", icone: "calendar-range", href: "planning.html" },
  { grupo: "Navegação", titulo: "Relatórios", icone: "bar-chart-3", href: "reports.html" },
  { grupo: "Navegação", titulo: "Categorias", icone: "tags", href: "categories.html" },
  { grupo: "Navegação", titulo: "Perfil", icone: "user-circle", href: "profile.html" },
  { grupo: "Navegação", titulo: "Configurações", icone: "settings", href: "settings.html" },
];

async function carregarIndice() {
  const agora = Date.now();
  if (cacheBusca && agora - cacheBuscaAt < BUSCA_TTL) return cacheBusca;

  const [contas, categorias, lancamentos, futuros] = await Promise.all([
    listarContas().catch(() => []),
    listarCategorias().catch(() => []),
    listarLancamentos({ limite: 40 }).catch(() => []),
    listarLancamentosFuturos({ limite: 30 }).catch(() => []),
  ]);

  cacheBusca = [
    ...ACOES_RAPIDAS,
    ...PAGINAS,
    ...contas.map((c) => ({
      grupo: "Contas",
      titulo: c.name,
      subtitulo: formatarCentavos(c.balance_cents),
      icone: c.type === "credit_card" ? "credit-card" : "landmark",
      href: "accounts.html",
    })),
    ...categorias.map((c) => ({
      grupo: "Categorias",
      titulo: c.name,
      subtitulo: c.nature === "income" ? "Receita" : "Despesa",
      icone: "tag",
      href: "categories.html",
    })),
    ...lancamentos.map((l) => ({
      grupo: "Lançamentos",
      titulo: l.description || "Lançamento",
      subtitulo: `${formatarDataISO(l.occurred_on)} · ${l.conta?.name || ""}`,
      valor: `${l.direction === "credit" ? "+" : "-"} ${formatarCentavos(l.amount_cents)}`,
      icone: l.kind === "transfer" ? "arrow-left-right" : l.direction === "credit" ? "arrow-up-right" : "arrow-down-right",
      href: "expenses.html",
    })),
    ...futuros.map((f) => ({
      grupo: "Compromissos",
      titulo: f.description || "Compromisso",
      subtitulo: `Vence em ${formatarDataISO(f.due_on)}`,
      valor: formatarCentavos(f.amount_cents),
      icone: "calendar-clock",
      href: "planning.html",
    })),
  ];

  cacheBuscaAt = Date.now();
  return cacheBusca;
}

export function fecharCommandPalette() {
  if (!paletteEl) return;
  paletteEl.remove();
  paletteEl = null;
}

export function abrirCommandPalette() {
  if (paletteEl) {
    fecharCommandPalette();
    return;
  }

  let itensAtuais = [...ACOES_RAPIDAS, ...PAGINAS];
  let indiceSelecionado = 0;

  const backdrop = document.createElement("div");
  backdrop.id = "fs-command-palette";
  backdrop.className = "fs-modal-backdrop";
  backdrop.style.alignItems = "flex-start";
  backdrop.style.paddingTop = "12vh";

  backdrop.innerHTML = `
    <div class="fs-modal-dialog fs-animate-in" role="dialog" aria-modal="true" aria-label="Busca global"
      style="max-width:580px;padding:0;overflow:hidden;">
      <div style="display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--fs-border);">
        <i data-lucide="search" class="w-4 h-4 shrink-0" style="color:var(--fs-text-muted);"></i>
        <input id="fs-cmd-input" type="text" placeholder="Buscar lançamentos, contas, categorias ou ações..."
          style="flex:1;background:transparent;border:none;outline:none;color:var(--fs-text);font-size:0.92rem;" autocomplete="off" />
        <button type="button" id="fs-cmd-close" class="fs-kbd" style="cursor:pointer;">ESC</button>
      </div>
      <div id="fs-cmd-results" style="max-height:54vh;overflow-y:auto;padding:8px;"></div>
    </div>
  `;

  document.body.appendChild(backdrop);
  paletteEl = backdrop;

  const input = backdrop.querySelector("#fs-cmd-input");
  const resultsEl = backdrop.querySelector("#fs-cmd-results");

  const executarItem = (item) => {
    fecharCommandPalette();
    if (!item) return;
    if (typeof item.acao === "function") {
      item.acao();
    } else if (item.href) {
      window.location.href = item.href;
    }
  };

  const renderizar = (itens) => {
    itensAtuais = itens;
    if (indiceSelecionado >= itens.length) indiceSelecionado = 0;

    if (!itens.length) {
      resultsEl.innerHTML = `
        <div style="padding:32px 16px;text-align:center;color:var(--fs-text-muted);font-size:0.85rem;">
          Nenhum resultado encontrado.
        </div>`;
      return;
    }

    const grupos = new Map();
    itens.forEach((item, idx) => {
      if (!grupos.has(item.grupo)) grupos.set(item.grupo, []);
      grupos.get(item.grupo).push({ item, idx });
    });

    resultsEl.innerHTML = [...grupos.entries()]
      .map(
        ([grupo, lista]) => `
          <div style="margin-bottom:8px;">
            <p style="font-size:0.66rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--fs-text-muted);padding:6px 12px 4px;">
              ${esc(grupo)}
            </p>
            ${lista
              .map(
                ({ item, idx }) => `
                  <button type="button" class="fs-cmd-item ${idx === indiceSelecionado ? "is-selected" : ""}" data-cmd-idx="${idx}">
                    <span style="display:flex;align-items:center;gap:10px;min-width:0;">
                      <i data-lucide="${esc(item.icone || "circle")}" class="w-4 h-4 shrink-0" style="color:var(--fs-text-muted);"></i>
                      <span style="min-width:0;">
                        <span style="display:block;font-size:0.85rem;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.titulo)}</span>
                        ${item.subtitulo ? `<span style="display:block;font-size:0.72rem;color:var(--fs-text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.subtitulo)}</span>` : ""}
                      </span>
                    </span>
                    ${item.valor ? `<span class="fs-mono" style="font-size:0.78rem;font-weight:600;white-space:nowrap;color:var(--fs-text-secondary);">${esc(item.valor)}</span>` : ""}
                  </button>`
              )
              .join("")}
          </div>`
      )
      .join("");

    if (window.lucide) window.lucide.createIcons();

    resultsEl.querySelectorAll("[data-cmd-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        executarItem(itensAtuais[Number(btn.dataset.cmdIdx)]);
      });
    });
  };

  let todosItens = [...ACOES_RAPIDAS, ...PAGINAS];
  renderizar(todosItens);

  carregarIndice().then((carregados) => {
    if (!paletteEl) return;
    todosItens = carregados;
    const termo = (input.value || "").trim().toLowerCase();
    filtrar(termo);
  });

  const filtrar = (termo) => {
    indiceSelecionado = 0;
    if (!termo) {
      renderizar(todosItens.slice(0, 18));
      return;
    }
    const filtrados = todosItens.filter((item) =>
      `${item.titulo} ${item.subtitulo || ""} ${item.grupo}`.toLowerCase().includes(termo)
    );
    renderizar(filtrados.slice(0, 24));
  };

  input.addEventListener("input", () => filtrar(input.value.trim().toLowerCase()));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      fecharCommandPalette();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      indiceSelecionado = Math.min(itensAtuais.length - 1, indiceSelecionado + 1);
      renderizar(itensAtuais);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      indiceSelecionado = Math.max(0, indiceSelecionado - 1);
      renderizar(itensAtuais);
    } else if (e.key === "Enter") {
      e.preventDefault();
      executarItem(itensAtuais[indiceSelecionado]);
    }
  });

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) fecharCommandPalette();
  });
  backdrop.querySelector("#fs-cmd-close")?.addEventListener("click", fecharCommandPalette);
  requestAnimationFrame(() => input.focus());
}

/** Registra APENAS o atalho global Ctrl+K / Cmd+K (nenhum outro). */
export function registrarAtalhoCommandPalette() {
  if (keyGlobalRegistrado) return;
  keyGlobalRegistrado = true;

  window.addEventListener("finscore:data-changed", () => {
    cacheBusca = null;
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      abrirCommandPalette();
    }
  });
}
