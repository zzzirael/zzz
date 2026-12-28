// Desfazer depois de reabrir, Rodar, Buscar, avisos, limite do Claude e GitHub. Rode só uma parte passando o nome dela.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { launch, sleep } = require('./driver');
const { findGit } = require('../main/tools');

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok   ' : 'FALHA'} ${name}${ok ? '' : ` ${extra}`}`); if (!ok) failed++; };
const ready = a => a.until(() => a.js("document.body?.dataset.pronto||''"), 'interface', 15000);
const app = (a, id) => a.js(`document.querySelector('#icones [data-app=${id}]').click()`);
const press = (a, box, text) => a.js(`[...document.querySelectorAll(${JSON.stringify(`${box} button`)})].find(b=>b.textContent.trim().startsWith(${JSON.stringify(text)})).click()`);
const say = (a, text) => a.js(`(()=>{const m=document.querySelector('#mensagem');m.value=${JSON.stringify(text)};document.querySelector('#conversa').requestSubmit()})()`);
const claude = async a => { await app(a, 'claude'); await a.until(() => a.js("document.querySelector('.agente')?.dataset.estado==='idle'"), 'claude pronto', 20000);
  // A pergunta sobre o modo automático chega atrasada e pode ignorar o primeiro Esc.
  const asking = () => a.js("!!document.querySelector('#etapa').textContent");
  if (await a.until(asking, 'pergunta', 9000).catch(() => 0)) await a.until(async () => { if (!(await asking())) return true; await a.js("zzz.send('term:write','claude','\\x1b')"); await sleep(700); return false; }, 'pergunta fechar', 8000);
};
const zzzLogin = async a => { await a.js("document.querySelector('#conta').click()"); await sleep(300); await press(a, '.gh-conta', 'Entrar'); await a.until(() => a.js("document.querySelector('#conta').textContent==='bichinho'"), 'entrar'); await a.js("document.querySelector('#janela-git .bt-x').click()"); };
const toastWindow = async a => (await (await fetch(`http://127.0.0.1:${a.port}/json`)).json()).find(t => t.url.includes('aviso.html'));

const parts = {
  async desfazer() {
    let a = await launch();
    await ready(a); await claude(a);
    await say(a, 'EDITAR_TESTE');
    await a.until(() => a.js("!!document.querySelector('.pedido .permitir')"), 'pedido');
    const w = await a.until(() => toastWindow(a), 'aviso fora da janela');
    check('aviso aparece quando precisa de você', decodeURIComponent(w.url).includes('"kind":"espera"'), w.url);
    await sleep(600); await a.js("document.querySelector('.pedido .permitir').click()");
    await a.until(() => fs.readFileSync(path.join(a.project, 'src/arte.lua'), 'utf8').includes('do Claude'), 'edição');
    await a.until(async () => decodeURIComponent((await toastWindow(a))?.url || '').includes('"kind":"pronto"'), 'aviso de pronto');
    check('aviso de pergunta some e o de pronto aparece', true);
    const t = await toastWindow(a), ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise(r => { ws.onopen = r; });
    const cmd = (method, params) => new Promise(r => { ws.onmessage = m => r(JSON.parse(m.data).result); ws.send(JSON.stringify({ id: 1, method, params })); });
    const title = await a.until(async () => (await cmd('Runtime.evaluate', { expression: "document.querySelector('#titulo')?.textContent" })).result.value, 'texto do aviso');
    check('aviso diz quem terminou', title === 'Claude terminou', title);
    if (process.env.ZZZ_SHOTS) fs.writeFileSync(path.join(process.env.ZZZ_SHOTS, 'aviso.png'), Buffer.from((await cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    cmd('Runtime.evaluate', { expression: "document.querySelector('#abrir').click()" });
    await a.until(async () => !(await toastWindow(a)), 'aviso fechar no clique');
    check('clicar no aviso fecha e volta ao zzz', true);
    if (a.errors.length) check('sem erros na tela', false, a.errors.join('\n'));
    const dir = await a.close({ keep: true });
    a = await launch({ de: dir });
    await ready(a);
    await app(a, 'mudancas');
    await a.until(() => a.js("!!document.querySelector('.mudanca')"), 'alteração lembrada');
    check('alterações continuam depois de reabrir', true);
    await press(a, '.mudanca', 'Desfazer'); await sleep(200); await press(a, '#janela', 'Desfazer');
    await a.until(() => fs.readFileSync(path.join(a.project, 'src/arte.lua'), 'utf8') === '-- arte antiga\nreturn nil\n', 'desfazer');
    check('desfazer funciona depois de reabrir', true);
    return a;
  },

  async rodar() {
    const a = await launch();
    const put = (f, c) => fs.writeFileSync(path.join(a.project, f), c);
    put('index.html', '<!doctype html><body style="background:#7fb4e6"><h1 id="t">Jogo no ar</h1><script>setTimeout(()=>{throw new Error("inimigo sem vida")},700)</script>');
    put('servidor.js', "const s=require('http').createServer((q,r)=>r.end('do servidor'));s.listen(0,'127.0.0.1',()=>console.log('Local: http://localhost:'+s.address().port+'/'));require('fs').writeFileSync('pid.txt',String(process.pid))");
    put('quebra.js', "console.log('comecou');throw new Error('fase nao existe')");
    await ready(a); await claude(a); await app(a, 'rodar');
    await a.until(() => a.js("document.querySelector('.rodar-topo select').value==='site:index.html'"), 'reconhecer');
    check('reconhece o jogo de navegador', true);
    await a.js("document.querySelector('.jogar').click()");
    await a.until(() => a.js("!document.querySelector('#rodar-erro').hidden"), 'erro do jogo');
    check('erro do jogo aparece no zzz', await a.js("(async()=>(await import('zzz://app/renderer/terms.js')).runText().includes('inimigo sem vida'))()"));
    await sleep(300); await a.shot('rodar-previa');
    await a.js("document.querySelector('.jogar').click()"); await sleep(300);
    check('parar fecha a prévia', await a.js("document.querySelector('#previa').hidden"));

    const node = process.execPath.replace(/\\/g, '\\\\');
    const cmd = async f => { await a.js(`(()=>{const s=document.querySelector('.rodar-topo select');s.value='outro';s.dispatchEvent(new Event('change'));document.querySelector('.rodar-topo input').value='"${node}" ${f}';document.querySelector('.jogar').click()})()`); };
    await cmd('servidor.js');
    await a.until(() => a.js("!document.querySelector('#previa').hidden"), 'prévia do servidor');
    check('acha o endereço do servidor sozinho', await a.js("/^localhost:\\d+$/.test(document.querySelector('.previa-barra span').textContent)"));
    const pid = Number(fs.readFileSync(path.join(a.project, 'pid.txt'), 'utf8'));
    const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
    check('servidor rodando', alive());
    await a.js("document.querySelector('.jogar').click()");
    await a.until(() => !alive(), 'servidor morrer', 8000);
    check('parar encerra tudo que o comando abriu', true);

    await cmd('quebra.js');
    await a.until(() => a.js("document.querySelector('.rodar-estado').dataset.estado==='erro'"), 'erro do comando');
    await sleep(200); await a.shot('rodar-erro');
    await press(a, '#rodar-erro', 'Mandar');
    await a.until(() => a.log.some(l => l.all.includes('fase nao existe')), 'erro chegar ao Claude');
    check('um clique manda o erro ao Claude', true);
    await a.until(() => a.js("document.querySelector('.agente')?.dataset.estado==='done'"), 'fim');
    await say(a, 'SAIDA_TESTE');
    await a.until(() => a.log.some(l => l.results && l.all.includes('finished with code 1')), 'ferramenta');
    check('o Claude lê a saída sozinho, sem pedir permissão', true);
    return a;
  },

  async buscar() {
    const a = await launch();
    await ready(a);
    await a.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'F', code: 'KeyF', windowsVirtualKeyCode: 70, modifiers: 10 });
    await a.until(() => a.js("!document.querySelector('#janela-buscar').hidden"), 'janela de busca');
    await a.cdp('Input.insertText', { text: 'JOGADOR' });
    await a.until(() => a.js("document.querySelectorAll('.achado').length===3"), 'resultados');
    check('acha o texto no projeto', /3 resultados em 1 arquivo/.test(await a.js("document.querySelector('#buscar .nota').textContent")));
    await a.js("document.querySelectorAll('.achado')[1].click()");
    await a.until(() => a.js("(async()=>(await import('zzz://app/renderer/editor.js')).current()?.path.endsWith('jogador.lua'))()"), 'abrir');
    await sleep(400);
    const sel = await a.js("(()=>{const e=monaco.editor.getEditors()[0];const s=e.getSelection();return [s.startLineNumber,e.getModel().getValueInRange(s)]})()");
    check('abre na linha e marca o achado', sel[0] === 3 && sel[1] === 'Jogador', JSON.stringify(sel));
    await a.shot('buscar');
    await press(a, '.buscar-topo', 'Aa');
    await a.until(() => a.js("document.querySelector('#buscar .nota').textContent.startsWith('Nenhum')"), 'maiúsculas');
    check('diferenciar maiúsculas', true);
    return a;
  },

  async limite() {
    const a = await launch();
    await ready(a);
    const f = path.join(a.dir, 'dados', 'ponte'), cfg = JSON.parse(fs.readFileSync(path.join(f, fs.readdirSync(f).find(n => n.startsWith('claude-'))), 'utf8'));
    check('sem informação não inventa número', await a.js("document.querySelector('#limite').textContent") === 'Limite do Claude');
    await claude(a); await say(a, 'oi');
    // A conta de teste não tem plano, mas o Claude Code real já chama o zzz com o tamanho da conversa.
    await a.until(async () => (await a.js("(async()=>(await zzz.call('limits:get')).context)()")) !== null, 'Claude Code informar o estado', 20000);
    check('o Claude Code real avisa o zzz', true);
    await a.until(() => a.js("document.querySelector('.modo')?.dataset.modo==='ask'"), 'modo ainda lido');
    check('o modo de permissão continua sendo lido', true);
    const [, token] = /Bearer (\w+)/.exec(cfg.statusLine.command), url = /http:\S+/.exec(cfg.statusLine.command)[0], now = Math.floor(Date.now() / 1000);
    await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify({ rate_limits: { five_hour: { used_percentage: 73.4, resets_at: now + 7500 }, seven_day: { used_percentage: 41, resets_at: now + 3 * 86400 } }, context_window: { used_percentage: 12 } }) });
    await a.until(() => a.js("document.querySelector('#limite').textContent.includes('73%')"), 'mostrar limite');
    await a.js("document.querySelector('#limite').click()"); await sleep(200);
    check('mostra o uso e quando reseta', /73% usado.*Reseta .*faltam 2 h.*41% usado.*faltam [23] d/s.test(await a.js("document.querySelector('#limite-painel').textContent")), await a.js("document.querySelector('#limite-painel').textContent"));
    await a.shot('limite');
    return a;
  },

  async trava() {
    const a = await launch({ larga: true });
    await ready(a); await app(a, 'git');
    await a.until(() => a.js("document.querySelector('.gh-cartao')?.textContent.includes('não é a pasta de um projeto só')"), 'aviso');
    check('pasta geral mostra o aviso no lugar do botão', !await a.js("document.querySelector('#git').textContent.includes('Começar a usar Git')"));
    const refused = await a.js("zzz.call('git:init').then(()=>'',e=>e.message)");
    check('criar Git é recusado', /Abra só a pasta/.test(refused) && !fs.existsSync(path.join(a.project, '.git')), refused);
    execFileSync(findGit(), ['init', '-q'], { cwd: a.project });
    check('publicar é recusado mesmo se já houver Git', /Abra só a pasta/.test(await a.js("zzz.call('gh:publish',{name:'x'}).then(()=>'',e=>e.message)")) && !a.gh.asked.includes('POST /user/repos'));
    await sleep(500); await a.shot('trava');
    return a;
  },

  async pipeline() {
    const a = await launch();
    await ready(a); await app(a, 'pipeline');
    const text = () => a.js("document.querySelector('#pipeline').textContent");
    await a.until(async () => (await text()).includes('não tem pipeline'), 'vazio');
    check('sem pipeline, explica e não oferece criar', !await a.js("document.querySelectorAll('#pipeline button').length"));
    const dir = path.join(a.project, '.github', 'workflows'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'jogo.yml'), 'name: Jogo\non:\n  push:\n    branches: [main]\njobs:\n  testar:\n    name: Testar\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm ci\n      - run: npm test\n  arte:\n    name: Conferir arte\n    steps:\n      - uses: actions/checkout@v4\n      - name: Conferir tamanho das imagens\n        run: node arte.js\n  montar:\n    name: Montar\n    needs: [testar, arte]\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm run build\n  publicar:\n    name: Publicar\n    needs: montar\n    steps:\n      - name: Enviar a versão\n        run: node envia.js\n');
    await a.until(() => a.js("document.querySelectorAll('.estacao').length===4"), 'desenhar sozinha');
    check('aparece desenhada assim que o arquivo é criado', await a.js("document.querySelectorAll('.coluna-etapas').length") === 3);
    check('sem GitHub, mostra só o desenho', (await text()).includes('ainda não está no GitHub'));
    const git = (...x) => execFileSync(findGit(), x, { cwd: a.project, stdio: 'ignore' });
    git('init', '-q', '-b', 'main'); git('remote', 'add', 'origin', 'https://github.com/bichinho/site.git');
    const at = m => new Date(Date.now() - m * 60000).toISOString(), done = (name, conclusion = 'success') => ({ name, status: 'completed', conclusion }), wait = name => ({ name, status: 'queued' });
    const run = (id, status, conclusion, title, m) => ({ id, path: '.github/workflows/jogo.yml', status, conclusion, display_title: title, head_branch: 'main', run_started_at: at(m), html_url: `https://github.com/bichinho/site/actions/runs/${id}` });
    const start = done('Set up job');
    a.gh.runs = [run(3, 'in_progress', null, 'Pulo mais alto', 2), run(2, 'completed', 'failure', 'Muda a gravidade', 90), run(1, 'completed', 'success', 'Primeira fase', 1500)];
    a.gh.jobs = { 3: [{ ...done('Testar'), started_at: at(2), completed_at: at(1), steps: [start, done('Run actions/checkout@v4'), done('Run npm ci'), done('Run npm test')] }, { ...done('Conferir arte'), started_at: at(2), completed_at: at(1.4), steps: [start, done('Run actions/checkout@v4'), done('Conferir tamanho das imagens')] },
      { name: 'Montar', status: 'in_progress', started_at: at(1), steps: [start, done('Run actions/checkout@v4'), { name: 'Run npm run build', status: 'in_progress' }] }, { ...wait('Publicar'), steps: [] }],
    2: [{ ...done('Testar', 'failure'), started_at: at(90), completed_at: at(89), steps: [start, done('Run actions/checkout@v4'), done('Run npm ci'), done('Run npm test', 'failure')] }, { ...done('Conferir arte'), steps: [] }, { ...done('Montar', 'skipped'), steps: [] }, { ...done('Publicar', 'skipped'), steps: [] }] };
    await zzzLogin(a);
    const states = () => a.js("[...document.querySelectorAll('.estacao')].map(e=>e.dataset.ver).join()");
    await a.until(async () => await states() === 'ok,ok,rodando,espera', 'estado ao vivo');
    check('mostra ao vivo o que passou, roda e espera', /Rodando: Pulo mais alto/.test(await text()));
    check('o ícone avisa que está rodando', await a.js("document.querySelector('#icones [data-app=pipeline] .selo').textContent") === '▶');
    await sleep(300); await a.shot('pipeline');
    await a.js("document.querySelectorAll('.pipe-antes button')[1].click()");
    await a.until(async () => await states() === 'quebrou,ok,pulou,pulou', 'vez anterior');
    check('mostra em que passo quebrou', await a.js("document.querySelector('.estacao li[data-ver=quebrou]').textContent") === 'Testar');
    await sleep(300); await a.shot('pipeline-quebrou');
    fs.writeFileSync(path.join(dir, 'so-uma.yml'), 'name: Testes\non: [push, pull_request]\njobs:\n  testes:\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n      - run: npm ci\n      - run: npm test\n');
    await a.until(() => a.js("document.querySelectorAll('.pipe-abas button').length===2"), 'abas');
    await press(a, '.pipe-abas', 'Testes'); await sleep(400);
    check('com uma etapa só, os passos viram a esteira', await a.js("document.querySelectorAll('.unica li').length") === 4); await a.shot('pipeline-uma');
    check('só consulta o GitHub', a.gh.asked.filter(x => x.includes('/actions/')).length > 0 && a.gh.asked.filter(x => x.includes('/actions/')).every(x => x.startsWith('GET ')));
    return a;
  },

  async github() {
    const a = await launch();
    const git = (...x) => execFileSync(findGit(), x, { cwd: a.project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const bare = n => { const p = path.join(a.dir, 'github', `${n}.git`); execFileSync(findGit(), ['init', '--bare', '-q', '-b', 'main', p]); return p; };
    fs.mkdirSync(path.join(a.dir, 'clones'));
    const novo = bare('Meu-Jogo'); bare('jogo-da-floresta');
    await ready(a);
    await a.until(() => a.js("document.querySelector('#conta').textContent==='Entrar no GitHub'"), 'botão de entrar');
    check('sem conta, o topo convida a entrar', true);
    await a.js("document.querySelector('#conta').click()"); await sleep(300); await a.shot('github-entrar');
    await press(a, '.gh-conta', 'Entrar');
    await a.until(() => a.js("document.querySelector('#conta').textContent==='bichinho'"), 'conta no topo');
    await a.until(() => a.js("document.querySelectorAll('.gh-repo').length===3"), 'repositórios');
    check('entrar mostra a conta e os repositórios', true);
    await sleep(200); await a.shot('github-repos');
    await press(a, '.gh-abas', 'Este projeto'); await sleep(400);
    await press(a, '.gh-corpo', 'Começar'); await a.until(() => a.js("document.querySelectorAll('.item-git').length>4"), 'status');
    git('config', 'user.useConfigOnly', 'true');
    await a.js("(()=>{const t=document.querySelector('.gh-corpo textarea');t.value='começo';t.dispatchEvent(new Event('input'));document.querySelector('.gh-corpo form').requestSubmit()})()");
    const filled = await a.until(async () => { try { git('log', '-1'); return 'global'; } catch {} return a.js("document.querySelector('#janela input[type=email]')?.value"); }, 'commit ou identidade');
    if (filled !== 'global') { check('nome e e-mail vêm da conta', filled === '7+bichinho@users.noreply.github.com', filled); await press(a, '#janela', 'Salvar'); }
    await a.until(() => { try { return git('log', '--oneline').includes('começo'); } catch { return false; } }, 'commit');
    await a.until(() => a.js("[...document.querySelectorAll('.gh-cartao button')].some(b=>b.textContent.startsWith('Publicar'))"), 'publicar');
    await press(a, '.gh-cartao', 'Publicar'); await sleep(200);
    await a.js("document.querySelector('#janela input').value='Meu Jogo'"); await press(a, '#janela', 'Publicar');
    await a.until(() => { try { return execFileSync(findGit(), ['--git-dir', novo, 'log', '--all', '--format=%s'], { encoding: 'utf8' }).includes('começo'); } catch { return false; } }, 'envio');
    check('publicar cria o repositório privado e envia', a.gh.repos[0].name === 'Meu-Jogo' && a.gh.repos[0].private === true);
    await a.until(() => a.js("document.querySelector('.gh-cartao')?.textContent.includes('bichinho/Meu-Jogo')&&document.querySelector('.gh-cartao').textContent.includes('Privado')"), 'cartão');
    check('mostra o repositório do projeto', true);
    // Alguém envia uma mudança de outro lugar.
    const outro = path.join(a.dir, 'outro');
    execFileSync(findGit(), ['clone', '-q', novo, outro]);
    fs.writeFileSync(path.join(outro, 'novo.txt'), 'x');
    execFileSync(findGit(), ['-C', outro, 'add', '.']); execFileSync(findGit(), ['-C', outro, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'de fora']); execFileSync(findGit(), ['-C', outro, 'push', '-q']);
    await a.js("(async()=>{await zzz.call('git:fetch')})()");
    await a.until(() => a.js("[...document.querySelectorAll('.gh-corpo .fila button')].some(b=>b.textContent==='Puxar (1)')"), 'novidade');
    check('mostra quando há algo para puxar', true); await a.shot('github-projeto');
    await press(a, '.gh-corpo .fila', 'Puxar');
    await a.until(() => fs.existsSync(path.join(a.project, 'novo.txt')), 'puxar');
    check('puxar traz a mudança', true);
    await press(a, '.gh-abas', 'Meus'); await a.until(() => a.js("document.querySelectorAll('.gh-repo').length===4"), 'lista');
    await a.js("[...document.querySelectorAll('.gh-repo')].find(r=>r.textContent.includes('floresta')).querySelector('.forte').click()");
    await a.until(() => a.js("document.querySelector('#projeto strong')?.textContent==='jogo-da-floresta'"), 'baixar e abrir');
    check('baixar um repositório abre o projeto', true);
    await a.until(() => a.js("document.querySelector('.gh-conta')?.textContent.includes('Conta')"), 'conta');
    await press(a, '.gh-conta', 'Conta'); await press(a, '#menu', 'Sair'); await sleep(200); await press(a, '#janela', 'Sair');
    await a.until(() => a.js("document.querySelector('#conta').textContent==='Entrar no GitHub'"), 'sair');
    check('sair esquece a conta', !a.gh.logged);
    return a;
  },
};

(async () => {
  for (const name of process.argv[2] ? [process.argv[2]] : Object.keys(parts)) {
    console.log(`-- ${name}`);
    let a, was = launch.last;
    try { a = await parts[name](); if (a.errors.length) check('sem erros na tela', false, a.errors.join('\n')); } catch (e) { failed++; console.log('FALHA', e.message); a = launch.last !== was ? launch.last : null; await a?.shot(`${name}-erro`).catch(() => {}); if (a?.errors.length) console.log(a.errors.join('\n')); }
    await a?.close();
  }
  process.exit(failed ? 1 : 0);
})();
