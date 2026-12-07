// Coleta diária das métricas externas para mt_metricas (roda no GitHub Actions).
// Cada fonte só roda se os secrets dela existirem; fonte sem acesso é pulada com aviso.
// Regrava os últimos DIAS dias (padrão 3), porque GA4 e redes consolidam com atraso.
// Uso local: DIAS=30 node tools/metricas/coletar.mjs  (com as mesmas variáveis de ambiente)
import * as ga4 from './lib/ga4.mjs';
import * as gads from './lib/gads.mjs';
import * as youtube from './lib/youtube.mjs';
import * as meta from './lib/meta.mjs';

const env = process.env;
const DIAS = Number(env.DIAS || 3);

/** Últimos n dias até ontem, no fuso de Porto Alegre, como 'YYYY-MM-DD'. */
export function diasAte(n, hoje = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' });
  const base = new Date(fmt.format(hoje) + 'T12:00:00Z');
  return Array.from({ length: n }, (_, i) => new Date(base.getTime() - (n - i) * 86400000).toISOString().slice(0, 10));
}

const FONTES = [
  {
    nome: 'ga4',
    pronta: () => env.GA4_PROPERTY_ID && env.GA4_SA_JSON,
    coletar: async (dia) => ga4.linhas(await ga4.buscar({ propertyId: env.GA4_PROPERTY_ID, sa: JSON.parse(env.GA4_SA_JSON) }, dia), dia),
  },
  {
    // Google Ads pelo GA4 vinculado: mesma credencial, coletor separado para um erro aqui não travar o GA4.
    nome: 'google-ads',
    pronta: () => env.GA4_PROPERTY_ID && env.GA4_SA_JSON,
    coletar: async (dia) => gads.linhas(await gads.buscar({ propertyId: env.GA4_PROPERTY_ID, sa: JSON.parse(env.GA4_SA_JSON) }, dia), dia),
  },
  {
    nome: 'meta',
    pronta: () => env.META_TOKEN && env.META_PAGE_ID && env.META_IG_ID,
    coletar: async (dia) => meta.linhas(await meta.buscar({
      token: env.META_TOKEN, pageId: env.META_PAGE_ID, igId: env.META_IG_ID }, dia), dia),
  },
  {
    nome: 'youtube',
    pronta: () => env.YT_CLIENT_ID && env.YT_CLIENT_SECRET && env.YT_REFRESH_TOKEN,
    coletar: async (dia) => youtube.linhas(await youtube.buscar({
      clientId: env.YT_CLIENT_ID, clientSecret: env.YT_CLIENT_SECRET, refreshToken: env.YT_REFRESH_TOKEN }, dia), dia),
  },
];

async function comRetentativa(fn, tentativas = 3) {
  for (let i = 1; ; i++) {
    try { return await fn(); }
    catch (e) {
      if (i >= tentativas || !/ 5\d\d:/.test(e.message)) throw e;
      await new Promise((r) => setTimeout(r, 1500 * i));
    }
  }
}

async function gravar(linhas) {
  if (!linhas.length) return;
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/mt_metricas?on_conflict=dia,fonte,metrica,dimensao`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(linhas.map((l) => ({ ...l, coletado_em: new Date().toISOString() }))),
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${await res.text()}`);
}

async function main() {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_KEY) throw new Error('Faltam SUPABASE_URL e SUPABASE_SERVICE_KEY.');
  const dias = diasAte(DIAS);
  let falhas = 0;
  for (const f of FONTES) {
    if (!f.pronta()) { console.log(`- ${f.nome}: sem acesso configurado, pulando.`); continue; }
    // Um dia com erro (as APIs às vezes devolvem 500) é tentado de novo e, se
    // persistir, pulado: os outros dias seguem. A fonte só falha se nenhum dia entrou.
    let total = 0;
    const erros = [];
    for (const dia of dias) {
      try {
        const linhas = await comRetentativa(() => f.coletar(dia));
        await gravar(linhas);
        total += linhas.length;
      } catch (e) {
        erros.push(`${dia}: ${e.message}`);
      }
    }
    const ok = dias.length - erros.length;
    for (const e of erros.slice(0, 5)) console.error(`  ! ${f.nome} ${e}`);
    if (erros.length > 5) console.error(`  ! ${f.nome}: mais ${erros.length - 5} dias com erro`);
    if (ok === 0) { falhas++; console.error(`✗ ${f.nome}: nenhum dia coletado`); }
    else console.log(`✓ ${f.nome}: ${total} linhas, ${ok}/${dias.length} dias (${dias[0]} a ${dias.at(-1)})`);
  }
  if (falhas) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('coletar.mjs')) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
