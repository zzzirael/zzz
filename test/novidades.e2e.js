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

  async esteira() {
    const a = await launch();
    await ready(a); await claude(a);
    // O comando passa pelo Claude Code de verdade: só vira o texto do comando se ele o reconhecer.
    await say(a, '/pipeline ESTEIRA_TESTE');
    await a.until(() => a.log.some(l => l.all.includes('Call ver_pipeline first')), 'comando /pipeline', 15000);
    check('o Claude Code reconhece /pipeline', a.log.some(l => l.all.includes('Request: \\"ESTEIRA_TESTE\\"') || l.all.includes('ESTEIRA_TESTE')));
    await a.until(() => a.js("!!document.querySelector('.pedido')?.textContent.includes('quer salvar uma pipeline')"), 'balão');
    check('salvar pede permissão e mostra os comandos', await a.js("document.querySelector('.pedido').textContent.includes('node testes.js')") && !fs.existsSync(path.join(a.project, '.zzz')));
    await sleep(300); await a.shot('esteira-pedido');
    await press(a, '.pedido', 'Permitir');
    const states = () => a.js("[...document.querySelectorAll('.estacao')].map(e=>e.dataset.ver).join()");
    await a.until(async () => await states() === 'ok,quebrou,pulou', 'andamento', 20000);
    check('a janela abre sozinha e mostra cada etapa', await a.js("!document.querySelector('#janela-pipeline').hidden"));
    check('o arquivo fica no projeto', JSON.parse(fs.readFileSync(path.join(a.project, '.zzz/pipelines/jogo.json'), 'utf8')).etapas.length === 3);
    check('a etapa mostra o agente responsável', (await a.js("document.querySelector('.estacao small').textContent")).startsWith('Artista'));
    check('o erro aparece inteiro no zzz', (await a.js("document.querySelector('.pipe-saida pre')?.textContent||''")).includes('atravessa o chão'));
    check('só a criação pediu permissão', !await a.js("document.querySelectorAll('.pedido').length"));
    await sleep(500); await a.shot('esteira');
    return a;
  },

  async lado() {
    const a = await launch();
    await ready(a); await claude(a);
    await say(a, 'oi'); await a.until(() => a.js("document.querySelector('.agente')?.dataset.estado!=='working'&&document.querySelector('.agente')?.dataset.estado!=='idle'"), 'primeira resposta'); await sleep(900);
    const wide = () => a.js("document.querySelector('#janela-claude').offsetWidth"), before = await wide();
    await say(a, 'DEMORA_TESTE'); await a.until(() => a.log.some(l => l.all.includes('DEMORA_TESTE')), 'trabalho longo');
    await say(a, '/btw LADO_TESTE onde fica a gravidade?');
    await a.until(() => a.js("document.querySelector('#lado .de-fala')?.textContent.includes('src/jogador.lua')"), 'resposta ao lado');
    check('responde ao lado enquanto o Claude trabalha', await a.js("document.querySelector('.agente').dataset.estado") === 'working');
    check('a janela alarga em vez de espremer o terminal', await wide() - before === 340, String(await wide() - before));
    await sleep(200); await a.shot('lado');
    const last = t => a.log.filter(l => l.all.includes(t)).pop(), main = a.log.filter(l => l.all.includes('DEMORA_TESTE') && !l.all.includes('LADO_TESTE')).pop(), q = last('LADO_TESTE');
    check('a cópia conhece a conversa e reaproveita o começo', q.all.includes('DEMORA_TESTE') && JSON.stringify(q.body.tools) === JSON.stringify(main.body.tools) && JSON.stringify(q.body.system.slice(1)) === JSON.stringify(main.body.system.slice(1)) && q.body.model === main.body.model);
    await a.js("(()=>{const t=document.querySelector('#lado textarea');t.value='LADO_AGE cria um arquivo';t.form.requestSubmit()})()");
    await a.until(() => a.js("document.querySelectorAll('#lado .de-fala')[1]?.textContent.includes('conversa principal')"), 'segunda resposta');
    check('não consegue mexer no projeto', !fs.existsSync(path.join(a.project, 'invadiu.txt')));
    check('lembra da pergunta anterior', last('LADO_AGE').all.includes('Earlier in this side panel'));
    await a.until(() => a.js("document.querySelector('.agente').dataset.estado==='done'"), 'principal terminar');
    await say(a, 'conferir'); await a.until(() => a.log.some(l => l.all.includes('conferir')), 'conferir');
    check('a pergunta não entra na conversa principal', !last('conferir').all.includes('LADO_'));
    await a.js("document.querySelector('#lado [aria-label^=Fechar]').click()"); await sleep(100);
    check('fechar devolve o tamanho', await wide() === before);
    return a;
  },

  async fixas() {
    const a = await launch();
    await ready(a); await claude(a);
    await a.js("document.querySelector('#visao [data-visao=detalhe]').click()");
    for (let i = 0; i < 5; i++) { const n = a.log.length; await say(a, `linha ${i}\nduas\ntres\nquatro`); await a.until(() => a.log.length > n, 'mensagem ' + i); await a.until(() => a.js("document.querySelector('.agente').dataset.estado==='done'"), 'fim ' + i); await sleep(500); }
    const rows = () => a.js("document.querySelector('#claude-tela .xterm-rows').innerText");
    check('a barra de rolagem aparece', await a.js("(b=>getComputedStyle(b).opacity==='1'&&b.offsetWidth>8&&b.querySelector('.slider').offsetHeight<b.offsetHeight)(document.querySelector('#claude-tela .term.rola .scrollbar.vertical'))"));
    // Clica no alto da barra, como você faria com o mouse.
    const at = JSON.parse(await a.js("(r=>JSON.stringify({x:r.x+r.width/2,y:r.y+3}))(document.querySelector('#claude-tela .scrollbar.vertical').getBoundingClientRect())"));
    for (const type of ['mousePressed', 'mouseReleased']) await a.cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(400);
    check('clicar na barra mostra o começo', /linha 0/.test(await rows()), await rows()); await a.shot('rolagem');
    await a.js("document.querySelector('#claude-tela .ao-fim').click()"); await sleep(300);
    check('o botão volta para o fim', /linha 4/.test(await rows()) && await a.js("document.querySelector('#claude-tela .ao-fim').hidden"));
    await say(a, 'PERGUNTA_TESTE');
    await a.until(() => a.js("!!document.querySelector('#perguntas .opcao')"), 'pergunta fixa'); await sleep(900);
    check('fica acima da mensagem, com o balão resumido', await a.js("(()=>{const p=document.querySelector('#perguntas .pedido').getBoundingClientRect(),f=document.querySelector('#conversa').getBoundingClientRect();return p.bottom<=f.top+1&&p.height>120&&!!document.querySelector('#pedidos .resumo')})()")); await a.shot('fixas');
    await a.js("document.querySelector('#perguntas .opcao').click()");
    await a.js("document.querySelector('#janela-claude [title=Minimizar]').click()"); await sleep(700);
    check('com a conversa fechada, o balão abre inteiro', await a.js("!!document.querySelector('#pedidos .pedido:not(.resumo) .opcao')?.offsetHeight"));
    await a.js("document.querySelector('#barra [data-app=claude]').click()"); await sleep(700);
    check('voltar mantém o que já foi marcado', await a.js("document.querySelectorAll('#perguntas [aria-pressed=true]').length===1&&!!document.querySelector('#pedidos .resumo')"));
    return a;
  },

  async escrita() {
    const a = await launch();
    await ready(a); await claude(a);
    await say(a, 'PERGUNTA_UMA'); await a.until(() => a.js("!!document.querySelector('#perguntas .opcao')"), 'pergunta'); await sleep(600);
    await say(a, 'verde limão');
    await a.until(() => a.log.some(l => l.results && l.all.includes('verde limão')), 'resposta escrita', 6000).then(() => check('escrever no campo responde a pergunta', true), () => check('escrever no campo responde a pergunta', false));
    await a.until(() => a.js("document.querySelector('#perguntas').hidden"), 'sumir'); check('respondida, a pergunta sai', true);
    await a.until(() => a.js("/Qual cor do herói\\?\\s+verde limão/.test(document.querySelector('#papo').innerText)"), 'registro', 6000).then(() => check('sua resposta fica registrada no chat', true), async () => check('sua resposta fica registrada no chat', false, await a.js("document.querySelector('#papo').innerText")));
    return a;
  },

  async papo() {
    const a = await launch();
    await ready(a); await claude(a);
    const tela = () => a.js("document.querySelector('#papo').hidden?'':document.querySelector('#papo').innerText"), visao = () => a.js("document.querySelector('#claude-tela').dataset.visao");
    await a.until(async () => await visao() === 'chat', 'voltar para o chat', 8000);
    check('depois da pergunta inicial, abre no Chat', true);
    await say(a, 'TAREFAS_TESTE melhora a cidade');
    await a.until(async () => /Desenhando os prédios/.test(await tela()) || /Permitir/.test(await a.js("document.querySelector('#perguntas').innerText")), 'terceiro passo', 25000);
    check('a ferramenta de tarefas já vem carregada', a.log.some(l => l.tools.includes('mcp__zzz__tarefas')));
    if (await a.js("!!document.querySelector('#perguntas .permitir')")) { await sleep(700); await a.shot('papo-pergunta'); check('com pergunta, continua no Chat', await visao() === 'chat'); await a.js("document.querySelector('#perguntas .permitir').click()"); }
    await sleep(1800);
    check('lista com feita, fazendo e pendente', await a.js("[...document.querySelectorAll('.papo-tarefas li')].map(l=>l.className.split(' ')[0]).join()") === 'feita,fazendo,pendente');
    check('mostra a ação e o tempo passando', /Desenhando os prédios\s+\d+ s/.test(await tela()), await tela());
    check('mensagens limpas, ações dobradas', /melhora a cidade[^]*Vou melhorar a cidade[^]*Fez 2 ações[^]*A arte está lida/.test(await tela()) && !/PROGRESSO|\*\*|return nil/.test(await tela()), await tela());
    check('sua mensagem aparece uma vez só', await a.js("document.querySelectorAll('.papo-voce').length") === 1);
    await a.shot('papo');
    await say(a, 'mais uma coisa: põe chuva'); await sleep(500);
    check('mensagem no meio do trabalho aparece na hora', /põe chuva/.test(await tela()));
    await a.until(async () => /Terminou/.test(await tela()), 'terminar', 15000); await sleep(1200);
    check('e não some nem repete depois', (await tela()).split('põe chuva').length === 2, await tela());
    check('tabela vira tabela', await a.js("document.querySelectorAll('#papo td').length") === 2);
    await a.shot('papo-fim');
    await a.js("document.querySelector('#visao [data-visao=detalhe]').click()"); await sleep(300);
    check('Detalhado mostra a tela inteira', await a.js("document.querySelector('#papo').hidden&&!document.querySelector('#claude-tela .term').inert")); await a.shot('papo-detalhado');
    await a.js("document.querySelector('#visao [data-visao=chat]').click()");
    await press(a, '#claude-acoes', 'Anteriores'); await a.until(async () => await visao() === 'detalhe', 'escolher conversa', 3000).then(() => check('escolher conversa antiga abre o Detalhado', true), () => check('escolher conversa antiga abre o Detalhado', false));
    await sleep(3000); check('e fica lá enquanto você escolhe', await visao() === 'detalhe'); await a.shot('papo-anteriores');
    await a.js("zzz.send('term:write','claude','\\r')");
    await a.until(async () => await visao() === 'chat', 'voltar', 9000).then(() => check('escolhida, volta ao Chat', true), () => check('escolhida, volta ao Chat', false)); await sleep(1200);
    check('com a conversa antiga inteira', /melhora a cidade[^]*Prontinho/.test(await tela()), await tela());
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
