// Kanban do funil de leads. Arrastar no desktop; no celular, seletor de etapa no card.
import { escapeHtml, toast } from '../lib/ui.js';
import { ETAPAS, ORIGENS, colunaDe, filtrarLeads, diasNaEtapa } from '../lib/funil.js';
import { podeEditar } from '../lib/acesso.js';
import { LEADS_TABLE } from '../config.js';
import { abrirLead, moverLead } from './lead.js';

const ROTULO_ORIGEM = Object.fromEntries(ORIGENS.map((o) => [o.id, o.rotulo]));
const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const MES_FMT = new Intl.DateTimeFormat('pt-BR', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const FMT_MES = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' });
const dataCurta = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });

export async function renderFunil(work, { supabase, papel }) {
  const editavel = podeEditar(papel);
  work.classList.add('work--largo');
  work.innerHTML = `
    <div class="funil">
      <div class="funil__barra">
        <input class="input funil__busca" type="search" id="f-busca" placeholder="Buscar nome ou telefone" aria-label="Buscar nome ou telefone">
        <select class="input funil__sel" id="f-origem" aria-label="Origem"><option value="">Todas as origens</option>
          ${ORIGENS.map((o) => `<option value="${o.id}">${escapeHtml(o.rotulo)}</option>`).join('')}</select>
        <select class="input funil__sel" id="f-mes" aria-label="Mês do primeiro contato"><option value="">Todos os meses</option></select>
        <label class="funil__check"><input type="checkbox" id="f-parados"> Sem desfecho há mais de 30 dias</label>
        ${editavel ? '<button class="btn btn--primary" type="button" id="novo-lead">Novo lead</button>' : ''}
      </div>
      <div class="board" id="board"><div class="skel" aria-hidden="true"><span class="skel__row"></span><span class="skel__row"></span></div></div>
    </div>`;

  const board = work.querySelector('#board');
  const filtros = { busca: '', origem: '', mes: '', parados: false };

  const { data, error } = await supabase.from(LEADS_TABLE).select('*').order('criado_em', { ascending: false });
  if (error) {
    board.innerHTML = '<div class="state"><h2 class="state__title">Não deu para carregar os leads</h2><p class="state__sub">Confira a conexão e recarregue a página.</p></div>';
    return;
  }
  let leads = data;

  const meses = [...new Set(leads.map((l) => FMT_MES.format(new Date(l.criado_em)).slice(0, 7)))].sort().reverse();
  work.querySelector('#f-mes').insertAdjacentHTML('beforeend',
    meses.map((m) => `<option value="${m}">${MES_FMT.format(new Date(m + '-15T12:00:00Z'))}</option>`).join(''));

  function card(l) {
    const dias = diasNaEtapa(l);
    const selo = l.etapa === 'faltou' ? '<span class="lcard__selo lcard__selo--faltou">Faltou</span>' : '';
    const consulta = l.data_consulta && ['agendado', 'faltou'].includes(l.etapa) ? `<span>Consulta ${dataCurta(l.data_consulta)}</span>` : '';
    const valor = l.etapa === 'fechou' && l.valor_vendido ? `<span class="lcard__valor">${BRL.format(l.valor_vendido)}</span>` : '';
    const sel = editavel ? `<select class="lcard__mover" data-mover="${l.id}" aria-label="Mover ${escapeHtml(l.nome || 'lead')}">
      ${ETAPAS.map((e) => `<option value="${e.id}"${e.id === colunaDe(l) ? ' selected' : ''}>${e.rotulo}</option>`).join('')}
      <option value="faltou"${l.etapa === 'faltou' ? ' selected' : ''}>Faltou</option></select>` : '';
    return `<article class="lcard" data-id="${l.id}"${editavel ? ' draggable="true"' : ''} tabindex="0">
      <div class="lcard__topo"><strong class="lcard__nome">${escapeHtml(l.nome || 'Sem nome')}</strong>${selo}</div>
      ${l.interesse || l.motivo ? `<p class="lcard__motivo">${escapeHtml(l.interesse || l.motivo)}</p>` : ''}
      <div class="lcard__meta"><span class="lcard__origem">${escapeHtml(ROTULO_ORIGEM[l.origem] || l.origem)}</span>
        ${consulta}${valor}<span class="lcard__dias" title="Dias nesta etapa">${dias}d</span></div>
      ${sel}
    </article>`;
  }

  function desenhar() {
    const visiveis = filtrarLeads(leads, filtros);
    board.innerHTML = ETAPAS.map((e) => {
      const daColuna = visiveis.filter((l) => colunaDe(l) === e.id);
      const total = e.id === 'fechou' ? ` · ${BRL.format(daColuna.reduce((s, l) => s + Number(l.valor_vendido || 0), 0))}` : '';
      return `<section class="col" data-coluna="${e.id}" aria-label="${e.rotulo}">
        <header class="col__head"><span class="col__nome">${e.rotulo}</span><span class="col__n">${daColuna.length}${total}</span></header>
        <div class="col__cards">${daColuna.map(card).join('') || '<p class="col__vazio">Nenhum lead</p>'}</div>
      </section>`;
    }).join('');
  }

  async function mover(id, para) {
    const lead = leads.find((l) => l.id === id);
    if (!lead || lead.etapa === para) return desenhar();
    const salvo = await moverLead(supabase, lead, para);
    if (salvo) { leads = leads.map((l) => (l.id === id ? salvo : l)); toast('Lead movido.', 'ok'); }
    desenhar();
  }

  function aoSalvar(salvo) {
    leads = leads.some((l) => l.id === salvo.id) ? leads.map((l) => (l.id === salvo.id ? salvo : l)) : [salvo, ...leads];
    desenhar();
  }

  // Filtros
  work.querySelector('#f-busca').addEventListener('input', (e) => { filtros.busca = e.target.value; desenhar(); });
  work.querySelector('#f-origem').addEventListener('change', (e) => { filtros.origem = e.target.value; desenhar(); });
  work.querySelector('#f-mes').addEventListener('change', (e) => { filtros.mes = e.target.value; desenhar(); });
  work.querySelector('#f-parados').addEventListener('change', (e) => { filtros.parados = e.target.checked; desenhar(); });
  work.querySelector('#novo-lead')?.addEventListener('click', () => abrirLead(null, { supabase, editavel, onSalvo: aoSalvar }));

  // Abrir ficha (clique ou Enter), sem disparar ao usar o seletor de etapa.
  board.addEventListener('click', (e) => {
    if (e.target.closest('select')) return;
    const c = e.target.closest('.lcard');
    if (c) abrirLead(leads.find((l) => l.id === c.dataset.id), { supabase, editavel, onSalvo: aoSalvar });
  });
  board.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.classList?.contains('lcard')) e.target.click();
  });
  board.addEventListener('change', (e) => {
    const s = e.target.closest('[data-mover]');
    if (s) mover(s.dataset.mover, s.value);
  });

  // Arrastar e soltar
  if (editavel) {
    board.addEventListener('dragstart', (e) => {
      const c = e.target.closest('.lcard');
      if (!c) return;
      e.dataTransfer.setData('text/plain', c.dataset.id);
      e.dataTransfer.effectAllowed = 'move';
      c.classList.add('lcard--arrastando');
    });
    board.addEventListener('dragend', (e) => e.target.closest?.('.lcard')?.classList.remove('lcard--arrastando'));
    board.addEventListener('dragover', (e) => {
      const col = e.target.closest('.col');
      if (!col) return;
      e.preventDefault();
      board.querySelectorAll('.col--alvo').forEach((c) => c !== col && c.classList.remove('col--alvo'));
      col.classList.add('col--alvo');
    });
    board.addEventListener('dragleave', (e) => {
      const col = e.target.closest('.col');
      if (col && !col.contains(e.relatedTarget)) col.classList.remove('col--alvo');
    });
    board.addEventListener('drop', (e) => {
      const col = e.target.closest('.col');
      if (!col) return;
      e.preventDefault();
      col.classList.remove('col--alvo');
      const id = e.dataTransfer.getData('text/plain');
      const lead = leads.find((l) => l.id === id);
      if (lead && colunaDe(lead) !== col.dataset.coluna) mover(id, col.dataset.coluna);
    });
  }

  desenhar();
}
