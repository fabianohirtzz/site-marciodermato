import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Comentários fora: o próprio arquivo explica por que "using (true)" é proibido.
const sql = readFileSync(new URL('../../supabase/funil-marcio.sql', import.meta.url), 'utf8')
  .toLowerCase()
  .replace(/--[^\n]*/g, '');
const TABELAS = ['mt_painel_usuarios', 'mt_leads', 'mt_lead_eventos', 'mt_investimento', 'mt_metricas'];

test('RLS ligada nas 5 tabelas do funil', () => {
  for (const t of TABELAS) {
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`), t);
  }
});

test('nenhuma política aberta nem para anon', () => {
  assert.doesNotMatch(sql, /using\s*\(\s*true\s*\)/);
  assert.doesNotMatch(sql, /with check\s*\(\s*true\s*\)/);
  assert.doesNotMatch(sql, /\bto\s+anon\b/);
});

test('toda política passa por mt_tem_acesso', () => {
  const politicas = sql.split(/create policy/).slice(1).map((p) => p.split(';')[0]);
  assert.ok(politicas.length >= 8, 'esperava pelo menos 8 políticas');
  for (const p of politicas) assert.match(p, /mt_tem_acesso\(/, p.slice(0, 60));
});

test('apagar lead exige admin', () => {
  const del = sql.split(/create policy/).find((p) => /on public\.mt_leads\s+for delete/.test(p));
  assert.ok(del, 'política de delete em mt_leads ausente');
  assert.match(del, /mt_tem_acesso\(array\['admin'\]\)/);
});
