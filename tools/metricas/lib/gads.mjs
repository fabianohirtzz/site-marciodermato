// Google Ads lido pelo GA4 (conta do Ads vinculada à propriedade). Usa a mesma conta
// de serviço do GA4, sem token do Ads. Grava em mt_metricas com fonte 'ga4' e métricas 'ads_*'.
import { tokenContaServico } from './google-auth.mjs';

const ESCOPO = 'https://www.googleapis.com/auth/analytics.readonly';

/** Totais do dia: [métrica do GA4, nome em mt_metricas]. */
export const TOTAIS = [
  ['advertiserAdCost', 'ads_custo'],
  ['advertiserAdClicks', 'ads_cliques'],
  ['advertiserAdImpressions', 'ads_impressoes'],
];
/** Por campanha (dimensao = nome da campanha). */
export const CAMPANHA = [
  ['advertiserAdCost', 'ads_camp_custo'],
  ['advertiserAdClicks', 'ads_camp_cliques'],
  ['advertiserAdImpressions', 'ads_camp_impressoes'],
];
/** Comportamento de quem chegou pelo anúncio (sessões google / cpc). */
export const CAMPANHA_SESSOES = [
  ['sessions', 'ads_camp_sessoes'],
  ['engagedSessions', 'ads_camp_engajadas'],
  ['keyEvents', 'ads_camp_conversoes'],
];

const VAZIO = new Set(['', '(not set)', '(data not available)', '(not provided)']);

function linhasDe(resp, dia, pares, { dimensao = false } = {}) {
  const out = [];
  for (const row of resp?.rows ?? []) {
    const dim = dimensao ? (row.dimensionValues?.[0]?.value ?? '') : '';
    if (dimensao && VAZIO.has(dim)) continue;
    pares.forEach(([, nome], i) => {
      const valor = Number(row.metricValues?.[i]?.value ?? 0);
      if (dimensao && !valor) return;
      out.push({ dia, fonte: 'ga4', metrica: nome, dimensao: dim, valor });
    });
  }
  return out;
}

/** Respostas do dia → linhas de mt_metricas. */
export function linhas({ campanhas, sessoes, entradas, eventos }, dia) {
  // O GA4 só entrega custo do Ads quebrado por campanha: o total do dia é a soma das linhas.
  const soma = TOTAIS.map((_, i) => (campanhas?.rows ?? []).reduce((t, r) => t + Number(r.metricValues?.[i]?.value ?? 0), 0));
  const out = campanhas?.rows?.length ? TOTAIS.map(([, nome], i) => ({ dia, fonte: 'ga4', metrica: nome, dimensao: '', valor: soma[i] })) : [];
  // Sessões, engajadas e conversões do tráfego pago: total do dia (todas as linhas, até as sem campanha).
  if (sessoes?.rows?.length) {
    CAMPANHA_SESSOES.forEach(([, nome], i) => out.push({ dia, fonte: 'ga4', metrica: nome.replace('_camp_', '_'), dimensao: '',
      valor: sessoes.rows.reduce((t, r) => t + Number(r.metricValues?.[i]?.value ?? 0), 0) }));
  }
  out.push(...linhasDe(campanhas, dia, CAMPANHA, { dimensao: true }));
  out.push(...linhasDe(sessoes, dia, CAMPANHA_SESSOES, { dimensao: true }));
  out.push(...linhasDe(entradas, dia, [['sessions', 'ads_entrada']], { dimensao: true }));
  out.push(...linhasDe(eventos, dia, [['eventCount', 'ads_evento']], { dimensao: true })
    .filter((l) => !['page_view', 'session_start', 'first_visit', 'user_engagement', 'scroll'].includes(l.dimensao)));
  return out;
}

// Só o tráfego pago do Google (o que veio do Ads com codificação automática).
const SO_ADS = {
  andGroup: { expressions: [
    { filter: { fieldName: 'sessionSource', stringFilter: { value: 'google' } } },
    { filter: { fieldName: 'sessionMedium', stringFilter: { value: 'cpc' } } },
  ] },
};

export async function buscar({ propertyId, sa }, dia) {
  const token = await tokenContaServico(sa, ESCOPO);
  const rel = async (corpo) => {
    const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dateRanges: [{ startDate: dia, endDate: dia }], ...corpo }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(`GA4/Ads ${res.status}: ${j.error?.message}`);
    return j;
  };
  const m = (pares) => pares.map(([name]) => ({ name }));
  const [campanhas, sessoes, entradas, eventos] = await Promise.all([
    rel({ dimensions: [{ name: 'sessionCampaignName' }], metrics: m(CAMPANHA), limit: 100 }),
    rel({ dimensions: [{ name: 'sessionCampaignName' }], metrics: m(CAMPANHA_SESSOES), dimensionFilter: SO_ADS, limit: 50 }),
    rel({ dimensions: [{ name: 'landingPage' }], metrics: [{ name: 'sessions' }], dimensionFilter: SO_ADS,
      orderBys: [{ metric: { metricName: 'sessions' }, desc: true }], limit: 15 }),
    rel({ dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: SO_ADS,
      orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }], limit: 25 }),
  ]);
  return { campanhas, sessoes, entradas, eventos };
}
