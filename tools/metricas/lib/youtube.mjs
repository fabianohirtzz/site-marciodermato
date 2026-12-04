// YouTube Analytics v2 (canal do dono do refresh token): totais do dia e top 10 vídeos.
import { tokenRefresh } from './google-auth.mjs';

const TOTAIS = ['views', 'subscribersGained', 'subscribersLost'];

/** Respostas do dia → linhas de mt_metricas. Vídeo vira o título (ou o id, se sem título). */
export function linhas({ totais, videos, titulos = {} }, dia) {
  const out = [];
  const row = totais?.rows?.[0];
  if (row) TOTAIS.forEach((metrica, i) => out.push({ dia, fonte: 'youtube', metrica, dimensao: '', valor: Number(row[i] ?? 0) }));
  for (const [id, views] of videos?.rows ?? []) {
    if (!Number(views)) continue;
    out.push({ dia, fonte: 'youtube', metrica: 'video_views', dimensao: (titulos[id] || id).slice(0, 200), valor: Number(views) });
  }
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
  const [totais, videos] = await Promise.all([
    get(`${base}&metrics=${TOTAIS.join(',')}`),
    get(`${base}&metrics=views&dimensions=video&sort=-views&maxResults=10`),
  ]);
  const ids = (videos.rows ?? []).map((r) => r[0]);
  const titulos = {};
  if (ids.length) {
    const v = await get(`https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${ids.join(',')}`);
    for (const it of v.items ?? []) titulos[it.id] = it.snippet?.title;
  }
  return { totais, videos, titulos };
}
