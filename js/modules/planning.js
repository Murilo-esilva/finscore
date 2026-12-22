import {
  listarCompromissos,
  listarRecorrencias,
  listarCategoriasPlanejamento,
  criarCompromisso,
  atualizarCompromisso,
  excluirCompromisso,
  criarRecorrencia,
  atualizarRecorrencia,
  encerrarRecorrencia,
} from "../../services/planningService.js";
import { listarContas, rotuloTipoConta } from "../../services/accountService.js";
import { abrirModalEfetivar } from "../../components/settleModal.js";
import { confirmar } from "../../components/modal.js";
import { showToast } from "../../components/toast.js";
import { skeletonLinhas } from "../../components/loader.js";
import {
  esc,
  formatarCentavos,
  formatarDataISO,
  hojeISO,
  adicionarDiasISO,
  diasEntreISO,
  parseCentavosInput,
  traduzirErroSupabase,
} from "./utils.js";

let contasDisponiveis = [];
let categoriasDisponiveis = [];
let atrasadosLista = [];
let proximosLista = [];
let recorrenciasLista = [];
let listenerDataRegistrado = false;

function rotuloFrequencia(frequency, interval) {
  const valor = Number(interval || 1);
  const mapa = {
    weekly: valor === 1 ? "Semanal" : `A cada ${valor} semanas`,
    monthly: valor === 1 ? "Mensal" : `A cada ${valor} meses`,
    yearly: valor === 1 ? "Anual" : `A cada ${valor} anos`,
  };
  return mapa[frequency] || frequency;
}

function alternarDiaRecorrencia() {
  const freq = document.getElementById("fs-recorrencia-frequencia")?.value;
  const wrap = document.getElementById("fs-recorrencia-dia");
  if (wrap) wrap.style.display = freq === "monthly" ? "block" : "none";
}

function atualizarCategoriasPorTipo() {
  const tipo = document.getElementById("fs-compromisso-tipo")?.value || "expense";
  const select = document.getElementById("fs-compromisso-categoria");
  if (!select) return;

  const filtradas = categoriasDisponiveis.filter((c) => !c.archived_at && c.nature === tipo);
  select.required = tipo === "expense";
  select.innerHTML =
    `<option value="">${tipo === "expense" ? "Selecione uma categoria" : "Sem categoria (opcional)"}</option>` +
    filtradas.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
}

function renderizarContasSelect() {
  const select = document.getElementById("fs-compromisso-conta");
  if (!select) return;
  select.innerHTML = contasDisponiveis.length
    ? contasDisponiveis
        .map((c) => `<option value="${esc(c.id)}">${esc(c.name)} — ${esc(rotuloTipoConta(c.type))}</option>`)
        .join("")
    : `<option value="">Cadastre uma conta primeiro</option>`;
}

function prepararModal(compromisso = null, recorrencia = null) {
  const modal = document.getElementById("fs-modal-compromisso");
  const form = document.getElementById("fs-form-compromisso");
  const erro = document.getElementById("fs-form-compromisso-erro");
  if (!modal || !form) return;

  form.reset();
  if (erro) erro.hidden = true;

  document.getElementById("fs-compromisso-id").value = compromisso?.id || "";
  document.getElementById("fs-recorrencia-id").value = recorrencia?.id || "";

  const recorrenteChk = document.getElementById("fs-compromisso-recorrente");
  const recOpcoes = document.getElementById("fs-recorrencia-opcoes");

  if (compromisso) {
    document.getElementById("fs-titulo-compromisso").textContent = "Editar compromisso";
    document.getElementById("fs-btn-salvar-compromisso").textContent = "Salvar alterações";
    document.getElementById("fs-compromisso-tipo").value = compromisso.kind || "expense";
    document.getElementById("fs-compromisso-conta").value = compromisso.account_id || "";
    atualizarCategoriasPorTipo();
    document.getElementById("fs-compromisso-categoria").value = compromisso.category_id || "";
    document.getElementById("fs-compromisso-valor").value = (Number(compromisso.amount_cents || 0) / 100).toFixed(2);
    document.getElementById("fs-compromisso-data").value = compromisso.due_on || "";
    document.getElementById("fs-compromisso-descricao").value = compromisso.description || "";
    recorrenteChk.checked = false;
    recorrenteChk.disabled = true;
    recOpcoes.hidden = true;
  } else if (recorrencia) {
    const t = recorrencia.template || {};
    document.getElementById("fs-titulo-compromisso").textContent = "Editar recorrência";
    document.getElementById("fs-btn-salvar-compromisso").textContent = "Salvar recorrência";
    document.getElementById("fs-compromisso-tipo").value = t.kind || "expense";
    document.getElementById("fs-compromisso-conta").value = t.account_id || "";
    atualizarCategoriasPorTipo();
    document.getElementById("fs-compromisso-categoria").value = t.category_id || "";
    document.getElementById("fs-compromisso-valor").value = (Number(t.amount_cents || 0) / 100).toFixed(2);
    document.getElementById("fs-compromisso-data").value = recorrencia.anchor_date || hojeISO();
    document.getElementById("fs-compromisso-descricao").value = t.description || "";
    recorrenteChk.checked = true;
    recorrenteChk.disabled = true;
    recOpcoes.hidden = false;
    document.getElementById("fs-recorrencia-frequencia").value = recorrencia.frequency || "monthly";
    document.getElementById("fs-recorrencia-intervalo").value = recorrencia.interval_count || 1;
    document.getElementById("fs-recorrencia-dia-valor").value = recorrencia.day_of_month || "";
    document.getElementById("fs-recorrencia-fim").value = recorrencia.ends_on || "";
    document.getElementById("fs-recorrencia-quantidade").value = recorrencia.max_occurrences || "";
    alternarDiaRecorrencia();
  } else {
    document.getElementById("fs-titulo-compromisso").textContent = "Novo compromisso";
    document.getElementById("fs-btn-salvar-compromisso").textContent = "Salvar compromisso";
    atualizarCategoriasPorTipo();
    document.getElementById("fs-compromisso-data").value = adicionarDiasISO(1);
    document.getElementById("fs-recorrencia-frequencia").value = "monthly";
    document.getElementById("fs-recorrencia-intervalo").value = "1";
    document.getElementById("fs-recorrencia-dia-valor").value = String(new Date().getDate());
    recorrenteChk.checked = false;
    recorrenteChk.disabled = false;
    recOpcoes.hidden = true;
    alternarDiaRecorrencia();
  }

  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  modal.style.display = "flex";
  requestAnimationFrame(() => document.getElementById("fs-compromisso-descricao")?.focus());
}

function fecharModal() {
  const modal = document.getElementById("fs-modal-compromisso");
  const form = document.getElementById("fs-form-compromisso");
  const erro = document.getElementById("fs-form-compromisso-erro");
  if (!modal) return;
  modal.setAttribute("aria-hidden", "true");
  modal.style.display = "none";
  modal.hidden = true;
  form?.reset();
  if (erro) erro.hidden = true;
}

function linhaCompromissoHTML(item, { atrasado = false } = {}) {
  const isReceita = item.kind === "income";
  const hoje = hojeISO();
  const dias = atrasado ? diasEntreISO(item.due_on, hoje) : 0;
  const editavel = !item.recurrence_rule_id;

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:15px 20px;border-bottom:1px solid var(--fs-border);flex-wrap:wrap;">
      <div style="min-width:0;flex:1;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:0.9rem;">${esc(item.description)}</strong>
          ${atrasado ? `<span class="fs-badge fs-badge-rose">${dias} dia(s) em atraso</span>` : ""}
          ${item.recurrence_rule_id ? `<span class="fs-badge fs-badge-indigo">Recorrente</span>` : ""}
        </div>
        <p style="font-size:0.74rem;color:var(--fs-text-muted);margin-top:3px;">
          ${atrasado ? "Venceu em" : "Vence em"} ${formatarDataISO(item.due_on)}
          ${item.conta?.name ? ` · ${esc(item.conta.name)}` : ""}
          ${item.categoria?.name ? ` · ${esc(item.categoria.name)}` : ""}
        </p>
      </div>

      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
        <strong class="fs-mono" style="font-size:0.92rem;color:${isReceita ? "var(--fs-teal)" : "var(--fs-rose)"};white-space:nowrap;">
          ${isReceita ? "+" : "-"} ${formatarCentavos(item.amount_cents)}
        </strong>

        <button type="button" class="fs-btn fs-btn-sm ${isReceita ? "fs-btn-success" : "fs-btn-primary"} fs-btn-settle-comp" data-id="${esc(item.id)}">
          ${isReceita ? "Receber" : "Pagar"}
        </button>

        ${editavel ? `
          <button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-edit-comp" data-id="${esc(item.id)}" title="Editar" aria-label="Editar">
            <i data-lucide="pencil" class="w-4 h-4"></i>
          </button>` : ""}

        <button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-cancel-comp" data-id="${esc(item.id)}" title="Cancelar compromisso" aria-label="Cancelar compromisso" style="color:var(--fs-rose);">
          <i data-lucide="trash-2" class="w-4 h-4"></i>
        </button>
      </div>
    </div>`;
}

function vincularAcoes(container, lista) {
  container.querySelectorAll(".fs-btn-settle-comp").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = lista.find((c) => c.id === btn.dataset.id);
      if (item) {
        abrirModalEfetivar(item, { contas: contasDisponiveis, categorias: categoriasDisponiveis });
      }
    });
  });

  container.querySelectorAll(".fs-btn-edit-comp").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = lista.find((c) => c.id === btn.dataset.id);
      if (item) prepararModal(item, null);
    });
  });

  container.querySelectorAll(".fs-btn-cancel-comp").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const item = lista.find((c) => c.id === btn.dataset.id);
      if (!item) return;

      const ok = await confirmar({
        titulo: "Cancelar compromisso",
        mensagem: item.recurrence_rule_id
          ? `Cancelar esta ocorrência de "${item.description}" (${formatarDataISO(item.due_on)})? As demais ocorrências da recorrência serão mantidas.`
          : `Deseja cancelar "${item.description}" de ${formatarCentavos(item.amount_cents)}?`,
        textoConfirmar: "Cancelar compromisso",
        textoCancelar: "Voltar",
        variante: "danger",
      });
      if (!ok) return;

      btn.disabled = true;
      try {
        await excluirCompromisso(item.id);
        showToast("Compromisso cancelado.", "success");
        await carregarDados();
        window.dispatchEvent(new CustomEvent("finscore:data-changed", { detail: { source: "planning-cancel" } }));
      } catch (err) {
        showToast(traduzirErroSupabase(err, "Não foi possível cancelar o compromisso."), "error");
      } finally {
        btn.disabled = false;
      }
    });
  });
}

function renderizarResumo() {
  const limite7 = adicionarDiasISO(7);
  const despesasFuturas = [...atrasadosLista, ...proximosLista]
    .filter((c) => c.kind === "expense")
    .reduce((s, c) => s + c.amount_cents, 0);

  const proximos7 = proximosLista
    .filter((c) => c.kind === "expense" && c.due_on <= limite7)
    .reduce((s, c) => s + c.amount_cents, 0);

  document.getElementById("fs-total-comprometido").textContent = formatarCentavos(despesasFuturas);
  document.getElementById("fs-total-7dias").textContent = formatarCentavos(proximos7);
  document.getElementById("fs-total-compromissos").textContent = String(atrasadosLista.length + proximosLista.length);
  const atrasadosCountEl = document.getElementById("fs-total-atrasados");
  if (atrasadosCountEl) atrasadosCountEl.textContent = String(atrasadosLista.length);
}

function renderizarAtrasados() {
  const sec = document.getElementById("fs-atrasados-section");
  const lista = document.getElementById("fs-atrasados-lista");
  const contador = document.getElementById("fs-atrasados-contador");
  if (!sec || !lista) return;

  if (!atrasadosLista.length) {
    sec.hidden = true;
    return;
  }

  sec.hidden = false;
  if (contador) contador.textContent = `${atrasadosLista.length} item(ns)`;
  lista.innerHTML = atrasadosLista.map((item) => linhaCompromissoHTML(item, { atrasado: true })).join("");
  vincularAcoes(lista, atrasadosLista);
}

function renderizarProximos() {
  const lista = document.getElementById("fs-compromissos-lista");
  const vazio = document.getElementById("fs-compromissos-vazio");
  const contador = document.getElementById("fs-compromissos-contador");
  if (!lista || !vazio) return;

  if (contador) contador.textContent = `${proximosLista.length} compromisso(s)`;

  if (!proximosLista.length) {
    lista.innerHTML = "";
    vazio.hidden = false;
    return;
  }

  vazio.hidden = true;
  lista.innerHTML = proximosLista.map((item) => linhaCompromissoHTML(item, { atrasado: false })).join("");
  vincularAcoes(lista, proximosLista);
}

function renderizarRecorrencias() {
  const lista = document.getElementById("fs-recorrencias-lista");
  const vazio = document.getElementById("fs-recorrencias-vazio");
  const contador = document.getElementById("fs-recorrencias-contador");
  if (!lista || !vazio) return;

  const ativas = recorrenciasLista.filter((r) => r.active !== false);
  if (contador) contador.textContent = `${ativas.length} ativa(s)`;

  if (!recorrenciasLista.length) {
    lista.innerHTML = "";
    vazio.hidden = false;
    return;
  }

  vazio.hidden = true;
  lista.innerHTML = recorrenciasLista
    .map((rule) => {
      const t = rule.template;
      const isReceita = t?.kind === "income";
      return `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:15px 20px;border-bottom:1px solid var(--fs-border);flex-wrap:wrap;${rule.active === false ? "opacity:0.6;" : ""}">
          <div style="min-width:0;flex:1;">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong style="font-size:0.9rem;">${esc(t?.description || "Recorrência")}</strong>
              <span class="fs-badge ${rule.active === false ? "fs-badge-neutral" : "fs-badge-indigo"}">
                ${rule.active === false ? "Encerrada" : esc(rotuloFrequencia(rule.frequency, rule.interval_count))}
              </span>
            </div>
            <p style="font-size:0.74rem;color:var(--fs-text-muted);margin-top:3px;">
              Início: ${formatarDataISO(rule.anchor_date)}
              ${rule.ends_on ? ` · Até ${formatarDataISO(rule.ends_on)}` : " · Contínua"}
              ${t?.conta?.name ? ` · ${esc(t.conta.name)}` : ""}
            </p>
          </div>
          <div style="display:flex;align-items:center;gap:10px;">
            ${t ? `<strong class="fs-mono" style="font-size:0.9rem;color:${isReceita ? "var(--fs-teal)" : "var(--fs-text)"};">${formatarCentavos(t.amount_cents)}</strong>` : ""}
            ${rule.active !== false ? `
              <button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-edit-rec" data-id="${esc(rule.id)}" title="Editar recorrência">
                <i data-lucide="pencil" class="w-4 h-4"></i>
              </button>
              <button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-stop-rec" data-id="${esc(rule.id)}" title="Encerrar recorrência" style="color:var(--fs-rose);">
                <i data-lucide="ban" class="w-4 h-4"></i>
              </button>` : ""}
          </div>
        </div>`;
    })
    .join("");

  lista.querySelectorAll(".fs-btn-edit-rec").forEach((btn) => {
    btn.addEventListener("click", () => {
      const rec = recorrenciasLista.find((r) => r.id === btn.dataset.id);
      if (rec) prepararModal(null, rec);
    });
  });

  lista.querySelectorAll(".fs-btn-stop-rec").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const rec = recorrenciasLista.find((r) => r.id === btn.dataset.id);
      if (!rec) return;
      const ok = await confirmar({
        titulo: "Encerrar recorrência",
        mensagem: `Encerrar "${rec.template?.description || "esta recorrência"}"? Os próximos compromissos pendentes serão cancelados.`,
        textoConfirmar: "Encerrar",
        variante: "danger",
      });
      if (!ok) return;

      btn.disabled = true;
      try {
        await encerrarRecorrencia(rec.id);
        showToast("Recorrência encerrada.", "success");
        await carregarDados();
        window.dispatchEvent(new CustomEvent("finscore:data-changed", { detail: { source: "planning-stop" } }));
      } catch (err) {
        showToast(traduzirErroSupabase(err, "Não foi possível encerrar a recorrência."), "error");
      } finally {
        btn.disabled = false;
      }
    });
  });
}

async function carregarDados() {
  const [contas, categorias, compromissos, recorrencias] = await Promise.all([
    listarContas(),
    listarCategoriasPlanejamento(),
    listarCompromissos(),
    listarRecorrencias(),
  ]);

  contasDisponiveis = contas || [];
  categoriasDisponiveis = categorias || [];
  atrasadosLista = compromissos.atrasados || [];
  proximosLista = compromissos.proximos || [];
  recorrenciasLista = recorrencias || [];

  renderizarContasSelect();
  atualizarCategoriasPorTipo();
  renderizarResumo();
  renderizarAtrasados();
  renderizarProximos();
  renderizarRecorrencias();

  const btnNovo = document.getElementById("fs-btn-novo-compromisso");
  if (btnNovo) btnNovo.disabled = false;

  if (window.lucide) window.lucide.createIcons();
}

export async function inicializarPlanejamento() {
  const erro = document.getElementById("fs-planejamento-erro");
  const lista = document.getElementById("fs-compromissos-lista");
  if (lista) lista.innerHTML = `<div style="padding:16px;">${skeletonLinhas(3, 56)}</div>`;

  if (!listenerDataRegistrado) {
    listenerDataRegistrado = true;
    window.addEventListener("finscore:data-changed", () => carregarDados());
  }

  try {
    await carregarDados();
  } catch (error) {
    console.error("FinScore Planejamento:", error);
    if (erro) {
      erro.hidden = false;
      erro.textContent = traduzirErroSupabase(error, "Não foi possível carregar o planejamento.");
    }
  }
}

export function configurarFormularioCompromisso() {
  const form = document.getElementById("fs-form-compromisso");
  const erro = document.getElementById("fs-form-compromisso-erro");
  if (!form || !erro || form.dataset.configurado === "true") return;
  form.dataset.configurado = "true";

  document.getElementById("fs-btn-novo-compromisso")?.addEventListener("click", () => prepararModal());
  document.getElementById("fs-fechar-compromisso")?.addEventListener("click", fecharModal);
  document.getElementById("fs-cancelar-compromisso")?.addEventListener("click", fecharModal);
  document.getElementById("fs-compromisso-tipo")?.addEventListener("change", atualizarCategoriasPorTipo);
  document.getElementById("fs-recorrencia-frequencia")?.addEventListener("change", alternarDiaRecorrencia);

  document.getElementById("fs-compromisso-recorrente")?.addEventListener("change", (e) => {
    document.getElementById("fs-recorrencia-opcoes").hidden = !e.target.checked;
    alternarDiaRecorrencia();
  });

  document.getElementById("fs-modal-compromisso")?.addEventListener("click", (e) => {
    if (e.target.id === "fs-modal-compromisso") fecharModal();
  });

  document.addEventListener("keydown", (e) => {
    const modal = document.getElementById("fs-modal-compromisso");
    if (e.key === "Escape" && modal?.getAttribute("aria-hidden") === "false") {
      fecharModal();
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    erro.hidden = true;
    const submitBtn = document.getElementById("fs-btn-salvar-compromisso");
    if (submitBtn) submitBtn.disabled = true;

    try {
      const compId = document.getElementById("fs-compromisso-id").value;
      const recId = document.getElementById("fs-recorrencia-id").value;
      const kind = document.getElementById("fs-compromisso-tipo").value;
      const accountId = document.getElementById("fs-compromisso-conta").value || null;
      const categoryId = document.getElementById("fs-compromisso-categoria").value || null;
      const amountCents = parseCentavosInput(document.getElementById("fs-compromisso-valor").value);
      const data = document.getElementById("fs-compromisso-data").value;
      const description = document.getElementById("fs-compromisso-descricao").value.trim();
      const isRecorrente = document.getElementById("fs-compromisso-recorrente").checked;

      if (!(amountCents > 0)) throw new Error("amount_must_be_positive");
      if (!data) throw new Error("due_date_required");
      if (!description) throw new Error("description_required");
      if (kind === "expense" && !categoryId) throw new Error("category_required_for_expense_commitment");

      if (recId) {
        await atualizarRecorrencia({
          id: recId,
          account_id: accountId,
          category_id: categoryId,
          kind,
          amount_cents: amountCents,
          anchor_date: data,
          description,
          frequency: document.getElementById("fs-recorrencia-frequencia").value,
          interval_count: Number(document.getElementById("fs-recorrencia-intervalo").value || 1),
          day_of_month: document.getElementById("fs-recorrencia-dia-valor").value || null,
          ends_on: document.getElementById("fs-recorrencia-fim").value || null,
          max_occurrences: document.getElementById("fs-recorrencia-quantidade").value || null,
        });
        showToast("Recorrência atualizada!", "success");
      } else if (compId) {
        await atualizarCompromisso({
          id: compId,
          account_id: accountId,
          category_id: categoryId,
          kind,
          amount_cents: amountCents,
          due_on: data,
          description,
        });
        showToast("Compromisso atualizado!", "success");
      } else if (isRecorrente) {
        await criarRecorrencia({
          account_id: accountId,
          category_id: categoryId,
          kind,
          amount_cents: amountCents,
          anchor_date: data,
          description,
          frequency: document.getElementById("fs-recorrencia-frequencia").value,
          interval_count: Number(document.getElementById("fs-recorrencia-intervalo").value || 1),
          day_of_month: document.getElementById("fs-recorrencia-dia-valor").value || null,
          ends_on: document.getElementById("fs-recorrencia-fim").value || null,
          max_occurrences: document.getElementById("fs-recorrencia-quantidade").value || null,
        });
        showToast("Recorrência criada!", "success");
      } else {
        await criarCompromisso({
          account_id: accountId,
          category_id: categoryId,
          kind,
          amount_cents: amountCents,
          due_on: data,
          description,
        });
        showToast("Compromisso criado!", "success");
      }

      fecharModal();
      await carregarDados();
      window.dispatchEvent(new CustomEvent("finscore:data-changed", { detail: { source: "planning-save" } }));
    } catch (error) {
      erro.textContent = traduzirErroSupabase(error, "Não foi possível salvar o compromisso.");
      erro.hidden = false;
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });
}
