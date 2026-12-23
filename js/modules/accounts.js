import {
  listarContas,
  criarConta,
  atualizarConta,
  ajustarSaldoConta,
  excluirConta,
  formatarSaldo,
  rotuloTipoConta,
  iconeTipoConta,
} from "../../services/accountService.js";
import { abrirLancamentoRapido } from "../../components/quickEntryModal.js";
import { abrirModal, confirmar } from "../../components/modal.js";
import { showToast } from "../../components/toast.js";
import { skeletonLinhas } from "../../components/loader.js";
import { esc, hojeISO, corParaBgSuave, parseCentavosInput, traduzirErroSupabase } from "./utils.js";

let contasDisponiveis = [];
let listenerDataRegistrado = false;

function abrirModalConta(conta = null) {
  const modal = document.getElementById("fs-modal-conta");
  const form = document.getElementById("fs-form-conta");
  const erro = document.getElementById("fs-form-conta-erro");
  if (!modal || !form) return;

  form.reset();
  if (erro) {
    erro.hidden = true;
    erro.textContent = "";
  }

  const titulo = document.getElementById("fs-titulo-conta");
  const descricao = document.getElementById("fs-descricao-conta");
  const saldo = document.getElementById("fs-conta-saldo");
  const data = document.getElementById("fs-conta-data");
  const tipo = document.getElementById("fs-conta-tipo");
  const cash = document.getElementById("fs-conta-caixa");
  const patrimonio = document.getElementById("fs-conta-patrimonio");
  const color = document.getElementById("fs-conta-cor");
  const id = document.getElementById("fs-conta-id");

  const isEdicao = Boolean(conta);
  id.value = conta?.id || "";
  titulo.textContent = isEdicao ? "Editar conta" : "Nova conta";
  descricao.textContent = isEdicao
    ? "Atualize os dados da conta sem apagar seu histórico."
    : "Cadastre onde seu dinheiro está.";

  document.getElementById("fs-btn-salvar-conta").textContent = isEdicao
    ? "Salvar alterações"
    : "Salvar conta";

  document.getElementById("fs-conta-nome").value = conta?.name || "";
  tipo.value = conta?.type || "checking";
  cash.checked = conta ? conta.include_in_cash !== false : true;
  patrimonio.checked = conta ? conta.include_in_net_worth !== false : true;
  color.value = conta?.color || "#4F46E5";

  saldo.value = "0";
  saldo.closest("label").hidden = isEdicao;
  data.closest("label").hidden = isEdicao;
  if (!isEdicao) data.value = hojeISO();

  aplicarRegraTipoConta();
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  modal.style.display = "flex";
  requestAnimationFrame(() => document.getElementById("fs-conta-nome")?.focus());
}

function fecharModalConta(event) {
  event?.preventDefault();
  const modal = document.getElementById("fs-modal-conta");
  const form = document.getElementById("fs-form-conta");
  const erro = document.getElementById("fs-form-conta-erro");
  if (!modal) return;
  modal.setAttribute("aria-hidden", "true");
  modal.style.display = "none";
  modal.hidden = true;
  form?.reset();
  if (erro) erro.hidden = true;
}

function abrirModalAjustarSaldo(conta) {
  const saldoAtualCents = Number(conta.balance_cents || 0);
  const valorInicial = (saldoAtualCents / 100).toFixed(2);

  const { fechar, elemento } = abrirModal({
    titulo: `Ajustar saldo — ${conta.name}`,
    subtitulo: "Informe o saldo real que aparece no aplicativo do seu banco.",
    maxWidth: "460px",
    conteudoHTML: `
      <form id="fs-adjust-form" style="display:flex;flex-direction:column;gap:14px;">
        <div id="fs-adjust-erro" class="fs-alert-error" hidden role="alert"></div>

        <div style="padding:12px 14px;border-radius:var(--fs-radius-sm);background:var(--fs-surface-2);display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:0.78rem;color:var(--fs-text-muted);">Saldo atual no FinScore</span>
          <strong class="fs-mono" style="font-size:0.95rem;">${formatarSaldo(saldoAtualCents)}</strong>
        </div>

        <label>
          <span class="fs-label">Novo saldo real (R$)</span>
          <input id="fs-adjust-valor" class="fs-input fs-mono" type="number" step="0.01" inputmode="decimal" value="${esc(valorInicial)}" required />
          <small style="display:block;font-size:0.7rem;color:var(--fs-text-muted);margin-top:4px;">Use valor negativo se a conta estiver no cheque especial (ex.: -84.26).</small>
        </label>

        <div id="fs-adjust-diff-box" style="padding:10px 14px;border-radius:var(--fs-radius-sm);border:1px solid var(--fs-border);display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:0.78rem;color:var(--fs-text-muted);">Ajuste que será lançado</span>
          <strong id="fs-adjust-diff" class="fs-mono" style="font-size:0.9rem;">R$ 0,00</strong>
        </div>

        <label>
          <span class="fs-label">Motivo (opcional)</span>
          <input id="fs-adjust-motivo" class="fs-input" type="text" maxlength="120" placeholder="Ex.: Conciliação com extrato do banco" />
        </label>

        <p style="font-size:0.72rem;color:var(--fs-text-muted);line-height:1.45;">
          Um lançamento de <strong>Ajuste de saldo</strong> será criado com a diferença exata, sem distorcer seus gráficos de receitas e despesas.
        </p>

        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:4px;">
          <button type="button" data-adjust-cancel class="fs-btn fs-btn-secondary">Cancelar</button>
          <button id="fs-adjust-submit" type="submit" class="fs-btn fs-btn-primary">Salvar novo saldo</button>
        </div>
      </form>
    `,
  });

  const q = (s) => elemento.querySelector(s);
  const inputValor = q("#fs-adjust-valor");
  const diffEl = q("#fs-adjust-diff");

  const atualizarDiff = () => {
    const novoCents = parseCentavosInput(inputValor.value);
    const diff = novoCents - saldoAtualCents;
    if (diff === 0) {
      diffEl.textContent = "Sem diferença";
      diffEl.style.color = "var(--fs-text-muted)";
    } else if (diff > 0) {
      diffEl.textContent = `+ ${formatarSaldo(diff)}`;
      diffEl.style.color = "var(--fs-teal)";
    } else {
      diffEl.textContent = `- ${formatarSaldo(Math.abs(diff))}`;
      diffEl.style.color = "var(--fs-rose)";
    }
  };

  inputValor.addEventListener("input", atualizarDiff);
  atualizarDiff();

  q("[data-adjust-cancel]")?.addEventListener("click", () => fechar());

  q("#fs-adjust-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const erroEl = q("#fs-adjust-erro");
    const submitBtn = q("#fs-adjust-submit");
    erroEl.hidden = true;
    submitBtn.disabled = true;

    try {
      const novoCents = parseCentavosInput(inputValor.value);
      const motivo = q("#fs-adjust-motivo").value.trim() || "Ajuste manual de saldo";

      const res = await ajustarSaldoConta({
        id: conta.id,
        target_balance_cents: novoCents,
        reason: motivo,
      });

      if (res?.adjusted === false) {
        showToast("O saldo já está igual ao valor informado.", "info");
      } else {
        showToast(`Saldo ajustado para ${formatarSaldo(novoCents)}!`, "success");
      }

      fechar();
      await carregarContas();
      window.dispatchEvent(new CustomEvent("finscore:data-changed", { detail: { source: "accounts-adjust" } }));
    } catch (error) {
      erroEl.textContent = traduzirErroSupabase(error, "Não foi possível ajustar o saldo da conta.");
      erroEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  requestAnimationFrame(() => {
    inputValor.focus();
    inputValor.select();
  });
}

function aplicarRegraTipoConta() {
  const tipo = document.getElementById("fs-conta-tipo");
  const cash = document.getElementById("fs-conta-caixa");
  if (!tipo || !cash) return;

  const cartao = tipo.value === "credit_card";
  if (cartao) cash.checked = false;
  cash.disabled = cartao;
}

function atualizarResumo(contas) {
  const caixa = contas
    .filter((conta) => conta.include_in_cash !== false)
    .reduce((total, conta) => total + Number(conta.balance_cents || 0), 0);

  const patrimonio = contas
    .filter((conta) => conta.include_in_net_worth !== false)
    .reduce((total, conta) => total + Number(conta.balance_cents || 0), 0);

  document.getElementById("fs-total-caixa").textContent = formatarSaldo(caixa);
  document.getElementById("fs-total-patrimonio").textContent = formatarSaldo(patrimonio);
  document.getElementById("fs-total-contas").textContent = String(contas.length);
}

function renderizarContas(contas) {
  const lista = document.getElementById("fs-contas-lista");
  const vazio = document.getElementById("fs-contas-vazio");
  if (!lista || !vazio) return;

  atualizarResumo(contas);

  if (!contas.length) {
    lista.innerHTML = "";
    vazio.hidden = false;
    return;
  }

  vazio.hidden = true;

  lista.innerHTML = contas
    .map((conta) => {
      const icone = iconeTipoConta(conta.type);
      const corBg = corParaBgSuave(conta.color, 0.14);
      const corIcone = esc(conta.color || "var(--fs-indigo)");
      const badges = [
        `<span class="fs-badge fs-badge-neutral">${esc(rotuloTipoConta(conta.type))}</span>`,
        conta.include_in_cash !== false ? `<span class="fs-badge fs-badge-teal">Caixa</span>` : "",
        conta.include_in_net_worth !== false ? `<span class="fs-badge fs-badge-indigo">Patrimônio</span>` : "",
      ]
        .filter(Boolean)
        .join("");

      return `
        <article class="fs-surface fs-surface-interactive" style="padding:18px 20px;display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:14px;min-width:0;">
            <div style="width:46px;height:46px;border-radius:13px;background:${corBg};color:${corIcone};display:grid;place-items:center;flex-shrink:0;">
              <i data-lucide="${icone}" class="w-5 h-5"></i>
            </div>
            <div style="min-width:0;">
              <strong style="font-size:0.95rem;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(conta.name)}</strong>
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:5px;">${badges}</div>
            </div>
          </div>

          <div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;margin-left:auto;">
            <div style="text-align:right;white-space:nowrap;">
              <strong class="fs-mono" style="font-size:1.02rem;color:${Number(conta.balance_cents) < 0 ? "var(--fs-rose)" : "var(--fs-text)"};">${formatarSaldo(conta.balance_cents)}</strong>
              <p style="font-size:0.7rem;color:var(--fs-text-muted);margin-top:2px;">Saldo atual</p>
            </div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-ajustar-saldo" data-id="${esc(conta.id)}" title="Ajustar saldo manualmente" aria-label="Ajustar saldo">
                <i data-lucide="sliders-horizontal" class="w-4 h-4"></i>
                <span class="hidden sm:inline">Ajustar saldo</span>
              </button>
              <button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-transferir-conta" data-id="${esc(conta.id)}" title="Transferir a partir desta conta" aria-label="Transferir">
                <i data-lucide="arrow-left-right" class="w-4 h-4"></i>
                <span class="hidden sm:inline">Transferir</span>
              </button>
              <button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-editar-conta" data-id="${esc(conta.id)}" title="Editar conta" aria-label="Editar conta">
                <i data-lucide="pencil" class="w-4 h-4"></i>
              </button>
              <button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-excluir-conta" data-id="${esc(conta.id)}" title="Arquivar conta" aria-label="Arquivar conta" style="color:var(--fs-rose);">
                <i data-lucide="trash-2" class="w-4 h-4"></i>
              </button>
            </div>
          </div>
        </article>`;
    })
    .join("");

  lista.querySelectorAll(".fs-btn-ajustar-saldo").forEach((button) => {
    button.addEventListener("click", () => {
      const conta = contasDisponiveis.find((item) => String(item.id) === String(button.dataset.id));
      if (conta) abrirModalAjustarSaldo(conta);
    });
  });

  lista.querySelectorAll(".fs-btn-transferir-conta").forEach((button) => {
    button.addEventListener("click", () => {
      abrirLancamentoRapido({ tipo: "transfer", accountId: button.dataset.id });
    });
  });

  lista.querySelectorAll(".fs-btn-editar-conta").forEach((button) => {
    button.addEventListener("click", () => {
      const conta = contasDisponiveis.find((item) => String(item.id) === String(button.dataset.id));
      if (conta) abrirModalConta(conta);
    });
  });

  lista.querySelectorAll(".fs-btn-excluir-conta").forEach((button) => {
    button.addEventListener("click", async () => {
      const conta = contasDisponiveis.find((item) => String(item.id) === String(button.dataset.id));
      if (!conta) return;

      const ok = await confirmar({
        titulo: "Arquivar conta",
        mensagem: `Deseja arquivar "${conta.name}"? O histórico financeiro será preservado, mas ela deixará de aparecer nas contas ativas.`,
        textoConfirmar: "Arquivar conta",
        variante: "danger",
      });
      if (!ok) return;

      button.disabled = true;
      try {
        await excluirConta(conta.id);
        showToast("Conta arquivada com sucesso.", "success");
        await carregarContas();
      } catch (error) {
        showToast(traduzirErroSupabase(error, "Não foi possível arquivar a conta."), "error");
      } finally {
        button.disabled = false;
      }
    });
  });

  if (window.lucide) window.lucide.createIcons();
}

async function carregarContas() {
  const contas = await listarContas({ force: true });
  contasDisponiveis = contas || [];
  renderizarContas(contasDisponiveis);
}

export async function inicializarContas() {
  const lista = document.getElementById("fs-contas-lista");
  const erro = document.getElementById("fs-contas-erro");
  if (lista) lista.innerHTML = skeletonLinhas(3, 76);
  if (erro) erro.hidden = true;

  if (!listenerDataRegistrado) {
    listenerDataRegistrado = true;
    window.addEventListener("finscore:data-changed", () => carregarContas());
  }

  try {
    await carregarContas();
    const params = new URLSearchParams(window.location.search);
    if (params.get("novo") === "1") abrirModalConta();
  } catch (error) {
    console.error("FinScore Contas:", error);
    if (lista) lista.innerHTML = "";
    if (erro) {
      erro.hidden = false;
      erro.textContent = traduzirErroSupabase(error, "Não foi possível carregar suas contas.");
    }
  }
}

export function configurarFormularioConta() {
  const form = document.getElementById("fs-form-conta");
  const erro = document.getElementById("fs-form-conta-erro");
  if (!form || !erro || form.dataset.configurado === "true") return;

  form.dataset.configurado = "true";

  document.getElementById("btn-nova-conta")?.addEventListener("click", () => abrirModalConta());
  document.getElementById("btn-nova-conta-2")?.addEventListener("click", () => abrirModalConta());
  document.getElementById("fs-fechar-conta")?.addEventListener("click", fecharModalConta);
  document.getElementById("fs-cancelar-conta")?.addEventListener("click", fecharModalConta);
  document.getElementById("fs-conta-tipo")?.addEventListener("change", aplicarRegraTipoConta);

  document.getElementById("fs-modal-conta")?.addEventListener("click", (event) => {
    if (event.target.id === "fs-modal-conta") fecharModalConta();
  });

  document.addEventListener("keydown", (event) => {
    const modal = document.getElementById("fs-modal-conta");
    if (event.key === "Escape" && modal?.getAttribute("aria-hidden") === "false") {
      fecharModalConta();
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    erro.hidden = true;

    const botao = document.getElementById("fs-btn-salvar-conta");
    if (botao) botao.disabled = true;

    try {
      const id = document.getElementById("fs-conta-id").value;
      const name = document.getElementById("fs-conta-nome").value.trim();
      const accountType = document.getElementById("fs-conta-tipo").value;
      const includeInCash = document.getElementById("fs-conta-caixa").checked;
      const includeInNetWorth = document.getElementById("fs-conta-patrimonio").checked;
      const color = document.getElementById("fs-conta-cor").value || null;

      if (!name) throw new Error("account_name_required");

      if (id) {
        await atualizarConta({
          id,
          name,
          account_type: accountType,
          include_in_cash: includeInCash,
          include_in_net_worth: includeInNetWorth,
          color,
        });
        showToast("Conta atualizada!", "success");
      } else {
        const saldo = Math.round(Number(document.getElementById("fs-conta-saldo").value || 0) * 100);
        const data = document.getElementById("fs-conta-data").value || hojeISO();
        await criarConta({
          name,
          account_type: accountType,
          opening_balance_cents: saldo,
          opening_balance_on: data,
          include_in_cash: includeInCash,
          include_in_net_worth: includeInNetWorth,
          color,
        });
        showToast("Conta criada com sucesso!", "success");
      }

      fecharModalConta();
      await carregarContas();
      window.dispatchEvent(new CustomEvent("finscore:data-changed", { detail: { source: "accounts" } }));
    } catch (error) {
      erro.textContent = traduzirErroSupabase(error, "Não foi possível salvar a conta.");
      erro.hidden = false;
    } finally {
      if (botao) botao.disabled = false;
    }
  });
}
