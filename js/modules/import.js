/**
 * js/modules/import.js
 * ---------------------------------------------------------
 * Controlador da tela de importação de extratos PDF
 * (Nubank e Sicoob), com pré-visualização, deduplicação
 * automática, sugestão de categorias e importação em lote.
 * ---------------------------------------------------------
 */
import {
  extrairLinhasPDF,
  parseExtratoLinhas,
  sugerirCategoriaId,
  normalizarTexto,
} from "../../services/statementParser.js";
import { listarContas, rotuloTipoConta, limparCacheContas } from "../../services/accountService.js";
import {
  listarCategorias,
  listarLancamentos,
  criarLancamentosEmLote,
} from "../../services/expenseService.js";
import { showToast } from "../../components/toast.js";
import {
  esc,
  formatarCentavos,
  formatarDataISO,
  traduzirErroSupabase,
} from "./utils.js";

let contasDisponiveis = [];
let categoriasDisponiveis = [];
let existentesCache = [];
let itensPreview = [];
let extratoAtual = null;

function chaveDuplicado(date, amountCents, type) {
  return `${date}|${amountCents}|${type}`;
}

function sugerirContaPorBanco(bank) {
  const match = contasDisponiveis.find((c) =>
    normalizarTexto(c.name).includes(bank)
  );
  return match ? match.id : contasDisponiveis[0]?.id || "";
}

function atualizarResumoSelecionados() {
  const selecionados = itensPreview.filter((i) => i.selected);
  const entradas = selecionados
    .filter((i) => i.type === "income")
    .reduce((s, i) => s + i.amountCents, 0);
  const saidas = selecionados
    .filter((i) => i.type === "expense")
    .reduce((s, i) => s + i.amountCents, 0);

  document.getElementById("fs-imp-sel-count").textContent = String(selecionados.length);
  document.getElementById("fs-imp-sel-in").textContent = formatarCentavos(entradas);
  document.getElementById("fs-imp-sel-out").textContent = formatarCentavos(saidas);

  const btn = document.getElementById("fs-imp-confirmar");
  if (btn) {
    btn.disabled = selecionados.length === 0;
    btn.textContent =
      selecionados.length > 0
        ? `Importar ${selecionados.length} lançamento(s)`
        : "Selecione ao menos 1 lançamento";
  }

  const master = document.getElementById("fs-imp-check-all");
  if (master) {
    master.checked = itensPreview.length > 0 && selecionados.length === itensPreview.length;
    master.indeterminate = selecionados.length > 0 && selecionados.length < itensPreview.length;
  }
}

function renderizarOpcoesCategoria(tipo, selecionada) {
  const doTipo = categoriasDisponiveis.filter((c) => !c.archived_at && c.nature === tipo);
  if (!doTipo.length) return `<option value="">Sem categoria</option>`;
  return (
    `<option value="">Selecione...</option>` +
    doTipo
      .map(
        (c) =>
          `<option value="${esc(c.id)}" ${c.id === selecionada ? "selected" : ""}>${esc(c.name)}</option>`
      )
      .join("")
  );
}

function marcarDuplicados(accountId) {
  const contadores = new Map();
  for (const tx of existentesCache) {
    if (accountId && tx.account_id !== accountId) continue;
    if (
      tx.kind === "opening_balance" ||
      tx.kind === "transfer" ||
      tx.kind === "reversal" ||
      tx.kind === "adjustment"
    ) {
      continue;
    }
    const txType = tx.direction === "credit" ? "income" : "expense";
    const chave = chaveDuplicado(tx.occurred_on, Number(tx.amount_cents || 0), txType);
    contadores.set(chave, (contadores.get(chave) || 0) + 1);
  }

  for (const item of itensPreview) {
    const chave = chaveDuplicado(item.date, item.amountCents, item.type);
    const restantes = contadores.get(chave) || 0;
    if (restantes > 0) {
      item.duplicate = true;
      item.selected = false;
      contadores.set(chave, restantes - 1);
    } else {
      item.duplicate = false;
      item.selected = true;
    }
  }
}

function renderizarTabela() {
  const tbody = document.getElementById("fs-imp-tbody");
  if (!tbody) return;

  tbody.innerHTML = itensPreview
    .map((item, idx) => {
      const isReceita = item.type === "income";
      const badges = [
        item.duplicate ? `<span class="fs-badge fs-badge-amber">Possível duplicado</span>` : "",
        item.isReversalHint ? `<span class="fs-badge fs-badge-neutral">Estorno</span>` : "",
        item.isSelfTransferHint ? `<span class="fs-badge fs-badge-indigo">Entre suas contas</span>` : "",
      ]
        .filter(Boolean)
        .join(" ");

      return `
        <tr data-imp-idx="${idx}" style="${item.selected ? "" : "opacity:0.55;"}">
          <td style="width:36px;">
            <input type="checkbox" class="fs-imp-row-check" data-idx="${idx}" ${item.selected ? "checked" : ""} style="width:16px;height:16px;cursor:pointer;" />
          </td>
          <td style="white-space:nowrap;font-size:0.8rem;color:var(--fs-text-muted);">${formatarDataISO(item.date)}</td>
          <td style="min-width:210px;">
            <input type="text" class="fs-input fs-imp-row-desc" data-idx="${idx}" value="${esc(item.description)}" maxlength="180" style="padding:7px 10px;font-size:0.82rem;" />
            ${badges ? `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:4px;">${badges}</div>` : ""}
          </td>
          <td style="min-width:170px;">
            <select class="fs-input fs-imp-row-cat" data-idx="${idx}" style="padding:7px 10px;font-size:0.8rem;">
              ${renderizarOpcoesCategoria(item.type, item.categoryId)}
            </select>
          </td>
          <td class="fs-mono" style="text-align:right;white-space:nowrap;font-weight:700;color:${isReceita ? "var(--fs-teal)" : "var(--fs-rose)"};">
            ${isReceita ? "+" : "-"} ${formatarCentavos(item.amountCents)}
          </td>
        </tr>`;
    })
    .join("");

  tbody.querySelectorAll(".fs-imp-row-check").forEach((chk) => {
    chk.addEventListener("change", () => {
      const idx = Number(chk.dataset.idx);
      itensPreview[idx].selected = chk.checked;
      const tr = chk.closest("tr");
      if (tr) tr.style.opacity = chk.checked ? "1" : "0.55";
      atualizarResumoSelecionados();
    });
  });

  tbody.querySelectorAll(".fs-imp-row-desc").forEach((inp) => {
    inp.addEventListener("input", () => {
      itensPreview[Number(inp.dataset.idx)].description = inp.value;
    });
  });

  tbody.querySelectorAll(".fs-imp-row-cat").forEach((sel) => {
    sel.addEventListener("change", () => {
      itensPreview[Number(sel.dataset.idx)].categoryId = sel.value;
    });
  });

  atualizarResumoSelecionados();
}

function mostrarPreview(extrato) {
  extratoAtual = extrato;
  const previewSec = document.getElementById("fs-imp-preview");
  const infoEl = document.getElementById("fs-imp-banco-info");
  const contaSel = document.getElementById("fs-imp-conta");

  const entradasTotal = extrato.transactions
    .filter((t) => t.type === "income")
    .reduce((s, t) => s + t.amountCents, 0);
  const saidasTotal = extrato.transactions
    .filter((t) => t.type === "expense")
    .reduce((s, t) => s + t.amountCents, 0);

  let confereTexto = "";
  if (extrato.openingBalanceCents != null && extrato.closingBalanceCents != null) {
    const calc = extrato.openingBalanceCents + entradasTotal - saidasTotal;
    const bateu = calc === extrato.closingBalanceCents;
    confereTexto = bateu
      ? ` · Conferência exata: saldo final ${formatarCentavos(extrato.closingBalanceCents)} ✓`
      : ` · Saldo PDF: ${formatarCentavos(extrato.closingBalanceCents)} (calculado: ${formatarCentavos(calc)})`;
  }

  infoEl.textContent = `${extrato.bankLabel} · ${extrato.transactions.length} movimentações encontradas${confereTexto}`;

  const contaSugerida = sugerirContaPorBanco(extrato.bank);
  if (contaSel && contaSugerida) contaSel.value = contaSugerida;

  itensPreview = extrato.transactions.map((t) => ({
    ...t,
    selected: true,
    duplicate: false,
    categoryId: sugerirCategoriaId(t, categoriasDisponiveis),
  }));

  marcarDuplicados(contaSel?.value || "");
  previewSec.hidden = false;
  renderizarTabela();
  previewSec.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function processarArquivo(file) {
  const erroEl = document.getElementById("fs-imp-erro");
  const statusEl = document.getElementById("fs-imp-status");
  if (erroEl) erroEl.hidden = true;

  if (!file) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== "application/pdf") {
    erroEl.textContent = "Envie um arquivo PDF válido (extrato do Nubank ou Sicoob).";
    erroEl.hidden = false;
    return;
  }

  if (statusEl) {
    statusEl.hidden = false;
    statusEl.textContent = `Lendo "${file.name}" no seu dispositivo (privado, sem enviar o PDF para servidores)...`;
  }

  try {
    const linhas = await extrairLinhasPDF(file);
    const extrato = parseExtratoLinhas(linhas);

    if (!extrato.transactions.length) {
      throw new Error("Nenhuma movimentação encontrada neste PDF. Verifique se é um extrato de conta corrente.");
    }

    if (statusEl) statusEl.hidden = true;
    mostrarPreview(extrato);
    showToast(`${extrato.transactions.length} movimentações lidas do extrato ${extrato.bankLabel}!`, "success");
  } catch (err) {
    console.error("FinScore Import:", err);
    if (statusEl) statusEl.hidden = true;
    if (erroEl) {
      erroEl.textContent = err?.message || "Não foi possível ler este PDF.";
      erroEl.hidden = false;
    }
  }
}

async function confirmarImportacao() {
  const accountId = document.getElementById("fs-imp-conta")?.value;
  const erroEl = document.getElementById("fs-imp-erro");
  const btn = document.getElementById("fs-imp-confirmar");
  const progWrap = document.getElementById("fs-imp-progress-wrap");
  const progBar = document.getElementById("fs-imp-progress-bar");
  const progText = document.getElementById("fs-imp-progress-text");

  if (erroEl) erroEl.hidden = true;
  if (!accountId) {
    showToast("Selecione a conta de destino antes de importar.", "warning");
    return;
  }

  const selecionados = itensPreview.filter((i) => i.selected);
  if (!selecionados.length) return;

  const semCategoria = selecionados.filter((i) => !i.categoryId);
  if (semCategoria.length > 0) {
    showToast(`Escolha uma categoria para os ${semCategoria.length} lançamento(s) sem categoria.`, "warning");
    return;
  }

  btn.disabled = true;
  if (progWrap) progWrap.hidden = false;
  if (progBar) progBar.style.width = "35%";
  if (progText) progText.textContent = `Enviando ${selecionados.length} lançamento(s) em lote...`;

  try {
    const res = await criarLancamentosEmLote({
      account_id: accountId,
      items: selecionados.map((item) => ({
        type: item.type,
        amount_cents: item.amountCents,
        occurred_on: item.date,
        description: String(item.description || "").trim() || "Lançamento importado",
        category_id: item.categoryId,
      })),
    });

    const sucesso = Number(res?.inserted ?? 0);
    const falhas = Number(res?.failed ?? 0);

    if (progBar) progBar.style.width = "100%";
    limparCacheContas();
    window.dispatchEvent(new CustomEvent("finscore:data-changed", { detail: { source: "import" } }));

    if (progText) {
      progText.textContent =
        falhas > 0
          ? `Concluído: ${sucesso} importado(s), ${falhas} falha(s).`
          : `Importação concluída: ${sucesso} lançamento(s) salvo(s)!`;
    }

    showToast(
      falhas > 0
        ? `${sucesso} importado(s) e ${falhas} com erro.`
        : `${sucesso} lançamento(s) importado(s) com sucesso!`,
      falhas > 0 ? "warning" : "success"
    );

    existentesCache = await listarLancamentos({ limite: 500 }).catch(() => existentesCache);
    marcarDuplicados(accountId);
    renderizarTabela();
  } catch (err) {
    console.error("Erro ao importar lote:", err);
    if (progBar) progBar.style.width = "0%";
    if (progText) progText.textContent = "Falha ao importar o lote.";
    if (erroEl) {
      erroEl.textContent = traduzirErroSupabase(err, "Não foi possível importar os lançamentos.");
      erroEl.hidden = false;
    }
    showToast(traduzirErroSupabase(err, "Erro ao importar extrato."), "error");
  } finally {
    btn.disabled = false;
  }
}

export async function inicializarImportacao() {
  const erroEl = document.getElementById("fs-imp-erro");
  const contaSel = document.getElementById("fs-imp-conta");

  try {
    const [contas, categorias, existentes] = await Promise.all([
      listarContas(),
      listarCategorias({ incluirArquivadas: false }),
      listarLancamentos({ limite: 500 }),
    ]);

    contasDisponiveis = contas || [];
    categoriasDisponiveis = categorias || [];
    existentesCache = existentes || [];

    if (contaSel) {
      contaSel.innerHTML = contasDisponiveis.length
        ? contasDisponiveis
            .map(
              (c) =>
                `<option value="${esc(c.id)}">${esc(c.name)} — ${esc(rotuloTipoConta(c.type))}</option>`
            )
            .join("")
        : `<option value="">Cadastre uma conta primeiro</option>`;
    }

    if (!contasDisponiveis.length && erroEl) {
      erroEl.hidden = false;
      erroEl.textContent = "Cadastre pelo menos uma conta em Contas antes de importar um extrato.";
    }
  } catch (err) {
    if (erroEl) {
      erroEl.hidden = false;
      erroEl.textContent = traduzirErroSupabase(err, "Erro ao carregar contas e categorias.");
    }
  }

  const input = document.getElementById("fs-imp-file");
  const dropzone = document.getElementById("fs-imp-dropzone");

  input?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (file) processarArquivo(file);
  });

  dropzone?.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.style.borderColor = "var(--fs-indigo)";
    dropzone.style.background = "var(--fs-indigo-soft)";
  });

  dropzone?.addEventListener("dragleave", () => {
    dropzone.style.borderColor = "var(--fs-border-strong)";
    dropzone.style.background = "var(--fs-surface-2)";
  });

  dropzone?.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.style.borderColor = "var(--fs-border-strong)";
    dropzone.style.background = "var(--fs-surface-2)";
    const file = e.dataTransfer?.files?.[0];
    if (file) processarArquivo(file);
  });

  contaSel?.addEventListener("change", () => {
    if (!itensPreview.length) return;
    marcarDuplicados(contaSel.value);
    renderizarTabela();
  });

  document.getElementById("fs-imp-check-all")?.addEventListener("change", (e) => {
    const marcar = e.target.checked;
    itensPreview.forEach((item) => {
      item.selected = marcar;
    });
    renderizarTabela();
  });

  document.getElementById("fs-imp-confirmar")?.addEventListener("click", confirmarImportacao);

  document.getElementById("fs-imp-limpar")?.addEventListener("click", () => {
    itensPreview = [];
    extratoAtual = null;
    if (input) input.value = "";
    document.getElementById("fs-imp-preview").hidden = true;
    document.getElementById("fs-imp-progress-wrap").hidden = true;
  });
}
