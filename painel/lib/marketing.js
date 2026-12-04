// Agregação das métricas diárias de mt_metricas para as abas de Marketing.
// Puro: recebe linhas { dia, metrica, dimensao, valor } e devolve números prontos.

const pad = (n) => String(n).padStart(2, '0');

/** Último dia do mês 'YYYY-MM' como número. */
export function diasNoMes(mes) {
  return new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).getUTCDate();
}

/** 'YYYY-MM' do mês anterior. */
export function mesAntes(mes) {
  const d = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7) - 2, 15));
  return d.toISOString().slice(0, 7);
}

/** Intervalo [ini, fim] ('YYYY-MM-DD') do mês, ou só até o dia `ate` (1-31). */
export function intervalo(mes, ate = diasNoMes(mes)) {
  return { ini: `${mes}-01`, fim: `${mes}-${pad(Math.min(ate, diasNoMes(mes)))}` };
}

/**
 * Janela de comparação: mês corrente pela metade compara com os mesmos dias do mês
 * anterior (1 a N), senão a queda é falsa. Mês fechado compara com o anterior inteiro.
 */
export function janelas(mes, ultimoDiaComDado) {
  const n = ultimoDiaComDado ? +ultimoDiaComDado.slice(8, 10) : diasNoMes(mes);
  const completo = n >= diasNoMes(mes);
  const ant = mesAntes(mes);
  return {
    atual: intervalo(mes, n),
    anterior: completo ? intervalo(ant) : intervalo(ant, n),
    parcial: !completo,
    dias: n,
  };
}

const dentro = (l, { ini, fim }) => l.dia >= ini && l.dia <= fim;

/** Visão agregada das linhas de uma fonte dentro de um intervalo. */
export function agregar(linhas, faixa) {
  const ls = linhas.filter((l) => dentro(l, faixa));
  const totais = ls.filter((l) => !l.dimensao);
  return {
    vazio: ls.length === 0,
    /** Soma da métrica no período (null se ela não aparece nenhuma vez). */
    soma(metrica) {
      const xs = totais.filter((l) => l.metrica === metrica);
      return xs.length ? xs.reduce((s, l) => s + Number(l.valor), 0) : null;
    },
    /** Valor do dia mais recente que tem a métrica (totais "de estoque", como seguidores). */
    ultimo(metrica) {
      const xs = totais.filter((l) => l.metrica === metrica).sort((a, b) => (a.dia < b.dia ? 1 : -1));
      return xs.length ? Number(xs[0].valor) : null;
    },
    /** Valor do dia mais antigo que tem a métrica. */
    primeiro(metrica) {
      const xs = totais.filter((l) => l.metrica === metrica).sort((a, b) => (a.dia > b.dia ? 1 : -1));
      return xs.length ? Number(xs[0].valor) : null;
    },
    /** Ranking por dimensão: [[dimensao, total], ...] em ordem decrescente. */
    top(metrica, n = 10) {
      const m = new Map();
      for (const l of ls) if (l.metrica === metrica && l.dimensao) m.set(l.dimensao, (m.get(l.dimensao) || 0) + Number(l.valor));
      return [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
    },
    /** Quantas dimensões distintas a métrica tem (ex.: posts publicados). */
    distintos(metrica) {
      return new Set(ls.filter((l) => l.metrica === metrica && l.dimensao).map((l) => l.dimensao)).size;
    },
    /** Série diária completa do período (dia sem dado = null). */
    serie(metrica) {
      const por = new Map(totais.filter((l) => l.metrica === metrica).map((l) => [l.dia, Number(l.valor)]));
      const out = [];
      for (let d = new Date(faixa.ini + 'T12:00:00Z'); d.toISOString().slice(0, 10) <= faixa.fim; d.setUTCDate(d.getUTCDate() + 1)) {
        const dia = d.toISOString().slice(0, 10);
        out.push({ dia, valor: por.has(dia) ? por.get(dia) : null });
      }
      return out;
    },
  };
}

/** Razão protegida: divisor zero ou ausente vira null. */
export function razao(a, b) {
  return a === null || b === null || !b ? null : a / b;
}

/** Variação relativa entre dois valores (null quando não dá para comparar). */
export function variacao(atual, anterior) {
  if (atual === null || anterior === null || anterior === 0) return null;
  return (atual - anterior) / anterior;
}

/** Último dia com qualquer dado na fonte (para saber se o mês está fechado). */
export function ultimoDia(linhas, mes) {
  let max = null;
  for (const l of linhas) if (l.dia.startsWith(mes) && (!max || l.dia > max)) max = l.dia;
  return max;
}

/** Meses ('YYYY-MM') que têm dados, do mais recente para o mais antigo. */
export function mesesComDados(dias) {
  return [...new Set(dias.map((d) => String(d).slice(0, 7)))].sort().reverse();
}
