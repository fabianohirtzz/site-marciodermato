// Aba Agenda (admin e secretaria): cópia do Gestão DS em mt_agenda, sincronizada a cada
// 15 min, com "Atualizar agora" (Edge Function mt-agenda-atualizar → GitHub Actions).
import { escapeHtml, toast } from '../lib/ui.js';
import { ORIGENS } from '../lib/funil.js';
import { periodo, deslocar, statusDe, contar, filtrar, porDia, haQuanto, horaLocal, linkWhats, tituloDia, diaLocal } from '../lib/agenda.js';

const AGENDA_TABLE = 'mt_agenda';
const SYNC_TABLE = 'mt_agenda_sync';
const ATUALIZAR_FN = 'mt-agenda-atualizar';
const ORIGEM = Object.fromEntries(ORIGENS.map((o) => [o.id, o.rotulo]));
const WHATS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2-5.4A8.4 8.4 0 1 1 21 11.5z"/></svg>';

let pollTimer = null;
let relogio = null;
let acompanhando = false;

export async function renderAgenda(work, { supabase }) {
  clearTimeout(pollTimer);
  clearInterval(relogio);
  acompanhando = false;
  let modo = 'dia';
  let ref = diaLocal(new Date().toISOString());
  let filtro = 'todos';
  let sync = null;

  async function carregarSync() {
    const { data } = await supabase.from(SYNC_TABLE).select('ultimo_ok,ultimo_erro,erro_em,pedido_em,rodando').eq('id', 1).maybeSingle();
    sync = data;
    return data;
  }

  function textoSync() {
    if (!sync) return '';
    const pedido = sync.pedido_em && (!sync.ultimo_ok || sync.pedido_em > sync.ultimo_ok);
    if (pedido || sync.rodando) return 'Atualizando com o Gestão DS…';
    const erro = sync.erro_em && (!sync.ultimo_ok || sync.erro_em > sync.ultimo_ok);
    return `${erro ? '⚠ A última tentativa falhou. ' : ''}Atualizado ${haQuanto(sync.ultimo_ok)}`;
  }

  async function desenhar({ manterRolagem = false } = {}) {
    const p = periodo(modo, ref);
    const y = window.scrollY;
    if (!manterRolagem) work.innerHTML = '<div class="skel" aria-hidden="true"><span class="skel__row"></span><span class="skel__row"></span></div>';
    const [{ data: ags, error }] = await Promise.all([
      supabase.from(AGENDA_TABLE)
        .select('hash,inicio,fim,tipo,tipo_consulta,convenio,paciente_nome,paciente_apelido,paciente_celular,primeiro_atendimento,confirmado,cancelado,faltou,finalizado,em_atendimento,em_espera,cancelado_justificativa,obs,lead_id,lead:mt_leads(origem,etapa)')
        .gte('inicio', `${p.ini}T00:00:00-03:00`).lt('inicio', `${p.fim}T00:00:00-03:00`).order('inicio'),
      carregarSync(),
    ]);
    if (error) {
      work.innerHTML = '<div class="state"><h2 class="state__title">Não deu para carregar a agenda</h2><p class="state__sub">Confira a conexão e recarregue a página.</p></div>';
      return;
    }
    const agora = new Date();
    const c = contar(ags, agora);
    const visiveis = filtrar(ags, filtro, agora);
    const dias = porDia(visiveis);
    const kpi = (r, v, destaque) => `<div class="kpi${destaque ? ' kpi--destaque' : ''}"><span class="kpi__r">${r}</span><span class="kpi__v">${v}</span></div>`;
    const FILTROS = [['todos', 'Todos'], ['a_confirmar', `A confirmar (${c.a_confirmar})`], ['primeira_vez', `1ª vez (${c.primeira_vez})`], ['leads', `Vieram do funil (${c.leads})`]];

    work.innerHTML = `
      <div class="rel agenda">
        <div class="agenda__barra">
          <div class="agenda__nav">
            <div class="chips" role="group" aria-label="Visualização">
              ${[['dia', 'Dia'], ['semana', 'Semana']].map(([m, r]) => `<button type="button" class="chip${m === modo ? ' chip--on' : ''}" data-modo="${m}" aria-pressed="${m === modo}">${r}</button>`).join('')}
            </div>
            <button type="button" class="btn btn--quiet agenda__seta" data-ir="-1" aria-label="Anterior">‹</button>
            <span class="agenda__per">${escapeHtml(modo === 'dia' ? tituloDia(p.ini) : p.rotulo)}</span>
            <button type="button" class="btn btn--quiet agenda__seta" data-ir="1" aria-label="Próximo">›</button>
            <button type="button" class="btn btn--quiet agenda__hoje" data-hoje>Hoje</button>
          </div>
          <div class="agenda__sync">
            <span class="agenda__quando" id="ag-quando">${textoSync()}</span>
            <button type="button" class="btn btn--primary" id="ag-atualizar">Atualizar agora</button>
          </div>
        </div>
        <section class="rel__bloco">
          <div class="kpis agenda__kpis">
            ${kpi('Agendamentos', c.total, true)}${kpi('Confirmados', c.confirmados)}${kpi('A confirmar', c.a_confirmar)}
            ${kpi('Primeira vez', c.primeira_vez, true)}${kpi('Faltas', c.faltas)}${kpi('Cancelados', c.cancelados)}
          </div>
        </section>
        <div class="chips agenda__filtros" role="group" aria-label="Filtrar">
          ${FILTROS.map(([f, r]) => `<button type="button" class="chip${f === filtro ? ' chip--on' : ''}" data-filtro="${f}" aria-pressed="${f === filtro}">${r}</button>`).join('')}
        </div>
        ${dias.length ? dias.map(([dia, xs]) => `
          <section class="rel__bloco agenda__dia">
            <h2 class="rel__h">${escapeHtml(tituloDia(dia))} <small>${xs.filter((a) => a.tipo !== 'Bloqueio' && !a.cancelado).length} agendamentos</small></h2>
            <ol class="agenda__lista">${xs.map((a) => linha(a, agora)).join('')}</ol>
          </section>`).join('') : `<div class="state"><h2 class="state__title">Nada ${filtro === 'todos' ? 'agendado' : 'com esse filtro'} ${modo === 'dia' ? 'neste dia' : 'nesta semana'}</h2></div>`}
      </div>`;

    work.querySelectorAll('[data-modo]').forEach((b) => b.addEventListener('click', () => { modo = b.dataset.modo; desenhar(); }));
    work.querySelectorAll('[data-ir]').forEach((b) => b.addEventListener('click', () => { ref = deslocar(modo, ref, Number(b.dataset.ir)); desenhar(); }));
    work.querySelector('[data-hoje]').addEventListener('click', () => { ref = diaLocal(new Date().toISOString()); desenhar(); });
    work.querySelectorAll('[data-filtro]').forEach((b) => b.addEventListener('click', () => { filtro = b.dataset.filtro; desenhar(); }));
    work.querySelector('#ag-atualizar').addEventListener('click', atualizarAgora);
    marcarBotao();
    if (manterRolagem) window.scrollTo(0, y);
  }

  function linha(a, agora) {
    const s = statusDe(a, agora);
    if (s.id === 'bloqueio') {
      return `<li class="ag ag--bloqueio"><span class="ag__hora">${horaLocal(a.inicio)}${a.fim ? `–${horaLocal(a.fim)}` : ''}</span>
        <span class="ag__corpo"><span class="ag__nome">Bloqueio de agenda</span>${a.obs ? `<span class="ag__info">${escapeHtml(a.obs)}</span>` : ''}</span></li>`;
    }
    const whats = linkWhats(a.paciente_celular);
    const nome = a.paciente_nome || 'Paciente sem nome';
    const info = [...new Set([a.tipo, a.tipo_consulta, a.convenio].filter(Boolean))].map(escapeHtml).join(' · ');
    return `<li class="ag${s.id === 'cancelado' ? ' ag--cancelado' : ''}">
      <span class="ag__hora">${horaLocal(a.inicio)}</span>
      <span class="ag__corpo">
        <span class="ag__nome">${escapeHtml(nome)}${a.primeiro_atendimento ? ' <span class="ag__tag ag__tag--nova">1ª vez</span>' : ''}${a.lead ? ` <span class="ag__tag" title="Lead do funil">Lead · ${escapeHtml(ORIGEM[a.lead.origem] ?? a.lead.origem)}</span>` : ''}</span>
        <span class="ag__info">${info}${s.id === 'cancelado' && a.cancelado_justificativa ? ` · ${escapeHtml(a.cancelado_justificativa)}` : ''}</span>
      </span>
      <span class="ag__status ag__status--${s.cls}">${s.rotulo}</span>
      ${whats ? `<a class="ag__whats" href="${whats}" target="_blank" rel="noopener" aria-label="Abrir WhatsApp de ${escapeHtml(nome)}" title="WhatsApp">${WHATS}</a>` : '<span class="ag__whats ag__whats--vazio"></span>'}
    </li>`;
  }

  function atualizando() {
    return !!sync && ((sync.pedido_em && (!sync.ultimo_ok || sync.pedido_em > sync.ultimo_ok)) || sync.rodando);
  }

  function marcarBotao() {
    const btn = work.querySelector('#ag-atualizar');
    const q = work.querySelector('#ag-quando');
    if (!btn || !q) return;
    const ocupado = atualizando();
    btn.disabled = ocupado;
    btn.textContent = ocupado ? 'Atualizando…' : 'Atualizar agora';
    q.textContent = textoSync();
  }

  async function atualizarAgora() {
    const btn = work.querySelector('#ag-atualizar');
    btn.disabled = true;
    btn.textContent = 'Atualizando…';
    const { error } = await supabase.functions.invoke(ATUALIZAR_FN, { body: {} });
    if (error) { toast('Não deu para pedir a atualização.', 'err'); btn.disabled = false; btn.textContent = 'Atualizar agora'; return; }
    toast('Buscando a agenda no Gestão DS. Leva cerca de 1 minuto.', 'info');
    await carregarSync();
    marcarBotao();
    acompanhando = true;
    acompanhar(Date.now(), sync?.ultimo_ok);
  }

  // Espera o Actions terminar (ultimo_ok muda) e redesenha com os dados novos.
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

  // Mantém o "atualizado há X min" vivo e pega a sincronização automática.
  relogio = setInterval(async () => {
    if (!work.isConnected) { clearInterval(relogio); return; }
    const antes = sync?.ultimo_ok;
    await carregarSync();
    if (sync?.ultimo_ok !== antes && !acompanhando) { desenhar({ manterRolagem: true }); return; }
    marcarBotao();
  }, 60000);

  await desenhar();
}
