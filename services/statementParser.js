/**
 * services/statementParser.js
 * ---------------------------------------------------------
 * Parser 100% client-side de extratos bancários em PDF
 * (Nubank e Sicoob) com auto-detecção de banco, limpeza de
 * descrições, detecção de estornos/duplicidades e sugestão
 * automática de categoria.
 * ---------------------------------------------------------
 */

const MESES_PT = {
  JAN: "01",
  FEV: "02",
  MAR: "03",
  ABR: "04",
  MAI: "05",
  JUN: "06",
  JUL: "07",
  AGO: "08",
  SET: "09",
  OUT: "10",
  NOV: "11",
  DEZ: "12",
};

/** Converte "1.709,02" ou "12,90" em centavos inteiros. */
function parseBRLCents(texto) {
  const limpo = String(texto || "")
    .replace(/[^\d.,]/g, "")
    .replaceAll(".", "")
    .replace(",", ".");
  const num = Number(limpo);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

/** Normaliza texto para comparação de palavras-chave / nomes. */
export function normalizarTexto(texto = "") {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Detecta automaticamente o banco a partir do texto extraído do PDF.
 * @param {string} texto
 * @returns {'nubank'|'sicoob'|null}
 */
export function detectarBanco(texto = "") {
  const full = String(texto || "");
  const upper = full.toUpperCase();
  const cabecalho = upper.slice(0, 1200);

  // Sinais estruturais exclusivos do Sicoob (SISBR)
  if (
    cabecalho.includes("SISTEMA DE COOPERATIVAS DE CRÉDITO DO BRASIL") ||
    cabecalho.includes("PLATAFORMA DE SERVIÇOS FINANCEIROS DO SICOOB") ||
    cabecalho.includes("SISBR") ||
    (cabecalho.includes("EXTRATO CONTA CORRENTE") && upper.includes("HISTÓRICO DE MOVIMENTAÇÃO"))
  ) {
    return "sicoob";
  }

  // Sinais estruturais exclusivos do Nubank
  if (
    upper.includes("NUBANK.COM.BR/CONTATOS#OUVIDORIA") ||
    upper.includes("NU PAGAMENTOS S.A.") ||
    upper.includes("NU FINANCEIRA S.A.") ||
    /MOVIMENTAÇÕES[\s\S]{0,160}\d{2}\s+(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)\s+\d{4}\s+TOTAL DE (ENTRADAS|SAÍDAS)/i.test(
      full
    )
  ) {
    return "nubank";
  }

  // Fallbacks mais amplos (caso seja layout parcial)
  if (upper.includes("HISTÓRICO DE MOVIMENTAÇÃO") && upper.includes("SALDO DO DIA")) {
    return "sicoob";
  }
  if (upper.includes("NUBANK") || upper.includes("NU PAGAMENTOS") || upper.includes("NU FINANCEIRA")) {
    return "nubank";
  }
  if (upper.includes("SICOOB")) {
    return "sicoob";
  }
  return null;
}

/** Limpa descrições longas de Pix do Nubank mantendo o nome útil. */
function limparDescricaoNubank(bruto) {
  let s = String(bruto || "").replace(/\s+/g, " ").trim();

  if (/^Transferência enviada pelo Pix\s+/i.test(s)) {
    const rest = s.replace(/^Transferência enviada pelo Pix\s+/i, "");
    const nome = rest.split(/\s+-\s+|\s+\(Transferência enviada\)/i)[0].trim();
    return `Pix enviado — ${nome || rest}`;
  }
  if (/^Transferência recebida pelo Pix\s+/i.test(s)) {
    const rest = s.replace(/^Transferência recebida pelo Pix\s+/i, "");
    const nome = rest.split(/\s+-\s+/i)[0].trim();
    return `Pix recebido — ${nome || rest}`;
  }
  if (/^Compra no débito\s+/i.test(s)) {
    return s.replace(/^Compra no débito\s+/i, "").trim();
  }
  if (/^Compra no crédito\s+/i.test(s)) {
    return s.replace(/^Compra no crédito\s+/i, "").trim();
  }
  return s;
}

/**
 * Faz o parse de uma lista de linhas extraídas de um extrato Nubank.
 * @param {string[]} linhas
 */
export function parseNubankLinhas(linhas) {
  const itens = [];
  let dataAtual = null;
  let tipoAtual = null; // 'income' | 'expense'
  let emMovimentacoes = false;
  let bufferDesc = [];
  let titular = "";

  const textoTodo = linhas.join("\n");
  const matchSaldoInicial = textoTodo.match(/Saldo inicial\s+([\d.]+,\d{2})/i);
  const matchSaldoInicialStack = !matchSaldoInicial
    ? textoTodo.match(/Saldo inicial[\s\S]{0,120}?Saldo final do período\s+([\d.]+,\d{2})\s+[+-][\d.]+,\d{2}\s+[+-][\d.]+,\d{2}/i)
    : null;
  const matchSaldoFinal = textoTodo.match(/Saldo final do período\s+R?\$?\s*(-?[\d.]+,\d{2})/i);

  const limparBuffer = () => {
    bufferDesc = [];
  };

  let contaNubank = "";
  for (const raw of linhas) {
    const l = raw.trim();
    if (/^Movimentações$/i.test(l)) break;
    if (!titular && l && !/extrato|valores|movimenta|saldo|cnpj/i.test(l)) {
      titular = l;
    } else if (!contaNubank && /^\d{6,}-\d$/.test(l)) {
      contaNubank = l;
    }
  }

  const isRodapeOuCabecalho = (linha) => {
    return (
      !linha ||
      /^Tem alguma dúvida\?/i.test(linha) ||
      /^metropolitanas\)/i.test(linha) ||
      /^Caso a solução fornecida/i.test(linha) ||
      /^disponíveis em nubank\.com\.br/i.test(linha) ||
      /^Extrato gerado dia/i.test(linha) ||
      /^O saldo líquido corresponde/i.test(linha) ||
      /^Não nos responsabilizamos/i.test(linha) ||
      /^Asseguramos a autenticidade/i.test(linha) ||
      /^Nu Financeira S\.A\./i.test(linha) ||
      /^Nu Pagamentos S\.A\./i.test(linha) ||
      /^Investimento$/i.test(linha) ||
      /^Pagamento$/i.test(linha) ||
      /^CNPJ:/i.test(linha) ||
      /^CPF Agência Conta$/i.test(linha) ||
      /^a \d{2} DE [A-ZÇ]+ DE \d{4}/i.test(linha) ||
      (Boolean(contaNubank) && linha === contaNubank && bufferDesc.length === 0)
    );
  };

  for (let i = 0; i < linhas.length; i += 1) {
    const linha = String(linhas[i] || "").trim();
    if (!linha) continue;

    if (!emMovimentacoes) {
      if (/^Movimentações$/i.test(linha)) {
        emMovimentacoes = true;
      }
      continue;
    }

    // Cabeçalho de página repetido
    if (titular && linha === titular) {
      limparBuffer();
      continue;
    }
    // Linha de CPF/Agência repetida logo após o nome do titular no topo da página
    if (bufferDesc.length === 0 && /^•••\.\d{3}\.\d{3}-••/.test(linha)) {
      continue;
    }
    if (isRodapeOuCabecalho(linha)) {
      limparBuffer();
      continue;
    }

    // Nova data + Total de entradas/saídas
    const mDataTipo = linha.match(
      /^(\d{2})\s+(JAN|FEV|MAR|ABR|MAI|JUN|JUL|AGO|SET|OUT|NOV|DEZ)\s+(\d{4})\s+Total de (entradas|saídas)\s+[+-]\s*[\d.]+,\d{2}$/i
    );
    if (mDataTipo) {
      dataAtual = `${mDataTipo[3]}-${MESES_PT[mDataTipo[2].toUpperCase()]}-${mDataTipo[1]}`;
      tipoAtual = mDataTipo[4].toLowerCase() === "entradas" ? "income" : "expense";
      limparBuffer();
      continue;
    }

    // Mesma data, troca de Total de entradas <-> Total de saídas
    const mSoTipo = linha.match(/^Total de (entradas|saídas)\s+[+-]\s*[\d.]+,\d{2}$/i);
    if (mSoTipo) {
      tipoAtual = mSoTipo[1].toLowerCase() === "entradas" ? "income" : "expense";
      limparBuffer();
      continue;
    }

    if (!dataAtual || !tipoAtual) continue;

    // Caso o valor esteja sozinho na linha (quebra do pdf.js/pypdf)
    if (/^[\d.]+,\d{2}$/.test(linha) && bufferDesc.length > 0) {
      const amountCents = parseBRLCents(linha);
      const descBruta = bufferDesc.join(" ");
      limparBuffer();
      if (amountCents > 0) {
        itens.push({
          date: dataAtual,
          type: tipoAtual,
          amountCents,
          description: limparDescricaoNubank(descBruta),
          rawDescription: descBruta,
          isReversalHint: /estorno|devolu[çc][ãa]o|reembolso/i.test(descBruta),
        });
      }
      continue;
    }

    // Linha termina com valor monetário (ex.: "Compra no débito DL *Spotify 12,90")
    const mComValor = linha.match(/^(.+?)\s+([\d.]+,\d{2})$/);
    if (mComValor) {
      const prefixo = mComValor[1].trim();
      const amountCents = parseBRLCents(mComValor[2]);
      // Evita confundir número de conta/agência no fim da linha (ex.: "Agência: 1546")
      if (!/Agência:|Conta:/i.test(prefixo) && amountCents > 0) {
        const descBruta = [...bufferDesc, prefixo].join(" ").trim();
        limparBuffer();
        itens.push({
          date: dataAtual,
          type: tipoAtual,
          amountCents,
          description: limparDescricaoNubank(descBruta),
          rawDescription: descBruta,
          isReversalHint: /estorno|devolu[çc][ãa]o|reembolso/i.test(descBruta),
        });
        continue;
      }
    }

    bufferDesc.push(linha);
  }

  const openingMatch = matchSaldoInicial || matchSaldoInicialStack;
  return {
    bank: "nubank",
    bankLabel: "Nubank",
    accountHolder: titular,
    openingBalanceCents: openingMatch ? parseBRLCents(openingMatch[1]) : null,
    closingBalanceCents: matchSaldoFinal ? parseBRLCents(matchSaldoFinal[1].replace("-", "")) * (matchSaldoFinal[1].startsWith("-") ? -1 : 1) : null,
    transactions: itens,
  };
}

/** Constrói uma descrição limpa para lançamentos do Sicoob usando o histórico + detalhes. */
function formatarDescricaoSicoob(hist, detalhes) {
  const limpos = detalhes
    .map((l) => l.trim())
    .filter(
      (l) =>
        l &&
        !/^DOC\.:/i.test(l) &&
        !/^\*{3}\.\d{3}\.\d{3}-\*{2}$/.test(l) &&
        !/^\d{2}\.\d{3}\.\d{3}\s+\d{4}-\d{2}$/.test(l) &&
        !/^(Pagamento Pix|Recebimento Pix|Transferência Pix|Pix enviado|Pix recebido|Solicitacao Pix|Cobranca gerada pelo PDV)$/i.test(l)
    );

  // Extrai favorecido/remetente quando houver
  let nome = "";
  const favLine = limpos.find((l) => /^FAV\.:\s*/i.test(l));
  const remLine = limpos.find((l) => /^REM\.:\s*/i.test(l));

  if (favLine) {
    nome = favLine.replace(/^FAV\.:\s*/i, "").trim();
  } else if (remLine) {
    nome = remLine.replace(/^REM\.:\s*/i, "").trim();
  } else if (limpos.length) {
    nome = limpos[0];
  }

  const histUp = hist.toUpperCase();
  if (histUp.includes("CRÉD.FL.PG.SALÁ")) return "Salário";
  if (histUp.includes("CRÉD.FL.PAG.FÉR")) return "Férias";
  if (histUp.includes("DEB.RECAR PRÉ-PAGA")) return "Recarga pré-paga";
  if (histUp.includes("EST.DÉB.EMPRÉSTIMO")) return "Estorno débito empréstimo";
  if (histUp.includes("DÉB.EMPRÉSTIMO")) return "Débito empréstimo";
  if (histUp.includes("DÉB.TIT.COMPE")) return "Pagamento de boleto / título";
  if (histUp.includes("DÉB.IOF")) return "IOF";
  if (histUp.includes("JUROS CHQ ESPECIAL")) return "Juros cheque especial";
  if (histUp.includes("JUROS ADIANT") || histUp.includes("JUROS AD.DEPOSIT")) {
    return "Juros adiantamento a depositante";
  }
  if (histUp.includes("PIX")) {
    if (histUp.includes("REC") || histUp.includes("RECEB")) {
      return nome ? `Pix recebido — ${nome}` : "Pix recebido";
    }
    return nome ? `Pix enviado — ${nome}` : "Pix enviado";
  }

  return nome ? `${hist} — ${nome}` : hist;
}

/**
 * Faz o parse de uma lista de linhas extraídas de um extrato Sicoob (SISBR).
 * @param {string[]} linhas
 */
export function parseSicoobLinhas(linhas) {
  const textoTodo = linhas.join("\n");

  // Detecta período (ex.: "PERÍODO: 01/11/2026 - 30/11/2026")
  const mPeriodo = textoTodo.match(/PERÍODO:\s*(\d{2})\/(\d{2})\/(\d{4})\s*-\s*(\d{2})\/(\d{2})\/(\d{4})/i);
  const startMonth = mPeriodo ? Number(mPeriodo[2]) : new Date().getMonth() + 1;
  const startYear = mPeriodo ? Number(mPeriodo[3]) : new Date().getFullYear();
  const endMonth = mPeriodo ? Number(mPeriodo[5]) : startMonth;
  const endYear = mPeriodo ? Number(mPeriodo[6]) : startYear;

  // Detecta titular
  const mTitular = textoTodo.match(/CONTA:\s*[\d.-]+\s*\/\s*(.+)/i);
  const titular = mTitular ? mTitular[1].trim() : "";

  const inferirAno = (mesNum) => {
    if (startYear === endYear) return endYear;
    return mesNum >= startMonth ? startYear : endYear;
  };

  let openingBalanceCents = null;
  let closingBalanceCents = null;
  let emHistorico = false;
  const entradas = [];
  let atual = null;

  const fecharAtual = () => {
    if (!atual) return;
    entradas.push(atual);
    atual = null;
  };

  for (let i = 0; i < linhas.length; i += 1) {
    const linha = String(linhas[i] || "").trim();
    if (!linha) continue;

    if (!emHistorico) {
      if (/HISTÓRICO DE MOVIMENTAÇÃO/i.test(linha)) {
        emHistorico = true;
      }
      continue;
    }

    if (/^DATA\s+HISTÓRICO\s+VALOR$/i.test(linha)) continue;

    if (/^RESUMO$/i.test(linha)) {
      fecharAtual();
      break;
    }

    // Saldo anterior / bloqueado / do dia
    const mSaldo = linha.match(/^(\d{2})\/(\d{2})\s+(SALDO ANTERIOR|SALDO BLOQ\.ANTERIOR|SALDO DO DIA)\s+([\d.]+,\d{2})([CD*])?$/i);
    if (mSaldo) {
      fecharAtual();
      const val = parseBRLCents(mSaldo[4]);
      const flag = (mSaldo[5] || "C").toUpperCase();
      if (mSaldo[3].toUpperCase() === "SALDO ANTERIOR") {
        openingBalanceCents = flag === "D" ? -val : val;
      } else if (mSaldo[3].toUpperCase() === "SALDO DO DIA") {
        closingBalanceCents = flag === "D" ? -val : val;
      }
      continue;
    }

    // Nova linha de transação com sinal C/D na mesma linha (com ou sem espaço antes de C/D)
    const mTx = linha.match(/^(\d{2})\/(\d{2})\s+(.+?)\s+([\d.]+,\d{2})\s*([CD])$/i);
    if (mTx) {
      fecharAtual();
      const dia = mTx[1];
      const mes = mTx[2];
      const ano = inferirAno(Number(mes));
      atual = {
        date: `${ano}-${mes}-${dia}`,
        hist: mTx[3].trim(),
        amountCents: parseBRLCents(mTx[4]),
        type: mTx[5].toUpperCase() === "C" ? "income" : "expense",
        detalhes: [],
      };
      continue;
    }

    // Nova linha de transação com C/D quebrado na linha seguinte
    const mTxSemSinal = linha.match(/^(\d{2})\/(\d{2})\s+(.+?)\s+([\d.]+,\d{2})$/);
    if (mTxSemSinal) {
      const prox = String(linhas[i + 1] || "").trim().toUpperCase();
      if (prox === "C" || prox === "D") {
        fecharAtual();
        const dia = mTxSemSinal[1];
        const mes = mTxSemSinal[2];
        const ano = inferirAno(Number(mes));
        atual = {
          date: `${ano}-${mes}-${dia}`,
          hist: mTxSemSinal[3].trim(),
          amountCents: parseBRLCents(mTxSemSinal[4]),
          type: prox === "C" ? "income" : "expense",
          detalhes: [],
        };
        i += 1; // consome a linha C/D
        continue;
      }
    }

    if (atual) {
      atual.detalhes.push(linha);
    }
  }
  fecharAtual();

  const titularNorm = normalizarTexto(titular);

  const transactions = entradas.map((e) => {
    const description = formatarDescricaoSicoob(e.hist, e.detalhes);
    const isReversalHint = /^EST\./i.test(e.hist) || /estorno/i.test(e.hist);
    const detailsJoined = e.detalhes.join(" ");
    const detailsText = normalizarTexto(detailsJoined);
    const favMatch = detailsJoined.match(/FAV\.:\s*([^\n]+)/i);
    const favOutroTitular = Boolean(
      favMatch && titularNorm && !normalizarTexto(favMatch[1]).includes(titularNorm)
    );
    const isSelfTransferHint = Boolean(
      titularNorm &&
        /pix/i.test(e.hist) &&
        detailsText.includes(titularNorm) &&
        !favOutroTitular &&
        (/if-msm/i.test(e.hist) || /rec\.outra if mt/i.test(e.hist))
    );
    return {
      date: e.date,
      type: e.type,
      amountCents: e.amountCents,
      description,
      rawDescription: `${e.hist} ${detailsJoined}`.trim(),
      isReversalHint,
      isSelfTransferHint,
    };
  });

  return {
    bank: "sicoob",
    bankLabel: "Sicoob",
    accountHolder: titular,
    openingBalanceCents,
    closingBalanceCents,
    transactions,
  };
}

/**
 * Faz o parse automático (detecta Nubank ou Sicoob) a partir das linhas do PDF.
 * @param {string[]} linhas
 */
export function parseExtratoLinhas(linhas) {
  const texto = linhas.join("\n");
  const banco = detectarBanco(texto);
  if (banco === "sicoob") return parseSicoobLinhas(linhas);
  if (banco === "nubank") return parseNubankLinhas(linhas);
  throw new Error("Banco não reconhecido. Envie um extrato em PDF do Nubank ou do Sicoob.");
}

const REGRAS_CATEGORIA = [
  { nature: "income", catKeys: ["salario", "renda"], terms: ["salario", "fl.pg.sala", "ferias", "fl.pag.fer", "pagamento de salario"] },
  { nature: "expense", catKeys: ["assinatura", "lazer", "streaming"], terms: ["spotify", "netflix", "amazon prime", "wellhub", "gympass", "disney", "max", "youtube"] },
  { nature: "expense", catKeys: ["transporte", "combustivel", "carro", "mobilidade"], terms: ["posto", "combustiv", "petromile", "petrogil", "uber", "99", "estacionamento", "pedagio", "bike", "oficina", "recuperadora"] },
  { nature: "expense", catKeys: ["alimentacao", "mercado", "restaurante", "comida"], terms: ["ifood", "mercado", "supermercado", "varejao", "alimentos", "panificadora", "padaria", "hamburgueria", "smash", "restaurante", "emporium", "zamp", "burger", "pizza", "cafe", "lanches"] },
  { nature: "expense", catKeys: ["telefone", "celular", "internet", "comunicacao"], terms: ["recarga", "vivo", "claro", "tim", "oi", "internet", "fibra"] },
  { nature: "expense", catKeys: ["cartao", "fatura"], terms: ["pagamento de fatura", "fatura cartao"] },
  { nature: "expense", catKeys: ["emprestimo", "divida", "financiamento"], terms: ["emprestimo", "financiamento", "parcela"] },
  { nature: "expense", catKeys: ["taxa", "juros", "banco", "financeiro", "outros"], terms: ["iof", "juros", "tarifa", "anuidade", "cheque especial", "adiantamento"] },
  { nature: "expense", catKeys: ["moradia", "casa", "reforma"], terms: ["aluguel", "condominio", "energia", "copel", "sanepar", "agua", "luz", "gas", "tintas", "floricultura", "material de construcao"] },
  { nature: "expense", catKeys: ["saude", "farmacia"], terms: ["farmacia", "drogaria", "hospital", "clinica", "medico", "dentista", "laboratorio"] },
  { nature: "expense", catKeys: ["educacao"], terms: ["escola", "faculdade", "curso", "udemy", "alura", "livro"] },
  { nature: "expense", catKeys: ["lazer", "entretenimento"], terms: ["uticket", "ingresso", "cinema", "show", "bar", "cerveja"] },
];

/**
 * Sugere o `category_id` mais adequado do usuário para um item importado.
 */
export function sugerirCategoriaId(item, categorias = []) {
  const doTipo = categorias.filter((c) => !c.archived_at && c.nature === item.type);
  if (!doTipo.length) return "";

  const texto = normalizarTexto(`${item.description} ${item.rawDescription || ""}`);

  for (const regra of REGRAS_CATEGORIA) {
    if (regra.nature !== item.type) continue;
    if (!regra.terms.some((t) => texto.includes(normalizarTexto(t)))) continue;

    const match = doTipo.find((c) => {
      const catNorm = normalizarTexto(c.name);
      return regra.catKeys.some((k) => catNorm.includes(normalizarTexto(k)));
    });
    if (match) return match.id;
  }

  // Fallback: procura "Outros"
  const outros = doTipo.find((c) => normalizarTexto(c.name).includes("outro"));
  return outros ? outros.id : doTipo[0].id;
}

/**
 * Extrai linhas preservando a ordem visual (eixo Y) usando PDF.js.
 * @param {File} file
 * @returns {Promise<string[]>}
 */
export async function extrairLinhasPDF(file) {
  const pdfjsLib = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs");
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const todasLinhas = [];

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();

    // Agrupa itens de texto por coordenada Y aproximada (tolerância 2.5px)
    const rows = [];
    for (const item of content.items) {
      const str = String(item.str || "").trim();
      if (!str) continue;
      const y = item.transform[5];
      const x = item.transform[4];

      let row = rows.find((r) => Math.abs(r.y - y) <= 2.5);
      if (!row) {
        row = { y, cells: [] };
        rows.push(row);
      }
      row.cells.push({ x, str });
    }

    rows.sort((a, b) => b.y - a.y);
    for (const row of rows) {
      row.cells.sort((a, b) => a.x - b.x);
      const line = row.cells.map((c) => c.str).join(" ").replace(/\s+/g, " ").trim();
      if (line) todasLinhas.push(line);
    }
  }

  return todasLinhas;
}
