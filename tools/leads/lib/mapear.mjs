// Mapeia as linhas da planilha "DADOS Dr.Marcio" (aba 2026 e aba INVESTIMENTO)
// para mt_leads e mt_investimento. Regras no spec §8 e no plano, Task 4.
import { normalizarTelefone } from '../../../painel/lib/funil.js';

const MESES = { JANEIRO: 1, FEVEREIRO: 2, 'MARÇO': 3, MARCO: 3, ABRIL: 4, MAIO: 5, JUNHO: 6, JULHO: 7,
  AGOSTO: 8, SETEMBRO: 9, OUTUBRO: 10, NOVEMBRO: 11, DEZEMBRO: 12 };

const NOTA_DATA = '[importado: data da consulta aproximada pela data do contato]';

/** 'R$ 16.226,00' → 16226 · '3,00' → 3 · '' → null */
export function paraBRL(txt) {
  const s = String(txt ?? '').replace(/R\$\s*/i, '').replace(/\s/g, '');
  if (!s || !/\d/.test(s)) return null;
  const n = Number(s.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** '15/7/2026' → '2026-07-15' · texto sem data → null */
export function paraData(txt) {
  const m = String(txt ?? '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
}

const inteiro = (txt) => {
  const n = parseInt(String(txt ?? '').replace(/\./g, ''), 10);
  return Number.isFinite(n) ? n : null;
};

const semAcento = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

function etapaDe({ vendido, contato, agendamento, compareceu, obs }) {
  if (vendido > 0) return { etapa: 'fechou' };
  if (compareceu === 1) return { etapa: 'compareceu' };
  if (agendamento >= 1 && compareceu === 0) return { etapa: 'faltou' };
  if (/conv[êe]nio|unimed|\bplano\b/i.test(obs)) return { etapa: 'perdido', motivo_perda: 'queria_convenio' };
  if (/n[ãa]o (respond|retorn)/i.test(obs)) return { etapa: 'perdido', motivo_perda: 'nao_respondeu' };
  if (agendamento >= 1) return { etapa: 'agendado' };
  if (contato >= 1) return { etapa: 'em_conversa' };
  return { etapa: 'novo' };
}

export function mapearLinha(c) {
  const data = paraData(c['Data']);
  const nome = String(c['Nome'] ?? '').trim();
  if (!data || !nome) return null;
  // Marcadores da planilha ("SITE NOVO/AJUSTE NA CAMPANHA"): tudo maiúsculo, sem telefone nem contato.
  if (nome === nome.toUpperCase() && !/[a-zà-ú]/.test(nome) && !c['Telefone'] && !c['Contato']) return null;

  const telefone = normalizarTelefone(c['Telefone']);
  const obs = [c['OBS.'], c['Objeções de fechamentos']].map((s) => String(s ?? '').trim()).filter(Boolean).join(' · ');
  const vendido = paraBRL(c['Valor Vendido']) ?? 0;
  const contato = inteiro(c['Contato']) ?? 0;
  const agendamento = inteiro(c['Agendamento']) ?? 0;
  const compareceu = inteiro(c['Compareceu na Consulta']);
  const { etapa, motivo_perda = null } = etapaDe({ vendido, contato, agendamento, compareceu, obs });

  const agendou = ['agendado', 'compareceu', 'faltou', 'fechou'].includes(etapa) || agendamento >= 1;
  const anuncio = String(c['Tipo de anúncio'] ?? '');
  const gclid = anuncio.match(/gclid=([\w-]+)/i);
  const particular = { SIM: true, 'NÃO': false, NAO: false }[String(c['Consulta particular?'] ?? '').trim().toUpperCase()];

  return {
    criado_em: `${data}T12:00:00-03:00`,
    atualizado_em: `${data}T12:00:00-03:00`, // dias parado contam desde o contato, não desde a importação
    nome,
    telefone,
    cidade: String(c['Cidade'] ?? '').trim() || null,
    motivo: String(c['Motivo do contato'] ?? '').trim() || null,
    origem: gclid ? 'google_ads' : 'outro',
    rastreio: gclid ? { gclid: gclid[1] } : {},
    particular: particular ?? null,
    etapa,
    motivo_perda,
    data_consulta: agendou ? data : null,
    compareceu: etapa === 'fechou' || compareceu === 1 ? true : compareceu === 0 ? false : null,
    valor_consulta: paraBRL(c['Valor da Consulta']),
    valor_orcado: paraBRL(c['Plano de tratamento orçado']),
    valor_vendido: vendido > 0 ? vendido : null,
    procedimentos: String(c['Procedimento Contratado'] ?? '').trim() || null,
    obs: [obs, agendou ? NOTA_DATA : ''].filter(Boolean).join('\n') || null,
    registro: 'planilha',
    chave_import: `${data}|${telefone || semAcento(nome.toLowerCase())}`,
  };
}

export function mapearInvestimento(c) {
  const m = String(c['Mês'] ?? '').match(/([A-ZÇ]+)\s*-\s*(\d{4})/i);
  const valor = paraBRL(c['Investimento']);
  if (!m || valor === null) return null;
  const mes = MESES[m[1].toUpperCase()];
  if (!mes) return null;
  return {
    mes: `${m[2]}-${String(mes).padStart(2, '0')}-01`,
    canal: 'google_ads',
    valor,
    cliques: inteiro(c['Cliques']),
    meta: paraBRL(c['Meta de investimento']),
  };
}

const lit = (v) => {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (typeof v === 'object') return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  return `'${String(v).replace(/'/g, "''")}'`;
};

const COLS_LEAD = ['criado_em', 'atualizado_em', 'nome', 'telefone', 'cidade', 'motivo', 'origem', 'rastreio', 'particular', 'etapa',
  'motivo_perda', 'data_consulta', 'compareceu', 'valor_consulta', 'valor_orcado', 'valor_vendido', 'procedimentos',
  'obs', 'registro', 'chave_import'];
const COLS_INV = ['mes', 'canal', 'valor', 'cliques', 'meta'];

/** SQL idempotente (upsert) para aplicar no Supabase. */
export function gerarSql(leads, investimentos) {
  const partes = ['begin;'];
  if (leads.length) {
    const upd = COLS_LEAD.filter((c) => !['registro', 'chave_import', 'atualizado_em'].includes(c)).map((c) => `${c} = excluded.${c}`).join(', ');
    partes.push(`insert into public.mt_leads (${COLS_LEAD.join(', ')}) values\n` +
      leads.map((l) => `(${COLS_LEAD.map((c) => lit(l[c])).join(', ')})`).join(',\n') +
      `\non conflict (registro, chave_import) do update set ${upd};`);
  }
  if (investimentos.length) {
    partes.push(`insert into public.mt_investimento (${COLS_INV.join(', ')}) values\n` +
      investimentos.map((i) => `(${COLS_INV.map((c) => lit(i[c])).join(', ')})`).join(',\n') +
      `\non conflict (mes, canal) do update set valor = excluded.valor, cliques = excluded.cliques, meta = excluded.meta;`);
  }
  partes.push('commit;');
  return partes.join('\n\n') + '\n';
}
