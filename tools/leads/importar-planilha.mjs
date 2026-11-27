#!/usr/bin/env node
// Importa a planilha "DADOS Dr.Marcio" para o funil.
//
//   node tools/leads/importar-planilha.mjs --leads tools/leads/2026.csv --invest tools/leads/investimento.csv
//     → só imprime o resumo, para conferir com o Carlos antes de gravar
//   ... --sql tools/leads/import.sql
//     → escreve o SQL (upsert, pode rodar de novo) para aplicar no Supabase
//
// Os CSV e o SQL têm dados de pacientes e ficam fora do Git (.gitignore).
import { readFileSync, writeFileSync } from 'node:fs';
import { parseCsv, comCabecalho } from './lib/csv.mjs';
import { mapearLinha, mapearInvestimento, gerarSql } from './lib/mapear.mjs';

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => {
  if (a.startsWith('--')) acc.push([a.slice(2), arr[i + 1]]);
  return acc;
}, []));

if (!args.leads) {
  console.error('uso: --leads <aba 2026.csv> [--invest <INVESTIMENTO.csv>] [--sql <saida.sql>]');
  process.exit(1);
}

const ler = (p) => comCabecalho(parseCsv(readFileSync(p, 'utf8').replace(/^﻿/, '')));

const linhas = ler(args.leads);
const leads = [];
const ignoradas = [];
for (const [i, c] of linhas.entries()) {
  const l = mapearLinha(c);
  if (l) leads.push(l);
  else if (Object.values(c).some((v) => String(v).trim())) ignoradas.push(`linha ${i + 2}: ${c['Data'] || '(sem data)'} · ${c['Nome'] || '(sem nome)'}`);
}

// Chaves repetidas: a última linha vence no upsert; avisar para conferir.
const vistos = new Map();
for (const l of leads) vistos.set(l.chave_import, (vistos.get(l.chave_import) || 0) + 1);
const repetidas = [...vistos].filter(([, n]) => n > 1);
const unicos = [...new Map(leads.map((l) => [l.chave_import, l])).values()];

const invest = args.invest ? ler(args.invest).map(mapearInvestimento).filter(Boolean) : [];

const conta = (campo) => unicos.reduce((m, l) => ({ ...m, [l[campo] ?? '—']: (m[l[campo] ?? '—'] || 0) + 1 }), {});
console.log(`Leads: ${unicos.length} (de ${linhas.length} linhas)`);
console.log('Por etapa:', conta('etapa'));
console.log('Perdas:', conta('motivo_perda'));
console.log('Por origem:', conta('origem'));
console.log('Por mês:', unicos.reduce((m, l) => ({ ...m, [l.criado_em.slice(0, 7)]: (m[l.criado_em.slice(0, 7)] || 0) + 1 }), {}));
console.log('Vendido total: R$', unicos.reduce((s, l) => s + (l.valor_vendido || 0), 0).toLocaleString('pt-BR'));
if (invest.length) console.log('Investimento:', invest.map((i) => `${i.mes.slice(0, 7)} R$ ${i.valor}`).join(' · '));
if (repetidas.length) console.log('Chaves repetidas (a última linha vence):', repetidas.map(([k, n]) => `${k} ×${n}`));
if (ignoradas.length) console.log(`Ignoradas (${ignoradas.length}):\n  ` + ignoradas.join('\n  '));

if (args.sql) {
  writeFileSync(args.sql, gerarSql(unicos, invest));
  console.log(`SQL escrito em ${args.sql}`);
}
