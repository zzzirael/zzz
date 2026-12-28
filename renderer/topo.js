// Canto direito da barra de cima, sempre à vista: limite do Claude, conta do GitHub e avisos.
import { $, h, call, on, attempt, menu } from './ui.js';
import { openApp, appIcon } from './janelas.js';
import { onAccount } from './gitpane.js';

const NAME = { five_hour: ['5 h', 'Limite de 5 horas'], seven_day: ['Semana', 'Limite da semana'] };
let limits = { windows: {} }, open = false;

const sameDay = (a, b) => a.toDateString() === b.toDateString();
export function when(ms, now = Date.now()) {
  const d = new Date(ms), t = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (sameDay(d, new Date(now))) return `hoje às ${t}`;
  if (sameDay(d, new Date(now + 864e5))) return `amanhã às ${t}`;
  return `${d.toLocaleDateString('pt-BR', { weekday: 'long' })}, ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}, às ${t}`;
}
function left(ms, now = Date.now()) {
  const m = Math.max(1, Math.round((ms - now) / 6e4)), days = Math.floor(m / 1440), hours = Math.floor(m % 1440 / 60);
  return days ? `faltam ${days} d ${hours} h` : hours ? `faltam ${hours} h ${m % 60} min` : `faltam ${m} min`;
}
const level = n => (n >= 90 ? 'alto' : n >= 70 ? 'medio' : 'baixo');
const bar = n => h('span', { class: 'medidor', 'data-nivel': level(n) }, h('i', { style: `width:${Math.min(100, n)}%` }));

const chip = h('button', { id: 'limite', 'aria-expanded': 'false', onclick: () => { open = !open; draw(); } });
const panel = h('div', { id: 'limite-painel', role: 'region', 'aria-label': 'Limite do Claude', hidden: true });
function draw() {
  const list = Object.keys(NAME).filter(k => limits.windows[k]).map(k => [k, limits.windows[k]]);
  chip.replaceChildren(...(list.length ? list.map(([k, w]) => h('span', { class: 'cota' }, NAME[k][0], bar(w.used), h('b', {}, `${Math.round(w.used)}%`))) : ['Limite do Claude']));
  chip.title = list.length ? list.map(([k, w]) => `${NAME[k][1]}: ${Math.round(w.used)}% usado${w.resets ? `, reseta ${when(w.resets)}` : ''}`).join('\n') : 'Quanto do seu plano já foi usado';
  chip.setAttribute('aria-expanded', open);
  panel.hidden = !open;
  if (!open) return;
  panel.replaceChildren(h('h3', {}, 'Limite do Claude'),
    ...(list.length ? list.map(([k, w]) => h('div', { class: 'cota-grande' }, h('strong', {}, NAME[k][1]), h('b', {}, `${Math.round(w.used)}% usado`), bar(w.used),
      h('small', {}, w.renewed ? 'Já resetou. O novo valor chega na próxima resposta do Claude.' : w.resets ? `Reseta ${when(w.resets)} (${left(w.resets)})` : 'O Claude não informou quando reseta.')))
      : [h('p', {}, 'Aparece depois da primeira resposta do Claude aqui no zzz. O Claude Code só informa isso em contas com assinatura.')]),
    limits.context != null ? h('div', { class: 'cota-grande' }, h('strong', {}, 'Memória desta conversa'), h('b', {}, `${Math.round(limits.context)}% cheia`), bar(limits.context), h('small', {}, 'Quando enche, o Claude resume a conversa. Para resumir antes, envie /compact.')) : '',
    limits.at && list.length ? h('small', { class: 'medido' }, `Medido ${when(limits.at)}. O uso em outros lugares entra na próxima resposta.`) : '');
}
addEventListener('pointerdown', e => { if (open && !e.target.closest('#limite, #limite-painel')) { open = false; draw(); } });
addEventListener('keydown', e => { if (open && e.key === 'Escape') { open = false; draw(); chip.focus(); } });
on('limits', l => { limits = l; draw(); });
// O tempo passa mesmo sem o Claude responder.
setInterval(async () => { limits = await call('limits:get').catch(() => limits); draw(); }, 60000);

const account = h('button', { id: 'conta', onclick: () => openApp('git') });
onAccount(me => {
  account.classList.toggle('chamando', !me);
  account.title = me ? `Seu GitHub: ${me.login}` : 'Ligar sua conta do GitHub ao zzz';
  account.replaceChildren(me?.avatar ? h('img', { src: me.avatar, alt: '' }) : h('span', { svg: appIcon('git', 20) }), me === undefined ? 'GitHub' : me ? me.login : 'Entrar no GitHub');
});

const bell = h('button', { id: 'sino', title: 'Avisos quando você está em outra janela', 'aria-label': 'Avisos', onclick: attempt(async () => {
  const a = await call('alerts:get'), r = bell.getBoundingClientRect();
  const set = next => attempt(async () => paintBell(await call('alerts:set', next)));
  menu(r.left - 120, r.bottom + 4, [
    { label: 'Avisar com som', hint: 'Um Claudinho aparece no canto da tela e toca', on: a.popup && a.sound, run: set({ popup: true, sound: true }) },
    { label: 'Avisar sem som', hint: 'Só o Claudinho', on: a.popup && !a.sound, run: set({ popup: true, sound: false }) },
    { label: 'Não avisar', on: !a.popup, run: set({ popup: false, sound: false }) }]);
}) });
const paintBell = a => {
  const rows = ['....y....', '...yyy...', '..yyyyy..', '..yyyyy..', '..yyyyy..', '.yyyyyyy.', '.........', '....y....'], c = a.popup ? '#f2c14e' : '#6f857c';
  bell.innerHTML = `<svg width="20" height="18" viewBox="0 0 9 8" shape-rendering="crispEdges" aria-hidden="true">${rows.flatMap((r, y) => [...r].map((p, x) => (p === 'y' ? `<rect x="${x}" y="${y}" width="1" height="1" fill="${c}"/>` : ''))).join('')}${a.popup ? '' : '<path d="M0 0L9 8" stroke="#f0927a" stroke-width="1.2"/>'}</svg>`;
};

$('#topo').append(h('span', { class: 'folga' }), chip, account, bell);
document.body.append(panel);
limits = await call('limits:get').catch(() => limits);
draw();
paintBell(await call('alerts:get'));
