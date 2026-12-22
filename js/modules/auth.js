/**
 * modules/auth.js
 * ---------------------------------------------------------
 * Controlador da tela de autenticação (index.html) e guarda
 * de rotas das páginas internas.
 * ---------------------------------------------------------
 */
import {
  loginComEmailSenha,
  cadastrarComEmailSenha,
  enviarResetSenha,
  observarAuth,
  mensagemDeErroAuth,
} from "../../services/authService.js";
import { showToast } from "../../components/toast.js";
import { comLoader } from "../../components/loader.js";
import { qs } from "./utils.js";

/**
 * Protege páginas internas: redireciona para o login se não
 * houver usuário autenticado.
 */
export function exigirAutenticacao(aoAutenticar) {
  observarAuth((user) => {
    if (!user) {
      window.location.href = "../index.html";
      return;
    }
    aoAutenticar(user);
  });
}

/**
 * Inicializa a página de login/cadastro (index.html).
 */
export function inicializarPaginaDeLogin() {
  observarAuth((user) => {
    if (user) window.location.href = "pages/dashboard.html";
  });

  let modoCadastro = false;

  const form = qs("#fs-auth-form");
  const nomeWrapper = qs("#fs-campo-nome");
  const nomeInput = qs("#fs-input-nome");
  const tituloForm = qs("#fs-auth-titulo");
  const subtituloForm = qs("#fs-auth-subtitulo");
  const botaoSubmit = qs("#fs-auth-submit");
  const linkAlternar = qs("#fs-auth-alternar");
  const linkEsqueciSenha = qs("#fs-esqueci-senha");
  const erroBox = qs("#fs-auth-erro");
  const sucessoBox = qs("#fs-auth-sucesso");

  function limparAvisos() {
    if (erroBox) {
      erroBox.hidden = true;
      erroBox.textContent = "";
    }
    if (sucessoBox) {
      sucessoBox.hidden = true;
      sucessoBox.textContent = "";
    }
  }

  function mostrarErro(msg) {
    if (erroBox) {
      erroBox.textContent = msg;
      erroBox.hidden = false;
    } else {
      showToast(msg, "error");
    }
  }

  function atualizarModo() {
    limparAvisos();
    if (nomeWrapper) nomeWrapper.style.display = modoCadastro ? "block" : "none";
    if (nomeInput) nomeInput.required = modoCadastro;
    if (tituloForm) tituloForm.textContent = modoCadastro ? "Crie sua conta" : "Bem-vindo de volta";
    if (subtituloForm) {
      subtituloForm.textContent = modoCadastro
        ? "Comece a acompanhar seu caixa e seu FinScore."
        : "Acesse seu painel de controle financeiro.";
    }
    if (botaoSubmit) botaoSubmit.textContent = modoCadastro ? "Criar conta" : "Entrar";
    if (linkAlternar) {
      linkAlternar.textContent = modoCadastro
        ? "Já tem uma conta? Entrar"
        : "Ainda não tem conta? Cadastre-se";
    }
    if (linkEsqueciSenha) {
      linkEsqueciSenha.style.display = modoCadastro ? "none" : "inline";
    }
  }

  linkAlternar?.addEventListener("click", (e) => {
    e.preventDefault();
    modoCadastro = !modoCadastro;
    atualizarModo();
  });

  linkEsqueciSenha?.addEventListener("click", async (e) => {
    e.preventDefault();
    limparAvisos();
    const email = qs("#fs-input-email")?.value?.trim();
    if (!email) {
      mostrarErro("Digite seu e-mail para receber o link de redefinição.");
      qs("#fs-input-email")?.focus();
      return;
    }
    try {
      await comLoader(enviarResetSenha(email));
      if (sucessoBox) {
        sucessoBox.textContent = "Enviamos um link de redefinição para seu e-mail.";
        sucessoBox.hidden = false;
      }
      showToast("Link de redefinição enviado!", "success");
    } catch (err) {
      mostrarErro(mensagemDeErroAuth(err));
    }
  });

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    limparAvisos();

    const nome = nomeInput?.value?.trim() || "";
    const email = qs("#fs-input-email")?.value?.trim() || "";
    const senha = qs("#fs-input-senha")?.value || "";

    if (modoCadastro && !nome) {
      mostrarErro("Informe seu nome para criar a conta.");
      return;
    }

    if (botaoSubmit) botaoSubmit.disabled = true;

    try {
      if (modoCadastro) {
        const { session } = await comLoader(cadastrarComEmailSenha(nome, email, senha));
        if (!session) {
          if (sucessoBox) {
            sucessoBox.textContent = "Conta criada! Verifique seu e-mail para confirmar o acesso antes de entrar.";
            sucessoBox.hidden = false;
          }
          showToast("Confirme seu e-mail para continuar.", "info");
          modoCadastro = false;
          atualizarModo();
          return;
        }
        showToast("Conta criada com sucesso!", "success");
      } else {
        await comLoader(loginComEmailSenha(email, senha));
      }

      window.location.href = "pages/dashboard.html";
    } catch (err) {
      mostrarErro(mensagemDeErroAuth(err));
    } finally {
      if (botaoSubmit) botaoSubmit.disabled = false;
    }
  });

  atualizarModo();
}
