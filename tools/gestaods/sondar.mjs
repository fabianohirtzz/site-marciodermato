// Sonda de leitura da API do Gestão DS: descobre que campos e relatórios existem.
// Só faz GET/POST de CONSULTA (nada é criado ou alterado no Gestão DS).
// O REPOSITÓRIO É PÚBLICO: o log só mostra "ok/erro" por etapa. O resultado (estrutura de
// campos e contagens agregadas, sem nome/telefone/CPF/e-mail) vai para mt_sondagem no Supabase,
// tabela sem acesso pelo painel, e é apagada depois da análise.
import { chaveTelefone } from './lib.mjs';

const env = process.env;
const API = 'https://devapi.gestaods.com.br/api/v2';
const SBH = { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, 'Content-Type': 'application/json' };
const PII = /paciente|nome|first_name|last_name|celular|telefone|email|cpf|rg$|obs|observ|titulo|introduc|hash|endereco|cep|bairro|nascimento|mae|pai|conjuge|responsavel|apelido|justificativa|label/i;

async function api(caminho, { params, body } = {}) {
  const url = `${API}${caminho}${params ? `?${new URLSearchParams(params)}` : ''}`;
  for (let i = 1; ; i++) {
    const res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${env.GESTAODS_API_KEY}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return res.json();
    if (i < 3 && (res.status === 429 || res.status >= 500)) { await new Promise((r) => setTimeout(r, 4000 * i)); continue; }
    let det = ''; try { det = JSON.stringify(await res.json()).slice(0, 300); } catch {}
    return { __erro: res.status, det };
  }
}

// Caminhos de campos (com tipo) de uma lista de registros — sem valores.
function campos(regs) {
  const out = {};
  const andar = (v, p) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) { for (const [k, x] of Object.entries(v)) andar(x, p ? `${p}.${k}` : k); return; }
    const t = Array.isArray(v) ? `array(${v.length && typeof v[0] === 'object' ? 'obj' : typeof v[0]})` : v === null ? 'null' : typeof v;
    (out[p] ??= new Set()).add(t);
    if (Array.isArray(v) && v.length && typeof v[0] === 'object') for (const it of v.slice(0, 3)) andar(it, `${p}[]`);
  };
  for (const r of regs) andar(r, '');
  return Object.fromEntries(Object.entries(out).map(([k, s]) => [k, [...s].join('|')]));
}
// Distribuição de valores só de campos "enum" sem dado pessoal.
function distrib(regs, max = 25) {
  const cont = {};
  const andar = (v, p) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) { for (const [k, x] of Object.entries(v)) andar(x, p ? `${p}.${k}` : k); return; }
    if (PII.test(p) || /data|valor|lucro|custo|total|^id$|\.id$|_id$/i.test(p)) return;
    if (typeof v === 'string' && v.length > 60) return;
    if (Array.isArray(v)) return;
    ((cont[p] ??= {})[String(v)] ??= 0); cont[p][String(v)]++;
  };
  for (const r of regs) andar(r, '');
  return Object.fromEntries(Object.entries(cont).filter(([, m]) => Object.keys(m).length <= max));
}
const porMes = (regs, campo) => {
  const m = {};
  for (const r of regs) { const d = String(campo(r) ?? ''); const mm = d.match(/(\d{2})\/(\d{4})/) || d.match(/(\d{4})-(\d{2})/); if (!mm) continue; const k = d.includes('/') ? `${mm[2]}-${mm[1]}` : `${mm[1]}-${mm[2]}`; m[k] = (m[k] || 0) + 1; }
  return m;
};

async function todas(caminho, body, maxPag = 30) {
  const regs = []; let primeiro;
  for (let page = 1, total = 1; page <= total && page <= maxPag; page++) {
    const r = await api(caminho, { body: { ...body, page } });
    if (r.__erro) return { erro: r };
    primeiro ??= Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'data'));
    regs.push(...(r.data ?? []));
    total = r.total_pages || Math.ceil((r.count || 0) / (r.per_page || 100)) || 1;
  }
  return { regs, topo: primeiro };
}

const resultado = {};
async function etapa(nome, fn) {
  try { resultado[nome] = await fn(); console.log(`ok   ${nome}`); }
  catch (e) { resultado[nome] = { excecao: String(e.message).slice(0, 300) }; console.log(`erro ${nome}`); }
}

async function main() {
  for (const k of ['GESTAODS_API_KEY', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY']) if (!env[k]) throw new Error(`Falta ${k}.`);
  const ini = '01/01/2026', fim = '31/12/2026', novIni = '01/11/2026', novFim = '30/11/2026';

  // Agenda: campos completos e "primeira vez" de novembro em pacientes únicos.
  let celularAmostra = null;
  let amostras = [];
  await etapa('agenda', async () => {
    const regs = [];
    for (let page = 1, total = 1; page <= total; page++) {
      const r = await api('/agendamento/listagem/', { params: { data_inicial: novIni, data_final: novFim, page } });
      if (r.__erro) return { erro: r };
      total = r.total_pages || 1; regs.push(...(r.data ?? []));
    }
    const pac = regs.filter((a) => a.paciente && (a.paciente.celular || a.paciente.telefone));
    const unicos = new Set(pac.map((a) => chaveTelefone(a.paciente.celular || a.paciente.telefone)));
    const primeira = pac.filter((a) => a.primeiro_atendimento);
    const primeiraUnicos = new Set(primeira.map((a) => chaveTelefone(a.paciente.celular || a.paciente.telefone)));
    celularAmostra = (primeira[0] ?? pac[0])?.paciente?.celular ?? null;
    amostras = primeira.map((a) => String(a.paciente.celular || '').replace(/\D/g, '')).filter(Boolean);
    return { total_novembro: regs.length, com_paciente: pac.length, pacientes_unicos: unicos.size, primeira_vez_agendamentos: primeira.length, primeira_vez_pacientes_unicos: primeiraUnicos.size, campos: campos(regs), distrib: distrib(regs) };
  });

  await etapa('agendas_online', async () => {
    const r = await api('/agendamento/listar-agendas-online/');
    return r.__erro ? { erro: r } : { campos: campos([r]), bruto: JSON.stringify(r).replace(/"[^"]*@[^"]*"/g, '"<email>"').slice(0, 3000) };
  });

  await etapa('medicos', async () => { const r = await api('/core/medicos/'); return r.__erro ? { erro: r } : { campos: campos([r]) }; });

  // Ficha do paciente: existe campo de origem? (só os nomes dos campos + valores de campos de origem)
  await etapa('paciente_ficha', async () => {
    if (!celularAmostra) return { aviso: 'sem paciente na amostra' };
    const r = await api('/paciente/', { body: { celular: String(celularAmostra).replace(/\D/g, '') } });
    if (r.__erro) return { erro: r };
    const origem = {};
    const andar = (v, p) => { if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) andar(x, p ? `${p}.${k}` : k); return; } if (/origem|indica|conhec|canal|captac|midia|fonte|marketing/i.test(p) && !/enviar_/.test(p)) origem[p] = v; };
    andar(r, '');
    return { campos: campos([r]), campos_de_origem: origem };
  });
  await etapa('paciente_agendamentos', async () => {
    if (!celularAmostra) return { aviso: 'sem paciente na amostra' };
    const r = await api('/paciente/agendamentos/', { body: { celular: String(celularAmostra).replace(/\D/g, '') } });
    return r.__erro ? { erro: r } : { campos: campos([r]) };
  });

  // Interesses (as "Oportunidades" do Gestão DS?)
  await etapa('interesses', async () => {
    const { regs, topo, erro } = await todas('/relatorios/interesses/', { data_inicial: ini, data_final: fim, tipo_data: 'abertura' });
    if (erro) return { erro };
    return { topo, total: regs.length, campos: campos(regs), distrib: distrib(regs, 40), abertura_por_mes: porMes(regs, (r) => r.data_abertura), prevista_por_mes: porMes(regs, (r) => r.data_prevista) };
  });

  await etapa('orcamentos', async () => {
    const { regs, topo, erro } = await todas('/relatorios/orcamentos/', { data_inicial: ini, data_final: fim, tipo_data: 'criado_em' });
    if (erro) return { erro };
    const somaPorStatus = {};
    for (const r of regs) { const s = r.status?.value ?? '?'; somaPorStatus[s] = (somaPorStatus[s] || 0) + (Number(r.valor_total_com_descontos ?? r.valor_total) || 0); }
    return { topo, total: regs.length, campos: campos(regs), distrib: distrib(regs), criado_por_mes: porMes(regs, (r) => r.criado_em), soma_por_status: somaPorStatus };
  });

  await etapa('atendimentos_nov', async () => {
    const { regs, topo, erro } = await todas('/relatorios/atendimentos/', { data_inicial: novIni, data_final: novFim });
    if (erro) return { erro };
    return { topo, total: regs.length, campos: campos(regs), distrib: distrib(regs) };
  });

  // Origem do paciente (campo paciente.origem do relatório de atendimentos): contagens e somas por origem.
  await etapa('origem', async () => {
    const meses = [['01/06/2026', '30/06/2026'], ['01/07/2026', '31/07/2026'], ['01/08/2026', '31/08/2026'], ['01/09/2026', '30/09/2026'], ['01/10/2026', '31/10/2026'], ['01/11/2026', '30/11/2026']];
    const out = {};
    for (const [di, df] of meses) {
      const { regs, erro } = await todas('/relatorios/atendimentos/', { data_inicial: di, data_final: df });
      if (erro) { out[di] = { erro }; continue; }
      const m = {};
      const pac = {};
      for (const r of regs) {
        const o = (r.paciente?.origem ?? '(sem)').trim() || '(vazio)';
        const x = (m[o] ??= { atendimentos: 0, primeira_consulta: 0, procedimentos: 0, valor_liquido: 0, pacientes: 0 });
        x.atendimentos++;
        if (/primeira/i.test(r.tipo ?? '')) x.primeira_consulta++;
        if (r.servico === 'Procedimento' || r.servico === 'Cirurgia') x.procedimentos++;
        x.valor_liquido += Number(r.valor_liquido) || 0;
        const pid = r.paciente?.id; if (pid && !(pac[o] ??= new Set()).has(pid)) { pac[o].add(pid); x.pacientes++; }
      }
      out[di.slice(3)] = { total: regs.length, por_origem: m };
    }
    return out;
  });

  await etapa('indicacao_faturamento', async () => {
    const { regs, erro } = await todas('/relatorios/faturamentos/', { data_inicial: '01/06/2026', data_final: '30/11/2026' });
    if (erro) return { erro };
    return { total: regs.length, com_indicacao: regs.filter((r) => r.paciente_indicacao).length };
  });

  await etapa('interesses_sem_data', async () => {
    const r = await api('/relatorios/interesses/', { body: { page: 1 } });
    const r2 = await api('/relatorios/interesses/', { body: { page: 1, data_inicial: '01/01/2020', data_final: '31/12/2027', tipo_data: 'prevista' } });
    return { sem_data: r.__erro ? r : { count: r.count, campos: campos(r.data ?? []) }, prevista_2020_2027: r2.__erro ? r2 : { count: r2.count } };
  });
  await etapa('orcamentos_sem_data', async () => {
    const r = await api('/relatorios/orcamentos/', { body: { page: 1 } });
    const r2 = await api('/relatorios/orcamentos/', { body: { page: 1, data_inicial: '01/01/2020', data_final: '31/12/2027' } });
    return { sem_data: r.__erro ? r : { count: r.count, campos: campos(r.data ?? []) }, de_2020_2027: r2.__erro ? r2 : { count: r2.count } };
  });

  // Etiquetas na ficha do paciente (5 primeiros pacientes de primeira vez): só quantas e os nomes das etiquetas.
  await etapa('etiquetas', async () => {
    const out = [];
    for (const cel of amostras.slice(0, 5)) {
      const r = await api('/paciente/', { body: { celular: cel } });
      const et = r?.dados?.etiquetas ?? [];
      out.push({ qtd: et.length, campos: campos(et), nomes: et.map((e) => (typeof e === 'string' ? e : e?.nome ?? e?.descricao ?? e?.label ?? null)) });
    }
    return out;
  });

  await etapa('faturamentos_nov', async () => {
    const { regs, topo, erro } = await todas('/relatorios/faturamentos/', { data_inicial: novIni, data_final: novFim });
    if (erro) return { erro };
    return { topo, total: regs.length, campos: campos(regs), distrib: distrib(regs) };
  });

  await etapa('faturamentos_por_servico_nov', async () => {
    const { regs, topo, erro } = await todas('/relatorios/faturamentos-por-servico/', { data_inicial: novIni, data_final: novFim });
    if (erro) return { erro };
    return { topo, total: regs.length, campos: campos(regs), distrib: distrib(regs, 60) };
  });

  await etapa('ultima_atividade', async () => {
    const r = await api('/paciente/ultima-atividade-pacientes/', { body: { page: 1, dias: 0, tipo_filtro: 'agendamento' } });
    if (r.__erro) return { erro: r };
    return { count: r.count, total_pages: r.total_pages, campos: campos(r.data ?? []), cadastro_por_mes: porMes(r.data ?? [], (x) => x.data_cadastro) };
  });

  await etapa('servicos_clinica', async () => { const r = await api('/core/servicos-clinica/'); return r.__erro ? { erro: r } : { campos: campos([r]) }; });

  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/mt_sondagem`, { method: 'POST', headers: { ...SBH, Prefer: 'return=minimal' }, body: JSON.stringify({ etapa: 'gestaods-v2', resultado }) });
  if (!res.ok) throw new Error(`Supabase ${res.status}`);
  console.log('Resultado gravado no Supabase.');
}

main().catch((e) => { console.error('Falhou:', e.message); process.exit(1); });
