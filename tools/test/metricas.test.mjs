import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createVerify } from 'node:crypto';
import { jwtContaServico } from '../metricas/lib/google-auth.mjs';
import { linhas } from '../metricas/lib/ga4.mjs';
import { diasAte } from '../metricas/coletar.mjs';

test('JWT da conta de serviço assinado em RS256', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = { client_email: 'robo@x.iam.gserviceaccount.com', private_key_id: 'k1',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), token_uri: 'https://oauth2.googleapis.com/token' };
  const jwt = jwtContaServico(sa, 'escopo', 1000);
  const [cab, corpo, sig] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(cab, 'base64url')), { alg: 'RS256', typ: 'JWT', kid: 'k1' });
  assert.deepEqual(JSON.parse(Buffer.from(corpo, 'base64url')),
    { iss: sa.client_email, scope: 'escopo', aud: sa.token_uri, iat: 1000, exp: 4600 });
  assert.equal(createVerify('RSA-SHA256').update(`${cab}.${corpo}`).verify(publicKey, Buffer.from(sig, 'base64url')), true);
});

const mv = (...v) => v.map((value) => ({ value: String(value) }));
const RESP = {
  totais: { rows: [{ metricValues: mv(23, 21, 15, 61, 12, 900, 2) }] },
  tops: { pagePath: { rows: [
    { dimensionValues: [{ value: '/' }], metricValues: mv(20) },
    { dimensionValues: [{ value: '(not set)' }], metricValues: mv(2) },
  ] },
  sessionSourceMedium: { rows: [
    { dimensionValues: [{ value: 'google / cpc' }], metricValues: mv(15) },
    { dimensionValues: [{ value: '(data not available)' }], metricValues: mv(2) },
    { dimensionValues: [{ value: '(direct) / (none)' }], metricValues: mv(1) },
  ] },
  eventName: { rows: [
    { dimensionValues: [{ value: 'page_view' }], metricValues: mv(61) },
    { dimensionValues: [{ value: 'clique_whatsapp' }], metricValues: mv(3) },
  ] } },
};

test('GA4: totais sem dimensão, tops com dimensão e sem lixo', () => {
  const ls = linhas(RESP, '2026-12-03');
  const em = (m) => ls.filter((l) => l.metrica === m).map((l) => [l.dimensao, l.valor]);
  assert.deepEqual(em('sessions'), [['', 23]]);
  assert.deepEqual(em('activeUsers'), [['', 21]]);
  assert.deepEqual(em('screenPageViews'), [['', 61]]);
  assert.deepEqual(em('newUsers'), [['', 15]]);
  assert.deepEqual(em('keyEvents'), [['', 2]]);
  assert.deepEqual(em('eventName'), [['clique_whatsapp', 3]]);
  assert.deepEqual(em('pagePath'), [['/', 20]]);
  assert.deepEqual(em('sessionSourceMedium'), [['google / cpc', 15], ['(direct) / (none)', 1]]);
  assert.ok(ls.every((l) => l.dia === '2026-12-03' && l.fonte === 'ga4'));
});

test('GA4: dia sem dados não gera linhas', () => {
  assert.deepEqual(linhas({ totais: {}, tops: {} }, '2026-12-03'), []);
});

test('diasAte termina ontem no fuso de Porto Alegre', () => {
  // 02h UTC de 04/12 ainda é 03/12 em Porto Alegre: ontem = 02/12.
  assert.deepEqual(diasAte(3, new Date('2026-12-04T02:00:00Z')), ['2026-11-30', '2026-12-01', '2026-12-02']);
  assert.deepEqual(diasAte(1, new Date('2026-12-04T12:00:00Z')), ['2026-12-03']);
});

import { linhas as linhasYt } from '../metricas/lib/youtube.mjs';

test('YouTube: totais do dia e vídeos com título', () => {
  const ls = linhasYt({
    totais: { rows: [[120, 300, 9, 1, 2, 3, 1]] },
    videos: { rows: [['abc', 80], ['def', 40], ['zero', 0]] },
    titulos: { abc: 'Queda de cabelo tem cura?' },
    trafego: { rows: [['YT_SEARCH', 70], ['SHORTS', 0]] },
    inscritos: '1520',
  }, '2026-12-03');
  assert.deepEqual(ls.map((l) => [l.metrica, l.dimensao, l.valor]), [
    ['views', '', 120], ['estimatedMinutesWatched', '', 300], ['likes', '', 9], ['comments', '', 1], ['shares', '', 2],
    ['subscribersGained', '', 3], ['subscribersLost', '', 1],
    ['video_views', 'Queda de cabelo tem cura?', 80], ['video_views', 'def', 40],
    ['trafego', 'YT_SEARCH', 70], ['subscriberCount', '', 1520],
  ]);
  assert.ok(ls.every((l) => l.fonte === 'youtube'));
  assert.deepEqual(linhasYt({ totais: { rows: [] }, videos: {} }, '2026-12-03'), []);
});

import * as meta from '../metricas/lib/meta.mjs';

test('Meta: janela do dia em Porto Alegre', () => {
  assert.deepEqual(meta.janela('2026-12-02'), { since: Date.parse('2026-12-02T03:00:00Z') / 1000, until: Date.parse('2026-12-03T03:00:00Z') / 1000 });
});

test('Meta: rótulo do post pela primeira linha da legenda', () => {
  assert.equal(meta.rotuloPost({ caption: '\nVocê sabe? 🧴\n\nTexto', timestamp: '2026-12-02T14:00:00+0000' }), '02/12 · Você sabe? 🧴');
  assert.equal(meta.rotuloPost({ media_type: 'VIDEO', timestamp: '2026-12-02T14:00:00+0000' }), '02/12 · video');
  assert.equal(meta.rotuloPost({ caption: 'x'.repeat(100) }).length, 70);
});

test('Meta: linhas do dia, sem dado não vira zero', () => {
  const ls = meta.linhas({
    igTotais: { data: [{ name: 'reach', total_value: { value: 164 } }] },
    igSeguidores: null,
    igTotal: 6736,
    posts: { data: [
      { id: '111', caption: 'Shampoo', timestamp: '2026-12-02T14:00:00+0000', insights: { data: [{ name: 'reach', values: [{ value: 213 }] }, { name: 'total_interactions', values: [{ value: 8 }] }] } },
      { id: '2222', caption: 'Shampoo', timestamp: '2026-12-02T18:00:00+0000', insights: { data: [{ name: 'reach', values: [{ value: 5 }] }] } },
      { id: '333', caption: 'Sem alcance', insights: { data: [{ name: 'reach', values: [{ value: 0 }] }] } },
    ] },
    fb: { data: [{ name: 'page_total_media_view_unique', values: [{ value: 17 }] }, { name: 'page_daily_follows_unique', values: [{ value: 0 }] }] },
  }, '2026-12-02');
  assert.deepEqual(ls.map((l) => [l.fonte, l.metrica, l.dimensao, l.valor]), [
    ['instagram', 'reach', '', 164],
    ['instagram', 'followers_total', '', 6736],
    ['instagram', 'post_reach', '02/12 · Shampoo', 213],
    ['instagram', 'post_interactions', '02/12 · Shampoo', 8],
    ['instagram', 'post_reach', '02/12 · Shampoo (2222)', 5],
    ['facebook', 'page_media_view_unique', '', 17],
    ['facebook', 'page_daily_follows', '', 0],
  ]);
  assert.ok(ls.every((l) => l.dia === '2026-12-02'));
});

test('Meta: seguidores novos só nos últimos 30 dias', () => {
  const hoje = new Date('2026-12-04T12:00:00Z');
  assert.equal(meta.foraDos30('2026-12-03', hoje), false);
  assert.equal(meta.foraDos30('2026-11-05', hoje), false);
  assert.equal(meta.foraDos30('2026-10-01', hoje), true);
});

test('google ads via GA4: totais, campanhas e só tráfego pago', async () => {
  const gads = await import('../metricas/lib/gads.mjs');
  const r = (dim, vals) => ({ dimensionValues: dim == null ? undefined : [{ value: dim }], metricValues: vals.map((value) => ({ value: String(value) })) });
  const ls = gads.linhas({
    campanhas: { rows: [r('Tricologia POA', [100, 30, 700]), r('(not set)', [23.45, 10, 200])] },
    sessoes: { rows: [r('Tricologia POA', [28, 20, 3])] },
    entradas: { rows: [r('/tratamentos/queda-de-cabelo/', [25])] },
    eventos: { rows: [r('page_view', [60]), r('clique_whatsapp', [4])] },
  }, '2026-12-05');
  const v = (m, d = '') => ls.find((l) => l.metrica === m && l.dimensao === d)?.valor;
  assert.ok(ls.every((l) => l.fonte === 'ga4' && l.dia === '2026-12-05'));
  assert.equal(v('ads_custo'), 123.45);
  assert.equal(v('ads_cliques'), 40);
  assert.equal(v('ads_camp_custo', 'Tricologia POA'), 100);
  assert.equal(v('ads_camp_conversoes', 'Tricologia POA'), 3);
  assert.equal(v('ads_custo'), 123.45);
  assert.equal(v('ads_sessoes'), 28);
  assert.equal(v('ads_conversoes'), 3);
  assert.equal(v('ads_entrada', '/tratamentos/queda-de-cabelo/'), 25);
  assert.equal(v('ads_evento', 'clique_whatsapp'), 4);
  assert.equal(ls.some((l) => l.dimensao === '(not set)' || l.dimensao === 'page_view'), false);
});
