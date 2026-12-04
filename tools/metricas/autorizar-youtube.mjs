// Autorização única do YouTube: o dono do canal faz login no navegador e o
// refresh token vai direto para o secret YT_REFRESH_TOKEN do GitHub (não aparece na tela).
// Uso: node tools/metricas/autorizar-youtube.mjs caminho/do/client_secret.json
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const arq = process.argv[2];
if (!arq) { console.error('Informe o caminho do client_secret_*.json'); process.exit(1); }
const { installed: c } = JSON.parse(readFileSync(arq, 'utf8'));
const ESCOPOS = ['https://www.googleapis.com/auth/yt-analytics.readonly', 'https://www.googleapis.com/auth/youtube.readonly'];
const estado = randomBytes(16).toString('hex');

const servidor = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/') { res.writeHead(404).end(); return; }
  const code = url.searchParams.get('code');
  if (url.searchParams.get('state') !== estado || !code) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Autorização recusada ou inválida.');
    console.error('Falhou:', url.searchParams.get('error') || 'state inválido');
    servidor.close(); process.exitCode = 1; return;
  }
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: c.client_id, client_secret: c.client_secret,
      redirect_uri: redirect, grant_type: 'authorization_code' }),
  });
  const j = await r.json();
  if (!j.refresh_token) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Sem refresh token. Remova o acesso do app na conta Google e tente de novo.');
    console.error('Sem refresh_token:', j.error || 'conta já tinha autorizado antes');
    servidor.close(); process.exitCode = 1; return;
  }
  const s = [['YT_CLIENT_ID', c.client_id], ['YT_CLIENT_SECRET', c.client_secret], ['YT_REFRESH_TOKEN', j.refresh_token]]
    .map(([nome, valor]) => spawnSync('gh', ['secret', 'set', nome], { input: valor, encoding: 'utf8', shell: process.platform === 'win32' }).status);
  const ok = s.every((x) => x === 0);
  res.writeHead(ok ? 200 : 500, { 'Content-Type': 'text/html; charset=utf-8' })
    .end(ok ? '<h1>Pronto! Pode fechar esta aba.</h1>' : '<h1>Autorizou, mas falhou ao gravar no GitHub.</h1>');
  console.log(ok ? '✓ YT_CLIENT_ID, YT_CLIENT_SECRET e YT_REFRESH_TOKEN gravados no GitHub.' : '✗ falha no gh secret set');
  servidor.close(); process.exitCode = ok ? 0 : 1;
});

let redirect;
servidor.listen(0, () => { // sem host: atende localhost em IPv4 e IPv6
  redirect = `http://localhost:${servidor.address().port}`;
  const u = new URL(c.auth_uri);
  u.search = new URLSearchParams({ client_id: c.client_id, redirect_uri: redirect, response_type: 'code',
    scope: ESCOPOS.join(' '), access_type: 'offline', prompt: 'consent', state: estado });
  console.log('Abra este link logado na conta DONA do canal do YouTube:\n\n' + u + '\n');
});
