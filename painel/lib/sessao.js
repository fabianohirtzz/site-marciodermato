// Onde a sessão do Supabase fica guardada, conforme "Manter conectado".
// Marcado: localStorage (continua logado depois de fechar o navegador).
// Desmarcado: sessionStorage (sai ao fechar o navegador).
// O e-mail lembrado é só conveniência; a senha fica com o gerenciador do navegador.

const CHAVE_MANTER = 'mt_painel_manter';
const CHAVE_EMAIL = 'mt_painel_email';

export function criarArmazenamento(local, sessao) {
  const manter = () => local.getItem(CHAVE_MANTER) !== '0';
  return {
    getItem: (k) => local.getItem(k) ?? sessao.getItem(k),
    setItem: (k, v) => {
      if (manter()) { local.setItem(k, v); sessao.removeItem(k); }
      else { sessao.setItem(k, v); local.removeItem(k); }
    },
    removeItem: (k) => { local.removeItem(k); sessao.removeItem(k); },
  };
}

export function preferenciasLogin(local) {
  return { manter: local.getItem(CHAVE_MANTER) !== '0', email: local.getItem(CHAVE_EMAIL) ?? '' };
}

export function salvarPreferencias(local, { manter, lembrarEmail, email }) {
  local.setItem(CHAVE_MANTER, manter ? '1' : '0');
  if (lembrarEmail && email) local.setItem(CHAVE_EMAIL, email);
  else local.removeItem(CHAVE_EMAIL);
}
