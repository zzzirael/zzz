// Pedidos e perguntas do Claude: fixos acima do campo de mensagem e em balões sobre quem pediu.
import { $, h, call, on, base, attempt } from './ui.js';
import { openDiff } from './editor.js';
import { who } from './crew.js';
import { anchor } from './vila.js';
import { openApp } from './janelas.js';
import { focusClaude } from './terms.js';
import { modeButton } from './modos.js';

const GAP = 12;
const widthOf = p => (p.tool === 'ExitPlanMode' ? 540 : p.tool === 'AskUserQuestion' ? 420 : 350);
let list = [], front = null;
const cards = new Map(), docked = new Map();
let dockId = null;

// O texto vem do pedido real, nunca da descrição que o próprio agente escreveu.
function explain(p) {
  const i = p.input;
  switch (p.tool) {
    case 'Bash': case 'PowerShell': return ['quer rodar este comando', i.command];
    case 'Write': return [p.exists ? 'quer reescrever um arquivo' : 'quer criar um arquivo', p.file];
    case 'Edit': case 'MultiEdit': case 'NotebookEdit': return ['quer editar um arquivo', p.file];
    case 'Read': return ['quer ler um arquivo', p.file];
    case 'WebFetch': return ['quer abrir esta página', i.url];
    case 'WebSearch': return ['quer pesquisar na web', i.query];
    case 'mcp__zzz__criar_agente': return ['quer criar um agente', `${i.nome}\n${i.faz}\n\n${i.instrucoes || ''}${i.modelo ? `\n\nModelo: ${i.modelo}` : ''}`];
    case 'mcp__zzz__salvar_pipeline': return ['quer salvar uma pipeline', `${i.nome}\n\n${(Array.isArray(i.etapas) ? i.etapas : []).map((e, n) => `${n + 1}. ${e?.nome}${e?.agente ? ` (${e.agente})` : ''}: ${e?.faz || ''}${e?.comando ? `\n   ${e.comando}` : ''}`).join('\n')}`];
    default: return [`quer usar ${String(p.tool).split('__').pop()}`, JSON.stringify(i, null, 1)];
  }
}

// O básico de Markdown, montado com nós de texto: nada do plano vira HTML.
export function rich(text) {
  const inline = s => s.replace(/(?<!!)\[([^\]]+)\]\([^)\s]+\)/g, '$1').split(/(`[^`]+`|\*\*[^*]+\*\*)/).filter(Boolean).map(x => (x.length > 2 && x[0] === '`' ? h('code', {}, x.slice(1, -1)) : x.length > 4 && x.startsWith('**') ? h('b', {}, x.slice(2, -2)) : x));
  let code = null;
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    // Tabela: linhas seguidas que começam e terminam com barra.
    if (!code && /^\s*\|.*\|\s*$/.test(line)) {
      const cells = line.trim().slice(1, -1).split(/(?<!\\)\|/).map(x => x.trim().replace(/\\\|/g, '|'));
      const last = out[out.length - 1];
      if (cells.every(x => /^:?-+:?$/.test(x))) continue;
      const row = tag => h('tr', {}, cells.map(x => h(tag, {}, inline(x))));
      if (last?.classList.contains('tabela')) last.firstChild.append(row('td')); else out.push(h('div', { class: 'tabela' }, h('table', {}, row('th'))));
      continue;
    }
    if (!code && /^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) { out.push(h('hr', {})); continue; }
    if (/^\s*```/.test(line)) { if (code) code = null; else out.push(code = h('pre', {})); continue; }
    if (code) { code.append(`${line}\n`); continue; }
    const head = /^#{1,6}\s+(.*)/.exec(line), item = /^(\s*)([-*+]|\d+[.)])\s+(.*)/.exec(line);
    if (head) out.push(h('h4', {}, inline(head[1])));
    else if (item) out.push(h('p', { class: 'item', style: `--n:${Math.min(6, item[1].length >> 1)}` }, h('span', {}, /\d/.test(item[2]) ? item[2] : '•'), h('span', {}, inline(item[3]))));
    else if (line.trim()) out.push(h('p', {}, inline(line)));
  }
  return out;
}

// Cada pergunta vira uma lista de botões. Uma só, de escolha única, responde no primeiro clique.
function questions(p, answer) {
  const qs = p.input.questions.map(q => ({ q, picked: new Set(), other: '' }));
  const quick = qs.length === 1 && !qs[0].q.multiSelect;
  const given = () => Object.fromEntries(qs.map(({ q, picked, other }) => [q.question, [...picked, other.trim()].filter(Boolean).join(', ')]));
  const send = h('button', { type: 'submit', class: 'forte permitir', disabled: true }, 'Responder');
  const check = () => { send.disabled = Object.values(given()).some(v => !v); };
  const body = qs.map(x => {
    const buttons = x.q.options.map(o => h('button', { type: 'button', class: 'opcao', 'aria-pressed': 'false', onclick: () => {
      if (quick) return answer('answers', { [x.q.question]: o.label });
      if (x.q.multiSelect) { if (!x.picked.delete(o.label)) x.picked.add(o.label); } else { x.picked = new Set([o.label]); x.other = input.value = ''; }
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(x.picked.has(x.q.options[i].label))));
      check();
    } }, h('b', {}, o.label), o.description && h('small', {}, o.description), o.preview && h('pre', {}, o.preview)));
    const input = h('input', { 'aria-label': `Outra resposta: ${x.q.question}`, placeholder: 'Outra resposta', maxlength: 2000, oninput: e => {
      x.other = e.target.value;
      if (!x.q.multiSelect && x.other.trim()) { x.picked.clear(); buttons.forEach(b => b.setAttribute('aria-pressed', 'false')); }
      check();
    } });
    return h('fieldset', {}, h('legend', {}, x.q.question), x.q.multiSelect && h('small', {}, 'Pode escolher mais de uma'), buttons, input);
  });
  return { body, send, submit: () => { if (!send.disabled) answer('answers', given()); }, text: quick && (t => answer('answers', { [qs[0].q.question]: t })) };
}

function build(p) {
  const { title, svg } = who(p.by);
  let ready = false;
  setTimeout(() => { ready = true; }, 500); // um clique que já estava a caminho não pode aprovar nada
  const answer = (choice, reason) => attempt(async () => { if (ready) await call('perm:answer', p.id, choice, reason); })();
  const more = h('span', { class: 'fila-espera' });
  const toTerminal = h('button', { type: 'button', class: 'no-terminal', onclick: attempt(async () => { await call('perm:terminal', p.id); focusClaude(); }) }, 'Responder no terminal');
  const shell = (what, submit, ...kids) => ({ more, by: p.by, w: widthOf(p), el: h('form', { class: 'pedido', style: `width:${widthOf(p)}px`, tabindex: '-1', role: 'group', 'aria-label': `${title} ${what}`, onsubmit: e => { e.preventDefault(); submit(); } },
    h('header', {}, h('span', { svg: svg(34) }), h('p', {}, h('strong', {}, title), ` ${what}`), more), ...kids) });

  if (p.tool === 'AskUserQuestion') {
    const q = questions(p, answer);
    const card = shell(q.body.length > 1 ? `tem ${q.body.length} perguntas` : 'tem uma pergunta', q.submit, h('div', { class: 'rolavel' }, q.body),
      h('div', { class: 'respostas' }, q.send, h('button', { type: 'button', class: 'pular', onclick: () => answer('deny') }, 'Não responder')), h('footer', {}, modeButton(), toTerminal));
    return Object.assign(card, { text: q.text });
  }
  if (p.tool === 'ExitPlanMode') {
    const change = h('input', { 'aria-label': 'O que mudar no plano', placeholder: 'Ou diga o que mudar no plano', maxlength: 2000 });
    const go = [h('button', { type: 'button', class: 'forte permitir', onclick: () => answer('allow') }, 'Aprovar'), h('button', { type: 'button', class: 'edicoes', onclick: () => answer('edits') }, 'Aprovar e aceitar edições')];
    const back = h('button', { type: 'submit', class: 'recusar' }, 'Continuar planejando');
    change.oninput = () => { go.forEach(b => { b.disabled = !!change.value.trim(); }); };
    return shell('tem um plano', () => answer('deny', change.value.trim() || 'Keep planning, do not start yet.'),
      h('div', { class: 'rolavel plano', tabindex: '0' }, p.input.plan ? rich(p.input.plan) : h('p', {}, 'O plano está na conversa do Claude.')),
      h('div', { class: 'respostas' }, go[0], back), go[1], change, h('footer', {}, h('span', {}, 'Aprovar volta a pedir permissão a cada passo.'), toTerminal));
  }

  const [what, detail] = explain(p);
  const instead = h('input', { 'aria-label': 'O que fazer em vez disso', placeholder: 'Ou diga o que fazer em vez disso', maxlength: 2000 });
  const allow = [h('button', { type: 'button', class: 'forte permitir', onclick: () => answer('allow') }, 'Permitir'),
    p.option && h('button', { type: 'button', class: 'sempre', title: p.option, onclick: () => answer('session') }, p.option)].filter(Boolean);
  const deny = h('button', { type: 'submit', class: 'recusar' }, 'Recusar');
  instead.oninput = () => { const text = !!instead.value.trim(); allow.forEach(b => { b.disabled = text; }); deny.textContent = text ? 'Recusar e enviar' : 'Recusar'; };
  return shell(what, () => answer('deny', instead.value),
    h('pre', { tabindex: '0' }, detail || ''),
    p.outside && h('p', { class: 'cuidado' }, 'Fica fora da pasta do projeto.'),
    ['Write', 'Edit', 'MultiEdit'].includes(p.tool) && h('button', { type: 'button', class: 'antes', onclick: attempt(() => openDiff(p.full, `${base(p.full)} (proposta)`, () => call('perm:preview', p.id))) }, 'Ver antes e depois'),
    h('div', { class: 'respostas' }, allow[0], deny), allow[1], instead,
    h('footer', {}, modeButton(), toTerminal));
}

// O pedido da vez fica preso na conversa até você responder; o que você já marcou nos outros não se perde.
function dock() {
  for (const [id, c] of docked) if (!list.some(p => p.id === id)) { c.el.remove(); docked.delete(id); }
  const p = list.find(x => x.id === dockId) || list[0], box = $('#perguntas');
  dockId = p?.id ?? null;
  box.hidden = !p;
  if (!p) return dispatchEvent(new Event('perguntas'));
  let c = docked.get(p.id);
  if (!c) { docked.set(p.id, c = build(p)); c.el.classList.add('fixo'); box.append(c.el); }
  for (const [id, o] of docked) o.el.hidden = id !== p.id;
  c.more.textContent = list.length > 1 ? `mais ${list.length - 1} na fila` : '';
  dispatchEvent(new Event('perguntas'));
}
export const canWrite = () => { const c = docked.get(dockId); return c?.by === 'main' && !!c.text; };
// Dá para ver a pergunta na conversa? A janela pode estar fechada ou atrás de outra.
function dockSeen() {
  const c = docked.get(dockId), r = c?.el.getBoundingClientRect();
  if (!r?.width || !r.height) return false;
  return [[0.5, 14], [0.5, r.height - 14], [0.05, r.height / 2], [0.95, r.height / 2]].every(([x, y]) => document.elementsFromPoint(r.left + r.width * x, r.top + y).find(e => !e.closest('#pedidos'))?.closest('.pedido') === c.el);
}
const small = c => c.el.classList.contains('resumo');
// Com a pergunta à vista na conversa, o balão só avisa quem está chamando.
function fold() {
  const seen = dockSeen();
  for (const c of cards.values()) c.el.classList.toggle('resumo', seen);
  layout();
}
let folding;
const foldSoon = () => { clearTimeout(folding); folding = setTimeout(fold, 220); };
addEventListener('janelas', foldSoon);

export async function answerText(text) {
  const c = docked.get(dockId);
  if (c?.by !== 'main') return false;
  if (!c.text) throw new Error('Responda primeiro o que está logo acima.');
  await new Promise(r => setTimeout(r, 500)); // o cartão ignora respostas no primeiro instante
  await c.text(text.trim());
  return true;
}

function draw() {
  dock();
  const first = new Map();
  for (const p of list) if (!first.has(p.agent)) first.set(p.agent, p);
  let room = $('#mesa').clientWidth - 16;
  // Sempre cabe pelo menos um; os outros entram conforme você responde.
  const show = [...first.values()].sort((a, b) => (b.by === front) - (a.by === front)).filter((p, i) => { const fits = !i || widthOf(p) + GAP <= room; if (fits) room -= widthOf(p) + GAP; return fits; });
  for (const [id, c] of cards) if (!show.some(p => p.id === id)) { c.el.remove(); cards.delete(id); }
  for (const p of show) {
    let c = cards.get(p.id);
    if (!c) { cards.set(p.id, c = build(p)); const el = c.el; $('#pedidos').append(el); el.addEventListener('click', e => { if (!el.classList.contains('resumo')) return; e.preventDefault(); e.stopPropagation(); focusRequest(p.by); }, true); }
    const n = list.filter(x => x.agent === p.agent).length - 1;
    c.more.textContent = n ? `mais ${n} na fila` : '';
  }
  fold(); foldSoon();
}

// Cada balão fica em cima do seu Claudinho; vizinhos se afastam para não se cobrir.
function layout() {
  const W = $('#mesa').clientWidth, H = $('#mesa').clientHeight;
  const spots = [...cards.values()].map(c => ({ c, p: anchor(c.by) || { x: W / 2, y: H - 150 } })).sort((a, b) => a.p.x - b.p.x);
  let min = 8;
  spots.forEach(s => { s.w = small(s.c) ? 210 : s.c.w; s.c.el.style.width = `${s.w}px`; s.x = Math.max(min, s.p.x - s.w / 2); min = s.x + s.w + GAP; });
  let end = W - 8;
  for (const s of [...spots].reverse()) { s.x = Math.min(s.x, end - s.w); end = s.x - GAP; }
  for (const { c, p, x, w } of spots) {
    c.el.style.left = `${x}px`;
    c.el.style.bottom = `${H - p.y + 12}px`;
    c.el.style.maxHeight = `${Math.max(220, p.y - 24)}px`;
    c.el.style.setProperty('--seta', `${Math.max(14, Math.min(w - 26, p.x - x - 6))}px`);
  }
}

// Clicar num Claudinho que pede permissão traz o balão dele para você.
export function focusRequest(name) {
  if (!list.some(p => p.by === name)) return false;
  front = name;
  if (list.find(p => p.id === dockId)?.by !== name) dockId = list.find(p => p.by === name).id;
  draw();
  const balloon = [...cards.values()].find(x => x.by === name);
  const c = dockSeen() || !balloon ? docked.get(dockId) : balloon;
  if (c && c !== balloon) openApp('claude');
  if (!c) return false;
  c.el.focus();
  c.el.classList.remove('pisca'); void c.el.offsetWidth; c.el.classList.add('pisca');
  return true;
}
export const anyRequest = () => list.length > 0;
export const hasRequest = name => list.some(p => p.by === name);

export const showRequests = l => { list = l; draw(); };
on('permissions', showRequests);
on('state', () => requestAnimationFrame(layout));
new ResizeObserver(draw).observe($('#mesa'));
call('perm:list').then(showRequests).catch(() => {});
