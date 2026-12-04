// YouTube Analytics v2 (canal do dono do refresh token): totais do dia, top vídeos,
// fontes de tráfego e, nos dias recentes, o total de inscritos do canal.
import { tokenRefresh } from './google-auth.mjs';

export const TOTAIS = ['views', 'estimatedMinutesWatched', 'likes', 'comments', 'shares', 'subscribersGained', 'subscribersLost'];

/** Dia de até 3 dias atrás? Só nesses o total de inscritos (que é "de agora") faz sentido. */
export function recente(dia, hoje = new Date()) {
  return (hoje.getTime() - Date.parse(`${dia}T12:00:00Z`)) / 86400000 <= 3.5;
}

/** Respostas do dia → linhas de mt_metricas. Vídeo vira o título (ou o id, se sem título). */
export function linhas({ totais, videos, titulos = {}, trafego, inscritos }, dia) {
  const out = [];
  const add = (metrica, valor, dimensao = '') => out.push({ dia, fonte: 'youtube', metrica, dimensao, valor: Number(valor) });
  const row = totais?.rows?.[0];
  if (row) TOTAIS.forEach((metrica, i) => add(metrica, row[i] ?? 0));
  for (const [id, views] of videos?.rows ?? []) {
    if (Number(views)) add('video_views', views, (titulos[id] || id).slice(0, 200));
  }
  for (const [fonte, views] of trafego?.rows ?? []) {
    if (Number(views)) add('trafego', views, String(fonte));
  }
  if (inscritos !== undefined && inscritos !== null) add('subscriberCount', inscritos);
  return out;
}

export async function buscar(cred, dia) {
  const token = await tokenRefresh(cred);
  const get = async (url) => {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const j = await res.json();
    if (!res.ok) throw new Error(`YouTube ${res.status}: ${j.error?.message}`);
    return j;
  };
  const base = `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE&startDate=${dia}&endDate=${dia}`;
  const [totais, videos, trafego, canal] = await Promise.all([
    get(`${base}&metrics=${TOTAIS.join(',')}`),
    get(`${base}&metrics=views&dimensions=video&sort=-views&maxResults=15`),
    get(`${base}&metrics=views&dimensions=insightTrafficSourceType&sort=-views`),
    recente(dia) ? get('https://www.googleapis.com/youtube/v3/channels?part=statistics&mine=true') : null,
  ]);
  const ids = (videos.rows ?? []).map((r) => r[0]);
  const titulos = {};
  if (ids.length) {
    const v = await get(`https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${ids.join(',')}`);
    for (const it of v.items ?? []) titulos[it.id] = it.snippet?.title;
  }
  const inscritos = canal?.items?.[0]?.statistics?.subscriberCount;
  return { totais, videos, titulos, trafego, inscritos };
}
