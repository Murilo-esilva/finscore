/**
 * components/modal.js
 * ---------------------------------------------------------
 * Modal reutilizável e diálogo de confirmação próprio
 * (substitui window.confirm em toda a aplicação).
 * Todos os textos dinâmicos são escapados contra XSS.
 * ---------------------------------------------------------
 */
import { esc } from "../js/modules/utils.js";

let modalAtual = null;

/**
 * Abre um modal com conteúdo HTML controlado.
 * @param {{titulo: string, subtitulo?: string, conteudoHTML: string, maxWidth?: string, aoFechar?: () => void}} opcoes
 * @returns {{fechar: () => void, elemento: HTMLElement}}
 */
export function abrirModal({ titulo, subtitulo = "", conteudoHTML, maxWidth = "480px", aoFechar }) {
  fecharModal();

  const backdrop = document.createElement("div");
  backdrop.className = "fs-modal-backdrop";

  const tituloSeguro = esc(titulo);
  const subtituloHTML = subtitulo
    ? `<p style="font-size:0.78rem;color:var(--fs-text-muted);margin-top:3px;">${esc(subtitulo)}</p>`
    : "";

  backdrop.innerHTML = `
    <div class="fs-modal-dialog fs-animate-in" role="dialog" aria-modal="true" aria-label="${tituloSeguro}"
      style="max-width:${esc(maxWidth)};">
      <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:18px;">
        <div style="min-width:0;">
          <h3 class="fs-display" style="font-size:1.1rem;font-weight:700;">${tituloSeguro}</h3>
          ${subtituloHTML}
        </div>
        <button type="button" data-fs-modal-close class="fs-btn fs-btn-ghost fs-btn-icon" aria-label="Fechar">
          <i data-lucide="x" class="w-4 h-4"></i>
        </button>
      </div>
      <div>${conteudoHTML}</div>
    </div>
  `;

  document.body.appendChild(backdrop);
  if (window.lucide) window.lucide.createIcons();

  let fechado = false;
  const fechar = (notificar = true) => {
    if (fechado) return;
    fechado = true;
    backdrop.remove();
    document.removeEventListener("keydown", aoTeclaEsc);
    if (modalAtual?.elemento === backdrop) modalAtual = null;
    if (notificar && typeof aoFechar === "function") aoFechar();
  };

  function aoTeclaEsc(e) {
    if (e.key === "Escape") fechar(true);
  }

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) fechar(true);
  });
  backdrop.querySelector("[data-fs-modal-close]")?.addEventListener("click", () => fechar(true));
  document.addEventListener("keydown", aoTeclaEsc);

  modalAtual = { fechar, elemento: backdrop };
  return modalAtual;
}

export function fecharModal() {
  if (modalAtual) modalAtual.fechar(true);
}

/**
 * Modal de confirmação estilizado.
 * @param {{titulo?: string, mensagem: string, textoConfirmar?: string, textoCancelar?: string, variante?: 'danger'|'primary'|'success'}} opcoes
 * @returns {Promise<boolean>}
 */
export function confirmar({
  titulo = "Confirmar ação",
  mensagem,
  textoConfirmar = "Confirmar",
  textoCancelar = "Cancelar",
  variante = "danger",
}) {
  return new Promise((resolve) => {
    let resolvido = false;
    const finalizar = (valor) => {
      if (resolvido) return;
      resolvido = true;
      resolve(valor);
    };

    const classeBotao =
      variante === "danger"
        ? "fs-btn-danger"
        : variante === "success"
        ? "fs-btn-success"
        : "fs-btn-primary";

    const { fechar, elemento } = abrirModal({
      titulo,
      maxWidth: "440px",
      conteudoHTML: `
        <p style="color:var(--fs-text-secondary);font-size:0.88rem;line-height:1.55;margin-bottom:22px;">
          ${esc(mensagem)}
        </p>
        <div style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
          <button type="button" data-fs-cancel class="fs-btn fs-btn-secondary">${esc(textoCancelar)}</button>
          <button type="button" data-fs-confirm class="fs-btn ${classeBotao}">${esc(textoConfirmar)}</button>
        </div>
      `,
      aoFechar: () => finalizar(false),
    });

    elemento.querySelector("[data-fs-cancel]")?.addEventListener("click", () => {
      finalizar(false);
      fechar(false);
    });
    elemento.querySelector("[data-fs-confirm]")?.addEventListener("click", () => {
      finalizar(true);
      fechar(false);
    });

    requestAnimationFrame(() => elemento.querySelector("[data-fs-cancel]")?.focus());
  });
}
