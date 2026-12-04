// Token de acesso Google para conta de serviço (JWT RS256 com node:crypto, sem dependência)
// e para OAuth com refresh token (YouTube).
import { createSign } from 'node:crypto';

const b64url = (buf) => Buffer.from(buf).toString('base64url');

/** JWT assinado para trocar por token em oauth2.googleapis.com/token. */
export function jwtContaServico(sa, escopo, agora = Math.floor(Date.now() / 1000)) {
  const cab = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: sa.private_key_id }));
  const corpo = b64url(JSON.stringify({
    iss: sa.client_email, scope: escopo, aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
    iat: agora, exp: agora + 3600,
  }));
  const assinatura = createSign('RSA-SHA256').update(`${cab}.${corpo}`).sign(sa.private_key);
  return `${cab}.${corpo}.${b64url(assinatura)}`;
}

async function pedirToken(params) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const j = await res.json();
  if (!res.ok) throw new Error(`token Google ${res.status}: ${j.error_description || j.error}`);
  return j.access_token;
}

export function tokenContaServico(sa, escopo) {
  return pedirToken({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwtContaServico(sa, escopo) });
}

export function tokenRefresh({ clientId, clientSecret, refreshToken }) {
  return pedirToken({ grant_type: 'refresh_token', client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken });
}
