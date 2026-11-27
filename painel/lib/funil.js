// Regras do funil de leads. Puro (sem DOM, sem Supabase): usado pelo kanban,
// pelo importador da planilha e pela porta de entrada de leads.

// Colunas do kanban, na ordem. "faltou" não é coluna: aparece como selo em Agendado.
export const ETAPAS = [
  { id: 'novo', rotulo: 'Novo' },
  { id: 'em_conversa', rotulo: 'Em conversa' },
  { id: 'agendado', rotulo: 'Agendado' },
  { id: 'compareceu', rotulo: 'Compareceu' },
  { id: 'fechou', rotulo: 'Fechou' },
  { id: 'perdido', rotulo: 'Perdido' },
];

const TODAS_ETAPAS = new Set([...ETAPAS.map((e) => e.id), 'faltou']);

export const ORIGENS = [
  { id: 'google_ads', rotulo: 'Google Ads' },
  { id: 'youtube', rotulo: 'YouTube' },
  { id: 'instagram', rotulo: 'Instagram' },
  { id: 'organico', rotulo: 'Google orgânico' },
  { id: 'chatgpt', rotulo: 'ChatGPT e IAs' },
  { id: 'indicacao', rotulo: 'Indicação' },
  { id: 'outro', rotulo: 'Outro' },
];

export const MOTIVOS_PERDA = [
  { id: 'nao_respondeu', rotulo: 'Não respondeu' },
  { id: 'achou_caro', rotulo: 'Achou caro' },
  { id: 'queria_convenio', rotulo: 'Queria convênio' },
  { id: 'sem_agenda', rotulo: 'Sem agenda' },
  { id: 'ja_paciente', rotulo: 'Já é paciente' },
  { id: 'fora_da_regiao', rotulo: 'Fora da região' },
  { id: 'outro', rotulo: 'Outro' },
];

const MOTIVOS = new Set(MOTIVOS_PERDA.map((m) => m.id));

/** Só dígitos, com DDI 55. Fixo (10) ou celular (11) sem DDI ganha o 55. */
export function normalizarTelefone(txt) {
  const d = String(txt ?? '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) return '55' + d;
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d;
  return null;
}

/**
 * Valida a ida de um lead para outra etapa e devolve o patch a gravar.
 * Agendado pede data; Fechou pede valor > 0; Perdido pede motivo da lista.
 */
export function aplicarTransicao(lead, para, extras = {}) {
  if (!TODAS_ETAPAS.has(para)) return { ok: false, falta: 'etapa_invalida' };
  const patch = { etapa: para };
  if (para === 'agendado') {
    if (!extras.data_consulta) return { ok: false, falta: 'data_consulta' };
    patch.data_consulta = extras.data_consulta;
  } else if (para === 'fechou') {
    if (!(Number(extras.valor_vendido) > 0)) return { ok: false, falta: 'valor_vendido' };
    patch.valor_vendido = Number(extras.valor_vendido);
    if (extras.procedimentos) patch.procedimentos = extras.procedimentos;
    patch.compareceu = true;
  } else if (para === 'perdido') {
    if (!MOTIVOS.has(extras.motivo_perda)) return { ok: false, falta: 'motivo_perda' };
    patch.motivo_perda = extras.motivo_perda;
  } else if (para === 'compareceu') {
    patch.compareceu = true;
  } else if (para === 'faltou') {
    patch.compareceu = false;
  }
  return { ok: true, patch };
}

/** Dias inteiros desde a última mudança de etapa. */
export function diasNaEtapa(lead, hoje = new Date()) {
  const desde = new Date(lead.atualizado_em).getTime();
  return Math.max(0, Math.floor((hoje.getTime() - desde) / 86400000));
}
