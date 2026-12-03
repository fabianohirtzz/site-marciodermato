import { preferenciasLogin, salvarPreferencias } from '../lib/sessao.js';

export function renderLogin(root, { onLogin }) {
  const pref = preferenciasLogin(localStorage);
  root.innerHTML = `
    <main class="login">
      <div class="login__blob" aria-hidden="true"></div>
      <form class="login__card" id="login-form" method="post" action="#">
        <img class="login__mark" src="../logo/logo-header-colorido.png" alt="Dr. Márcio Teixeira" />
        <h1 class="login__title">Painel Administrativo</h1>
        <p class="login__sub">Entre com seu e-mail e senha.</p>
        <div class="field">
          <label class="field__label" for="email">E-mail</label>
          <input class="input" id="email" name="email" type="email" autocomplete="username" required />
        </div>
        <div class="field">
          <label class="field__label" for="pw">Senha</label>
          <input class="input" id="pw" name="password" type="password" autocomplete="current-password" required />
        </div>
        <label class="login__check"><input type="checkbox" id="lembrar-email"> Salvar meu e-mail</label>
        <label class="login__check"><input type="checkbox" id="manter"> Manter conectado</label>
        <button class="btn btn--primary login__submit" type="submit">Entrar</button>
        <p class="login__err" id="login-err" role="alert" hidden>E-mail ou senha incorretos.</p>
      </form>
    </main>`;

  const form = root.querySelector('#login-form');
  const err = root.querySelector('#login-err');
  const campoEmail = form.querySelector('#email');
  campoEmail.value = pref.email;
  form.querySelector('#lembrar-email').checked = Boolean(pref.email);
  form.querySelector('#manter').checked = pref.manter;
  (pref.email ? form.querySelector('#pw') : campoEmail).focus();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    const email = campoEmail.value.trim();
    const password = form.querySelector('#pw').value;
    // Antes do login: o armazenamento da sessão lê "manter" na hora de gravar.
    salvarPreferencias(localStorage, {
      manter: form.querySelector('#manter').checked,
      lembrarEmail: form.querySelector('#lembrar-email').checked,
      email,
    });
    const btn = form.querySelector('button');
    btn.disabled = true;
    try { await onLogin(email, password); }
    catch (e2) { err.hidden = false; }
    finally { btn.disabled = false; }
  });
}
