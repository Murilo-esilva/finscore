/**
 * services/recurrenceSync.js
 * ---------------------------------------------------------
 * Evita chamar a RPC `materialize_my_recurrences` em toda
 * troca de tela. Mantém um throttle curto em sessionStorage
 * (5 minutos) e invalida automaticamente quando o usuário
 * altera recorrências ou preferências de projeção/fuso.
 * ---------------------------------------------------------
 */
import { exigirSupabase } from "../src/core/supabase/client.js";

const STORAGE_KEY = "fs-last-materialize";
const TTL_MS = 5 * 60 * 1000;
let inflight = null;

function lerEstado() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.ts === "number" ? parsed : null;
  } catch {
    return null;
  }
}

function gravarEstado(ts, uid) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ts, uid: uid || null }));
  } catch {
    // sessionStorage pode estar indisponível em modo restrito
  }
}

export function invalidarMaterializacao() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignora erro de storage
  }
}

/**
 * Garante que as recorrências do usuário estejam materializadas,
 * executando a RPC no máximo uma vez a cada 5 minutos por sessão
 * (a menos que `force: true`).
 */
export async function garantirRecorrenciasMaterializadas({ force = false } = {}) {
  const client = exigirSupabase();
  let uid = null;
  try {
    const { data } = await client.auth.getSession();
    uid = data?.session?.user?.id || null;
  } catch {
    uid = null;
  }

  if (!force) {
    const estado = lerEstado();
    if (
      estado &&
      Date.now() - estado.ts < TTL_MS &&
      (!uid || estado.uid === uid)
    ) {
      return;
    }
  }

  if (inflight) {
    return inflight;
  }

  inflight = (async () => {
    const { error } = await client.rpc("materialize_my_recurrences");
    if (error) throw error;
    gravarEstado(Date.now(), uid);
  })();

  try {
    await inflight;
  } finally {
    inflight = null;
  }
}
