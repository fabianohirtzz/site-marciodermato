// Meta Graph API (token do usuário do sistema "painel-metricas" do portfólio do Dr.).
// Instagram: números do dia, seguidores novos (a Meta só guarda 30 dias), total de
// seguidores (só nos dias recentes) e os posts publicados no dia com alcance,
// visualizações e interações. Facebook: alcance (visualizadores únicos de mídia,
// substituto do page_impressions_unique, descontinuado), visitas, engajamento,
// seguidores novos/perdidos e o total de seguidores do dia.
const G = 'https://graph.facebook.com/v23.0';

export const IG_TOTAIS = ['reach', 'views', 'profile_views', 'accounts_engaged', 'total_interactions',
  'likes', 'comments', 'saves', 'shares', 'website_clicks'];
// Métrica da Graph API → nome gravado em mt_metricas.
export const FB_METRICAS = {
  page_total_media_view_unique: 'page_media_view_unique',
  page_media_view: 'page_media_view',
  page_views_total: 'page_views_total',
  page_post_engagements: 'page_post_engagements',
  page_daily_follows_unique: 'page_daily_follows',
  page_daily_unfollows_unique: 'page_daily_unfollows',
  page_video_views: 'page_video_views',
  page_follows: 'followers_total',
};
const POST_METRICAS = { reach: 'post_reach', views: 'post_views', total_interactions: 'post_interactions' };

/** Janela do dia em Porto Alegre, em segundos Unix: [00:00, 24:00) -03:00. */
export function janela(dia) {
  const ini = Date.parse(`${dia}T00:00:00-03:00`) / 1000;
  return { since: ini, until: ini + 86400 };
}

/** Rótulo do post no relatório: primeira linha da legenda, curta. */
export function rotuloPost(m) {
  const linha = String(m.caption ?? '').split('\n').map((s) => s.trim()).find(Boolean);
  const data = String(m.timestamp ?? '').slice(0, 10).split('-').reverse().slice(0, 2).join('/');
  const txt = linha ? (linha.length > 70 ? linha.slice(0, 69) + '…' : linha) : (m.media_type || 'Post').toLowerCase();
  return data ? `${data} · ${txt}` : txt;
}

const serie = (r, nome) => r?.data?.find((d) => d.name === nome);
const valorSerie = (r, nome) => serie(r, nome)?.values?.[0]?.value;
const valorTotal = (r, nome) => serie(r, nome)?.total_value?.value;
const num = (v) => (v === undefined || v === null ? null : Number(v));

/** Respostas do dia → linhas de mt_metricas. Métrica sem dado fica de fora (não vira zero). */
export function linhas({ igTotais, igSeguidores, igTotal, posts, fb }, dia) {
  const out = [];
  const add = (fonte, metrica, valor, dimensao = '') => {
    if (valor !== null && !Number.isNaN(valor)) out.push({ dia, fonte, metrica, dimensao, valor });
  };
  for (const m of IG_TOTAIS) add('instagram', m, num(valorTotal(igTotais, m)));
  add('instagram', 'follower_count', num(valorSerie(igSeguidores, 'follower_count')));
  add('instagram', 'followers_total', num(igTotal));
  const vistos = new Set();
  for (const p of posts?.data ?? []) {
    const ins = Object.fromEntries((p.insights?.data ?? []).map((d) => [d.name, num(d.values?.[0]?.value)]));
    if (!ins.reach && !ins.views) continue;
    let rot = rotuloPost(p);
    if (vistos.has(rot)) rot = `${rot} (${p.id.slice(-4)})`;
    vistos.add(rot);
    for (const [api, nome] of Object.entries(POST_METRICAS)) add('instagram', nome, ins[api] ?? null, rot.slice(0, 200));
  }
  for (const [api, nome] of Object.entries(FB_METRICAS)) add('facebook', nome, num(valorSerie(fb, api)));
  return out;
}

async function get(caminho, params) {
  const url = `${G}/${caminho}?${new URLSearchParams(params)}`;
  const res = await fetch(url);
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(`Meta ${res.status}: ${j.error?.message ?? 'erro'}`);
    e.code = j.error?.code;
    throw e;
  }
  return j;
}

const tokensPagina = new Map();
async function tokenPagina(token, pageId) {
  if (!tokensPagina.has(pageId)) {
    tokensPagina.set(pageId, (await get(pageId, { fields: 'access_token', access_token: token })).access_token);
  }
  return tokensPagina.get(pageId);
}

const diasAtras = (dia, hoje) => (hoje.getTime() - Date.parse(`${dia}T12:00:00Z`)) / 86400000;
/** Dia já passou há mais de 29 dias? A Meta recusa follower_count antes disso. */
export const foraDos30 = (dia, hoje = new Date()) => diasAtras(dia, hoje) > 29.5;
/** Até 3 dias atrás: só nesses o total de seguidores (que é "de agora") faz sentido. */
export const recente = (dia, hoje = new Date()) => diasAtras(dia, hoje) <= 3.5;

export async function buscar({ token, pageId, igId }, dia) {
  const { since, until } = janela(dia);
  const pt = await tokenPagina(token, pageId);
  const [igTotais, igSeguidores, igPerfil, posts, fb] = await Promise.all([
    get(`${igId}/insights`, { metric: IG_TOTAIS.join(','), metric_type: 'total_value', period: 'day', since, until, access_token: token }),
    foraDos30(dia) ? null
      : get(`${igId}/insights`, { metric: 'follower_count', period: 'day', since, until, access_token: token }).catch(() => null),
    recente(dia) ? get(igId, { fields: 'followers_count', access_token: token }) : null,
    get(`${igId}/media`, { fields: `id,caption,timestamp,media_type,insights.metric(${Object.keys(POST_METRICAS).join(',')})`,
      since, until, limit: 50, access_token: token }),
    get(`${pageId}/insights`, { metric: Object.keys(FB_METRICAS).join(','), period: 'day',
      since: dia, until: new Date(Date.parse(dia) + 86400000).toISOString().slice(0, 10), access_token: pt }),
  ]);
  return { igTotais, igSeguidores, igTotal: igPerfil?.followers_count, posts, fb };
}
