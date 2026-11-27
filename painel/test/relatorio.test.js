import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resumoDoMes, evolucao } from '../lib/relatorio.js';

const lead = (o) => ({ etapa: 'em_conversa', origem: 'google_ads', data_consulta: null, compareceu: null,
  valor_consulta: null, valor_orcado: null, valor_vendido: null, motivo_perda: null, ...o });

const JULHO = [
  lead({ criado_em: '2026-07-28T12:00:00Z', etapa: 'fechou', data_consulta: '2026-07-30', compareceu: true,
    valor_consulta: 120, valor_orcado: 14300, valor_vendido: 16226 }),
  lead({ criado_em: '2026-07-21T12:00:00Z', etapa: 'compareceu', data_consulta: '2026-07-25', compareceu: true,
    valor_consulta: 500, origem: 'organico' }),
  lead({ criado_em: '2026-07-15T12:00:00Z', etapa: 'faltou', data_consulta: '2026-07-20', compareceu: false }),
  lead({ criado_em: '2026-07-14T12:00:00Z', etapa: 'perdido', motivo_perda: 'nao_respondeu' }),
];
const INV = [
  { mes: '2026-07-01', canal: 'google_ads', valor: 1343.37 },
  { mes: '2026-08-01', canal: 'google_ads', valor: 1518.28 },
];

test('funil do mês conta pelos campos preenchidos', () => {
  const r = resumoDoMes([...JULHO, lead({ criado_em: '2026-06-30T12:00:00Z' })], INV, '2026-07');
  assert.deepEqual(r.funil, { leads: 4, conversa: 4, agendados: 3, compareceram: 2, fecharam: 1 });
  assert.deepEqual(r.perdas, [{ motivo: 'nao_respondeu', n: 1 }]);
});

test('dinheiro do mês', () => {
  const d = resumoDoMes(JULHO, INV, '2026-07').dinheiro;
  assert.equal(d.investimento, 1343.37);
  assert.ok(Math.abs(d.cpl - 335.8425) < 1e-6);
  assert.ok(Math.abs(d.custoConsulta - 671.685) < 1e-6);
  assert.equal(d.orcado, 14300);
  assert.equal(d.vendido, 16226);
  assert.equal(d.consultas, 620);
  assert.ok(Math.abs(d.retorno - (16226 + 620) / 1343.37) < 1e-9);
  assert.ok(Math.abs(d.roi - (16226 + 620 - 1343.37) / 1343.37) < 1e-9);
  assert.equal(d.ticketMedio, 16226);
});

test('por origem ordenado por leads', () => {
  assert.deepEqual(resumoDoMes(JULHO, INV, '2026-07').porOrigem, [
    { origem: 'google_ads', leads: 3, vendido: 16226 },
    { origem: 'organico', leads: 1, vendido: 0 },
  ]);
});

test('mês sem investimento: indicadores nulos, nunca NaN/Infinity', () => {
  const d = resumoDoMes(JULHO, [], '2026-07').dinheiro;
  assert.equal(d.investimento, 0);
  assert.equal(d.cpl, null);
  assert.equal(d.retorno, null);
  assert.equal(d.roi, null);
  assert.equal(d.custoConsulta, null);
});

test('mês sem leads: nada de NaN', () => {
  const r = resumoDoMes(JULHO, INV, '2026-08');
  assert.equal(r.funil.leads, 0);
  assert.equal(r.dinheiro.ticketMedio, null);
  assert.equal(r.dinheiro.custoConsulta, null);
  assert.equal(r.dinheiro.cpl, null);
  for (const v of Object.values(r.dinheiro)) assert.ok(v === null || Number.isFinite(v));
});

test('evolução em ordem crescente, inclui mês só com investimento', () => {
  const ev = evolucao(JULHO, INV);
  assert.deepEqual(ev.map((m) => m.mes), ['2026-07', '2026-08']);
  assert.equal(ev[0].leads, 4);
  assert.equal(ev[0].vendido, 16226);
  assert.equal(ev[1].leads, 0);
  assert.equal(ev[1].investimento, 1518.28);
  assert.equal(ev[1].cpl, null);
});
