// Porta de entrada de leads do MeuTrack (webhook). verify_jwt desligado:
// quem autentica é a assinatura HMAC do corpo (secret MEUTRACK_WEBHOOK_SECRET).
// Respostas: 2xx = recebido (não reenviar); 5xx = erro nosso (MeuTrack tenta de novo);
// 401 só para assinatura inválida.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { mapearMeutrack, verificarAssinatura, notaRetorno } from './entrada.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);

  const segredo = Deno.env.get('MEUTRACK_WEBHOOK_SECRET');
  if (!segredo) return json({ error: 'Segredo não configurado.' }, 503);

  const corpo = await req.text();
  const ok = await verificarAssinatura(segredo, corpo, req.headers.get('x-meutrack-signature'));
  if (!ok) return json({ error: 'Assinatura inválida.' }, 401);

  let body: unknown;
  try { body = JSON.parse(corpo); } catch { return json({ ignorado: 'json_invalido' }, 200); }

  const r = mapearMeutrack(body);
  if (r.acao === 'ignorar') return json({ ignorado: r.motivo }, 200);

  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    // Reentrega do mesmo evento: já gravado como lead novo ou anexado a um lead aberto.
    const { data: ja, error: e1 } = await db.from('mt_leads').select('id')
      .eq('registro', 'meutrack').eq('chave_import', r.eventId).limit(1);
    if (e1) throw e1;
    if (ja?.length) return json({ id: ja[0].id, duplicado: true }, 200);
    const { data: anexado, error: e1b } = await db.from('mt_leads').select('id')
      .contains('rastreio', { eventos: [r.eventId] }).limit(1);
    if (e1b) throw e1b;
    if (anexado?.length) return json({ id: anexado[0].id, duplicado: true }, 200);

    // Mesmo telefone com lead em aberto nos últimos 90 dias: anexa, não duplica em "Novo".
    if (r.lead.telefone) {
      const desde = new Date(Date.now() - 90 * 86400000).toISOString();
      const { data: aberto, error: e2 } = await db.from('mt_leads').select('id, obs, rastreio')
        .eq('telefone', r.lead.telefone).gte('criado_em', desde)
        .not('etapa', 'in', '(fechou,perdido)')
        .order('criado_em', { ascending: false }).limit(1);
      if (e2) throw e2;
      if (aberto?.length) {
        const l = aberto[0];
        const rastreio = l.rastreio ?? {};
        const eventos = Array.isArray(rastreio.eventos) ? rastreio.eventos : [];
        const { error: e3 } = await db.from('mt_leads').update({
          obs: [l.obs, notaRetorno(r.lead)].filter(Boolean).join('\n'),
          rastreio: { ...rastreio, eventos: [...eventos, r.eventId] },
        }).eq('id', l.id);
        if (e3) throw e3;
        return json({ id: l.id, novo: false }, 200);
      }
    }

    const { data: criado, error: e4 } = await db.from('mt_leads').insert(r.lead).select('id').single();
    if (e4) {
      if (e4.code === '23505') return json({ duplicado: true }, 200);
      throw e4;
    }
    return json({ id: criado.id, novo: true }, 200);
  } catch (e) {
    console.error('mt-lead-entrada', e);
    return json({ error: 'Falha ao gravar.' }, 500);
  }
});
