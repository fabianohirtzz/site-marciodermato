// Teste de conexão com a API v2 do Gestão DS: só leitura.
// O repositório é PÚBLICO e o log do Actions também: aqui só saem códigos de status,
// contagens e NOMES DE CAMPOS. Nunca imprimir valores de paciente (nome, telefone, CPF).
const BASE = 'https://devapi.gestaods.com.br/api/v2';
const token = process.env.GESTAODS_API_KEY;
if (!token) { console.error('Falta GESTAODS_API_KEY.'); process.exit(1); }

async function get(caminho, params = {}) {
  const url = `${BASE}${caminho}?${new URLSearchParams(params)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  let j = null;
  try { j = await res.json(); } catch {}
  return { http: res.status, j };
}

/** Estrutura do objeto (chaves e tipos), sem valores. */
function forma(v, nivel = 0) {
  if (Array.isArray(v)) return v.length ? [forma(v[0], nivel + 1)] : [];
  if (v && typeof v === 'object') {
    if (nivel > 3) return '{…}';
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, forma(x, nivel + 1)]));
  }
  return v === null ? 'null' : typeof v;
}

const iso = (d) => d.toISOString().slice(0, 10);
const br = (d) => iso(d).split('-').reverse().join('/');
const hoje = new Date();
const ini = new Date(hoje.getTime() - 7 * 864e5), fim = new Date(hoje.getTime() + 14 * 864e5);

const fuso = await get('/core/fuso-horario/');
console.log('fuso-horario:', fuso.http, fuso.j?.timezone?.gmt ?? fuso.j?.detail ?? '');

const med = await get('/core/medicos/');
console.log('medicos:', med.http, 'qtd', Array.isArray(med.j?.data) ? med.j.data.length : '?', 'campos', JSON.stringify(forma(med.j?.data?.[0] ?? null)));

const serv = await get('/core/servicos-clinica/');
console.log('servicos:', serv.http, 'qtd', Array.isArray(serv.j?.data) ? serv.j.data.length : '?', 'campos', JSON.stringify(forma(serv.j?.data?.[0] ?? null)));

for (const [rot, fmt] of [['dd/mm/aaaa', br], ['aaaa-mm-dd', iso]]) {
  const r = await get('/agendamento/listagem/', { data_inicial: fmt(ini), data_final: fmt(fim) });
  console.log(`listagem (${rot}):`, r.http, 'count', r.j?.count ?? '-', 'paginas', r.j?.total_pages ?? '-',
    r.http >= 400 ? `msg: ${String(r.j?.message ?? r.j?.detail ?? '').slice(0, 160)}` : '');
  if (r.http < 400 && Array.isArray(r.j?.data)) {
    console.log('  campos do agendamento:', JSON.stringify(forma(r.j.data[0] ?? null)));
    const tipos = {};
    for (const a of r.j.data) { const t = a.tipo_agendamento ?? a.status ?? '?'; tipos[t] = (tipos[t] || 0) + 1; }
    console.log('  por tipo/status (página 1):', JSON.stringify(tipos));
    break;
  }
}
