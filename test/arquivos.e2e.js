// Editor, imagem, áudio, vídeo, terminal comum, Git e criação de agente.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { launch } = require('./driver');
const { findGit } = require('../main/tools');

(async () => {
  const a = await launch();
  const { js, until, shot, project } = a;
  let failed = 0;
  const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok   ' : 'FALHA'} ${name}${ok ? '' : ` ${extra}`}`); if (!ok) failed++; };
  const ed = "(await import('zzz://app/renderer/editor.js'))";
  const P = (...p) => JSON.stringify(path.join(project, ...p));
  const disk = f => fs.readFileSync(path.join(project, f), 'utf8');
  try {
    await until(() => js("document.body?.dataset.pronto||''"), 'interface', 10000);
    await js("[...document.querySelectorAll('#arvore .pasta')].find(x=>x.textContent.includes('assets')).click()");
    await js(`(async()=>{await ${ed}.open(${P('assets', 'moeda.png')})})()`);
    await until(() => js("document.querySelector('.visor.image img')?.naturalWidth===32"), 'imagem');
    await a.sleep(200); await shot('imagem');
    check('imagem', /32 × 32/.test(await js("document.querySelector('.visor footer span').textContent")));

    await js(`(async()=>{await ${ed}.open(${P('assets', 'pulo.wav')})})()`);
    await until(() => js("Math.round(document.querySelector('audio')?.duration)===2"), 'áudio');
    await js("(async()=>{const x=document.querySelector('audio');x.currentTime=1;await new Promise(r=>x.onseeked=r)})()");
    check('áudio toca e pula', await js("document.querySelector('audio').currentTime") === 1);
    await a.sleep(300); await shot('audio');

    fs.copyFileSync(path.join(__dirname, 'amostra.mp4'), path.join(project, 'assets', 'intro.mp4'));
    await js(`(async()=>{await ${ed}.open(${P('assets', 'intro.mp4')})})()`);
    await until(() => js("document.querySelector('video')?.videoWidth===320"), 'vídeo');
    await js("(async()=>{const v=document.querySelector('video');v.muted=true;await v.play();v.pause()})()");
    check('vídeo', true); await shot('video');

    await js(`(async()=>{const e=${ed};await e.open(${P('src', 'jogador.lua')});const m=e.current().model;m.pushEditOperations([],[{range:new monaco.Range(1,1,1,1),text:'-- editado\\n'}],()=>null);await e.save(e.current())})()`);
    check('editar e salvar', disk('src/jogador.lua').startsWith('-- editado'));
    fs.writeFileSync(path.join(project, 'src', 'jogador.lua'), '-- mudou por fora\n');
    await until(() => js(`(async()=>${ed}.current().model.getValue().startsWith('-- mudou por fora'))()`), 'recarregar');
    check('arquivo mudado por fora recarrega', true);
    await js(`(async()=>{const e=${ed};const t=e.current();t.model.setValue('-- minha');})()`);
    fs.writeFileSync(path.join(project, 'src', 'jogador.lua'), '-- do agente\n');
    await a.sleep(500);
    await js(`(async()=>{const e=${ed};e.save(e.current())})()`);
    await until(() => js("document.querySelector('#janela').open"), 'aviso de conflito');
    check('conflito avisa em vez de sobrescrever', disk('src/jogador.lua').startsWith('-- do agente'));
    await js("document.querySelector('#janela .forte').click()"); await a.sleep(300);
    check('escolher a minha grava', disk('src/jogador.lua') === '-- minha');

    await js("document.querySelector('#novo-agente').click()"); await a.sleep(200);
    await js("document.querySelector('.profissoes [title=Programador]').click()");
    check('profissão preenche o agente', await js("(()=>{const d=document.querySelector('#janela');return d.querySelector('input').value==='Programador'&&[...d.querySelectorAll('textarea')].every(t=>t.value.length>20)})()"));
    await js("[...document.querySelectorAll('#janela button')].find(b=>b.textContent==='Cancelar').click()");
    await js("document.querySelector('#novo-agente').click()"); await a.sleep(200);
    await js("(()=>{const d=document.querySelector('#janela');const i=d.querySelector('input');i.value='Construtor de fases';i.dispatchEvent(new Event('input'));d.querySelector('textarea').value='Monta os mapas do jogo'})()");
    check('bichinho escolhido sozinho', await js("document.querySelector('.profissoes [aria-pressed=true]').title") === 'Mapas');
    await shot('novo-agente');
    await js("document.querySelector('#janela form').requestSubmit()"); await a.sleep(500);
    check('agente criado', disk('.claude/agents/construtor-de-fases.md').includes('name: construtor-de-fases') && await js("!!document.querySelector('.chat textarea')?.placeholder.includes('Construtor')"));

    await js("document.querySelector('#icones [data-app=terminal]').click()");
    await a.sleep(1500);
    await js("zzz.send('term:write','t1','echo (40+2)\\r')");
    await until(() => js("[...document.querySelectorAll('.term')].some(t=>/^42\\s*$/m.test(t.innerText))"), 'terminal comum', 8000);
    check('terminal comum', true);

    const git = (...x) => execFileSync(findGit(), x, { cwd: project, encoding: 'utf8' });
    const bare = path.join(project, '..', 'remoto.git');
    git('init', '--bare', '-q', bare);
    await js("document.querySelector('#icones [data-app=git]').click()"); await a.sleep(400);
    await js("[...document.querySelectorAll('#git button')].find(b=>b.textContent.startsWith('Começar')).click()");
    await until(() => js("document.querySelectorAll('.item-git').length>4"), 'status do git');
    git('config', 'user.name', 'Teste'); git('config', 'user.email', 'teste@example.com'); git('remote', 'add', 'origin', bare);
    await a.sleep(700); await shot('git');
    await js("(()=>{const t=document.querySelector('#git textarea');t.value='primeiro commit';t.dispatchEvent(new Event('input'));document.querySelector('#git form').requestSubmit()})()");
    await until(() => { try { return git('log', '--oneline').includes('primeiro commit'); } catch { return false; } }, 'commit');
    check('commit', git('status', '--porcelain').trim() === '', git('status', '--porcelain'));
    await until(() => js("!!document.querySelector('.item-git')===false"), 'painel limpo');
    await js("[...document.querySelectorAll('#git button')].find(b=>b.textContent==='Enviar').click()");
    await until(() => { try { return execFileSync(findGit(), ['--git-dir', bare, 'log', '--all', '--oneline'], { encoding: 'utf8' }).includes('primeiro commit'); } catch { return false; } }, 'push');
    check('enviar ao remoto', true);
  } catch (e) { failed++; console.log('FALHA', e.message); await shot('arquivos-erro').catch(() => {}); }
  if (a.errors.length) console.log('erros da janela:', a.errors.join('\n'));
  await a.close();
  process.exit(failed ? 1 : 0);
})();
