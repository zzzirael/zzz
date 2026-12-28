const { app, BrowserWindow, ipcMain, dialog, shell, protocol, Menu, session } = require('electron');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { execFile, execFileSync } = require('child_process');
const pty = require('@lydell/node-pty');
const { Tracker, EDIT_TOOLS } = require('./tracker');
const { Bridge } = require('./bridge');
const { Permissions, preview } = require('./permissions');
const { listAgents, createAgent, userDir } = require('./agents');
const { serve } = require('./serve');
const { findClaude, findGit, cleanEnv } = require('./tools');
const { Changes } = require('./changes');
const { isBroad } = require('./pastas');
const { search } = require('./search');
const { detect, strip, localUrl, serveSite } = require('./runner');
const { GitHub, parseRemote } = require('./github');
const { readPipelines, runView, jobView } = require('./pipeline');
const { Esteiras, writeCommands } = require('./esteiras');
const { Side } = require('./lado');
const { Watcher, Notifier } = require('./notifier');
const { readLimits, current } = require('./limits');

const APP_ROOT = path.join(__dirname, '..');
const HIDDEN = new Set(['.git', 'node_modules', '.tools', '__pycache__', '.venv', 'dist', 'build', '.next', '.cache']);
const MAX_TEXT = 5 * 1024 * 1024;

if (process.env.ZZZ_DATA) app.setPath('userData', process.env.ZZZ_DATA);
// O mesmo nome do atalho, para o Windows juntar os dois na barra de tarefas.
app.setAppUserModelId('zzz.ide');
// Abrir de novo traz a janela que já existe; duas cópias disputariam os mesmos dados.
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
protocol.registerSchemesAsPrivileged([{ scheme: 'zzz', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

let win, root = null, bridge, watcher;
let editor = { file: null, tabs: [], dirty: [], problems: [] };
let shareContext = true;
const lastContext = new Map();
const terms = new Map();
const changes = new Changes(path.join(app.getPath('userData'), 'alteracoes'));
const github = new GitHub({ findGit, env: () => cleanEnv(process.env), fake: process.env.ZZZ_GITHUB });
const run = { cmd: '', text: '', on: false, url: null, site: null, code: null };
const watcherOfAgents = new Watcher();
let notifier, limits = { windows: {} };
const configFile = () => path.join(app.getPath('userData'), 'zzz.json');
let config = { recent: [], sprites: {}, run: {}, alerts: { popup: true, sound: true } };

const send = (ch, ...a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, ...a); };

let stateTimer = null;
const tracker = new Tracker(() => {
  if (!stateTimer) stateTimer = setTimeout(() => { stateTimer = null; const s = tracker.snapshot(); send('state', s); callUser(s); }, 60);
});

function callUser(s) {
  const n = watcherOfAgents.news(s);
  if (!notifier) return;
  // Respondida a pergunta, o aviso perde o sentido.
  if (notifier.kind === 'espera' && !tracker.waiting()) notifier.hide();
  if (!n || !config.alerts.popup || !win || win.isDestroyed() || (win.isFocused() && !win.isMinimized())) return;
  notifier.show({ ...n, text: String(n.text || '').slice(0, 240), sprite: n.who === 'main' ? { oficio: '' } : config.sprites[n.who] || null }, { sound: config.alerts.sound });
  win.flashFrame(true);
}

let esteiras, commands;
// Conversa parada com etapa aberta: a esteira não pode ficar "rodando" para sempre.
const idle = () => { const s = tracker.snapshot(); return ![s.main, ...s.runs].some(r => ['working', 'waiting'].includes(r.status)); };
const permissions = new Permissions(() => send('permissions', permissions.list()));

function permission(ev) {
  const file = ev.tool_input?.file_path || ev.tool_input?.notebook_path;
  const full = file && path.resolve(ev.cwd || root, file);
  const held = permissions.ask(ev, full ? { full, file: rel(full), outside: !within(root, full), exists: fs.existsSync(full) } : {});
  if (!held) return null;
  return { answer: held.answer, cancel: () => { permissions.finish(held.id, null); tracker.released(ev.agent_id || 'main'); } };
}

function saveConfig() {
  fs.mkdirSync(path.dirname(configFile()), { recursive: true });
  fs.writeFileSync(configFile(), JSON.stringify(config, null, 1));
}

const same = p => path.resolve(p).toLowerCase();
const within = (dir, p) => { const r = path.relative(dir, p); return !r || (!r.startsWith('..') && !path.isAbsolute(r)); };
const rel = p => (root && within(root, p) ? path.relative(root, p).replace(/\\/g, '/') : p);

// A tela só alcança o projeto aberto e a pasta de agentes do usuário.
function safe(p) {
  if (typeof p !== 'string' || !p) throw new Error('Caminho inválido');
  const full = path.resolve(root || '', p);
  if ((root && within(root, full)) || within(userDir(), full)) return full;
  throw new Error('Esse arquivo está fora do projeto aberto.');
}

// ---------- contexto da IDE para o Claude ----------
function contextText() {
  if (!shareContext || !editor.file) return '';
  const parts = [`User has ${rel(editor.file)} open in the IDE, cursor at line ${editor.line || 1}.`];
  if (editor.dirty?.includes(editor.file)) parts.push('It has unsaved changes, so disk differs from what they see.');
  const s = editor.selection;
  if (s?.text) {
    parts.push(s.text.length <= 4000
      ? `Selected lines ${s.start}-${s.end}:\n${s.text}`
      : `Selected lines ${s.start}-${s.end} (long: read them from the file).`);
  }
  return parts.join(' ');
}

function promptContext(session) {
  const text = contextText();
  // Só vai junto quando mudou, para não gastar tokens repetindo.
  if (!text || lastContext.get(session) === text) return '';
  lastContext.set(session, text);
  return `<ide>${text}</ide>`;
}

function onEvent(ev) {
  const file = ev.tool_input?.file_path || ev.tool_input?.notebook_path;
  if (file && root && EDIT_TOOLS.has(ev.tool_name)) {
    const full = path.resolve(ev.cwd || root, file);
    if (within(root, full)) {
      const by = ev.agent_id ? ev.agent_type : 'main';
      if (ev.hook_event_name === 'PreToolUse') changes.before(full);
      if (ev.hook_event_name === 'PostToolUse') {
        changes.after(full, by);
        send('edited', { file: full, by, text: ev.tool_input.new_string || '' });
      }
    }
  }
  tracker.handle(ev);
  if (['Stop', 'StopFailure', 'SessionEnd', 'SubagentStop'].includes(ev.hook_event_name) && idle()) esteiras?.halt();
}

// ---------- projeto ----------
function openProject(dir) {
  const full = path.resolve(dir);
  if (!fs.statSync(full).isDirectory()) throw new Error('Isso não é uma pasta.');
  for (const id of [...terms.keys()]) killTerm(id);
  stopSite();
  Object.assign(run, { cmd: '', text: '', on: false, url: null, code: null });
  root = full;
  changes.open(root);
  esteiras.open(root);
  side.stop();
  lastContext.clear();
  editor = { file: null, tabs: [], dirty: [], problems: [] };
  tracker.reset();
  config.recent = [full, ...config.recent.filter(r => same(r) !== same(full))].slice(0, 8);
  saveConfig();
  watch();
  return { root, name: path.basename(root) };
}

function watch() {
  watcher?.close();
  let timer = null;
  const dirty = new Set();
  try {
    watcher = fs.watch(root, { recursive: true }, (_, name) => {
      if (!name) return;
      const parts = name.split(path.sep);
      const inGit = parts[0] === '.git';
      if (inGit && !['HEAD', 'index', 'refs', 'FETCH_HEAD'].includes(parts[1])) return;
      if (!inGit && parts.some(p => p === 'node_modules' || p === '.git')) return;
      dirty.add(inGit ? '.git' : path.join(root, name));
      if (!timer) timer = setTimeout(() => { timer = null; send('fs:changed', [...dirty]); dirty.clear(); }, 200);
    });
    watcher.on('error', () => {});
  } catch (e) { console.error('watch', e); }
}

const handle = (ch, fn) => ipcMain.handle(ch, async (e, ...a) => {
  if (e.senderFrame !== win?.webContents.mainFrame) throw new Error('origem recusada');
  try { return { ok: await fn(...a) }; } catch (err) { return { error: err.message || String(err) }; }
});

handle('project:recent', () => ({ recent: config.recent.filter(r => fs.existsSync(r)), sprites: config.sprites }));
handle('project:pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Abrir projeto' });
  return r.canceled ? null : openProject(r.filePaths[0]);
});
handle('project:open', dir => {
  if (!config.recent.some(r => same(r) === same(dir))) throw new Error('Abra essa pasta pelo botão Abrir projeto.');
  return openProject(dir);
});

handle('fs:list', async (dir, showHidden) => {
  const full = safe(dir || root);
  const items = await fsp.readdir(full, { withFileTypes: true });
  return items
    .filter(i => showHidden || !HIDDEN.has(i.name))
    .map(i => ({ name: i.name, path: path.join(full, i.name), dir: i.isDirectory() }))
    .sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' }));
});

handle('fs:all', async () => {
  const out = [];
  const queue = [root];
  while (queue.length && out.length < 20000) {
    const dir = queue.shift();
    let items;
    try { items = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const i of items) {
      if (HIDDEN.has(i.name)) continue;
      const p = path.join(dir, i.name);
      if (i.isDirectory()) queue.push(p); else out.push(rel(p));
    }
  }
  return out;
});

handle('fs:read', async p => {
  const full = safe(p);
  const st = await fsp.stat(full);
  if (st.isDirectory()) throw new Error('Isso é uma pasta.');
  if (st.size > MAX_TEXT) return { path: full, tooBig: true, size: st.size };
  const buf = await fsp.readFile(full);
  if (buf.subarray(0, 8000).includes(0)) return { path: full, binary: true, size: st.size };
  return { path: full, text: buf.toString('utf8'), mtime: st.mtimeMs, size: st.size };
});

handle('fs:stat', async p => { const st = await fsp.stat(safe(p)); return { size: st.size, mtime: st.mtimeMs }; });

handle('fs:write', async (p, text, mtime) => {
  const full = safe(p);
  if (mtime) {
    const now = await fsp.stat(full).catch(() => null);
    // Alguém (provavelmente um agente) mexeu no arquivo desde que ele foi aberto.
    if (now && Math.abs(now.mtimeMs - mtime) > 1) return { conflict: true };
  }
  await fsp.writeFile(full, text);
  return { mtime: (await fsp.stat(full)).mtimeMs };
});

const cleanName = n => {
  n = String(n || '').trim();
  if (!n || /[<>:"/\\|?*]/.test(n) || n === '.' || n === '..') throw new Error('Esse nome não é permitido.');
  return n;
};
handle('fs:create', async (dir, name, isDir) => {
  const full = path.join(safe(dir), cleanName(name));
  if (isDir) await fsp.mkdir(full); else await fsp.writeFile(full, '', { flag: 'wx' });
  return full;
});
handle('fs:rename', async (p, name) => {
  const from = safe(p), to = path.join(path.dirname(from), cleanName(name));
  if (same(from) === same(root)) throw new Error('A pasta do projeto não pode ser renomeada aqui.');
  if (same(from) !== same(to) && fs.existsSync(to)) throw new Error('Já existe algo com esse nome.');
  await fsp.rename(from, to);
  return to;
});
handle('fs:trash', async p => {
  const full = safe(p);
  if (same(full) === same(root)) throw new Error('A pasta do projeto não pode ser apagada aqui.');
  await shell.trashItem(full);
});
handle('fs:reveal', p => shell.showItemInFolder(safe(p)));

// ---------- alterações feitas pelo Claude ----------
handle('changes:list', () => changes.list());
handle('changes:get', p => changes.get(safe(p)));
handle('changes:accept', p => changes.accept(p && safe(p)));
handle('changes:undo', p => changes.undo(safe(p), f => shell.trashItem(f)));

// ---------- busca ----------
let searching = 0;
handle('fs:search', (query, exact) => {
  const turn = ++searching;
  query = String(query || '');
  if (!query.trim()) return { files: [], total: 0 };
  return search(root, query, { exact: !!exact, hidden: HIDDEN, stop: () => turn !== searching });
});

// ---------- rodar o projeto ----------
const stopSite = () => { run.site?.stop(); run.site = null; };
const keepOutput = d => { run.text = (run.text + d).slice(-60000); };
handle('run:options', () => ({ options: detect(root, cleanEnv(process.env)), last: config.run[same(root)] || null }));
handle('run:start', async ({ kind, cmd, cols, rows }) => {
  cmd = String(cmd || '').trim();
  if (!cmd) throw new Error('Escreva o comando que roda o projeto.');
  if (!['comando', 'site', 'abrir'].includes(kind)) throw new Error('Tipo desconhecido.');
  killTerm('rodar'); stopSite();
  config.run[same(root)] = { kind, cmd }; saveConfig();
  Object.assign(run, { cmd, text: '', on: true, url: null, code: null });
  if (kind === 'abrir') {
    run.on = false;
    const err = await shell.openPath(safe(cmd));
    if (err) throw new Error(`O Windows não conseguiu abrir: ${err}`);
    return { opened: true };
  }
  if (kind === 'site') {
    run.site = await serveSite(root);
    run.url = run.site.url;
    return { url: run.url };
  }
  const t = pty.spawn('cmd.exe', `/d /s /c "${cmd}"`, { name: 'xterm-256color', cwd: root, env: cleanEnv(process.env), cols: cols || 80, rows: rows || 24 });
  t.tree = true;
  terms.set('rodar', t);
  t.onData(d => {
    if (terms.get('rodar') !== t) return;
    keepOutput(d); send('term:data', 'rodar', d);
    if (!run.url) { const u = localUrl(strip(run.text)); if (u) { run.url = u; send('run:url', u); } }
  });
  t.onExit(({ exitCode }) => { if (terms.get('rodar') !== t) return; terms.delete('rodar'); run.on = false; run.code = exitCode; send('term:exit', 'rodar', exitCode); });
  return { started: true };
});
handle('run:stop', () => { killTerm('rodar'); stopSite(); run.on = false; });
handle('run:external', () => { if (run.url) return shell.openExternal(run.url); });
function runOutput() {
  if (!run.cmd) return 'The user has not run the project with Rodar yet.';
  const text = strip(run.text).trim();
  return `Command: ${run.cmd}\nState: ${run.on ? 'running' : run.code === null ? 'stopped by the user' : `finished with code ${run.code}`}\nOutput (end):\n${text.slice(-12000) || '(nothing printed)'}`;
}

// ---------- limite do plano e avisos ----------
handle('limits:get', () => current(limits));
let sideModel = ''; // o modelo que a conversa está usando agora
function onStatus(body) {
  if (/^[\w.:/@[\]-]+$/.test(body?.model?.id || '')) sideModel = body.model.id;
  const next = readLimits(body, limits);
  if (!next) return;
  limits = next;
  config.limits = { windows: limits.windows, at: limits.at }; saveConfig();
  send('limits', current(limits));
}
handle('alerts:get', () => config.alerts);
handle('alerts:set', a => { config.alerts = { popup: !!a.popup, sound: !!a.sound }; saveConfig(); if (!a.popup) notifier?.hide(); return config.alerts; });

// ---------- agentes ----------
handle('agents:list', () => ({ agents: listAgents(root), sprites: config.sprites }));
handle('agents:create', a => {
  const made = createAgent(root, a);
  if (a.sprite) { config.sprites[made.name] = a.sprite; saveConfig(); }
  return made;
});
handle('agents:sprite', (name, sprite) => { config.sprites[name] = sprite; saveConfig(); });

handle('agents:chat', name => tracker.chat(name));
handle('claude:chat', () => tracker.talk());
handle('perm:list', () => permissions.list());
handle('perm:answer', (id, choice, reason) => {
  const item = permissions.answer(id, choice, reason);
  if (item && !permissions.has(item.agent)) tracker.released(item.agent);
});

// Solta o pedido sem decidir: aí o próprio Claude Code pergunta no terminal.
handle('perm:terminal', id => { permissions.finish(id, null); });
// Como o arquivo ficaria, sem gravar nada.
handle('perm:preview', async id => {
  const p = permissions.items.get(id);
  if (!p?.full) throw new Error('Esse pedido já foi respondido.');
  const before = (await fsp.readFile(p.full, 'utf8').catch(() => '')).replace(/\r\n/g, '\n');
  return { before, after: preview(before, p.tool, p.input) };
});

// ---------- terminais ----------
function killTerm(id) {
  const t = terms.get(id);
  if (!t) return;
  terms.delete(id);
  // Um servidor de desenvolvimento abre outros programas; parar só o primeiro deixaria o resto rodando.
  if (t.tree) try { execFileSync('taskkill', ['/PID', String(t.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 4000 }); } catch {}
  try { t.kill(); } catch {}
}

handle('term:start', ({ id, kind, mode, bypass, cols, rows }) => {
  if (!root) throw new Error('Abra um projeto primeiro.');
  killTerm(id);
  const env = cleanEnv(process.env);
  let file = 'powershell.exe', args = ['-NoLogo'];
  if (kind === 'claude') {
    file = findClaude(env);
    if (!file) return { missing: 'claude' };
    // Em tela cheia o histórico fica só dentro do Claude Code; assim ele fica no terminal e dá para rolar com a barra.
    env.CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN = '1';
    esteiras.halt();
    args = ['--plugin-dir', commands, '--settings', bridge.settingsFile, '--mcp-config', bridge.mcpFile];
    if (mode === 'continue') args.push('--continue');
    if (mode === 'resume') args.push('--resume');
    // 'same' reabre a conversa atual; sem nada dito ainda, começa outra.
    if (mode === 'same' && tracker.sessionId && tracker.main.tail?.usage.size) args.push('--resume', tracker.sessionId);
    // Só entra aqui quando você escolhe "Permitir tudo" e confirma. Nunca fica salvo.
    if (bypass === true) args.push('--permission-mode', 'bypassPermissions');
    permissions.drop();
    tracker.reset();
    lastContext.clear();
  }
  const t = pty.spawn(file, args, { name: 'xterm-256color', cwd: root, env, cols: cols || 80, rows: rows || 24 });
  terms.set(id, t);
  t.onData(d => { if (terms.get(id) === t) send('term:data', id, d); });
  t.onExit(({ exitCode }) => {
    if (terms.get(id) !== t) return;
    terms.delete(id);
    if (kind === 'claude') { permissions.drop(); tracker.reset(); esteiras.halt(); }
    send('term:exit', id, exitCode);
  });
  return { started: true };
});
ipcMain.on('term:write', (e, id, data) => {
  const t = terms.get(id);
  if (!t || typeof data !== 'string') return;
  if (id === 'claude') {
    if (data === '\x1b' || data === '\x03') { if (!idle()) { tracker.interrupted(); esteiras.halt(); } else tracker.interrupted(); }
    // Com o pedido no balão, o terminal não está perguntando nada.
    else if (!permissions.items.size && tracker.waiting() && /^[\r1-9yn]$/.test(data)) tracker.answered();
  }
  t.write(data);
});
ipcMain.on('term:resize', (e, id, cols, rows) => { if (cols > 1 && rows > 1) try { terms.get(id)?.resize(cols, rows); } catch {} });
handle('term:kill', id => killTerm(id));

// Um Enter na hora errada poderia aceitar uma permissão ou mudar uma configuração sem você ver.
// Por isso a mensagem vai em duas etapas: a tela confirma que o texto entrou no campo antes do Enter.
function canSend() {
  if (!terms.has('claude')) throw new Error('O Claude não está aberto.');
  if (!tracker.ready) throw new Error('O Claude ainda está iniciando. Termine o que ele pede no terminal.');
  if (tracker.waiting()) throw new Error(permissions.items.size ? 'Responda primeiro o balão.' : 'O Claude está esperando uma resposta sua no terminal.');
}
handle('claude:paste', (agent, text) => {
  canSend();
  // Comando de plugin leva o nome do plugin na frente; aqui o nome curto basta.
  if (!agent) text = String(text).replace(/^\s*\/pipeline(?=\s|$)/i, '/zzz:pipeline');
  const clean = `${agent ? `@agent-${agent} ` : ''}${String(text).replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim()}`;
  terms.get('claude').write(`\x1b[200~${clean}\x1b[201~`);
  return clean;
});
const side = new Side(m => send('lado', m));
handle('lado:ask', q => {
  if (!root) throw new Error('Abra um projeto primeiro.');
  const env = cleanEnv(process.env), file = findClaude(env);
  if (!file) throw new Error('O Claude Code não foi encontrado neste PC.');
  // Tudo igual à conversa principal, para o Claude reaproveitar o que já leu em vez de cobrar de novo.
  const args = ['--settings', bridge.sideFile, '--mcp-config', bridge.mcpFile, '--plugin-dir', commands];
  if (sideModel) args.push('--model', sideModel);
  if (tracker.sessionId && tracker.main.tail?.usage.size) args.push('--resume', tracker.sessionId, '--fork-session');
  side.ask(q || {}, { file, args, cwd: root, env });
});
handle('lado:stop', () => side.stop());
handle('claude:enter', () => { canSend(); terms.get('claude').write('\r'); });
// ---------- editor -> Claude ----------
ipcMain.on('editor:state', (e, s) => { if (s && typeof s === 'object') editor = s; });
handle('editor:share', on => { shareContext = !!on; });

// ---------- Git ----------
const git = (...args) => new Promise((resolve, reject) => {
  const bin = findGit();
  if (!bin) return reject(new Error('GIT_MISSING'));
  execFile(bin, ['-c', 'core.quotepath=false', ...args], { cwd: root, windowsHide: true, maxBuffer: 20 * 1024 * 1024, env: { ...cleanEnv(process.env), GIT_TERMINAL_PROMPT: '0' } },
    (err, out, stderr) => (err ? reject(new Error((stderr || err.message).trim())) : resolve(out)));
});
const broad = dir => isBroad(dir, [...['home', 'desktop', 'documents', 'downloads', 'pictures', 'music', 'videos'].map(n => { try { return app.getPath(n); } catch { return null; } }),
  process.env.OneDrive, process.env.OneDriveConsumer, process.env.OneDriveCommercial, process.env.ZZZ_LARGA]);
// Olha a raiz do repositório: uma pasta de projeto pode estar dentro de um Git criado na Área de Trabalho inteira.
async function refuseBroad() {
  const top = (await git('rev-parse', '--show-toplevel').catch(() => '')).trim() || root;
  if (broad(top)) throw new Error(`"${path.basename(top) || top}" guarda muito mais do que um projeto. Abra só a pasta do jogo.`);
}
handle('git:status', async () => {
  if (!findGit()) return { missing: true };
  let out;
  try { out = await git('status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'); } catch (e) {
    if (/not a git repository/i.test(e.message)) return { repo: false, broad: broad(root) };
    throw e;
  }
  const s = { repo: true, broad: broad((await git('rev-parse', '--show-toplevel').catch(() => '')).trim() || root), branch: '', upstream: '', ahead: 0, behind: 0, files: [] };
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const l = parts[i];
    if (l.startsWith('# branch.head ')) s.branch = l.slice(14);
    else if (l.startsWith('# branch.upstream ')) s.upstream = l.slice(18);
    else if (l.startsWith('# branch.ab ')) { const m = /\+(\d+) -(\d+)/.exec(l); s.ahead = +m[1]; s.behind = +m[2]; }
    else if (l[0] === '1') s.files.push({ code: l.slice(2, 4), path: l.split(' ').slice(8).join(' ') });
    else if (l[0] === '2') { s.files.push({ code: 'R.', path: l.split(' ').slice(9).join(' '), from: parts[++i] }); }
    else if (l[0] === 'u') s.files.push({ code: 'UU', path: l.split(' ').slice(10).join(' ') });
    else if (l[0] === '?') s.files.push({ code: '??', path: l.slice(2) });
  }
  s.remote = (await git('remote').catch(() => '')).trim().split('\n')[0] || '';
  if (s.remote) { s.url = (await git('config', '--get', `remote.${s.remote}.url`).catch(() => '')).trim().replace(/\/\/[^@/]+@/, '//'); s.github = parseRemote(s.url)?.full || ''; }
  return s;
});
handle('git:diff', async p => {
  const full = safe(p);
  const before = await git('show', `HEAD:./${rel(full)}`).catch(() => '');
  return { before, after: await fsp.readFile(full, 'utf8').catch(() => '') };
});
// Consulta silenciosa: sem login salvo, ela falha quieta em vez de abrir uma janela.
handle('git:fetch', () => github.git(['-C', root, 'fetch', '--quiet'], { timeout: 60000 }).then(() => true, () => false));
handle('git:init', async () => { if (broad(root)) await refuseBroad(); return git('init', '-b', 'main'); });
handle('git:commit', async (files, message) => {
  if (!files?.length) throw new Error('Marque pelo menos um arquivo.');
  if (!String(message).trim()) throw new Error('Escreva o que mudou.');
  const specs = files.map(f => `:(literal)${rel(safe(f))}`);
  await git('add', '-A', '--', ...specs);
  return git('commit', '-m', message.trim(), '--', ...specs);
});
handle('git:identity', async (name, email) => { await git('config', 'user.name', name); await git('config', 'user.email', email); });

// Clonar, puxar e enviar rodam num terminal visível, onde aparecem o login do GitHub e os erros.
handle('git:remote', ({ id, action, url, cols, rows }) => {
  const bin = findGit();
  if (!bin) throw new Error('O Git não está instalado.');
  const args = { pull: ['pull', '--ff-only'], push: ['push', '-u', 'origin', 'HEAD'], fetch: ['fetch'] }[action];
  return runGit(id, bin, args, root, cols, rows);
});
handle('git:clone', async ({ id, url, cols, rows }) => {
  const bin = findGit();
  if (!bin) throw new Error('O Git não está instalado.');
  url = String(url || '').trim();
  if (/^[\w.-]+\/[\w.-]+$/.test(url)) url = `https://github.com/${url}.git`;
  if (!/^(https:\/\/|git@)[\w.-]+[/:][\w./~-]+$/.test(url)) throw new Error('Cole o endereço do repositório, como https://github.com/dono/projeto');
  const name = url.replace(/\/+$/, '').split(/[/:]/).pop().replace(/\.git$/, '');
  const r = process.env.ZZZ_HIDDEN ? { filePaths: [process.env.ZZZ_PICK] } : await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: `Onde colocar a pasta "${name}"?` });
  if (r.canceled) return null;
  const dest = path.join(r.filePaths[0], name);
  if (fs.existsSync(dest)) throw new Error(`Já existe uma pasta "${name}" ali.`);
  await runGit(id, bin, ['clone', '--progress', '--', url, dest], r.filePaths[0], cols, rows);
  config.recent = [dest, ...config.recent].slice(0, 8);
  return dest;
});
function runGit(id, bin, args, cwd, cols, rows) {
  if (!args) throw new Error('Ação desconhecida');
  killTerm(id);
  const t = pty.spawn(bin, args, { name: 'xterm-256color', cwd, env: cleanEnv(process.env), cols: cols || 80, rows: rows || 24 });
  terms.set(id, t);
  t.onData(d => send('term:data', id, d));
  t.onExit(({ exitCode }) => { if (terms.get(id) === t) { terms.delete(id); send('term:exit', id, exitCode); } });
  return true;
}

// ---------- GitHub ----------
// Pastas já abertas no zzz que são cópia de cada repositório.
function localCopies() {
  const out = {};
  for (const dir of config.recent) {
    try {
      const url = /\[remote "origin"\][^[]*?url\s*=\s*(\S+)/.exec(fs.readFileSync(path.join(dir, '.git', 'config'), 'utf8'))?.[1];
      const r = parseRemote(url);
      if (r) out[r.full.toLowerCase()] ??= dir;
    } catch {}
  }
  return out;
}
handle('gh:account', () => github.account());
handle('gh:login', () => github.signIn());
handle('gh:cancel', () => github.cancel());
handle('gh:logout', () => github.signOut());
handle('gh:repos', async () => { const here = localCopies(); return (await github.repos()).map(r => ({ ...r, here: here[r.full.toLowerCase()] || null })); });
handle('gh:repo', async () => github.repo(await git('config', '--get', 'remote.origin.url')));
handle('gh:publish', async a => {
  await refuseBroad();
  await git('rev-parse', '--verify', 'HEAD').catch(() => { throw new Error('Faça o primeiro commit antes de publicar.'); });
  if ((await git('remote')).trim()) throw new Error('Este projeto já tem um endereço de envio.');
  const r = await github.create(a);
  await git('remote', 'add', 'origin', r.clone);
  return r;
});
// O que o Claude pode fazer com as pipelines internas. O zzz anota; quem executa é o Claude.
function pipelineTool(name, a) {
  if (!root) throw new Error('No project is open.');
  if (name === 'ver_pipeline') {
    const v = esteiras.view();
    if (!v.pipelines.length) return 'This project has no internal pipeline yet.';
    return JSON.stringify(v.pipelines.map(p => { const last = v.runs.find(r => r.file === p.file); return { nome: p.name, arquivo: p.file, erro: p.error, etapas: p.jobs.map(j => ({ nome: j.name, faz: j.steps[0], comando: j.command || undefined, agente: j.agent || undefined, depois_de: j.needs })), ultima_vez: last && { quando: last.at, resultado: last.state, etapas: esteiras.jobs(last.id).map(j => ({ nome: j.name, estado: j.state, saida: j.state === 'quebrou' ? j.output?.slice(-3000) : undefined })) } }; }));
  }
  if (name === 'salvar_pipeline') { const s = esteiras.save(a); return `${s.isNew ? 'Created' : 'Updated'} "${s.nome}" in ${s.file}. The user already sees it in the Pipeline window. Nothing was run.`; }
  if (name === 'comecar_pipeline') return `Recording. Run these stages in order, reporting each with marcar_etapa:\n${JSON.stringify(esteiras.start(a.pipeline, a.motivo))}`;
  return esteiras.mark(a.pipeline, a.etapa, a.estado, a.saida);
}
// Pipeline: a tela só consulta. Nenhuma destas chamadas cria, muda ou manda rodar nada.
const repoHere = async () => parseRemote((await git('config', '--get', 'remote.origin.url').catch(() => '')).trim());
handle('pipeline:get', async () => {
  const mine = esteiras.view(), fromGithub = readPipelines(root), out = { pipelines: [...mine.pipelines, ...fromGithub], runs: mine.runs, note: '' };
  if (!fromGithub.length) return out;
  const r = await repoHere();
  if (!r) return { ...out, note: 'Este projeto ainda não está no GitHub, então aqui aparece só o desenho.' };
  try {
    if (!(await github.auth())) return { ...out, note: 'Entre no GitHub para ver aqui se ela passou ou quebrou.' };
    out.runs = mine.runs.concat(((await github.api(`/repos/${r.full}/actions/runs?per_page=50`)).workflow_runs || []).map(runView));
  } catch (e) { out.note = e.message; }
  return out;
});
handle('pipeline:jobs', async id => {
  if (typeof id === 'string') return esteiras.jobs(id);
  const r = await repoHere();
  if (!r || !Number.isSafeInteger(id)) return [];
  return ((await github.api(`/repos/${r.full}/actions/runs/${id}/jobs?per_page=100`)).jobs || []).map(jobView);
});
handle('gh:open', url => { if (/^https:\/\/github\.com\//.test(url)) return shell.openExternal(url); throw new Error('Endereço recusado.'); });

// ---------- app ----------
async function main() {
  try { config = { ...config, ...JSON.parse(fs.readFileSync(configFile(), 'utf8')) }; } catch {}
  config.run ??= {}; config.alerts = { popup: true, sound: true, ...config.alerts };
  if (config.limits) limits = config.limits;
  app.setAppUserModelId('zzz.ide');
  Menu.setApplicationMenu(null);
  protocol.handle('zzz', req => serve(req, APP_ROOT, safe));
  bridge = new Bridge({
    dir: path.join(app.getPath('userData'), 'ponte'),
    onEvent,
    permission,
    newAgent: a => {
      if (!root) throw new Error('No project is open.');
      const made = createAgent(root, { name: a.nome, description: String(a.faz || ''), instructions: String(a.instrucoes || ''), model: a.modelo, scope: 'projeto' });
      if (a.profissao) { config.sprites[made.name] = { oficio: a.profissao }; saveConfig(); }
      send('agent-made', made);
      return made.newDir ? `Created "${made.name}". It is this project's first agent, so you cannot call it yet: when you finish, ask the user to click "Reabrir" in the notice, or to use "Anteriores" in the Claude window.` : `Created "${made.name}". The user can already see it. It becomes callable after a few seconds; if calling it fails, wait briefly and try once more.`;
    },
    promptContext,
    runOutput,
    onStatus,
    pipeline: pipelineTool,
    getContext: () => ({
      file: editor.file && rel(editor.file), line: editor.line, selection: editor.selection || null,
      tabs: (editor.tabs || []).map(rel), unsaved: (editor.dirty || []).map(rel), problems: editor.problems || [],
    }),
    openFile: async (p, line) => {
      const full = safe(p);
      await fsp.access(full);
      send('open', full, line);
    },
  });
  esteiras = new Esteiras(path.join(app.getPath('userData'), 'esteiras'), file => send('pipeline', file));
  commands = writeCommands(path.join(app.getPath('userData'), 'comandos'));
  await bridge.start();
  setInterval(() => tracker.poll(), 800);

  win = new BrowserWindow({
    width: 1480, height: 900, minWidth: 980, minHeight: 600, backgroundColor: '#13211f', title: 'zzz', icon: path.join(APP_ROOT, 'zzz.png'), show: !process.env.ZZZ_HIDDEN,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#13211f', symbolColor: '#b9cbc4', height: 40 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // Nos testes a janela fica fora da tela, para não atrapalhar quem está usando o PC.
  if (process.env.ZZZ_HIDDEN) { win.setPosition(-4000, 0); win.showInactive(); }
  notifier = new Notifier({ main: win, hidden: !!process.env.ZZZ_HIDDEN, onClick: n => { if (win.isMinimized()) win.restore(); win.show(); win.focus(); send('show-agent', n.who); } });
  win.on('focus', () => { notifier.hide(); win.flashFrame(false); });
  win.on('closed', () => notifier.hide());
  // A prévia do jogo pode prender o mouse e usar a tela cheia, mas não ganha câmera, microfone nem o resto.
  session.defaultSession.setPermissionRequestHandler((wc, what, reply, d) => reply(String(d.requestingUrl || '').startsWith('zzz://') || ['pointerLock', 'fullscreen'].includes(what)));
  session.defaultSession.setPermissionCheckHandler((wc, what, origin) => String(origin).startsWith('zzz://') || ['pointerLock', 'fullscreen'].includes(what));
  win.webContents.on('console-message', e => {
    if (!e.frame || e.frame === win.webContents.mainFrame || !run.url) return;
    const where = e.sourceId ? ` (${e.sourceId.replace(/^https?:\/\/[^/]+\//, '')}:${e.lineNumber})` : '';
    const line = `${e.level === 'error' ? 'ERRO ' : e.level === 'warning' ? 'AVISO ' : ''}${e.message}${where}`;
    keepOutput(`${line}\n`);
    send('run:console', { level: e.level, line });
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => e.preventDefault());
  let closing = false;
  win.on('close', e => {
    if (closing || !editor.dirty?.length) return;
    e.preventDefault();
    const n = editor.dirty.length;
    const r = dialog.showMessageBoxSync(win, { type: 'question', message: n === 1 ? `${path.basename(editor.dirty[0])} tem alterações não salvas.` : `${n} arquivos têm alterações não salvas.`, buttons: ['Voltar', 'Sair sem salvar'], defaultId: 0, cancelId: 0 });
    if (r === 1) { closing = true; win.close(); }
  });
  if (process.argv.includes('--dev') || process.env.ZZZ_DEV) win.webContents.on('console-message', e => console.log(`[tela] ${e.message}`));
  if (process.env.ZZZ_PROJECT) { openProject(process.env.ZZZ_PROJECT); }
  await win.loadURL('zzz://app/renderer/index.html');
}

handle('project:current', () => (root ? { root, name: path.basename(root) } : null));

app.whenReady().then(main).catch(e => { dialog.showErrorBox('O zzz não conseguiu abrir', String(e.stack || e)); app.quit(); });
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { side.stop(); for (const id of [...terms.keys()]) killTerm(id); stopSite(); github.cancel(); watcher?.close(); bridge?.stop(); });
