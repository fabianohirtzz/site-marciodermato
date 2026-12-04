import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { normalizarTelefone, verificarAssinatura, origemDe, resumoRespostas, mapearMeutrack }
  from '../../supabase/functions/mt-lead-entrada/entrada.js';
import { normalizarTelefone as doPainel } from '../../painel/lib/funil.js';

const EXEMPLO = {
  eventId: 'evt_123',
  contact: { name: 'Maria Teste', email: 'maria@exemplo.com', phone: '(51) 99999-0001', instagram: '@maria' },
  fields: { queixa: 'Queda de cabelo', tempo: 'Mais de 1 ano', nome: 'Maria Teste' },
  attribution: { source: 'google', medium: 'cpc', campaign: 'tricologia', gclid: 'abc' },
  pageUrl: 'https://marciodermato.com.br/tricologia/',
  time: '2026-12-04T13:00:00.000Z',
};

test('normalizarTelefone igual ao do painel', () => {
  for (const t of ['(51) 99955-5244', '5551999555244', '(51) 3110-4110', '', null, '123', '+55 51 99999-0001']) {
    assert.equal(normalizarTelefone(t), doPainel(t), String(t));
  }
});

test('assinatura HMAC-SHA256 hex do corpo cru', async () => {
  const corpo = JSON.stringify(EXEMPLO);
  const sig = createHmac('sha256', 'segredo').update(corpo).digest('hex');
  assert.equal(await verificarAssinatura('segredo', corpo, sig), true);
  assert.equal(await verificarAssinatura('segredo', corpo, sig.toUpperCase()), true);
  assert.equal(await verificarAssinatura('segredo', corpo + ' ', sig), false);
  assert.equal(await verificarAssinatura('outro', corpo, sig), false);
  assert.equal(await verificarAssinatura('segredo', corpo, null), false);
  assert.equal(await verificarAssinatura('', corpo, sig), false);
});

test('origem pela atribuição', () => {
  assert.equal(origemDe({ gclid: 'x' }), 'google_ads');
  assert.equal(origemDe({ source: 'google', medium: 'cpc' }), 'google_ads');
  assert.equal(origemDe({ source: 'youtube', gclid: 'x' }), 'youtube');
  assert.equal(origemDe({ campaign: 'YouTube - queda', gclid: 'x' }), 'youtube');
  assert.equal(origemDe({ source: 'instagram' }), 'instagram');
  assert.equal(origemDe({ fbclid: 'x' }), 'instagram');
  assert.equal(origemDe({ source: 'chatgpt.com' }), 'chatgpt');
  assert.equal(origemDe({ source: 'google', medium: 'organic' }), 'organico');
  assert.equal(origemDe({}), 'outro');
  assert.equal(origemDe(undefined), 'outro');
});

test('resumo das respostas ignora contato e vazios', () => {
  assert.equal(resumoRespostas(EXEMPLO.fields), 'queixa: Queda de cabelo · tempo: Mais de 1 ano');
  assert.equal(resumoRespostas({ areas: ['couro', 'barba'], x: '' }), 'areas: couro, barba');
  assert.equal(resumoRespostas(null), null);
  assert.equal(resumoRespostas({}), null);
});

test('lead completo do MeuTrack', () => {
  const r = mapearMeutrack(EXEMPLO);
  assert.equal(r.acao, 'gravar');
  assert.equal(r.eventId, 'evt_123');
  assert.equal(r.lead.nome, 'Maria Teste');
  assert.equal(r.lead.telefone, '5551999990001');
  assert.equal(r.lead.origem, 'google_ads');
  assert.equal(r.lead.etapa, 'novo');
  assert.equal(r.lead.registro, 'meutrack');
  assert.equal(r.lead.chave_import, 'evt_123');
  assert.equal(r.lead.criado_em, '2026-12-04T13:00:00.000Z');
  assert.equal(r.lead.atualizado_em, r.lead.criado_em);
  assert.deepEqual(r.lead.rastreio.eventos, ['evt_123']);
  assert.equal(r.lead.rastreio.email, 'maria@exemplo.com');
  assert.equal(r.lead.rastreio.attribution.gclid, 'abc');
});

test('ignora teste do painel, sem eventId e sem contato', () => {
  assert.deepEqual(mapearMeutrack({ ...EXEMPLO, eventId: 'teste-1' }), { acao: 'ignorar', motivo: 'teste' });
  assert.equal(mapearMeutrack({ ...EXEMPLO, eventId: '' }).motivo, 'sem_event_id');
  assert.equal(mapearMeutrack({ eventId: 'e1', contact: {} }).motivo, 'sem_contato');
  assert.equal(mapearMeutrack(null).motivo, 'corpo_invalido');
});

test('telefone estranho não perde o lead', () => {
  const r = mapearMeutrack({ eventId: 'e2', contact: { name: 'João', phone: '123' } });
  assert.equal(r.acao, 'gravar');
  assert.equal(r.lead.telefone, null);
  assert.equal(r.lead.rastreio.telefone_digitado, '123');
  assert.equal('criado_em' in r.lead, false);
});

test('geo do MeuTrack vira cidade e sai do resumo', () => {
  const r = mapearMeutrack({ eventId: 'e3', contact: { name: 'Ana', phone: '51999990002' },
    fields: { mensagem: 'teste', geo: { country: 'BR', region: 'Rio Grande do Sul', city: 'Guaíba' } } });
  assert.equal(r.lead.cidade, 'Guaíba / Rio Grande do Sul');
  assert.equal(r.lead.motivo, 'mensagem: teste');
  assert.equal(mapearMeutrack(EXEMPLO).lead.cidade, null);
});
