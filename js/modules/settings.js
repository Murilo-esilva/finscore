/**
 * js/modules/settings.js
 * ---------------------------------------------------------
 * Configurações: tema (sincronizado ao vivo + Supabase),
 * preferências de projeção/fuso/moeda, reset de senha e logout.
 * ---------------------------------------------------------
 */
import { obterPreferencias, salvarPreferencias } from "../../services/preferencesService.js";
import { enviarResetSenha, logout } from "../../services/authService.js";
import { showToast } from "../../components/toast.js";
import { aplicarTema, obterTemaSalvo, traduzirErroSupabase } from "./utils.js";

function marcarBotaoTema(tema) {
  document.querySelectorAll(".fs-tema-opcao").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.tema === tema));
  });
}

export async function inicializarConfiguracoes(user) {
  marcarBotaoTema(obterTemaSalvo());

  window.addEventListener("finscore:theme-changed", (e) => {
    marcarBotaoTema(e.detail?.temaSalvo || obterTemaSalvo());
  });

  document.querySelectorAll(".fs-tema-opcao").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tema = btn.dataset.tema;
      aplicarTema(tema);
      marcarBotaoTema(tema);
      try {
        await salvarPreferencias({ theme: tema });
      } catch (err) {
        console.warn("Preferência de tema salva apenas localmente:", err);
      }
    });
  });

  try {
    const prefs = await obterPreferencias();
    document.getElementById("fs-pref-horizonte").value = String(prefs.projection_horizon_months || 12);
    document.getElementById("fs-pref-timezone").value = prefs.timezone || "America/Sao_Paulo";
    document.getElementById("fs-pref-currency").value = prefs.currency || "BRL";
  } catch (err) {
    console.warn("Usando preferências padrão:", err);
  }

  document.getElementById("fs-prefs-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const erroEl = document.getElementById("fs-prefs-erro");
    const submitBtn = document.getElementById("fs-prefs-save");
    if (erroEl) erroEl.hidden = true;
    if (submitBtn) submitBtn.disabled = true;

    try {
      await salvarPreferencias({
        projection_horizon_months: Number(document.getElementById("fs-pref-horizonte").value || 12),
        timezone: document.getElementById("fs-pref-timezone").value || "America/Sao_Paulo",
        currency: document.getElementById("fs-pref-currency").value || "BRL",
        theme: obterTemaSalvo(),
      });
      showToast("Preferências salvas no Supabase!", "success");
    } catch (err) {
      if (erroEl) {
        erroEl.hidden = false;
        erroEl.textContent = traduzirErroSupabase(err, "Não foi possível salvar as preferências.");
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  document.getElementById("fs-settings-reset-pw")?.addEventListener("click", async () => {
    if (!user?.email) return;
    try {
      await enviarResetSenha(user.email);
      showToast(`Link de redefinição enviado para ${user.email}.`, "success");
    } catch (err) {
      showToast(traduzirErroSupabase(err, "Não foi possível enviar o link."), "error");
    }
  });

  document.getElementById("fs-settings-logout")?.addEventListener("click", async () => {
    try {
      await logout();
      window.location.href = "../index.html";
    } catch (err) {
      showToast("Não foi possível sair. Tente novamente.", "error");
    }
  });
}
