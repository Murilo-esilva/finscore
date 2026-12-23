import { exigirSupabase } from "../src/core/supabase/client.js";
import { obterTemaSalvo } from "../js/modules/utils.js";
import { invalidarMaterializacao } from "./recurrenceSync.js";

export async function obterPreferencias() {
  const client = exigirSupabase();
  const { data, error } = await client.rpc("get_my_preferences");
  if (error) throw error;

  const row = Array.isArray(data) ? data[0] : data;
  return {
    user_id: row?.user_id || null,
    timezone: row?.timezone || "America/Sao_Paulo",
    projection_horizon_months: Number(row?.projection_horizon_months ?? 12),
    currency: row?.currency || "BRL",
    theme: row?.theme || obterTemaSalvo() || "system",
    updated_at: row?.updated_at || null,
  };
}

export async function salvarPreferencias({
  projection_horizon_months = null,
  timezone = null,
  currency = null,
  theme = null,
}) {
  const client = exigirSupabase();
  const payload = {
    p_projection_horizon_months:
      projection_horizon_months != null ? Math.min(120, Math.max(1, Number(projection_horizon_months))) : null,
    p_timezone: timezone || null,
    p_currency: currency || null,
    p_theme: theme || null,
  };

  const { data, error } = await client.rpc("upsert_my_preferences", payload);
  if (error) throw error;
  if (projection_horizon_months != null || timezone != null) {
    invalidarMaterializacao();
  }
  return Array.isArray(data) ? data[0] : data;
}
