// Aplicativo GitHub: a conta fica sempre no alto; embaixo, este projeto ou todos os seus repositórios.
import { $, h, call, attempt, toast, modal, menu, confirmBox, base, project } from './ui.js';
import { setBadge } from './janelas.js';
import { openDiff } from './editor.js';
import { runGit } from './terms.js';

const unchecked = new Set();
let message = '', busy = false;
let me, signing = false, tab = 'projeto', repos = null, reposError = '', filter = '', info = null, infoKey = '', fetched = 0, root = null;
const WORD = { M: 'mudou', A: 'novo', D: 'apagado', R: 'renomeado', '?': 'novo', U: 'conflito', T: 'mudou' };
const listeners = [];
// undefined: ainda conferindo; null: sem conta.
export const onAccount = fn => { listeners.push(fn); fn(me); };
const setMe = v => { me = v; listeners.forEach(f => f(me)); drawAccount(); drawTabs(); };

const top = h('div', { class: 'gh-conta' }), tabs = h('div', { class: 'gh-abas', role: 'tablist' }), body = h('div', { class: 'gh-corpo' });
$('#git').replaceChildren(top, tabs, body);

// ---------- conta ----------
function drawAccount() {
  if (signing) {
    top.replaceChildren(h('p', {}, h('b', {}, 'Termine no navegador'), h('small', {}, 'Autorize na página do GitHub que abriu. O zzz continua sozinho.')), h('button', { onclick: () => call('gh:cancel') }, 'Cancelar'));
  } else if (me) {
    top.replaceChildren(me.avatar ? h('img', { src: me.avatar, alt: '' }) : '', h('p', {}, h('b', {}, me.name), h('small', {}, `@${me.login}`)),
      h('button', { 'aria-label': 'Opções da conta', title: 'Opções da conta', onclick: e => { const r = e.currentTarget.getBoundingClientRect(); menu(r.right - 180, r.bottom + 4, [
        { label: 'Ver meu perfil', run: attempt(() => call('gh:open', me.url)) }, { label: 'Trocar de conta', run: attempt(async () => { if (await leave()) await signIn(); }) }, { label: 'Sair do GitHub', kind: 'perigo', run: attempt(leave) }]); } }, 'Conta'));
  } else {
    top.replaceChildren(h('p', {}, h('b', {}, me === undefined ? 'Procurando sua conta' : 'Ligue seu GitHub'), h('small', {}, me === undefined ? '' : 'Seus repositórios aparecem aqui, inclusive os privados.')),
      me === null ? h('button', { class: 'forte', onclick: signIn }, 'Entrar no GitHub') : '');
  }
}
const signIn = attempt(async () => {
  if (signing) return;
  signing = true; drawAccount();
  try { const m = await call('gh:login'); repos = null; infoKey = ''; signing = false; setMe(m); tab = 'repos'; toast(`GitHub ligado: ${m.login}`); await refreshGit(); } finally { signing = false; drawAccount(); }
});
async function leave() {
  if (!(await confirmBox('Sair do GitHub?', 'O Windows esquece a autorização. O Git deste PC também vai pedir login de novo para enviar e puxar.', [{ id: 1, label: 'Sair do GitHub', kind: 'perigo' }]))) return false;
  await call('gh:logout');
  repos = null; info = null; infoKey = ''; tab = 'projeto';
  setMe(null); refreshGit();
  return true;
}
export const loadAccount = async () => { try { setMe(await call('gh:account')); } catch (e) { setMe(null); if (!/não está instalado/.test(e.message)) toast(e.message, 'erro'); } if (me) refreshGit(); };

function drawTabs() {
  tabs.hidden = !me;
  const t = (id, label) => h('button', { role: 'tab', 'aria-selected': String(tab === id), onclick: () => { tab = id; drawTabs(); refreshGit(); } }, label);
  tabs.replaceChildren(t('projeto', 'Este projeto'), t('repos', 'Meus repositórios'));
}

// ---------- meus repositórios ----------
const ago = iso => { const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5); return d < 1 ? 'mexido hoje' : d < 2 ? 'mexido ontem' : d < 60 ? `mexido há ${d} dias` : `mexido há ${Math.floor(d / 30)} meses`; };
const lock = r => h('span', { class: `gh-selo ${r.private ? 'privado' : ''}` }, r.private ? 'Privado' : 'Público');
async function drawRepos(force) {
  if (body.dataset.aba === 'repos' && !force) return;
  body.dataset.aba = 'repos';
  const list = h('div', { class: 'gh-lista' });
  const paint = () => {
    const q = filter.trim().toLowerCase(), hits = (repos || []).filter(r => !q || `${r.full} ${r.about}`.toLowerCase().includes(q));
    list.replaceChildren(...(reposError ? [h('p', { class: 'nota' }, reposError)] : !repos ? [h('p', { class: 'nota' }, 'Buscando seus repositórios.')] : !hits.length ? [h('p', { class: 'nota' }, q ? 'Nenhum repositório com esse nome.' : 'Sua conta ainda não tem repositórios.')]
      : hits.map(r => h('div', { class: 'gh-repo' }, h('div', {}, h('p', {}, h('button', { class: 'link', title: 'Ver no site do GitHub', onclick: attempt(() => call('gh:open', r.url)) }, r.owner === me?.login ? r.name : r.full), lock(r)), r.about && h('p', { class: 'sobre' }, r.about), h('small', {}, [r.lang, ago(r.pushed)].filter(Boolean).join(', '))),
        r.here?.toLowerCase() === project.root?.toLowerCase() ? h('span', { class: 'aqui' }, 'Aberto agora')
          : r.here ? h('button', { onclick: () => dispatchEvent(new CustomEvent('abrir-projeto', { detail: r.here })) }, 'Abrir') : h('button', { class: 'forte', onclick: () => clone(r.clone) }, 'Baixar')))));
  };
  body.replaceChildren(h('div', { class: 'gh-busca' }, h('input', { value: filter, placeholder: 'Procurar repositório', 'aria-label': 'Procurar repositório', oninput: e => { filter = e.target.value; paint(); } }),
    h('button', { onclick: () => { repos = null; drawRepos(true); } }, 'Atualizar')), list);
  paint();
  if (repos) return;
  reposError = '';
  try { repos = await call('gh:repos'); } catch (e) { reposError = e.message; if (/venceu/.test(e.message)) setMe(null); }
  paint();
}

// ---------- este projeto ----------
const syncText = s => (!s.upstream ? 'Ainda não enviado' : [s.ahead ? `${s.ahead} para enviar` : '', s.behind ? `${s.behind} para puxar` : ''].filter(Boolean).join(', ') || 'Em dia com o GitHub');

const broadCard = () => h('div', { class: 'gh-cartao' }, h('b', {}, `"${project.name}" não é a pasta de um projeto só`), h('small', {}, 'Ela guarda muitos outros arquivos seus, e publicar mandaria tudo para o GitHub. Por isso o zzz bloqueia aqui.'),
  h('button', { class: 'forte', onclick: () => dispatchEvent(new Event('escolher-projeto')) }, 'Abrir a pasta do jogo'));

function repoCard(s) {
  if (!s.remote && s.broad) return broadCard();
  if (!s.remote) {
    return h('div', { class: 'gh-cartao' }, h('b', {}, 'Este projeto ainda não está no GitHub'), me ? h('button', { class: 'forte', onclick: publish }, 'Publicar no GitHub') : h('small', {}, 'Entre na sua conta para publicar com um clique.'));
  }
  if (!s.github) return h('div', { class: 'gh-cartao' }, h('b', {}, s.url.split(/[\\/:]/).pop()), h('small', {}, `Este projeto usa outro servidor: ${s.url}`));
  const i = infoKey === s.github ? info : null;
  return h('div', { class: 'gh-cartao' }, h('p', {}, h('b', {}, s.github), i?.full && lock(i)), i?.about ? h('small', {}, i.about) : i?.error ? h('small', { class: 'falhou' }, i.error) : '',
    h('button', { onclick: attempt(() => call('gh:open', `https://github.com/${s.github}`)) }, 'Abrir no GitHub'));
}
async function lookUp(s) {
  if (!me || !s.github || infoKey === s.github) return;
  infoKey = s.github; info = null;
  try { info = await call('gh:repo'); } catch (e) { info = { error: e.message }; }
  if (tab === 'projeto') refreshGit();
}
// Pergunta ao GitHub se há novidade, no máximo uma vez por minuto.
async function checkNews(s) {
  if (!me || !s.github || Date.now() - fetched < 60000) return;
  fetched = Date.now();
  if (await call('git:fetch')) refreshGit();
}

let drawing = 0;
export async function refreshGit() {
  if (!project.root) return;
  if (root !== project.root) { root = project.root; info = null; infoKey = ''; fetched = 0; message = ''; unchecked.clear(); if (repos) { repos = null; } delete body.dataset.aba; }
  const turn = ++drawing;
  drawTabs();
  let s;
  try { s = await call('git:status'); } catch (e) { if (turn === drawing) { delete body.dataset.aba; body.replaceChildren(h('p', { class: 'nota' }, e.message)); } return; }
  if (turn !== drawing) return;
  setBadge('git', s.files?.length || '');
  if (me && tab === 'repos') return drawRepos();
  body.dataset.aba = 'projeto';
  if (s.missing) return body.replaceChildren(h('p', { class: 'nota' }, 'O Git não está instalado neste PC. Instale com winget install Git.Git e abra o zzz de novo.'));
  if (!s.repo && s.broad) return body.replaceChildren(broadCard());
  if (!s.repo) {
    return body.replaceChildren(h('p', { class: 'nota' }, 'Este projeto ainda não usa Git, que guarda o histórico e conversa com o GitHub.'),
      h('div', { class: 'coluna' }, h('button', { class: 'forte', onclick: attempt(async () => { await call('git:init'); refreshGit(); }) }, 'Começar a usar Git aqui'), h('button', { onclick: () => clone() }, 'Clonar por endereço')));
  }
  const field = h('textarea', { rows: 2, placeholder: 'O que mudou?', 'aria-label': 'Mensagem do commit', oninput: e => { message = e.target.value; } });
  field.value = message;
  const old = document.activeElement?.getAttribute('aria-label') === 'Mensagem do commit' ? document.activeElement : null, caret = old && [old.selectionStart, old.selectionEnd];
  body.replaceChildren(repoCard(s),
    h('div', { class: 'ramo' }, h('span', {}, 'Ramo ', h('strong', {}, s.branch)), h('span', {}, s.remote ? syncText(s) : '')),
    s.remote ? h('div', { class: 'fila' }, h('button', { class: s.behind ? 'forte' : '', disabled: !s.upstream, onclick: () => remote('pull', 'Puxar') }, s.behind ? `Puxar (${s.behind})` : 'Puxar'), h('button', { class: s.ahead || !s.upstream ? 'forte' : '', onclick: () => remote('push', 'Enviar') }, s.ahead ? `Enviar (${s.ahead})` : 'Enviar')) : '',
    h('div', { class: 'lista-git' }, s.files.length ? s.files.map(f => {
      const c = f.code.replace(/\./g, '')[0], full = `${project.root}\\${f.path.replace(/\//g, '\\')}`;
      return h('div', { class: 'item-git' }, h('input', { type: 'checkbox', checked: !unchecked.has(f.path), 'aria-label': `Incluir ${f.path}`, onchange: e => { if (e.target.checked) unchecked.delete(f.path); else unchecked.add(f.path); } }),
        h('button', { title: f.path, onclick: attempt(() => openDiff(full, `${base(f.path)} (Git)`, () => call('git:diff', full))) }, base(f.path)), h('span', { class: `marca m-${c}` }, WORD[c] || c));
    }) : h('p', { class: 'nota' }, 'Nada mudou desde o último commit.')),
    s.files.length ? h('form', { class: 'coluna', onsubmit: e => { e.preventDefault(); commit(s); } }, field, h('button', { class: 'forte' }, 'Fazer commit')) : '');
  if (caret) { field.focus(); field.setSelectionRange(...caret); }
  lookUp(s); checkNews(s);
}

const commit = attempt(async s => {
  if (busy) return;
  busy = true;
  try {
    const files = s.files.filter(f => !unchecked.has(f.path)).flatMap(f => (f.from ? [f.path, f.from] : [f.path]));
    try { await call('git:commit', files, message); } catch (e) {
      if (!/tell me who you are|user\.email|empty ident/i.test(e.message)) throw e;
      if (!(await identity())) return;
      await call('git:commit', files, message);
    }
    message = '';
    toast(s.remote ? 'Commit feito. Use Enviar para mandar ao GitHub.' : 'Commit feito.');
  } finally { busy = false; refreshGit(); }
});

const identity = () => modal(close => {
  const n = h('input', { required: true, autofocus: true, value: me?.name || '' }), m = h('input', { type: 'email', required: true, value: me?.email || '' });
  return h('form', { onsubmit: attempt(async e => { e.preventDefault(); await call('git:identity', n.value, m.value); close(true); }) }, h('h3', {}, 'Quem está fazendo o commit?'),
    h('p', {}, me ? 'Preenchi com a sua conta. O e-mail é o do próprio GitHub que esconde o seu verdadeiro.' : 'O Git grava esse nome e e-mail em cada commit deste projeto. Em repositório público, qualquer pessoa pode ver.'), h('label', {}, 'Nome', n), h('label', {}, 'E-mail', m),
    h('div', { class: 'botoes' }, h('button', { type: 'button', onclick: () => close(null) }, 'Cancelar'), h('button', { class: 'forte' }, 'Salvar')));
});

const publish = attempt(async () => {
  const made = await modal(close => {
    const name = h('input', { required: true, autofocus: true, value: project.name, maxlength: 100 }), about = h('input', { maxlength: 300, placeholder: 'Opcional' });
    const priv = h('select', {}, h('option', { value: '1' }, 'Privado: só você e quem você convidar'), h('option', { value: '' }, 'Público: qualquer pessoa pode ver'));
    const err = h('p', { class: 'erro', role: 'alert' });
    return h('form', { onsubmit: async e => { e.preventDefault(); err.textContent = ''; try { close(await call('gh:publish', { name: name.value, about: about.value, priv: !!priv.value })); } catch (x) { err.textContent = x.message; } } },
      h('h3', {}, 'Publicar no GitHub'), h('p', {}, `Cria um repositório na conta ${me.login} e envia os commits deste projeto.`), h('label', {}, 'Nome do repositório', name), h('label', {}, 'Descrição', about), h('label', {}, 'Quem pode ver', priv), err,
      h('div', { class: 'botoes' }, h('button', { type: 'button', onclick: () => close(null) }, 'Cancelar'), h('button', { class: 'forte' }, 'Publicar')));
  });
  if (!made) return;
  repos = null;
  await remote('push', 'Enviar');
});

const remote = attempt(async (action, title) => {
  const r = await runGit('git:remote', title, { action });
  if (r?.code) toast('Não funcionou. O motivo está no terminal.', 'erro');
  else toast(action === 'push' ? 'Enviado ao GitHub.' : 'Projeto atualizado.');
  refreshGit();
});

export const clone = attempt(async address => {
  const url = address || await modal(close => {
    const i = h('input', { autofocus: true, required: true, placeholder: 'https://github.com/dono/projeto' });
    return h('form', { onsubmit: e => { e.preventDefault(); close(i.value.trim()); } }, h('h3', {}, 'Clonar do GitHub'), h('label', {}, 'Endereço do repositório', i), h('div', { class: 'botoes' }, h('button', { type: 'button', onclick: () => close(null) }, 'Cancelar'), h('button', { class: 'forte' }, 'Escolher pasta')));
  });
  if (!url) return;
  const r = await runGit('git:clone', 'Clonar', { url });
  if (!r) return;
  if (r.code) toast('Não deu para clonar. O motivo está no terminal.', 'erro');
  else { repos = null; tab = 'projeto'; dispatchEvent(new CustomEvent('abrir-projeto', { detail: r.value })); }
});
drawAccount(); drawTabs();
