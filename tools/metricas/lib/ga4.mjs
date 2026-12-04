// Google Analytics 4 (Data API v1beta). Totais do dia e os rankings do dia
// (páginas, origens, canais, páginas de entrada, dispositivos, cidades, eventos).
import { tokenContaServico } from './google-auth.mjs';

const ESCOPO = 'https://www.googleapis.com/auth/analytics.readonly';
export const TOTAIS = ['sessions', 'activeUsers', 'newUsers', 'screenPageViews', 'engagedSessions', 'userEngagementDuration', 'keyEvents'];

/** Rankings: [dimensão do GA4 (vira `metrica` em mt_metricas), métrica que ordena, quantos]. */
export const TOPS = [
  ['pagePath', 'screenPageViews', 15],
  ['sessionSourceMedium', 'sessions', 15],
  ['sessionDefaultChannelGroup', 'sessions', 15],
  ['landingPage', 'sessions', 15],
  ['deviceCategory', 'sessions', 5],
  ['city', 'activeUsers', 15],
  ['eventName', 'eventCount', 25],
];

// Eventos automáticos do GA4 que não dizem nada sobre o negócio.
const EVENTOS_RUIDO = new Set(['page_view', 'session_start', 'first_visit', 'user_engagement', 'scroll']);

/** Um relatório GA4 → linhas de mt_metricas. dimensão do GA4 (opcional) vira `dimensao`. */
export function linhasRelatorio(resp, dia, { metricas, dimensao = false }) {
  const out = [];
  for (const row of resp?.rows ?? []) {
    const dim = dimensao ? (row.dimensionValues?.[0]?.value ?? '') : '';
    if (dimensao && (!dim || dim === '(not set)' || dim === '(data not available)')) continue;
    metricas.forEach((metrica, i) => {
      out.push({ dia, fonte: 'ga4', metrica, dimensao: dim, valor: Number(row.metricValues?.[i]?.value ?? 0) });
    });
  }
  return out;
}

/** Respostas do dia ({ totais, tops: { pagePath: resp, ... } }) → linhas. */
export function linhas({ totais, tops = {} }, dia) {
  const out = linhasRelatorio(totais, dia, { metricas: TOTAIS });
  for (const [dim] of TOPS) {
    let ls = linhasRelatorio(tops[dim], dia, { metricas: [dim], dimensao: true });
    if (dim === 'eventName') ls = ls.filter((l) => !EVENTOS_RUIDO.has(l.dimensao));
    out.push(...ls);
  }
  return out;
}

export async function buscar({ propertyId, sa }, dia) {
  const token = await tokenContaServico(sa, ESCOPO);
  const rel = async (corpo) => {
    const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateRanges: [{ startDate: dia, endDate: dia }], ...corpo }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(`GA4 ${res.status}: ${j.error?.message}`);
    return j;
  };
  const top = ([dimensao, metrica, limit]) => rel({
    dimensions: [{ name: dimensao }], metrics: [{ name: metrica }],
    orderBys: [{ metric: { metricName: metrica }, desc: true }], limit,
  });
  const [totais, ...resps] = await Promise.all([
    rel({ metrics: TOTAIS.map((name) => ({ name })) }),
    ...TOPS.map(top),
  ]);
  return { totais, tops: Object.fromEntries(TOPS.map(([d], i) => [d, resps[i]])) };
}
