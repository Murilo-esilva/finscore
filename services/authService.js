import { exigirSupabase } from "../src/core/supabase/client.js";
import { resolverRota } from "../js/modules/utils.js";
import { invalidarMaterializacao } from "./recurrenceSync.js";

export async function loginComEmailSenha(email, senha) {
  const client = exigirSupabase();
  const { data, error } = await client.auth.signInWithPassword({
    email: String(email || "").trim(),
    password: senha,
  });
  if (error) throw error;
  return data.user;
}

export async function cadastrarComEmailSenha(nome, email, senha) {
  const client = exigirSupabase();
  const { data, error } = await client.auth.signUp({
    email: String(email || "").trim(),
    password: senha,
    options: { data: { display_name: String(nome || "").trim() } },
  });
  if (error) throw error;
  return { user: data.user, session: data.session };
}

export async function enviarResetSenha(email) {
  const client = exigirSupabase();
  const { error } = await client.auth.resetPasswordForEmail(String(email || "").trim(), {
    redirectTo: resolverRota("index.html"),
  });
  if (error) throw error;
}

export async function atualizarNomeUsuario(nome) {
  const client = exigirSupabase();
  const { data, error } = await client.auth.updateUser({
    data: { display_name: String(nome || "").trim() },
  });
  if (error) throw error;
  return data.user;
}

export async function logout() {
  const client = exigirSupabase();
  invalidarMaterializacao();
  const { error } = await client.auth.signOut();
  if (error) throw error;
}

export async function obterSessaoAtual() {
  const client = exigirSupabase();
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  return data.session || null;
}

/**
 * Observa mudanças de autenticação disparando o callback de forma deduplicada
 * para evitar double-boot em páginas internas.
 */
export function observarAuth(callback) {
  let ativo = true;
  let inicialEntregue = false;
  let ultimoUserId = undefined;
  const client = exigirSupabase();

  const emitir = (user) => {
    if (!ativo) return;
    const uid = user?.id || null;
    if (inicialEntregue && uid === ultimoUserId) return;
    inicialEntregue = true;
    ultimoUserId = uid;
    callback(user || null);
  };

  client.auth
    .getSession()
    .then(({ data }) => {
      emitir(data?.session?.user || null);
    })
    .catch(() => {
      emitir(null);
    });

  const { data } = client.auth.onAuthStateChange((_event, session) => {
    emitir(session?.user || null);
  });

  return () => {
    ativo = false;
    data?.subscription?.unsubscribe();
  };
}

export function mensagemDeErroAuth(error) {
  const mensagem = String(error?.message || error || "").toLowerCase();
  if (mensagem.includes("invalid login credentials")) return "E-mail ou senha incorretos.";
  if (mensagem.includes("user already registered")) return "Este e-mail já está cadastrado.";
  if (mensagem.includes("password should be at least")) return "A senha precisa ter pelo menos 6 caracteres.";
  if (mensagem.includes("password")) return "A senha informada não atende aos requisitos.";
  if (mensagem.includes("invalid email")) return "E-mail inválido.";
  if (mensagem.includes("email not confirmed")) return "Confirme seu e-mail antes de entrar.";
  if (mensagem.includes("rate limit")) return "Muitas tentativas. Aguarde alguns instantes e tente novamente.";
  if (mensagem.includes("network") || mensagem.includes("failed to fetch")) {
    return "Falha de conexão. Verifique sua internet.";
  }
  return error?.message || "Não foi possível concluir a operação. Tente novamente.";
}
