// Aba Agenda (admin e secretaria): cópia do Gestão DS em mt_agenda. O relógio é o
// pg_cron (15 em 15 min) e o "Atualizar agora" passa pela Edge Function mt-agenda-atualizar.
// Visões: mês (calendário), semana (colunas) e dia (lista). Clicar abre a ficha do horário.
import { escapeHtml, toast } from '../lib/ui.js';
import { ORIGENS, ETAPAS } from '../lib/funil.js';
import { montarDialogo, BOTAO_X, abrirLead } from './lead.js';
import {
  periodo, deslocar, statusDe, contar, filtrar, porDia, haQuanto, horaLocal, linkWhats, tituloDia, diaLocal,
  gradeMes, diasDaSemana, sigla, linkConfirmacao,
} from '../lib/agenda.js';

const AGENDA_TABLE = 'mt_agenda';
const SYNC_TABLE = 'mt_agenda_sync';
const ATUALIZAR_FN = 'mt-agenda-atualizar';
const CAMPOS = 'hash,inicio,fim,tipo,tipo_consulta,convenio,medico,paciente_nome,paciente_apelido,paciente_celular,primeiro_atendimento,confirmado,cancelado,faltou,finalizado,em_atendimento,em_espera,cancelado_justificativa,servicos,obs,cadastrado_por,telemedicina,pagamento,lead_id,lead:mt_leads(id,origem,etapa,criado_em)';
const ORIGEM = Object.fromEntries(ORIGENS.map((o) => [o.id, o.rotulo]));
const ETAPA = Object.fromEntries([...ETAPAS.map((e) => [e.id, e.rotulo]), ['faltou', 'Faltou']]);
const SEMANA = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const ICO_WHATS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2-5.4A8.4 8.4 0 1 1 21 11.5z"/></svg>';
const MAX_NO_DIA = 4;

let pollTimer = null;
let relogio = null;
let acompanhando = false;

export async function renderAgenda(work, { supabase, papel }) {
  clearTimeout(pollTimer);
  clearInterval(relogio);
  acompanhando = false;
  const hoje = () => diaLocal(new Date().toISOString());
  let modo = window.matchMedia('(max-width:700px)').matches ? 'dia' : 'mes';
  let ref = hoje();
  let filtro = 'todos';
  let sync = null;
  let porHash = new Map();

  async function carregarSync() {
    const { data } = await supabase.from(SYNC_TABLE).select('ultimo_ok,ultimo_erro,erro_em,pedido_em,rodando').eq('id', 1).maybeSingle();
    sync = data;
    return data;
  }
  const atualizando = () => !!sync && ((sync.pedido_em && (!sync.ultimo_ok || sync.pedido_em > sync.ultimo_ok)) || sync.rodando);
  function textoSync() {
    if (!sync) return '';
    if (atualizando()) return 'Atualizando com o Gestão DS…';
    const erro = sync.erro_em && (!sync.ultimo_ok || sync.erro_em > sync.ultimo_ok);
    return `${erro ? '⚠ A última tentativa falhou. ' : ''}Atualizado ${haQuanto(sync.ultimo_ok)}`;
  }

  // ── Peças ──────────────────────────────────────────────────────────────
  const tagLead = (a) => (a.lead ? `<span class="ag__tag" title="Veio do funil">Lead · ${escapeHtml(ORIGEM[a.lead.origem] ?? a.lead.origem)}</span>` : '');
  const tag1a = (a) => (a.primeiro_atendimento && !a.cancelado ? '<span class="ag__tag ag__tag--nova">1ª vez</span>' : '');

  /** Item compacto (mês e semana). */
  function pilula(a, agora, { hora = true } = {}) {
    const s = statusDe(a, agora);
    if (s.id === 'bloqueio') {
      return `<button type="button" class="pil pil--bloqueio" data-ag="${escapeHtml(a.hash)}"><span class="pil__t">${escapeHtml(a.obs || 'Bloqueio')}</span>${hora ? `<span class="pil__h">${horaLocal(a.inicio)}${a.fim ? `–${horaLocal(a.fim)}` : ''}</span>` : ''}</button>`;
    }
    return `<button type="button" class="pil pil--${s.cls}${s.id === 'cancelado' ? ' pil--cancelado' : ''}" data-ag="${escapeHtml(a.hash)}" title="${escapeHtml(`${horaLocal(a.inicio)} · ${a.paciente_nome ?? ''} · ${s.rotulo}`)}">
      <span class="pil__dot" aria-hidden="true"></span>
      <span class="pil__t"><b>${sigla(a.tipo)}</b> ${escapeHtml(a.paciente_nome || 'Paciente')}</span>
      ${hora ? `<span class="pil__h">${horaLocal(a.inicio)}${a.primeiro_atendimento && !a.cancelado ? ' · 1ª vez' : ''}${a.lead ? ' · Lead' : ''}</span>` : ''}
    </button>`;
  }

  /** Linha completa (dia). */
  function linha(a, agora) {
    const s = statusDe(a, agora);
    if (s.id === 'bloqueio') {
      return `<li><button type="button" class="ag ag--bloqueio" data-ag="${escapeHtml(a.hash)}"><span class="ag__hora">${horaLocal(a.inicio)}${a.fim ? `<small>até ${horaLocal(a.fim)}</small>` : ''}</span>
        <span class="ag__corpo"><span class="ag__nome">Bloqueio de agenda</span>${a.obs ? `<span class="ag__info">${escapeHtml(a.obs)}</span>` : ''}</span></button></li>`;
    }
    const info = [...new Set([a.tipo, a.tipo_consulta, a.convenio].filter(Boolean))].map(escapeHtml).join(' · ');
    return `<li><button type="button" class="ag${s.id === 'cancelado' ? ' ag--cancelado' : ''}" data-ag="${escapeHtml(a.hash)}">
      <span class="ag__hora">${horaLocal(a.inicio)}${a.fim ? `<small>até ${horaLocal(a.fim)}</small>` : ''}</span>
      <span class="ag__corpo">
        <span class="ag__nome">${escapeHtml(a.paciente_nome || 'Paciente sem nome')} ${tag1a(a)} ${tagLead(a)}</span>
        <span class="ag__info">${info}${a.obs ? ` · <i>${escapeHtml(a.obs)}</i>` : ''}</span>
      </span>
      <span class="ag__status ag__status--${s.cls}">${s.rotulo}</span>
    </button></li>`;
  }

  function vistaMes(ags, agora) {
    const porD = new Map(porDia(ags));
    const h = hoje();
    const semanas = gradeMes(ref);
    return `<div class="cal" role="grid" aria-label="Calendário do mês">
      <div class="cal__cab" role="row">${SEMANA.map((d) => `<span role="columnheader">${d}</span>`).join('')}</div>
      ${semanas.map((sem) => `<div class="cal__sem" role="row">${sem.map(({ dia, doMes }) => {
        const xs = porD.get(dia) ?? [];
        const ativos = xs.filter((a) => a.tipo !== 'Bloqueio' && !a.cancelado).length;
        const vis = xs.slice(0, MAX_NO_DIA);
        return `<div class="cal__dia${doMes ? '' : ' cal__dia--fora'}${dia === h ? ' cal__dia--hoje' : ''}" role="gridcell">
          <button type="button" class="cal__num" data-dia="${dia}" aria-label="Abrir ${escapeHtml(tituloDia(dia))}">${Number(dia.slice(8))}${ativos ? `<small>${ativos}</small>` : ''}</button>
          <div class="cal__itens">${vis.map((a) => pilula(a, agora, { hora: false })).join('')}
            ${xs.length > MAX_NO_DIA ? `<button type="button" class="cal__mais" data-dia="${dia}">+${xs.length - MAX_NO_DIA} mais</button>` : ''}</div>
          <div class="cal__pontos" aria-hidden="true">${xs.slice(0, 8).map((a) => `<i class="pt pt--${statusDe(a, agora).cls}"></i>`).join('')}</div>
        </div>`;
      }).join('')}</div>`).join('')}
    </div>`;
  }

  function vistaSemana(ags, agora) {
    const porD = new Map(porDia(ags));
    const h = hoje();
    return `<div class="sem">${diasDaSemana(ref).map((dia, i) => {
      const xs = porD.get(dia) ?? [];
      return `<section class="sem__col${dia === h ? ' sem__col--hoje' : ''}">
        <button type="button" class="sem__cab" data-dia="${dia}"><span>${SEMANA[i]}</span><b>${dia.slice(8)}/${dia.slice(5, 7)}</b></button>
        <div class="sem__itens">${xs.length ? xs.map((a) => pilula(a, agora)).join('') : '<p class="sem__vazio">Livre</p>'}</div>
      </section>`;
    }).join('')}</div>`;
  }

  function vistaDia(ags, agora) {
    const xs = porDia(ags)[0]?.[1] ?? [];
    if (!xs.length) return `<div class="state"><h2 class="state__title">Nada ${filtro === 'todos' ? 'agendado' : 'com esse filtro'} neste dia</h2></div>`;
    return `<section class="rel__bloco agenda__dia"><ol class="agenda__lista">${xs.map((a) => linha(a, agora)).join('')}</ol></section>`;
  }

  // ── Tela ───────────────────────────────────────────────────────────────
  async function desenhar({ manterRolagem = false } = {}) {
    const p = periodo(modo, ref);
    const y = window.scrollY;
    if (!manterRolagem) work.innerHTML = '<div class="skel" aria-hidden="true"><span class="skel__row"></span><span class="skel__row"></span></div>';
    const [{ data: ags, error }] = await Promise.all([
      supabase.from(AGENDA_TABLE).select(CAMPOS)
        .gte('inicio', `${p.ini}T00:00:00-03:00`).lt('inicio', `${p.fim}T00:00:00-03:00`).order('inicio').limit(2000),
      carregarSync(),
    ]);
    if (error) {
      work.innerHTML = '<div class="state"><h2 class="state__title">Não deu para carregar a agenda</h2><p class="state__sub">Confira a conexão e recarregue a página.</p></div>';
      return;
    }
    porHash = new Map(ags.map((a) => [a.hash, a]));
    const agora = new Date();
    // Contadores: no mês, só os dias do mês (a grade mostra pontas de outros meses).
    const doPeriodo = modo === 'mes' ? ags.filter((a) => diaLocal(a.inicio).startsWith(p.mes)) : ags;
    const c = contar(doPeriodo, agora);
    const visiveis = filtrar(ags, filtro, agora);
    const titulo = modo === 'dia' ? tituloDia(p.ini) : modo === 'semana' ? p.rotulo : p.rotulo.charAt(0).toUpperCase() + p.rotulo.slice(1);
    const stat = (r, v, cls = '') => `<div class="agstat ${cls}"><b>${v}</b><span>${r}</span></div>`;
    const FILTROS = [['todos', 'Todos'], ['a_confirmar', 'A confirmar'], ['primeira_vez', '1ª vez'], ['leads', 'Vieram do funil']];

    work.innerHTML = `
      <div class="agenda">
        <div class="agenda__topo">
          <div class="agenda__nav">
            <button type="button" class="btn btn--quiet agenda__hoje" data-hoje>Hoje</button>
            <button type="button" class="agenda__seta" data-ir="-1" aria-label="Anterior"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>
            <button type="button" class="agenda__seta" data-ir="1" aria-label="Próximo"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button>
            <h2 class="agenda__titulo">${escapeHtml(titulo)}</h2>
          </div>
          <div class="seg" role="group" aria-label="Visualização">
            ${[['mes', 'Mês'], ['semana', 'Semana'], ['dia', 'Dia']].map(([m, r]) => `<button type="button" class="seg__b${m === modo ? ' seg__b--on' : ''}" data-modo="${m}" aria-pressed="${m === modo}">${r}</button>`).join('')}
          </div>
        </div>
        <div class="agenda__resumo">
          ${stat(modo === 'mes' ? 'no mês' : modo === 'semana' ? 'na semana' : 'no dia', c.total, 'agstat--total')}
          ${stat('confirmados', c.confirmados, 'agstat--bom')}${stat('a confirmar', c.a_confirmar, 'agstat--alerta')}
          ${stat('1ª vez', c.primeira_vez, 'agstat--nova')}${stat('vieram do funil', c.leads, 'agstat--info')}
          ${stat('faltas', c.faltas, 'agstat--ruim')}${stat('cancelados', c.cancelados, 'agstat--ruim')}
        </div>
        <div class="agenda__barra2">
          <div class="chips" role="group" aria-label="Filtrar">
            ${FILTROS.map(([f, r]) => `<button type="button" class="chip${f === filtro ? ' chip--on' : ''}" data-filtro="${f}" aria-pressed="${f === filtro}">${r}</button>`).join('')}
          </div>
          <div class="agenda__sync">
            <span class="agenda__quando" id="ag-quando">${textoSync()}</span>
            <button type="button" class="btn btn--ghost" id="ag-atualizar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg><span>Atualizar agora</span></button>
          </div>
        </div>
        ${modo === 'mes' ? vistaMes(visiveis, agora) : modo === 'semana' ? vistaSemana(visiveis, agora) : vistaDia(visiveis, agora)}
        <p class="agenda__legenda"><i class="pt pt--bom"></i> confirmado / atendido <i class="pt pt--alerta"></i> a confirmar <i class="pt pt--info"></i> na clínica <i class="pt pt--ruim"></i> faltou / cancelado <i class="pt pt--neutro"></i> sem registro · CO consulta · PR procedimento · EX exame · RE retorno · CI cirurgia</p>
      </div>`;

    work.querySelectorAll('[data-modo]').forEach((b) => b.addEventListener('click', () => { modo = b.dataset.modo; desenhar(); }));
    work.querySelectorAll('[data-ir]').forEach((b) => b.addEventListener('click', () => { ref = deslocar(modo, ref, Number(b.dataset.ir)); desenhar(); }));
    work.querySelector('[data-hoje]').addEventListener('click', () => { ref = hoje(); desenhar(); });
    work.querySelectorAll('[data-filtro]').forEach((b) => b.addEventListener('click', () => { filtro = b.dataset.filtro; desenhar({ manterRolagem: true }); }));
    work.querySelectorAll('[data-dia]').forEach((b) => b.addEventListener('click', () => { ref = b.dataset.dia; modo = 'dia'; desenhar(); }));
    work.querySelectorAll('[data-ag]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); abrirFicha(porHash.get(b.dataset.ag)); }));
    work.querySelector('#ag-atualizar').addEventListener('click', atualizarAgora);
    marcarBotao();
    if (manterRolagem) window.scrollTo(0, y);
  }

  // ── Ficha do agendamento ───────────────────────────────────────────────
  async function abrirFicha(a) {
    if (!a) return;
    const agora = new Date();
    const s = statusDe(a, agora);
    const bloqueio = s.id === 'bloqueio';
    const whats = linkWhats(a.paciente_celular);
    const confirmar = !bloqueio && s.id === 'a_confirmar' ? linkConfirmacao(a) : null;
    const cel = a.paciente_celular ? a.paciente_celular.replace(/^55(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3') : null;
    const item = (r, v) => (v === null || v === undefined || v === '' ? '' : `<div class="fa__i"><dt>${r}</dt><dd>${v}</dd></div>`);
    const servicos = Array.isArray(a.servicos) ? a.servicos.map((x) => (typeof x === 'string' ? x : x?.nome ?? x?.descricao)).filter(Boolean) : [];
    const pg = a.pagamento && a.pagamento.informado ? `${a.pagamento.valor ? `R$ ${Number(a.pagamento.valor).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}` : 'Informado'}${a.pagamento.status_pagamento ? ` · ${escapeHtml(a.pagamento.status_pagamento)}` : ''}` : null;
    const ESTADOS = [['a_confirmar', 'Agendado'], ['confirmado', 'Confirmado'], ['atendido', 'Atendido'], ['faltou', 'Faltou'], ['cancelado', 'Cancelado']];
    const estadoAtivo = s.id === 'sem_registro' ? 'a_confirmar' : ['em_espera', 'em_atendimento'].includes(s.id) ? 'confirmado' : s.id;

    const dlg = montarDialogo(`
      <div class="dlg__form fa">
        <div class="dlg__topo"><div><p class="fa__quando">${escapeHtml(tituloDia(diaLocal(a.inicio)))} · ${horaLocal(a.inicio)}${a.fim ? `–${horaLocal(a.fim)}` : ''}</p>
          <h2 class="dlg__title">${bloqueio ? 'Bloqueio de agenda' : escapeHtml(a.paciente_nome || 'Paciente sem nome')}</h2>
          ${a.paciente_apelido && a.paciente_apelido !== a.paciente_nome ? `<p class="fa__apelido">(${escapeHtml(a.paciente_apelido)})</p>` : ''}</div>${BOTAO_X}</div>
        ${bloqueio ? `<p class="dlg__texto">${escapeHtml(a.obs || 'Horário bloqueado no Gestão DS.')}</p>` : `
        <div class="fa__estados" aria-label="Situação">${ESTADOS.map(([id, r]) => `<span class="fa__est fa__est--${id}${id === estadoAtivo ? ' fa__est--on' : ''}">${r}</span>`).join('')}</div>
        ${s.id === 'em_espera' || s.id === 'em_atendimento' ? `<p class="fa__aviso">${s.rotulo}</p>` : ''}
        <div class="fa__acoes">
          ${confirmar ? `<a class="btn btn--primary" href="${confirmar}" target="_blank" rel="noopener">${ICO_WHATS}<span>Enviar confirmação</span></a>` : ''}
          ${whats ? `<a class="btn btn--ghost" href="${whats}" target="_blank" rel="noopener">${ICO_WHATS}<span>Conversar no WhatsApp</span></a>` : ''}
        </div>
        <section class="fa__bloco"><h3>Paciente</h3><dl class="fa__dl">
          ${item('Celular', cel ? escapeHtml(cel) : null)}
          ${item('Primeira vez', a.primeiro_atendimento ? 'Sim, primeiro atendimento' : 'Não')}
          ${a.lead ? item('Veio do funil', `${escapeHtml(ORIGEM[a.lead.origem] ?? a.lead.origem)} · entrou em ${new Date(a.lead.criado_em).toLocaleDateString('pt-BR')} · etapa: ${escapeHtml(ETAPA[a.lead.etapa] ?? a.lead.etapa)}`) : ''}
        </dl>${a.lead ? '<button type="button" class="btn btn--quiet fa__lead" data-lead>Abrir ficha do lead</button>' : ''}</section>
        <section class="fa__bloco"><h3>Agendamento</h3><dl class="fa__dl">
          ${item('Tipo', escapeHtml([...new Set([a.tipo, a.tipo_consulta].filter(Boolean))].join(' · ')))}
          ${item('Convênio', escapeHtml(a.convenio ?? ''))}
          ${item('Serviços', servicos.length ? escapeHtml(servicos.join(', ')) : null)}
          ${item('Observações', a.obs ? escapeHtml(a.obs) : null)}
          ${item('Justificativa', a.cancelado && a.cancelado_justificativa ? escapeHtml(a.cancelado_justificativa) : null)}
          ${item('Telemedicina', a.telemedicina ? 'Sim' : null)}
          ${item('Pagamento', pg)}
          ${item('Agendado por', escapeHtml(a.cadastrado_por ?? ''))}
        </dl></section>
        <section class="fa__bloco"><h3>Histórico e próximos horários</h3><div id="fa-hist" class="fa__hist"><p class="fa__carregando">Carregando…</p></div></section>`}
        <p class="fa__nota">Para mudar a situação, remarcar ou cancelar, use o Gestão DS. A mudança aparece aqui na próxima atualização.</p>
      </div>`);
    dlg.classList.add('dlg--ficha-ag');

    dlg.querySelector('[data-lead]')?.addEventListener('click', async () => {
      const { data: lead } = await supabase.from('mt_leads').select('*').eq('id', a.lead.id).maybeSingle();
      if (!lead) { toast('Não deu para abrir o lead.', 'err'); return; }
      dlg.close();
      abrirLead(lead, { supabase, editavel: papel === 'admin' || papel === 'secretaria', onSalvo: () => desenhar({ manterRolagem: true }) });
    });

    if (!bloqueio && a.paciente_celular) {
      const { data: hist } = await supabase.from(AGENDA_TABLE).select('hash,inicio,tipo,tipo_consulta,cancelado,faltou,finalizado,confirmado,em_espera,em_atendimento')
        .eq('paciente_celular', a.paciente_celular).neq('tipo', 'Bloqueio').order('inicio', { ascending: false }).limit(60);
      const caixa = dlg.querySelector('#fa-hist');
      if (!caixa) return;
      const outros = (hist ?? []);
      const feitos = outros.filter((x) => x.finalizado).length;
      const faltas = outros.filter((x) => x.faltou).length;
      caixa.innerHTML = outros.length <= 1 ? '<p class="fa__carregando">Nenhum outro horário no último ano nem marcado à frente.</p>' : `
        <p class="fa__resumo">${outros.length} horários (último ano e próximos) · ${feitos} atendidos · ${faltas} falta${faltas === 1 ? '' : 's'}</p>
        <ol class="fa__lista">${outros.map((x) => {
          const sx = statusDe(x, agora);
          return `<li class="${x.hash === a.hash ? 'fa__atual' : ''}"><span>${new Date(x.inicio).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })} ${horaLocal(x.inicio)}</span>
            <span>${escapeHtml([...new Set([x.tipo, x.tipo_consulta].filter(Boolean))].join(' · '))}</span><span class="ag__status ag__status--${sx.cls}">${sx.rotulo}</span></li>`;
        }).join('')}</ol>`;
    } else if (!bloqueio) {
      dlg.querySelector('#fa-hist').innerHTML = '<p class="fa__carregando">Sem celular no cadastro: não dá para cruzar o histórico.</p>';
    }
  }

  // ── Atualização ────────────────────────────────────────────────────────
  function marcarBotao() {
    const btn = work.querySelector('#ag-atualizar');
    const q = work.querySelector('#ag-quando');
    if (!btn || !q) return;
    const ocupado = atualizando();
    btn.disabled = ocupado;
    btn.querySelector('span').textContent = ocupado ? 'Atualizando…' : 'Atualizar agora';
    btn.classList.toggle('btn--girando', ocupado);
    q.textContent = textoSync();
  }

  async function atualizarAgora() {
    const btn = work.querySelector('#ag-atualizar');
    btn.disabled = true;
    const { error } = await supabase.functions.invoke(ATUALIZAR_FN, { body: {} });
    if (error) { toast('Não deu para pedir a atualização.', 'err'); btn.disabled = false; return; }
    toast('Buscando a agenda no Gestão DS. Leva cerca de 1 minuto.', 'info');
    await carregarSync();
    marcarBotao();
    acompanhando = true;
    acompanhar(Date.now(), sync?.ultimo_ok);
  }

  // Espera a sincronização terminar (ultimo_ok muda) e redesenha com os dados novos.
  function acompanhar(desde, okAntes) {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(async () => {
      if (!work.isConnected) { acompanhando = false; return; }
      await carregarSync();
      const fim = (msg, tipo) => { acompanhando = false; toast(msg, tipo); };
      if (sync?.ultimo_ok && sync.ultimo_ok !== okAntes) { fim('Agenda atualizada.', 'ok'); desenhar({ manterRolagem: true }); return; }
      if (sync?.erro_em && sync.erro_em > new Date(desde).toISOString()) { fim('A atualização falhou. Tente de novo em alguns minutos.', 'err'); marcarBotao(); return; }
      if (Date.now() - desde > 240000) { fim('A atualização está demorando. Os dados aparecem assim que terminar.', 'info'); marcarBotao(); return; }
      marcarBotao();
      acompanhar(desde, okAntes);
    }, 5000);
  }

  // Mantém o "atualizado há X min" vivo e pega a sincronização automática (sem fechar ficha aberta).
  relogio = setInterval(async () => {
    if (!work.isConnected) { clearInterval(relogio); return; }
    const antes = sync?.ultimo_ok;
    await carregarSync();
    if (sync?.ultimo_ok !== antes && !acompanhando && !document.querySelector('dialog[open]')) { desenhar({ manterRolagem: true }); return; }
    marcarBotao();
  }, 60000);

  await desenhar();
}
