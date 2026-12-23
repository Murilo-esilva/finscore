import {
  listarLancamentos,
  listarLancamentosFuturos,
  listarCategorias,
  atualizarLancamento,
  reverterLancamento,
  calcularResumoLiquido,
  rotuloTipoConta,
} from "../../services/expenseService.js";
import { listarContas } from "../../services/accountService.js";
import { abrirLancamentoRapido } from "../../components/quickEntryModal.js";
import { abrirModalEfetivar } from "../../components/settleModal.js";
import { abrirModal, confirmar } from "../../components/modal.js";
import { showToast } from "../../components/toast.js";
import { skeletonLinhas } from "../../components/loader.js";
import {
  esc,
  formatarCentavos,
  formatarDataISO,
  hojeISO,
  parseCentavosInput,
  traduzirErroSupabase,
} from "./utils.js";

let contasDisponiveis = [];
let categoriasDisponiveis = [];
let lancamentosDisponiveis = [];
let futurosDisponiveis = [];
let listenerDataRegistrado = false;

function abrirModalEdicaoLancamento(lancamento) {
  const isReceita = lancamento.kind === "income" || lancamento.direction === "credit";
  const categoriasDoTipo = categoriasDisponiveis.filter(
    (c) => !c.archived_at && c.nature === (isReceita ? "income" : "expense")
  );
  const valorInicial = (Number(lancamento.amount_cents || 0) / 100).toFixed(2);

  const { fechar, elemento } = abrirModal({
    titulo: isReceita ? "Editar receita" : "Editar despesa",
    subtitulo: "Edição direta do registro — o saldo das contas é recalculado automaticamente.",
    maxWidth: "500px",
    conteudoHTML: `
      <form id="fs-edit-tx-form" style="display:flex;flex-direction:column;gap:14px;">
        <div id="fs-edit-tx-erro" class="fs-alert-error" hidden></div>

        <label>
          <span class="fs-label">Descrição</span>
          <input id="fs-edit-tx-desc" class="fs-input" type="text" maxlength="180" value="${esc(lancamento.description || "")}" required />
        </label>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label>
            <span class="fs-label">Valor (R$)</span>
            <input id="fs-edit-tx-valor" class="fs-input fs-mono" type="number" step="0.01" min="0.01" inputmode="decimal" value="${esc(valorInicial)}" required />
          </label>
          <label>
            <span class="fs-label">Data</span>
            <input id="fs-edit-tx-data" class="fs-input" type="date" value="${esc(lancamento.occurred_on || hojeISO())}" required />
          </label>
        </div>

        <label>
          <span class="fs-label">Conta</span>
          <select id="fs-edit-tx-conta" class="fs-input" required>
            ${contasDisponiveis
              .map(
                (c) =>
                  `<option value="${esc(c.id)}" ${c.id === lancamento.account_id ? "selected" : ""}>${esc(c.name)} — ${esc(rotuloTipoConta(c.type))}</option>`
              )
              .join("")}
          </select>
        </label>

        <label>
          <span class="fs-label">Categoria</span>
          <select id="fs-edit-tx-cat" class="fs-input" required>
            <option value="">Selecione uma categoria</option>
            ${categoriasDoTipo
              .map(
                (c) =>
                  `<option value="${esc(c.id)}" ${c.id === lancamento.category_id ? "selected" : ""}>${esc(c.name)}</option>`
              )
              .join("")}
          </select>
        </label>

        <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:6px;">
          <button type="button" data-edit-cancel class="fs-btn fs-btn-secondary">Cancelar</button>
          <button id="fs-edit-tx-submit" type="submit" class="fs-btn fs-btn-primary">Salvar alterações</button>
        </div>
      </form>
    `,
  });

  const q = (s) => elemento.querySelector(s);
  q("[data-edit-cancel]")?.addEventListener("click", () => fechar());

  q("#fs-edit-tx-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const erroEl = q("#fs-edit-tx-erro");
    const submitBtn = q("#fs-edit-tx-submit");
    erroEl.hidden = true;
    submitBtn.disabled = true;

    try {
      const amountCents = parseCentavosInput(q("#fs-edit-tx-valor").value);
      const occurredOn = q("#fs-edit-tx-data").value;
      const accountId = q("#fs-edit-tx-conta").value;
      const categoryId = q("#fs-edit-tx-cat").value;
      const description = q("#fs-edit-tx-desc").value.trim();

      if (!(amountCents > 0)) throw new Error("amount_must_be_positive");
      if (!categoryId) throw new Error("category_required_for_expense");
      if (!description) throw new Error("description_required");

      await atualizarLancamento({
        id: lancamento.id,
        account_id: accountId,
        category_id: categoryId,
        amount_cents: amountCents,
        occurred_on: occurredOn,
        description,
      });

      showToast("Lançamento atualizado!", "success");
      fechar();
      await carregarDados();
      window.dispatchEvent(new CustomEvent("finscore:data-changed", { detail: { source: "expenses-edit" } }));
    } catch (err) {
      erroEl.textContent = traduzirErroSupabase(err, "Não foi possível atualizar o lançamento.");
      erroEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
    }
  });
}

function renderizarFiltros() {
  const conta = document.getElementById("fs-filtro-conta");
  const categoria = document.getElementById("fs-filtro-categoria");

  if (conta) {
    const atual = conta.value;
    conta.innerHTML =
      '<option value="">Todas as contas</option>' +
      contasDisponiveis.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
    conta.value = atual;
  }

  if (categoria) {
    const atual = categoria.value;
    categoria.innerHTML =
      '<option value="">Todas as categorias</option>' +
      categoriasDisponiveis
        .filter((c) => !c.archived_at)
        .map(
          (c) =>
            `<option value="${esc(c.id)}">${esc(c.name)} · ${c.nature === "expense" ? "Despesa" : "Receita"}</option>`
        )
        .join("");
    categoria.value = atual;
  }
}

function aplicarFiltros() {
  const tipo = document.getElementById("fs-filtro-tipo")?.value || "";
  const conta = document.getElementById("fs-filtro-conta")?.value || "";
  const categoria = document.getElementById("fs-filtro-categoria")?.value || "";
  const busca = (document.getElementById("fs-filtro-busca")?.value || "").trim().toLowerCase();
  const periodo = document.getElementById("fs-filtro-periodo")?.value || "all";

  const hoje = new Date();
  const inicioMesISO = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-01`;
  const limite3m = new Date(hoje);
  limite3m.setMonth(limite3m.getMonth() - 3);
  const limite3mISO = `${limite3m.getFullYear()}-${String(limite3m.getMonth() + 1).padStart(2, "0")}-${String(limite3m.getDate()).padStart(2, "0")}`;

  const filtrados = lancamentosDisponiveis.filter((item) => {
    const itemTipo =
      item.kind === "transfer" || item.transfer_id
        ? "transfer"
        : item.kind === "reversal"
        ? "reversal"
        : item.direction === "credit"
        ? "income"
        : "expense";

    if (tipo && itemTipo !== tipo) return false;
    if (conta && item.account_id !== conta) return false;
    if (categoria && item.category_id !== categoria) return false;
    if (busca && !String(item.description || "").toLowerCase().includes(busca)) return false;
    if (periodo === "month" && item.occurred_on < inicioMesISO) return false;
    if (periodo === "3m" && item.occurred_on < limite3mISO) return false;
    return true;
  });

  renderizarHistorico(filtrados);
  atualizarResumo(filtrados);
}

function atualizarResumo(lancamentos) {
  const resumo = calcularResumoLiquido(lancamentos);
  document.getElementById("fs-total-receitas").textContent = formatarCentavos(resumo.receitasCents);
  document.getElementById("fs-total-despesas").textContent = formatarCentavos(resumo.despesasCents);
  document.getElementById("fs-total-lancamentos").textContent = String(lancamentos.length);
}

function renderizarHistorico(lancamentos) {
  const corpo = document.getElementById("fs-lancamentos-lista");
  const cardsMobile = document.getElementById("fs-lancamentos-cards");
  const vazio = document.getElementById("fs-lancamentos-vazio");
  const tabelaWrap = document.getElementById("fs-lancamentos-tabela-wrap");
  const contador = document.getElementById("fs-lancamentos-contador");
  if (!corpo || !vazio) return;

  if (contador) contador.textContent = `${lancamentos.length} lançamento(s)`;

  if (!lancamentos.length) {
    corpo.innerHTML = "";
    if (cardsMobile) cardsMobile.innerHTML = "";
    if (tabelaWrap) tabelaWrap.hidden = true;
    vazio.hidden = false;
    return;
  }

  vazio.hidden = true;
  if (tabelaWrap) tabelaWrap.hidden = false;

  const infoItem = (item) => {
    const isTransfer = item.kind === "transfer" || Boolean(item.transfer_id);
    const isReversal = item.kind === "reversal";
    const isAdjustment = item.kind === "adjustment";
    const credito = item.direction === "credit";
    const sinal = credito ? "+" : "-";
    const cor = isTransfer || isAdjustment
      ? "var(--fs-indigo)"
      : isReversal
      ? "var(--fs-text-muted)"
      : credito
      ? "var(--fs-teal)"
      : "var(--fs-rose)";
    const badge = isTransfer
      ? `<span class="fs-badge fs-badge-indigo">Transferência</span>`
      : isAdjustment
      ? `<span class="fs-badge fs-badge-neutral">Ajuste de saldo</span>`
      : isReversal
      ? `<span class="fs-badge fs-badge-neutral">Estorno</span>`
      : item.ja_revertido
      ? `<span class="fs-badge fs-badge-amber">Revertido</span>`
      : credito
      ? `<span class="fs-badge fs-badge-teal">Receita</span>`
      : `<span class="fs-badge fs-badge-rose">Despesa</span>`;

    const editavel = !isTransfer && !isReversal && !isAdjustment && item.kind !== "opening_balance" && !item.ja_revertido;
    const reversivel = !isReversal && item.kind !== "opening_balance" && !item.ja_revertido;
    const conta = item.conta?.name || "Conta arquivada";
    const categoria = isTransfer ? "Entre contas" : isAdjustment ? "Conciliação manual" : item.categoria?.name || "Sem categoria";

    return { isTransfer, isReversal, isAdjustment, credito, sinal, cor, badge, editavel, reversivel, conta, categoria };
  };

  // Tabela desktop
  corpo.innerHTML = lancamentos
    .map((item) => {
      const i = infoItem(item);
      return `
        <tr>
          <td style="white-space:nowrap;color:var(--fs-text-muted);">${formatarDataISO(item.occurred_on)}</td>
          <td>
            <strong style="font-size:0.86rem;display:block;">${esc(item.description)}</strong>
            <span style="font-size:0.72rem;color:var(--fs-text-muted);">${esc(i.conta)}</span>
          </td>
          <td>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">${i.badge}</div>
            <span style="font-size:0.72rem;color:var(--fs-text-muted);display:block;margin-top:3px;">${esc(i.categoria)}</span>
          </td>
          <td class="fs-mono" style="text-align:right;white-space:nowrap;font-weight:700;color:${i.cor};">
            ${i.sinal} ${formatarCentavos(item.amount_cents)}
          </td>
          <td style="text-align:right;white-space:nowrap;">
            <div style="display:inline-flex;gap:6px;">
              ${i.editavel ? `<button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-editar-tx" data-id="${esc(item.id)}" title="Editar lançamento" aria-label="Editar lançamento"><i data-lucide="pencil" class="w-4 h-4"></i></button>` : ""}
              ${i.reversivel ? `<button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-reverter" data-id="${esc(item.id)}" title="Reverter lançamento" aria-label="Reverter lançamento" style="color:var(--fs-rose);"><i data-lucide="undo-2" class="w-4 h-4"></i></button>` : ""}
            </div>
          </td>
        </tr>`;
    })
    .join("");

  // Cards mobile
  if (cardsMobile) {
    cardsMobile.innerHTML = lancamentos
      .map((item) => {
        const i = infoItem(item);
        return `
          <article style="padding:14px 16px;border-bottom:1px solid var(--fs-border);display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
              <div style="min-width:0;">
                <strong style="font-size:0.88rem;display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(item.description)}</strong>
                <p style="font-size:0.72rem;color:var(--fs-text-muted);margin-top:2px;">
                  ${formatarDataISO(item.occurred_on)} · ${esc(i.conta)} · ${esc(i.categoria)}
                </p>
              </div>
              <strong class="fs-mono" style="font-size:0.88rem;white-space:nowrap;color:${i.cor};">
                ${i.sinal} ${formatarCentavos(item.amount_cents)}
              </strong>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
              <div>${i.badge}</div>
              <div style="display:flex;gap:6px;">
                ${i.editavel ? `<button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-editar-tx" data-id="${esc(item.id)}"><i data-lucide="pencil" class="w-3.5 h-3.5"></i> Editar</button>` : ""}
                ${i.reversivel ? `<button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-reverter" data-id="${esc(item.id)}" style="color:var(--fs-rose);"><i data-lucide="undo-2" class="w-3.5 h-3.5"></i> Estornar</button>` : ""}
              </div>
            </div>
          </article>`;
      })
      .join("");
  }

  vincularAcoesHistorico(document);
  if (window.lucide) window.lucide.createIcons();
}

function vincularAcoesHistorico(escopo) {
  escopo.querySelectorAll(".fs-btn-editar-tx").forEach((btn) => {
    btn.onclick = () => {
      const tx = lancamentosDisponiveis.find((item) => item.id === btn.dataset.id);
      if (tx) abrirModalEdicaoLancamento(tx);
    };
  });

  escopo.querySelectorAll(".fs-btn-reverter").forEach((btn) => {
    btn.onclick = async () => {
      const tx = lancamentosDisponiveis.find((item) => item.id === btn.dataset.id);
      if (!tx) return;

      const isTransfer = tx.kind === "transfer" || Boolean(tx.transfer_id);
      const ok = await confirmar({
        titulo: isTransfer ? "Reverter transferência" : "Reverter lançamento",
        mensagem: isTransfer
          ? `Reverter "${tx.description}" (${formatarCentavos(tx.amount_cents)})? Os dois lados da transferência (origem e destino) serão estornados juntos.`
          : `Reverter "${tx.description}" de ${formatarCentavos(tx.amount_cents)}? O lançamento original será preservado no histórico.`,
        textoConfirmar: "Reverter",
        variante: "danger",
      });
      if (!ok) return;

      btn.disabled = true;
      try {
        await reverterLancamento(tx.id);
        showToast(isTransfer ? "Transferência revertida nas duas contas." : "Lançamento revertido.", "success");
        await carregarDados();
        window.dispatchEvent(new CustomEvent("finscore:data-changed", { detail: { source: "expenses-reverse" } }));
      } catch (err) {
        showToast(traduzirErroSupabase(err, "Não foi possível reverter o lançamento."), "error");
      } finally {
        btn.disabled = false;
      }
    };
  });
}

function renderizarFuturos(futuros) {
  const corpo = document.getElementById("fs-lancamentos-futuros-lista");
  const vazio = document.getElementById("fs-lancamentos-futuros-vazio");
  const wrap = document.getElementById("fs-lancamentos-futuros-wrap");
  const contador = document.getElementById("fs-lancamentos-futuros-contador");
  if (!corpo || !vazio) return;

  if (contador) contador.textContent = `${futuros.length} compromisso(s) pendente(s)`;

  if (!futuros.length) {
    corpo.innerHTML = "";
    if (wrap) wrap.hidden = true;
    vazio.hidden = false;
    return;
  }

  vazio.hidden = true;
  if (wrap) wrap.hidden = false;
  const hoje = hojeISO();

  corpo.innerHTML = futuros
    .map((item) => {
      const isReceita = item.kind === "income";
      const atrasado = item.due_on < hoje;
      return `
        <tr>
          <td style="white-space:nowrap;">
            <span style="color:${atrasado ? "var(--fs-rose)" : "var(--fs-text-muted)"};font-weight:${atrasado ? "600" : "400"};">${formatarDataISO(item.due_on)}</span>
            ${atrasado ? `<span class="fs-badge fs-badge-rose" style="margin-left:6px;">Atrasado</span>` : ""}
          </td>
          <td>
            <strong style="font-size:0.86rem;display:block;">${esc(item.description)}</strong>
            <span style="font-size:0.72rem;color:var(--fs-text-muted);">${esc(item.conta?.name || "Sem conta")}</span>
          </td>
          <td>
            <span class="fs-badge ${isReceita ? "fs-badge-teal" : "fs-badge-amber"}">${isReceita ? "Receita prevista" : "Despesa prevista"}</span>
            ${item.recurrence_rule_id ? `<span class="fs-badge fs-badge-neutral" style="margin-left:4px;">Recorrente</span>` : ""}
          </td>
          <td class="fs-mono" style="text-align:right;white-space:nowrap;font-weight:700;color:${isReceita ? "var(--fs-teal)" : "var(--fs-rose)"};">
            ${isReceita ? "+" : "-"} ${formatarCentavos(item.amount_cents)}
          </td>
          <td style="text-align:right;white-space:nowrap;">
            <button type="button" class="fs-btn fs-btn-sm ${isReceita ? "fs-btn-success" : "fs-btn-primary"} fs-btn-settle-future" data-id="${esc(item.id)}">
              ${isReceita ? "Receber" : "Pagar"}
            </button>
          </td>
        </tr>`;
    })
    .join("");

  corpo.querySelectorAll(".fs-btn-settle-future").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = futuros.find((f) => f.id === btn.dataset.id);
      if (item) {
        abrirModalEfetivar(item, { contas: contasDisponiveis, categorias: categoriasDisponiveis });
      }
    });
  });

  if (window.lucide) window.lucide.createIcons();
}

async function carregarDados() {
  const [contas, categorias, lancamentos, futuros] = await Promise.all([
    listarContas(),
    listarCategorias({ incluirArquivadas: true }),
    listarLancamentos(),
    listarLancamentosFuturos(),
  ]);

  contasDisponiveis = contas || [];
  categoriasDisponiveis = categorias || [];
  lancamentosDisponiveis = lancamentos || [];
  futurosDisponiveis = futuros || [];

  renderizarFiltros();
  aplicarFiltros();
  renderizarFuturos(futurosDisponiveis);
}

export async function inicializarLancamentos() {
  const erro = document.getElementById("fs-lancamentos-erro");
  const corpo = document.getElementById("fs-lancamentos-lista");
  if (corpo) {
    corpo.innerHTML = `<tr><td colspan="5" style="padding:16px;">${skeletonLinhas(4, 42)}</td></tr>`;
  }

  document.getElementById("fs-btn-novo-gasto")?.addEventListener("click", () => abrirLancamentoRapido({ tipo: "expense" }));
  document.getElementById("fs-btn-nova-transferencia")?.addEventListener("click", () => abrirLancamentoRapido({ tipo: "transfer" }));

  ["fs-filtro-tipo", "fs-filtro-conta", "fs-filtro-categoria", "fs-filtro-periodo", "fs-filtro-busca"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener(el.tagName === "INPUT" ? "input" : "change", aplicarFiltros);
  });

  if (!listenerDataRegistrado) {
    listenerDataRegistrado = true;
    window.addEventListener("finscore:data-changed", () => carregarDados());
  }

  try {
    await carregarDados();
  } catch (error) {
    console.error("FinScore Lançamentos:", error);
    if (erro) {
      erro.hidden = false;
      erro.textContent = traduzirErroSupabase(error, "Não foi possível carregar os lançamentos.");
    }
  }
}
