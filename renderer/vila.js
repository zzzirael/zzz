// O cenário vivo: um olhar basta para saber quem trabalha, quem espera você, quem terminou e quem dorme.
import { $, h, base, short } from './ui.js';
import { drawSprite, pixels } from './sprites.js';

const folk = new Map(), seen = new Map();
let hooks = {};
export const initVillage = h2 => { hooks = h2; };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const Z = `<svg class="zes" width="30" height="33" viewBox="0 0 10 11" shape-rendering="crispEdges" aria-hidden="true"><g class="ze">${pixels(0, 8, ['yyy', '.y.', 'yyy'])}</g><g class="ze">${pixels(4, 1, ['yyyyy', '...y.', '..y..', '.y...', 'yyyyy'])}</g></svg>`;
const icon = (rows, size) => `<svg width="${size}" height="${size}" viewBox="0 0 12 12" shape-rendering="crispEdges" aria-hidden="true">${pixels(0, 0, rows)}</svg>`;
const PAGE = ['.wwwwwww....', '.wwwwwwws...', '.wbbbwwwss..', '.wwwwwwwwww.', '.wggggwrrww.', '.wwwwwwwwww.', '.wyywbbbbww.', '.wwwwwwwwww.', '.wvvvvwwwww.', '.wwwwwwwwww.'];
const MAIL = ['............', '............', 'wwwwwwwwwwww', 'wswwwwwwwwsw', 'wwswwwwwwsww', 'wwwswwwwswww', 'wwwwsrrswwww', 'wwwwwrrwwwww', 'wwwwwwwwwwww', 'wwwwwwwwwwww'];

function build(p) {
  const v = { key: JSON.stringify(p.sprite), bubble: h('span', { class: 'fala', hidden: true }), bar: h('i', {}), was: 'idle' };
  v.track = h('span', { class: 'trilho', hidden: true }, v.bar);
  v.el = h('button', { class: 'morador', onclick: () => { seen.set(p.name, v.ended); hooks.pick(p.name); }, oncontextmenu: e => { e.preventDefault(); hooks.options(p.name, e.clientX, e.clientY); },
    ondragover: e => { e.preventDefault(); v.el.classList.add('recebendo'); }, ondragleave: () => v.el.classList.remove('recebendo'),
    ondrop: e => { e.preventDefault(); v.el.classList.remove('recebendo'); const t = e.dataTransfer.getData('text/plain'); if (t.startsWith('@')) hooks.give(p.name, t); } },
  v.bubble, h('span', { class: 'boneco', svg: drawSprite(p.sprite, 80) + Z }), h('span', { class: 'plaquinha' }, p.title), v.track);
  return v;
}

export function drawVillage(people) {
  for (const [n, v] of folk) if (!people.some(p => p.name === n)) { v.el.remove(); folk.delete(n); }
  people.forEach((p, i) => {
    let v = folk.get(p.name);
    if (v && v.key !== JSON.stringify(p.sprite)) { v.el.remove(); v = null; }
    if (!v) folk.set(p.name, v = build(p));
    if ($('#vila').children[i] !== v.el) $('#vila').insertBefore(v.el, $('#vila').children[i] || null);
    v.ended = p.last?.endedAt;
    // O ✓ fica até você clicar nele; depois o agente volta a dormir.
    const status = ['done', 'error'].includes(p.status) && seen.get(p.name) === v.ended ? 'idle' : p.status === 'off' ? 'idle' : p.status;
    const pr = p.last?.progress, busy = status === 'working' || status === 'waiting';
    v.el.dataset.estado = status;
    v.bubble.hidden = status === 'idle';
    v.bubble.textContent = status === 'working' ? p.last.action : status === 'waiting' ? '? Preciso de você' : status === 'error' ? '! Deu erro'
      : status === 'done' ? `✓ Pronto${p.files.length ? `, ${p.files.length} ${p.files.length === 1 ? 'arquivo' : 'arquivos'}` : ''}` : '';
    v.track.hidden = !busy;
    v.track.classList.toggle('solto', !pr);
    v.bar.style.width = pr ? `${Math.max(6, pr.done / pr.total * 100)}%` : '';
    const total = p.tokens.fresh + p.tokens.output;
    v.el.title = [status === 'waiting' ? p.last.waiting : busy ? `${p.last.action}${pr ? ` (${pr.done} de ${pr.total})` : ''}` : 'Clique para conversar', total && `${short(total)} tokens`].filter(Boolean).join('\n');
    if (status === 'working' && v.was === 'idle' && p.name !== 'main') mail(v.el);
    v.was = status;
  });
}

const spot = el => { const a = el.querySelector('.boneco').getBoundingClientRect(), b = $('#mesa').getBoundingClientRect(); return { x: a.x - b.x + a.width / 2, y: a.y - b.y }; };

export const anchor = name => { const v = folk.get(name); return v && spot(v.el); };

// O Claude chamou alguém: uma carta voa até o agente.
function mail(to) {
  const from = folk.get('main')?.el;
  if (!from || calm.matches) return;
  const a = spot(from), b = spot(to), el = h('span', { class: 'voador', svg: icon(MAIL, 30) });
  $('#vila').after(el);
  const at = (x, y) => `translate(${x - 15}px, ${y}px)`;
  el.animate([{ transform: at(a.x, a.y) }, { transform: at((a.x + b.x) / 2, Math.min(a.y, b.y) - 90) }, { transform: at(b.x, b.y) }], { duration: 800, easing: 'steps(16)' }).onfinish = () => el.remove();
}

// Um arquivo mudou: ele salta de cima de quem mexeu. Clicar mostra o antes e depois.
export function fileFlash(name, file, onclick) {
  const v = folk.get(name);
  if (!v) return;
  const p = spot(v.el);
  document.querySelectorAll('.arquivo-voa').forEach(e => { if (e.dataset.de === name) e.remove(); });
  const el = h('button', { class: 'arquivo-voa', 'data-de': name, title: 'Ver o antes e depois', onclick: () => { el.remove(); onclick(); } }, h('span', { svg: icon(PAGE, 26) }), base(file));
  el.style.left = `${p.x}px`; el.style.top = `${Math.max(46, p.y - 76)}px`;
  $('#vila').after(el);
  setTimeout(() => el.remove(), 6000);
}
