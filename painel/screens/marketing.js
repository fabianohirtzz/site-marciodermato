// Abas de Marketing (Analytics, Google Ads, Instagram, Facebook, YouTube): números do mês com
// comparação, gráfico diário e rankings, a partir de mt_metricas (coleta diária).
import { escapeHtml } from '../lib/ui.js';
import { METRICAS_TABLE } from '../config.js';
import { agregar, janelas, razao, variacao, ultimoDia, intervalo, mesAntes } from '../lib/marketing.js';

const INT = new Intl.NumberFormat('pt-BR');
const DEC = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const PCT = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const MES_LONGO = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const nomeMes = (m) => MES_LONGO.format(new Date(m + '-15T12:00:00Z'));
const diaMes = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

function duracao(seg) {
  const s = Math.round(seg);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}min ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}min`;
}
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const FMT = { brl: (v) => BRL.format(v), int: (v) => INT.format(Math.round(v)), dec: (v) => DEC.format(v), pct: (v) => PCT.format(v), dur: duracao };

// Tradução das dimensões que chegam em inglês das APIs.
const CANAIS = {
  'Organic Search': 'Busca orgânica', 'Paid Search': 'Busca paga (Google Ads)', Direct: 'Direto',
  'Organic Social': 'Redes sociais', 'Paid Social': 'Redes sociais pagas', Referral: 'Outros sites',
  Unassigned: 'Não identificado', 'AI Assistant': 'Assistentes de IA (ChatGPT etc.)', 'Cross-network': 'Performance Max', 'Organic Video': 'Vídeo orgânico',
  'Paid Video': 'Vídeo pago', Email: 'E-mail', Display: 'Display', 'Organic Shopping': 'Shopping orgânico',
  'Paid Shopping': 'Shopping pago', 'Paid Other': 'Outros pagos', SMS: 'SMS', Affiliates: 'Afiliados', Audio: 'Áudio',
  'Mobile Push Notifications': 'Notificações',
};
const EVENTOS = {
  clique_whatsapp: 'Clique no WhatsApp', whatsapp_click: 'Clique no WhatsApp', form_start: 'Começou o formulário',
  form_submit: 'Enviou o formulário', generate_lead: 'Virou lead', click: 'Clique em link externo',
  file_download: 'Baixou arquivo', video_start: 'Começou um vídeo', phone_click: 'Clique no telefone',
};
const DISPOSITIVOS = { mobile: 'Celular', desktop: 'Computador', tablet: 'Tablet', smart_tv: 'TV' };
const TRAFEGO_YT = {
  YT_SEARCH: 'Busca do YouTube', SUBSCRIBER: 'Feed de inscritos', RELATED_VIDEO: 'Vídeos sugeridos',
  EXT_URL: 'Sites e apps externos', NO_LINK_OTHER: 'Direto ou desconhecido', BROWSE: 'Página inicial e navegação',
  PLAYLIST: 'Playlists', SHORTS: 'Feed de Shorts', NOTIFICATION: 'Notificações', YT_CHANNEL: 'Página do canal',
  END_SCREEN: 'Telas finais', ADVERTISING: 'Anúncios', YT_OTHER_PAGE: 'Outras páginas do YouTube',
  HASHTAGS: 'Hashtags', SOUND_PAGE: 'Página de áudio', CAMPAIGN_CARD: 'Cards de campanha', ANNOTATION: 'Cards e anotações',
  LIVE_REDIRECT: 'Redirecionamento de live', VIDEO_REMIXES: 'Remixes', PRODUCT_PAGE: 'Página de produto', NO_LINK_EMBEDDED: 'Vídeo incorporado',
};

// Cada KPI: [rótulo, função(a) → valor, formato, { menorMelhor, destaque, dica }]
const FONTES = {
  analytics: {
    fonte: 'ga4', semPrefixo: 'ads_', titulo: 'Analytics', aguardando: 'Falta liberar a leitura do Google Analytics para a conta de serviço.',
    kpis: [
      ['Visitas', (a) => a.soma('sessions'), 'int', { destaque: true }],
      ['Usuários', (a) => a.soma('activeUsers'), 'int', { dica: 'Soma dos usuários de cada dia: quem volta em dias diferentes conta mais de uma vez.' }],
      ['Usuários novos', (a) => a.soma('newUsers'), 'int'],
      ['Páginas vistas', (a) => a.soma('screenPageViews'), 'int'],
      ['Páginas por visita', (a) => razao(a.soma('screenPageViews'), a.soma('sessions')), 'dec'],
      ['Taxa de engajamento', (a) => razao(a.soma('engagedSessions'), a.soma('sessions')), 'pct',
        { dica: 'Visitas com mais de 10 segundos, 2 páginas ou uma conversão.' }],
      ['Tempo médio de engajamento', (a) => razao(a.soma('userEngagementDuration'), a.soma('activeUsers')), 'dur'],
      ['Conversões', (a) => a.soma('keyEvents'), 'int', { destaque: true, dica: 'Eventos marcados como principais no GA4 (ex.: clique no WhatsApp).' }],
    ],
    series: [['sessions', 'Visitas'], ['activeUsers', 'Usuários'], ['screenPageViews', 'Páginas vistas'], ['keyEvents', 'Conversões']],
    tops: [
      ['sessionDefaultChannelGroup', 'Canais', (d) => CANAIS[d] || d, { parte: true }],
      ['sessionSourceMedium', 'Origem / mídia'],
      ['pagePath', 'Páginas mais vistas'],
      ['landingPage', 'Páginas de entrada'],
      ['deviceCategory', 'Dispositivos', (d) => DISPOSITIVOS[d] || d, { parte: true }],
      ['city', 'Cidades'],
      ['eventName', 'Eventos'],
    ],
  },
  googleads: {
    fonte: 'ga4', prefixo: 'ads_', titulo: 'Google Ads',
    aguardando: 'Os dados do Google Ads chegam pelo GA4 vinculado, um dia depois de cada coleta.',
    kpis: [
      ['Investimento', (a) => a.soma('ads_custo'), 'brl', { destaque: true, neutro: true }],
      ['Cliques', (a) => a.soma('ads_cliques'), 'int', { destaque: true }],
      ['Impressões', (a) => a.soma('ads_impressoes'), 'int'],
      ['CTR', (a) => razao(a.soma('ads_cliques'), a.soma('ads_impressoes')), 'pct', { dica: 'Cliques ÷ impressões: quanto do público que viu o anúncio clicou.' }],
      ['CPC médio', (a) => razao(a.soma('ads_custo'), a.soma('ads_cliques')), 'brl', { menorMelhor: true, dica: 'Investimento ÷ cliques.' }],
      ['Visitas pelo anúncio', (a) => a.soma('ads_sessoes'), 'int', { dica: 'Visitas ao site com origem google / cpc, segundo o GA4.' }],
      ['Taxa de engajamento', (a) => razao(a.soma('ads_engajadas'), a.soma('ads_sessoes')), 'pct', { dica: 'Visitas do anúncio com mais de 10 segundos, 2 páginas ou uma conversão.' }],
      ['Conversões', (a) => a.soma('ads_conversoes'), 'int', { destaque: true, dica: 'Eventos principais do GA4 (ex.: clique no WhatsApp) feitos por quem veio do anúncio.' }],
      ['Custo por conversão', (a) => razao(a.soma('ads_custo'), a.soma('ads_conversoes')), 'brl', { menorMelhor: true }],
    ],
    series: [['ads_custo', 'Investimento'], ['ads_cliques', 'Cliques'], ['ads_sessoes', 'Visitas pelo anúncio'], ['ads_conversoes', 'Conversões']],
    tops: [
      ['ads_camp_custo', 'Investimento por campanha', undefined, { fmt: 'brl' }],
      ['ads_camp_cliques', 'Cliques por campanha'],
      ['ads_camp_sessoes', 'Visitas por campanha', (d) => (d === '(organic)' ? 'Sem campanha identificada' : d)],
      ['ads_camp_conversoes', 'Conversões por campanha'],
      ['ads_entrada', 'Páginas de entrada do anúncio'],
      ['ads_evento', 'O que fizeram no site', (d) => EVENTOS[d] || d],
    ],
    nota: 'Investimento, cliques e impressões vêm do Google Ads; visitas e conversões, do GA4. Os valores não batem 1 a 1, porque nem todo clique vira visita registrada.',
  },
  instagram: {
    fonte: 'instagram', titulo: 'Instagram', aguardando: 'Falta o usuário do sistema no Business Manager da Meta.',
    kpis: [
      ['Seguidores', (a) => a.ultimo('followers_total'), 'int', { semVariacao: true, dica: 'Total no dia mais recente.' }],
      ['Seguidores novos', (a) => a.soma('follower_count'), 'int', { destaque: true, dica: 'A Meta só guarda os últimos 30 dias.' }],
      ['Alcance', (a) => a.soma('reach'), 'int', { destaque: true, dica: 'Soma do alcance de cada dia.' }],
      ['Visualizações', (a) => a.soma('views'), 'int'],
      ['Interações', (a) => a.soma('total_interactions'), 'int'],
      ['Taxa de engajamento', (a) => razao(a.soma('total_interactions'), a.soma('reach')), 'pct', { dica: 'Interações ÷ alcance.' }],
      ['Contas com engajamento', (a) => a.soma('accounts_engaged'), 'int'],
      ['Visitas ao perfil', (a) => a.soma('profile_views'), 'int'],
      ['Cliques no link', (a) => a.soma('website_clicks'), 'int'],
      ['Curtidas', (a) => a.soma('likes'), 'int'],
      ['Comentários', (a) => a.soma('comments'), 'int'],
      ['Salvamentos', (a) => a.soma('saves'), 'int'],
      ['Compartilhamentos', (a) => a.soma('shares'), 'int'],
      ['Posts publicados', (a) => a.distintos('post_reach'), 'int'],
    ],
    series: [['reach', 'Alcance'], ['views', 'Visualizações'], ['total_interactions', 'Interações'], ['profile_views', 'Visitas ao perfil']],
    tops: [
      ['post_reach', 'Posts com mais alcance'],
      ['post_interactions', 'Posts com mais interações'],
      ['post_views', 'Posts mais vistos'],
    ],
    nota: 'Os posts entram no mês em que foram publicados, com o alcance acumulado até a última coleta.',
  },
  facebook: {
    fonte: 'facebook', titulo: 'Facebook', aguardando: 'Falta o usuário do sistema no Business Manager da Meta.',
    kpis: [
      ['Seguidores', (a) => a.ultimo('followers_total'), 'int', { semVariacao: true, dica: 'Total no dia mais recente.' }],
      ['Saldo de seguidores', (a) => (a.ultimo('followers_total') === null ? null : a.ultimo('followers_total') - a.primeiro('followers_total')), 'int', { semVariacao: true }],
      ['Seguidores novos', (a) => a.soma('page_daily_follows'), 'int'],
      ['Deixaram de seguir', (a) => a.soma('page_daily_unfollows'), 'int', { menorMelhor: true }],
      ['Alcance', (a) => a.soma('page_media_view_unique'), 'int', { destaque: true, dica: 'Pessoas únicas que viram conteúdo da Página, somadas dia a dia.' }],
      ['Visualizações', (a) => a.soma('page_media_view'), 'int'],
      ['Engajamento com posts', (a) => a.soma('page_post_engagements'), 'int'],
      ['Visitas à página', (a) => a.soma('page_views_total'), 'int'],
      ['Visualizações de vídeo', (a) => a.soma('page_video_views'), 'int'],
    ],
    series: [['page_media_view_unique', 'Alcance'], ['page_media_view', 'Visualizações'], ['page_post_engagements', 'Engajamento']],
    tops: [],
  },
  youtube: {
    fonte: 'youtube', titulo: 'YouTube', aguardando: 'Falta o dono do canal autorizar a leitura.',
    kpis: [
      ['Inscritos', (a) => a.ultimo('subscriberCount'), 'int', { semVariacao: true, dica: 'Total do canal na coleta mais recente.' }],
      ['Inscritos novos', (a) => a.soma('subscribersGained'), 'int', { destaque: true }],
      ['Inscritos perdidos', (a) => a.soma('subscribersLost'), 'int', { menorMelhor: true }],
      ['Saldo de inscritos', (a) => (a.soma('subscribersGained') === null ? null : a.soma('subscribersGained') - a.soma('subscribersLost')), 'int'],
      ['Visualizações', (a) => a.soma('views'), 'int', { destaque: true }],
      ['Horas assistidas', (a) => razao(a.soma('estimatedMinutesWatched'), 60), 'dec'],
      ['Duração média', (a) => razao(a.soma('estimatedMinutesWatched') * 60, a.soma('views')), 'dur', { dica: 'Tempo médio assistido por visualização.' }],
      ['Curtidas', (a) => a.soma('likes'), 'int'],
      ['Comentários', (a) => a.soma('comments'), 'int'],
      ['Compartilhamentos', (a) => a.soma('shares'), 'int'],
    ],
    series: [['views', 'Visualizações'], ['estimatedMinutesWatched', 'Minutos assistidos'], ['subscribersGained', 'Inscritos novos']],
    tops: [
      ['video_views', 'Vídeos mais vistos'],
      ['trafego', 'De onde vêm as visualizações', (d) => TRAFEGO_YT[d] || d, { parte: true }],
    ],
  },
};

// Google Ads e Analytics dividem a fonte 'ga4': o prefixo das métricas separa um do outro.
function filtrar(q, cfg) {
  if (cfg.prefixo) return q.like('metrica', `${cfg.prefixo}%`);
  if (cfg.semPrefixo) return q.not('metrica', 'like', `${cfg.semPrefixo}%`);
  return q;
}

/** Busca todas as linhas da fonte no intervalo, em páginas de 1000 (limite do PostgREST). */
async function buscarLinhas(supabase, cfg, ini, fim) {
  const out = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await filtrar(supabase.from(METRICAS_TABLE).select('dia,metrica,dimensao,valor')
      .eq('fonte', cfg.fonte), cfg).gte('dia', ini).lte('dia', fim).order('dia').range(de, de + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

async function limitesDaFonte(supabase, cfg) {
  const ponta = (asc) => filtrar(supabase.from(METRICAS_TABLE).select('dia').eq('fonte', cfg.fonte), cfg).order('dia', { ascending: asc }).limit(1).maybeSingle();
  const [a, b] = await Promise.all([ponta(true), ponta(false)]);
  return a.data && b.data ? { primeiro: a.data.dia, ultimo: b.data.dia } : null;
}

function mesesEntre(ini, fim) {
  const out = [];
  for (let m = fim.slice(0, 7); m >= ini.slice(0, 7); m = mesAntes(m)) out.push(m);
  return out;
}

function selo(v, menorMelhor, neutro) {
  if (v === null || !Number.isFinite(v)) return '';
  if (neutro) return `<span class="delta delta--igual">${v > 0 ? '▲' : v < 0 ? '▼' : '='} ${PCT.format(Math.abs(v))}</span>`;
  if (Math.abs(v) < 0.005) return '<span class="delta delta--igual">= igual</span>';
  const bom = menorMelhor ? v < 0 : v > 0;
  return `<span class="delta ${bom ? 'delta--bom' : 'delta--ruim'}">${v > 0 ? '▲' : '▼'} ${PCT.format(Math.abs(v))}</span>`;
}

function grafico(serie, rotulo) {
  const vals = serie.map((s) => s.valor ?? 0);
  const max = Math.max(...vals, 1);
  const W = 720, H = 220, pl = 40, pr = 8, pt = 14, pb = 26;
  const bw = (W - pl - pr) / serie.length;
  const y = (v) => H - pb - (v / max) * (H - pt - pb);
  const grade = [0, 0.5, 1].map((f) => {
    const v = max * f;
    return `<line x1="${pl}" x2="${W - pr}" y1="${y(v)}" y2="${y(v)}" class="g__grade"/><text x="${pl - 6}" y="${y(v) + 4}" class="g__eixo" text-anchor="end">${INT.format(Math.round(v))}</text>`;
  }).join('');
  const passo = Math.ceil(serie.length / 10);
  const barras = serie.map((s, i) => {
    const x = pl + i * bw + bw * 0.15;
    const v = s.valor ?? 0;
    const rot = i % passo === 0 ? `<text x="${x + bw * 0.35}" y="${H - 8}" class="g__eixo" text-anchor="middle">${s.dia.slice(8, 10)}</text>` : '';
    return `<rect x="${x}" y="${y(v)}" width="${bw * 0.7}" height="${Math.max(0, H - pb - y(v))}" rx="2" class="g__barra${s.valor === null ? ' g__barra--vazia' : ''}"><title>${diaMes(s.dia)}: ${s.valor === null ? 'sem dado' : INT.format(v)}</title></rect>${rot}`;
  }).join('');
  return `<svg class="grafico" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(rotulo)} por dia">${grade}${barras}</svg>`;
}

function ranking([metrica, titulo, traduz = (d) => d, { parte, fmt = 'int' } = {}], a) {
  const t = a.top(metrica, 10);
  if (!t.length) return '';
  const total = parte ? a.top(metrica, 999).reduce((s, [, v]) => s + v, 0) : t[0][1];
  return `<section class="rel__bloco"><h2 class="rel__h">${titulo}</h2><ol class="toplista toplista--barras">${t.map(([d, v]) => `
    <li style="--p:${Math.max(2, (v / (total || 1)) * 100)}%"><span class="toplista__d">${escapeHtml(traduz(d))}</span>
      <span class="toplista__v">${FMT[fmt](v)}${parte ? ` <small>${PCT.format(v / (total || 1))}</small>` : ''}</span></li>`).join('')}</ol></section>`;
}

export async function renderMarketing(work, { supabase, aba }) {
  const cfg = FONTES[aba];
  work.innerHTML = '<div class="skel" aria-hidden="true"><span class="skel__row"></span><span class="skel__row"></span></div>';
  let limites;
  try { limites = await limitesDaFonte(supabase, cfg); } catch { limites = undefined; }
  if (limites === undefined) {
    work.innerHTML = '<div class="state"><h2 class="state__title">Não deu para carregar os dados</h2><p class="state__sub">Confira a conexão e recarregue a página.</p></div>';
    return;
  }
  if (!limites) {
    work.innerHTML = `<div class="state"><h2 class="state__title">Aguardando acesso</h2><p class="state__sub">${cfg.aguardando}</p></div>`;
    return;
  }
  const meses = mesesEntre(limites.primeiro, limites.ultimo);
  let mes = meses[0];
  let serieAtiva = cfg.series[0][0];

  const cache = new Map();

  async function desenhar() {
    const ant = mesAntes(mes);
    let linhas = cache.get(mes);
    if (!linhas) {
      work.innerHTML = '<div class="skel" aria-hidden="true"><span class="skel__row"></span><span class="skel__row"></span></div>';
      try { linhas = await buscarLinhas(supabase, cfg, `${ant}-01`, intervalo(mes).fim); } catch {
        work.innerHTML = '<div class="state"><h2 class="state__title">Não deu para carregar os dados</h2><p class="state__sub">Confira a conexão e recarregue a página.</p></div>';
        return;
      }
      cache.set(mes, linhas);
    }
    const j = janelas(mes, ultimoDia(linhas, mes));
    const atual = agregar(linhas, j.atual);
    const anterior = agregar(linhas, j.anterior);
    const comparaTxt = j.parcial
      ? `Dados até ${diaMes(j.atual.fim)}. Comparando com 1 a ${j.dias} de ${nomeMes(ant)}.`
      : `Comparando com ${nomeMes(ant)}.`;

    const kpis = cfg.kpis.map(([rot, fn, fmt, o = {}]) => {
      const v = fn(atual);
      const delta = o.semVariacao || anterior.vazio ? null : variacao(v, fn(anterior));
      return `<div class="kpi${o.destaque ? ' kpi--destaque' : ''}"${o.dica ? ` title="${escapeHtml(o.dica)}"` : ''}>
        <span class="kpi__r">${rot}${o.dica ? ' <span class="kpi__i" aria-hidden="true">ⓘ</span>' : ''}</span>
        <span class="kpi__v">${v === null ? '<span class="kpi__nada">sem dados</span>' : FMT[fmt](v)}</span>${selo(delta, o.menorMelhor, o.neutro)}</div>`;
    }).join('');
    const rotSerie = cfg.series.find(([m]) => m === serieAtiva)[1];

    work.innerHTML = `
      <div class="rel">
        <div class="rel__barra">
          <label class="field rel__mes"><span class="field__label">Mês</span>
            <select class="input" id="m-mes">${meses.map((m) => `<option value="${m}"${m === mes ? ' selected' : ''}>${nomeMes(m)}</option>`).join('')}</select></label>
          <p class="rel__compara">${comparaTxt}</p>
        </div>
        <section class="rel__bloco"><h2 class="rel__h">Resumo de ${nomeMes(mes)}</h2>
          <div class="kpis">${kpis}</div>
          <p class="rel__nota">Passe o mouse nos números com ⓘ para ver como são calculados.${cfg.nota ? ' ' + cfg.nota : ''}</p>
        </section>
        <section class="rel__bloco"><div class="rel__cab"><h2 class="rel__h">${rotSerie} por dia</h2>
          <div class="chips" role="group" aria-label="Métrica do gráfico">${cfg.series.map(([m, r]) => `<button type="button" class="chip${m === serieAtiva ? ' chip--on' : ''}" data-serie="${m}" aria-pressed="${m === serieAtiva}">${r}</button>`).join('')}</div></div>
          ${grafico(atual.serie(serieAtiva), rotSerie)}
        </section>
        ${cfg.tops.length ? `<div class="rel__fontes">${cfg.tops.map((t) => ranking(t, atual)).join('')}</div>` : ''}
      </div>`;

    work.querySelector('#m-mes').addEventListener('change', (e) => { mes = e.target.value; desenhar(); });
    work.querySelectorAll('[data-serie]').forEach((b) => b.addEventListener('click', () => { serieAtiva = b.dataset.serie; desenhar(); }));
  }

  await desenhar();
}

export const ABAS_MARKETING = Object.fromEntries(Object.entries(FONTES).map(([k, v]) => [k, v.titulo]));
