// Diálogos do funil: o que falta para uma transição (data, valor, motivo) e a
// ficha completa do lead. Sem prompt()/confirm(): tudo em <dialog> próprio.
import { escapeHtml, toast } from '../lib/ui.js';
import { ETAPAS, ORIGENS, MOTIVOS_PERDA, aplicarTransicao, normalizarTelefone } from '../lib/funil.js';
import { LEADS_TABLE, EVENTOS_TABLE } from '../config.js';

const opcoes = (lista, atual) => lista.map((o) =>
  `<option value="${o.id}"${o.id === atual ? ' selected' : ''}>${escapeHtml(o.rotulo)}</option>`).join('');

const ROTULO_ETAPA = Object.fromEntries([...ETAPAS.map((e) => [e.id, e.rotulo]), ['faltou', 'Faltou']]);

export const BOTAO_X = '<button type="button" class="dlg__x" data-fechar aria-label="Fechar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>';

/**
 * Abre um <dialog> modal. Fecha pelo X, por botões [data-fechar], pelo Esc e por
 * clique fora da caixa. `antesDeFechar` (opcional, async) pode barrar o fechamento.
 */
export function montarDialogo(html, { antesDeFechar } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = 'dlg';
  dlg.innerHTML = html;
  document.body.appendChild(dlg);
  dlg.addEventListener('close', () => dlg.remove());
  let fechando = false;
  const tentarFechar = async () => {
    if (fechando) return;
    fechando = true;
    try {
      if (!antesDeFechar || (await antesDeFechar())) dlg.close('cancelar');
    } finally { fechando = false; }
  };
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); tentarFechar(); });
  // Clique fora: o pressionar e o soltar precisam acontecer no fundo (evita fechar
  // quando a pessoa seleciona texto e solta o mouse fora da caixa).
  let noFundo = false;
  dlg.addEventListener('pointerdown', (e) => { noFundo = e.target === dlg; });
  dlg.addEventListener('click', (e) => { if (noFundo && e.target === dlg) tentarFechar(); noFundo = false; });
  dlg.querySelectorAll('[data-fechar]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); tentarFechar(); }));
  dlg.showModal();
  return dlg;
}

/** Pergunta o que fazer com alterações não salvas: 'salvar' | 'descartar' | 'voltar'. */
function perguntarAlteracoes() {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'dlg dlg--alerta';
    d.innerHTML = `<form method="dialog" class="dlg__form">
      <h2 class="dlg__title">Salvar as alterações?</h2>
      <p class="dlg__texto">Você mudou informações deste lead e ainda não salvou.</p>
      <div class="dlg__acoes dlg__acoes--alerta">
        <button class="btn btn--quiet" value="voltar">Continuar editando</button>
        <button class="btn btn--ghost" value="descartar">Sair sem salvar</button>
        <button class="btn btn--primary" value="salvar">Salvar</button>
      </div></form>`;
    document.body.appendChild(d);
    d.addEventListener('close', () => { d.remove(); resolve(d.returnValue || 'voltar'); });
    d.showModal();
  });
}

const PERGUNTAS = {
  data_consulta: { titulo: 'Data da consulta', campo: '<input class="input" type="date" name="data_consulta" required>' },
  valor_vendido: {
    titulo: 'Fechamento',
    campo: `<label class="field"><span class="field__label">Valor vendido (R$)</span>
      <input class="input" type="number" name="valor_vendido" min="0.01" step="0.01" required></label>
      <label class="field"><span class="field__label">Procedimentos</span>
      <input class="input" type="text" name="procedimentos" placeholder="Ex.: MMP capilar, 6 sessões"></label>`,
  },
  motivo_perda: {
    titulo: 'Por que o lead foi perdido?',
    campo: `<select class="input" name="motivo_perda" required><option value="">Escolha o motivo</option>${opcoes(MOTIVOS_PERDA)}</select>`,
  },
};

/** Pede o dado que falta para a transição. Resolve com os extras ou null se cancelar. */
export function pedirDados(falta) {
  const p = PERGUNTAS[falta];
  return new Promise((resolve) => {
    const dlg = montarDialogo(`
      <form method="dialog" class="dlg__form">
        <div class="dlg__topo"><h2 class="dlg__title">${p.titulo}</h2>${BOTAO_X}</div>
        ${p.campo}
        <div class="dlg__acoes">
          <button class="btn btn--quiet" type="button" data-fechar>Cancelar</button>
          <button class="btn btn--primary" value="ok">Confirmar</button>
        </div>
      </form>`);
    const form = dlg.querySelector('form');
    dlg.addEventListener('close', () => {
      if (dlg.returnValue !== 'ok') return resolve(null);
      const extras = Object.fromEntries(new FormData(form));
      if (extras.valor_vendido) extras.valor_vendido = Number(extras.valor_vendido);
      resolve(extras);
    });
  });
}

/** Leva o lead para outra etapa, pedindo o que faltar. Resolve com o lead salvo ou null. */
export async function moverLead(supabase, lead, para) {
  let r = aplicarTransicao(lead, para);
  if (!r.ok && r.falta !== 'etapa_invalida') {
    const extras = await pedirDados(r.falta);
    if (!extras) return null;
    r = aplicarTransicao(lead, para, extras);
  }
  if (!r.ok) { toast('Não deu para mover: falta informação.', 'err'); return null; }
  const { data, error } = await supabase.from(LEADS_TABLE).update(r.patch).eq('id', lead.id).select().single();
  if (error) { toast('Não deu para salvar a mudança.', 'err'); return null; }
  return data;
}

const dataBR = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '');
const dataHoraBR = (iso) => (iso ? `${dataBR(iso)} às ${new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })}` : '');
const val = (v) => (v === null || v === undefined ? '' : escapeHtml(v));

/** Ficha do lead (novo quando lead é null). onSalvo recebe o lead gravado. */
export async function abrirLead(lead, { supabase, editavel, onSalvo }) {
  const novo = !lead;
  const l = lead || { etapa: 'novo', origem: 'outro' };
  const ro = editavel ? '' : ' disabled';
  let inicial = null;
  const estado = () => JSON.stringify([...new FormData(dlg.querySelector('form'))]);
  const dlg = montarDialogo(`
    <form method="dialog" class="dlg__form dlg__form--ficha">
      <div class="dlg__topo"><h2 class="dlg__title">${novo ? 'Novo lead' : escapeHtml(l.nome || 'Lead sem nome')}</h2>${BOTAO_X}</div>
      <div class="ficha">
        <label class="field"><span class="field__label">Nome</span><input class="input" name="nome" value="${val(l.nome)}"${ro}></label>
        <label class="field"><span class="field__label">Telefone</span><input class="input" name="telefone" inputmode="tel" value="${val(l.telefone)}"${ro}></label>
        <label class="field"><span class="field__label">Origem</span><select class="input" name="origem"${ro}>${opcoes(ORIGENS, l.origem)}</select></label>
        <label class="field"><span class="field__label">Cidade</span><input class="input" name="cidade" value="${val(l.cidade)}"${ro}></label>
        <label class="field ficha__largo"><span class="field__label">Motivo do contato</span><textarea class="input" name="motivo" rows="2"${ro}>${val(l.motivo)}</textarea></label>
        <label class="field"><span class="field__label">Interesse</span><input class="input" name="interesse" value="${val(l.interesse)}" placeholder="Ex.: MMP capilar"${ro}></label>
        <label class="field"><span class="field__label">Etapa</span><select class="input" name="etapa"${ro}>${opcoes([...ETAPAS, { id: 'faltou', rotulo: 'Faltou' }], l.etapa)}</select></label>
        <label class="field"><span class="field__label">Data da consulta</span><input class="input" type="date" name="data_consulta" value="${val(l.data_consulta)}"${ro}></label>
        <label class="field"><span class="field__label">Motivo da perda</span><select class="input" name="motivo_perda"${ro}><option value="">-</option>${opcoes(MOTIVOS_PERDA, l.motivo_perda)}</select></label>
        <label class="field"><span class="field__label">Valor da consulta (R$)</span><input class="input" type="number" step="0.01" min="0" name="valor_consulta" value="${val(l.valor_consulta)}"${ro}></label>
        <label class="field"><span class="field__label">Orçado (R$)</span><input class="input" type="number" step="0.01" min="0" name="valor_orcado" value="${val(l.valor_orcado)}"${ro}></label>
        <label class="field"><span class="field__label">Vendido (R$)</span><input class="input" type="number" step="0.01" min="0" name="valor_vendido" value="${val(l.valor_vendido)}"${ro}></label>
        <label class="field"><span class="field__label">Procedimentos</span><input class="input" name="procedimentos" value="${val(l.procedimentos)}"${ro}></label>
        <label class="field"><span class="field__label">Consulta</span><select class="input" name="particular"${ro}>
          <option value="">Não informado</option><option value="true"${l.particular === true ? ' selected' : ''}>Particular</option>
          <option value="false"${l.particular === false ? ' selected' : ''}>Convênio</option></select></label>
        <label class="field ficha__largo"><span class="field__label">Observações</span><textarea class="input" name="obs" rows="3"${ro}>${val(l.obs)}</textarea></label>
      </div>
      ${novo ? '' : '<div class="historico" id="historico"><span class="field__label">Histórico</span><p class="historico__vazio">Carregando…</p></div>'}
      <p class="dlg__erro" id="erro" hidden></p>
      <div class="dlg__acoes">
        <button class="btn btn--quiet" type="button" data-fechar>${editavel ? 'Cancelar' : 'Fechar'}</button>
        ${editavel ? '<button class="btn btn--primary" value="ok" id="salvar">Salvar</button>' : ''}
      </div>
    </form>`, {
    antesDeFechar: async () => {
      if (!editavel || inicial === null || estado() === inicial) return true;
      const r = await perguntarAlteracoes();
      if (r === 'descartar') return true;
      if (r === 'salvar') dlg.querySelector('#salvar').click();
      return false;
    },
  });

  if (!novo) {
    supabase.from(EVENTOS_TABLE).select('de,para,em').eq('lead_id', l.id).order('em').then(({ data }) => {
      const h = dlg.querySelector('#historico');
      if (!h) return;
      // Lead da planilha não tem hora real de entrada; os demais (site, MeuTrack, manual) têm.
      const quando = l.registro === 'planilha' ? dataBR : dataHoraBR;
      const entrou = l.criado_em ? `<p class="historico__entrada">Entrou em <b>${quando(l.criado_em)}</b></p>` : '';
      h.innerHTML = '<span class="field__label">Histórico</span>' + entrou + (data?.length
        ? `<ol class="historico__lista">${data.map((e) => `<li><b>${escapeHtml(ROTULO_ETAPA[e.para] || e.para)}</b> · ${quando(e.em)}</li>`).join('')}</ol>`
        : '<p class="historico__vazio">Sem mudanças registradas.</p>');
    });
  }

  if (!editavel) return;
  const form = dlg.querySelector('form');
  inicial = estado();
  dlg.querySelector('#salvar').addEventListener('click', async (ev) => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const erro = dlg.querySelector('#erro');
    const numero = (v) => (v === '' ? null : Number(v));
    const extras = { data_consulta: f.data_consulta || null, valor_vendido: numero(f.valor_vendido), motivo_perda: f.motivo_perda || null };
    const t = f.etapa === l.etapa && !novo ? { ok: true, patch: {} } : aplicarTransicao(l, f.etapa, extras);
    if (!t.ok) {
      const msg = { data_consulta: 'Agendado precisa da data da consulta.', valor_vendido: 'Fechou precisa do valor vendido.',
        motivo_perda: 'Perdido precisa do motivo.' }[t.falta] || 'Etapa inválida.';
      erro.textContent = msg; erro.hidden = false; return;
    }
    if (!f.nome.trim() && !normalizarTelefone(f.telefone)) { erro.textContent = 'Informe o nome ou um telefone válido.'; erro.hidden = false; return; }
    const registro = {
      nome: f.nome.trim() || null,
      telefone: normalizarTelefone(f.telefone) || (f.telefone.trim() || null),
      origem: f.origem, cidade: f.cidade.trim() || null, motivo: f.motivo.trim() || null,
      interesse: f.interesse.trim() || null, etapa: f.etapa,
      data_consulta: f.data_consulta || null, motivo_perda: f.etapa === 'perdido' ? f.motivo_perda : null,
      valor_consulta: numero(f.valor_consulta), valor_orcado: numero(f.valor_orcado), valor_vendido: numero(f.valor_vendido),
      procedimentos: f.procedimentos.trim() || null, obs: f.obs.trim() || null,
      particular: f.particular === '' ? null : f.particular === 'true',
      ...t.patch,
    };
    const q = novo
      ? supabase.from(LEADS_TABLE).insert({ ...registro, registro: 'manual' }).select().single()
      : supabase.from(LEADS_TABLE).update(registro).eq('id', l.id).select().single();
    const { data, error } = await q;
    if (error) { erro.textContent = 'Não deu para salvar. Tente de novo.'; erro.hidden = false; return; }
    toast(novo ? 'Lead criado.' : 'Lead salvo.', 'ok');
    dlg.close();
    onSalvo?.(data);
  });
}
