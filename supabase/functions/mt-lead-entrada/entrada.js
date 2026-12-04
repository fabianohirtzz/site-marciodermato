// Regras puras da porta de entrada de leads do MeuTrack (sem Supabase, sem rede).
// Contrato do webhook (Carlos, 03/12/2026): POST JSON com eventId, contact, fields,
// attribution, pageUrl, time; assinatura HMAC-SHA256 hex do corpo cru em
// X-Meutrack-Signature; até 3 tentativas; eventId "teste-" é o botão de teste.

/** Igual a painel/lib/funil.js (a função não enxerga a pasta do painel no deploy). */
export function normalizarTelefone(txt) {
  const d = String(txt ?? '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) return '55' + d;
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d;
  return null;
}

function hex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Confere o HMAC-SHA256 (hex) do corpo cru, em tempo constante. */
export async function verificarAssinatura(segredo, corpoCru, assinatura) {
  if (!segredo || !assinatura) return false;
  const enc = new TextEncoder();
  const chave = await crypto.subtle.importKey('raw', enc.encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const esperado = hex(await crypto.subtle.sign('HMAC', chave, enc.encode(corpoCru)));
  const recebido = String(assinatura).trim().toLowerCase().replace(/^sha256=/, '');
  if (recebido.length !== esperado.length) return false;
  let dif = 0;
  for (let i = 0; i < esperado.length; i++) dif |= esperado.charCodeAt(i) ^ recebido.charCodeAt(i);
  return dif === 0;
}

const baixo = (s) => String(s ?? '').toLowerCase();

/** Origem do funil a partir da atribuição (primeiro clique, regra do MeuTrack). */
export function origemDe(a = {}) {
  const src = baixo(a.source), med = baixo(a.medium), camp = baixo(a.campaign);
  if (/youtube|^yt$/.test(src) || camp.includes('youtube')) return 'youtube';
  if (a.gclid || a.gbraid || a.wbraid || (src.includes('google') && /cpc|ppc|paid/.test(med))) return 'google_ads';
  if (/instagram|^ig$|facebook|^fb$|meta/.test(src) || a.fbclid || a.ctwaClid) return 'instagram';
  if (/chatgpt|openai|perplexity|gemini|copilot|claude/.test(src)) return 'chatgpt';
  if (/google|bing|yahoo|duckduckgo/.test(src) || med === 'organic') return 'organico';
  return 'outro';
}

// Contato e localização têm campo próprio no lead; não repetem no resumo.
const CONTATO = new Set(['name', 'nome', 'phone', 'telefone', 'whatsapp', 'email', 'e-mail', 'instagram', 'geo']);

/** Respostas do quiz em uma linha legível para o card ("chave: valor · ..."). */
export function resumoRespostas(fields) {
  if (!fields || typeof fields !== 'object') return null;
  const partes = [];
  for (const [k, v] of Object.entries(fields)) {
    if (CONTATO.has(baixo(k)) || v == null || v === '') continue;
    const valor = Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v);
    partes.push(`${k}: ${valor}`);
  }
  const txt = partes.join(' · ');
  return txt ? txt.slice(0, 1000) : null;
}

/**
 * Corpo do webhook → lead. Devolve
 *   { acao: 'ignorar', motivo }  (teste do painel, sem eventId, sem contato)
 *   { acao: 'gravar', eventId, lead }
 */
export function mapearMeutrack(body) {
  if (!body || typeof body !== 'object') return { acao: 'ignorar', motivo: 'corpo_invalido' };
  const eventId = String(body.eventId ?? '').trim();
  if (!eventId) return { acao: 'ignorar', motivo: 'sem_event_id' };
  if (eventId.startsWith('teste-')) return { acao: 'ignorar', motivo: 'teste' };

  const c = body.contact ?? {};
  const nome = String(c.name ?? '').trim() || null;
  const telefone = normalizarTelefone(c.phone);
  const email = String(c.email ?? '').trim() || null;
  if (!nome && !telefone && !email && !c.phone) return { acao: 'ignorar', motivo: 'sem_contato' };

  const quando = body.time && !Number.isNaN(Date.parse(body.time)) ? new Date(body.time).toISOString() : null;
  const geo = body.fields?.geo && typeof body.fields.geo === 'object' ? body.fields.geo : {};
  const lead = {
    nome,
    telefone,
    cidade: [geo.city, geo.region].filter(Boolean).join(' / ') || null,
    motivo: resumoRespostas(body.fields),
    origem: origemDe(body.attribution),
    etapa: 'novo',
    registro: 'meutrack',
    chave_import: eventId,
    rastreio: {
      eventos: [eventId],
      email,
      instagram: c.instagram || null,
      telefone_digitado: c.phone ?? null,
      fields: body.fields ?? {},
      attribution: body.attribution ?? {},
      pageUrl: body.pageUrl ?? null,
      time: body.time ?? null,
    },
  };
  if (quando) { lead.criado_em = quando; lead.atualizado_em = quando; }
  return { acao: 'gravar', eventId, lead };
}

/** Linha anexada às observações quando o contato volta com um lead ainda em aberto. */
export function notaRetorno(lead, agora = new Date()) {
  const dia = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' }).format(agora);
  return `${dia}: novo contato pelo MeuTrack${lead.motivo ? ` (${lead.motivo})` : ''}`;
}
