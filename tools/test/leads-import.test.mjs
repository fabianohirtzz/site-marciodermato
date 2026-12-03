import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../leads/lib/csv.mjs';
import { mapearLinha, mapearInvestimento, paraBRL, paraData, gerarSql } from '../leads/lib/mapear.mjs';

// Linhas fictícias no formato exato da aba "2026" (nomes e telefones inventados).
const linha = (o) => ({
  'Data': '', 'Nome': '', 'Telefone': '', 'Motivo do contato': '', 'Cidade': '', 'Tipo de anúncio': '',
  'Consulta particular?': '', 'Contato': '', 'Agendamento': '', 'Compareceu na Consulta': '',
  'Valor da Consulta': '', 'Plano de tratamento orçado': '', 'Valor Vendido': '',
  'Procedimento Contratado': '', 'OBS.': '', 'Objeções de fechamentos': '', ...o,
});

test('parseCsv: aspas, vírgula e quebra de linha dentro do campo', () => {
  const rows = parseCsv('a,b,c\r\n1,"oi, tudo\nbem?","diz ""sim"""\n');
  assert.deepEqual(rows, [['a', 'b', 'c'], ['1', 'oi, tudo\nbem?', 'diz "sim"']]);
});

test('paraBRL e paraData', () => {
  assert.equal(paraBRL('R$ 16.226,00'), 16226);
  assert.equal(paraBRL('R$ 0,00'), 0);
  assert.equal(paraBRL('3,00'), 3);
  assert.equal(paraBRL(''), null);
  assert.equal(paraData('15/7/2026'), '2026-07-15');
  assert.equal(paraData('07/05/2026'), '2026-05-07');
  assert.equal(paraData(''), null);
  assert.equal(paraData('JULHO'), null);
});

test('separadores e linhas sem data são ignorados', () => {
  assert.equal(mapearLinha(linha({ Nome: 'JULHO' })), null);
  assert.equal(mapearLinha(linha({ Data: '14/07/2026', Nome: 'SITE NOVO/AJUSTE NA CAMPANHA' })), null);
});

test('vendido > 0 vira fechou com valores', () => {
  const l = mapearLinha(linha({ Data: '28/07/2026', Nome: 'Paciente A', Telefone: '(51) 99999-0001',
    'Motivo do contato': 'Tratamento melasma', 'Consulta particular?': 'NÃO', Contato: '1', Agendamento: '1',
    'Compareceu na Consulta': '1', 'Valor da Consulta': 'R$ 120,00', 'Plano de tratamento orçado': 'R$ 14.300,00',
    'Valor Vendido': 'R$ 16.226,00' }));
  assert.equal(l.etapa, 'fechou');
  assert.equal(l.valor_vendido, 16226);
  assert.equal(l.valor_orcado, 14300);
  assert.equal(l.valor_consulta, 120);
  assert.equal(l.compareceu, true);
  assert.equal(l.particular, false);
  assert.equal(l.telefone, '5551999990001');
  assert.equal(l.criado_em, '2026-07-28T12:00:00-03:00');
  assert.equal(l.chave_import, '2026-07-28|5551999990001');
  assert.equal(l.registro, 'planilha');
  assert.equal(l.data_consulta, '2026-07-28');
});

test('agendou e não compareceu vira faltou, mesmo com convênio na OBS', () => {
  const l = mapearLinha(linha({ Data: '21/07/2026', Nome: 'Paciente B', Contato: '1', Agendamento: '1',
    'Compareceu na Consulta': '0', 'OBS.': 'Tem plano, mas não aceitamos Unimed' }));
  assert.equal(l.etapa, 'faltou');
  assert.equal(l.compareceu, false);
  assert.match(l.obs, /data da consulta aproximada/);
});

test('só contato e não respondeu vira perdido', () => {
  const l = mapearLinha(linha({ Data: '16/7/2026', Nome: 'Paciente C', Contato: '1', 'OBS.': 'não respondeu' }));
  assert.equal(l.etapa, 'perdido');
  assert.equal(l.motivo_perda, 'nao_respondeu');
  assert.equal(l.chave_import, '2026-07-16|paciente c');
});

test('convênio na OBS sem agendamento vira perdido queria_convenio', () => {
  const l = mapearLinha(linha({ Data: '21/07/2026', Nome: 'Paciente D', Contato: '1', 'OBS.': 'só atende pelo convênio' }));
  assert.equal(l.etapa, 'perdido');
  assert.equal(l.motivo_perda, 'queria_convenio');
});

test('agendado sem compareceu preenchido; só contato vira em_conversa', () => {
  assert.equal(mapearLinha(linha({ Data: '19/05/2026', Nome: 'Elisa', Contato: '1', Agendamento: '1' })).etapa, 'agendado');
  assert.equal(mapearLinha(linha({ Data: '19/05/2026', Nome: 'Fabi', Contato: '1' })).etapa, 'em_conversa');
  assert.equal(mapearLinha(linha({ Data: '19/05/2026', Nome: 'Gabi' })).etapa, 'novo');
});

test('gclid no tipo de anúncio vira google_ads', () => {
  const l = mapearLinha(linha({ Data: '19/05/2026', Nome: 'Hugo', 'Tipo de anúncio': 'gclid=658as6', Contato: '1' }));
  assert.equal(l.origem, 'google_ads');
  assert.deepEqual(l.rastreio, { gclid: '658as6' });
  assert.equal(mapearLinha(linha({ Data: '19/05/2026', Nome: 'Iara' })).origem, 'outro');
});

test('investimento', () => {
  assert.deepEqual(mapearInvestimento({ 'Mês': 'JULHO - 2026', 'Investimento': 'R$ 1.343,37', 'Cliques': '589',
    'Meta de investimento': 'R$ 1.500,00' }), { mes: '2026-07-01', canal: 'google_ads', valor: 1343.37, cliques: 589, meta: 1500 });
  assert.equal(mapearInvestimento({ 'Mês': '', 'Investimento': '' }), null);
  assert.equal(mapearInvestimento({ 'Mês': 'AGOSTO - 2026', 'Investimento': 'R$ 1.518,28', 'Cliques': '1.143' }).cliques, 1143);
});

test('gerarSql escapa aspas e faz upsert', () => {
  const sql = gerarSql([mapearLinha(linha({ Data: '16/7/2026', Nome: "D'Ávila", Contato: '1' }))], []);
  assert.match(sql, /'D''Ávila'/);
  assert.match(sql, /on conflict \(registro, chave_import\) do update/);
});

test('importado começa a contar os dias parado desde o contato', () => {
  const l = mapearLinha(linha({ Data: '16/7/2026', Nome: 'Paciente C', Contato: '1' }));
  assert.equal(l.atualizado_em, l.criado_em);
  assert.match(gerarSql([l], []), /atualizado_em/);
});
