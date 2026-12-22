/**
 * js/modules/profile.js
 * ---------------------------------------------------------
 * Gestão de Perfil 100% Supabase (sem Firebase).
 * ---------------------------------------------------------
 */
import { obterPerfil, salvarPerfil } from "../../services/profileService.js";
import { showToast } from "../../components/toast.js";
import { skeletonLinhas } from "../../components/loader.js";
import {
  formatarCentavos,
  formatarData,
  parseCentavosInput,
  traduzirErroSupabase,
} from "./utils.js";

let usuarioAtual = null;

function preencherUI(user, perfil) {
  const nome = perfil.display_name || user?.user_metadata?.display_name || user?.email?.split("@")[0] || "Usuário";
  const email = user?.email || "";
  const foto = user?.user_metadata?.avatar_url || null;

  document.getElementById("fs-profile-nome").textContent = nome;
  document.getElementById("fs-profile-email").textContent = email;

  const fotoEl = document.getElementById("fs-profile-foto");
  const iniciaisEl = document.getElementById("fs-profile-iniciais");
  if (foto) {
    fotoEl.src = foto;
    fotoEl.style.display = "block";
    iniciaisEl.style.display = "none";
  } else {
    iniciaisEl.textContent = nome.charAt(0).toUpperCase() || "?";
    iniciaisEl.style.display = "grid";
    fotoEl.style.display = "none";
  }

  document.getElementById("fs-profile-salario").textContent =
    perfil.monthly_income_cents > 0 ? formatarCentavos(perfil.monthly_income_cents) : "Não informado";
  document.getElementById("fs-profile-meta").textContent =
    perfil.monthly_budget_cents > 0 ? formatarCentavos(perfil.monthly_budget_cents) : "Não informado";
  document.getElementById("fs-profile-objetivo").textContent =
    perfil.savings_goal_cents > 0 ? formatarCentavos(perfil.savings_goal_cents) : "Não informado";
  document.getElementById("fs-profile-criado").textContent =
    perfil.created_at ? formatarData(perfil.created_at) : "—";

  // Preenche formulário de edição
  document.getElementById("fs-edit-nome").value = nome;
  document.getElementById("fs-edit-salario").value =
    perfil.monthly_income_cents > 0 ? (perfil.monthly_income_cents / 100).toFixed(2) : "";
  document.getElementById("fs-edit-meta").value =
    perfil.monthly_budget_cents > 0 ? (perfil.monthly_budget_cents / 100).toFixed(2) : "";
  document.getElementById("fs-edit-objetivo").value =
    perfil.savings_goal_cents > 0 ? (perfil.savings_goal_cents / 100).toFixed(2) : "";
}

export async function inicializarPerfil(user) {
  usuarioAtual = user;
  const skeleton = document.getElementById("fs-profile-skeleton");
  const conteudo = document.getElementById("fs-profile-conteudo");
  const erro = document.getElementById("fs-profile-erro");

  if (skeleton) skeleton.innerHTML = skeletonLinhas(4, 44);

  try {
    const perfil = await obterPerfil(user);
    preencherUI(user, perfil);
    if (skeleton) skeleton.style.display = "none";
    if (conteudo) conteudo.style.display = "block";
  } catch (err) {
    if (skeleton) skeleton.style.display = "none";
    if (erro) {
      erro.hidden = false;
      erro.textContent = traduzirErroSupabase(err, "Não foi possível carregar seu perfil.");
    }
  }

  const form = document.getElementById("fs-profile-form");
  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const erroForm = document.getElementById("fs-profile-form-erro");
    const submitBtn = document.getElementById("fs-profile-save-btn");
    if (erroForm) erroForm.hidden = true;
    if (submitBtn) submitBtn.disabled = true;

    try {
      const display_name = document.getElementById("fs-edit-nome").value.trim();
      const monthly_income_cents = parseCentavosInput(document.getElementById("fs-edit-salario").value);
      const monthly_budget_cents = parseCentavosInput(document.getElementById("fs-edit-meta").value);
      const savings_goal_cents = parseCentavosInput(document.getElementById("fs-edit-objetivo").value);

      const salvo = await salvarPerfil({
        display_name,
        monthly_income_cents,
        monthly_budget_cents,
        savings_goal_cents,
      });

      preencherUI(usuarioAtual, {
        ...salvo,
        display_name: salvo?.display_name || display_name,
        monthly_income_cents: Number(salvo?.monthly_income_cents ?? monthly_income_cents),
        monthly_budget_cents: Number(salvo?.monthly_budget_cents ?? monthly_budget_cents),
        savings_goal_cents: Number(salvo?.savings_goal_cents ?? savings_goal_cents),
      });

      showToast("Perfil salvo com sucesso!", "success");
    } catch (err) {
      if (erroForm) {
        erroForm.hidden = false;
        erroForm.textContent = traduzirErroSupabase(err, "Não foi possível salvar seu perfil.");
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}
