/**
 * js/modules/score.js
 * ---------------------------------------------------------
 * Motor determinístico do FinScore (0–100) baseado em 4
 * pilares reais de saúde financeira (25 pontos cada).
 * ---------------------------------------------------------
 */
import { faixaDoScore } from "./utils.js";

function clamp(v, min = 0, max = 25) {
  return Math.max(min, Math.min(max, Math.round(v)));
}

/**
 * Calcula o FinScore real (0–100) a partir dos dados do dashboard.
 * @param {object} dados
 */
export function calcularFinScore(dados = {}) {
  const saldo = Number(dados.saldoDisponivelCents || 0);
  const receitas = Number(dados.receitasMesCents || 0);
  const despesas = Number(dados.despesasMesCents || 0);
  const essenciais = Number(dados.despesasEssenciaisMesCents || 0);
  const naoEssenciais = Number(dados.despesasNaoEssenciaisMesCents || 0);
  const previsao30 = Number(dados.previsao30DiasCents || 0);
  const atrasados = Array.isArray(dados.compromissosAtrasados) ? dados.compromissosAtrasados : [];
  const total30 = Number(dados.totalCompromissos30Dias || 0);
  const temContas = Boolean(dados.onboarding?.temContas ?? (dados.contas?.length > 0));
  const temLancamentos = Boolean(dados.onboarding?.temLancamentos ?? (receitas > 0 || despesas > 0));

  if (!temContas || (!temLancamentos && previsao30 === 0 && atrasados.length === 0)) {
    return {
      score: 0,
      suficiente: false,
      motivoInsuficiente:
        "Cadastre ao menos uma conta e alguns lançamentos para calcular seu FinScore com precisão.",
      faixa: {
        nome: "Em construção",
        rotulo: "Em construção",
        cor: "var(--fs-text-muted)",
        descricao: "Adicione movimentações para liberar seu diagnóstico completo.",
      },
      pilares: [],
    };
  }

  // Pilar 1: Folga de caixa nos próximos 30 dias (0–25)
  const baseReferencia = Math.max(despesas, Number(dados.saidasFuturas30Cents || 0), 10000);
  let ptsCaixa = 12;
  let resumoCaixa = "";
  let dicaCaixa = "";

  if (previsao30 < 0) {
    const deficitRatio = Math.abs(previsao30) / baseReferencia;
    ptsCaixa = clamp(10 - deficitRatio * 10, 0, 10);
    resumoCaixa = "Projeção de 30 dias negativa.";
    dicaCaixa = "Reduza saídas ou revise compromissos próximos para evitar saldo negativo.";
  } else if (previsao30 >= baseReferencia * 0.5) {
    ptsCaixa = 25;
    resumoCaixa = "Folga confortável para os próximos 30 dias.";
    dicaCaixa = "Ótimo colchão de liquidez. Considere investir parte do excedente.";
  } else {
    const ratio = previsao30 / (baseReferencia * 0.5);
    ptsCaixa = clamp(14 + ratio * 11, 14, 24);
    resumoCaixa = "Caixa positivo, mas com margem moderada.";
    dicaCaixa = "Busque manter ao menos metade das despesas mensais como folga.";
  }

  // Pilar 2: Taxa de economia no mês (0–25)
  let ptsEconomia = 0;
  let resumoEconomia = "";
  let dicaEconomia = "";

  if (receitas <= 0 && despesas > 0) {
    ptsEconomia = 4;
    resumoEconomia = "Há despesas no mês, mas nenhuma receita registrada.";
    dicaEconomia = "Registre suas entradas para acompanhar corretamente sua taxa de economia.";
  } else if (receitas <= 0) {
    ptsEconomia = 12;
    resumoEconomia = "Sem entradas ou saídas registradas neste mês.";
    dicaEconomia = "Lance suas receitas e despesas do mês para medir seu ritmo.";
  } else {
    const taxa = (receitas - despesas) / receitas;
    if (taxa >= 0.25) {
      ptsEconomia = 25;
      resumoEconomia = `Economizando ${Math.round(taxa * 100)}% das receitas do mês.`;
      dicaEconomia = "Excelente disciplina de economia!";
    } else if (taxa >= 0) {
      ptsEconomia = clamp(12 + (taxa / 0.25) * 13, 12, 24);
      resumoEconomia = `Economizando ${Math.round(taxa * 100)}% das receitas do mês.`;
      dicaEconomia = "Tente aproximar sua economia de 20% ou mais.";
    } else {
      ptsEconomia = clamp(10 + taxa * 10, 0, 10);
      resumoEconomia = `Gastos ${Math.round(Math.abs(taxa) * 100)}% acima das receitas.`;
      dicaEconomia = "Priorize revisar despesas não essenciais neste mês.";
    }
  }

  // Pilar 3: Compromissos em dia (0–25)
  let ptsCompromissos = 25;
  let resumoComp = "Nenhum compromisso em atraso.";
  let dicaComp = "Continue acompanhando o Planejamento para manter tudo em dia.";

  if (atrasados.length > 0) {
    const penalidade = Math.min(25, atrasados.length * 7);
    ptsCompromissos = clamp(25 - penalidade, 0, 25);
    resumoComp = `${atrasados.length} compromisso(s) em atraso.`;
    dicaComp = "Efetive ou cancele os itens vencidos para recuperar sua pontuação.";
  } else if (total30 === 0 && saldo >= 0) {
    ptsCompromissos = 22;
    resumoComp = "Sem atrasos e sem pendências próximas.";
    dicaComp = "Cadastre contas fixas no Planejamento para melhorar a previsibilidade.";
  }

  // Pilar 4: Proporção Essenciais × Não essenciais (0–25)
  const totalCategorizado = essenciais + naoEssenciais;
  let ptsEssenciais = 16;
  let resumoEss = "Sem despesas suficientes para avaliar essenciais.";
  let dicaEss = "Marque categorias essenciais em Categorias para refinar este pilar.";

  if (totalCategorizado > 0) {
    const pctNaoEssencial = naoEssenciais / totalCategorizado;
    if (pctNaoEssencial <= 0.35) {
      ptsEssenciais = 25;
      resumoEss = `${Math.round(pctNaoEssencial * 100)}% em gastos não essenciais.`;
      dicaEss = "Equilíbrio excelente entre necessidades e estilo de vida.";
    } else if (pctNaoEssencial <= 0.55) {
      ptsEssenciais = clamp(24 - ((pctNaoEssencial - 0.35) / 0.2) * 8, 16, 24);
      resumoEss = `${Math.round(pctNaoEssencial * 100)}% em gastos não essenciais.`;
      dicaEss = "Boa margem, mas observe compras variáveis no fim do mês.";
    } else {
      ptsEssenciais = clamp(15 - ((pctNaoEssencial - 0.55) / 0.45) * 12, 3, 15);
      resumoEss = `${Math.round(pctNaoEssencial * 100)}% em gastos não essenciais.`;
      dicaEss = "Revisar lazer e compras supérfluas pode acelerar suas metas.";
    }
  }

  const pilares = [
    {
      id: "folga_caixa",
      titulo: "Folga de caixa (30 dias)",
      pontos: ptsCaixa,
      maximo: 25,
      status: ptsCaixa >= 20 ? "otimo" : ptsCaixa >= 12 ? "atencao" : "critico",
      resumo: resumoCaixa,
      dica: dicaCaixa,
    },
    {
      id: "taxa_economia",
      titulo: "Taxa de economia no mês",
      pontos: ptsEconomia,
      maximo: 25,
      status: ptsEconomia >= 20 ? "otimo" : ptsEconomia >= 12 ? "atencao" : "critico",
      resumo: resumoEconomia,
      dica: dicaEconomia,
    },
    {
      id: "compromissos_dia",
      titulo: "Compromissos em dia",
      pontos: ptsCompromissos,
      maximo: 25,
      status: ptsCompromissos >= 20 ? "otimo" : ptsCompromissos >= 12 ? "atencao" : "critico",
      resumo: resumoComp,
      dica: dicaComp,
    },
    {
      id: "essenciais_proporcao",
      titulo: "Essenciais × Não essenciais",
      pontos: ptsEssenciais,
      maximo: 25,
      status: ptsEssenciais >= 20 ? "otimo" : ptsEssenciais >= 12 ? "atencao" : "critico",
      resumo: resumoEss,
      dica: dicaEss,
    },
  ];

  const score = Math.max(0, Math.min(100, pilares.reduce((s, p) => s + p.pontos, 0)));

  return {
    score,
    suficiente: true,
    faixa: faixaDoScore(score),
    pilares,
  };
}
