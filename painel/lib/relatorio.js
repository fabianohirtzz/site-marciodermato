// Cálculo do relatório mensal do funil. Puro: recebe linhas de mt_leads e
// mt_investimento e devolve números prontos. Divisão por zero vira null.
//
// O lead conta pelo que JÁ ACONTECEU, não pela coluna atual do kanban:
// agendou = tem data de consulta; compareceu = compareceu true; fechou = vendeu > 0.
// Assim, quem compareceu e depois foi perdido continua no comparecimento.

const FMT_MES = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' });

/** 'YYYY-MM' no fuso do consultório (um lead às 23h do dia 31 é do mês 31). */
export function mesDe(iso) {
  return FMT_MES.format(new Date(iso)).slice(0, 7);
}

const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : 0);
const div = (a, b) => (b > 0 ? a / b : null);

function investimentoDoMes(investimentos, mes) {
  return investimentos.filter((i) => String(i.mes).slice(0, 7) === mes).reduce((s, i) => s + num(i.valor), 0);
}

export function resumoDoMes(leads, investimentos, mes) {
  const doMes = leads.filter((l) => mesDe(l.criado_em) === mes);
  const funil = {
    leads: doMes.length,
    conversa: doMes.filter((l) => l.etapa !== 'novo').length,
    agendados: doMes.filter((l) => !!l.data_consulta).length,
    compareceram: doMes.filter((l) => l.compareceu === true).length,
    fecharam: doMes.filter((l) => num(l.valor_vendido) > 0).length,
  };

  const contagem = new Map();
  for (const l of doMes) {
    if (l.etapa === 'perdido' && l.motivo_perda) contagem.set(l.motivo_perda, (contagem.get(l.motivo_perda) || 0) + 1);
  }
  const perdas = [...contagem].map(([motivo, n]) => ({ motivo, n })).sort((a, b) => b.n - a.n);

  const investimento = investimentoDoMes(investimentos, mes);
  const vendido = doMes.reduce((s, l) => s + num(l.valor_vendido), 0);
  const consultas = doMes.reduce((s, l) => s + num(l.valor_consulta), 0);
  // Investimento zero quase sempre é "ainda não lançado": custo por lead fica sem dados.
  const comInvest = (v) => (investimento > 0 ? v : null);
  const dinheiro = {
    investimento,
    cpl: comInvest(div(investimento, funil.leads)),
    custoConsulta: comInvest(div(investimento, funil.compareceram)),
    orcado: doMes.reduce((s, l) => s + num(l.valor_orcado), 0),
    vendido,
    consultas,
    retorno: div(vendido + consultas, investimento),
    roi: div(vendido + consultas - investimento, investimento),
    ticketMedio: div(vendido, funil.fecharam),
  };

  const origens = new Map();
  for (const l of doMes) {
    const o = origens.get(l.origem) || { origem: l.origem, leads: 0, vendido: 0 };
    o.leads += 1;
    o.vendido += num(l.valor_vendido);
    origens.set(l.origem, o);
  }
  const porOrigem = [...origens.values()].sort((a, b) => b.leads - a.leads || b.vendido - a.vendido);

  return { funil, perdas, dinheiro, porOrigem };
}

/** Série mensal do mês mais antigo (lead ou investimento) até o mais recente. */
export function evolucao(leads, investimentos) {
  const meses = new Set([
    ...leads.map((l) => mesDe(l.criado_em)),
    ...investimentos.map((i) => String(i.mes).slice(0, 7)),
  ]);
  return [...meses].sort().map((mes) => {
    const { funil, dinheiro } = resumoDoMes(leads, investimentos, mes);
    return { mes, leads: funil.leads, investimento: dinheiro.investimento, cpl: dinheiro.cpl, vendido: dinheiro.vendido };
  });
}
