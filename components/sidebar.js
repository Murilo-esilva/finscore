/**
 * components/sidebar.js
 * ---------------------------------------------------------
 * Navegação lateral fixa no desktop e drawer no mobile.
 * ---------------------------------------------------------
 */
import { esc } from "../js/modules/utils.js";

const ITENS_PRINCIPAIS = [
  { pagina: "dashboard", rotulo: "Dashboard", icone: "layout-dashboard", href: "dashboard.html" },
  { pagina: "accounts", rotulo: "Contas", icone: "landmark", href: "accounts.html" },
  { pagina: "expenses", rotulo: "Lançamentos", icone: "arrow-left-right", href: "expenses.html" },
  { pagina: "import", rotulo: "Importar extrato", icone: "file-up", href: "import.html" },
  { pagina: "planning", rotulo: "Planejamento", icone: "calendar-range", href: "planning.html" },
  { pagina: "reports", rotulo: "Relatórios", icone: "bar-chart-3", href: "reports.html" },
];

const ITENS_SISTEMA = [
  { pagina: "categories", rotulo: "Categorias", icone: "tags", href: "categories.html" },
  { pagina: "profile", rotulo: "Perfil", icone: "user-circle", href: "profile.html" },
  { pagina: "settings", rotulo: "Configurações", icone: "settings", href: "settings.html" },
];

let resizeRegistrado = false;

function renderItens(itens, paginaAtiva) {
  return itens
    .map((item) => {
      const ativo = item.pagina === paginaAtiva;
      return `
        <a href="${esc(item.href)}" class="fs-nav-item" data-ativo="${ativo}">
          <i data-lucide="${esc(item.icone)}" class="w-[18px] h-[18px] shrink-0"></i>
          <span>${esc(item.rotulo)}</span>
        </a>`;
    })
    .join("");
}

function aplicarEstadoMobile() {
  const sidebar = document.getElementById("fs-sidebar");
  const overlay = document.getElementById("fs-sidebar-overlay");
  if (!sidebar || !overlay) return;

  const isMobile = window.innerWidth < 1024;
  const aberto = document.body.classList.contains("fs-sidebar-open");

  if (isMobile) {
    sidebar.style.transform = aberto ? "translateX(0)" : "translateX(-100%)";
    overlay.style.display = aberto ? "block" : "none";
    overlay.style.opacity = aberto ? "1" : "0";
  } else {
    document.body.classList.remove("fs-sidebar-open");
    sidebar.style.transform = "translateX(0)";
    overlay.style.display = "none";
    overlay.style.opacity = "0";
  }
}

export function renderSidebar(paginaAtiva) {
  const raiz = document.getElementById("sidebar-root");
  if (!raiz) return;

  raiz.innerHTML = `
    <aside id="fs-sidebar"
      style="
        position:fixed; top:0; left:0; bottom:0; width:var(--fs-sidebar-w); z-index:50;
        display:flex; flex-direction:column; padding:20px 14px;
        background:var(--fs-surface); border-right:1px solid var(--fs-border);
        transition: transform var(--fs-transition-base);
      ">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:4px 10px 22px;">
        <a href="dashboard.html" style="display:flex;align-items:center;gap:10px;text-decoration:none;color:var(--fs-text);">
          <div style="width:34px;height:34px;border-radius:10px;background:var(--fs-gradient);display:grid;place-items:center;flex-shrink:0;">
            <i data-lucide="activity" class="w-[18px] h-[18px]" style="color:#fff;"></i>
          </div>
          <span class="fs-display" style="font-weight:700;font-size:1.12rem;">FinScore</span>
        </a>
        <button id="fs-sidebar-close-mobile" type="button" class="fs-btn fs-btn-ghost fs-btn-icon lg:hidden" aria-label="Fechar menu">
          <i data-lucide="x" class="w-4 h-4"></i>
        </button>
      </div>

      <p style="font-size:0.66rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--fs-text-muted);padding:0 12px 8px;">
        Financeiro
      </p>
      <nav style="display:flex;flex-direction:column;gap:3px;" aria-label="Navegação principal">
        ${renderItens(ITENS_PRINCIPAIS, paginaAtiva)}
      </nav>

      <div style="height:1px;background:var(--fs-border);margin:18px 8px;"></div>

      <p style="font-size:0.66rem;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:var(--fs-text-muted);padding:0 12px 8px;">
        Configurar
      </p>
      <nav style="display:flex;flex-direction:column;gap:3px;" aria-label="Configurações">
        ${renderItens(ITENS_SISTEMA, paginaAtiva)}
      </nav>

      <div style="margin-top:auto;padding-top:16px;">
        <div style="padding:12px;border-radius:var(--fs-radius-md);background:var(--fs-surface-2);border:1px solid var(--fs-border);">
          <p style="font-size:0.74rem;font-weight:600;color:var(--fs-text);">Busca rápida</p>
          <p style="font-size:0.7rem;color:var(--fs-text-muted);margin-top:3px;">
            Pressione <span class="fs-kbd">Ctrl+K</span> para buscar ou criar lançamentos.
          </p>
        </div>
      </div>
    </aside>

    <div id="fs-sidebar-overlay"
      style="position:fixed;inset:0;background:rgba(10,14,23,0.48);z-index:49;display:none;opacity:0;transition:opacity var(--fs-transition-base);"></div>
  `;

  if (window.lucide) window.lucide.createIcons();

  document.getElementById("fs-sidebar-overlay")?.addEventListener("click", () => {
    document.body.classList.remove("fs-sidebar-open");
    aplicarEstadoMobile();
  });

  document.getElementById("fs-sidebar-close-mobile")?.addEventListener("click", () => {
    document.body.classList.remove("fs-sidebar-open");
    aplicarEstadoMobile();
  });

  if (!resizeRegistrado) {
    resizeRegistrado = true;
    window.addEventListener("resize", aplicarEstadoMobile);
  }
  aplicarEstadoMobile();
}

export function alternarSidebarMobile() {
  document.body.classList.toggle("fs-sidebar-open");
  aplicarEstadoMobile();
}
