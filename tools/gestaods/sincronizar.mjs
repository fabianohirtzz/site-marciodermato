// Sincroniza a agenda do Gestão DS com mt_agenda e avança os leads do funil.
// Roda no GitHub Actions (gestaods-sync.yml) a cada 15 min e pelo "Atualizar agora".
// O REPOSITÓRIO É PÚBLICO: o log só pode ter contagens, nunca nome/telefone de paciente.
import { linhaAgenda, chaveTelefone, avancoDoLead, leadAutomatico, janela } from './lib.mjs';

const env = process.env;
const API = 'https://devapi.gestaods.com.br/api/v2';
const SB = `${env.SUPABASE_URL}/rest/v1`;
const SBH = { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json' };

async function api(caminho, params = {}) {
  for (let i = 1; ; i++) {
    const res = await fetch(`${API}${caminho}?${new URLSearchParams(params)}`, {
      headers: { Authorization: `Bearer ${env.GESTAODS_API_KEY}`, Accept: 'application/json' },
    });
    if (res.ok) return res.json();
    if (i < 3 && (res.status === 429 || res.status >= 500)) { await new Promise((r) => setTimeout(r, 3000 * i)); continue; }
    throw new Error(`Gestão DS ${res.status} em ${caminho}`);
  }
}

async function sb(caminho, { method = 'GET', body, prefer } = {}) {
  const res = await fetch(`${SB}/${caminho}`, {
    method, headers: { ...SBH, ...(prefer ? { Prefer: prefer } : {}) }, body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`Supabase ${res.status} em ${caminho.split('?')[0]}: ${(await res.text()).slice(0, 200)}`);
  return res.status === 204 || method !== 'GET' ? null : res.json();
}
const estado = (campos) => sb('mt_agenda_sync?id=eq.1', { method: 'PATCH', body: campos, prefer: 'return=minimal' });
const emLotes = (xs, n) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const lista = (xs) => `(${xs.map((x) => `"${String(x).replace(/"/g, '')}"`).join(',')})`;

async function main() {
  for (const k of ['GESTAODS_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY']) if (!env[k]) throw new Error(`Falta ${k}.`);
  await estado({ rodando: true });

  const gmt = (await api('/core/fuso-horario/'))?.timezone?.gmt || '-03:00';
  const j = janela(new Date(), Number(env.DIAS_ANTES || 30), Number(env.DIAS_DEPOIS || 60));

  // 1. Agenda da janela, todas as páginas (100 por página).
  const porHash = new Map();
  for (let page = 1, total = 1; page <= total; page++) {
    const r = await api('/agendamento/listagem/', { data_inicial: j.ini, data_final: j.fim, page });
    total = r.total_pages || 1;
    for (const a of r.data ?? []) if (a.hash_agendamento) porHash.set(String(a.hash_agendamento), linhaAgenda(a, gmt));
  }
  const linhas = [...porHash.values()].filter((l) => l.inicio);
  const agora = new Date().toISOString();
  for (const lote of emLotes(linhas, 200)) {
    await sb('mt_agenda?on_conflict=hash', { method: 'POST', body: lote.map((l) => ({ ...l, sincronizado_em: agora })), prefer: 'resolution=merge-duplicates,return=minimal' });
  }

  // 2. O que sumiu da agenda dentro da janela (excluído no Gestão DS) sai daqui também.
  const fimExclusivo = new Date(new Date(j.fimIso + 'T12:00:00Z').getTime() + 864e5).toISOString().slice(0, 10);
  const existentes = await sb(`mt_agenda?select=hash&inicio=gte.${j.iniIso}T00:00:00-03:00&inicio=lt.${fimExclusivo}T00:00:00-03:00`);
  const sumiram = existentes.map((e) => e.hash).filter((h) => !porHash.has(h));
  for (const lote of emLotes(sumiram, 100)) await sb(`mt_agenda?hash=in.${lista(lote)}`, { method: 'DELETE' });

  // 3. Funil: lead com o mesmo telefone de um agendamento avança sozinho.
  const porChave = new Map();
  for (const l of linhas) {
    const k = chaveTelefone(l.paciente_celular);
    if (k) porChave.set(k, [...(porChave.get(k) ?? []), l]);
  }
  const leads = await sb('mt_leads?select=id,telefone,etapa,criado_em,data_consulta,registro&telefone=not.is.null&order=criado_em.desc');
  const usados = new Set();
  let avancados = 0, ligados = 0;
  for (const lead of leads) {
    const k = chaveTelefone(lead.telefone);
    if (!k || usados.has(k) || !porChave.has(k)) continue;
    usados.add(k);                       // telefone repetido: vale o lead mais recente
    const ags = porChave.get(k);
    // Etiqueta "Lead" na agenda: todo lead (planilha inclusive), nos horários a partir do dia em que chegou.
    const desde = String(lead.criado_em).slice(0, 10);
    const doLead = ags.filter((a) => a.tipo !== 'Bloqueio' && a.inicio.slice(0, 10) >= desde).map((a) => a.hash);
    if (doLead.length) { await sb(`mt_agenda?hash=in.${lista(doLead)}`, { method: 'PATCH', body: { lead_id: lead.id }, prefer: 'return=minimal' }); ligados += doLead.length; }
    // Mudar a etapa sozinho: só lead novo do próprio funil (ver leadAutomatico e avancoDoLead).
    if (!leadAutomatico(lead, j.iniIso)) continue;
    const r = avancoDoLead(lead, ags);
    if (r?.patch) { await sb(`mt_leads?id=eq.${lead.id}`, { method: 'PATCH', body: r.patch, prefer: 'return=minimal' }); avancados++; }
  }

  await estado({ rodando: false, ultimo_ok: new Date().toISOString(), ultimo_erro: null, qtd: linhas.length, leads_avancados: avancados });
  console.log(`✓ agenda: ${linhas.length} agendamentos (${j.ini} a ${j.fim}), ${sumiram.length} removidos; funil: ${avancados} leads avançados, ${ligados} agendamentos ligados a leads`);
}

main().catch(async (e) => {
  console.error(`✗ ${e.message}`);
  try { await estado({ rodando: false, ultimo_erro: e.message.slice(0, 300), erro_em: new Date().toISOString() }); } catch {}
  process.exit(1);
});
