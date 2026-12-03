import { test } from 'node:test';
import assert from 'node:assert/strict';
import { criarArmazenamento, preferenciasLogin, salvarPreferencias } from '../lib/sessao.js';

function mem() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('padrão é manter conectado e sem e-mail lembrado', () => {
  assert.deepEqual(preferenciasLogin(mem()), { manter: true, email: '' });
});

test('manter conectado grava a sessão no localStorage', () => {
  const local = mem(), sessao = mem();
  salvarPreferencias(local, { manter: true, lembrarEmail: false, email: 'a@b.com' });
  const arm = criarArmazenamento(local, sessao);
  arm.setItem('sb-token', 'x');
  assert.equal(local.getItem('sb-token'), 'x');
  assert.equal(sessao.getItem('sb-token'), null);
  assert.equal(arm.getItem('sb-token'), 'x');
});

test('sem manter conectado a sessão vai para o sessionStorage', () => {
  const local = mem(), sessao = mem();
  local.setItem('sb-token', 'antigo');
  salvarPreferencias(local, { manter: false, lembrarEmail: false, email: '' });
  const arm = criarArmazenamento(local, sessao);
  arm.setItem('sb-token', 'novo');
  assert.equal(local.getItem('sb-token'), null);
  assert.equal(arm.getItem('sb-token'), 'novo');
  arm.removeItem('sb-token');
  assert.equal(arm.getItem('sb-token'), null);
});

test('lembrar e-mail guarda e esquece', () => {
  const local = mem();
  salvarPreferencias(local, { manter: true, lembrarEmail: true, email: 'dr@x.com' });
  assert.equal(preferenciasLogin(local).email, 'dr@x.com');
  salvarPreferencias(local, { manter: false, lembrarEmail: false, email: 'dr@x.com' });
  assert.deepEqual(preferenciasLogin(local), { manter: false, email: '' });
});
