import { $, h, call, send, on, toast } from './ui.js';
import { openApp, minimize } from './janelas.js';

const theme = {
  background: '#0f1b19', foreground: '#e4ece7', cursor: '#f2b84b', selectionBackground: '#36584f', black: '#13211f', red: '#e5735f', green: '#8cc26c', yellow: '#f2b84b',
  blue: '#7fb4e6', magenta: '#d596c8', cyan: '#74c5c9', white: '#d5e0da', brightBlack: '#7f978e', brightRed: '#f0927a', brightGreen: '#a9d98d', brightYellow: '#ffd27d',
  brightBlue: '#a5cdf5', brightMagenta: '#e8b5de', brightCyan: '#9ddfe2', brightWhite: '#ffffff',
};
const terms = new Map();
let active = null, count = 0;

function make(id, title, kind) {
  const el = h('div', { class: 'term', hidden: true });
  $({ claude: '#claude-tela', rodar: '#rodar-tela' }[kind] || '#terminais').append(el);
  const x = new window.Terminal({ theme, fontFamily: '"Cascadia Mono", Consolas, monospace', fontSize: 13, cursorBlink: true, scrollback: 8000, allowProposedApi: true });
  const fit = new window.FitAddon.FitAddon();
  x.loadAddon(fit);
  x.open(el);
  x.onData(d => send('term:write', id, d));
  x.onResize(({ cols, rows }) => send('term:resize', id, cols, rows));
  x.attachCustomKeyEventHandler(e => {
    if (e.type !== 'keydown') return true;
    if (e.ctrlKey && e.key.toLowerCase() === 'v') return false; // o navegador cola
    if (e.ctrlKey && e.key.toLowerCase() === 'c' && x.hasSelection()) { navigator.clipboard.writeText(x.getSelection()); x.clearSelection(); e.preventDefault(); return false; }
    if (e.ctrlKey && e.key.toLowerCase() === 'p') return false;
    if (kind === 'claude' && e.key === 'Enter' && e.shiftKey) { e.preventDefault(); send('term:write', id, '\x1b\r'); return false; }
    return true;
  });
  // A barra aparece sempre que há o que rolar; subindo, um botão traz de volta para o fim.
  const end = h('button', { type: 'button', class: 'ao-fim', hidden: true, onclick: () => { x.scrollToBottom(); x.focus(); } }, 'Ir para o fim');
  el.append(end);
  const bar = () => { const b = x.buffer.active; el.classList.toggle('rola', b.baseY > 0); end.hidden = b.viewportY >= b.baseY; };
  x.onScroll(bar); x.onWriteParsed(bar); x.onRender(bar);
  const t = { id, title, kind, el, x, fit, running: false };
  terms.set(id, t);
  return t;
}

export function showTerm(id) {
  const t = terms.get(id);
  if (!t) return;
  if (t.kind !== 'claude') {
    active = id;
    for (const o of shells()) o.el.hidden = o.id !== id;
  } else t.el.hidden = false;
  openApp(t.kind === 'claude' ? 'claude' : 'terminal');
  t.fit.fit();
  // Na aba Chat a tela preta fica por baixo; o teclado vai para o campo de mensagem.
  if (id === 'claude' && $('#claude-tela').dataset.visao !== 'detalhe') $('#mensagem').focus(); else t.x.focus();
  draw();
}
export const focusClaude = () => { dispatchEvent(new Event('ver-detalhe')); showTerm('claude'); };
// O que a tela do Claude Code está mostrando, para a aba Chat saber quando ela é necessária.
export function claudeScreen() {
  const t = terms.get('claude');
  return t ? { over: !!t.over, picking: !!t.picking, step, input: inputBox() !== null } : null;
}
const shells = () => [...terms.values()].filter(t => !['claude', 'rodar'].includes(t.kind));
export const ensureClaude = () => { if (!terms.has('claude')) return startClaude('new'); };
export const claudeStarted = () => terms.has('claude');
export const ensureShell = () => { if (!shells().length) return openShell(); };

// O que está escrito no campo de texto do Claude, ou null se ele não estiver na tela (há uma pergunta aberta, por exemplo).
function screenRows() {
  const x = terms.get('claude')?.x, b = x?.buffer.active;
  return b ? Array.from({ length: x.rows }, (_, i) => b.getLine(b.baseY + i)?.translateToString(true) || '') : [];
}
function inputBox() {
  const rows = screenRows();
  const rules = rows.flatMap((r, i) => (/^\s*[─━]{10,}/.test(r) ? [i] : []));
  if (rules.length < 2) return null;
  const box = rows.slice(rules[rules.length - 2] + 1, rules[rules.length - 1]);
  return /^\s*[>❯]/.test(box[0] || '') ? box.join('').replace(/\s/g, '') : null;
}
const pause = ms => new Promise(r => setTimeout(r, ms));

// O rodapé do Claude Code diz o modo atual; Shift+Tab passa para o próximo.
const FOOTER = { 'manual mode': 'ask', 'accept edits': 'edits', 'plan mode': 'plan', 'auto mode': 'auto', 'bypass permissions': 'bypass' };
function readMode() {
  const rows = screenRows();
  const last = rows.reduce((n, r, i) => (/^\s*[─━]{10,}/.test(r) ? i : n), -1);
  for (const r of last < 0 ? [] : rows.slice(last + 1)) {
    const m = /^\W*(manual mode|accept edits|plan mode|auto mode|bypass permissions) on\b/.exec(r);
    if (m) return FOOTER[m[1]];
  }
  return null;
}
// As telas de primeira vez do Claude Code são em inglês; o zzz explica cada uma.
const STEPS = [
  [/Choose the text style/i, 'Primeira vez aqui: clique na tela preta e aperte Enter para aceitar o tema.'],
  [/Select login method/i, 'Agora entre na sua conta: escolha com as setas (a primeira opção é para quem tem assinatura) e aperte Enter. O navegador vai abrir.'],
  [/Paste code here|Browser didn.t open/i, 'Termine de entrar pelo navegador. Se ele mostrar um código, cole na tela preta com Ctrl V e aperte Enter.'],
  [/Login successful/i, 'Entrou! Clique na tela preta e aperte Enter para continuar.'],
  [/Security notes/i, 'Quase lá: leia o aviso e aperte Enter na tela preta para continuar.'],
  [/trust this folder|trust the files/i, 'O Claude quer saber se você confia nesta pasta. Se ela é sua, escolha a opção que começa com Yes na tela preta e aperte Enter.'],
  [/Make auto mode your default/i, 'O Claude pergunta se deve decidir as permissões sozinho. Para continuar pedindo a você, aperte Esc na tela preta.'],
  [/Bypass Permissions mode[\s\S]*Yes, I accept/i, 'Para liberar tudo, escolha "Yes, I accept" na tela preta. Para desistir, aperte Esc.'],
];
let step = '';
const stepListeners = [];
export const onStep = fn => { stepListeners.push(fn); fn(step); };
function watchStep() {
  // Com o campo de mensagem na tela não há etapa pendente, mesmo que a conversa cite uma dessas frases.
  const text = inputBox() === null ? screenRows().join('\n') : '';
  const now = STEPS.find(([re]) => re.test(text))?.[1] || '';
  if (now !== step) { step = now; stepListeners.forEach(f => f(step)); }
}

let mode = null, modeTimer;
const modeListeners = [];
export const onMode = fn => { modeListeners.push(fn); fn(mode); };
const tellMode = m => { if (m !== mode) { mode = m; modeListeners.forEach(f => f(m)); } };
const watchMode = () => { clearTimeout(modeTimer); modeTimer = setTimeout(() => { const m = readMode(); if (m) tellMode(m); watchStep(); }, 80); };

export async function setMode(goal) {
  const start = readMode();
  if (!start) { focusClaude(); throw new Error('O Claude está com uma pergunta aberta no terminal. Responda lá e troque de novo.'); }
  let at = start;
  while (at !== goal) {
    send('term:write', 'claude', '\x1b[Z');
    let next = at;
    for (let i = 0; i < 40 && (next === at || !next); i++) { await pause(50); next = readMode(); }
    if (!next) { focusClaude(); throw new Error('O Claude abriu uma pergunta no terminal. Responda lá para terminar a troca.'); }
    if (next === at || next === start) throw new Error('Esse modo não está disponível nesta conversa.');
    at = next;
  }
}

export async function sendToClaude(agent, text) {
  const blocked = () => { focusClaude(); return new Error(step || 'O Claude está com uma pergunta aberta no terminal. Responda lá e envie de novo.'); };
  if (terms.get('claude')?.running && inputBox() === null) { await pause(300); if (inputBox() === null) throw blocked(); }
  const clean = await call('claude:paste', agent, text);
  const tail = clean.replace(/\s/g, '').slice(-12);
  for (let i = 0; i < 30; i++) {
    await pause(60);
    const box = inputBox();
    if (box !== null && (box.includes(tail) || /\[Pastedtext/i.test(box))) { terms.get('claude').x.scrollToBottom(); const done = await call('claude:enter'); dispatchEvent(new CustomEvent('enviada', { detail: clean })); return done; }
  }
  throw blocked();
}

function draw() {
  $('#terminais-guias').replaceChildren(...shells().map(t => h('div', { class: `guia ${t.id === active ? 'on' : ''}`, onclick: () => showTerm(t.id) }, h('span', {}, t.title),
    h('button', { 'aria-label': 'Fechar terminal', onclick: e => { e.stopPropagation(); closeTerm(t.id); } }, '×'))),
  h('button', { class: 'mais', title: 'Abrir outro terminal', onclick: () => openShell() }, '+ Terminal'));
  $('#claude-acoes').replaceChildren(
    h('button', { title: 'Começar uma conversa do zero', onclick: () => startClaude('new', true) }, 'Nova'),
    h('button', { title: 'Escolher uma conversa antiga', onclick: () => startClaude('resume', true) }, 'Anteriores'),
    h('button', { title: 'Perguntar algo ao lado, sem parar o Claude (/btw)', onclick: () => dispatchEvent(new Event('pergunta-rapida')) }, 'Pergunta rápida'));
}

function closeTerm(id) {
  call('term:kill', id).catch(() => {});
  const t = terms.get(id);
  t.x.dispose(); t.el.remove(); terms.delete(id);
  if (active === id) {
    const next = shells().pop();
    if (next) return showTerm(next.id);
    active = null; minimize('terminal');
  }
  draw();
}

let busy = () => false;
export const setBusy = fn => { busy = fn; };

export async function startClaude(how = 'new', manual = false, bypass = false) {
  if (manual && busy() && !confirm('O Claude está trabalhando. Parar e trocar de conversa?')) return;
  const t = terms.get('claude') || make('claude', 'Claude', 'claude');
  t.el.querySelector('.fim')?.remove();
  t.x.reset(); tellMode(null);
  t.over = false; t.picking = how === 'resume';
  showTerm('claude');
  try {
    const r = await call('term:start', { id: 'claude', kind: 'claude', mode: how, bypass, cols: t.x.cols, rows: t.x.rows });
    if (r.missing) t.over = true;
    if (r.missing) t.x.write('O comando "claude" não foi encontrado neste PC.\r\nInstale com:  winget install Anthropic.ClaudeCode\r\nDepois clique em Nova.');
    else t.running = true;
  } catch (e) { t.over = true; toast(e.message, 'erro'); }
}

export async function openShell() {
  const id = `t${++count}`;
  const t = make(id, `Terminal ${count}`, 'shell');
  showTerm(id);
  try { await call('term:start', { id, kind: 'shell', cols: t.x.cols, rows: t.x.rows }); t.running = true; } catch (e) { toast(e.message, 'erro'); }
}

const waits = new Map();
// Saída do aplicativo Rodar. Fica na janela dele, não junto com os outros terminais.
export async function runTerm(opts) {
  const t = terms.get('rodar') || make('rodar', 'Rodar', 'rodar');
  t.el.hidden = false; t.x.reset(); t.fit.fit();
  waits.get('rodar')?.(0);
  const done = new Promise(r => waits.set('rodar', r));
  const result = await call('run:start', { ...opts, cols: t.x.cols, rows: t.x.rows });
  if (result.started) t.x.focus();
  return { result, done };
}
export const runLog = (text, color) => terms.get('rodar')?.x.write(`\x1b[${color}m${text.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').replace(/\n/g, '\r\n')}\x1b[0m\r\n`);
export function runText() {
  const b = terms.get('rodar')?.x.buffer.active;
  if (!b) return '';
  let out = '';
  for (let i = 0; i < b.length; i++) { const l = b.getLine(i); out += (l.isWrapped || !i ? '' : '\n') + l.translateToString(true); }
  return out.trim();
}
// Roda um comando do Git numa aba visível e avisa quando termina.
export async function runGit(channel, title, opts) {
  const id = `git${++count}`;
  const t = make(id, title, 'git');
  showTerm(id);
  const done = new Promise(r => waits.set(id, r));
  try {
    const r = await call(channel, { ...opts, id, cols: t.x.cols, rows: t.x.rows });
    if (!r) { closeTerm(id); return null; }
    return { code: await done, value: r };
  } catch (e) { closeTerm(id); throw e; }
}

export function resetTerms() {
  for (const t of terms.values()) { t.x.dispose(); t.el.remove(); }
  terms.clear(); active = null;
}

on('term:data', (id, d) => terms.get(id)?.x.write(d, id === 'claude' ? watchMode : undefined));
on('term:exit', (id, code) => {
  const t = terms.get(id);
  if (!t) return;
  t.running = false;
  waits.get(id)?.(code); waits.delete(id);
  if (t.kind === 'claude') {
    t.over = true;
    tellMode(null);
    t.el.append(h('div', { class: 'fim' }, h('p', {}, 'A conversa foi encerrada.'), h('button', { class: 'forte', onclick: () => startClaude('continue') }, 'Continuar de onde parou'), h('button', { onclick: () => startClaude('new') }, 'Nova conversa')));
  } else t.x.write(`\r\n\x1b[90m${code ? `Terminou com erro (${code}).` : 'Pronto.'}\x1b[0m\r\n`);
});

for (const [box, pick] of [['#terminais', () => active], ['#rodar-tela', () => 'rodar'], ['#claude-tela', () => 'claude']]) {
  let raf;
  new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if ($(box).clientWidth > 40) terms.get(pick())?.fit.fit(); }); }).observe($(box));
}
draw();
