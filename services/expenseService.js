import { exigirSupabase } from "../src/core/supabase/client.js";
import { listarContas, limparCacheContas, formatarSaldo, rotuloTipoConta } from "./accountService.js";
import { listarCategorias as listarCategoriasBase } from "./categoryService.js";
import { garantirRecorrenciasMaterializadas } from "./recurrenceSync.js";

export async function listarCategorias({ incluirArquivadas = false, force = false } = {}) {
  return listarCategoriasBase({ incluirArquivadas, force });
}

/**
 * Calcula receitas e despesas líquidas a partir de uma lista de transações,
 * excluindo saldo inicial e transferências, e compensando estornos (reversals).
 */
export function calcularResumoLiquido(transacoes = []) {
  let receitasCents = 0;
  let despesasCents = 0;
  let essenciaisCents = 0;
  let naoEssenciaisCents = 0;

  for (const item of transacoes || []) {
    if (
      item.kind === "opening_balance" ||
      item.kind === "transfer" ||
      item.kind === "adjustment" ||
      item.transfer_id
    ) {
      continue;
    }

    const amount = Number(item.amount_cents || 0);
    if (!amount) continue;

    if (item.kind === "reversal") {
      const reversedKind = item.metadata?.reversed_kind;
      if (reversedKind === "transfer") continue;
      if (reversedKind === "income" || (!reversedKind && item.direction === "debit")) {
        receitasCents -= amount;
      } else if (reversedKind === "expense" || (!reversedKind && item.direction === "credit")) {
        despesasCents -= amount;
        if (item.categoria?.is_essential) essenciaisCents -= amount;
        else if (item.categoria) naoEssenciaisCents -= amount;
      }
      continue;
    }

    if (item.kind === "income" || (!item.kind && item.direction === "credit")) {
      receitasCents += amount;
    } else if (item.kind === "expense" || (!item.kind && item.direction === "debit")) {
      despesasCents += amount;
      if (item.categoria?.is_essential) essenciaisCents += amount;
      else if (item.categoria) naoEssenciaisCents += amount;
    }
  }

  return {
    receitasCents: Math.max(0, receitasCents),
    despesasCents: Math.max(0, despesasCents),
    essenciaisCents: Math.max(0, essenciaisCents),
    naoEssenciaisCents: Math.max(0, naoEssenciaisCents),
  };
}

export async function listarLancamentos({ limite = 150 } = {}) {
  const client = exigirSupabase();
  const { data, error } = await client
    .from("transactions")
    .select(
      "id,account_id,category_id,kind,direction,amount_cents,occurred_on,budget_on,description,transfer_id,original_transaction_id,metadata,created_at"
    )
    .neq("kind", "opening_balance")
    .order("occurred_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limite);

  if (error) throw error;

  const [contas, categorias] = await Promise.all([
    listarContas(),
    listarCategorias({ incluirArquivadas: true }),
  ]);

  const contasPorId = new Map(contas.map((c) => [c.id, c]));
  const categoriasPorId = new Map(categorias.map((c) => [c.id, c]));
  const revertidosIds = new Set(
    (data || [])
      .filter((t) => t.kind === "reversal" && t.original_transaction_id)
      .map((t) => t.original_transaction_id)
  );

  return (data || []).map((item) => ({
    ...item,
    amount_cents: Number(item.amount_cents || 0),
    conta: contasPorId.get(item.account_id) || null,
    categoria: categoriasPorId.get(item.category_id) || null,
    ja_revertido: revertidosIds.has(item.id),
  }));
}

export async function listarLancamentosFuturos({ limite = 100 } = {}) {
  const client = exigirSupabase();

  await garantirRecorrenciasMaterializadas();

  const { data, error } = await client
    .from("commitments")
    .select(
      "id,account_id,category_id,kind,status,amount_cents,due_on,description,recurrence_rule_id,created_at"
    )
    .in("status", ["planned", "confirmed"])
    .order("due_on", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(limite);

  if (error) throw error;

  const [contas, categorias] = await Promise.all([
    listarContas(),
    listarCategorias({ incluirArquivadas: true }),
  ]);

  const contasPorId = new Map(contas.map((c) => [c.id, c]));
  const categoriasPorId = new Map(categorias.map((c) => [c.id, c]));

  return (data || []).map((item) => ({
    ...item,
    amount_cents: Number(item.amount_cents || 0),
    conta: contasPorId.get(item.account_id) || null,
    categoria: categoriasPorId.get(item.category_id) || null,
  }));
}

export async function criarLancamento({
  account_id,
  category_id,
  type,
  amount_cents,
  occurred_on,
  description,
}) {
  const client = exigirSupabase();

  if (!category_id) throw new Error("category_required_for_expense");

  const kind = type === "income" ? "income" : "expense";
  const direction = type === "income" ? "credit" : "debit";

  const { data, error } = await client.rpc("create_transaction", {
    p_account_id: account_id,
    p_kind: kind,
    p_direction: direction,
    p_amount_cents: Math.abs(Math.round(Number(amount_cents))),
    p_occurred_on: occurred_on,
    p_budget_on: occurred_on,
    p_description: description,
    p_category_id: category_id || null,
  });

  if (error) throw error;
  limparCacheContas();
  return data;
}

export async function atualizarLancamento({
  id,
  account_id,
  category_id,
  amount_cents,
  occurred_on,
  description,
  budget_on = null,
}) {
  const client = exigirSupabase();

  const { data, error } = await client.rpc("update_transaction", {
    p_id: id,
    p_account_id: account_id,
    p_category_id: category_id || null,
    p_amount_cents: Math.abs(Math.round(Number(amount_cents))),
    p_occurred_on: occurred_on,
    p_description: description,
    p_budget_on: budget_on || occurred_on,
  });

  if (error) throw error;
  limparCacheContas();
  return data;
}

export async function criarTransferencia({
  from_account_id,
  to_account_id,
  amount_cents,
  occurred_on,
  description = "Transferência entre contas",
}) {
  const client = exigirSupabase();

  if (!from_account_id || !to_account_id) {
    throw new Error("account_required");
  }
  if (from_account_id === to_account_id) {
    throw new Error("transfer_same_account");
  }

  const { data, error } = await client.rpc("create_transfer", {
    p_from_account_id: from_account_id,
    p_to_account_id: to_account_id,
    p_amount_cents: Math.abs(Math.round(Number(amount_cents))),
    p_occurred_on: occurred_on,
    p_description: String(description || "Transferência entre contas").trim() || "Transferência entre contas",
  });

  if (error) throw error;
  limparCacheContas();
  return data;
}

export async function criarLancamentoFuturo({
  account_id,
  category_id,
  type,
  amount_cents,
  due_on,
  description,
}) {
  const client = exigirSupabase();
  const kind = type === "income" ? "income" : "expense";

  const { data, error } = await client.rpc("create_commitment", {
    p_account_id: account_id || null,
    p_category_id: category_id || null,
    p_kind: kind,
    p_amount_cents: Math.abs(Math.round(Number(amount_cents))),
    p_due_on: due_on,
    p_description: description,
  });

  if (error) throw error;
  return data;
}

export async function reverterLancamento(id) {
  const client = exigirSupabase();

  const { data, error } = await client.rpc("reverse_transaction", {
    p_transaction_id: id,
  });

  if (error) throw error;
  limparCacheContas();
  return data;
}

export async function efetivarCompromisso({
  commitment_id,
  account_id = null,
  amount_cents = null,
  occurred_on = null,
  description = null,
  category_id = null,
}) {
  const client = exigirSupabase();

  const { data, error } = await client.rpc("settle_commitment", {
    p_commitment_id: commitment_id,
    p_account_id: account_id || null,
    p_amount_cents: amount_cents != null ? Math.abs(Math.round(Number(amount_cents))) : null,
    p_occurred_on: occurred_on || null,
    p_description: description || null,
    p_category_id: category_id || null,
  });

  if (error) throw error;
  limparCacheContas();
  return data;
}

/**
 * Importa múltiplos lançamentos em 1 único round-trip HTTP.
 * @param {{account_id: string, items: Array<{type: string, amount_cents: number, occurred_on: string, description: string, category_id: string|null}>}} params
 */
export async function criarLancamentosEmLote({ account_id, items = [] }) {
  const client = exigirSupabase();
  if (!account_id) throw new Error("account_required");
  if (!Array.isArray(items) || !items.length) {
    return { inserted: 0, failed: 0, errors: [] };
  }

  const payload = items.map((item) => ({
    type: item.type === "income" ? "income" : "expense",
    amount_cents: Math.abs(Math.round(Number(item.amount_cents) || 0)),
    occurred_on: item.occurred_on,
    description: String(item.description || "").trim() || "Lançamento importado",
    category_id: item.category_id || null,
  }));

  const { data, error } = await client.rpc("create_transactions_batch", {
    p_account_id: account_id,
    p_items: payload,
  });

  if (error) throw error;
  limparCacheContas();
  return data;
}

export { formatarSaldo, rotuloTipoConta };
