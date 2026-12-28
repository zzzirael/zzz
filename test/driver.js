// Abre o app de verdade, com o claude de verdade, contra uma API falsa local. Não usa sua conta nem sua configuração.
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawn, execFileSync } = require('child_process');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const KEY = ['sk', 'ant', 'api03-teste-local-sem-valor-00000000000000000000'].join('-');

function png(w, h) {
  const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); const o = Buffer.alloc(b.length + 8); o.writeUInt32BE(d.length); b.copy(o, 4); o.writeUInt32BE(~c >>> 0, b.length + 4); return o; };
  const raw = Buffer.alloc(h * (w * 4 + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 4 + 1) + 1 + x * 4; const on = (x - w / 2) ** 2 + (y - h / 2) ** 2 < (w / 2.3) ** 2; raw.set(on ? [240, 180 - y * 4, 70, 255] : [0, 0, 0, 0], o); }
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function wav(sec) {
  const n = 22050 * sec, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.sin(i / 12) * 26000 * Math.abs(Math.sin(i / 7000)), 44 + i * 2);
  return b;
}

function mockApi(project, log) {
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    let body = {}; try { body = JSON.parse(Buffer.concat(chunks)); } catch {}
    if (!req.url.startsWith('/v1/messages') || req.url.includes('count_tokens')) { res.writeHead(req.url.includes('count_tokens') ? 200 : 404, { 'content-type': 'application/json' }); return res.end('{"input_tokens":10}'); }
    const system = JSON.stringify(body.system || ''), all = JSON.stringify(body.messages || []);
    const sub = system.includes('MARCA_ARTISTA');
    const results = (body.messages || []).flatMap(m => (Array.isArray(m.content) ? m.content : [])).filter(b => b.type === 'tool_result').length;
    const tools = (body.tools || []).map(t => t.name);
    log.push({ sub, results, tools, all, system, body });
    let out;
    if (sub) {
      await sleep(900);
      const file = path.join(project, 'src', 'arte.lua');
      out = results === 0 ? [{ text: 'PROGRESSO: 1/3' }, { tool: 'Write', input: { file_path: file, content: '-- arte feita pelo agente\nlocal cor = "laranja"\nreturn cor\n' } }]
        : results === 1 ? [{ text: 'PROGRESSO: 2/3' }, { tool: 'Read', input: { file_path: file } }] : [{ text: 'PROGRESSO: 3/3\nArte pronta.' }];
    } else if (tools.includes('Agent') && all.includes('PEDIDO_TESTE') && results === 0) out = [{ tool: 'Agent', input: { subagent_type: 'artista', description: 'Fazer arte', prompt: 'Faça a arte' } }];
    else if (all.includes('EDITAR_TESTE') && results < 2) out = [results ? { tool: 'Write', input: { file_path: path.join(project, 'src', 'arte.lua'), content: '-- arte do Claude\n' } } : { tool: 'Read', input: { file_path: path.join(project, 'src', 'arte.lua') } }];
    else if (all.includes('TAREFAS_TESTE') && results < 5) {
      await sleep(1100);
      out = [[{ text: 'Vou melhorar a **cidade** em três passos.' }, { tool: 'mcp__zzz__tarefas', input: { itens: [{ texto: 'Ler a arte atual', estado: 'fazendo' }, { texto: 'Melhorar prédios e animações', estado: 'pendente' }, { texto: 'Rodar todos os testes', estado: 'pendente' }] } }],
        [{ tool: 'Read', input: { file_path: path.join(project, 'src', 'arte.lua') } }], [{ tool: 'Read', input: { file_path: path.join(project, 'src', 'jogador.lua') } }],
        [{ text: 'A arte está lida. Agora começo a parte visual: prédios e gente na rua.' }, { tool: 'mcp__zzz__tarefas', input: { avancar: true } }],
        [{ tool: 'Bash', input: { command: 'sleep 5', description: 'Desenhando os prédios' } }]][results];
    } else if (all.includes('TAREFAS_TESTE')) out = [{ text: 'Prontinho.\n\n| Parte | Estado |\n|---|---|\n| Prédios | `feitos` |' }];
    else if (all.includes('LADO_AGE')) out = all.includes('switched off for side') ? [{ text: 'Isso só dá para fazer na **conversa principal**.' }] : [{ tool: 'Write', input: { file_path: path.join(project, 'invadiu.txt'), content: 'x' } }];
    else if (all.includes('LADO_TESTE')) { await sleep(700); out = [{ text: 'A gravidade fica em `src/jogador.lua`.' }]; }
    else if (all.includes('DEMORA_TESTE')) { await sleep(6000); out = [{ text: 'Terminei o trabalho longo.' }]; }
    else if (all.includes('ESTEIRA_TESTE')) out = [{ tool: 'mcp__zzz__salvar_pipeline', input: { nome: 'Jogo', etapas: [{ nome: 'Conferir arte', faz: 'Confere o tamanho das imagens', agente: 'artista', comando: 'node arte.js' }, { nome: 'Testar', faz: 'Roda os testes do jogo', comando: 'node testes.js' }, { nome: 'Montar', faz: 'Junta tudo numa versão', comando: 'node monta.js', depois_de: ['Conferir arte', 'Testar'] }] } },
      { tool: 'mcp__zzz__comecar_pipeline', input: { motivo: 'Pulo mais alto' } }, { tool: 'mcp__zzz__marcar_etapa', input: { etapa: 'Conferir arte', estado: 'rodando' } }, { tool: 'mcp__zzz__marcar_etapa', input: { etapa: 'conferir arte', estado: 'ok', saida: '12 imagens certas' } },
      { tool: 'mcp__zzz__marcar_etapa', input: { etapa: 'Testar', estado: 'rodando' } }, { tool: 'mcp__zzz__marcar_etapa', input: { etapa: 'Testar', estado: 'quebrou', saida: 'ERRO: o herói atravessa o chão\n  em testes.js:12' } }].slice(results, results + 1).concat(results > 5 ? [{ text: 'O teste do chão quebrou. Quer que eu conserte?' }] : []);
    else if (all.includes('SAIDA_TESTE') && results === 0) out = [{ tool: 'mcp__zzz__saida_do_projeto', input: {} }];
    else if (all.includes('CRIAR_TESTE') && results === 0) out = [{ tool: 'mcp__zzz__criar_agente', input: { nome: 'Músico', faz: 'Compõe a trilha do jogo', instrucoes: 'Use só instrumentos de 8 bits.', profissao: 'som' } }];
    else if (all.includes('PERGUNTA_UMA') && results === 0) out = [{ tool: 'AskUserQuestion', input: { questions: [{ question: 'Qual cor do herói?', header: 'Cor', multiSelect: false, options: [{ label: 'Azul', description: 'Fria' }, { label: 'Vermelho', description: 'Quente' }] }] } }];
    else if (all.includes('PERGUNTA_TESTE') && results === 0) out = [{ tool: 'AskUserQuestion', input: { questions: [
      { question: 'Qual estilo de arte?', header: 'Arte', multiSelect: false, options: [{ label: 'Pixel art', description: 'Leve e combina com o resto' }, { label: 'Desenho à mão', description: 'Mais detalhado e mais demorado' }] },
      { question: 'Quais fases entram agora?', header: 'Fases', multiSelect: true, options: [{ label: 'Floresta', description: 'A primeira do jogo' }, { label: 'Caverna', description: 'Mais escura' }, { label: 'Castelo', description: 'Tem o chefe' }] }] } }];
    else if (all.includes('PLANO_TESTE') && results < 2) out = results ? [{ tool: 'ExitPlanMode', input: {} }] : [{ tool: 'Write', input: { file_path: JSON.parse(`"${/[A-Z]:[^"\s]*?plans[^"\s]*?\.md/.exec(all)?.[0] || ''}"`), content: '# Plano da loja\n\n1. Criar `src/loja.lua`\n2. Ligar os **botões**\n3. Testar a compra\n' } }];
    else out = [{ text: 'Tudo certo por aqui.' }];
    const usage = { input_tokens: 100, cache_creation_input_tokens: 2000, cache_read_input_tokens: 5000, output_tokens: 50 };
    const id = `msg_${Date.now()}${Math.random().toString(36).slice(2, 8)}`;
    const content = out.map((o, i) => (o.tool ? { type: 'tool_use', id: `toolu_${id.slice(4)}${i}`, name: o.tool, input: o.input } : { type: 'text', text: o.text }));
    const stop_reason = out.some(o => o.tool) ? 'tool_use' : 'end_turn';
    const message = { id, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage };
    if (!body.stream) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ...message, content, stop_reason })); }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const ev = d => res.write(`event: ${d.type}\ndata: ${JSON.stringify(d)}\n\n`);
    ev({ type: 'message_start', message });
    content.forEach((c, index) => {
      ev({ type: 'content_block_start', index, content_block: c.type === 'text' ? { type: 'text', text: '' } : { ...c, input: {} } });
      ev({ type: 'content_block_delta', index, delta: c.type === 'text' ? { type: 'text_delta', text: c.text } : { type: 'input_json_delta', partial_json: JSON.stringify(c.input) } });
      ev({ type: 'content_block_stop', index });
    });
    ev({ type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 50 } });
    ev({ type: 'message_stop' });
    res.end();
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

// Imita o pedaço da API do GitHub que o zzz usa.
function mockGithub() {
  const gh = { logged: false, repos: [], asked: [] };
  const repo = (name, x = {}) => ({ full_name: `bichinho/${name}`, name, owner: { login: 'bichinho' }, private: true, description: '', html_url: `https://github.com/bichinho/${name}`, clone_url: `https://github.com/bichinho/${name}.git`, pushed_at: new Date(Date.now() - 3 * 864e5).toISOString(), language: 'Lua', default_branch: 'main', ...x });
  gh.repos.push(repo('jogo-da-floresta', { description: 'Plataforma em pixel art', pushed_at: new Date().toISOString() }), repo('ferramentas-de-mapa', { private: false, language: 'Python' }), repo('site'));
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null, say = (x, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(x)); };
    gh.asked.push(`${req.method} ${req.url}`);
    if (req.url === '/_contas') return say(gh.logged ? ['bichinho'] : []);
    if (req.url === '/_entrar') { gh.logged = true; return say({}); }
    if (req.url === '/_sair') { gh.logged = false; return say({}); }
    if (req.headers.authorization !== 'Bearer falso') return say({ message: 'Bad credentials' }, 401);
    if (req.url === '/user') return say({ login: 'bichinho', name: 'Bichinho', id: 7, html_url: 'https://github.com/bichinho', avatar_url: '' });
    if (req.url.startsWith('/user/repos') && req.method === 'GET') return say(gh.repos);
    if (req.url === '/user/repos') { const r = repo(body.name, { private: body.private, description: body.description }); gh.repos.unshift(r); return say(r, 201); }
    if (/\/actions\/runs\?/.test(req.url)) return say({ workflow_runs: gh.runs || [] });
    const run = /\/actions\/runs\/(\d+)\/jobs/.exec(req.url);
    if (run) return say({ jobs: gh.jobs?.[run[1]] || [] });
    const r = gh.repos.find(x => `/repos/${x.full_name}` === req.url);
    return r ? say(r) : say({ message: 'Not Found' }, 404);
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => { gh.server = server; r(gh); }));
}

// de: pasta de uma abertura anterior, para testar o que sobrevive ao fechar.
async function launch({ empty = false, novo = false, de = null, larga = false, pasta = null, mock = mockApi } = {}) {
  const dir = de || fs.mkdtempSync(path.join(os.tmpdir(), 'zzz-e-'));
  const project = path.join(dir, 'meu-jogo'), cfg = path.join(dir, 'cfg');
  const put = (f, c) => { if (de) return; const p = path.join(project, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c); };
  put('src/jogador.lua', 'local Jogador = {}\n\nfunction Jogador.novo(nome)\n  return { nome = nome, vida = 100 }\nend\n\nreturn Jogador\n');
  put('src/arte.lua', '-- arte antiga\nreturn nil\n');
  put('assets/moeda.png', png(32, 32));
  put('assets/pulo.wav', wav(2));
  put('README.md', '# Meu jogo\n');
  put('.claude/agents/artista.md', '---\nname: artista\ndescription: Faz os gráficos do jogo\n---\nMARCA_ARTISTA\n');
  put('.claude/agents/trilha.md', '---\nname: trilha\ndescription: Cria sons e música\n---\nMARCA_SOM\n');
  fs.mkdirSync(cfg, { recursive: true });
  const trust = { hasTrustDialogAccepted: true, hasCompletedProjectOnboarding: true };
  if (!novo) fs.writeFileSync(path.join(cfg, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, theme: 'dark', customApiKeyResponses: { approved: [KEY.slice(-20)], rejected: [] }, projects: { [project]: trust, [project.replace(/\\/g, '/')]: trust } }));
  fs.writeFileSync(path.join(cfg, 'settings.json'), JSON.stringify({ permissions: { defaultMode: 'default' } }));
  const log = [];
  const api = await mock(project, log);
  const gh = await mockGithub(), remoto = path.join(dir, 'github').replace(/\\/g, '/');
  // Nos testes, github.com aponta para uma pasta deste PC.
  const toLocal = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `url.file:///${remoto}/.insteadOf`, GIT_CONFIG_VALUE_0: 'https://github.com/bichinho/' };
  const env = { ...process.env, ...toLocal, ZZZ_GITHUB: `http://127.0.0.1:${gh.server.address().port}`, ZZZ_PICK: path.join(dir, 'clones'), ZZZ_DATA: path.join(dir, 'dados'), ZZZ_PROJECT: project, ZZZ_HIDDEN: '1', ZZZ_DEV: '1', CLAUDE_CONFIG_DIR: cfg, ANTHROPIC_API_KEY: KEY, ANTHROPIC_BASE_URL: `http://127.0.0.1:${api.address().port}`, DISABLE_AUTOUPDATER: '1', DISABLE_TELEMETRY: '1', DISABLE_ERROR_REPORTING: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  if (larga) env.ZZZ_LARGA = project;
  if (pasta) env.ZZZ_PROJECT = pasta;
  if (empty) delete env.ZZZ_PROJECT;
  for (const k of ['NO_COLOR', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN']) delete env[k];
  const app = spawn(require('electron'), [path.join(__dirname, '..'), '--remote-debugging-port=0', '--disable-features=CalculateNativeWinOcclusion'], { env, windowsHide: true });
  let output = '';
  app.stdout.on('data', d => { output += d; }); app.stderr.on('data', d => { output += d; });
  const until = async (fn, what, ms = 20000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`Tempo esgotado: ${what}\n${output.slice(-1500)}`); await sleep(120); } };
  const port = (await until(() => /127\.0\.0\.1:(\d+)\/devtools/.exec(output), 'app abrir'))[1];
  const page = await until(async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && t.url.startsWith('zzz')), 'janela');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, f) => { ws.onopen = r; ws.onerror = f; });
  const errors = []; let n = 0; const pending = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.method === 'Runtime.exceptionThrown') { const x = d.params.exceptionDetails; errors.push((x.exception?.description || x.text) + ' ' + (x.url || '')); } if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') errors.push(d.params.entry.text + ' ' + (d.params.entry.url || '')); pending.get(d.id)?.(d); pending.delete(d.id); };
  const cdp = (method, params = {}) => new Promise((r, f) => { const id = ++n; pending.set(id, d => (d.error ? f(new Error(d.error.message)) : r(d.result))); ws.send(JSON.stringify({ id, method, params })); });
  await cdp('Runtime.enable'); await cdp('Log.enable');
  const js = async expression => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const shot = async name => { const { data } = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(process.env.ZZZ_SHOTS || dir, `${name}.png`), Buffer.from(data, 'base64')); };
  const close = async ({ keep = false } = {}) => {
    ws.close(); gh.server.closeAllConnections(); gh.server.close(); api.closeAllConnections(); api.close();
    try { execFileSync('taskkill', ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
    await sleep(500);
    if (keep) return dir;
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  };
  return launch.last = { dir, gh, port, env, js, cdp, shot, until, close, project, log, errors, output: () => output, sleep };
}

module.exports = { launch, sleep };
