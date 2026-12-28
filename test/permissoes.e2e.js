// Responder pedidos pelo balão e trocar o modo. As partes não dependem uma da outra: balao, terminal, modo, tudo.
const fs = require('fs');
const path = require('path');
const { launch } = require('./driver');

async function part(name) {
  const a = await launch({ novo: name === 'primeira' });
  const { js, until, shot, sleep } = a;
  let failed = 0;
  const check = (what, ok, extra = '') => { console.log(`${ok ? 'ok   ' : 'FALHA'} ${what}${ok ? '' : ` ${extra}`}`); if (!ok) failed++; };
  const send = t => js(`(()=>{const m=document.querySelector('#mensagem');m.value=${JSON.stringify(t)};document.querySelector('#conversa').requestSubmit()})()`);
  const arte = () => fs.readFileSync(path.join(a.project, 'src', 'arte.lua'), 'utf8');
  const screen = () => js("document.querySelector('#claude-tela .xterm-rows').innerText");
  const click = s => js(`document.querySelector(${JSON.stringify(s)}).click()`);
  const mode = () => js("document.querySelector('#conversa .modo').dataset.modo");
  const choose = async label => { await click('#conversa .modo'); await js(`[...document.querySelectorAll('#menu button')].find(b=>b.textContent.startsWith('${label}')).click()`); };
  try {
    await until(() => js("document.body?.dataset.pronto||''"), 'interface', 10000);
    await click('#icones [data-app=claude]');
    if (name === 'primeira') {
      const guide = () => js("document.querySelector('#etapa').textContent");
      await until(async () => /aceitar o tema/.test(await guide()), 'guia do tema', 12000);
      check('guia explica a primeira tela', true);
      await send('eae'); await sleep(900);
      check('mensagem espera sem se perder', await js("document.querySelector('#mensagem').value") === 'eae');
      await shot('primeira-vez');
      await js("zzz.send('term:write','claude','\\r')");
      await until(async () => !/aceitar o tema/.test(await guide()), 'próxima tela', 6000);
      await sleep(800);
      console.log('depois do tema:', await guide(), '\n', (await screen()).slice(0, 700));
      await a.close();
      return failed;
    }
    await until(() => js("document.querySelector('.agente')?.dataset.estado==='idle'"), 'claude', 10000);
    if (await until(async () => /Make auto mode/.test(await screen()), 'pergunta', 9000).catch(() => 0)) await until(async () => { if (!/Make auto mode/.test(await screen())) return true; await js("zzz.send('term:write','claude','\\x1b')"); await sleep(700); return false; }, 'pergunta fechar', 8000);
    if (name === 'balao' || name === 'terminal') {
      await send('@agent-artista PEDIDO_TESTE');
      await until(() => js("!!document.querySelector('.pedido')"), 'balão', 12000);
      await click('.pedido .permitir');
      check('clique apressado não aprova', await js("!!document.querySelector('.pedido')"));
      await sleep(700);
      check('balão diz quem e o quê', /Artista quer reescrever um arquivo[\s\S]*src\/arte\.lua/.test(await js("document.querySelector('.pedido').innerText")));
    }
    if (name === 'balao') {
      await js("document.querySelector('#janelas [data-app=claude] [aria-label=Minimizar], .janela:not([hidden]) [title=Minimizar]')?.click()"); await sleep(400);
      await shot('balao');
      await click('.pedido .antes'); await sleep(900);
      check('antes e depois sem gravar', arte().startsWith('-- arte antiga') && (await js("monaco.editor.getDiffEditors()[0].getModel().modified.getValue()")).includes('laranja'));
      await shot('balao-antes-depois');
      await js("(()=>{const i=document.querySelector('.pedido input');i.value='use azul';i.dispatchEvent(new Event('input'))})()");
      check('com texto escrito, não dá para permitir sem querer', await js("document.querySelector('.pedido .permitir').disabled"));
      await click('.pedido .recusar');
      await until(() => a.log.some(l => l.sub && l.all.includes('use azul')), 'recusa chegar ao agente');
      check('recusar não grava e o recado chega', arte().startsWith('-- arte antiga'));
      check('balão some', await js("!document.querySelector('.pedido')"));
      await js("(async()=>{const m=await import('zzz://app/renderer/pedidos.js');m.showRequests([{id:901,agent:'x',by:'artista',tool:'Bash',input:{command:'npm install three && node scripts/gerar-sprites.js --todos',description:'Lista arquivos'},option:'Sempre permitir nesta conversa: Bash(npm install *)'},{id:902,agent:'x',by:'artista',tool:'Read',input:{},file:'a'},{id:903,agent:'y',by:'trilha',tool:'Write',input:{},file:'C:/Users/outro/som.wav',outside:true,exists:false,option:''}])})()");
      await js("[...document.querySelectorAll('.janela:not([hidden]) [title=Minimizar], .janela:not([hidden]) [aria-label=Minimizar]')].forEach(b=>b.click())"); await sleep(500);
      check('mostra o comando real, não a descrição', await js("(t=>t.includes('npm install three')&&!t.includes('Lista arquivos'))(document.querySelector('#pedidos').innerText)"));
      check('dois balões não se cobrem', await js("(([a,b])=>a.right<=b.left||b.right<=a.left)([...document.querySelectorAll('#pedidos .pedido')].map(e=>e.getBoundingClientRect()))"));
      await shot('balao-dois');
    }
    if (name === 'terminal') {
      await click('.pedido .no-terminal');
      await until(async () => /Do you want to/.test(await screen()), 'pergunta no terminal', 6000);
      check('dá para responder no terminal', await js("!document.querySelector('.pedido')"));
      await sleep(1000); // o Claude Code ignora teclas logo que a pergunta aparece
      await js("zzz.send('term:write','claude','\\r')");
      await until(() => arte().includes('laranja'), 'gravar', 6000);
      check('resposta do terminal vale', true);
    }
    if (name === 'criar') {
      await send('CRIAR_TESTE');
      await until(() => js("!!document.querySelector('.pedido')"), 'balão', 10000); await sleep(700);
      check('Claude sabe que está no zzz', a.log.some(l => (l.system + l.all).includes('running inside zzz')));
      check('criar agente pede permissão', /quer criar um agente[\s\S]*Músico[\s\S]*8 bits/.test(await js("document.querySelector('.pedido').innerText")));
      const file = path.join(a.project, '.claude', 'agents', 'musico.md');
      check('nada criado antes do sim', !fs.existsSync(file));
      await shot('criar-agente');
      await click('.pedido .permitir');
      await until(() => js("[...document.querySelectorAll('.plaquinha')].some(p=>p.textContent==='Musico')"), 'Claudinho novo', 6000);
      check('Claudinho novo aparece', fs.readFileSync(file, 'utf8').includes('8 bits'));
      await until(() => js("document.querySelector('.agente').dataset.estado==='done'"), 'fim', 6000);
      await shot('agente-criado');
      // O reconhecimento aparece como instrução extra na mensagem; um agente antigo serve de controle.
      const known = async (agent, tag) => { await send(`@agent-${agent} ${tag}`); return until(() => a.log.some(l => { const at = l.all.lastIndexOf(tag); return at >= 0 && /invoke the agent/i.test(l.all.slice(at)); }), tag, 5000).then(() => true, () => false); };
      const ready = () => until(() => js("document.querySelector('.agente').dataset.estado==='done'"), 'fim', 8000);
      check('controle: agente antigo é reconhecido', await known('trilha', 'CONTROLE')); await ready();
      await sleep(3000);
      check('agente novo é reconhecido sem reabrir', await known('musico', 'NOVATO'));
    }
    if (name === 'chat') {
      const folk = n => `[...document.querySelectorAll('.morador')].find(x=>x.querySelector('.plaquinha').textContent==='${n}')`;
      await js(`${folk('Artista')}.click()`); await sleep(400);
      check('clicar no Claudinho abre o chat dele', await js("!!document.querySelector('.janela:not([hidden]) .chat')&&document.querySelector('.chat textarea').placeholder==='Peça algo para Artista'"));
      await js("(()=>{const c=document.querySelector('.chat');c.querySelector('textarea').value='PEDIDO_TESTE faça a moeda';c.querySelector('form').requestSubmit()})()");
      await until(() => js("!!document.querySelector('.pedido')"), 'balão', 12000); await sleep(900);
      const feed = () => js("document.querySelector('.chat-feed').innerText");
      check('mostra seu recado, a tarefa e a ação atual', /Você[^]*faça a moeda[^]*Claude passou a tarefa[^]*Faça a arte[^]*Escrevendo arte\.lua/.test(await feed()), await feed());
      check('diz que espera você', await js("document.querySelector('.chat-agora').innerText.startsWith('Esperando sua resposta')"));
      await click('.pedido .permitir');
      await until(async () => /Lendo arte\.lua/.test(await feed()), 'ação seguinte', 6000); await shot('chat-vivo');
      await until(async () => /Arte pronta/.test(await feed()), 'resposta', 8000);
      check('acompanha até a resposta', await js("document.querySelectorAll('.chat .acao.ok').length") === 2 && !/PROGRESSO/.test(await feed()), await feed());
      await click('#icones [data-app=agentes]'); await sleep(300); await click('#todos-chats'); await sleep(500);
      check('todos lado a lado sem se cobrir', await js("(r=>r.length===2&&r[0].right<=r[1].left)([...document.querySelectorAll('.janela:not([hidden])')].filter(w=>w.querySelector('.chat')).map(w=>w.getBoundingClientRect()).sort((a,b)=>a.x-b.x))"));
      await shot('chats-todos');
    }
    if (name === 'pelos-dois') {
      await send('PERGUNTA_TESTE');
      await until(() => js("!!document.querySelector('.pedido .opcao')"), 'balão', 10000); await sleep(1200);
      await js("zzz.send('term:write','claude','\\x1b')");
      await until(() => js("!document.querySelector('.pedido')"), 'balão fechar', 5000).then(() => check('responder no terminal fecha o balão', true), () => check('responder no terminal fecha o balão', false));
      await sleep(600);
      check('ninguém fica preso esperando', await js("document.querySelector('.agente').dataset.estado") !== 'waiting', await js("document.querySelector('.agente').dataset.estado"));
      await send('oi de novo');
      await until(() => a.log.some(l => l.all.includes('oi de novo')), 'mensagem seguinte', 6000);
      check('a conversa segue', true);
    }
    if (name === 'perguntas') {
      await send('PERGUNTA_TESTE');
      await until(() => js("!!document.querySelector('.pedido .opcao')"), 'balão', 10000); await sleep(700);
      const option = t => js(`[...document.querySelectorAll('.pedido .opcao')].find(b=>b.querySelector('b').textContent==='${t}').click()`);
      check('só responde com tudo respondido', await js("document.querySelector('.pedido .permitir').disabled"));
      await option('Desenho à mão'); await option('Pixel art'); await option('Floresta'); await option('Castelo');
      await shot('perguntas');
      check('escolha única troca, múltipla soma', await js("document.querySelectorAll('.pedido [aria-pressed=true]').length") === 3);
      await click('.pedido .permitir');
      await until(() => a.log.some(l => /Qual estilo de arte\?\\"=\\"Pixel art\\", \\"Quais fases entram agora\?\\"=\\"Floresta, Castelo/.test(l.all)), 'respostas chegarem', 6000);
      check('respostas chegam ao Claude', true);
    }
    if (name === 'plano' || name === 'plano-edicoes' || name === 'plano-mudar') {
      await choose('Só planejar'); await until(async () => await mode() === 'plan', 'modo plano', 8000);
      await send('PLANO_TESTE');
      await until(() => js("!!document.querySelector('.pedido .plano')"), 'plano', 12000); await sleep(700);
      check('plano legível', await js("(p=>p.querySelector('h4').textContent==='Plano da loja'&&p.querySelectorAll('.item').length===3&&p.querySelector('code').textContent==='src/loja.lua')(document.querySelector('.plano'))"), await js("document.querySelector('.plano').innerText"));
      if (name === 'plano') await shot('plano');
      if (name === 'plano-mudar') await js("(()=>{const i=document.querySelector('.pedido input');i.value='falta o som';i.dispatchEvent(new Event('input'))})()");
      await click(name === 'plano' ? '.pedido .permitir' : name === 'plano-edicoes' ? '.pedido .edicoes' : '.pedido .recusar');
      await until(() => a.log.some(l => l.results >= 2), 'resposta chegar', 6000);
      const want = name === 'plano' ? 'ask' : name === 'plano-edicoes' ? 'edits' : 'plan';
      await until(async () => await mode() === want, `modo ${want}`, 5000).then(() => check(`depois do plano: ${want}`, true), async () => check(`depois do plano: ${want}`, false, await mode()));
      if (name === 'plano-mudar') check('o que mudar chega ao Claude', a.log.some(l => l.all.includes('falta o som')));
    }
    if (name === 'modo') {
      check('começa pedindo permissão', await mode() === 'ask', await mode());
      await click('#conversa .modo'); await sleep(150); await shot('modos'); await click('#conversa .modo');
      for (const [label, id] of [['Só planejar', 'plan'], ['Pedir permissão', 'ask'], ['Aceitar edições', 'edits']]) {
        await choose(label);
        await until(async () => await mode() === id, label, 8000).then(() => check(label, true), async () => check(label, false, `${await mode()}\n${(await screen()).slice(-500)}`));
      }
      await send('@agent-artista PEDIDO_TESTE');
      await until(() => arte().includes('laranja'), 'gravar', 12000);
      check('aceitando edições, grava sem perguntar', await js("!document.querySelector('.pedido')"));
      await choose('Automático'); await sleep(2500);
      console.log('automático nesta conta de teste:', await mode(), '|', await js("document.querySelector('#recados').innerText"));
    }
    if (name === 'tudo') {
      await send('primeira'); await until(() => js("document.querySelector('.agente').dataset.estado==='done'"), 'resposta');
      await choose('Permitir tudo'); await sleep(300);
      check('avisa antes', /sem perguntar/.test(await js("document.querySelector('#janela').innerText")) && await mode() === 'ask');
      await shot('permitir-tudo');
      await click('#janela .perigo');
      await sleep(3500);
      if (/Yes, I accept/.test(await screen())) { console.log('o Claude Code pede confirmação própria'); await js("zzz.send('term:write','claude','\\x1b[B')"); await sleep(400); await js("zzz.send('term:write','claude','\\r')"); }
      await until(async () => await mode() === 'bypass', 'modo tudo', 10000);
      check('modo aparece', true);
      check('conversa continua a mesma', /primeira/.test(await screen()));
      await choose('Pedir permissão');
      await until(async () => await mode() === 'ask', 'voltar', 8000);
      check('dá para voltar a pedir', true);
    }
  } catch (e) { failed++; console.log('FALHA', name, e.message, '\n', await screen().catch(() => '')); await shot(`erro-${name}`).catch(() => {}); }
  if (a.errors.length) console.log('erros da janela:', a.errors.join('\n'));
  await a.close();
  return failed;
}

(async () => {
  let failed = 0;
  for (const n of process.argv[2] ? [process.argv[2]] : ['balao', 'terminal', 'modo', 'tudo', 'perguntas', 'plano', 'plano-edicoes', 'plano-mudar', 'pelos-dois', 'criar', 'chat', 'primeira']) failed += await part(n);
  process.exit(failed ? 1 : 0);
})();
