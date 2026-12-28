export const $ = s => document.querySelector(s);
export const { call, send } = window.zzz;
// O retorno não pode voltar para o processo principal: abas do editor não são copiáveis.
export const on = (ch, fn) => window.zzz.on(ch, (...a) => { fn(...a); });

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'svg') el.innerHTML = v; // só recebe os bichinhos desenhados pelo próprio app
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}

export const base = p => p.split(/[\\/]/).pop();
export const ext = p => (/\.([^.\\/]+)$/.exec(p)?.[1] || '').toLowerCase();
export const midia = p => `zzz://app/__midia?p=${encodeURIComponent(p)}&t=${Date.now()}`;

export const project = { root: null, name: '' };
export const rel = p => (project.root && p.toLowerCase().startsWith(project.root.toLowerCase()) ? p.slice(project.root.length).replace(/^[\\/]+/, '').replace(/\\/g, '/') : p);
export const samePath = (a, b) => a.toLowerCase() === b.toLowerCase();

export function toast(text, kind = '', action) {
  const el = h('div', { class: `recado ${kind}` }, h('span', {}, text),
    action && h('button', { onclick: () => { el.remove(); action.run(); } }, action.label));
  $('#recados').append(el);
  setTimeout(() => el.remove(), action ? 12000 : 5000);
}

export const attempt = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, 'erro'); } };

export function modal(build) {
  const d = $('#janela');
  return new Promise(resolve => {
    const close = v => { d.close(); d.replaceChildren(); resolve(v); };
    d.replaceChildren(build(close));
    d.oncancel = e => { e.preventDefault(); close(null); };
    d.showModal();
    d.querySelector('[autofocus]')?.select?.();
  });
}

export const ask = (title, value = '', label = 'Salvar', hint = '') => modal(close => {
  const input = h('input', { value, autofocus: true, 'aria-label': title });
  return h('form', { onsubmit: e => { e.preventDefault(); close(input.value.trim() || null); } },
    h('h3', {}, title), hint && h('p', {}, hint), input,
    h('div', { class: 'botoes' }, h('button', { type: 'button', onclick: () => close(null) }, 'Cancelar'), h('button', { class: 'forte' }, label)));
});

export const confirmBox = (title, text, buttons) => modal(close => h('div', {}, h('h3', {}, title), h('p', {}, text),
  h('div', { class: 'botoes' }, h('button', { onclick: () => close(null) }, 'Cancelar'),
    buttons.map(b => h('button', { class: b.kind || '', onclick: () => close(b.id) }, b.label)))));

export function menu(x, y, items) {
  const m = $('#menu');
  m.replaceChildren(...items.filter(Boolean).map(i => h('button', { role: i.on == null ? 'menuitem' : 'menuitemradio', 'aria-checked': i.on == null ? null : String(i.on), class: i.kind || '', onclick: () => { m.hidden = true; i.run(); } }, i.label, i.hint && h('small', {}, i.hint))));
  m.hidden = false;
  m.style.left = `${Math.min(x, innerWidth - m.offsetWidth - 8)}px`;
  m.style.top = `${Math.min(y, innerHeight - m.offsetHeight - 8)}px`;
}
addEventListener('pointerdown', e => { if (!e.target.closest('#menu')) $('#menu').hidden = true; });
addEventListener('keydown', e => { if (e.key === 'Escape') $('#menu').hidden = true; });

const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
export const short = n => compact.format(n);
export const bytes = n => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`).replace('.', ',');
