// Aplicativo Buscar: acha um texto em todos os arquivos do projeto e abre na linha certa.
import { $, h, call, attempt, base, rel, project } from './ui.js';
import { openApp } from './janelas.js';
import { open, saveAll, selectedText } from './editor.js';

let exact = false, timer, turn = 0;
const input = h('input', { 'aria-label': 'Texto para procurar', placeholder: 'Procurar no projeto inteiro', spellcheck: 'false', oninput: () => { clearTimeout(timer); timer = setTimeout(run, 180); }, onkeydown: e => {
  if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); run(); }
  if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector('.achado')?.focus(); }
} });
const caseBtn = h('button', { 'aria-pressed': 'false', title: 'Diferenciar maiúsculas de minúsculas', onclick: () => { exact = !exact; caseBtn.setAttribute('aria-pressed', exact); run(); } }, 'Aa');
const count = h('p', { class: 'nota', role: 'status' });
const list = h('div', { class: 'achados-texto', onkeydown: e => {
  const all = [...list.querySelectorAll('.achado')], i = all.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') all[i + 1]?.focus(); else if (e.key === 'ArrowUp') (all[i - 1] || input).focus(); else return;
  e.preventDefault();
} });
$('#buscar').replaceChildren(h('div', { class: 'buscar-topo' }, input, caseBtn), count, list);
const hint = 'Digite uma palavra, um nome de função ou um pedaço de frase.';
count.textContent = hint;

const run = attempt(async () => {
  const mine = ++turn, q = input.value;
  if (!q.trim()) { list.replaceChildren(); count.textContent = hint; call('fs:search', ''); return; }
  const r = await call('fs:search', q, exact);
  if (!r || mine !== turn) return;
  count.textContent = !r.total ? 'Nenhum arquivo tem esse texto.' : r.more ? 'Muitos resultados. Mostrando os primeiros; escreva mais para afinar.'
    : `${r.total} ${r.total === 1 ? 'resultado' : 'resultados'} em ${r.files.length} ${r.files.length === 1 ? 'arquivo' : 'arquivos'}`;
  list.replaceChildren(...r.files.map(f => h('details', { open: true }, h('summary', { title: rel(f.file) }, h('b', {}, base(f.file)), h('small', {}, rel(f.file).split('/').slice(0, -1).join('/')), h('span', { class: 'quantos' }, String(f.total))),
    f.hits.map(x => h('button', { class: 'achado', onclick: attempt(() => open(f.file, { line: x.line, col: x.col, length: x.hit.length, pin: true })) }, h('i', {}, String(x.line)), h('span', {}, x.before, h('mark', {}, x.hit), x.after))))));
  list.scrollTop = 0;
});

// A busca lê o disco, então o que você acabou de digitar precisa estar salvo.
export const openSearch = attempt(async () => {
  if (!project.root || $('#janela').open) return;
  const picked = selectedText();
  await saveAll();
  openApp('buscar');
  if (picked && !picked.includes('\n')) input.value = picked;
  input.focus(); input.select();
  if (input.value) run();
});
export function resetSearch() { turn++; input.value = ''; list.replaceChildren(); count.textContent = hint; }
export const focusSearch = focus => { if (focus) input.focus(); };
