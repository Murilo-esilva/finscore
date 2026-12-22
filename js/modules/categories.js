import {
  listarCategorias,
  criarCategoria,
  atualizarCategoria,
  excluirCategoria,
} from "../../services/categoryService.js";
import { confirmar } from "../../components/modal.js";
import { showToast } from "../../components/toast.js";
import { skeletonLinhas } from "../../components/loader.js";
import { esc, traduzirErroSupabase } from "./utils.js";

let categoriasCache = [];
let filtroNatureza = "all";
let termoBusca = "";

function alternarEssencial() {
  const nat = document.getElementById("fs-categoria-natureza")?.value;
  const wrap = document.getElementById("fs-categoria-essencial-wrap");
  const chk = document.getElementById("fs-categoria-essencial");
  if (!wrap || !chk) return;
  if (nat === "income") {
    chk.checked = false;
    wrap.hidden = true;
  } else {
    wrap.hidden = false;
  }
}

function abrirModal(categoria = null) {
  const modal = document.getElementById("fs-modal-categoria");
  const form = document.getElementById("fs-form-categoria");
  if (!modal || !form) return;

  form.reset();
  document.getElementById("fs-categoria-id").value = categoria?.id || "";
  document.getElementById("fs-categoria-nome").value = categoria?.name || "";
  document.getElementById("fs-categoria-natureza").value = categoria?.nature || "expense";
  document.getElementById("fs-categoria-essencial").checked = Boolean(categoria?.is_essential);

  const titulo = document.getElementById("fs-titulo-categoria");
  if (titulo) titulo.textContent = categoria ? "Editar categoria" : "Nova categoria";

  const natureza = document.getElementById("fs-categoria-natureza");
  if (natureza) natureza.disabled = Boolean(categoria);

  const erro = document.getElementById("fs-form-categoria-erro");
  if (erro) erro.hidden = true;

  alternarEssencial();
  modal.hidden = false;
  modal.setAttribute("aria-hidden", "false");
  modal.style.display = "flex";
  requestAnimationFrame(() => document.getElementById("fs-categoria-nome")?.focus());
}

function fecharModal() {
  const modal = document.getElementById("fs-modal-categoria");
  if (!modal) return;
  modal.setAttribute("aria-hidden", "true");
  modal.style.display = "none";
  modal.hidden = true;
}

function renderizarLista() {
  const lista = document.getElementById("fs-categorias-lista");
  const vazio = document.getElementById("fs-categorias-vazio");
  const contador = document.getElementById("fs-categorias-contador");
  if (!lista || !vazio) return;

  const filtradas = categoriasCache.filter((c) => {
    if (filtroNatureza !== "all" && c.nature !== filtroNatureza) return false;
    if (termoBusca && !String(c.name || "").toLowerCase().includes(termoBusca)) return false;
    return true;
  });

  if (contador) contador.textContent = `${filtradas.length} categoria(s)`;

  if (!filtradas.length) {
    lista.innerHTML = "";
    vazio.hidden = false;
    return;
  }

  vazio.hidden = true;

  const bloco = (titulo, itens, icone, cor) => {
    if (!itens.length) return "";
    return `
      <section>
        <div style="padding:12px 20px;border-bottom:1px solid var(--fs-border);background:var(--fs-surface-2);">
          <h3 style="font-size:0.75rem;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:var(--fs-text-muted);">${esc(titulo)} (${itens.length})</h3>
        </div>
        ${itens
          .map(
            (cat) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 20px;border-bottom:1px solid var(--fs-border);flex-wrap:wrap;">
                <div style="display:flex;align-items:center;gap:12px;min-width:0;">
                  <div style="width:38px;height:38px;border-radius:10px;background:var(--fs-surface-2);color:${cor};display:grid;place-items:center;flex-shrink:0;">
                    <i data-lucide="${icone}" class="w-4 h-4"></i>
                  </div>
                  <div style="min-width:0;">
                    <strong style="font-size:0.88rem;display:block;">${esc(cat.name)}</strong>
                    <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:3px;">
                      <span class="fs-badge ${cat.is_system ? "fs-badge-neutral" : "fs-badge-indigo"}">
                        ${cat.is_system ? "Sistema" : "Personalizada"}
                      </span>
                      ${cat.is_essential ? `<span class="fs-badge fs-badge-teal">Essencial</span>` : ""}
                    </div>
                  </div>
                </div>
                ${cat.is_system ? "" : `
                  <div style="display:flex;gap:6px;">
                    <button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-edit-category" data-id="${esc(cat.id)}" aria-label="Editar">
                      <i data-lucide="pencil" class="w-4 h-4"></i>
                    </button>
                    <button type="button" class="fs-btn fs-btn-secondary fs-btn-sm fs-btn-delete-category" data-id="${esc(cat.id)}" aria-label="Excluir" style="color:var(--fs-rose);">
                      <i data-lucide="trash-2" class="w-4 h-4"></i>
                    </button>
                  </div>`}
              </div>`
          )
          .join("")}
      </section>`;
  };

  const despesas = filtradas.filter((c) => c.nature === "expense");
  const receitas = filtradas.filter((c) => c.nature === "income");

  lista.innerHTML =
    bloco("Despesas", despesas, "arrow-down-right", "var(--fs-rose)") +
    bloco("Receitas", receitas, "arrow-up-right", "var(--fs-teal)");

  lista.querySelectorAll(".fs-btn-edit-category").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cat = categoriasCache.find((c) => c.id === btn.dataset.id);
      if (cat) abrirModal(cat);
    });
  });

  lista.querySelectorAll(".fs-btn-delete-category").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const cat = categoriasCache.find((c) => c.id === btn.dataset.id);
      if (!cat) return;

      const ok = await confirmar({
        titulo: "Excluir categoria",
        mensagem: `Excluir "${cat.name}"? Se ela já tiver histórico financeiro, será arquivada para preservar os registros.`,
        textoConfirmar: "Excluir",
        variante: "danger",
      });
      if (!ok) return;

      btn.disabled = true;
      try {
        await excluirCategoria(cat.id);
        showToast("Categoria removida.", "success");
        await carregarCategorias();
      } catch (err) {
        showToast(traduzirErroSupabase(err, "Não foi possível excluir a categoria."), "error");
      } finally {
        btn.disabled = false;
      }
    });
  });

  if (window.lucide) window.lucide.createIcons();
}

async function carregarCategorias() {
  categoriasCache = await listarCategorias({ force: true });
  renderizarLista();
}

export async function inicializarCategorias() {
  const erro = document.getElementById("fs-categorias-erro");
  const lista = document.getElementById("fs-categorias-lista");
  if (lista) lista.innerHTML = `<div style="padding:16px;">${skeletonLinhas(4, 48)}</div>`;

  document.getElementById("fs-btn-nova-categoria")?.addEventListener("click", () => abrirModal());
  document.getElementById("fs-fechar-categoria")?.addEventListener("click", fecharModal);
  document.getElementById("fs-cancelar-categoria")?.addEventListener("click", fecharModal);
  document.getElementById("fs-categoria-natureza")?.addEventListener("change", alternarEssencial);
  document.getElementById("fs-modal-categoria")?.addEventListener("click", (e) => {
    if (e.target.id === "fs-modal-categoria") fecharModal();
  });

  document.getElementById("fs-cat-busca")?.addEventListener("input", (e) => {
    termoBusca = e.target.value.trim().toLowerCase();
    renderizarLista();
  });

  document.querySelectorAll("[data-cat-filtro]").forEach((btn) => {
    btn.addEventListener("click", () => {
      filtroNatureza = btn.dataset.catFiltro;
      document.querySelectorAll("[data-cat-filtro]").forEach((b) => {
        b.setAttribute("aria-pressed", String(b === btn));
      });
      renderizarLista();
    });
  });

  document.addEventListener("keydown", (e) => {
    const modal = document.getElementById("fs-modal-categoria");
    if (e.key === "Escape" && modal?.getAttribute("aria-hidden") === "false") fecharModal();
  });

  try {
    await carregarCategorias();
  } catch (err) {
    if (erro) {
      erro.hidden = false;
      erro.textContent = traduzirErroSupabase(err, "Não foi possível carregar as categorias.");
    }
  }
}

export function configurarFormularioCategoria() {
  const form = document.getElementById("fs-form-categoria");
  const erro = document.getElementById("fs-form-categoria-erro");
  if (!form || !erro || form.dataset.configurado === "true") return;
  form.dataset.configurado = "true";

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    erro.hidden = true;
    const btn = document.getElementById("fs-btn-salvar-categoria");
    if (btn) btn.disabled = true;

    try {
      const id = document.getElementById("fs-categoria-id").value;
      const nome = document.getElementById("fs-categoria-nome").value.trim();
      const natureza = document.getElementById("fs-categoria-natureza").value;
      const essencial = natureza === "expense" && document.getElementById("fs-categoria-essencial").checked;

      if (!nome) throw new Error("Informe o nome da categoria.");

      if (id) {
        await atualizarCategoria({ id, name: nome, is_essential: essencial });
        showToast("Categoria atualizada!", "success");
      } else {
        await criarCategoria({ name: nome, nature: natureza, is_essential: essencial });
        showToast("Categoria criada!", "success");
      }

      fecharModal();
      await carregarCategorias();
    } catch (err) {
      erro.textContent = traduzirErroSupabase(err, "Não foi possível salvar a categoria.");
      erro.hidden = false;
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}
