// Relatório mensal: funil, dinheiro, perdas, origem, evolução e as métricas
// externas (GA4, Instagram, Facebook, YouTube) coletadas em mt_metricas.
import { escapeHtml, toast } from '../lib/ui.js';
import { resumoDoMes, evolucao } from '../lib/relatorio.js';
import { ORIGENS, MOTIVOS_PERDA } from '../lib/funil.js';
import { LEADS_TABLE, INVEST_TABLE, METRICAS_TABLE } from '../config.js';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const BRL2 = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const INT = new Intl.NumberFormat('pt-BR');
const PCT = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 });
const MES_LONGO = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const MES_CURTO = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' });
const nomeMes = (m, fmt = MES_LONGO) => fmt.format(new Date(m + '-15T12:00:00Z'));
const ou = (v, fmt) => (v === null || v === undefined ? '<span class="kpi__nada">sem dados</span>' : fmt(v));
const ROT_ORIGEM = Object.fromEntries(ORIGENS.map((o) => [o.id, o.rotulo]));
const ROT_PERDA = Object.fromEntries(MOTIVOS_PERDA.map((m) => [m.id, m.rotulo]));

const FONTES = [
  { id: 'ga4', titulo: 'Site', falta: 'Falta liberar a leitura do Google Analytics para a conta de serviço.',
    totais: [['sessions', 'Visitas'], ['activeUsers', 'Pessoas'], ['screenPageViews', 'Páginas vistas']],
    tops: [['pagePath', 'Páginas mais vistas'], ['sessionSourceMedium', 'De onde vieram']] },
  { id: 'instagram', titulo: 'Instagram', falta: 'Falta o usuário do sistema no Business Manager da Meta.',
    totais: [['reach', 'Alcance'], ['follower_count', 'Seguidores novos']], tops: [['post_reach', 'Posts com mais alcance']] },
  { id: 'facebook', titulo: 'Facebook', falta: 'Falta o usuário do sistema no Business Manager da Meta.',
    totais: [['page_media_view_unique', 'Alcance'], ['page_daily_follows', 'Seguidores novos']], tops: [] },
  { id: 'youtube', titulo: 'YouTube', falta: 'Falta o dono do canal autorizar a leitura.',
    totais: [['views', 'Visualizações'], ['subscribersGained', 'Inscritos novos'], ['subscribersLost', 'Inscritos perdidos']],
    tops: [['video_views', 'Vídeos mais vistos']] },
];

function mesAnterior(hoje = new Date()) {
  const d = new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - 1, 15));
  return d.toISOString().slice(0, 7);
}

function graficoEvolucao(serie) {
  if (serie.length < 2) return '<p class="rel__nota">A evolução aparece a partir do segundo mês com dados.</p>';
  const W = 640, H = 200, pad = { l: 36, r: 16, t: 16, b: 28 };
  const max = Math.max(...serie.map((s) => s.leads), 1);
  const x = (i) => pad.l + (i * (W - pad.l - pad.r)) / (serie.length - 1);
  const y = (v) => H - pad.b - (v / max) * (H - pad.t - pad.b);
  const pts = serie.map((s, i) => `${x(i)},${y(s.leads)}`).join(' ');
  const grade = [0, 0.5, 1].map((f) => {
    const v = Math.round(max * f);
    return `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}" class="g__grade"/><text x="${pad.l - 8}" y="${y(v) + 4}" class="g__eixo" text-anchor="end">${v}</text>`;
  }).join('');
  return `<svg class="grafico" viewBox="0 0 ${W} ${H}" role="img" aria-label="Leads por mês">
    ${grade}
    <polygon points="${pad.l},${H - pad.b} ${pts} ${x(serie.length - 1)},${H - pad.b}" class="g__area"/>
    <polyline points="${pts}" class="g__linha"/>
    ${serie.map((s, i) => `<circle cx="${x(i)}" cy="${y(s.leads)}" r="${i === serie.length - 1 ? 5 : 3.5}" class="g__ponto"/>
      <text x="${x(i)}" y="${y(s.leads) - 10}" class="g__valor" text-anchor="middle">${s.leads}</text>
      <text x="${x(i)}" y="${H - 8}" class="g__eixo" text-anchor="middle">${nomeMes(s.mes, MES_CURTO).replace('.', '')}</text>`).join('')}
  </svg>`;
}

function blocoFonte(f, linhas) {
  if (!linhas.length) {
    return `<section class="rel__bloco rel__bloco--espera"><h2 class="rel__h">${f.titulo}</h2>
      <p class="rel__espera">Aguardando acesso</p><p class="rel__nota">${f.falta}</p></section>`;
  }
  const soma = (metrica, dim = '') => linhas.filter((l) => l.metrica === metrica && l.dimensao === dim).reduce((s, l) => s + Number(l.valor), 0);
  const top = (metrica) => {
    const m = new Map();
    for (const l of linhas.filter((l) => l.metrica === metrica && l.dimensao)) m.set(l.dimensao, (m.get(l.dimensao) || 0) + Number(l.valor));
    return [...m].sort((a, b) => b[1] - a[1]).slice(0, 5);
  };
  return `<section class="rel__bloco"><h2 class="rel__h">${f.titulo}</h2>
    <div class="kpis kpis--3">${f.totais.map(([m, r]) => `<div class="kpi"><span class="kpi__r">${r}</span><span class="kpi__v">${INT.format(soma(m))}</span></div>`).join('')}</div>
    ${f.tops.map(([m, r]) => {
      const t = top(m);
      return t.length ? `<h3 class="rel__sub">${r}</h3><ol class="toplista">${t.map(([d, v]) => `<li><span class="toplista__d">${escapeHtml(d)}</span><span class="toplista__v">${INT.format(v)}</span></li>`).join('')}</ol>` : '';
    }).join('')}
  </section>`;
}

export async function renderRelatorio(work, { supabase, papel }) {
  work.innerHTML = '<div class="skel" aria-hidden="true"><span class="skel__row"></span><span class="skel__row"></span></div>';
  const [rl, ri] = await Promise.all([
    supabase.from(LEADS_TABLE).select('criado_em,etapa,origem,data_consulta,compareceu,valor_consulta,valor_orcado,valor_vendido,motivo_perda'),
    supabase.from(INVEST_TABLE).select('*').order('mes'),
  ]);
  if (rl.error || ri.error) {
    work.innerHTML = '<div class="state"><h2 class="state__title">Não deu para carregar o relatório</h2><p class="state__sub">Confira a conexão e recarregue a página.</p></div>';
    return;
  }
  const leads = rl.data;
  let invest = ri.data;
  const meses = evolucao(leads, invest).map((s) => s.mes).reverse();
  let mes = meses.includes(mesAnterior()) ? mesAnterior() : (meses[0] || mesAnterior());

  async function desenhar() {
    const r = resumoDoMes(leads, invest, mes);
    const serie = evolucao(leads, invest); // recalculada: o investimento pode ter sido lançado agora
    const f = r.funil;
    const etapas = [['Leads', f.leads], ['Em conversa', f.conversa], ['Agendaram', f.agendados], ['Compareceram', f.compareceram], ['Fecharam', f.fecharam]];
    const d = r.dinheiro;
    const [ini, fim] = [`${mes}-01`, new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).toISOString().slice(0, 10)];
    const { data: met } = await supabase.from(METRICAS_TABLE).select('fonte,metrica,dimensao,valor').gte('dia', ini).lte('dia', fim);
    const metricas = met || [];

    work.innerHTML = `
      <div class="rel">
        <div class="rel__barra">
          <label class="field rel__mes"><span class="field__label">Mês</span>
            <select class="input" id="r-mes">${meses.map((m) => `<option value="${m}"${m === mes ? ' selected' : ''}>${nomeMes(m)}</option>`).join('')}</select></label>
          ${papel === 'admin' ? '<button class="btn btn--ghost" type="button" id="lancar">Lançar investimento</button>' : ''}
        </div>

        <section class="rel__bloco"><h2 class="rel__h">Funil de ${nomeMes(mes)}</h2>
          <div class="fbar">${etapas.map(([rot, n], i) => {
            const prev = i ? etapas[i - 1][1] : null;
            const queda = prev ? `<span class="fbar__queda">${prev ? PCT.format(n / prev) : ''} da etapa anterior</span>` : '';
            return `<div class="fbar__linha"><span class="fbar__r">${rot}</span>
              <span class="fbar__trilho"><span class="fbar__barra" style="width:${f.leads ? Math.max(2, (n / f.leads) * 100) : 0}%"></span></span>
              <span class="fbar__n">${n}</span>${queda}</div>`;
          }).join('')}</div>
          ${r.perdas.length ? `<h3 class="rel__sub">Motivos de perda</h3><ol class="toplista">${r.perdas.map((p) => `<li><span class="toplista__d">${ROT_PERDA[p.motivo] || p.motivo}</span><span class="toplista__v">${p.n}</span></li>`).join('')}</ol>` : ''}
        </section>

        <section class="rel__bloco"><h2 class="rel__h">Dinheiro</h2>
          <div class="kpis">
            <div class="kpi"><span class="kpi__r">Investimento</span><span class="kpi__v">${ou(d.investimento || null, BRL2.format)}</span></div>
            <div class="kpi"><span class="kpi__r">Custo por lead</span><span class="kpi__v">${ou(d.cpl, BRL2.format)}</span></div>
            <div class="kpi"><span class="kpi__r">Custo por consulta</span><span class="kpi__v">${ou(d.custoConsulta, BRL2.format)}</span></div>
            <div class="kpi"><span class="kpi__r">Orçado</span><span class="kpi__v">${BRL.format(d.orcado)}</span></div>
            <div class="kpi"><span class="kpi__r">Vendido</span><span class="kpi__v">${BRL.format(d.vendido)}</span></div>
            <div class="kpi"><span class="kpi__r">Consultas</span><span class="kpi__v">${BRL.format(d.consultas)}</span></div>
            <div class="kpi kpi--destaque"><span class="kpi__r">Retorno sobre o investido</span><span class="kpi__v">${ou(d.retorno, (v) => v.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + 'x')}</span></div>
            <div class="kpi"><span class="kpi__r">Ticket médio</span><span class="kpi__v">${ou(d.ticketMedio, BRL.format)}</span></div>
          </div>
          <p class="rel__nota">Retorno = (vendido + consultas) ÷ investimento. Conta os leads que chegaram no mês, mesmo que fechem depois.</p>
        </section>

        <section class="rel__bloco"><h2 class="rel__h">Por origem</h2>
          ${r.porOrigem.length ? `<table class="table"><thead><tr><th>Origem</th><th class="table__num">Leads</th><th class="table__num">Vendido</th></tr></thead>
            <tbody>${r.porOrigem.map((o) => `<tr><td>${ROT_ORIGEM[o.origem] || o.origem}</td><td class="table__num">${o.leads}</td><td class="table__num">${BRL.format(o.vendido)}</td></tr>`).join('')}</tbody></table>`
            : '<p class="rel__nota">Nenhum lead neste mês.</p>'}
        </section>

        <section class="rel__bloco"><h2 class="rel__h">Evolução</h2>
          ${graficoEvolucao(serie)}
          <div class="tabela-rolagem"><table class="table"><thead><tr><th>Mês</th><th class="table__num">Leads</th><th class="table__num">Investimento</th><th class="table__num">Custo por lead</th><th class="table__num">Vendido</th></tr></thead>
            <tbody>${[...serie].reverse().map((s) => `<tr><td>${nomeMes(s.mes)}</td><td class="table__num">${s.leads}</td><td class="table__num">${s.investimento ? BRL2.format(s.investimento) : '-'}</td><td class="table__num">${s.cpl === null ? '-' : BRL2.format(s.cpl)}</td><td class="table__num">${BRL.format(s.vendido)}</td></tr>`).join('')}</tbody></table></div>
        </section>

        <div class="rel__fontes">${FONTES.map((fo) => blocoFonte(fo, metricas.filter((m) => m.fonte === fo.id))).join('')}</div>
      </div>`;

    work.querySelector('#r-mes').addEventListener('change', (e) => { mes = e.target.value; desenhar(); });
    work.querySelector('#lancar')?.addEventListener('click', lancarInvestimento);
  }

  function lancarInvestimento() {
    const atual = invest.find((i) => String(i.mes).slice(0, 7) === mes && i.canal === 'google_ads') || {};
    const dlg = document.createElement('dialog');
    dlg.className = 'dlg';
    dlg.innerHTML = `<form method="dialog" class="dlg__form">
      <h2 class="dlg__title">Investimento de ${nomeMes(mes)}</h2>
      <label class="field"><span class="field__label">Canal</span><select class="input" name="canal">
        <option value="google_ads">Google Ads</option><option value="youtube_ads">YouTube Ads</option></select></label>
      <label class="field"><span class="field__label">Valor investido (R$)</span><input class="input" type="number" step="0.01" min="0" name="valor" value="${atual.valor ?? ''}" required></label>
      <label class="field"><span class="field__label">Cliques</span><input class="input" type="number" min="0" name="cliques" value="${atual.cliques ?? ''}"></label>
      <label class="field"><span class="field__label">Meta de investimento (R$)</span><input class="input" type="number" step="0.01" min="0" name="meta" value="${atual.meta ?? ''}"></label>
      <div class="dlg__acoes"><button class="btn btn--quiet" value="cancelar" formnovalidate>Cancelar</button><button class="btn btn--primary" value="ok">Salvar</button></div>
    </form>`;
    document.body.appendChild(dlg);
    dlg.showModal();
    dlg.addEventListener('close', async () => {
      const form = dlg.querySelector('form');
      const v = Object.fromEntries(new FormData(form));
      dlg.remove();
      if (dlg.returnValue !== 'ok') return;
      const linha = { mes: `${mes}-01`, canal: v.canal, valor: Number(v.valor), cliques: v.cliques === '' ? null : Number(v.cliques), meta: v.meta === '' ? null : Number(v.meta) };
      const { error } = await supabase.from(INVEST_TABLE).upsert(linha, { onConflict: 'mes,canal' });
      if (error) { toast('Não deu para salvar o investimento.', 'err'); return; }
      invest = [...invest.filter((i) => !(String(i.mes).slice(0, 7) === mes && i.canal === v.canal)), linha];
      toast('Investimento salvo.', 'ok');
      desenhar();
    });
  }

  await desenhar();
}
