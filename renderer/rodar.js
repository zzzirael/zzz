// Aplicativo Rodar: um botão para rodar o projeto, a prévia do jogo e o atalho para mandar o erro ao Claude.
import { $, h, call, on, attempt, toast } from './ui.js';
import { setBadge } from './janelas.js';
import { saveAll } from './editor.js';
import { runTerm, runLog, runText, sendToClaude, showTerm } from './terms.js';

let options = [], choice = null, status = 'parado', url = null, trouble = '', turn = 0;
const OTHER = 'outro';
// "0 errors" e parecidos são boa notícia.
const BAD = /\b(?:\w*error|\w*exception|traceback|fatal|panic(?:ked)?|segmentation fault)\b/i, FINE = /\b(?:0|no|zero|sem) (?:errors?|erros?)\b/i;

const select = h('select', { 'aria-label': 'O que rodar', onchange: () => { choice = options.find(o => o.id === select.value) || null; if (choice) field.value = choice.cmd; draw(); if (!choice) field.focus(); } });
const field = h('input', { 'aria-label': 'Comando', placeholder: 'Comando que roda o projeto', spellcheck: 'false', onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); play(); } } });
const button = h('button', { class: 'jogar', onclick: () => (status === 'rodando' ? stop() : play()) });
const state = h('p', { class: 'rodar-estado', role: 'status' });
const address = h('span', {});
const preview = h('div', { id: 'previa', hidden: true }, h('div', { class: 'previa-barra' }, address,
  h('button', { onclick: () => load() }, 'Recarregar'), h('button', { onclick: attempt(() => call('run:external')) }, 'Abrir no navegador')));
const alarm = h('div', { id: 'rodar-erro', role: 'alert', hidden: true }, h('strong', {}, ''), h('button', { class: 'forte', onclick: attempt(tellClaude) }, 'Mandar para o Claude'));
$('#rodar').prepend(h('div', { class: 'rodar-topo' }, select, field, button), state, preview, alarm);

function draw() {
  const running = status === 'rodando';
  select.hidden = !options.length;
  select.disabled = field.disabled = running;
  field.hidden = !!choice && ['site', 'abrir'].includes(choice.kind);
  button.textContent = running ? 'Parar' : 'Rodar';
  button.classList.toggle('parar', running);
  state.textContent = running ? 'Rodando' : status === 'erro' ? 'Parou com erro' : status === 'fim' ? 'Terminou' : status === 'aberto' ? 'Aberto no programa dele'
    : choice?.note || (options.length ? 'Pronto para rodar' : 'Não reconheci o tipo do projeto. Escreva o comando que você usa para rodar.');
  state.dataset.estado = status;
  preview.hidden = !url;
  alarm.hidden = !trouble;
  alarm.firstChild.textContent = trouble;
  setBadge('rodar', trouble ? '!' : running ? '▶' : '');
}
// A moldura só existe com um endereço dentro; vazia, ela teria a mesma origem do zzz.
const unload = () => { preview.querySelector('iframe')?.remove(); };
const load = () => { unload(); preview.prepend(h('iframe', { src: url, title: 'Prévia do jogo', sandbox: 'allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-modals' })); };
function show(u) { url = u; address.textContent = u.replace(/^https?:\/\//, '').replace(/\/$/, ''); draw(); load(); }

export async function loadRun() {
  const r = await call('run:options');
  options = r.options;
  const last = r.last;
  choice = last ? options.find(o => o.kind === last.kind && o.cmd === last.cmd) || null : options[0] || null;
  field.value = choice?.cmd || last?.cmd || '';
  select.replaceChildren(...options.map(o => h('option', { value: o.id }, o.label)), h('option', { value: OTHER }, 'Outro comando'));
  select.value = choice?.id || OTHER;
  draw();
}
export function resetRun() { turn++; status = 'parado'; url = null; trouble = ''; unload(); draw(); }

const play = attempt(async () => {
  if (status === 'rodando' || !(await saveAll())) return;
  const mine = ++turn, kind = choice?.kind || 'comando', cmd = ['site', 'abrir'].includes(kind) ? choice.cmd : field.value;
  url = null; trouble = ''; status = 'rodando'; draw();
  try {
    const { result, done } = await runTerm({ kind, cmd });
    if (mine !== turn) return;
    if (result.opened) { status = 'aberto'; return draw(); }
    if (result.url) { runLog('Prévia aberta. Os erros do jogo aparecem aqui.', 90); show(result.url); }
    const code = await done;
    if (mine !== turn) return;
    status = code ? 'erro' : 'fim';
    if (code) trouble = 'O projeto parou com erro.';
    url = null; unload();
  } catch (e) { if (mine === turn) status = 'parado'; throw e; } finally { if (mine === turn) draw(); }
});
const stop = attempt(async () => { turn++; await call('run:stop'); status = 'parado'; url = null; unload(); draw(); });

async function tellClaude() {
  const text = runText().slice(-6000);
  const cmd = choice?.kind === 'site' ? 'a prévia do jogo' : `\`${field.value}\``;
  await sendToClaude(null, `Rodei ${cmd} no zzz e deu erro. Descubra a causa e corrija.\n\n${text}`);
  trouble = ''; draw();
  showTerm('claude');
  toast('Erro enviado ao Claude.');
}

on('run:url', show);
on('run:console', ({ level, line }) => {
  runLog(line, level === 'error' ? 91 : level === 'warning' ? 93 : 37);
  if (level === 'error') { trouble = 'O jogo deu erro.'; draw(); }
});
on('term:data', (id, d) => {
  if (id !== 'rodar' || status !== 'rodando' || trouble) return;
  if (d.split('\n').some(l => BAD.test(l) && !FINE.test(l))) { trouble = 'Apareceu um erro na saída.'; draw(); }
});
draw();
