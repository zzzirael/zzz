// Conversa inteira com um agente: clicar, pedir, dar permissão, acompanhar, rever e desfazer.
const fs = require('fs');
const path = require('path');
const { launch } = require('./driver');

(async () => {
  const a = await launch();
  const { js, until, shot } = a;
  let failed = 0;
  const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok   ' : 'FALHA'} ${name}${ok ? '' : ` ${extra}`}`); if (!ok) failed++; };
  const card = n => `[...document.querySelectorAll('.agente')].find(x=>x.querySelector('strong').textContent==='${n}')`;
  const send = t => js(`(()=>{const m=document.querySelector('#mensagem');m.value=${JSON.stringify(t)};document.querySelector('#conversa').requestSubmit()})()`);
  try {
    await until(() => js("document.body?.dataset.pronto||''"), 'interface', 10000);
    check('começa com a área de trabalho limpa', await js("document.querySelectorAll('.janela:not([hidden])').length") === 0);
    await js("document.querySelector('#icones [data-app=claude]').click()");
    await until(() => js("document.querySelector('.agente')?.dataset.estado==='idle'"), 'claude', 10000);
    const ed = "(await import('zzz://app/renderer/editor.js'))";
    await js(`(async()=>{const e=${ed};await e.open(${JSON.stringify(path.join(a.project, 'src', 'jogador.lua'))});const c=monaco.editor.getEditors()[0];c.setSelection(new monaco.Range(3,1,5,4))})()`);
    await a.sleep(200);
    check('etiqueta mostra o que o Claude vê', /jogador\.lua, linhas 3 a 5/.test(await js("document.querySelector('#contexto').textContent")));
    await js(`${card('Artista')}.click()`);
    check('clicar no bichinho escolhe o agente', /Artista/.test(await js("document.querySelector('#alvo').textContent")));
    const asking = await until(() => js("/Make auto mode/.test(document.querySelector('.xterm-rows').innerText)"), 'pergunta', 4000).catch(() => false);
    if (asking) {
      await send('isto não pode responder a pergunta');
      await a.sleep(900);
      check('mensagem não responde pergunta aberta', await js("/Make auto mode/.test(document.querySelector('.xterm-rows').innerText)") && await js("document.querySelector('#mensagem').value") !== '');
      await js("zzz.send('term:write','claude','\\x1b')");
      await a.sleep(500);
    }
    await send('PEDIDO_TESTE faça a arte');
    await until(() => js(`${card('Artista')}.dataset.estado==='working'`), 'agente trabalhar');
    check('Claude recebeu o agente certo', a.log.some(l => /agent-artista|artista \(agent\)/.test(l.all)));
    check('Claude recebeu arquivo e trecho abertos', a.log.some(l => l.all.includes('src/jogador.lua open in the IDE') && l.all.includes('function Jogador.novo')));
    check('ferramentas da IDE disponíveis', a.log.some(l => l.tools.some(t => t.startsWith('mcp__zzz__')) || l.all.includes('mcp__zzz__')));
    await until(() => js(`${card('Artista')}.dataset.estado==='waiting'`), 'pedido de permissão');
    const folk = n => `[...document.querySelectorAll('.morador')].find(x=>x.querySelector('.plaquinha').textContent==='${n}')`;
    check('no cenário: um pede ajuda, outro dorme', await js(`${folk('Artista')}.dataset.estado==='waiting'&&${folk('Trilha')}.dataset.estado==='idle'`));
    await shot('agente-esperando');
    const n = a.log.length;
    await send('não pode apertar Enter sozinho');
    await a.sleep(500);
    check('mensagem não responde permissão por engano', a.log.length === n && await js("document.querySelector('#mensagem').value") !== '');
    await js("document.querySelector('#mensagem').value='';document.querySelector('.pedido .permitir').click()");
    await until(() => js(`${card('Artista')}.querySelector('.balao').textContent==='2/3'`), 'progresso 2/3', 8000).then(() => check('progresso 2/3 na tela', true), e => check('progresso 2/3 na tela', false));
    check('arquivo mexido aparece no cenário', /arte\.lua/.test(await js("document.querySelector('.arquivo-voa')?.textContent||''")));
    await js("document.querySelector('.limpar').click()"); await a.sleep(300);
    await shot('agente-trabalhando');
    await until(() => js(`${card('Artista')}.dataset.estado==='done'`), 'agente terminar');
    await until(() => js(`${card('Claude')}.dataset.estado==='done'`), 'claude terminar');
    await a.sleep(1000);
    const tokens = [await js(`${card('Artista')}.querySelector('.tokens').textContent`), await js(`${card('Claude')}.querySelector('.tokens').textContent`)];
    // Cada resposta da API falsa custa 100+2000+50 = 2150.
    check('tokens do agente e do Claude', [true, false].every((sub, i) => tokens[i].startsWith((a.log.filter(l => l.sub === sub && l.tools.length > 3).length * 2150).toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }))), tokens.join(' | '));
    check('arquivo escrito', fs.readFileSync(path.join(a.project, 'src', 'arte.lua'), 'utf8').includes('laranja'));
    check('no cenário: terminou com 1 arquivo', /Pronto, 1 arquivo/.test(await js(`${folk('Artista')}.querySelector('.fala').textContent`)));
    await shot('agente-pronto');
    check('aba seguiu o agente', /arte\.lua/.test(await js("document.querySelector('#guias .on').textContent")));
    check('alteração listada', await js("document.querySelector('[data-app=mudancas] .selo').textContent") === '1');
    await js("document.querySelector('#icones [data-app=mudancas]').click()");
    await until(() => js("!!document.querySelector('.mudanca .arquivo')"), 'lista');
    await js("document.querySelector('.mudanca .arquivo').click()");
    await a.sleep(900);
    await shot('alteracoes');
    await js("[...document.querySelectorAll('.mudanca button')].find(b=>b.textContent==='Desfazer').click()");
    await a.sleep(200);
    await js("document.querySelector('#janela .perigo').click()");
    await a.sleep(500);
    check('desfazer devolve o original', fs.readFileSync(path.join(a.project, 'src', 'arte.lua'), 'utf8').startsWith('-- arte antiga'));

    // A mesma tela na segunda mensagem não deve ser reenviada.
    await js(`${card('Claude')}.click()`);
    await send('segunda');
    await until(() => a.log.some(l => l.all.includes('segunda')), 'segunda mensagem');
    await until(() => js(`${card('Claude')}.dataset.estado==='done'`), 'fim');
    await send('terceira');
    await until(() => a.log.some(l => l.all.includes('terceira')), 'terceira mensagem');
    const count = w => (a.log.filter(l => l.all.includes(w)).pop().all.match(/<ide>/g) || []).length;
    check('contexto repetido não é reenviado', count('segunda') === count('terceira'), `${count('segunda')} ${count('terceira')}`);

    const dir = path.join(a.project, '..', 'dados', 'ponte');
    const mcp = JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find(f => f.startsWith('mcp'))))).mcpServers.zzz;
    const call = (name, args, headers = mcp.headers) => fetch(mcp.url, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
    await (await call('abrir', { path: 'src/jogador.lua', line: 4 })).json();
    await a.sleep(500);
    const ctx = JSON.parse((await (await call('contexto', {})).json()).result.content[0].text);
    check('Claude abre arquivo na linha e lê a tela', ctx.file === 'src/jogador.lua' && ctx.line === 4, JSON.stringify(ctx));
    check('ferramenta não sai do projeto', (await (await call('abrir', { path: '../cfg/.claude.json' })).json()).result.isError);
    check('sem a chave, a ponte recusa', (await call('contexto', {}, {})).status === 403);
  } catch (e) { failed++; console.log('FALHA', e.message); console.log(await js("document.querySelector('.xterm-rows')?.innerText.slice(0,1800)").catch(() => '')); await shot('agentes-erro').catch(() => {}); }
  if (a.errors.length) console.log('erros da janela:', a.errors.join('\n'));
  await a.close();
  process.exit(failed ? 1 : 0);
})();
