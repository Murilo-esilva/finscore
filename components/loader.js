/**
 * components/loader.js
 * ---------------------------------------------------------
 * Overlay global de carregamento e geradores de skeleton.
 * ---------------------------------------------------------
 */

function obterOverlay() {
  let overlay = document.getElementById("fs-loader-overlay");
  if (!overlay) {
    overlay = document.createElement("div");
    overlay.id = "fs-loader-overlay";
    overlay.style.cssText = `
      position:fixed; inset:0; z-index:10040; display:none;
      align-items:center; justify-content:center;
      background:rgba(10,14,23,0.4); backdrop-filter:blur(2px);
    `;
    overlay.innerHTML = `
      <div style="width:42px;height:42px;border-radius:50%;
        border:3px solid rgba(255,255,255,0.3);
        border-top-color:#fff; animation:fs-spin 700ms linear infinite;"></div>
    `;
    document.body.appendChild(overlay);

    if (!document.getElementById("fs-spin-style")) {
      const style = document.createElement("style");
      style.id = "fs-spin-style";
      style.textContent = "@keyframes fs-spin { to { transform: rotate(360deg); } }";
      document.head.appendChild(style);
    }
  }
  return overlay;
}

export function mostrarLoader() {
  obterOverlay().style.display = "flex";
}

export function esconderLoader() {
  const overlay = document.getElementById("fs-loader-overlay");
  if (overlay) overlay.style.display = "none";
}

export async function comLoader(promise) {
  mostrarLoader();
  try {
    return await promise;
  } finally {
    esconderLoader();
  }
}

export function skeletonLinhas(qtd = 3, alturaPx = 56) {
  return Array.from({ length: Math.max(1, Number(qtd) || 3) })
    .map(
      () =>
        `<div class="fs-skeleton" style="height:${Number(alturaPx) || 56}px;width:100%;margin-bottom:10px;"></div>`
    )
    .join("");
}

export function skeletonCards(qtd = 3, alturaPx = 110) {
  return Array.from({ length: Math.max(1, Number(qtd) || 3) })
    .map(
      () =>
        `<div class="fs-skeleton" style="height:${Number(alturaPx) || 110}px;width:100%;border-radius:var(--fs-radius-lg);"></div>`
    )
    .join("");
}
