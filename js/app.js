/**
 * js/app.js
 * ---------------------------------------------------------
 * Ponto de entrada único das páginas autenticadas.
 * Garante execução única do callback de carga, aplica tema,
 * monta Sidebar, Navbar, Bottom Nav Mobile e registra Ctrl+K.
 * ---------------------------------------------------------
 */
import { exigirAutenticacao } from "./modules/auth.js";
import { renderNavbar } from "../components/navbar.js";
import { renderSidebar } from "../components/sidebar.js";
import { renderMobileNav } from "../components/mobileNav.js";
import { registrarAtalhoCommandPalette } from "../components/commandPalette.js";
import {
  aplicarTema,
  obterTemaSalvo,
  iniciarListenerTemaSistema,
} from "./modules/utils.js";

aplicarTema(obterTemaSalvo());
iniciarListenerTemaSistema();
registrarAtalhoCommandPalette();

let inicializado = false;

/**
 * @param {string} paginaAtiva
 * @param {(user: object) => void} aoCarregar
 */
export function iniciarPagina(paginaAtiva, aoCarregar) {
  exigirAutenticacao((user) => {
    if (inicializado) return;
    inicializado = true;

    renderSidebar(paginaAtiva);
    renderNavbar({
      nome: user.user_metadata?.display_name || user.email,
      email: user.email,
      foto: user.user_metadata?.avatar_url || null,
    });
    renderMobileNav(paginaAtiva);

    document.body.classList.add("fs-authenticated");

    if (typeof aoCarregar === "function") {
      aoCarregar(user);
    }
  });
}
