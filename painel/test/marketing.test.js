import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diasNoMes, mesAntes, intervalo, janelas, agregar, razao, variacao, ultimoDia, mesesComDados } from '../lib/marketing.js';

const L = (dia, metrica, valor, dimensao = '') => ({ dia, metrica, valor, dimensao });

test('meses e intervalos', () => {
  assert.equal(diasNoMes('2026-02'), 28);
  assert.equal(diasNoMes('2026-12'), 31);
  assert.equal(mesAntes('2026-01'), '2025-12');
  assert.deepEqual(intervalo('2026-11'), { ini: '2026-11-01', fim: '2026-11-30' });
  assert.deepEqual(intervalo('2026-11', 3), { ini: '2026-11-01', fim: '2026-11-03' });
  assert.deepEqual(intervalo('2026-02', 30), { ini: '2026-02-01', fim: '2026-02-28' });
});

test('mês pela metade compara com os mesmos dias do anterior', () => {
  const j = janelas('2026-12', '2026-12-03');
  assert.equal(j.parcial, true);
  assert.deepEqual(j.atual, { ini: '2026-12-01', fim: '2026-12-03' });
  assert.deepEqual(j.anterior, { ini: '2026-11-01', fim: '2026-11-03' });
  const f = janelas('2026-11', '2026-11-30');
  assert.equal(f.parcial, false);
  assert.deepEqual(f.anterior, { ini: '2026-10-01', fim: '2026-10-31' });
});

test('agregar: soma, último, ranking, distintos e série', () => {
  const ls = [
    L('2026-11-01', 'reach', 10), L('2026-11-02', 'reach', 5), L('2026-10-30', 'reach', 99),
    L('2026-11-01', 'followers_total', 100), L('2026-11-02', 'followers_total', 103),
    L('2026-11-01', 'post_reach', 7, 'Post A'), L('2026-11-02', 'post_reach', 9, 'Post B'), L('2026-11-02', 'post_reach', 4, 'Post A'),
  ];
  const a = agregar(ls, intervalo('2026-11', 3));
  assert.equal(a.soma('reach'), 15);
  assert.equal(a.soma('nada'), null);
  assert.equal(a.ultimo('followers_total'), 103);
  assert.equal(a.primeiro('followers_total'), 100);
  assert.deepEqual(a.top('post_reach'), [['Post A', 11], ['Post B', 9]]);
  assert.equal(a.distintos('post_reach'), 2);
  assert.deepEqual(a.serie('reach'), [{ dia: '2026-11-01', valor: 10 }, { dia: '2026-11-02', valor: 5 }, { dia: '2026-11-03', valor: null }]);
  assert.equal(agregar([], intervalo('2026-11')).vazio, true);
});

test('razão e variação sem dividir por zero', () => {
  assert.equal(razao(1, 4), 0.25);
  assert.equal(razao(1, 0), null);
  assert.equal(razao(null, 2), null);
  assert.equal(variacao(150, 100), 0.5);
  assert.equal(variacao(5, 0), null);
  assert.equal(variacao(null, 3), null);
});

test('último dia e meses com dados', () => {
  const ls = [L('2026-12-01', 'x', 1), L('2026-12-03', 'x', 1), L('2026-11-30', 'x', 1)];
  assert.equal(ultimoDia(ls, '2026-12'), '2026-12-03');
  assert.equal(ultimoDia(ls, '2026-09'), null);
  assert.deepEqual(mesesComDados(['2026-11-02', '2026-12-01', '2026-11-30']), ['2026-12', '2026-11']);
});
