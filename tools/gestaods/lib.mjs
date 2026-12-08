// Gestão DS → mt_agenda e o avanço automático dos leads no funil.
// Funções puras (testadas em tools/test/gestaods.test.mjs). Nada aqui pode
// imprimir dados de paciente: o repositório e os logs do Actions são públicos.

/** "16/07/2026 15:45" (fuso da clínica, -03:00) → ISO com offset. */
export function dataBr(txt, gmt = '-03:00') {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})/.exec(String(txt ?? '').trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00${gmt}` : null;
}

/** Só dígitos, com DDI 55 (mesma regra do painel). */
export function normalizarTelefone(txt) {
  const d = String(txt ?? '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) return '55' + d;
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) return d;
  return null;
}

/** Chave de comparação: DDD + 8 últimos dígitos (ignora o 9 extra do celular). */
export function chaveTelefone(txt) {
  const n = normalizarTelefone(txt);
  return n ? n.slice(2, 4) + n.slice(-8) : null;
}

const txt = (v) => (v === null || v === undefined || v === '' ? null : String(v));

/** Item da listagem da API → linha de mt_agenda. */
export function linhaAgenda(a, gmt = '-03:00') {
  const p = a.paciente ?? {};
  return {
    hash: String(a.hash_agendamento),
    inicio: dataBr(a.data_agendamento, gmt),
    fim: dataBr(a.data_fim_agendamento, gmt),
    tipo: txt(a.tipo_agendamento),
    tipo_consulta: txt(a.tipo_consulta),
    convenio: txt(a.convenio),
    medico: txt(a.medico?.nome),
    paciente_nome: txt(p.nome),
    paciente_apelido: txt(p.apelido),
    paciente_celular: normalizarTelefone(p.celular) ?? normalizarTelefone(p.telefone),
    primeiro_atendimento: !!a.primeiro_atendimento,
    confirmado: !!a.confirmado,
    cancelado: !!a.cancelado,
    faltou: !!a.faltou,
    finalizado: !!a.finalizado,
    em_atendimento: !!a.em_atendimento,
    em_espera: !!a.em_espera,
    cancelado_justificativa: txt(a.cancelado_justificativa),
    servicos: Array.isArray(a.tipo_servicos) ? a.tipo_servicos : [],
    obs: txt(a.obs),
    cadastrado_por: txt(a.cadastrado_por?.nome),
    telemedicina: !!a.tele_medicina,
    pagamento: a.pagamento ?? null,
  };
}

// Até onde a agenda pode levar o lead. Nunca volta etapa, nunca mexe em fechou/perdido.
const PODE_AVANCAR = {
  agendado: new Set(['novo', 'em_conversa']),
  faltou: new Set(['novo', 'em_conversa', 'agendado']),
  compareceu: new Set(['novo', 'em_conversa', 'agendado', 'faltou']),
};

/** Só leads que entraram pelo funil (não os importados da planilha) e dentro da janela da agenda. */
export function leadAutomatico(lead, iniIso) {
  return lead.registro !== 'planilha' && String(lead.criado_em).slice(0, 10) >= iniIso;
}

/**
 * Para um lead e os agendamentos do mesmo telefone, devolve o patch do funil (ou null)
 * e o hash do agendamento que o explica. Conta só agendamentos a partir do dia do lead.
 */
export function avancoDoLead(lead, agendamentos) {
  const desde = String(lead.criado_em).slice(0, 10);
  // Já tinha horário antes de virar lead: é paciente antigo, o funil não mexe.
  if (agendamentos.some((a) => a.tipo !== 'Bloqueio' && a.inicio && a.inicio.slice(0, 10) < desde)) return null;
  const validos = agendamentos
    .filter((a) => a.tipo !== 'Bloqueio' && a.inicio && a.inicio.slice(0, 10) >= desde && !a.cancelado)
    .sort((x, y) => (x.inicio < y.inicio ? -1 : 1));
  if (!validos.length) return null;
  const atendido = validos.find((a) => a.finalizado);
  const faltou = validos.filter((a) => a.faltou).at(-1);
  const futuro = validos.find((a) => !a.finalizado && !a.faltou);
  const dia = (a) => a.inicio.slice(0, 10);

  if (atendido && PODE_AVANCAR.compareceu.has(lead.etapa)) {
    return { hash: atendido.hash, patch: { etapa: 'compareceu', compareceu: true, data_consulta: dia(atendido) } };
  }
  // Remarcou depois de faltar: volta a contar como agendado.
  if (futuro && (PODE_AVANCAR.agendado.has(lead.etapa) || lead.etapa === 'faltou')) {
    return { hash: futuro.hash, patch: { etapa: 'agendado', data_consulta: dia(futuro) } };
  }
  if (futuro && lead.etapa === 'agendado' && lead.data_consulta !== dia(futuro)) {
    return { hash: futuro.hash, patch: { data_consulta: dia(futuro) } };   // reagendou
  }
  if (!futuro && faltou && PODE_AVANCAR.faltou.has(lead.etapa)) {
    return { hash: faltou.hash, patch: { etapa: 'faltou', compareceu: false, data_consulta: dia(faltou) } };
  }
  const ligado = atendido ?? futuro ?? faltou;
  return ligado ? { hash: ligado.hash, patch: null } : null;
}

/** Janela da sincronização: de `antes` dias atrás até `depois` dias à frente, em dd/mm/aaaa. */
export function janela(hoje = new Date(), antes = 30, depois = 60) {
  const br = (d) => d.toISOString().slice(0, 10).split('-').reverse().join('/');
  const iso = (d) => d.toISOString().slice(0, 10);
  const ini = new Date(hoje.getTime() - antes * 864e5), fim = new Date(hoje.getTime() + depois * 864e5);
  return { ini: br(ini), fim: br(fim), iniIso: iso(ini), fimIso: iso(fim) };
}
