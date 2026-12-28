// Descobre como rodar o projeto e serve jogos de navegador numa prévia local.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { onPath } = require('./tools');
const { TYPES } = require('./serve');

const has = (root, f) => fs.existsSync(path.join(root, f));

// Cada opção: { id, label, kind, cmd }. kind: 'comando' roda no zzz, 'site' abre a prévia, 'abrir' chama o programa do arquivo.
function detect(root, env = process.env) {
  const out = [], add = (label, kind, cmd, note = '') => out.push({ id: `${kind}:${cmd}`, label, kind, cmd, note });
  let names = [];
  try { names = fs.readdirSync(root); } catch {}
  const roblox = names.filter(n => /\.rbxlx?$/i.test(n));
  for (const n of roblox) add(`Roblox Studio: ${n}`, 'abrir', n, 'Abre no Roblox Studio. Os erros aparecem lá no Studio, não aqui.');
  if (names.includes('default.project.json')) add('Roblox com Rojo', 'comando', 'rojo serve', 'Depois conecte o plugin do Rojo no Studio.');
  if (names.includes('project.godot')) {
    const exe = ['godot.exe', 'godot4.exe'].map(n => onPath(n, env)).find(Boolean);
    add('Godot', 'comando', exe ? `"${exe}" --path .` : 'godot --path .', exe ? '' : 'Não achei o Godot neste PC. Troque "godot" pelo caminho do programa, entre aspas.');
  }
  if (has(root, 'ProjectSettings/ProjectVersion.txt')) {
    const v = /m_EditorVersion:\s*(\S+)/.exec(fs.readFileSync(path.join(root, 'ProjectSettings/ProjectVersion.txt'), 'utf8'))?.[1] || '';
    const exe = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Unity', 'Hub', 'Editor', v, 'Editor', 'Unity.exe');
    add(`Unity ${v}`, 'comando', `"${exe}" -projectPath . -logFile -`, fs.existsSync(exe) ? 'Abre o projeto na Unity. O registro dela aparece aqui.' : `Não achei a Unity ${v} neste PC.`);
  }
  if (names.includes('package.json')) {
    try {
      const { scripts = {} } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
      for (const s of ['dev', 'start', 'serve', 'preview', 'test']) if (scripts[s]) add(`npm run ${s}`, 'comando', `npm run ${s}`, has(root, 'node_modules') ? '' : 'Se reclamar de algo faltando, rode npm install no Terminal antes.');
    } catch {}
  }
  if (names.includes('index.html')) add('Página do jogo (index.html)', 'site', 'index.html');
  if (names.includes('main.lua')) add('LÖVE', 'comando', 'love .');
  for (const n of ['main.py', 'game.py', 'app.py']) if (names.includes(n)) add(`Python: ${n}`, 'comando', `python ${n}`);
  if (names.includes('Cargo.toml')) add('Rust', 'comando', 'cargo run');
  if (names.some(n => /\.(csproj|sln)$/i.test(n)) && !has(root, 'ProjectSettings')) add('.NET', 'comando', 'dotnet run');
  if (names.includes('go.mod')) add('Go', 'comando', 'go run .');
  return out;
}

const strip = s => s.replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\x1b[@-_]/g, '').replace(/\r(?!\n)/g, '');
const localUrl = text => /https?:\/\/(?:localhost|127\.0\.0\.1):\d+(?:\/[\w./-]*)?/.exec(text)?.[0] || null;

// Servidor de arquivos só para a prévia: escuta apenas neste PC e não mostra pastas ocultas, como .git.
function serveSite(root) {
  const server = http.createServer(async (req, res) => {
    const end = code => { res.writeHead(code); res.end(); };
    try {
      // Um site de fora apontando para este endereço chegaria com outro nome aqui.
      if (req.headers.host !== `127.0.0.1:${server.address().port}`) return end(403);
      if (!['GET', 'HEAD'].includes(req.method)) return end(405);
      const name = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let file = path.join(root, name);
      const r = path.relative(root, file);
      if (r.startsWith('..') || path.isAbsolute(r) || r.split(path.sep).some(p => p.startsWith('.'))) return end(404);
      let st = await fs.promises.stat(file);
      if (st.isDirectory()) { file = path.join(file, 'index.html'); st = await fs.promises.stat(file); }
      const ext = path.extname(file).slice(1).toLowerCase();
      const type = { mjs: 'text/javascript', wasm: 'application/wasm', txt: 'text/plain' }[ext] || TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': /^text|json/.test(type) ? `${type}; charset=utf-8` : type, 'Content-Length': st.size, 'Cache-Control': 'no-store' });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch { if (!res.headersSent) end(404); }
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${server.address().port}/`, stop: () => { server.closeAllConnections(); server.close(); } }));
  });
}

module.exports = { detect, strip, localUrl, serveSite };
