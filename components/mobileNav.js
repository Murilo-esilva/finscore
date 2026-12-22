/**
 * components/mobileNav.js
 * ---------------------------------------------------------
 * Bottom Navigation Bar para mobile com botão central '+'
 * de lançamento rápido acessível de qualquer tela.
 * ---------------------------------------------------------
 */
import { abrirLancamentoRapido } from "./quickEntryModal.js";
import { esc } from "../js/modules/utils.js";

const ITENS_ESQ = [
  { pagina: "dashboard", rotulo: "Início", icone: "layout-dashboard", href: "dashboard.html" },
  { pagina: "expenses", rotulo: "Lançamentos", icone: "arrow-left-right", href: "expenses.html" },
];

const ITENS_DIR = [
  { pagina: "planning", rotulo: "Planos", icone: "calendar-range", href: "planning.html" },
  { pagina: "reports", rotulo: "Relatórios", icone: "bar-chart-3", href: "reports.html" },
];

function renderItem(item, paginaAtiva) {
  const ativo = item.pagina === paginaAtiva;
  return `
    <a href="${esc(item.href)}" class="fs-mobile-nav-item" data-ativo="${ativo}">
      <i data-lucide="${esc(item.icone)}" class="w-5 h-5"></i>
      <span>${esc(item.rotulo)}</span>
    </a>`;
}

export function renderMobileNav(paginaAtiva) {
  let nav = document.getElementById("fs-mobile-nav");
  if (!nav) {
    nav = document.createElement("nav");
    nav.id = "fs-mobile-nav";
    nav.className = "fs-mobile-nav";
    nav.setAttribute("aria-label", "Navegação inferior");
    document.body.appendChild(nav);
  }

  nav.innerHTML = `
    ${ITENS_ESQ.map((item) => renderItem(item, paginaAtiva)).join("")}
    <button id="fs-mobile-fab-add" type="button" class="fs-mobile-fab" aria-label="Novo lançamento rápido" title="Novo lançamento">
      <i data-lucide="plus" class="w-6 h-6"></i>
    </button>
    ${ITENS_DIR.map((item) => renderItem(item, paginaAtiva)).join("")}
  `;

  if (window.lucide) window.lucide.createIcons();

  document.getElementById("fs-mobile-fab-add")?.addEventListener("click", () => {
    abrirLancamentoRapido();
  });
}
