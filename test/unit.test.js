const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Tracker, TranscriptTail } = require('../main/tracker');
const { Permissions, preview } = require('../main/permissions');
const { parseRange } = require('../main/serve');
const { parseFrontmatter, slug, createAgent, listAgents } = require('../main/agents');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zzz-u-'));
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, 'cfg');
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const line = (id, out, text = '') => `${JSON.stringify({ type: 'assistant', message: { id, content: [{ type: 'text', text }], usage: { input_tokens: 2, cache_creation_input_tokens: 10, cache_read_input_tokens: 100, output_tokens: out } } })}\n`;

test('conta cada resposta uma vez, mesmo repetida e escrita em pedaços', () => {
  const f = path.join(tmp, 't.jsonl');
  const second = line('b', 7, 'ação PROGRESSO: 2/5');
  fs.writeFileSync(f, line('a', 1) + line('a', 5) + second.slice(0, 40));
  const t = new TranscriptTail(f);
  t.poll();
  assert.deepEqual(t.tokens(), { fresh: 12, output: 5, cached: 100 });
  fs.appendFileSync(f, second.slice(40));
  t.poll();
  assert.deepEqual(t.tokens(), { fresh: 24, output: 12, cached: 200 });
  assert.deepEqual(t.progress, { done: 2, total: 5 });
});

test('separa agentes, espera permissão e se recupera de interrupção', () => {
  const t = new Tracker();
  const sub = { session_id: 's', transcript_path: path.join(tmp, 's.jsonl'), agent_id: 'x1', agent_type: 'artista' };
  t.handle({ hook_event_name: 'UserPromptSubmit', session_id: 's' });
  t.handle({ ...sub, hook_event_name: 'SubagentStart' });
  t.handle({ ...sub, hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: 'C:\\p\\a.lua' } });
  let s = t.snapshot();
  assert.equal(s.runs[0].action, 'Escrevendo a.lua');
  assert.equal(s.main.steps, 0);
  t.handle({ ...sub, hook_event_name: 'PermissionRequest', tool_name: 'Write', tool_input: { file_path: 'a.lua' } });
  assert.ok(t.waiting());
  t.answered();
  assert.ok(!t.waiting());
  t.interrupted();
  assert.equal(t.snapshot().main.status, 'idle');
  t.handle({ ...sub, hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: 'a.lua' } });
  assert.equal(t.snapshot().runs[0].status, 'working');
  t.handle({ ...sub, hook_event_name: 'SubagentStop', last_assistant_message: 'ok' });
  s = t.snapshot();
  assert.equal(s.runs[0].status, 'done');
  assert.deepEqual(s.runs[0].files, ['a.lua']);
});

test('progresso vem da lista de tarefas', () => {
  const t = new Tracker();
  for (const id of ['1', '2']) t.handle({ hook_event_name: 'PostToolUse', tool_name: 'TaskCreate', tool_input: {}, tool_response: { task: { id } } });
  t.handle({ hook_event_name: 'PostToolUse', tool_name: 'TaskUpdate', tool_input: { taskId: '1', status: 'completed' } });
  assert.deepEqual(t.snapshot().main.progress, { done: 1, total: 2 });
});

test('cada profissão se reconhece e só usa cores que existem', async () => {
  const { OFICIOS, guessSprite, drawSprite } = await import('../renderer/sprites.js');
  for (const o of OFICIOS) {
    assert.equal(guessSprite(slug(o.nome), o.faz).oficio, o.id, o.nome);
    assert.equal(guessSprite('ajudante', o.faz).oficio, o.id, `descrição de ${o.nome}`);
    assert.ok(!drawSprite({ oficio: o.id }).includes('undefined'), o.nome);
  }
  assert.equal(guessSprite('zé', 'ajuda em tudo').oficio, '');
  // Escolhas salvas na primeira versão, com outros bichos, continuam abrindo.
  assert.ok(drawSprite({ bicho: 'gato', oficio: 'arte' }).includes('<rect'));
});

test('trechos de vídeo', () => {
  assert.deepEqual(parseRange('bytes=0-', 10), { start: 0, end: 9 });
  assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9 });
  assert.deepEqual(parseRange('bytes=4-99', 10), { start: 4, end: 9 });
  assert.deepEqual(parseRange('bytes=10-', 10), { bad: true });
  assert.equal(parseRange(null, 10), null);
});

test('cria e lê agentes', () => {
  assert.equal(slug('Artista de Ícones!'), 'artista-de-icones');
  assert.equal(parseFrontmatter('---\r\nname: a\r\ndescription: >\r\n  um\r\n  dois\r\nmodel: opus\r\n---\r\n').description, 'um dois');
  const desc = 'Faz "arte": sprites\ne ícones';
  const made = createAgent(tmp, { name: 'Artista', description: desc, model: 'sonnet' });
  assert.ok(made.newDir);
  assert.equal(listAgents(tmp)[0].description, desc);
  assert.throws(() => createAgent(tmp, { name: 'artista', description: 'x' }), /Já existe/);
});

test('permissão: só a escolha feita vira decisão', async () => {
  const p = new Permissions(() => {});
  const ev = { tool_name: 'Bash', tool_input: { command: 'dir' }, permission_suggestions: [{ type: 'addRules', behavior: 'allow', destination: 'userSettings', rules: [{ toolName: 'Bash', ruleContent: 'dir' }] }] };
  const decide = async (choice, reason) => { const h = p.ask(ev); p.answer(h.id, choice, reason); return (await h.answer).hookSpecificOutput.decision; };
  assert.deepEqual(await decide('allow'), { behavior: 'allow' });
  const always = await decide('session');
  assert.equal(always.updatedPermissions[0].destination, 'session');
  assert.match((await decide('deny', 'use azul')).message, /use azul/);
  const h = p.ask(ev);
  assert.throws(() => p.answer(h.id, 'qualquer'));
  p.drop();
  assert.equal(await h.answer, null);
  assert.throws(() => p.answer(h.id, 'allow'));
  assert.equal(p.ask({ tool_name: 'AskUserQuestion' }), null);
  const q = p.ask({ tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: 'Cor?', options: [{ label: 'Azul' }] }] } });
  assert.throws(() => p.answer(q.id, 'allow'));
  assert.throws(() => p.answer(q.id, 'answers', { 'Cor?': ' ' }));
  p.answer(q.id, 'answers', { 'Cor?': 'Azul', intrusa: 'x' });
  assert.deepEqual((await q.answer).hookSpecificOutput.decision.updatedInput.answers, { 'Cor?': 'Azul' });
});

test('toda fantasia que o Claude pode escolher existe', async () => {
  const { JOBS } = require('../main/bridge');
  const src = fs.readFileSync(path.join(__dirname, '../renderer/sprites.js'), 'utf8');
  const { OFICIOS } = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);
  assert.deepEqual([...JOBS].sort(), OFICIOS.map(o => o.id).sort());
});

test('prévia mostra o arquivo como ficaria', () => {
  assert.equal(preview('a b a', 'Edit', { old_string: 'a', new_string: '$&', replace_all: true }), '$& b $&');
  assert.equal(preview('a b a', 'Edit', { old_string: 'a', new_string: 'c' }), 'c b a');
  assert.throws(() => preview('x', 'Edit', { old_string: 'a', new_string: 'c' }));
});

const { Changes } = require('../main/changes');
const { search } = require('../main/search');
const { detect, strip, localUrl, serveSite } = require('../main/runner');
const { parseRemote, repoName } = require('../main/github');
const { readLimits, current } = require('../main/limits');

test('desfazer sobrevive a fechar o app e devolve os bytes exatos', async () => {
  const proj = path.join(tmp, 'p1'), f = path.join(proj, 'a.txt'), novo = path.join(proj, 'b.txt'), old = Buffer.from([0xff, 0xfe, 65, 0, 13, 0]);
  fs.mkdirSync(proj); fs.writeFileSync(f, old);
  const a = new Changes(path.join(tmp, 'alt')); a.open(proj);
  a.before(f); fs.writeFileSync(f, 'um'); a.after(f, 'main');
  a.before(f); fs.writeFileSync(f, 'dois'); a.after(f, 'artista');
  a.before(novo); fs.writeFileSync(novo, 'x'); a.after(novo, 'main');
  const b = new Changes(path.join(tmp, 'alt')); b.open(proj);
  assert.deepEqual(b.list().map(c => [path.basename(c.file), c.by, c.isNew]).sort(), [['a.txt', 'artista', false], ['b.txt', 'main', true]]);
  const trashed = [];
  await b.undo(f); await b.undo(novo, p => trashed.push(p));
  assert.deepEqual(fs.readFileSync(f), old);
  assert.deepEqual(trashed, [novo]);
  const c = new Changes(path.join(tmp, 'alt')); c.open(proj);
  assert.equal(c.list().length, 0);
});

test('edição recusada não faz o desfazer apagar o que você escreveu depois', async () => {
  const proj = path.join(tmp, 'p2'), f = path.join(proj, 'a.txt');
  fs.mkdirSync(proj); fs.writeFileSync(f, 'antigo');
  const a = new Changes(path.join(tmp, 'alt')); a.open(proj);
  a.before(f);
  fs.writeFileSync(f, 'meu trabalho');
  a.before(f); fs.writeFileSync(f, 'do claude'); a.after(f, 'main');
  await a.undo(f);
  assert.equal(fs.readFileSync(f, 'utf8'), 'meu trabalho');
});

test('busca texto, ignora binário e pasta técnica', async () => {
  const proj = path.join(tmp, 'p3');
  fs.mkdirSync(path.join(proj, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'a.lua'), 'local Vida = 1\r\nvida vida\r\n');
  fs.writeFileSync(path.join(proj, 'b.bin'), Buffer.from('vida\0'));
  fs.writeFileSync(path.join(proj, 'node_modules', 'c.js'), 'vida');
  const o = { hidden: new Set(['node_modules']) };
  const r = await search(proj, 'VIDA', o);
  assert.equal(r.total, 3); assert.equal(r.files.length, 1);
  assert.deepEqual(r.files[0].hits.map(h => [h.line, h.col, h.hit]), [[1, 7, 'Vida'], [2, 1, 'vida'], [2, 6, 'vida']]);
  assert.equal((await search(proj, 'Vida', { ...o, exact: true })).total, 1);
  assert.equal(await search(proj, 'vida', { ...o, stop: () => true }), null);
});

test('reconhece o projeto, acha o endereço e não serve pasta oculta', async () => {
  const proj = path.join(tmp, 'p4');
  fs.mkdirSync(path.join(proj, '.git'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'index.html'), 'oi'); fs.writeFileSync(path.join(proj, '.git', 'config'), 'segredo');
  fs.writeFileSync(path.join(proj, 'package.json'), '{"scripts":{"dev":"vite"}}'); fs.writeFileSync(path.join(proj, 'mapa.rbxl'), '');
  assert.deepEqual(detect(proj, {}).map(o => o.kind + ':' + o.cmd), ['abrir:mapa.rbxl', 'comando:npm run dev', 'site:index.html']);
  assert.equal(localUrl(strip('  Local: \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m')), 'http://localhost:5173/');
  const s = await serveSite(proj);
  assert.equal(await (await fetch(s.url)).text(), 'oi');
  assert.equal((await fetch(s.url + '.git/config')).status, 404);
  assert.equal((await fetch(s.url + '..%2f..%2funit')).status, 404);
  s.stop();
});

test('desenha a pipeline a partir do arquivo', () => {
  const { toDrawing, parseYaml, jobView, runView } = require('../main/pipeline');
  const p = toDrawing('.github/workflows/ci.yml', [
    'name: "Testes: tudo" # comentário', 'on:', '  push:', '    branches: [main, "dev"]', '  pull_request:', 'jobs:',
    '  testar:', '    runs-on: ${{ matrix.os }}', '    strategy: { matrix: { os: [windows-latest, ubuntu-latest] } }', '    steps:', '    - uses: actions/checkout@v4', '    - uses: actions/setup-node@v4', '      with:', '        node-version: 22',
    '    - run: |', '        # prepara', '        npm ci', '', '        echo "a: b"', '    - name: Conferir: tudo', '      run: npm test',
    '  montar:', '    name: Montar o jogo', '    needs: testar', '    steps:', '      - run: npm run build # rápido',
    '  publicar:', '    needs:', '      - testar', '      - montar', '    steps:', '      - run: echo oi', ''].join('\r\n'));
  assert.equal(p.name, 'Testes: tudo');
  assert.deepEqual(p.when, ['a cada envio para main, dev', 'a cada pull request']);
  assert.deepEqual(p.jobs.map(j => [j.name, j.level]), [['testar', 0], ['Montar o jogo', 1], ['publicar', 2]]);
  assert.deepEqual(p.jobs[0].steps, ['Baixar o código', 'Preparar Node.js', 'Instalar dependências', 'Conferir: tudo']);
  assert.deepEqual(p.jobs[1].steps, ['Montar']);
  assert.equal(toDrawing('x.yml', 'on: push\njobs:\n  a:\n    needs: b\n  b:\n    needs: a\n').jobs.length, 2); // dependência em círculo não trava
  assert.throws(() => toDrawing('x.yml', 'isto não é uma pipeline'));
  assert.equal(parseYaml(''), null);
  assert.equal(runView({ id: 1, path: '.github/workflows/ci.yml@refs/heads/main', status: 'completed', conclusion: 'failure' }).state, 'quebrou');
  const j = jobView({ name: 'testar', status: 'in_progress', steps: [{ name: 'Set up job', status: 'completed', conclusion: 'success' }, { name: 'Run npm test', status: 'in_progress' }, { name: 'Post Run actions/checkout@v4', status: 'queued' }] });
  assert.deepEqual([j.state, j.steps], ['rodando', [{ name: 'Testar', state: 'rodando' }]]);
});

test('pipeline interna guarda etapas, resultado e histórico', () => {
  const { Esteiras } = require('../main/esteiras');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zzz-est-')), base = path.join(dir, 'dados'), root = path.join(dir, 'jogo');
  fs.mkdirSync(root);
  const seen = [], e = new Esteiras(base, f => seen.push(f));
  e.open(root);
  assert.throws(() => e.start(), /salvar_pipeline/);
  assert.throws(() => e.save({ nome: 'x', etapas: [{ nome: 'A', faz: 'a', depois_de: ['B'] }, { nome: 'B', faz: 'b', depois_de: ['A'] }] }), /círculo/);
  assert.throws(() => e.save({ nome: 'x', etapas: [{ nome: 'A', faz: 'a', depois_de: ['Z'] }] }), /não existe/);
  assert.throws(() => e.save({ nome: '../..', etapas: [{ nome: 'A', faz: 'a' }] }), /nome/);
  const s = e.save({ nome: '../Versão do jogo', etapas: [{ nome: 'Montar', comando: 'm', depois_de: ['testar'] }, { nome: 'Testar', comando: 't' }, { nome: 'Arte', faz: 'olha' }] });
  assert.equal(s.file, '.zzz/pipelines/versao-do-jogo.json');
  assert.ok(fs.existsSync(path.join(root, s.file)));
  assert.deepEqual(e.view().pipelines[0].jobs.map(j => j.level), [1, 0, 0]);
  assert.deepEqual(e.start('', 'primeira').map(x => x.nome), ['Testar', 'Arte', 'Montar']);
  e.mark('', 'Testar', 'rodando'); assert.equal(e.view().runs[0].state, 'rodando');
  e.mark('', 'Testar', 'quebrou', '\x1b[31mfalhou\x1b[0m'); e.mark('', 'Arte', 'ok');
  let jobs = e.jobs(e.view().runs[0].id);
  assert.deepEqual(jobs.map(j => j.state), ['pulou', 'quebrou', 'ok']); assert.equal(jobs[1].output, 'falhou');
  assert.equal(e.view().runs[0].state, 'quebrou');
  assert.throws(() => e.mark('', 'Outra', 'ok'), /As etapas são/); assert.throws(() => e.mark('', 'Arte', 'talvez'), /estado/);
  e.start(); e.mark('', 'Testar', 'rodando');
  const again = new Esteiras(base); again.open(root); // o zzz fechou no meio
  assert.deepEqual(again.view().runs.map(r => r.state), ['cancelou', 'quebrou']);
  again.mark('', 'Testar', 'ok'); again.mark('', 'Montar', 'ok'); again.mark('', 'Arte', 'ok');
  assert.equal(again.view().runs[0].state, 'ok');
  fs.writeFileSync(path.join(root, '.zzz/pipelines/ruim.json'), '{');
  assert.match(again.view().pipelines.find(p => p.file.includes('ruim')).error, /JSON/);
  assert.equal(seen[0], s.file);
  fs.rmSync(dir, { recursive: true });
});

test('entende endereços do GitHub', () => {
  for (const u of ['https://github.com/a/b.git', 'https://github.com/a/b', 'git@github.com:a/b.git', 'ssh://git@github.com/a/b.git']) assert.equal(parseRemote(u).full, 'a/b');
  for (const u of ['https://github.com.evil.com/a/b', 'https://gitlab.com/a/b', '', 'C:/x/y']) assert.equal(parseRemote(u), null);
  assert.equal(repoName(' Meu Jogão!! '), 'Meu-Jogao');
});

test('limite do plano só mostra o que o Claude informou', () => {
  assert.equal(readLimits({}), null);
  const l = readLimits({ rate_limits: { five_hour: { used_percentage: 23.5, resets_at: 1000 } }, context_window: { used_percentage: 8 } });
  assert.deepEqual(l.windows, { five_hour: { used: 23.5, resets: 1000000 } });
  assert.equal(l.context, 8);
  assert.equal(current(l, 999999).windows.five_hour.used, 23.5);
  assert.equal(current(l, 1000001).windows.five_hour.renewed, true);
  const n = readLimits({ rate_limits: { seven_day: { used_percentage: 41 } } }, l);
  assert.deepEqual(Object.keys(n.windows), ['five_hour', 'seven_day']);
});

test('lê a conta mesmo quando o Git a escreve na saída de mensagens', async () => {
  const { GitHub } = require('../main/github');
  const f = path.join(tmp, 'git-falso.js').replace(/\\/g, '/');
  fs.writeFileSync(f, "process.stderr.write('bichinho\\r\\n');process.exit(0)");
  const g = new GitHub({ findGit: () => process.execPath, env: () => ({ ...process.env, NODE_OPTIONS: `--require "${f}"` }) });
  assert.deepEqual(await g.accounts(), ['bichinho']);
});
test('pastas gerais são reconhecidas, projetos dentro delas não', () => {
  const { isBroad } = require('../main/pastas');
  const p = ['C:\\Users\\Ana', 'C:\\Users\\Ana\\OneDrive\\Área de Trabalho', null];
  for (const d of ['c:\\users\\ana\\', 'C:\\', 'C:\\Users', 'C:/Users/Ana/OneDrive', 'C:/Users/Ana/OneDrive/Área de Trabalho']) assert.equal(isBroad(d, p), true, d);
  for (const d of ['C:\\Users\\Ana\\OneDrive\\Área de Trabalho\\jogo', 'D:\\', 'C:\\jogos', 'C:\\Users\\Ana2']) assert.equal(isBroad(d, p), false, d);
});

test('a lista de tarefas e o tempo acompanham o pedido', () => {
  const { Tracker } = require('../main/tracker');
  const t = new Tracker(), ev = (hook_event_name, x = {}) => t.handle({ hook_event_name, ...x });
  const list = input => ev('PreToolUse', { tool_name: 'mcp__zzz__tarefas', tool_input: input });
  ev('UserPromptSubmit');
  t.main.startedAt -= 60000; const began = t.main.startedAt;
  list({ itens: [{ texto: 'Ler', estado: 'fazendo' }, { texto: 'Testar', estado: 'pendente' }] });
  list({ avancar: true });
  assert.deepEqual(t.talk().tasks.map(x => x.state), ['completed', 'in_progress']);
  ev('UserPromptSubmit');
  assert.equal(t.main.startedAt, began);
  assert.equal(t.talk().tasks.length, 2);
  list({ avancar: true });
  assert.deepEqual(t.snapshot().main.progress, { done: 2, total: 2 });
  ev('Stop'); ev('UserPromptSubmit');
  assert.equal(t.talk().tasks.length, 0);
  assert.ok(t.main.startedAt > began);
});
