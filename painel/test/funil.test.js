import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ETAPAS, ORIGENS, MOTIVOS_PERDA, normalizarTelefone, aplicarTransicao, diasNaEtapa } from '../lib/funil.js';

test('listas na ordem e sem faltou no kanban', () => {
  assert.deepEqual(ETAPAS.map((e) => e.id), ['novo', 'em_conversa', 'agendado', 'compareceu', 'fechou', 'perdido']);
  assert.deepEqual(ORIGENS.map((o) => o.id), ['google_ads', 'youtube', 'instagram', 'organico', 'chatgpt', 'indicacao', 'outro']);
  assert.deepEqual(MOTIVOS_PERDA.map((m) => m.id),
    ['nao_respondeu', 'achou_caro', 'queria_convenio', 'sem_agenda', 'ja_paciente', 'fora_da_regiao', 'outro']);
});

test('normalizarTelefone', () => {
  assert.equal(normalizarTelefone('(51) 99955-5244'), '5551999555244');
  assert.equal(normalizarTelefone('5551999555244'), '5551999555244');
  assert.equal(normalizarTelefone('(98) 98750-9980'), '5598987509980');
  assert.equal(normalizarTelefone('(51) 3110-4110'), '555131104110');
  assert.equal(normalizarTelefone(''), null);
  assert.equal(normalizarTelefone(null), null);
  assert.equal(normalizarTelefone('123'), null);
});

test('agendado exige data', () => {
  assert.deepEqual(aplicarTransicao({ etapa: 'novo' }, 'agendado'), { ok: false, falta: 'data_consulta' });
  assert.deepEqual(aplicarTransicao({ etapa: 'novo' }, 'agendado', { data_consulta: '2026-12-10' }).patch,
    { etapa: 'agendado', data_consulta: '2026-12-10' });
});

test('fechou exige valor > 0', () => {
  assert.equal(aplicarTransicao({ etapa: 'compareceu' }, 'fechou', { valor_vendido: 0 }).falta, 'valor_vendido');
  assert.equal(aplicarTransicao({ etapa: 'compareceu' }, 'fechou').falta, 'valor_vendido');
  assert.deepEqual(aplicarTransicao({ etapa: 'compareceu' }, 'fechou', { valor_vendido: 14300, procedimentos: 'MMP' }).patch,
    { etapa: 'fechou', valor_vendido: 14300, procedimentos: 'MMP', compareceu: true });
});

test('perdido exige motivo da lista', () => {
  assert.equal(aplicarTransicao({ etapa: 'novo' }, 'perdido').falta, 'motivo_perda');
  assert.equal(aplicarTransicao({ etapa: 'novo' }, 'perdido', { motivo_perda: 'xyz' }).falta, 'motivo_perda');
  assert.deepEqual(aplicarTransicao({ etapa: 'novo' }, 'perdido', { motivo_perda: 'achou_caro' }),
    { ok: true, patch: { etapa: 'perdido', motivo_perda: 'achou_caro' } });
});

test('compareceu e faltou marcam o booleano', () => {
  assert.equal(aplicarTransicao({ etapa: 'agendado' }, 'compareceu').patch.compareceu, true);
  assert.equal(aplicarTransicao({ etapa: 'agendado' }, 'faltou').patch.compareceu, false);
});

test('voltar para etapa simples não exige nada', () => {
  assert.deepEqual(aplicarTransicao({ etapa: 'perdido' }, 'em_conversa'), { ok: true, patch: { etapa: 'em_conversa', motivo_perda: null } });
});

test('etapa desconhecida', () => {
  assert.deepEqual(aplicarTransicao({ etapa: 'novo' }, 'xx'), { ok: false, falta: 'etapa_invalida' });
});

test('diasNaEtapa conta dias inteiros', () => {
  assert.equal(diasNaEtapa({ atualizado_em: '2026-11-20T10:00:00Z' }, new Date('2026-11-27T09:00:00Z')), 6);
  assert.equal(diasNaEtapa({ atualizado_em: '2026-11-27T08:00:00Z' }, new Date('2026-11-27T09:00:00Z')), 0);
});

import { colunaDe, filtrarLeads } from '../lib/funil.js';

test('faltou fica na coluna Agendado', () => {
  assert.equal(colunaDe({ etapa: 'faltou' }), 'agendado');
  assert.equal(colunaDe({ etapa: 'fechou' }), 'fechou');
});

const BASE = [
  { id: 1, nome: 'Ana Souza', telefone: '5551999990001', origem: 'google_ads', etapa: 'em_conversa',
    criado_em: '2026-11-03T12:00:00-03:00', atualizado_em: '2026-11-03T15:00:00Z' },
  { id: 2, nome: 'Bruno', telefone: null, origem: 'outro', etapa: 'perdido',
    criado_em: '2026-10-10T12:00:00-03:00', atualizado_em: '2026-10-11T15:00:00Z' },
  { id: 3, nome: 'Carla Dias', telefone: '5551988887777', origem: 'outro', etapa: 'agendado',
    criado_em: '2026-09-01T12:00:00-03:00', atualizado_em: '2026-09-02T15:00:00Z' },
];
const HOJE = new Date('2026-11-27T12:00:00Z');
const ids = (ls) => ls.map((l) => l.id);

test('busca por nome sem acento e por telefone em qualquer formato', () => {
  assert.deepEqual(ids(filtrarLeads(BASE, { busca: 'ana' })), [1]);
  assert.deepEqual(ids(filtrarLeads(BASE, { busca: 'cárla' })), [3]);
  assert.deepEqual(ids(filtrarLeads(BASE, { busca: '98888-7777' })), [3]);
});

test('filtro de origem e de mês', () => {
  assert.deepEqual(ids(filtrarLeads(BASE, { origem: 'outro' })), [2, 3]);
  assert.deepEqual(ids(filtrarLeads(BASE, { mes: '2026-10' })), [2]);
});

test('sem desfecho há mais de 30 dias ignora fechou e perdido', () => {
  assert.deepEqual(ids(filtrarLeads(BASE, { parados: true, hoje: HOJE })), [3]);
});

test('sair de Perdido limpa o motivo da perda', () => {
  assert.deepEqual(aplicarTransicao({ etapa: 'perdido', motivo_perda: 'achou_caro' }, 'agendado', { data_consulta: '2026-12-10' }).patch,
    { etapa: 'agendado', data_consulta: '2026-12-10', motivo_perda: null });
  assert.equal('motivo_perda' in aplicarTransicao({ etapa: 'novo' }, 'em_conversa').patch, false);
});
