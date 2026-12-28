// A área de trabalho: ícones, janelas e barra. Cada função do zzz é um "aplicativo" que mora numa janela.
import { $, h } from './ui.js';
import { drawSprite, pixels } from './sprites.js';

const ICONS = {
  arquivos: ['.yyyyy......', 'yyyyyyy.....', 'yyyyyyyyyyyy', 'yttttttttttt', 'yyyyyyyyyyyy', 'yyyyyyyyyyyy', 'yyyyyyyyyyyy', 'yyyyyyyyyyyy', 'yyyyyyyyyyyy', 'tttttttttttt'],
  editor: ['wwwwwwwww...', 'wwwwwwwwws..', 'wvvwbbbwwss.', 'wwwwwwwwwwww', 'wwggggwrrwww', 'wwwwwwwwwwww', 'wwbbwyyyywww', 'wwwwwwwwwwww', 'wvvvwwwwwwww', 'wwwwwwwwwwww', 'wwggggwwwwww', 'wwwwwwwwwwww'],
  terminal: ['ssssssssssss', 'srsysgssssss', 'eeeeeeeeeeee', 'egeeeeeeeeee', 'eegeeeeeeeee', 'eeegeeeeeeee', 'eegeeeeeeeee', 'egeewwwweeee', 'eeeeeeeeeeee', 'ssssssssssss'],
  mudancas: ['rrrrrrgggggg', 'rrrrrrgggggg', 'rrrrrrggwggg', 'rwwwrrgwwwgg', 'rrrrrrggwggg', 'rrrrrrgggggg', 'rwwwrrgwwwgg', 'rrrrrrgggggg', 'rwwrrrgwwggg', 'rrrrrrgggggg'],
  git: ['bbb......ggg', 'bbb......ggg', 'bbb......ggg', '.s........s.', '.s........s.', '.s.......ss.', '.sssssssss..', '.s..........', '.s..........', 'yyy.........', 'yyy.........', 'yyy.........'],
  rodar: ['kkkkkkkkkkkk', 'kggggggggggk', 'kgggwggggggk', 'kgggwwgggggk', 'kgggwwwggggk', 'kgggwwwwgggk', 'kgggwwwggggk', 'kgggwwgggggk', 'kgggwggggggk', 'kggggggggggk', 'kkkkkkkkkkkk'],
  pipeline: ['...tttttt...', '...ttnntt...', '...ttnntt...', '...tttttt...', '...tttttt...', 'gggggggyyyyy', 'kkkkkkkkkkkk', 'kskkskkskksk', 'kkkkkkkkkkkk', '.s........s.', '.s........s.'],
  buscar: ['...sssss....', '..scccccs...', '.sccwwcccs..', '.scwwccccs..', '.scwcccccs..', '.scccccccs..', '..scccccs...', '...sssssnn..', '........nnn.', '.........nnn', '..........nn'],
};
export const appIcon = (id, size) => (APPS[id]?.icon ? APPS[id].icon(size) : id === 'claude' ? drawSprite({ oficio: '' }, size) : id === 'agentes' ? drawSprite({ oficio: 'lider' }, size)
  : `<svg width="${size}" height="${size}" viewBox="-1 -1 14 14" shape-rendering="crispEdges" aria-hidden="true">${pixels(0, Math.floor((12 - ICONS[id].length) / 2), ICONS[id])}</svg>`);

// Lugar e tamanho na primeira vez, em frações da área de trabalho (ou pixels, quando maior que 1).
const APPS = {
  arquivos: { title: 'Arquivos', at: [0.1, 0.05, 300, 0.68] },
  editor: { title: 'Editor', at: [0.18, 0.04, 0.42, 0.7] },
  claude: { title: 'Claude', at: [0.61, 0.04, 0.37, 0.72] },
  agentes: { title: 'Agentes', at: [0.2, 0.1, 580, 440] },
  terminal: { title: 'Terminal', at: [0.22, 0.32, 0.42, 0.4] },
  mudancas: { title: 'Alterações', at: [0.14, 0.1, 360, 420] },
  rodar: { title: 'Rodar', at: [0.16, 0.05, 0.46, 0.74] },
  git: { title: 'GitHub', at: [0.16, 0.06, 400, 0.74] },
  pipeline: { title: 'Pipeline', at: [0.14, 0.1, 0.62, 0.6] },
  buscar: { title: 'Buscar', at: [0.61, 0.04, 0.34, 0.72] },
};
const MIN_W = 260, MIN_H = 180;
const wins = new Map();
const badges = {};
let top = 10, key = null, onOpen = {};
const desk = $('#mesa');
const size = () => ({ W: desk.clientWidth, H: desk.clientHeight - 52 });

function persist() {
  if (!key) return;
  localStorage.setItem(key, JSON.stringify(Object.fromEntries([...wins].filter(([id]) => !APPS[id].icon).map(([id, w]) => [id, { box: w.extra ? { ...w.box, x: w.box.x + w.extra.x, w: w.box.w - w.extra.w } : w.box, open: w.open, min: w.min, max: w.max, z: w.z }]))));
}

function place(w) {
  const { W, H } = size();
  let b = w.box;
  if (w.max) b = { x: 0, y: 0, w: W, h: H };
  else {
    b.w = Math.max(MIN_W, Math.min(b.w, W)); b.h = Math.max(MIN_H, Math.min(b.h, H));
    // A barra de título nunca some da tela, senão a janela ficaria presa lá fora.
    b.x = Math.max(80 - b.w, Math.min(b.x, W - 80)); b.y = Math.max(0, Math.min(b.y, H - 34));
  }
  Object.assign(w.el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, zIndex: w.z });
  w.el.hidden = !w.open || w.min;
  w.el.classList.toggle('cheia', w.max);
  w.maxBtn.title = w.max ? 'Restaurar' : 'Aumentar';
  w.maxBtn.setAttribute('aria-label', w.maxBtn.title);
}

const visible = () => [...wins.entries()].filter(([, w]) => w.open && !w.min).sort((a, b) => b[1].z - a[1].z);
const front = () => visible()[0]?.[0];

function refresh() {
  const f = front();
  for (const [id, w] of wins) w.el.classList.toggle('ativa', id === f);
  document.querySelectorAll('#barra [data-app]').forEach(b => {
    const w = wins.get(b.dataset.app);
    b.classList.toggle('aberto', !!w?.open);
    b.classList.toggle('na-frente', b.dataset.app === f);
    if (APPS[b.dataset.app]?.icon) b.hidden = !w?.open;
  });
  // Com a área de trabalho limpa, os ícones já bastam.
  $('#barra').classList.toggle('escondida', ![...wins.values()].some(w => w.open));
  persist();
  dispatchEvent(new Event('janelas'));
}

// Encolhe até o ícone na barra, para o olho saber para onde a janela foi.
function animate(w, id, out) {
  const { width, height, left, top: y } = w.el.getBoundingClientRect();
  const to = document.querySelector(`#barra [data-app=${id}]`).getBoundingClientRect();
  const small = { transform: `translate(${to.x + to.width / 2 - left - width / 2}px, ${to.y - y - height / 2}px) scale(.08)`, opacity: 0.3 };
  const full = { transform: 'none', opacity: 1 };
  return w.el.animate(out ? [full, small] : [small, full], { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 170, easing: 'steps(6)' });
}
const hide = (w, id) => { if (w.el.hidden) return; animate(w, id, true).onfinish = () => place(w); };

export function openApp(id, { focus = true } = {}) {
  const w = wins.get(id), was = w.open && !w.min;
  w.open = true; w.min = false;
  if (!was || focus) w.z = ++top;
  place(w); refresh();
  if (!was) { animate(w, id, false); onOpen[id]?.(focus); }
}
export function closeApp(id) { const w = wins.get(id); hide(w, id); w.open = false; w.min = false; refresh(); }
export function minimize(id) { const w = wins.get(id); hide(w, id); w.min = true; refresh(); }
function toggleMax(id) { const w = wins.get(id); w.max = !w.max; w.z = ++top; place(w); refresh(); }
export const isOpen = id => { const w = wins.get(id); return w.open && !w.min; };
const fromBar = id => (front() === id ? minimize(id) : openApp(id));

export function setBadge(id, text) {
  badges[id] = text;
  document.querySelectorAll(`[data-app="${id}"] .selo`).forEach(b => { b.textContent = text || ''; b.hidden = !text; });
}

function drag(w, id, e, dir) {
  if (e.button !== 0) return;
  e.preventDefault();
  w.z = ++top; place(w); refresh();
  const from = { ...w.box }, sx = e.clientX, sy = e.clientY, target = e.currentTarget;
  const origin = desk.getBoundingClientRect();
  let snap = null, moved = false;
  target.setPointerCapture(e.pointerId);
  document.body.classList.add('arrastando');
  target.onpointermove = m => {
    const dx = m.clientX - sx, dy = m.clientY - sy;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    const { W, H } = size();
    if (!moved && !dir && w.max) {
      // Puxar uma janela cheia a solta debaixo do mouse, como no Windows.
      w.max = false;
      from.x = sx - origin.left - from.w * ((sx - origin.left) / W); from.y = 0;
    }
    moved = true;
    if (!dir) {
      w.box.x = from.x + dx; w.box.y = from.y + dy;
      const x = m.clientX - origin.left, y = m.clientY - origin.top;
      snap = y <= 2 ? 'max' : x <= 4 ? 'left' : x >= W - 4 ? 'right' : null;
      const g = $('#sombra-janela');
      g.hidden = !snap;
      if (snap) Object.assign(g.style, { left: snap === 'right' ? '50%' : 0, width: snap === 'max' ? '100%' : '50%', height: `${H}px` });
    } else {
      const b = w.box;
      if (dir.includes('e')) b.w = Math.max(MIN_W, from.w + dx);
      if (dir.includes('s')) b.h = Math.max(MIN_H, from.h + dy);
      if (dir.includes('w')) { b.w = Math.max(MIN_W, from.w - dx); b.x = from.x + from.w - b.w; }
      if (dir.includes('n')) { const y = Math.max(0, from.y + dy); b.h = Math.max(MIN_H, from.y + from.h - y); b.y = from.y + from.h - b.h; }
    }
    place(w);
  };
  const end = () => {
    target.onpointermove = target.onpointerup = target.onpointercancel = null;
    document.body.classList.remove('arrastando');
    $('#sombra-janela').hidden = true;
    const { W, H } = size();
    if (snap === 'max') { w.box = from; w.max = true; } else if (snap) w.box = { x: snap === 'left' ? 0 : W / 2, y: 0, w: W / 2, h: H };
    place(w); refresh();
  };
  target.onpointerup = end; target.onpointercancel = end;
}

function defaults(id) {
  const { W, H } = size(), [x, y, w, hh] = APPS[id].at;
  return { x: x * W, y: y * H, w: w > 1 ? w : w * W, h: hh > 1 ? hh : hh * H };
}

function build(id, body) {
  const app = APPS[id];
  const w = { open: false, min: false, max: false, z: 10, box: { x: 0, y: 0, w: 400, h: 300 } };
  const btn = (cls, label, run) => h('button', { class: cls, title: label, 'aria-label': label, onclick: run }, h('i', {}));
  w.maxBtn = btn('bt-max', 'Aumentar', () => toggleMax(id));
  const bar = h('header', { class: 'titulo', ondblclick: e => { if (!e.target.closest('button')) toggleMax(id); }, onpointerdown: e => { if (!e.target.closest('button')) drag(w, id, e, ''); } },
    h('span', { class: 'icone', svg: appIcon(id, 20) }), h('strong', {}, app.title), h('span', { class: 'extra' }, $(`[data-extra=${id}]`)),
    btn('bt-min', 'Minimizar', () => minimize(id)), w.maxBtn, btn('bt-x', 'Fechar', () => closeApp(id)));
  w.el = h('section', { class: 'janela', id: `janela-${id}`, role: 'region', 'aria-label': app.title, hidden: true }, bar, h('div', { class: 'miolo' }, body || $(`[data-corpo=${id}]`)),
    ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(d => h('div', { class: `puxa p-${d}`, onpointerdown: e => { if (!w.max) drag(w, id, e, d); } })));
  w.el.addEventListener('pointerdown', () => { if (front() !== id) { w.z = ++top; w.el.style.zIndex = w.z; refresh(); } }, true);
  wins.set(id, w);
  $('#janelas').append(w.el);
}

// Alarga a janela para caber uma barra ao lado, sem espremer o que já estava nela. Com 0, volta ao que era.
export function widen(id, px) {
  const w = wins.get(id), b = w.box, { W } = size();
  if (w.extra) { b.x += w.extra.x; b.w -= w.extra.w; w.extra = null; }
  if (px) { const add = Math.max(0, Math.min(px, W - b.w)), x = Math.min(add, Math.max(0, b.x)); b.x -= x; b.w += add; w.extra = { x, w: add }; }
  place(w); refresh();
}

// Janelas que só existem enquanto são usadas, como o chat de um agente.
export function addWindow(id, app, body) {
  APPS[id] = app;
  build(id, body);
  wins.get(id).box = defaults(id);
  $('#barra .limpar').before(h('button', { 'data-app': id, title: app.title, 'aria-label': app.title, hidden: true, onclick: () => fromBar(id) }, h('span', { svg: app.icon(28) })));
}
export function removeWindow(id) {
  wins.get(id)?.el.remove(); wins.delete(id); delete APPS[id];
  document.querySelector(`#barra [data-app=${id}]`)?.remove();
  refresh();
}
export function tile(ids) {
  const { W, H } = size(), cols = Math.min(ids.length, Math.max(1, Math.floor(W / 320)), ids.length > 3 ? Math.ceil(ids.length / 2) : 3), rows = Math.ceil(ids.length / cols);
  ids.forEach((id, i) => { const w = wins.get(id); w.max = false; w.z = ++top; w.box = { x: (i % cols) * W / cols + 4, y: Math.floor(i / cols) * H / rows + 4, w: W / cols - 10, h: H / rows - 10 }; place(w); });
  refresh();
}

function wallpaper() {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const r = (x, y, w, hh, f, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" fill="${f}" ${extra}/>`;
  let s = r(0, 0, 320, 180, '#13211f') + r(0, 70, 320, 110, '#152623') + r(0, 105, 320, 75, '#182b27');
  for (let i = 0; i < 80; i++) s += r(Math.floor(rnd() * 320), Math.floor(rnd() * 110), 1, 1, rnd() > 0.8 ? '#f2c14e' : '#5d7d73', i % 5 ? '' : 'class="estrela"');
  ['..wwww..', '.wwwwww.', 'wwwwtwww', 'wwtwwwww', 'wwwwwwww', 'wwwwwtww', '.wtwwww.', '..wwww..'].forEach((row, y) => [...row].forEach((c, x) => { if (c !== '.') s += r(262 + x * 2, 18 + y * 2, 2, 2, c === 'w' ? '#e9dfc4' : '#cdbf9b'); }));
  const hill = (baseY, amp, len, off, color, topColor) => { for (let x = 0; x < 320; x += 4) { const y = Math.round((baseY + Math.sin((x + off) / len) * amp + Math.sin((x + off) / (len / 2.7)) * amp / 3) / 2) * 2; s += r(x, y, 4, 180 - y, color) + r(x, y, 4, 2, topColor); } };
  hill(130, 12, 46, 30, '#1b332d', '#234239');
  hill(152, 7, 60, 120, '#234439', '#34614e');
  return `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMax slice" shape-rendering="crispEdges">${s}</svg>`;
}

export function initDesk({ open }) {
  onOpen = open;
  $('#papel').innerHTML = wallpaper();
  Object.keys(APPS).forEach(id => build(id));
  const all = Object.entries(APPS).map(([id, a]) => [id, a.title]);
  const seal = id => h('b', { class: 'selo', hidden: !badges[id] }, badges[id] || '');
  $('#icones').replaceChildren(...all.map(([id, t]) => h('button', { 'data-app': id, onclick: () => openApp(id) }, h('span', { svg: appIcon(id, 48) }), seal(id), h('span', { class: 'nome-app' }, t))));
  $('#barra').replaceChildren(...all.map(([id, t]) => h('button', { 'data-app': id, title: t, 'aria-label': t, onclick: () => fromBar(id) }, h('span', { svg: appIcon(id, 28) }), seal(id))),
    h('button', { class: 'limpar', title: 'Minimizar tudo', 'aria-label': 'Minimizar tudo', onclick: () => { for (const [id, w] of wins) if (w.open && !w.min) minimize(id); } }, h('i', {})));
  addEventListener('resize', () => { for (const w of wins.values()) place(w); });
}

// Cada projeto lembra como você deixou as janelas.
export function loadLayout(root) {
  key = null;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(`janelas:${root.toLowerCase()}`)) || {}; } catch {}
  for (const [id, w] of wins) {
    const s = saved[id];
    Object.assign(w, { extra: null, open: !!s?.open, min: !!s?.min, max: !!s?.max, z: s?.z || 10, box: s?.box || defaults(id) });
    top = Math.max(top, w.z);
    place(w);
  }
  key = `janelas:${root.toLowerCase()}`;
  refresh();
  for (const [id] of visible().reverse()) onOpen[id]?.(false);
}
