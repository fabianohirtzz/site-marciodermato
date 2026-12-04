// Google Analytics 4 (Data API v1beta). Totais do dia, top 10 páginas e top 10 origens.
import { tokenContaServico } from './google-auth.mjs';

const ESCOPO = 'https://www.googleapis.com/auth/analytics.readonly';
const TOTAIS = ['sessions', 'activeUsers', 'screenPageViews'];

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

/** As três respostas do dia → linhas. Páginas: screenPageViews; origens: sessions. */
export function linhas({ totais, paginas, origens }, dia) {
  return [
    ...linhasRelatorio(totais, dia, { metricas: TOTAIS }),
    ...linhasRelatorio(paginas, dia, { metricas: ['pagePath'], dimensao: true }),
    ...linhasRelatorio(origens, dia, { metricas: ['sessionSourceMedium'], dimensao: true }),
  ];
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
  const top = (dimensao, metrica) => rel({
    dimensions: [{ name: dimensao }], metrics: [{ name: metrica }],
    orderBys: [{ metric: { metricName: metrica }, desc: true }], limit: 10,
  });
  const [totais, paginas, origens] = await Promise.all([
    rel({ metrics: TOTAIS.map((name) => ({ name })) }),
    top('pagePath', 'screenPageViews'),
    top('sessionSourceMedium', 'sessions'),
  ]);
  return { totais, paginas, origens };
}
