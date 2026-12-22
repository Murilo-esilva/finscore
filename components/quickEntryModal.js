/**
 * components/quickEntryModal.js
 * ---------------------------------------------------------
 * Modal global de lançamento rápido (Despesa / Receita /
 * Transferência), acessível de qualquer tela via botão
 * superior, FAB mobile ou Command Palette.
 * ---------------------------------------------------------
 */
import { abrirModal } from "./modal.js";
import { showToast } from "./toast.js";
import { listarContas, rotuloTipoConta } from "../services/accountService.js";
import {
  listarCategorias,
  criarLancamento,
  criarLancamentoFuturo,
  criarTransferencia,
} from "../services/expenseService.js";
import { esc, hojeISO, parseCentavosInput, traduzirErroSupabase } from "../js/modules/utils.js";

/**
 * Abre o modal global de lançamento rápido.
 * @param {{tipo?: 'expense'|'income'|'transfer', accountId?: string|null}} opcoes
 */
export async function abrirLancamentoRapido({ tipo = "expense", accountId = null } = {}) {
  let contas = [];
  let categorias = [];

  try {
    [contas, categorias] = await Promise.all([listarContas(), listarCategorias()]);
  } catch (err) {
    showToast(traduzirErroSupabase(err, "Erro ao carregar contas e categorias."), "error");
    return;
  }

  if (!contas.length) {
    showToast("Cadastre sua primeira conta antes de registrar lançamentos.", "warning");
    return;
  }

  let tipoAtual = tipo === "income" || tipo === "transfer" ? tipo : "expense";
  const hoje = hojeISO();

  const opcoesContas = (selecionado) =>
    contas
      .map(
        (c) =>
          `<option value="${esc(c.id)}" ${c.id === selecionado ? "selected" : ""}>${esc(c.name)} — ${esc(rotuloTipoConta(c.type))}</option>`
      )
      .join("");

  const contaPadraoOrigem = accountId || contas[0]?.id || "";
  const contaPadraoDestino = contas.find((c) => c.id !== contaPadraoOrigem)?.id || contas[0]?.id || "";

  const { fechar, elemento } = abrirModal({
    titulo: "Novo lançamento",
    subtitulo: "Datas futuras criam compromissos automaticamente no Planejamento.",
    maxWidth: "520px",
    conteudoHTML: `
      <div class="fs-segmented" style="width:100%;display:grid;grid-template-columns:repeat(3,1fr);margin-bottom:18px;" role="tablist">
        <button type="button" data-qe-tipo="expense" aria-pressed="${tipoAtual === "expense"}">Despesa</button>
        <button type="button" data-qe-tipo="income" aria-pressed="${tipoAtual === "income"}">Receita</button>
        <button type="button" data-qe-tipo="transfer" aria-pressed="${tipoAtual === "transfer"}">Transferência</button>
      </div>

      <form id="fs-qe-form" style="display:flex;flex-direction:column;gap:14px;">
        <div id="fs-qe-erro" class="fs-alert-error" hidden></div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label>
            <span class="fs-label">Valor (R$)</span>
            <input id="fs-qe-valor" class="fs-input fs-mono" type="number" step="0.01" min="0.01" inputmode="decimal" placeholder="0,00" required />
          </label>
          <label>
            <span class="fs-label">Data</span>
            <input id="fs-qe-data" class="fs-input" type="date" value="${esc(hoje)}" required />
          </label>
        </div>

        <div id="fs-qe-contas-simples">
          <label>
            <span class="fs-label">Conta</span>
            <select id="fs-qe-conta" class="fs-input">${opcoesContas(contaPadraoOrigem)}</select>
          </label>
        </div>

        <div id="fs-qe-contas-transfer" hidden class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label>
            <span class="fs-label">Conta de origem</span>
            <select id="fs-qe-origem" class="fs-input">${opcoesContas(contaPadraoOrigem)}</select>
          </label>
          <label>
            <span class="fs-label">Conta de destino</span>
            <select id="fs-qe-destino" class="fs-input">${opcoesContas(contaPadraoDestino)}</select>
          </label>
        </div>

        <label id="fs-qe-categoria-wrap">
          <span class="fs-label">Categoria</span>
          <select id="fs-qe-categoria" class="fs-input"></select>
        </label>

        <label>
          <span class="fs-label">Descrição</span>
          <input id="fs-qe-descricao" class="fs-input" type="text" maxlength="180" placeholder="Ex.: Mercado, salário, aluguel..." required />
        </label>

        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:6px;">
          <button type="button" data-qe-cancel class="fs-btn fs-btn-secondary">Cancelar</button>
          <button id="fs-qe-submit" type="submit" class="fs-btn fs-btn-primary">Salvar</button>
        </div>
      </form>
    `,
  });

  const q = (s) => elemento.querySelector(s);

  const atualizarUI = () => {
    elemento.querySelectorAll("[data-qe-tipo]").forEach((btn) => {
      btn.setAttribute("aria-pressed", String(btn.dataset.qeTipo === tipoAtual));
    });

    const isTransfer = tipoAtual === "transfer";
    q("#fs-qe-contas-simples").hidden = isTransfer;
    q("#fs-qe-contas-transfer").hidden = !isTransfer;
    q("#fs-qe-categoria-wrap").hidden = isTransfer;

    const descInput = q("#fs-qe-descricao");
    if (isTransfer) {
      descInput.placeholder = "Ex.: Transferência para poupança";
      if (!descInput.value.trim()) descInput.value = "Transferência entre contas";
      q("#fs-qe-submit").textContent = "Transferir";
    } else {
      descInput.placeholder = tipoAtual === "income" ? "Ex.: Salário, freela..." : "Ex.: Mercado, aluguel...";
      if (descInput.value === "Transferência entre contas") descInput.value = "";
      q("#fs-qe-submit").textContent = tipoAtual === "income" ? "Salvar receita" : "Salvar despesa";

      const filtradas = categorias.filter((c) => c.nature === tipoAtual);
      q("#fs-qe-categoria").innerHTML = filtradas.length
        ? `<option value="">Selecione uma categoria</option>` +
          filtradas.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")
        : `<option value="">Nenhuma categoria disponível</option>`;
    }
  };

  elemento.querySelectorAll("[data-qe-tipo]").forEach((btn) => {
    btn.addEventListener("click", () => {
      tipoAtual = btn.dataset.qeTipo;
      q("#fs-qe-erro").hidden = true;
      atualizarUI();
    });
  });

  q("[data-qe-cancel]")?.addEventListener("click", () => fechar());

  q("#fs-qe-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const erroEl = q("#fs-qe-erro");
    const submitBtn = q("#fs-qe-submit");
    erroEl.hidden = true;
    submitBtn.disabled = true;

    try {
      const amountCents = parseCentavosInput(q("#fs-qe-valor").value);
      const data = q("#fs-qe-data").value;
      const descricao = q("#fs-qe-descricao").value.trim();

      if (!(amountCents > 0)) throw new Error("amount_must_be_positive");
      if (!data) throw new Error("transaction_date_required");

      if (tipoAtual === "transfer") {
        const origem = q("#fs-qe-origem").value;
        const destino = q("#fs-qe-destino").value;
        if (origem === destino) throw new Error("transfer_same_account");
        if (contas.length < 2) {
          throw new Error("Cadastre pelo menos duas contas para realizar uma transferência.");
        }
        await criarTransferencia({
          from_account_id: origem,
          to_account_id: destino,
          amount_cents: amountCents,
          occurred_on: data,
          description: descricao || "Transferência entre contas",
        });
        showToast("Transferência realizada com sucesso!", "success");
      } else {
        const accountIdSel = q("#fs-qe-conta").value;
        const categoryId = q("#fs-qe-categoria").value;
        if (!categoryId) throw new Error("category_required_for_expense");
        if (!descricao) throw new Error("description_required");

        if (data > hoje) {
          await criarLancamentoFuturo({
            account_id: accountIdSel,
            category_id: categoryId,
            type: tipoAtual,
            amount_cents: amountCents,
            due_on: data,
            description: descricao,
          });
          showToast("Compromisso futuro criado no Planejamento!", "success");
        } else {
          await criarLancamento({
            account_id: accountIdSel,
            category_id: categoryId,
            type: tipoAtual,
            amount_cents: amountCents,
            occurred_on: data,
            description: descricao,
          });
          showToast(
            tipoAtual === "income" ? "Receita registrada!" : "Despesa registrada!",
            "success"
          );
        }
      }

      fechar();
      window.dispatchEvent(
        new CustomEvent("finscore:data-changed", {
          detail: { source: "quick-entry", type: tipoAtual },
        })
      );
    } catch (err) {
      erroEl.textContent = traduzirErroSupabase(err, "Não foi possível salvar o lançamento.");
      erroEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  atualizarUI();
  requestAnimationFrame(() => q("#fs-qe-valor")?.focus());
}
