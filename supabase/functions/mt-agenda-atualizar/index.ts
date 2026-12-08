// "Atualizar agora" da aba Agenda: confere se quem chamou é admin/secretaria do
// painel e dispara o workflow gestaods-sync no GitHub (mesmo GITHUB_PAT do publish-marcio).
// A chave do Gestão DS fica só nos secrets do GitHub.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const OWNER = 'fabianohirtzz';
const REPO = 'site-marciodermato';
const EVENT_TYPE = 'gestaods-sync';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const url = Deno.env.get('SUPABASE_URL')!;
    const pat = Deno.env.get('GITHUB_PAT');
    if (!pat) return json({ error: 'GITHUB_PAT não configurado.' }, 500);

    const userClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return json({ error: 'Não autorizado.' }, 401);
    // Auth compartilhado com o HD360: estar logado não basta.
    const { data: liberado } = await userClient.rpc('mt_tem_acesso', { papeis: ['admin', 'secretaria'] });
    if (liberado !== true) return json({ error: 'Sem acesso a este painel.' }, 403);

    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: s } = await admin.from('mt_agenda_sync').select('pedido_em').eq('id', 1).maybeSingle();
    // Clique repetido em menos de 1 minuto: aproveita o pedido que já está na fila.
    if (s?.pedido_em && Date.now() - new Date(s.pedido_em).getTime() < 60_000) return json({ ok: true, fila: true });

    const res = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${pat}`, Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json', 'User-Agent': 'marciodermato-painel',
      },
      body: JSON.stringify({ event_type: EVENT_TYPE }),
    });
    if (!res.ok) return json({ error: `GitHub ${res.status}` }, 502);
    const pedido = new Date().toISOString();
    await admin.from('mt_agenda_sync').update({ pedido_em: pedido }).eq('id', 1);
    return json({ ok: true, pedido_em: pedido });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
