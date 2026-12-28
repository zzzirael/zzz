import { openApp, isOpen } from './janelas.js';
import { $, h, call, send, base, ext, rel, midia, samePath, toast, confirmBox, bytes } from './ui.js';

const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'svg']);
const AUDIO = new Set(['mp3', 'wav', 'ogg', 'oga', 'opus', 'flac', 'm4a', 'aac', 'weba']);
const VIDEO = new Set(['mp4', 'm4v', 'webm', 'ogv', 'mov', 'mkv']);

let monaco, code, diff;
export const tabs = [];
let active = null, lastTyped = 0, marks;
export const prefs = { follow: true };
const listeners = [];
export const onEditor = fn => listeners.push(fn);
export const current = () => active;
export const kindOf = p => { const e = ext(p); return IMAGE.has(e) ? 'image' : AUDIO.has(e) ? 'audio' : VIDEO.has(e) ? 'video' : 'text'; };

export async function initEditor() {
  await new Promise((ok, fail) => {
    window.require.config({ paths: { vs: 'zzz://app/node_modules/monaco-editor/min/vs' } });
    window.require(['vs/editor/editor.main'], m => { monaco = m?.editor ? m : window.monaco; ok(); }, fail);
  });
  // Sem o projeto inteiro carregado, estas checagens acusariam erros que não existem.
  const ts = monaco.typescript || monaco.languages.typescript;
  for (const d of [ts?.typescriptDefaults, ts?.javascriptDefaults]) d?.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
  monaco.editor.defineTheme('zzz', {
    base: 'vs-dark', inherit: true,
    rules: [
      { token: 'comment', foreground: '7f978e', fontStyle: 'italic' }, { token: 'keyword', foreground: 'f2b84b' }, { token: 'string', foreground: '9fd18b' },
      { token: 'number', foreground: 'f0927a' }, { token: 'type', foreground: '7cc7d9' }, { token: 'function', foreground: '9ec5f2' }, { token: 'delimiter', foreground: 'a9beb6' },
    ],
    colors: {
      'editor.background': '#182926', 'editor.foreground': '#e4ece7', 'editorLineNumber.foreground': '#52695f', 'editorLineNumber.activeForeground': '#f2b84b',
      'editor.lineHighlightBackground': '#1f3430', 'editor.selectionBackground': '#36584f', 'editorCursor.foreground': '#f2b84b', 'editorWidget.background': '#13211f',
      'editorIndentGuide.background1': '#25403a', 'scrollbarSlider.background': '#3a5a5180', 'diffEditor.insertedTextBackground': '#6fae4e38', 'diffEditor.removedTextBackground': '#e5604d38',
    },
  });
  const shared = { theme: 'zzz', fontFamily: '"Cascadia Code", Consolas, monospace', fontSize: 14, lineHeight: 22, automaticLayout: true, smoothScrolling: true, minimap: { enabled: false }, scrollBeyondLastLine: false, padding: { top: 12 } };
  code = monaco.editor.create($('#codigo'), { ...shared, bracketPairColorization: { enabled: true }, stickyScroll: { enabled: true }, model: null });
  diff = monaco.editor.createDiffEditor($('#comparar'), { ...shared, readOnly: true, originalEditable: false, useInlineViewWhenSpaceIsLimited: true });
  marks = code.createDecorationsCollection();
  code.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => save(active));
  code.onDidChangeCursorSelection(report);
  monaco.editor.onDidChangeMarkers(report);
}

export const selectedText = () => (active?.kind === 'text' && code.hasTextFocus() ? active.model.getValueInRange(code.getSelection()) : '');

let timer;
function report() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const s = { file: active?.path || null, tabs: tabs.filter(t => t.kind !== 'diff').map(t => t.path), dirty: tabs.filter(t => t.dirty).map(t => t.path), problems: [] };
    if (active?.kind === 'text') {
      const sel = code.getSelection();
      if (sel) {
        s.line = sel.positionLineNumber;
        if (!sel.isEmpty()) s.selection = { start: sel.startLineNumber, end: sel.endLineNumber, text: active.model.getValueInRange(sel).slice(0, 20000) };
      }
      s.problems = monaco.editor.getModelMarkers({ resource: active.model.uri }).filter(m => m.severity >= 4).slice(0, 20).map(m => ({ line: m.startLineNumber, message: m.message }));
    }
    send('editor:state', s);
    listeners.forEach(f => f(s));
  }, 60);
}

const language = p => (['luau', 'rbxlx'].includes(ext(p)) ? (ext(p) === 'luau' ? 'lua' : 'xml') : undefined);
const find = p => tabs.find(t => t.kind !== 'diff' && samePath(t.path, p));

export async function open(p, { line, col, length, pin = false, focus = true, quiet = false } = {}) {
  let t = find(p);
  if (!t) {
    const kind = kindOf(p);
    t = { path: p, kind, preview: !pin, dirty: false };
    if (kind === 'text') {
      const f = await call('fs:read', p);
      if (find(p)) return open(p, { line, col, length, pin, focus, quiet });
      if (f.binary || f.tooBig) { t.kind = 'info'; t.info = f; } else {
        t.path = f.path; t.mtime = f.mtime;
        t.model = monaco.editor.createModel(f.text, language(p), monaco.Uri.file(f.path));
        t.saved = t.model.getAlternativeVersionId();
        t.model.onDidChangeContent(() => {
          t.dirty = t.model.getAlternativeVersionId() !== t.saved;
          if (!t.loading) { t.preview = false; lastTyped = Date.now(); }
          drawTabs(); report();
        });
      }
    } else t.info = await call('fs:stat', p);
    const old = pin ? -1 : tabs.findIndex(x => x.preview && !x.dirty);
    if (old >= 0) { dispose(tabs[old]); tabs[old] = t; } else tabs.push(t);
  }
  if (pin) t.preview = false;
  if (!quiet) openApp('editor');
  show(t, focus);
  if (line && t.kind === 'text') { code.revealLineInCenter(line); if (length) code.setSelection(new monaco.Range(line, col, line, col + length)); else code.setPosition({ lineNumber: line, column: 1 }); }
  return t;
}

export async function openDiff(p, title, load) {
  const { before, after } = await load();
  let t = tabs.find(x => x.kind === 'diff' && samePath(x.path, p));
  if (t) dispose(t); else { t = { path: p, kind: 'diff' }; tabs.push(t); }
  const lang = language(p) || monaco.languages.getLanguages().find(l => l.extensions?.includes(`.${ext(p)}`))?.id;
  t.title = title;
  t.pair = { original: monaco.editor.createModel(before, lang), modified: monaco.editor.createModel(after, lang) };
  openApp('editor');
  show(t, false);
}

function dispose(t) {
  if (active === t) { code.setModel(null); diff.setModel(null); }
  t.model?.dispose();
  t.pair?.original.dispose(); t.pair?.modified.dispose();
}

function show(t, focus = true) {
  if (active?.kind === 'text' && active !== t && code.getModel() === active.model) active.view = code.saveViewState();
  const changed = active !== t;
  active = t || null;
  $('#codigo').hidden = t?.kind !== 'text';
  $('#comparar').hidden = t?.kind !== 'diff';
  $('#visor').hidden = !t || t.kind === 'text' || t.kind === 'diff';
  $('#vazio').hidden = !!t;
  if (changed || t?.kind !== 'text') $('#visor').replaceChildren();
  if (t?.kind === 'text') {
    if (code.getModel() !== t.model) { marks.clear(); code.setModel(t.model); if (t.view) code.restoreViewState(t.view); }
    if (focus) code.focus();
  } else if (t?.kind === 'diff') diff.setModel(t.pair);
  else if (t) $('#visor').replaceChildren(viewer(t));
  drawTabs(); report();
}

export async function closeTab(t) {
  if (t.dirty) {
    const r = await confirmBox(`Salvar ${base(t.path)}?`, 'Esse arquivo tem alterações que ainda não foram salvas.', [{ id: 'no', label: 'Descartar' }, { id: 'yes', label: 'Salvar', kind: 'forte' }]);
    if (!r || (r === 'yes' && !(await save(t)))) return;
  }
  const i = tabs.indexOf(t);
  if (i < 0) return;
  dispose(t);
  tabs.splice(i, 1);
  if (active === t) show(tabs[Math.min(i, tabs.length - 1)]); else { drawTabs(); report(); }
}

export function closeAll() { while (tabs.length) dispose(tabs.pop()); show(null); }

export async function save(t, force = false) {
  if (t?.kind !== 'text' || (!t.dirty && !force)) return true;
  const version = t.model.getAlternativeVersionId();
  try {
    const r = await call('fs:write', t.path, t.model.getValue(), force ? 0 : t.mtime);
    if (r.conflict) {
      const c = await confirmBox(`${base(t.path)} mudou no disco`, 'Um agente ou outro programa alterou esse arquivo enquanto você editava.', [{ id: 'theirs', label: 'Ficar com a do disco' }, { id: 'mine', label: 'Ficar com a minha', kind: 'forte' }]);
      if (c === 'mine') return save(t, true);
      if (c === 'theirs') { await reload(t, true); return true; }
      return false;
    }
    t.mtime = r.mtime; t.saved = version; t.dirty = t.model.getAlternativeVersionId() !== version;
    drawTabs(); report();
    return true;
  } catch (e) { toast(`Não deu para salvar: ${e.message}`, 'erro'); return false; }
}

export async function saveAll() { for (const t of tabs) if (t.dirty && !(await save(t))) return false; return true; }

async function reload(t, force = false) {
  if (t.kind !== 'text') { if (['image', 'audio', 'video'].includes(t.kind)) { t.info = await call('fs:stat', t.path); if (active === t) show(t, false); } return; }
  if (t.dirty && !force) return;
  const f = await call('fs:read', t.path);
  if (f.text === undefined || (t.dirty && !force)) return;
  t.mtime = f.mtime;
  if (f.text !== t.model.getValue()) {
    t.loading = true;
    t.model.pushEditOperations([], [{ range: t.model.getFullModelRange(), text: f.text }], () => null);
    t.loading = false;
  }
  t.saved = t.model.getAlternativeVersionId(); t.dirty = false;
  drawTabs(); report();
}

export async function filesChanged(paths) {
  const set = new Set(paths.map(p => p.toLowerCase()));
  for (const t of [...tabs]) if (t.kind !== 'diff' && set.has(t.path.toLowerCase())) await reload(t).catch(() => {});
}

export function renamed(from, to) {
  for (const t of [...tabs]) {
    const low = t.path.toLowerCase(), f = from.toLowerCase();
    if (low !== f && !low.startsWith(`${f}\\`)) continue;
    const target = to && to + t.path.slice(from.length);
    const was = active === t;
    if (t.dirty) { toast(`${base(t.path)} mudou de lugar com alterações não salvas. Copie o que precisa dessa aba.`, 'erro'); continue; }
    dispose(t); tabs.splice(tabs.indexOf(t), 1);
    if (was) { if (target) open(target, { pin: true }).catch(() => show(null)); else show(tabs[tabs.length - 1]); }
  }
  drawTabs();
}

// Acompanha o que o agente acabou de escrever, sem roubar a tela de quem está digitando.
export async function edited({ file, text }) {
  const already = active && samePath(active.path, file);
  if (!already && (!prefs.follow || !isOpen('editor') || Date.now() - lastTyped < 5000)) return;
  const t = await open(file, { focus: false, quiet: true }).catch(() => null);
  if (!t || t.kind !== 'text') return;
  await reload(t).catch(() => {});
  if (active !== t || !text) return;
  const at = t.model.getValue().indexOf(text.replace(/\r\n/g, t.model.getEOL()));
  if (at < 0) return;
  const a = t.model.getPositionAt(at), b = t.model.getPositionAt(at + text.length);
  if (Date.now() - lastTyped > 5000) code.revealLineInCenterIfOutsideViewport(a.lineNumber);
  marks.set([{ range: new monaco.Range(a.lineNumber, 1, b.lineNumber, 1), options: { isWholeLine: true, className: 'recem-escrito' } }]);
  setTimeout(() => marks.clear(), 3500);
}

function drawTabs() {
  $('#guias').replaceChildren(...tabs.map(t => h('div', { class: `guia ${t === active ? 'on' : ''} ${t.preview ? 'previa' : ''}`, role: 'tab', title: rel(t.path), onclick: () => show(t), ondblclick: () => { t.preview = false; drawTabs(); }, onauxclick: e => e.button === 1 && closeTab(t) },
    h('span', {}, t.title || base(t.path)),
    h('button', { class: t.dirty ? 'sujo' : '', title: t.dirty ? 'Não salvo. Fechar' : 'Fechar', 'aria-label': 'Fechar aba', onclick: e => { e.stopPropagation(); closeTab(t); } }, t.dirty ? '●' : '×'))));
  $('#guias .on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const parts = active ? rel(active.path).split('/') : [];
  $('#caminho').replaceChildren(...parts.flatMap((p, i) => [i ? h('i', {}, '/') : null, h('button', { onclick: () => dispatchEvent(new CustomEvent('revelar', { detail: parts.slice(0, i + 1).join('/') })) }, p)]).filter(Boolean));
}

function viewer(t) {
  const url = midia(t.path), size = bytes(t.info.size);
  if (t.kind === 'info') return h('div', { class: 'aviso-visor' }, h('h3', {}, base(t.path)), h('p', {}, t.info.tooBig ? `Este arquivo tem ${size}. O editor abre textos de até 5 MB.` : `Arquivo binário de ${size}, sem visualização.`), h('button', { onclick: () => call('fs:reveal', t.path) }, 'Mostrar na pasta'));
  const facts = h('span', {}, size);
  const broken = () => box.replaceChildren(h('div', { class: 'aviso-visor' }, h('h3', {}, 'Não deu para abrir'), h('p', {}, `${base(t.path)} está danificado ou usa um formato que o app não toca.`), h('button', { onclick: () => call('fs:reveal', t.path) }, 'Mostrar na pasta')));
  const box = h('div', { class: `visor ${t.kind}` });
  if (t.kind === 'image') {
    let zoom = 0;
    const img = h('img', { src: url, alt: base(t.path), draggable: 'false', onerror: broken });
    const area = h('div', { class: 'area' }, img);
    const label = h('b', {});
    const apply = () => {
      const w = img.naturalWidth || 300, hh = img.naturalHeight || 300;
      const fit = Math.min((area.clientWidth - 40) / w, (area.clientHeight - 40) / hh, w < 64 ? 8 : 1);
      const z = zoom || fit;
      img.style.width = `${w * z}px`;
      // Pixel art ampliada fica nítida em vez de borrada.
      img.style.imageRendering = z >= 2 ? 'pixelated' : 'auto';
      label.textContent = `${Math.round(z * 100)}%`;
      return z;
    };
    const by = f => { zoom = Math.min(32, Math.max(0.05, apply() * f)); apply(); };
    img.onload = () => { facts.textContent = `${img.naturalWidth} × ${img.naturalHeight}, ${size}`; apply(); };
    area.onwheel = e => { if (e.ctrlKey) { e.preventDefault(); by(e.deltaY < 0 ? 1.2 : 1 / 1.2); } };
    new ResizeObserver(() => !zoom && apply()).observe(area);
    box.append(area, h('footer', {}, facts, h('button', { onclick: () => by(1 / 1.25), 'aria-label': 'Diminuir' }, '−'), label, h('button', { onclick: () => by(1.25), 'aria-label': 'Aumentar' }, '+'), h('button', { onclick: () => { zoom = 0; apply(); } }, 'Ajustar'), h('button', { onclick: () => { zoom = 1; apply(); } }, 'Tamanho real')));
  } else if (t.kind === 'audio') {
    const audio = h('audio', { src: url, controls: true, onerror: broken });
    const wave = h('canvas', { width: 1200, height: 200, title: 'Clique para pular' });
    wave.onclick = e => { if (audio.duration) audio.currentTime = audio.duration * e.offsetX / wave.clientWidth; };
    box.append(h('div', { class: 'area' }, h('h3', {}, base(t.path)), wave, audio), h('footer', {}, facts));
    if (t.info.size < 40 * 1048576) drawWave(url, wave, audio);
  } else {
    const video = h('video', { src: url, controls: true, onerror: broken });
    video.onloadedmetadata = () => { facts.textContent = `${video.videoWidth} × ${video.videoHeight}, ${size}`; };
    box.append(h('div', { class: 'area' }, video), h('footer', {}, facts));
  }
  return box;
}

async function drawWave(url, canvas, audio) {
  try {
    const ctx = new OfflineAudioContext(1, 1, 44100);
    const data = (await ctx.decodeAudioData(await (await fetch(url)).arrayBuffer())).getChannelData(0);
    const bars = 200, step = Math.max(1, Math.floor(data.length / bars)), peaks = [];
    for (let i = 0; i < bars; i++) { let m = 0; for (let j = i * step; j < (i + 1) * step && j < data.length; j += Math.ceil(step / 400)) m = Math.max(m, Math.abs(data[j])); peaks.push(m); }
    const g = canvas.getContext('2d');
    const draw = () => {
      g.clearRect(0, 0, 1200, 200);
      const pos = audio.duration ? audio.currentTime / audio.duration : 0;
      peaks.forEach((p, i) => { g.fillStyle = i / bars < pos ? '#f2b84b' : '#4d7469'; const hh = Math.max(4, p * 190); g.fillRect(i * 6, 100 - hh / 2, 4, hh); });
    };
    draw();
    audio.ontimeupdate = draw; audio.onseeked = draw;
  } catch { canvas.remove(); }
}
