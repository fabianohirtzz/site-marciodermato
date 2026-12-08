import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diaLocal, periodo, deslocar, statusDe, contar, filtrar, porDia, haQuanto, linkWhats, tituloDia } from '../lib/agenda.js';

const agora = new Date('2026-12-08T15:00:00Z'); // 12h em Porto Alegre
const ag = (o = {}) => ({ inicio: '2026-12-09T13:00:00Z', tipo: 'Consulta', cancelado: false, faltou: false, finalizado: false,
  em_atendimento: false, em_espera: false, confirmado: false, primeiro_atendimento: false, lead_id: null, ...o });

test('dia no fuso de Porto Alegre', () => {
  assert.equal(diaLocal('2026-12-09T01:30:00Z'), '2026-12-08');
});

test('período do dia e da semana (segunda a domingo)', () => {
  assert.deepEqual(periodo('dia', '2026-12-08').ini, '2026-12-08');
  const s = periodo('semana', '2026-12-10');
  assert.equal(s.ini, '2026-12-07');
  assert.equal(s.fim, '2026-12-14');
  assert.equal(deslocar('semana', '2026-12-10', -1), '2026-12-03');
  assert.equal(deslocar('dia', '2026-12-31', 1), '2027-01-01');
  assert.match(tituloDia('2026-12-08'), /^Terça-feira, 08 de dezembro$/);
});

test('situação do agendamento', () => {
  assert.equal(statusDe(ag(), agora).id, 'a_confirmar');
  assert.equal(statusDe(ag({ confirmado: true }), agora).id, 'confirmado');
  assert.equal(statusDe(ag({ confirmado: true, cancelado: true }), agora).id, 'cancelado');
  assert.equal(statusDe(ag({ inicio: '2026-12-07T13:00:00Z' }), agora).id, 'sem_registro');
  assert.equal(statusDe(ag({ finalizado: true }), agora).id, 'atendido');
  assert.equal(statusDe(ag({ tipo: 'Bloqueio' }), agora).id, 'bloqueio');
});

test('contadores ignoram bloqueio e separam cancelados', () => {
  const c = contar([ag(), ag({ confirmado: true, primeiro_atendimento: true, lead_id: 'x' }), ag({ cancelado: true }), ag({ tipo: 'Bloqueio' }), ag({ faltou: true })], agora);
  assert.deepEqual(c, { total: 3, confirmados: 1, a_confirmar: 1, primeira_vez: 1, faltas: 1, cancelados: 1, leads: 1 });
});

test('filtros e agrupamento', () => {
  const xs = [ag({ inicio: '2026-12-09T18:00:00Z' }), ag({ inicio: '2026-12-09T12:00:00Z', primeiro_atendimento: true }), ag({ inicio: '2026-12-10T12:00:00Z', lead_id: 'l' })];
  assert.equal(filtrar(xs, 'primeira_vez').length, 1);
  assert.equal(filtrar(xs, 'leads').length, 1);
  const g = porDia(xs);
  assert.deepEqual(g.map(([d, a]) => [d, a.length]), [['2026-12-09', 2], ['2026-12-10', 1]]);
  assert.equal(g[0][1][0].inicio, '2026-12-09T12:00:00Z');
});

test('há quanto tempo e WhatsApp', () => {
  assert.equal(haQuanto('2026-12-08T14:55:00Z', agora), 'há 5 min');
  assert.equal(haQuanto('2026-12-08T12:00:00Z', agora), 'há 3 h');
  assert.equal(haQuanto(null, agora), 'nunca');
  assert.equal(linkWhats('5551999998888'), 'https://wa.me/5551999998888');
  assert.equal(linkWhats('123'), null);
});
