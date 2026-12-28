// A conversa com o Claude em duas abas: Chat, só com o que importa, e Detalhado, a tela inteira do Claude Code.
import { $, h, call, send, on } from './ui.js';
import { claudeScreen } from './terms.js';
import { rich, anyRequest } from './pedidos.js';
import { entry, openChat } from './chats.js';
import { who } from './crew.js';

const screen = $('#claude-tela'), box = $('#papo');
let state = null, data = { items: [], tasks: [] }, mine = [], turn = 0;

// ---------- abas ----------
let view = localStorage.getItem('zzz-visao') === 'detalhe' ? 'detalhe' : 'chat';
let auto = null; // aberta pelo zzz: volta sozinha quando não precisar mais
const tabs = [['chat', 'Chat', 'Só as mensagens, as tarefas e o que ele está fazendo'], ['detalhe', 'Detalhado', 'Tudo o que o Claude Code mostra na tela dele']].map(([id, label, hint]) =>
  h('button', { type: 'button', role: 'tab', title: hint, 'data-visao': id, onclick: () => { auto = null; localStorage.setItem('zzz-visao', id); show(id); } }, label));
$('#visao').append(...tabs);

function show(id) {
  view = id;
  screen.dataset.visao = id;
  box.hidden = id !== 'chat';
  tabs.forEach(t => t.setAttribute('aria-selected', String(t.dataset.visao === id)));
  cover();
  if (id === 'chat') { draw(); box.scrollTop = box.scrollHeight; }
}
// O que está por baixo do chat não pode receber teclado nem clique.
const cover = () => screen.querySelectorAll('.term').forEach(t => { t.inert = view === 'chat'; });
function lend(why) { if (view === 'chat') { auto = { why, at: Date.now(), used: false }; show('detalhe'); } }
addEventListener('ver-detalhe', () => lend('tela'));

// Login, escolher conversa antiga e menus do Claude Code só existem na tela dele.
let needed = false, shut = 0;
function needs() {
  const s = claudeScreen();
  if (!s) return false;
  if (s.step || s.over || (s.picking && !state?.ready)) return true;
  if (s.input || anyRequest()) { shut = 0; return false; }
  shut ||= Date.now();
  return Date.now() - shut > (state?.ready ? 900 : 6000);
}
setInterval(() => {
  cover();
  const now = needs();
  if (now && !needed) lend('tela');
  needed = now;
  if (auto?.why === 'tela') {
    if (now) auto.used = true;
    else if (auto.used || Date.now() - auto.at > 4000) { auto = null; show('chat'); }
  }
  if (view === 'chat') tick();
}, 300);

addEventListener('enviada', e => {
  const text = String(e.detail).replace(/^\/zzz:/, '/');
  // Os comandos do próprio Claude Code respondem na tela dele.
  if (/^\/(?!pipeline\b)/.test(text)) return lend('comando');
  if (auto?.why === 'comando') { auto = null; show('chat'); }
  mine.push({ id: `meu${Date.now()}`, k: 'voce', text, at: Date.now() });
  draw(); box.scrollTop = box.scrollHeight;
});

// ---------- conversa ----------
const squash = t => t.replace(/\s+/g, '');
const time = ms => { const s = Math.max(0, Math.floor(ms / 1000)), m = Math.floor(s / 60), hh = Math.floor(m / 60); return hh ? `${hh} h ${m % 60} min` : m ? `${m} min ${s % 60} s` : `${s} s`; };
const working = () => state?.main.status === 'working';
const waiting = () => state?.main.status === 'waiting';

// Ações seguidas viram uma linha só, que abre para mostrar cada uma.
function blocks(items) {
  const out = [];
  for (const i of items) {
    const last = out[out.length - 1];
    if (i.k !== 'acao') out.push(i);
    else if (last?.k === 'acoes') last.list.push(i);
    else out.push({ id: `g${i.id}`, k: 'acoes', list: [i] });
  }
  return out;
}
function paint(b, live) {
  if (b.k === 'acoes') return h('details', { class: 'papo-acoes' }, h('summary', {}, b.list.length === 1 ? b.list[0].text : `Fez ${b.list.length} ações`), h('div', {}, b.list.map(i => entry(i, live))));
  if (b.k === 'nota') return h('p', { class: 'papo-nota' }, b.text);
  if (b.k === 'resposta') return h('div', { class: 'papo-resposta' }, b.pairs.map(([q, a]) => h('p', {}, h('span', {}, q), h('b', {}, a))));
  return h('div', { class: b.k === 'voce' ? 'papo-voce' : 'papo-fala' }, b.k === 'voce' ? b.text : rich(b.text));
}

const feed = h('div', { class: 'papo-feed' }), list = h('ul', { class: 'papo-tarefas', 'aria-label': 'Tarefas' });
const action = h('span', { class: 'papo-acao' }), clock = h('span', { class: 'papo-tempo' });
const stop = h('button', { type: 'button', title: 'Parar o que o Claude está fazendo', onclick: () => send('term:write', 'claude', '\x1b') }, 'Parar');
const now = h('div', { class: 'papo-agora' }, h('i', {}), action, clock, stop), team = h('div', { class: 'papo-equipe' });
const call4 = h('p', { class: 'papo-chama' }, 'O Claude Code precisa de você na tela dele. ', h('button', { type: 'button', onclick: () => lend('tela') }, 'Abrir Detalhado'));
box.append(feed, list, now, team, call4);
const shown = new Map();
const LABEL = { completed: 'feita', in_progress: 'fazendo', pending: 'pendente' };

function draw() {
  if (view !== 'chat') return;
  const bottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const said = data.items.filter(i => i.k === 'voce');
  mine = mine.filter(m => !said.some(i => i.at > m.at - 5000 && squash(i.text) === squash(m.text)) && (working() || waiting() || Date.now() - m.at < 8000));
  const items = blocks([...data.items, ...mine]), live = working() || waiting();
  const keep = new Set(items.map(i => i.id));
  for (const [id, x] of shown) if (!keep.has(id)) { x.el.remove(); shown.delete(id); }
  feed.querySelector('.nota')?.remove();
  items.forEach((b, at) => {
    const key = JSON.stringify(b.k === 'acoes' ? [live, b.list.map(i => [i.id, i.state, i.out])] : b.text || b.pairs);
    let x = shown.get(b.id);
    if (!x || x.key !== key) {
      const el = paint(b, live);
      if (x) {
        if (x.el.open) { el.open = true; const was = [...x.el.querySelectorAll('.acao')]; el.querySelectorAll('.acao').forEach((e, n) => { if (was[n]?.open) e.open = true; }); }
        x.el.replaceWith(el);
      }
      shown.set(b.id, x = { key, el });
    }
    if (feed.children[at] !== x.el) feed.insertBefore(x.el, feed.children[at] || null);
  });
  if (!items.length) feed.append(h('p', { class: 'nota' }, state?.ready ? 'Peça algo aqui embaixo. As respostas e as tarefas do Claude aparecem aqui.' : 'Abrindo o Claude.'));

  list.hidden = !data.tasks.length;
  const key = JSON.stringify([data.tasks, live]);
  if (list.dataset.key !== key) {
    list.dataset.key = key;
    list.replaceChildren(...data.tasks.map(t => h('li', { class: `${LABEL[t.state] || 'pendente'}${live ? ' viva' : ''}` }, h('i', {}), h('span', {}, t.label), h('span', { class: 'so-leitor' }, `, ${LABEL[t.state] || 'pendente'}`))));
  }
  const runs = (state?.runs || []).filter(r => r.status === 'working' || r.status === 'waiting');
  team.replaceChildren(...runs.map(r => { const w = who(r.type); return h('button', { type: 'button', title: 'Abrir o chat dele', onclick: () => openChat(r.type) }, h('span', { svg: w.svg(24) }), h('b', {}, w.title), r.status === 'waiting' ? r.waiting : r.action); }));
  tick();
  // Acompanha o fim, a não ser que você tenha subido para reler.
  if (bottom) box.scrollTop = box.scrollHeight;
}

function tick() {
  const m = state?.main, busy = working() || waiting(), ended = ['done', 'error'].includes(m?.status) && m.endedAt > m.startedAt;
  now.hidden = !busy && !ended;
  now.dataset.estado = m?.status || '';
  stop.hidden = !busy;
  call4.hidden = !needed;
  if (now.hidden) return;
  const text = waiting() ? m.waiting || 'Esperando você' : busy ? m.action : m.status === 'error' ? 'Parou com erro' : 'Terminou';
  if (action.textContent !== text) action.textContent = text;
  const t = time((busy ? Date.now() : m.endedAt) - m.startedAt);
  if (clock.textContent !== t) clock.textContent = t;
}

let loading = false, again = false;
async function load() {
  if (loading) { again = true; return; }
  loading = true;
  const mark = turn;
  try { const d = await call('claude:chat'); if (mark === turn) { data = d; draw(); } } catch {} finally { loading = false; if (again) { again = false; load(); } }
}
on('state', s => { state = s; load(); });
export function resetTalk() { turn++; data = { items: [], tasks: [] }; mine = []; needed = false; shut = 0; if (auto) { auto = null; view = 'chat'; } show(view); }
show(view);
