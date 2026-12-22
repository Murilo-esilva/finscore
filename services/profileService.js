import { exigirSupabase } from "../src/core/supabase/client.js";
import { atualizarNomeUsuario } from "./authService.js";

export async function obterPerfil(user = null) {
  const client = exigirSupabase();
  const fallbackNome = user?.user_metadata?.display_name || user?.email?.split("@")[0] || "";

  const { data, error } = await client.rpc("get_my_profile");
  if (error) throw error;

  const row = Array.isArray(data) ? data[0] : data;
  return {
    user_id: row?.id || row?.user_id || user?.id || null,
    display_name: row?.display_name || fallbackNome,
    monthly_income_cents: Number(row?.monthly_income_cents ?? 0),
    monthly_budget_cents: Number(row?.monthly_budget_cents ?? 0),
    savings_goal_cents: Number(row?.savings_goal_cents ?? 0),
    created_at: row?.created_at || user?.created_at || null,
    updated_at: row?.updated_at || null,
  };
}

export async function salvarPerfil({
  display_name,
  monthly_income_cents = 0,
  monthly_budget_cents = 0,
  savings_goal_cents = 0,
}) {
  const client = exigirSupabase();
  const nomeLimpo = String(display_name || "").trim();

  const { data, error } = await client.rpc("upsert_my_profile", {
    p_display_name: nomeLimpo || null,
    p_monthly_income_cents: Math.max(0, Math.round(Number(monthly_income_cents) || 0)),
    p_monthly_budget_cents: Math.max(0, Math.round(Number(monthly_budget_cents) || 0)),
    p_savings_goal_cents: Math.max(0, Math.round(Number(savings_goal_cents) || 0)),
  });

  if (error) throw error;

  if (nomeLimpo) {
    try {
      await atualizarNomeUsuario(nomeLimpo);
    } catch (metaErr) {
      console.warn("Não foi possível atualizar metadados de Auth:", metaErr);
    }
  }

  return Array.isArray(data) ? data[0] : data;
}
