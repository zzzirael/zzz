import { $, h, call, on, short, rel, base, toast, attempt, modal, menu } from './ui.js';
import { drawSprite, guessSprite, spriteColor, OFICIOS } from './sprites.js';
import { open } from './editor.js';
import { openApp, setBadge } from './janelas.js';
import { drawVillage, initVillage } from './vila.js';
import { openChat, openAllChats, giveTo } from './chats.js';
import { focusRequest, hasRequest, answerText, canWrite } from './pedidos.js';
import { focusClaude, startClaude, setBusy, sendToClaude } from './terms.js';

let agents = [], sprites = {}, state = null, target = null, projectOpen = false;
const cards = new Map();
const LABEL = { off: 'Desligado', idle: 'Descansando', working: 'Trabalhando', waiting: 'Esperando você', done: 'Terminou', error: 'Parou com erro' };
const BUILTIN = {
  'general-purpose': ['Faz-tudo', { oficio: '', cor: '#c78a6b' }], Explore: ['Explorador', { oficio: 'mapa' }],
  Plan: ['Planejador', { oficio: 'lider' }], claude: ['Ajudante', { oficio: '', cor: '#c78a6b' }],
};

setBusy(() => state?.main.status === 'working');

export function spriteOf(name) {
  if (name === 'main') return { oficio: '' };
  if (sprites[name]) return sprites[name];
  if (BUILTIN[name]) return BUILTIN[name][1];
  return guessSprite(name, agents.find(a => a.name === name)?.description);
}
const titleOf = name => (name === 'main' ? 'Claude' : BUILTIN[name]?.[0] || name.split(/[-:]/).join(' ').replace(/^./, c => c.toUpperCase()));
export const who = name => ({ title: titleOf(name), svg: size => drawSprite(spriteOf(name), size) });

// Junta todas as vezes que o mesmo agente foi chamado nesta conversa.
export function summary(name) {
  const runs = name === 'main' ? (state ? [state.main] : []) : (state?.runs || []).filter(r => r.type === name);
  const live = runs.filter(r => r.status === 'working' || r.status === 'waiting');
  const last = live.find(r => r.status === 'waiting') || live[live.length - 1] || runs[runs.length - 1];
  const sum = k => runs.reduce((n, r) => n + r.tokens[k], 0);
  return { runs, live, last, status: last?.status || 'idle', tokens: { fresh: sum('fresh'), output: sum('output'), cached: sum('cached') }, files: [...new Set(runs.flatMap(r => r.files))] };
}

export const agentNames = () => names().filter(n => n !== 'main');
const names = () => ['main', ...new Set([...agents.map(a => a.name), ...(state?.runs || []).map(r => r.type)])];

function makeCard(name) {
  const c = { bubble: h('span', { class: 'balao', hidden: true }), art: h('span', { class: 'arte', svg: drawSprite(spriteOf(name), 60) }), title: h('strong', {}, titleOf(name)), status: h('span', { class: 'estado' }), bar: h('i', {}), track: null, count: h('span', { class: 'conta' }), tokens: h('span', { class: 'tokens' }) };
  c.track = h('span', { class: 'trilho', hidden: true }, c.bar);
  c.el = h('button', { class: 'agente', style: `--cor:${spriteColor(spriteOf(name))}`, onclick: () => pick(name), oncontextmenu: e => { e.preventDefault(); options(name, e.clientX, e.clientY); } },
    c.track, h('span', { class: 'cena' }, c.art, c.bubble), h('span', { class: 'texto' }, h('span', { class: 'nome' }, c.title, c.count), c.status, c.tokens));
  return c;
}

export function draw() {
  const list = names();
  if (target && !list.includes(target)) target = null;
  for (const [n, c] of cards) if (!list.includes(n)) { c.el.remove(); cards.delete(n); }
  list.forEach((name, i) => {
    let c = cards.get(name);
    if (!c) cards.set(name, c = makeCard(name));
    if ($('#agentes').children[i] !== c.el) $('#agentes').insertBefore(c.el, $('#agentes').children[i] || null);
    const s = summary(name), { status, last } = s;
    c.el.dataset.estado = status;
    c.el.setAttribute('aria-pressed', String((target || 'main') === name));
    c.status.textContent = status === 'working' ? last.action : status === 'waiting' ? last.waiting : LABEL[status];
    c.status.title = c.status.textContent;
    c.count.textContent = s.live.length > 1 ? `×${s.live.length}` : '';
    const total = s.tokens.fresh + s.tokens.output;
    c.tokens.textContent = total ? `${short(total)} tokens` : '';
    c.tokens.title = `Entrada nova: ${short(s.tokens.fresh)}\nSaída: ${short(s.tokens.output)}\nReaproveitados do cache, bem mais baratos: ${short(s.tokens.cached)}`;
    const busy = status === 'working' || status === 'waiting', p = last?.progress;
    c.track.hidden = !busy;
    // Sem lista de passos não existe porcentagem de verdade, então a barra só mostra que há movimento.
    c.track.classList.toggle('solto', !p);
    c.track.title = p ? `${p.done} de ${p.total} passos` : `${last?.steps || 0} ações até agora`;
    c.bar.style.width = p ? `${Math.max(4, p.done / p.total * 100)}%` : '';
    c.bubble.hidden = !['waiting', 'done', 'error'].includes(status) && !(busy && p);
    c.bubble.textContent = status === 'waiting' ? '?' : status === 'done' ? '✓' : status === 'error' ? '!' : p ? `${p.done}/${p.total}` : '';
  });
  drawDetail();
  drawTarget();
  drawScene(list);
}

function drawScene(list) {
  const people = list.map(name => ({ name, title: titleOf(name), sprite: spriteOf(name), ...summary(name) }));
  drawVillage(people);
  setBadge('claude', people.some(p => p.status === 'waiting') ? '?' : '');
  setBadge('agentes', people.filter(p => p.name !== 'main' && p.live.length).length || '');
}
// No cenário, clicar num agente abre o chat dele; no Claude, a conversa principal.
const visit = name => { if (focusRequest(name)) return; if (name === 'main') pick(name); else openChat(name); };
initVillage({ pick: visit, options, give: (name, mention) => { if (name !== 'main') return giveTo(name, mention); pick(name); dispatchEvent(new CustomEvent('mencionar', { detail: mention })); } });

function pick(name) {
  target = name === 'main' ? null : name;
  draw();
  if (focusRequest(name)) return;
  openApp('claude');
  if (summary(name).status === 'waiting') focusClaude(); else $('#mensagem').focus();
}
export const setTarget = pick;

let detailKey = '';
function drawDetail() {
  const box = $('#detalhe'), name = target;
  box.hidden = !name;
  if (!name) { detailKey = ''; return; }
  const a = agents.find(x => x.name === name), s = summary(name);
  const key = JSON.stringify([name, a, s.files, s.last?.last, s.status, sprites[name]]);
  if (key === detailKey) return;
  detailKey = key;
  box.replaceChildren(
    h('p', {}, a?.description || 'Agente que já vem com o Claude Code.'),
    ...(s.last?.last && s.status !== 'working' ? [h('details', {}, h('summary', {}, 'Última resposta'), h('p', { class: 'resposta' }, s.last.last))] : []),
    ...(s.files.length ? [h('div', { class: 'mexidos' }, h('span', {}, 'Mexeu em'), s.files.slice(0, 6).map(f => h('button', { title: rel(f), onclick: attempt(() => open(f)) }, base(f))))] : []),
    h('div', { class: 'acoes' }, h('button', { class: 'forte', onclick: () => openChat(name) }, 'Abrir chat'), a && h('button', { onclick: attempt(() => open(a.file, { pin: true })) }, 'Editar instruções'), h('button', { onclick: () => chooseSprite(name) }, 'Trocar fantasia')));
}

function drawTarget() {
  const name = target || 'main';
  const box = $('#alvo');
  if (box.dataset.nome !== name + JSON.stringify(spriteOf(name))) {
    box.dataset.nome = name + JSON.stringify(spriteOf(name));
    box.replaceChildren(h('span', { svg: drawSprite(spriteOf(name), 30) }), `Falando com ${titleOf(name)}`);
  }
  $('#mensagem').placeholder = target ? `Peça algo para ${titleOf(target)}` : canWrite() ? 'Escolha acima ou escreva sua resposta aqui' : 'Peça algo para o Claude';
  const waiting = state && [state.main, ...state.runs].some(r => r.status === 'waiting');
  $('#aviso').textContent = waiting ? (names().some(hasRequest) ? 'Responda a pergunta acima para continuar.' : 'O Claude está esperando uma resposta sua no terminal.') : projectOpen && state && !state.ready && state.main.status !== 'off' ? 'Iniciando.' : '';
  $('#conversa').classList.toggle('esperando', !!waiting && !(!target && canWrite()));
}
addEventListener('perguntas', () => drawTarget());

function options(name, x, y) {
  const a = agents.find(z => z.name === name);
  menu(x, y, [{ label: name === 'main' ? 'Falar com Claude' : 'Abrir chat', run: () => visit(name) }, a && { label: 'Editar instruções', run: attempt(() => open(a.file, { pin: true })) }, name !== 'main' && { label: 'Trocar fantasia', run: () => chooseSprite(name) }]);
}

function picker(value, onChange) {
  const box = h('div', { class: 'escolha' });
  const COLORS = ['', '#e2703a', '#d9697a', '#c58ad0', '#7f9be0', '#5fb7c4', '#6fae4e', '#e0b13c', '#a9b4c2'];
  const jobs = h('div', { class: 'profissoes', role: 'group', 'aria-label': 'Profissão' });
  const colors = h('div', { class: 'cores', role: 'group', 'aria-label': 'Cor do corpo' });
  const paint = () => {
    jobs.replaceChildren(...[...OFICIOS, { id: '', nome: 'Sem fantasia' }].map(o => h('button', { type: 'button', title: o.nome, 'aria-pressed': String((value.oficio || '') === o.id), onclick: () => set({ oficio: o.id }, o) }, h('span', { svg: drawSprite({ ...value, oficio: o.id }, 40) }), o.nome)));
    colors.replaceChildren(h('span', {}, 'Cor do corpo'), ...COLORS.map(c => h('button', { type: 'button', 'aria-label': c ? `Cor ${c}` : 'Laranja original', title: c || 'Laranja original', 'aria-pressed': String((value.cor || '') === c), style: `--cor:${c || '#d97757'}`, onclick: () => set({ cor: c || undefined }) })));
  };
  const reveal = () => { const b = jobs.querySelector('[aria-pressed=true]'); if (b) jobs.scrollTop = b.offsetTop - jobs.offsetTop - 60; };
  const set = (v, job) => { const top = jobs.scrollTop; value = { ...value, ...v }; paint(); jobs.scrollTop = top; onChange(value, job); };
  box.append(jobs, colors);
  paint();
  requestAnimationFrame(reveal);
  return { box, set: v => { value = v; paint(); reveal(); } };
}

async function chooseSprite(name) {
  let value = { ...spriteOf(name) };
  const r = await modal(close => h('form', { class: 'largo', onsubmit: e => { e.preventDefault(); close(value); } }, h('h3', {}, `Fantasia de ${titleOf(name)}`), picker(value, v => { value = v; }).box,
    h('div', { class: 'botoes' }, h('button', { type: 'button', onclick: () => close(null) }, 'Cancelar'), h('button', { class: 'forte' }, 'Salvar'))));
  if (!r) return;
  await call('agents:sprite', name, r);
  sprites[name] = r;
  cards.get(name)?.el.remove(); cards.delete(name);
  draw();
}

async function newAgent() {
  let sprite = { oficio: '' }, touched = false, filled = {};
  const made = await modal(close => {
    const name = h('input', { autofocus: true, required: true, maxlength: 60, placeholder: 'Artista' });
    const what = h('textarea', { rows: 2, required: true, placeholder: 'Faz os gráficos do jogo: sprites, texturas e ícones' });
    const how = h('textarea', { rows: 4, placeholder: 'Use sempre pixel art 32x32. Salve tudo em assets/sprites.' });
    const model = h('select', {}, [['', 'O mesmo da conversa'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku'], ['fable', 'Fable']].map(([v, l]) => h('option', { value: v }, l)));
    const scope = h('select', {}, h('option', { value: 'projeto' }, 'Só neste projeto'), h('option', { value: 'usuario' }, 'Em todos os projetos'));
    const err = h('p', { class: 'erro', role: 'alert' });
    // Escolher uma profissão preenche o resto, sem apagar o que você já escreveu.
    const fill = (field, text) => { if (!field.value.trim() || field.value === filled[field.placeholder]) { field.value = text; filled[field.placeholder] = text; } };
    const p = picker(sprite, (v, job) => { sprite = v; touched = true; if (job?.id) { fill(name, job.nome); fill(what, job.faz); fill(how, job.como); } });
    // Enquanto você não escolher, o bichinho muda sozinho conforme a descrição.
    const guess = () => { if (!touched) { sprite = guessSprite(name.value, what.value); p.set(sprite); } };
    name.oninput = guess; what.oninput = guess;
    return h('form', { class: 'largo', onsubmit: async e => {
      e.preventDefault();
      try { close(await call('agents:create', { name: name.value, description: what.value, instructions: how.value, model: model.value, scope: scope.value, sprite })); } catch (x) { err.textContent = x.message; }
    } }, h('h3', {}, 'Novo agente'), h('p', {}, 'Escolha uma profissão pronta e ajuste, ou descreva a sua.'), p.box, h('label', {}, 'Nome', name), h('label', {}, 'O que ele faz', what), h('label', {}, 'Como ele deve trabalhar (opcional)', how),
    h('div', { class: 'fila' }, h('label', {}, 'Modelo', model), h('label', {}, 'Vale para', scope)), err,
    h('div', { class: 'botoes' }, h('button', { type: 'button', onclick: () => close(null) }, 'Cancelar'), h('button', { class: 'forte' }, 'Criar agente')));
  });
  if (!made) return;
  await loadAgents();
  openChat(made.name);
  if (made.newDir) offerReopen();
}
const offerReopen = () => toast('É o primeiro agente desta pasta. O Claude precisa reabrir a conversa para enxergar ele.', '', { label: 'Reabrir', run: () => startClaude(state?.main.tokens.output ? 'continue' : 'new', true) });

// O próprio Claude criou um agente. O convite para reabrir espera ele terminar de falar.
let reopen = false;
on('agent-made', async made => { reopen ||= made.newDir; await loadAgents(); });
on('state', s => { if (reopen && ['done', 'idle'].includes(s.main.status)) { reopen = false; offerReopen(); } });

export async function loadAgents() {
  const r = await call('agents:list');
  agents = r.agents; sprites = r.sprites;
  projectOpen = true;
  for (const c of cards.values()) c.el.remove();
  cards.clear();
  draw();
}

export async function talk(text) {
  // Com uma pergunta do Claude aberta, o que você escreve é a resposta dela.
  if (!target && await answerText(text)) return;
  await sendToClaude(target, text);
}

$('#alvo').onclick = () => openApp('agentes');
$('#todos-chats').onclick = openAllChats;
$('#novo-agente').onclick = attempt(newAgent);
on('state', s => { state = s; draw(); });
on('show-agent', visit);
