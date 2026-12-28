// Barra da pergunta rápida (/btw), ao lado da conversa com o Claude.
import { $, h, call, on, attempt } from './ui.js';
import { openApp, widen } from './janelas.js';
import { rich } from './pedidos.js';

const WIDTH = 340;
let items = [], count = 0;
const feed = h('div', { class: 'chat-feed', role: 'log', tabindex: '0', 'aria-label': 'Perguntas rápidas' });
const input = h('textarea', { rows: 2, 'aria-label': 'Pergunta rápida', placeholder: 'Pergunte sem parar o Claude', onkeydown: e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
} });
const sendBtn = h('button', {}, 'Perguntar');
const form = h('form', { class: 'caixa', onsubmit: e => { e.preventDefault(); if (busy()) return call('lado:stop'); ask(input.value); } }, input, sendBtn);
const side = h('div', { id: 'lado', hidden: true, role: 'complementary', 'aria-label': 'Pergunta rápida', onkeydown: e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } } },
  h('div', { class: 'lado-topo' }, h('b', {}, 'Pergunta rápida'), h('button', { title: 'Apagar estas perguntas', onclick: () => clear() }, 'Limpar'), h('button', { title: 'Fechar', 'aria-label': 'Fechar pergunta rápida', onclick: () => close() }, '×')), feed, form);
const busy = () => items.some(i => !i.done);

function draw() {
  const bottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 60;
  feed.replaceChildren(...(items.length ? items.flatMap(i => [h('div', { class: 'msg de-voce' }, h('div', { class: 'texto-msg' }, h('p', {}, i.question))),
    h('div', { class: 'msg de-fala' }, h('div', { class: 'texto-msg' }, i.text ? rich(i.text) : !i.done ? h('p', { class: 'pensando' }, 'Pensando') : '', i.error && h('p', { class: 'falhou' }, i.error)))])
    : [h('p', { class: 'nota' }, 'O Claude responde aqui sabendo o que já foi conversado. A pergunta não entra na conversa principal, não para o trabalho dele e não mexe em nada.')]));
  if (bottom) feed.scrollTop = feed.scrollHeight;
  sendBtn.textContent = busy() ? 'Parar' : 'Perguntar';
}

async function ask(text) {
  const question = text.trim();
  if (!question || busy()) { if (question) input.value = text; return; }
  const item = { id: `p${Date.now()}-${++count}`, question, text: '', done: false };
  const history = items.filter(i => i.text && !i.error).map(i => ({ question: i.question, answer: i.text }));
  items.push(item); input.value = '';
  draw(); feed.scrollTop = feed.scrollHeight;
  try { await call('lado:ask', { id: item.id, question, history }); } catch (e) { Object.assign(item, { done: true, error: e.message }); draw(); }
}
on('lado', m => { const i = items.find(x => x.id === m.id); if (!i) return; Object.assign(i, { text: m.text, done: !!m.done, error: m.error || '' }); draw(); });

export const openSide = attempt(async (question = '') => {
  openApp('claude');
  if (side.hidden) { $('#janela-claude .miolo').append(side); side.hidden = false; widen('claude', WIDTH); draw(); }
  input.focus();
  if (question.trim()) await ask(question);
});
function close() { if (side.hidden) return; side.hidden = true; widen('claude', 0); }
function clear() { if (busy()) call('lado:stop'); items = []; draw(); }
export function resetSide() { clear(); close(); input.value = ''; }
addEventListener('pergunta-rapida', () => (side.hidden ? openSide() : close()));
