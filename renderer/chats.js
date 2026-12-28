// Uma janela de chat por agente: o que pediram, o que ele disse e o que está fazendo agora.
import { h, call, on, toast, attempt, rel, base, short } from './ui.js';
import { open, saveAll } from './editor.js';
import { addWindow, removeWindow, openApp, isOpen, tile } from './janelas.js';
import { sendToClaude, claudeStarted } from './terms.js';
import { rich } from './pedidos.js';
import { who, summary, agentNames } from './crew.js';

const chats = new Map();
let count = 0;
const clock = at => new Date(at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const MARK = { rodando: '', ok: '✓', erro: '!' };

export function entry(i, live) {
  if (i.k === 'acao') {
    const state = i.state === 'rodando' && !live ? 'parou' : i.state;
    const label = [h('i', { class: 'sinal' }, MARK[state] ?? '–'), h('span', {}, i.text)];
    const goto = i.file && h('button', { type: 'button', class: 'ver', title: rel(i.file), onclick: attempt(() => open(i.file)) }, `Abrir ${base(i.file)}`);
    const more = [i.detail && h('pre', {}, i.detail), i.out && h('pre', { class: 'saida' }, i.out), goto].filter(Boolean);
    return more.length ? h('details', { class: `acao ${state}` }, h('summary', {}, label), more) : h('div', { class: `acao ${state}` }, label);
  }
  const from = { voce: 'Você', pedido: 'Claude passou a tarefa', fala: '' }[i.k];
  return h('div', { class: `msg de-${i.k}` }, from && h('small', {}, `${from}, ${clock(i.at)}`), h('div', { class: 'texto-msg' }, i.k === 'voce' ? h('p', {}, i.text) : rich(i.text)));
}

function build(name) {
  const c = { id: `chat${++count}`, name, mine: [], shown: new Map(), turn: 0 };
  c.art = h('span', { class: 'chat-arte', svg: who(name).svg(44) });
  c.now = h('strong', {}); c.sub = h('small', {}); c.bar = h('i', {});
  c.track = h('span', { class: 'trilho', hidden: true }, c.bar);
  c.feed = h('div', { class: 'chat-feed', tabindex: '0', role: 'log', 'aria-label': `Conversa de ${who(name).title}` });
  c.input = h('textarea', { rows: 2, 'aria-label': `Mensagem para ${who(name).title}`, placeholder: `Peça algo para ${who(name).title}`,
    onkeydown: e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); c.form.requestSubmit(); } },
    ondragover: e => e.preventDefault(), ondrop: e => { const t = e.dataTransfer.getData('text/plain'); if (t.startsWith('@')) { e.preventDefault(); mentionIn(c, t); } } });
  c.form = h('form', { class: 'caixa', onsubmit: e => { e.preventDefault(); send(c); } }, c.input, h('button', {}, 'Enviar'));
  c.el = h('div', { class: 'chat' }, h('div', { class: 'chat-topo' }, c.art, h('span', { class: 'chat-agora' }, c.now, c.sub), c.track), c.feed, c.form);
  const n = (count - 1) % 6;
  addWindow(c.id, { title: who(name).title, icon: size => who(name).svg(size), at: [0.16 + n * 0.045, 0.05 + n * 0.035, 380, 0.66] }, c.el);
  chats.set(name, c);
  return c;
}

const mentionIn = (c, text) => { c.input.setRangeText(`${text} `, c.input.selectionStart, c.input.selectionEnd, 'end'); c.input.focus(); };

let sending = false;
async function send(c) {
  const text = c.input.value.trim();
  if (!text || sending) return;
  sending = true;
  try {
    // O agente lê do disco, então o que você editou precisa estar salvo.
    if (!(await saveAll())) return;
    await sendToClaude(c.name, text);
    c.input.value = '';
    c.mine.push({ id: `v${Date.now()}`, k: 'voce', text, at: Date.now() });
    await refresh(c);
  } catch (e) { toast(e.message, 'erro'); } finally { sending = false; }
}

async function refresh(c) {
  const turn = ++c.turn, s = summary(c.name), busy = s.status === 'working' || s.status === 'waiting', p = s.last?.progress;
  const runs = await call('agents:chat', c.name);
  if (turn !== c.turn) return;
  c.el.dataset.estado = s.status;
  const waiting = c.mine.length && !busy && !runs.some(r => r.startedAt > c.mine[c.mine.length - 1].at);
  c.now.textContent = s.status === 'working' ? s.last.action : s.status === 'waiting' ? 'Esperando sua resposta' : waiting ? 'O Claude está passando seu recado' : s.status === 'done' ? 'Terminou' : s.status === 'error' ? 'Parou com erro' : 'Descansando';
  const total = s.tokens.fresh + s.tokens.output;
  c.sub.textContent = [s.live.length > 1 && `${s.live.length} trabalhos ao mesmo tempo`, busy && p && `${p.done} de ${p.total} passos`, total && `${short(total)} tokens`].filter(Boolean).join(', ');
  c.track.hidden = !busy; c.track.classList.toggle('solto', !p); c.bar.style.width = p ? `${Math.max(4, p.done / p.total * 100)}%` : '';

  const items = [...runs.flatMap(r => r.items.map(i => ({ ...i, id: `${r.id}/${i.id}`, live: r.status === 'working' || r.status === 'waiting' }))), ...c.mine].sort((a, b) => a.at - b.at);
  const bottom = c.feed.scrollHeight - c.feed.scrollTop - c.feed.clientHeight < 60;
  if (!items.length) { c.shown.clear(); c.feed.replaceChildren(h('p', { class: 'nota' }, 'Nada nesta conversa ainda. Peça algo aqui embaixo, ou espere o Claude chamar.')); return; }
  c.feed.querySelector('.nota')?.remove();
  const keep = new Set(items.map(i => i.id));
  for (const [id, x] of c.shown) if (!keep.has(id)) { x.el.remove(); c.shown.delete(id); }
  items.forEach((i, at) => {
    const key = JSON.stringify([i.text, i.state, i.out, i.live]);
    let x = c.shown.get(i.id);
    if (!x || x.key !== key) {
      const el = entry(i, i.live);
      if (x) { if (x.el.open) el.open = true; x.el.replaceWith(el); }
      c.shown.set(i.id, x = { key, el });
    }
    if (c.feed.children[at] !== x.el) c.feed.insertBefore(x.el, c.feed.children[at] || null);
  });
  // Acompanha o fim, a não ser que você tenha subido para reler.
  if (bottom) c.feed.scrollTop = c.feed.scrollHeight;
}

export function openChat(name, focus = true) {
  if (!claudeStarted()) openApp('claude');
  const c = chats.get(name) || build(name);
  openApp(c.id);
  attempt(refresh)(c).then(() => { c.feed.scrollTop = c.feed.scrollHeight; });
  if (focus) c.input.focus();
  return c;
}
export const giveTo = (name, mention) => mentionIn(openChat(name), mention);

// Todos lado a lado, para acompanhar a equipe de uma vez.
export function openAllChats() {
  const names = agentNames().sort((a, b) => summary(b).live.length - summary(a).live.length).slice(0, 6);
  if (!names.length) return toast('Este projeto ainda não tem agentes.');
  tile(names.map(n => openChat(n, false).id));
}

export function resetChats() { for (const c of chats.values()) removeWindow(c.id); chats.clear(); count = 0; }
on('state', () => { for (const c of chats.values()) if (isOpen(c.id)) refresh(c).catch(() => {}); });
