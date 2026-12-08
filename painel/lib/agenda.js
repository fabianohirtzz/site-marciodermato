// Regras da aba Agenda (puras, testadas em test/agenda.test.js).
const FUSO = 'America/Sao_Paulo';
const fmtDia = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO });
const fmtHora = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' });
const fmtTitulo = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'long', day: '2-digit', month: 'long' });
const fmtCurto = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: 'short' });

/** Dia 'YYYY-MM-DD' no fuso de Porto Alegre. */
export const diaLocal = (iso) => fmtDia.format(new Date(iso));
export const horaLocal = (iso) => fmtHora.format(new Date(iso));

const somaDias = (dia, n) => new Date(Date.parse(dia + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Período visível: 'dia' ou 'semana' (segunda a domingo). fim é exclusivo. */
export function periodo(modo, ref) {
  if (modo === 'dia') {
    return { ini: ref, fim: somaDias(ref, 1), rotulo: fmtTitulo.format(new Date(ref + 'T12:00:00Z')) };
  }
  const dow = (new Date(ref + 'T12:00:00Z').getUTCDay() + 6) % 7;   // 0 = segunda
  const ini = somaDias(ref, -dow);
  const ult = somaDias(ini, 6);
  return { ini, fim: somaDias(ini, 7), rotulo: `${fmtCurto.format(new Date(ini + 'T12:00:00Z'))} a ${fmtCurto.format(new Date(ult + 'T12:00:00Z'))}`.replace(/\./g, '') };
}

/** Anda n dias (modo dia) ou n semanas. */
export const deslocar = (modo, ref, n) => somaDias(ref, n * (modo === 'dia' ? 1 : 7));

export const tituloDia = (dia) => {
  const t = fmtTitulo.format(new Date(dia + 'T12:00:00Z'));
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Situação do agendamento para o selo. `agora` define o que já passou. */
export function statusDe(a, agora = new Date()) {
  if (a.tipo === 'Bloqueio') return { id: 'bloqueio', rotulo: 'Bloqueio', cls: 'neutro' };
  if (a.cancelado) return { id: 'cancelado', rotulo: 'Cancelado', cls: 'ruim' };
  if (a.faltou) return { id: 'faltou', rotulo: 'Faltou', cls: 'ruim' };
  if (a.finalizado) return { id: 'atendido', rotulo: 'Atendido', cls: 'bom' };
  if (a.em_atendimento) return { id: 'em_atendimento', rotulo: 'Em atendimento', cls: 'info' };
  if (a.em_espera) return { id: 'em_espera', rotulo: 'Na sala de espera', cls: 'info' };
  if (a.confirmado) return { id: 'confirmado', rotulo: 'Confirmado', cls: 'bom' };
  if (new Date(a.inicio) < agora) return { id: 'sem_registro', rotulo: 'Sem registro', cls: 'neutro' };
  return { id: 'a_confirmar', rotulo: 'A confirmar', cls: 'alerta' };
}

/** Contadores do período (bloqueios ficam de fora). */
export function contar(ags, agora = new Date()) {
  const c = { total: 0, confirmados: 0, a_confirmar: 0, primeira_vez: 0, faltas: 0, cancelados: 0, leads: 0 };
  for (const a of ags) {
    if (a.tipo === 'Bloqueio') continue;
    const s = statusDe(a, agora).id;
    if (s === 'cancelado') { c.cancelados++; continue; }
    c.total++;
    if (s === 'confirmado' || s === 'atendido' || s === 'em_atendimento' || s === 'em_espera') c.confirmados++;
    if (s === 'a_confirmar') c.a_confirmar++;
    if (s === 'faltou') c.faltas++;
    if (a.primeiro_atendimento) c.primeira_vez++;
    if (a.lead_id) c.leads++;
  }
  return c;
}

/** Filtro rápido da lista. */
export function filtrar(ags, filtro, agora = new Date()) {
  if (filtro === 'a_confirmar') return ags.filter((a) => statusDe(a, agora).id === 'a_confirmar');
  if (filtro === 'primeira_vez') return ags.filter((a) => a.primeiro_atendimento && !a.cancelado);
  if (filtro === 'leads') return ags.filter((a) => a.lead_id);
  return ags;
}

/** [[dia, agendamentos em ordem de horário], ...] */
export function porDia(ags) {
  const m = new Map();
  for (const a of [...ags].sort((x, y) => (x.inicio < y.inicio ? -1 : 1))) {
    const d = diaLocal(a.inicio);
    m.set(d, [...(m.get(d) ?? []), a]);
  }
  return [...m];
}

/** "agora mesmo", "há 5 min", "há 2 h", "há 3 dias". */
export function haQuanto(iso, agora = new Date()) {
  if (!iso) return 'nunca';
  const min = Math.floor((agora - new Date(iso)) / 60000);
  if (min < 1) return 'agora mesmo';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `há ${h} h` : `há ${Math.floor(h / 24)} dia${h >= 48 ? 's' : ''}`;
}

/** Link do WhatsApp para o celular já normalizado (55 + DDD + número). */
export const linkWhats = (cel) => (cel && /^55\d{10,11}$/.test(cel) ? `https://wa.me/${cel}` : null);
