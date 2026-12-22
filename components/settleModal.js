/**
 * components/settleModal.js
 * ---------------------------------------------------------
 * Modal rápido pré-preenchido para efetivar (pagar/receber)
 * um compromisso futuro ou atrasado.
 * ---------------------------------------------------------
 */
import { abrirModal } from "./modal.js";
import { showToast } from "./toast.js";
import { listarContas, rotuloTipoConta } from "../services/accountService.js";
import { listarCategorias } from "../services/categoryService.js";
import { efetivarCompromisso } from "../services/planningService.js";
import { esc, hojeISO, parseCentavosInput, traduzirErroSupabase, formatarDataISO } from "../js/modules/utils.js";

/**
 * Abre o modal de baixa/efetivação de compromisso.
 * @param {object} compromisso
 * @param {{contas?: Array, categorias?: Array}} cache
 */
export async function abrirModalEfetivar(compromisso, cache = {}) {
  if (!compromisso?.id) return;

  let contas = cache.contas || [];
  let categorias = cache.categorias || [];

  try {
    if (!contas.length || !categorias.length) {
      const [c, cat] = await Promise.all([
        contas.length ? contas : listarContas(),
        categorias.length ? categorias : listarCategorias({ incluirArquivadas: false }),
      ]);
      contas = c;
      categorias = cat;
    }
  } catch (err) {
    showToast(traduzirErroSupabase(err, "Erro ao carregar dados para efetivação."), "error");
    return;
  }

  if (!contas.length) {
    showToast("Cadastre uma conta ativa antes de efetivar o compromisso.", "warning");
    return;
  }

  const isReceita = compromisso.kind === "income";
  const valorInicial = (Number(compromisso.amount_cents || 0) / 100).toFixed(2);
  const contaPadrao = compromisso.account_id || contas[0]?.id || "";
  const categoriasDoTipo = categorias.filter((c) => c.nature === (isReceita ? "income" : "expense"));

  const { fechar, elemento } = abrirModal({
    titulo: isReceita ? "Confirmar recebimento" : "Confirmar pagamento",
    subtitulo: `Vencimento original: ${formatarDataISO(compromisso.due_on)} — ajuste os dados se necessário.`,
    maxWidth: "480px",
    conteudoHTML: `
      <form id="fs-settle-form" style="display:flex;flex-direction:column;gap:14px;">
        <div id="fs-settle-erro" class="fs-alert-error" hidden></div>

        <label>
          <span class="fs-label">Descrição</span>
          <input id="fs-settle-descricao" class="fs-input" type="text" maxlength="180" value="${esc(compromisso.description || "")}" required />
        </label>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label>
            <span class="fs-label">Valor real (R$)</span>
            <input id="fs-settle-valor" class="fs-input fs-mono" type="number" step="0.01" min="0.01" inputmode="decimal" value="${esc(valorInicial)}" required />
          </label>
          <label>
            <span class="fs-label">${isReceita ? "Data do recebimento" : "Data do pagamento"}</span>
            <input id="fs-settle-data" class="fs-input" type="date" value="${esc(hojeISO())}" required />
          </label>
        </div>

        <label>
          <span class="fs-label">Conta</span>
          <select id="fs-settle-conta" class="fs-input" required>
            ${contas
              .map(
                (c) =>
                  `<option value="${esc(c.id)}" ${c.id === contaPadrao ? "selected" : ""}>${esc(c.name)} — ${esc(rotuloTipoConta(c.type))}</option>`
              )
              .join("")}
          </select>
        </label>

        <label>
          <span class="fs-label">Categoria</span>
          <select id="fs-settle-categoria" class="fs-input" ${isReceita ? "" : "required"}>
            <option value="">${isReceita ? "Sem categoria" : "Selecione uma categoria"}</option>
            ${categoriasDoTipo
              .map(
                (cat) =>
                  `<option value="${esc(cat.id)}" ${cat.id === compromisso.category_id ? "selected" : ""}>${esc(cat.name)}</option>`
              )
              .join("")}
          </select>
        </label>

        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:6px;">
          <button type="button" data-settle-cancel class="fs-btn fs-btn-secondary">Cancelar</button>
          <button id="fs-settle-submit" type="submit" class="fs-btn ${isReceita ? "fs-btn-success" : "fs-btn-primary"}">
            <i data-lucide="check" class="w-4 h-4"></i>
            ${isReceita ? "Receber agora" : "Pagar agora"}
          </button>
        </div>
      </form>
    `,
  });

  const q = (s) => elemento.querySelector(s);
  q("[data-settle-cancel]")?.addEventListener("click", () => fechar());

  q("#fs-settle-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const erroEl = q("#fs-settle-erro");
    const submitBtn = q("#fs-settle-submit");
    erroEl.hidden = true;
    submitBtn.disabled = true;

    try {
      const amountCents = parseCentavosInput(q("#fs-settle-valor").value);
      const occurredOn = q("#fs-settle-data").value;
      const accountId = q("#fs-settle-conta").value;
      const description = q("#fs-settle-descricao").value.trim();
      const categoryId = q("#fs-settle-categoria").value || null;

      if (!(amountCents > 0)) throw new Error("amount_must_be_positive");
      if (!occurredOn) throw new Error("transaction_date_required");
      if (!accountId) throw new Error("account_required");
      if (!isReceita && !categoryId && !compromisso.category_id) {
        throw new Error("category_required_for_expense");
      }

      await efetivarCompromisso({
        commitment_id: compromisso.id,
        account_id: accountId,
        amount_cents: amountCents,
        occurred_on: occurredOn,
        description: description || compromisso.description,
        category_id: categoryId || compromisso.category_id || null,
      });

      showToast(
        isReceita ? "Recebimento efetivado no saldo!" : "Pagamento efetivado no saldo!",
        "success"
      );
      fechar();
      window.dispatchEvent(
        new CustomEvent("finscore:data-changed", {
          detail: { source: "settle-modal", commitmentId: compromisso.id },
        })
      );
    } catch (err) {
      erroEl.textContent = traduzirErroSupabase(err, "Não foi possível efetivar o compromisso.");
      erroEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });

  requestAnimationFrame(() => q("#fs-settle-valor")?.focus());
}
