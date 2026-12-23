import { exigirSupabase } from "../src/core/supabase/client.js";
import { formatarCentavos } from "../js/modules/utils.js";

let contasCache = null;
let contasCacheAt = 0;
let contasPromise = null;
const CONTAS_CACHE_TTL = 10000;

export function limparCacheContas() {
  contasCache = null;
  contasCacheAt = 0;
}

export async function listarContas({ force = false } = {}) {
  const agora = Date.now();

  if (!force && contasCache && agora - contasCacheAt < CONTAS_CACHE_TTL) {
    return contasCache;
  }

  if (!force && contasPromise) {
    return contasPromise;
  }

  const client = exigirSupabase();

  contasPromise = (async () => {
    const { data, error } = await client.rpc("list_my_accounts_with_balance");
    if (error) throw error;

    contasCache = (data || []).map((conta) => ({
      ...conta,
      opening_balance_cents: Number(conta.opening_balance_cents ?? 0),
      balance_cents: Number(conta.balance_cents ?? 0),
    }));

    contasCacheAt = Date.now();
    return contasCache;
  })();

  try {
    return await contasPromise;
  } finally {
    contasPromise = null;
  }
}

export async function criarConta({
  name,
  account_type,
  opening_balance_cents = 0,
  opening_balance_on,
  include_in_cash = true,
  include_in_net_worth = true,
  color = null,
}) {
  const client = exigirSupabase();

  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData?.session?.user) {
    throw new Error("not_authenticated");
  }

  const efetivoIncludeCash = account_type === "credit_card" ? false : include_in_cash !== false;

  const { data, error } = await client.rpc("create_account", {
    p_name: name,
    p_type: account_type,
    p_opening_cents: Math.round(Number(opening_balance_cents) || 0),
    p_opening_on: opening_balance_on,
    p_include_in_cash: efetivoIncludeCash,
    p_include_in_net_worth: include_in_net_worth !== false,
    p_color: color || null,
  });

  if (error) throw error;
  limparCacheContas();
  return data;
}

export async function atualizarConta({
  id,
  name,
  account_type,
  include_in_cash = true,
  include_in_net_worth = true,
  color = null,
}) {
  const client = exigirSupabase();
  const efetivoIncludeCash = account_type === "credit_card" ? false : include_in_cash !== false;

  const { data, error } = await client.rpc("update_account", {
    p_id: id,
    p_name: name,
    p_type: account_type,
    p_include_in_cash: efetivoIncludeCash,
    p_include_in_net_worth: include_in_net_worth !== false,
    p_color: color || null,
  });

  if (error) throw error;
  limparCacheContas();
  return data;
}

export async function ajustarSaldoConta({
  id,
  target_balance_cents,
  reason = "Ajuste manual de saldo",
}) {
  const client = exigirSupabase();

  const { data, error } = await client.rpc("adjust_account_balance", {
    p_account_id: id,
    p_target_balance_cents: Math.round(Number(target_balance_cents) || 0),
    p_reason: String(reason || "Ajuste manual de saldo").trim() || "Ajuste manual de saldo",
  });

  if (error) throw error;
  limparCacheContas();
  return data;
}

export async function excluirConta(id) {
  const client = exigirSupabase();

  const { data, error } = await client.rpc("delete_account", {
    p_id: id,
  });

  if (error) throw error;
  limparCacheContas();
  return data;
}

export function formatarSaldo(cents = 0, currency = "BRL") {
  return formatarCentavos(cents, currency);
}

export function rotuloTipoConta(type) {
  return (
    {
      checking: "Conta corrente",
      cash: "Dinheiro",
      savings: "Poupança",
      investment: "Investimentos",
      credit_card: "Cartão de crédito",
    }[type] || type || "Conta"
  );
}

export function iconeTipoConta(type) {
  return (
    {
      checking: "landmark",
      cash: "banknote",
      savings: "piggy-bank",
      investment: "trending-up",
      credit_card: "credit-card",
    }[type] || "wallet"
  );
}
