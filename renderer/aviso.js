import { drawSprite, guessSprite } from './sprites.js';

const n = JSON.parse(new URLSearchParams(location.search).get('d'));
const $ = s => document.querySelector(s);
const name = n.who === 'main' ? 'Claude' : n.who.split(/[-:]/).join(' ').replace(/^./, c => c.toUpperCase());
$('main').className = n.kind;
$('#arte').innerHTML = drawSprite(n.sprite || guessSprite(n.who), 72);
$('#titulo').textContent = n.kind === 'espera' ? `${name} precisa de você` : n.kind === 'erro' ? `${name} parou com erro` : `${name} terminou`;
$('#texto').textContent = n.kind === 'erro' ? 'Clique para ver o que aconteceu.' : n.text.replace(/[*_`#]/g, '').replace(/\s+/g, ' ').trim() || 'Clique para ver.';

if (n.sound) {
  const ctx = new AudioContext();
  const notes = n.kind === 'espera' ? [660, 880, 660, 880] : n.kind === 'erro' ? [330, 247] : [523, 659, 784];
  notes.forEach((f, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), at = ctx.currentTime + i * 0.11;
    o.type = 'square'; o.frequency.value = f;
    g.gain.setValueAtTime(0.045, at); g.gain.exponentialRampToValueAtTime(0.0005, at + 0.1);
    o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + 0.11);
  });
}
