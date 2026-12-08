import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { renderLogin } from './screens/login.js';
import { renderList } from './screens/list.js';
import { renderEditor } from './screens/editor.js';
import { publishUiState, fetchSiteMeta, requestPublish } from './lib/publish.js';
import { nextView } from './lib/auth-view.js';
import { toast } from './lib/ui.js';
import { papelDoUsuario, telaInicial, podeEditar } from './lib/acesso.js';
import { renderFunil } from './screens/funil.js';
import { renderRelatorio } from './screens/relatorio.js';
import { renderMarketing, ABAS_MARKETING } from './screens/marketing.js';
import { renderAgenda } from './screens/agenda.js';
import { criarArmazenamento } from './lib/sessao.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storage: criarArmazenamento(localStorage, sessionStorage) },
});

const loginRoot = document.getElementById('login-root');
const appRoot = document.getElementById('app-root');

let papel = null;

// Menu em seções. Ícones: no celular a barra lateral mostra só eles (o texto some pelo CSS).
// Item com `embreve` aparece desabilitado, só para já organizar o que vem.
const NAV = [
  { secao: 'Gestão', itens: [
    { rota: 'funil', rotulo: 'Funil', titulo: 'Funil de leads', ico: '<path d="M3 4h18l-7 9v6l-4 2v-8z"/>' },
    { rota: 'agenda', rotulo: 'Agenda', titulo: 'Agenda do consultório', papeis: ['admin', 'secretaria'], ico: '<rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18M8 14h2M14 14h2M8 17h2"/>' },
    { rota: 'relatorio', rotulo: 'Relatório', titulo: 'Relatório', ico: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>' },
  ] },
  { secao: 'Marketing', itens: [
    { rota: 'analytics', rotulo: 'Analytics', titulo: 'Analytics do site', ico: '<path d="M3 3v18h18"/><path d="m7 14 4-4 3 3 5-6"/>' },
    { rota: 'googleads', rotulo: 'Google Ads', titulo: 'Google Ads', ico: '<path d="m9.5 4 7 12"/><path d="M14.5 4 7.5 16"/><circle cx="6" cy="18" r="2.5"/><path d="M3 21h18"/>' },
    { rota: 'instagram', rotulo: 'Instagram', titulo: 'Instagram', ico: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/>' },
    { rota: 'facebook', rotulo: 'Facebook', titulo: 'Facebook', ico: '<path d="M15 3h-2a4 4 0 0 0-4 4v3H7v4h2v7h4v-7h3l1-4h-4V7a1 1 0 0 1 1-1h2z"/>' },
    { rota: 'youtube', rotulo: 'YouTube', titulo: 'Canal do YouTube', ico: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3z"/>' },
  ] },
  { secao: 'Site', itens: [
    { rota: 'posts', rotulo: 'Posts', titulo: 'Posts', ico: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>' },
  ] },
  { secao: 'Atendimento', itens: [
    { rota: 'whatsapp', rotulo: 'Robô WhatsApp', embreve: true, ico: '<path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2-5.4A8.4 8.4 0 1 1 21 11.5z"/>' },
  ] },
];
const ITENS = NAV.flatMap((s) => s.itens);

function itemNav(n, ativa) {
  if (n.papeis && !n.papeis.includes(papel)) return '';   // ex.: Agenda só para admin e secretaria
  const corpo = `<span class="navitem__ico"><svg viewBox="0 0 24 24" aria-hidden="true">${n.ico}</svg></span><span>${n.rotulo}</span>`;
  if (n.embreve) return `<span class="navitem navitem--embreve" aria-disabled="true" title="Em breve">${corpo}<span class="navitem__tag">em breve</span></span>`;
  return `<a class="navitem${n.rota === ativa ? ' navitem--active' : ''}" href="#/${n.rota}" aria-label="${n.rotulo}"${n.rota === ativa ? ' aria-current="page"' : ''}>${corpo}</a>`;
}

function shell(innerTitle, ativa = 'posts') {
  appRoot.innerHTML = `
    <div class="app">
      <aside class="sidebar">
        <a class="sidebar__brand" href="#/funil">
          <img class="sidebar__mark" src="../logo/logo-header-branco.png" alt="Dr. Márcio Teixeira" />
          <img class="sidebar__icone" src="../logo/icone-branco.png" alt="" aria-hidden="true" />
        </a>
        <nav class="sidebar__nav">
          ${NAV.map((s) => `<div class="navsec"><span class="navsec__t">${s.secao}</span>${s.itens.map((n) => itemNav(n, ativa)).join('')}</div>`).join('')}
        </nav>
        <button class="navitem navitem--foot" type="button" id="logout">Sair</button>
      </aside>
      <div class="main">
        <header class="topbar">
          <h1 class="topbar__title" id="page-title">${innerTitle}</h1>
          <div class="topbar__actions"${ativa === 'posts' ? '' : ' hidden'}>
            <span class="publish__flag" id="publish-flag" hidden><span class="publish__dot"></span>Alterações não publicadas</span>
            <button class="btn btn--primary" id="publish-btn">Atualizar site</button>
          </div>
        </header>
        <main class="work" id="work"></main>
      </div>
    </div>`;
  appRoot.querySelector('#logout').addEventListener('click', async () => { await supabase.auth.signOut(); });
  initPublishControl();
  return appRoot.querySelector('#work');
}

let publishTimer = null;

async function refreshPublishControl() {
  const flag = appRoot.querySelector('#publish-flag');
  const btn = appRoot.querySelector('#publish-btn');
  if (!flag || !btn) return null;
  const meta = await fetchSiteMeta(supabase);
  const ui = publishUiState(meta);
  flag.hidden = !ui.flagVisible;
  btn.textContent = ui.btnLabel;
  btn.disabled = ui.btnDisabled;
  return meta;
}

function initPublishControl() {
  const btn = appRoot.querySelector('#publish-btn');
  btn.addEventListener('click', onPublishClick);
  refreshPublishControl();
}

async function onPublishClick() {
  try {
    await requestPublish(supabase);
    await refreshPublishControl();
    toast('Publicando o site…', 'info');
    pollPublish(Date.now());
  } catch {
    toast('Não deu para iniciar a publicação.', 'err');
  }
}

function pollPublish(startedAt) {
  clearTimeout(publishTimer);
  publishTimer = setTimeout(async () => {
    const meta = await refreshPublishControl();
    if (meta && !meta.publishing) { toast('Site atualizado.', 'ok'); return; }
    if (Date.now() - startedAt > 180000) { toast('A publicação está demorando. Confira o GitHub Actions.', 'err'); return; }
    pollPublish(startedAt);
  }, 4000);
}

async function route() {
  const hash = location.hash || telaInicial(papel);
  if (hash.startsWith('#/funil')) {
    const work = shell('Funil de leads', 'funil');
    await renderFunil(work, { supabase, papel });
    return;
  }
  if (hash.startsWith('#/agenda')) {
    if (!podeEditar(papel)) { location.hash = '#/funil'; return; }
    const work = shell('Agenda do consultório', 'agenda');
    await renderAgenda(work, { supabase, papel });
    return;
  }
  if (hash.startsWith('#/relatorio')) {
    const work = shell('Relatório', 'relatorio');
    await renderRelatorio(work, { supabase, papel });
    return;
  }
  const mkt = ITENS.find((n) => n.rota in ABAS_MARKETING && hash.startsWith(`#/${n.rota}`));
  if (mkt) {
    const work = shell(mkt.titulo, mkt.rota);
    await renderMarketing(work, { supabase, aba: mkt.rota });
    return;
  }
  const work = shell('Posts', 'posts');
  const titleEl = appRoot.querySelector('#page-title');
  if (hash.startsWith('#/editor')) {
    const id = new URLSearchParams(hash.split('?')[1] || '').get('id');
    titleEl.textContent = id ? 'Editar post' : 'Novo post';
    await renderEditor(work, { supabase, id });
  } else {
    titleEl.textContent = 'Posts';
    await renderList(work, { supabase });
  }
}

// Tela atualmente montada — guarda contra re-render em eventos benignos do Supabase.
let view = null;

function showLogin() {
  view = 'login';
  appRoot.hidden = true;
  loginRoot.hidden = false;
  renderLogin(loginRoot, {
    onLogin: async (email, password) => {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    },
  });
}

async function showApp() {
  view = 'app';
  loginRoot.hidden = true;
  appRoot.hidden = false;
  papel = await papelDoUsuario(supabase);
  if (telaInicial(papel) === 'sem-acesso') { showSemAcesso(); return; }
  route();
}

// Logado no Supabase (compartilhado com o HD360), mas fora da allowlist do painel.
function showSemAcesso() {
  view = 'sem-acesso';
  appRoot.innerHTML = `
    <div class="login"><div class="login__card">
      <img class="login__mark" src="../logo/logo-header-colorido.png" alt="Dr. Márcio Teixeira" />
      <h1 class="login__title">Sem acesso a este painel</h1>
      <p class="login__sub">Seu login existe, mas não está liberado aqui. Peça acesso ao Fabiano.</p>
      <button class="btn btn--primary" type="button" id="sair">Sair</button>
    </div></div>`;
  appRoot.querySelector('#sair').addEventListener('click', () => supabase.auth.signOut());
}

// Só troca de tela em transições reais entre logado/deslogado. Um TOKEN_REFRESHED
// ou SIGNED_IN disparado ao reabrir a aba mantém a tela (e o formulário) intactos.
function applySession(hasSession) {
  const next = nextView(view, hasSession);
  if (next === 'app') showApp();
  else if (next === 'login') showLogin();
}

window.addEventListener('hashchange', () => { if (view === 'app') route(); });

supabase.auth.onAuthStateChange((_event, session) => applySession(!!session));

const { data } = await supabase.auth.getSession();
applySession(!!data.session);
