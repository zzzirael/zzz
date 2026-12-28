// Mover, redimensionar, encaixar, minimizar, aumentar, fechar e lembrar o lugar das janelas, com o mouse de verdade.
const { launch } = require('./driver');

(async () => {
  const a = await launch();
  const { js, until, shot, cdp } = a;
  let failed = 0;
  const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok   ' : 'FALHA'} ${name}${ok ? '' : ` ${extra}`}`); if (!ok) failed++; };
  const mouse = (type, x, y, n = 1) => cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: n });
  const drag = async (x, y, tx, ty) => { await mouse('mousePressed', x, y); for (let i = 1; i <= 5; i++) await mouse('mouseMoved', x + (tx - x) * i / 5, y + (ty - y) * i / 5); await mouse('mouseReleased', tx, ty); await a.sleep(80); };
  const click = async s => { const p = await js(`(()=>{const r=document.querySelector(${JSON.stringify(s)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await mouse('mousePressed', ...p); await mouse('mouseReleased', ...p); await a.sleep(300); };
  const box = id => js(`(()=>{const e=document.querySelector('#janela-${id}');const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,hidden:e.hidden}})()`);
  const near = (p, q) => Math.abs(p - q) < 3;
  try {
    await until(() => js("document.body?.dataset.pronto||''"), 'interface', 10000);
    await shot('mesa-limpa');
    await click('#icones [data-app=arquivos]');
    let b = await box('arquivos');
    check('ícone abre a janela', !b.hidden);
    await drag(b.x + 140, b.y + 15, b.x + 340, b.y + 75);
    let c = await box('arquivos');
    check('arrastar move', near(c.x, b.x + 200) && near(c.y, b.y + 60), JSON.stringify([b, c]));
    await drag(c.x + c.w, c.y + c.h, c.x + c.w + 80, c.y + c.h - 100);
    b = await box('arquivos');
    check('puxar o canto redimensiona', near(b.w, c.w + 80) && near(b.h, c.h - 100), JSON.stringify([c, b]));
    await click('#janela-arquivos .bt-max');
    c = await box('arquivos');
    check('aumentar ocupa a área', near(c.x, 0) && c.w > 900);
    await click('#janela-arquivos .bt-max');
    check('restaurar volta ao tamanho', near((await box('arquivos')).w, b.w));
    await click('#janela-arquivos .bt-min');
    check('minimizar esconde e fica na barra', (await box('arquivos')).hidden && await js("document.querySelector('#barra [data-app=arquivos]').classList.contains('aberto')"));
    await click('#barra [data-app=arquivos]');
    c = await box('arquivos');
    check('barra traz de volta no mesmo lugar', !c.hidden && near(c.x, b.x) && near(c.y, b.y));
    await drag(c.x + 140, c.y + 15, 1, 400);
    c = await box('arquivos');
    check('encostar no lado encaixa na metade', near(c.x, 0) && near(c.w, await js('innerWidth') / 2), JSON.stringify(c));
    await click('#janela-arquivos .bt-x');
    check('fechar tira da barra', (await box('arquivos')).hidden && !await js("document.querySelector('#barra [data-app=arquivos]').classList.contains('aberto')"));
    await js("document.querySelector('#icones [data-app=arquivos]').click()"); await js("document.querySelector('#icones [data-app=mudancas]').click()"); await a.sleep(100);
    check('última aberta fica na frente', await js("document.querySelector('#janela-mudancas').classList.contains('ativa')"));
    await cdp('Page.reload'); await a.sleep(500);
    await until(() => js("document.body?.dataset.pronto||''"), 'recarregar', 10000);
    check('lembra as janelas do projeto', !(await box('arquivos')).hidden && !(await box('mudancas')).hidden && (await box('git')).hidden);
    await js("document.querySelector('#janela-mudancas .bt-x').click()");
    await js(`(async()=>{const e=await import('zzz://app/renderer/editor.js');await e.open(${JSON.stringify(require('path').join(a.project, 'src', 'jogador.lua'))})})()`);
    check('abrir arquivo abre o editor', !(await box('editor')).hidden);
    for (const id of ['arquivos', 'editor']) { await js(`document.querySelector('#janela-${id} .bt-x').click()`); }
    await js("localStorage.clear()"); await cdp('Page.reload'); await a.sleep(500);
    await until(() => js("document.body?.dataset.pronto||''"), 'recarregar', 10000);
    await js("(async()=>{const s=x=>document.querySelector('#icones [data-app='+x+']').click();s('arquivos');s('agentes');s('claude')})()");
    await until(() => js("document.querySelector('.agente')?.dataset.estado==='idle'"), 'claude', 10000);
    await a.sleep(1200); await shot('mesa-janelas');
  } catch (e) { failed++; console.log('FALHA', e.message); await shot('janelas-erro').catch(() => {}); }
  if (a.errors.length) console.log('erros da janela:', a.errors.join('\n'));
  await a.close();
  process.exit(failed ? 1 : 0);
})();
