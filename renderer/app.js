import { $, h, call, send, on, project, rel, base, ext, toast, attempt, ask, confirmBox, menu, modal, midia } from './ui.js';
import { initEditor, open, openDiff, edited, filesChanged, renamed, closeAll, saveAll, tabs, onEditor, kindOf, prefs, current } from './editor.js';
import { onStep, ensureClaude, ensureShell, resetTerms } from './terms.js';
import { initDesk, loadLayout, openApp, setBadge } from './janelas.js';
import { loadAgents, talk, who } from './crew.js';
import { refreshGit, clone, loadAccount, onAccount } from './gitpane.js';
import { loadRun, resetRun } from './rodar.js';
import { openSearch, focusSearch, resetSearch } from './buscar.js';
import { loadPipeline, resetPipeline } from './pipeline.js';
import { openSide, resetSide } from './lado.js';
import './pedidos.js';
import { resetTalk } from './papo.js';
import { modeButton } from './modos.js';
import { resetChats } from './chats.js';
import { fileFlash } from './vila.js';
import { drawSprite, drawLogo, OFICIOS } from './sprites.js';

// ---------- árvore de arquivos ----------
const expanded = new Set(), touched = new Map();
let showHidden = false, selected = null, drawing = 0;
const KIND = { image: 'img', audio: 'som', video: 'vid' };
const COLOR = { js: '#f2cf5b', ts: '#6fa8dc', jsx: '#6fd0e0', tsx: '#6fd0e0', lua: '#7f9be0', luau: '#7f9be0', py: '#74a9d8', css: '#c58ad0', html: '#e88a5e', json: '#d9b45b', md: '#a9beb6', cs: '#8cc26c', gd: '#5fb7c4' };
const badge = name => KIND[kindOf(name)] || ext(name).slice(0, 4) || '·';

async function drawTree() {
  const turn = ++drawing;
  const rows = [];
  const walk = async (dir, depth) => {
    let items;
    try { items = await call('fs:list', dir, showHidden); } catch { return; }
    if (!items.length && depth) rows.push(h('div', { class: 'no vazia', style: `--n:${depth}` }, 'Pasta vazia'));
    for (const i of items) {
      const isOpen = i.dir && expanded.has(i.path);
      const by = touched.get(i.path.toLowerCase());
      rows.push(h('div', { class: `no ${i.dir ? 'pasta' : ''} ${isOpen ? 'aberta' : ''} ${selected === i.path ? 'on' : ''}`, style: `--n:${depth}`, role: 'treeitem', 'aria-expanded': i.dir ? String(isOpen) : null, draggable: 'true', 'data-p': i.path, title: rel(i.path),
        onclick: attempt(() => { selected = i.path; return i.dir ? toggle(i.path) : open(i.path).finally(mark); }),
        ondblclick: attempt(() => !i.dir && open(i.path, { pin: true })),
        ondragstart: e => e.dataTransfer.setData('text/plain', `@${rel(i.path)}`),
        oncontextmenu: e => { e.preventDefault(); selected = i.path; mark(); fileMenu(i, e.clientX, e.clientY); } },
      i.dir ? h('span', { class: 'seta' }) : kindOf(i.name) === 'image' ? h('img', { class: 'mini', src: midia(i.path), loading: 'lazy', alt: '' }) : h('span', { class: 'tipo', style: `--c:${COLOR[ext(i.name)] || '#8fa69d'}` }, badge(i.name)),
      h('span', { class: 'rotulo' }, i.name), by && h('span', { class: 'mexeu', title: `${who(by).title} mexeu aqui`, svg: who(by).svg(20) })));
      if (isOpen) await walk(i.path, depth + 1);
    }
  };
  await walk(project.root, 0);
  if (turn !== drawing) return;
  const top = $('#arvore').scrollTop;
  $('#arvore').replaceChildren(...(rows.length ? rows : [h('p', { class: 'nota' }, 'O projeto está vazio. Crie um arquivo ou peça algo ao Claude.')]));
  $('#arvore').scrollTop = top;
}
const mark = () => document.querySelectorAll('#arvore .no').forEach(n => n.classList.toggle('on', n.dataset.p === selected));
const toggle = p => { if (!expanded.delete(p)) expanded.add(p); return drawTree(); };

$('#arvore').onkeydown = e => {
  const rows = [...document.querySelectorAll('#arvore .no[data-p]')], i = rows.findIndex(r => r.dataset.p === selected), row = rows[i];
  const go = r => { if (r) { selected = r.dataset.p; mark(); r.scrollIntoView({ block: 'nearest' }); } };
  if (e.key === 'ArrowDown') go(rows[i + 1]); else if (e.key === 'ArrowUp') go(rows[Math.max(0, i - 1)]);
  else if (e.key === 'ArrowRight' && row?.classList.contains('pasta') && !row.classList.contains('aberta')) row.click();
  else if (e.key === 'ArrowLeft' && row?.classList.contains('aberta')) row.click();
  else if (e.key === 'Enter') row?.click(); else return;
  e.preventDefault();
};

const targetDir = () => { const row = [...document.querySelectorAll('#arvore .no')].find(n => n.dataset.p === selected); return !row ? project.root : row.classList.contains('pasta') ? selected : selected.replace(/[\\/][^\\/]+$/, ''); };
const create = attempt(async (dir, isDir) => {
  const name = await ask(isDir ? 'Nova pasta' : 'Novo arquivo', '', 'Criar', `Em ${rel(dir) || project.name}`);
  if (!name) return;
  const p = await call('fs:create', dir, name, isDir);
  if (dir !== project.root) expanded.add(dir);
  selected = p;
  await drawTree();
  if (!isDir) open(p, { pin: true });
});
document.querySelectorAll('[data-novo]').forEach(b => { b.onclick = () => create(targetDir(), b.dataset.novo === 'pasta'); });
$('#ocultos').onclick = e => { showHidden = !showHidden; e.target.setAttribute('aria-pressed', showHidden); drawTree(); };

function fileMenu(i, x, y) {
  menu(x, y, [
    i.dir && { label: 'Novo arquivo aqui', run: () => create(i.path, false) }, i.dir && { label: 'Nova pasta aqui', run: () => create(i.path, true) },
    { label: 'Mencionar na conversa', run: () => mention(`@${rel(i.path)}`) },
    { label: 'Renomear', run: attempt(async () => { const n = await ask('Renomear', i.name); if (n && n !== i.name) { const to = await call('fs:rename', i.path, n); renamed(i.path, to); drawTree(); } }) },
    { label: 'Mostrar no Windows', run: attempt(() => call('fs:reveal', i.path)) },
    { label: 'Mover para a Lixeira', kind: 'perigo', run: attempt(async () => {
      if (await confirmBox(`Mover ${i.name} para a Lixeira?`, i.dir ? 'A pasta vai com tudo que tem dentro. Dá para restaurar pela Lixeira do Windows.' : 'Dá para restaurar pela Lixeira do Windows.', [{ id: 1, label: 'Mover para a Lixeira', kind: 'perigo' }])) { await call('fs:trash', i.path); renamed(i.path, null); drawTree(); }
    }) }]);
}

addEventListener('revelar', async e => {
  const parts = e.detail.split('/');
  let p = project.root;
  for (const [i, part] of parts.entries()) { p += `\\${part}`; if (i < parts.length - 1) expanded.add(p); }
  selected = p;
  openApp('arquivos');
  await drawTree();
  document.querySelector('#arvore .on')?.scrollIntoView({ block: 'center' });
});

// ---------- alterações ----------
async function drawChanges() {
  const list = await call('changes:list').catch(() => []);
  setBadge('mudancas', list.length || '');
  const refresh = () => { drawChanges(); drawTree(); };
  const follow = h('label', { class: 'liga' }, h('input', { type: 'checkbox', checked: prefs.follow, onchange: e => { prefs.follow = e.target.checked; } }), 'Abrir o arquivo quando um agente mexer');
  $('#mudancas').replaceChildren(follow, ...(list.length ? [
    ...list.map(c => h('div', { class: 'mudanca' }, h('span', { svg: who(c.by).svg(30), title: who(c.by).title }),
      h('button', { class: 'arquivo', title: rel(c.file), onclick: attempt(() => openDiff(c.file, `${base(c.file)} (antes e depois)`, () => call('changes:get', c.file))) }, h('b', {}, base(c.file)), h('small', {}, c.gone ? 'apagado' : c.isNew ? 'arquivo novo' : `por ${who(c.by).title}`)),
      h('button', { onclick: attempt(async () => { await call('changes:accept', c.file); refresh(); }) }, 'Aceitar'),
      h('button', { onclick: attempt(async () => {
        if (tabs.some(t => t.dirty && t.path.toLowerCase() === c.file.toLowerCase())) return toast('Salve ou descarte suas alterações nesse arquivo antes de desfazer.', 'erro');
        if (await confirmBox(`Desfazer ${base(c.file)}?`, c.isNew ? 'O arquivo novo vai para a Lixeira.' : 'O arquivo volta a ser como era antes de o Claude mexer. Edições suas feitas depois disso também se perdem.', [{ id: 1, label: 'Desfazer', kind: 'perigo' }])) { await call('changes:undo', c.file); refresh(); }
      }) }, 'Desfazer'))),
    h('button', { class: 'todas', onclick: attempt(async () => { await call('changes:accept'); refresh(); }) }, 'Aceitar todas')]
    : [h('p', { class: 'nota' }, 'O que o Claude e os agentes editarem aparece aqui, com antes e depois.')]));
}

// ---------- conversa ----------
const msg = $('#mensagem');
export function mention(text) { msg.setRangeText(`${text} `, msg.selectionStart, msg.selectionEnd, 'end'); msg.focus(); }
$('#conversa').onsubmit = async e => {
  e.preventDefault();
  const text = msg.value;
  if (!text.trim()) return;
  const btw = /^\s*\/btw(?:\s+([\s\S]*))?$/i.exec(text);
  if (btw) { msg.value = ''; return openSide(btw[1] || ''); }
  // O Claude lê do disco, então o que você editou precisa estar salvo.
  if (!(await saveAll())) return;
  try { msg.value = ''; await talk(text); } catch (x) { msg.value = msg.value || text; toast(x.message, 'erro'); }
};
msg.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#conversa').requestSubmit(); } };
msg.ondragover = e => e.preventDefault();
msg.ondrop = e => { const t = e.dataTransfer.getData('text/plain'); if (t.startsWith('@')) { e.preventDefault(); mention(t); } };

$('#conversa .alvo').insertBefore(modeButton(), $('#contexto'));
onStep(text => { $('#etapa').textContent = text; });
let share = true;
const chip = $('#contexto');
function drawChip(s) {
  chip.hidden = !s?.file;
  if (!s?.file) return;
  chip.textContent = `${share ? 'Vendo com você:' : 'Não está vendo:'} ${base(s.file)}${s.selection ? `, linhas ${s.selection.start} a ${s.selection.end}` : ''}`;
  chip.title = share ? 'O Claude recebe junto o arquivo aberto e o trecho selecionado. Clique para parar.' : 'Clique para o Claude voltar a ver o arquivo aberto.';
}
let lastState = null;
onEditor(s => { lastState = s; drawChip(s); });
chip.onclick = async () => { share = !share; chip.setAttribute('aria-pressed', share); await call('editor:share', share); drawChip(lastState); };

// ---------- ir para arquivo ----------
async function quickOpen() {
  if (!project.root || $('#janela').open) return;
  const files = await call('fs:all');
  const p = await modal(close => {
    const list = h('div', { class: 'achados' });
    let hits = [], at = 0;
    const score = (f, q) => { const n = f.toLowerCase(), b = base(n); if (b === q) return 0; if (b.startsWith(q)) return 1; if (b.includes(q)) return 2; if (n.includes(q)) return 3; let i = 0; for (const c of n) if (c === q[i]) i++; return i === q.length ? 4 : 9; };
    const paint = () => list.replaceChildren(...(hits.length ? hits.map((f, i) => h('button', { type: 'button', class: i === at ? 'on' : '', onclick: () => close(f) }, h('b', {}, base(f)), h('small', {}, f))) : [h('p', { class: 'nota' }, 'Nenhum arquivo com esse nome.')]));
    const search = () => { const q = input.value.trim().toLowerCase().replace(/\\/g, '/'); hits = files.map(f => [q ? score(f, q) : 3, f]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1].length - b[1].length).slice(0, 12).map(x => x[1]); at = 0; paint(); };
    const input = h('input', { autofocus: true, placeholder: 'Nome do arquivo', 'aria-label': 'Nome do arquivo', oninput: () => search(), onkeydown: e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); at = Math.max(0, Math.min(hits.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))); paint(); } } });
    search();
    return h('form', { class: 'largo', onsubmit: e => { e.preventDefault(); if (hits[at]) close(hits[at]); } }, input, list);
  });
  if (p) await open(`${project.root}\\${p.replace(/\//g, '\\')}`, { pin: true });
}
addEventListener('keydown', e => {
  if (e.ctrlKey && e.key.toLowerCase() === 'p') { e.preventDefault(); e.stopPropagation(); attempt(quickOpen)(); }
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); openSearch(); }
  if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); if (current()?.dirty) saveAll(); }
}, true);

// ---------- projeto ----------
async function enter(p) {
  if (!p) return;
  Object.assign(project, p);
  document.title = `${p.name} - zzz`;
  $('#inicio').hidden = true;
  $('#projeto').replaceChildren(h('span', { svg: drawLogo(28) }), h('strong', {}, p.name), h('i', { class: 'seta-baixo' }));
  expanded.clear(); touched.clear(); selected = null;
  closeAll(); resetTerms(); resetChats(); resetRun(); resetSearch(); resetPipeline(); resetSide(); resetTalk();
  await Promise.all([loadRun(), drawTree(), loadAgents(), drawChanges(), refreshGit()]);
  loadLayout(p.root);
  loadPipeline();
}

const canLeave = async () => {
  if (!tabs.some(t => t.dirty)) return true;
  const r = await confirmBox('Salvar antes de trocar?', 'Há arquivos com alterações não salvas.', [{ id: 'no', label: 'Descartar' }, { id: 'yes', label: 'Salvar tudo', kind: 'forte' }]);
  return r === 'yes' ? saveAll() : r === 'no';
};
const pickProject = attempt(async () => { if (await canLeave()) await enter(await call('project:pick')); });
const openProject = attempt(async p => { if (await canLeave()) await enter(await call('project:open', p)); });
addEventListener('escolher-projeto', () => pickProject());
addEventListener('abrir-projeto', e => openProject(e.detail));

$('#projeto').onclick = attempt(async e => {
  const { recent } = await call('project:recent');
  const r = e.target.closest('button').getBoundingClientRect();
  menu(r.left, r.bottom + 4, [{ label: 'Abrir outra pasta', run: pickProject }, { label: 'Clonar do GitHub', run: () => clone() }, ...recent.filter(x => x !== project.root).map(x => ({ label: base(x), run: () => openProject(x) }))]);
});

async function welcome() {
  const { recent } = await call('project:recent');
  $('#inicio').hidden = false;
  $('#inicio').replaceChildren(h('div', {}, h('div', { class: 'desfile' }, OFICIOS.map(o => h('span', { title: o.nome, svg: drawSprite({ oficio: o.id }, 60) }))), h('span', { svg: drawLogo(120) }), h('h1', {}, 'zzz'), h('p', {}, 'Abra a pasta do seu projeto para começar.'),
    h('div', { class: 'fila' }, h('button', { class: 'forte', onclick: pickProject }, 'Abrir projeto')),
    recent.length ? h('div', { class: 'recentes' }, h('h2', {}, 'Recentes'), recent.map(r => h('button', { onclick: () => openProject(r) }, h('b', {}, base(r)), h('small', {}, r)))) : ''));
}

let treeTimer;
on('fs:changed', paths => {
  if (!project.root) return;
  filesChanged(paths.filter(p => p !== '.git'));
  clearTimeout(treeTimer);
  treeTimer = setTimeout(() => {
    if (paths.some(p => p !== '.git')) { drawTree(); drawChanges(); }
    if (paths.some(p => /[\\/]\.claude[\\/]agents/i.test(p))) loadAgents();
    if (paths.some(p => /[\\/]\.(github|zzz)([\\/]|$)/i.test(p))) loadPipeline();
    refreshGit();
  }, 250);
});
const showChange = file => openDiff(file, `${base(file)} (antes e depois)`, () => call('changes:get', file));
on('edited', e => { touched.set(e.file.toLowerCase(), e.by); edited(e); drawChanges(); fileFlash(e.by, e.file, attempt(() => showChange(e.file))); });
addEventListener('mencionar', e => mention(e.detail));
on('open', (p, line) => attempt(open)(p, { line, focus: false }));

$('#vazio').replaceChildren(h('span', { svg: drawLogo(96) }), h('p', {}, 'Escolha um arquivo em Arquivos, ou aperte Ctrl P. Para procurar um texto, Ctrl Shift F.'));
// Ao abrir a janela, confere de novo: um arquivo novo pode mudar o jeito de rodar.
function loadOptions() { if (project.root) loadRun().catch(() => {}); }
initDesk({ open: { claude: ensureClaude, terminal: ensureShell, git: refreshGit, mudancas: drawChanges, arquivos: drawTree, rodar: loadOptions, buscar: focusSearch, pipeline: () => loadPipeline() } });
await import('./topo.js');
await initEditor();
const now = await call('project:current');
if (now) await enter(now); else await welcome();
onAccount(() => loadPipeline());
document.body.dataset.pronto = '1';
loadAccount();
