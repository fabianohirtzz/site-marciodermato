// Meta Graph API (token do usuário do sistema "painel-metricas" do portfólio do Dr.).
// Instagram: alcance do dia, seguidores novos (a Meta só guarda 30 dias) e alcance
// dos posts publicados no dia. Facebook: visualizadores únicos de mídia da Página
// (substituto do page_impressions_unique, descontinuado) e seguidores novos.
const G = 'https://graph.facebook.com/v23.0';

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
export function linhas({ igAlcance, igSeguidores, posts, fb }, dia) {
  const out = [];
  const add = (fonte, metrica, valor, dimensao = '') => {
    if (valor !== null && !Number.isNaN(valor)) out.push({ dia, fonte, metrica, dimensao, valor });
  };
  add('instagram', 'reach', num(valorTotal(igAlcance, 'reach')));
  add('instagram', 'follower_count', num(valorSerie(igSeguidores, 'follower_count')));
  const vistos = new Set();
  for (const m of posts?.data ?? []) {
    const alcance = num(m.insights?.data?.find((d) => d.name === 'reach')?.values?.[0]?.value);
    if (!alcance) continue;
    let rot = rotuloPost(m);
    if (vistos.has(rot)) rot = `${rot} (${m.id.slice(-4)})`;
    vistos.add(rot);
    add('instagram', 'post_reach', alcance, rot.slice(0, 200));
  }
  add('facebook', 'page_media_view_unique', num(valorSerie(fb, 'page_total_media_view_unique')));
  add('facebook', 'page_daily_follows', num(valorSerie(fb, 'page_daily_follows_unique')));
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

/** Dia (YYYY-MM-DD) já passou há mais de 29 dias? A Meta recusa follower_count antes disso. */
export function foraDos30(dia, hoje = new Date()) {
  return (hoje.getTime() - Date.parse(`${dia}T12:00:00Z`)) / 86400000 > 29.5;
}

export async function buscar({ token, pageId, igId }, dia) {
  const { since, until } = janela(dia);
  const pt = await tokenPagina(token, pageId);
  const [igAlcance, igSeguidores, posts, fb] = await Promise.all([
    get(`${igId}/insights`, { metric: 'reach', metric_type: 'total_value', period: 'day', since, until, access_token: token }),
    foraDos30(dia) ? null
      : get(`${igId}/insights`, { metric: 'follower_count', period: 'day', since, until, access_token: token }).catch(() => null),
    get(`${igId}/media`, { fields: 'id,caption,timestamp,media_type,insights.metric(reach)', since, until, limit: 50, access_token: token }),
    get(`${pageId}/insights`, { metric: 'page_total_media_view_unique,page_daily_follows_unique', period: 'day',
      since: dia, until: new Date(Date.parse(dia) + 86400000).toISOString().slice(0, 10), access_token: pt }),
  ]);
  return { igAlcance, igSeguidores, posts, fb };
}
