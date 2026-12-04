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
  totais: { rows: [{ metricValues: mv(23, 21, 61) }] },
  paginas: { rows: [
    { dimensionValues: [{ value: '/' }], metricValues: mv(20) },
    { dimensionValues: [{ value: '(not set)' }], metricValues: mv(2) },
  ] },
  origens: { rows: [
    { dimensionValues: [{ value: 'google / cpc' }], metricValues: mv(15) },
    { dimensionValues: [{ value: '(data not available)' }], metricValues: mv(2) },
    { dimensionValues: [{ value: '(direct) / (none)' }], metricValues: mv(1) },
  ] },
};

test('GA4: totais sem dimensão, tops com dimensão e sem lixo', () => {
  const ls = linhas(RESP, '2026-12-03');
  const em = (m) => ls.filter((l) => l.metrica === m).map((l) => [l.dimensao, l.valor]);
  assert.deepEqual(em('sessions'), [['', 23]]);
  assert.deepEqual(em('activeUsers'), [['', 21]]);
  assert.deepEqual(em('screenPageViews'), [['', 61]]);
  assert.deepEqual(em('pagePath'), [['/', 20]]);
  assert.deepEqual(em('sessionSourceMedium'), [['google / cpc', 15], ['(direct) / (none)', 1]]);
  assert.ok(ls.every((l) => l.dia === '2026-12-03' && l.fonte === 'ga4'));
});

test('GA4: dia sem dados não gera linhas', () => {
  assert.deepEqual(linhas({ totais: {}, paginas: {}, origens: {} }, '2026-12-03'), []);
});

test('diasAte termina ontem no fuso de Porto Alegre', () => {
  // 02h UTC de 04/12 ainda é 03/12 em Porto Alegre: ontem = 02/12.
  assert.deepEqual(diasAte(3, new Date('2026-12-04T02:00:00Z')), ['2026-11-30', '2026-12-01', '2026-12-02']);
  assert.deepEqual(diasAte(1, new Date('2026-12-04T12:00:00Z')), ['2026-12-03']);
});

import { linhas as linhasYt } from '../metricas/lib/youtube.mjs';

test('YouTube: totais do dia e vídeos com título', () => {
  const ls = linhasYt({
    totais: { rows: [[120, 3, 1]] },
    videos: { rows: [['abc', 80], ['def', 40], ['zero', 0]] },
    titulos: { abc: 'Queda de cabelo tem cura?' },
  }, '2026-12-03');
  assert.deepEqual(ls.map((l) => [l.metrica, l.dimensao, l.valor]), [
    ['views', '', 120], ['subscribersGained', '', 3], ['subscribersLost', '', 1],
    ['video_views', 'Queda de cabelo tem cura?', 80], ['video_views', 'def', 40],
  ]);
  assert.ok(ls.every((l) => l.fonte === 'youtube'));
  assert.deepEqual(linhasYt({ totais: { rows: [] }, videos: {} }, '2026-12-03'), []);
});
