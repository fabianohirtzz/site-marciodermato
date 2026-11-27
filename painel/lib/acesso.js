// Quem pode usar o painel. O Auth do Supabase é compartilhado com o HD360:
// estar logado não basta, o usuário precisa estar em mt_painel_usuarios.
import { USUARIOS_TABLE } from '../config.js';

/** Papel do usuário logado, ou null se ele não está na allowlist. */
export async function papelDoUsuario(supabase) {
  const { data: u } = await supabase.auth.getUser();
  const id = u?.user?.id;
  if (!id) return null;
  const { data, error } = await supabase.from(USUARIOS_TABLE).select('papel').eq('user_id', id).maybeSingle();
  if (error || !data) return null;
  return data.papel;
}

export function telaInicial(papel) {
  return papel ? '#/funil' : 'sem-acesso';
}

export function podeEditar(papel) {
  return papel === 'admin' || papel === 'secretaria';
}
