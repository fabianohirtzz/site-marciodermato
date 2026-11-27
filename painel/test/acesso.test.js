import { test } from 'node:test';
import assert from 'node:assert/strict';
import { telaInicial, podeEditar, papelDoUsuario } from '../lib/acesso.js';

test('sem papel não entra', () => {
  assert.equal(telaInicial(null), 'sem-acesso');
  assert.equal(telaInicial(undefined), 'sem-acesso');
});

test('com papel abre o funil', () => {
  assert.equal(telaInicial('secretaria'), '#/funil');
  assert.equal(telaInicial('admin'), '#/funil');
  assert.equal(telaInicial('leitura'), '#/funil');
});

test('leitura não edita', () => {
  assert.equal(podeEditar('admin'), true);
  assert.equal(podeEditar('secretaria'), true);
  assert.equal(podeEditar('leitura'), false);
  assert.equal(podeEditar(null), false);
});

// Cliente falso só com a cadeia que a função usa.
const cliente = (resposta, uid = 'u1') => ({
  auth: { getUser: async () => ({ data: { user: uid ? { id: uid } : null } }) },
  from: () => ({ select: () => ({ eq: (_c, v) => ({ maybeSingle: async () => (v === uid ? resposta : { data: null }) }) }) }),
});

test('papelDoUsuario lê a allowlist e devolve null quando não está nela', async () => {
  assert.equal(await papelDoUsuario(cliente({ data: { papel: 'secretaria' } })), 'secretaria');
  assert.equal(await papelDoUsuario(cliente({ data: null })), null);
  assert.equal(await papelDoUsuario(cliente({ data: null, error: { message: 'x' } })), null);
  assert.equal(await papelDoUsuario(cliente({ data: { papel: 'admin' } }, null)), null);
});
