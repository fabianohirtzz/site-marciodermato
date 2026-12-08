import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dataBr, chaveTelefone, linhaAgenda, avancoDoLead, leadAutomatico, janela } from '../gestaods/lib.mjs';

test('data da API vira ISO no fuso da clínica', () => {
  assert.equal(dataBr('16/07/2026 15:45'), '2026-07-16T15:45:00-03:00');
  assert.equal(dataBr(''), null);
});

test('telefone casa com e sem o 9 e com DDI', () => {
  assert.equal(chaveTelefone('51999998888'), chaveTelefone('+55 (51) 9999-8888'));
  assert.equal(chaveTelefone('5551999998888'), '5199998888');
  assert.equal(chaveTelefone('123'), null);
});

test('item da listagem vira linha de mt_agenda', () => {
  const l = linhaAgenda({
    hash_agendamento: 'h1', data_agendamento: '08/12/2026 09:00', data_fim_agendamento: '08/12/2026 09:30',
    tipo_agendamento: 'Consulta', paciente: { nome: 'Ana', celular: '51999998888', telefone: null },
    primeiro_atendimento: true, confirmado: true, medico: { nome: 'Dr.' }, cadastrado_por: { nome: 'Sec' }, tipo_servicos: [],
  });
  assert.equal(l.hash, 'h1');
  assert.equal(l.inicio, '2026-12-08T09:00:00-03:00');
  assert.equal(l.paciente_celular, '5551999998888');
  assert.equal(l.primeiro_atendimento, true);
  assert.equal(l.cancelado, false);
  assert.equal(l.obs, null);
});

const ag = (hash, dia, o = {}) => ({ hash, inicio: `${dia}T10:00:00-03:00`, tipo: 'Consulta', cancelado: false, finalizado: false, faltou: false, ...o });
const lead = (etapa, o = {}) => ({ etapa, criado_em: '2026-12-01T12:00:00Z', data_consulta: null, ...o });

test('lead novo com consulta marcada vai para agendado', () => {
  assert.deepEqual(avancoDoLead(lead('novo'), [ag('a', '2026-12-10')]), { hash: 'a', patch: { etapa: 'agendado', data_consulta: '2026-12-10' } });
});

test('atendimento finalizado leva para compareceu', () => {
  const r = avancoDoLead(lead('agendado'), [ag('a', '2026-12-05', { finalizado: true })]);
  assert.deepEqual(r.patch, { etapa: 'compareceu', compareceu: true, data_consulta: '2026-12-05' });
});

test('falta sem remarcação leva para faltou; remarcou volta a agendado', () => {
  assert.equal(avancoDoLead(lead('agendado'), [ag('a', '2026-12-05', { faltou: true })]).patch.etapa, 'faltou');
  assert.equal(avancoDoLead(lead('faltou'), [ag('a', '2026-12-05', { faltou: true }), ag('b', '2026-12-20')]).patch.etapa, 'agendado');
});

test('reagendamento só troca a data', () => {
  assert.deepEqual(avancoDoLead(lead('agendado', { data_consulta: '2026-12-10' }), [ag('a', '2026-12-12')]).patch, { data_consulta: '2026-12-12' });
  assert.equal(avancoDoLead(lead('agendado', { data_consulta: '2026-12-12' }), [ag('a', '2026-12-12')]).patch, null);
});

test('nunca volta etapa nem mexe em fechou/perdido', () => {
  assert.equal(avancoDoLead(lead('compareceu'), [ag('a', '2026-12-20')]).patch, null);
  assert.equal(avancoDoLead(lead('fechou'), [ag('a', '2026-12-05', { finalizado: true })]).patch, null);
  assert.equal(avancoDoLead(lead('perdido'), [ag('a', '2026-12-10')]).patch, null);
});

test('ignora cancelado, bloqueio e consulta anterior ao lead', () => {
  assert.equal(avancoDoLead(lead('novo'), [ag('a', '2026-12-10', { cancelado: true })]), null);
  assert.equal(avancoDoLead(lead('novo'), [ag('a', '2026-12-10', { tipo: 'Bloqueio' })]), null);
  assert.equal(avancoDoLead(lead('novo'), [ag('a', '2026-11-20', { finalizado: true })]), null);
});

test('janela em dd/mm/aaaa', () => {
  const j = janela(new Date('2026-12-08T12:00:00Z'), 30, 60);
  assert.equal(j.ini, '08/11/2026');
  assert.equal(j.fim, '06/02/2027');
  assert.equal(j.iniIso, '2026-11-08');
});

test('paciente antigo (horário antes do lead) não mexe no funil', () => {
  assert.equal(avancoDoLead(lead('novo'), [ag('x', '2026-11-25', { finalizado: true }), ag('a', '2026-12-10')]), null);
});

test('planilha e lead fora da janela não avançam sozinhos', () => {
  assert.equal(leadAutomatico({ registro: 'planilha', criado_em: '2026-12-01T10:00:00Z' }, '2026-11-08'), false);
  assert.equal(leadAutomatico({ registro: 'meutrack', criado_em: '2026-10-01T10:00:00Z' }, '2026-11-08'), false);
  assert.equal(leadAutomatico({ registro: 'meutrack', criado_em: '2026-12-01T10:00:00Z' }, '2026-11-08'), true);
});
