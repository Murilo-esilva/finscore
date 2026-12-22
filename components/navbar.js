/**
 * components/navbar.js
 * ---------------------------------------------------------
 * Barra superior unificada: menu mobile, gatilho de busca
 * global (Command Palette Ctrl+K), ação rápida de novo
 * lançamento, alternador de tema ao vivo e menu do usuário.
 * ---------------------------------------------------------
 */
import { aplicarTema, obterTemaSalvo, esc } from "../js/modules/utils.js";
import { alternarSidebarMobile } from "./sidebar.js";
import { abrirCommandPalette } from "./commandPalette.js";
import { abrirLancamentoRapido } from "./quickEntryModal.js";
import { logout } from "../services/authService.js";
import { showToast } from "./toast.js";

let listenersGlobaisRegistrados = false;

function iconeTema(tema) {
  if (tema === "dark") return "moon";
  if (tema === "light") return "sun";
  return "monitor";
}

function atualizarIconeTema() {
  const btn = document.getElementById("fs-theme-toggle");
  if (!btn) return;
  const atual = obterTemaSalvo();
  btn.innerHTML = `<i data-lucide="${iconeTema(atual)}" class="w-[18px] h-[18px]"></i>`;
  btn.title = atual === "dark" ? "Tema: Escuro" : atual === "light" ? "Tema: Claro" : "Tema: Automático";
  if (window.lucide) window.lucide.createIcons();
}

export function renderNavbar(usuario) {
  const raiz = document.getElementById("navbar-root");
  if (!raiz) return;

  const nome = usuario?.nome || usuario?.email || "Usuário";
  const email = usuario?.email || "";
  const foto = usuario?.foto || null;
  const iniciais = nome.trim().charAt(0).toUpperCase() || "?";
  const temaAtual = obterTemaSalvo();

  raiz.innerHTML = `
    <header class="fs-glass" style="
      position:sticky; top:0; z-index:40; height:var(--fs-topbar-h);
      display:flex; align-items:center; justify-content:space-between; gap:12px;
      padding:0 16px; border-bottom:1px solid var(--fs-border);
    ">
      <div style="display:flex;align-items:center;gap:10px;flex:1;min-width:0;">
        <button id="fs-menu-btn" type="button" class="fs-btn fs-btn-ghost fs-btn-icon lg:hidden" aria-label="Abrir menu">
          <i data-lucide="menu" class="w-5 h-5"></i>
        </button>

        <button id="fs-search-trigger" type="button"
          class="fs-input"
          aria-label="Abrir busca global"
          style="display:flex;align-items:center;justify-content:space-between;gap:10px;max-width:380px;text-align:left;cursor:pointer;color:var(--fs-text-muted);padding:9px 12px;background:var(--fs-surface-2);border-color:var(--fs-border);">
          <span style="display:flex;align-items:center;gap:8px;min-width:0;">
            <i data-lucide="search" class="w-4 h-4 shrink-0"></i>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:0.83rem;">Buscar ou executar ação...</span>
          </span>
          <span class="fs-kbd hidden sm:inline-flex">Ctrl+K</span>
        </button>
      </div>

      <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
        <button id="fs-navbar-quick-add" type="button" class="fs-btn fs-btn-primary fs-btn-sm hidden sm:inline-flex">
          <i data-lucide="plus" class="w-4 h-4"></i>
          <span>Novo lançamento</span>
        </button>

        <button id="fs-theme-toggle" type="button" class="fs-btn fs-btn-ghost fs-btn-icon" aria-label="Alternar tema" title="Alternar tema">
          <i data-lucide="${iconeTema(temaAtual)}" class="w-[18px] h-[18px]"></i>
        </button>

        <div style="position:relative;">
          <button id="fs-user-menu-btn" type="button" class="fs-btn fs-btn-ghost" style="padding:4px 6px;gap:6px;" aria-haspopup="menu" aria-expanded="false">
            ${
              foto
                ? `<img src="${esc(foto)}" alt="${esc(nome)}" style="width:32px;height:32px;border-radius:50%;object-fit:cover;" />`
                : `<div style="width:32px;height:32px;border-radius:50%;background:var(--fs-gradient);color:#fff;display:grid;place-items:center;font-weight:700;font-size:0.82rem;">${esc(iniciais)}</div>`
            }
            <i data-lucide="chevron-down" class="w-4 h-4 hidden sm:block" style="color:var(--fs-text-muted);"></i>
          </button>

          <div id="fs-user-menu" class="fs-surface fs-animate-in" role="menu"
            style="display:none;position:absolute;right:0;top:calc(100% + 8px);width:236px;padding:8px;z-index:60;box-shadow:var(--fs-shadow-lg);">
            <div style="padding:8px 10px 10px;border-bottom:1px solid var(--fs-border);margin-bottom:6px;">
              <p style="font-weight:600;font-size:0.85rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(nome)}</p>
              <p style="font-size:0.74rem;color:var(--fs-text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(email)}</p>
            </div>
            <a href="profile.html" role="menuitem" class="fs-btn fs-btn-ghost" style="width:100%;justify-content:flex-start;font-size:0.83rem;">
              <i data-lucide="user-circle" class="w-4 h-4"></i> Perfil
            </a>
            <a href="categories.html" role="menuitem" class="fs-btn fs-btn-ghost" style="width:100%;justify-content:flex-start;font-size:0.83rem;">
              <i data-lucide="tags" class="w-4 h-4"></i> Categorias
            </a>
            <a href="settings.html" role="menuitem" class="fs-btn fs-btn-ghost" style="width:100%;justify-content:flex-start;font-size:0.83rem;">
              <i data-lucide="settings" class="w-4 h-4"></i> Configurações
            </a>
            <div style="height:1px;background:var(--fs-border);margin:6px 0;"></div>
            <button id="fs-logout-btn" type="button" role="menuitem" class="fs-btn fs-btn-ghost" style="width:100%;justify-content:flex-start;font-size:0.83rem;color:var(--fs-rose);">
              <i data-lucide="log-out" class="w-4 h-4"></i> Sair
            </button>
          </div>
        </div>
      </div>
    </header>
  `;

  if (window.lucide) window.lucide.createIcons();

  document.getElementById("fs-menu-btn")?.addEventListener("click", alternarSidebarMobile);
  document.getElementById("fs-search-trigger")?.addEventListener("click", () => abrirCommandPalette());
  document.getElementById("fs-navbar-quick-add")?.addEventListener("click", () => abrirLancamentoRapido());

  const menuBtn = document.getElementById("fs-user-menu-btn");
  const menu = document.getElementById("fs-user-menu");
  menuBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    const aberto = menu.style.display === "block";
    menu.style.display = aberto ? "none" : "block";
    menuBtn.setAttribute("aria-expanded", String(!aberto));
  });

  document.getElementById("fs-theme-toggle")?.addEventListener("click", () => {
    const atual = obterTemaSalvo();
    const proximo = atual === "light" ? "dark" : atual === "dark" ? "system" : "light";
    aplicarTema(proximo);
  });

  document.getElementById("fs-logout-btn")?.addEventListener("click", async () => {
    try {
      await logout();
      window.location.href = "../index.html";
    } catch (err) {
      console.error(err);
      showToast("Não foi possível sair. Tente novamente.", "error");
    }
  });

  if (!listenersGlobaisRegistrados) {
    listenersGlobaisRegistrados = true;

    document.addEventListener("click", (e) => {
      const m = document.getElementById("fs-user-menu");
      const b = document.getElementById("fs-user-menu-btn");
      if (m && b && !b.contains(e.target) && !m.contains(e.target)) {
        m.style.display = "none";
        b.setAttribute("aria-expanded", "false");
      }
    });

    window.addEventListener("finscore:theme-changed", atualizarIconeTema);
  }
}
