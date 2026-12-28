// Aplicativo Pipeline: desenha a esteira que o projeto já tem. Só mostra; não cria, não muda e não manda rodar.
import { $, h, call, on, attempt, project } from './ui.js';
import { isOpen, openApp, setBadge } from './janelas.js';
import { open } from './editor.js';
import { drawSprite, guessSprite } from './sprites.js';
import { who } from './crew.js';

const SAYS = { ok: 'Passou', quebrou: 'Quebrou', rodando: 'Rodando', espera: 'Na fila', cancelou: 'Cancelada', pulou: 'Pulada' };
const box = $('#pipeline');
let data = null, file = null, runId = null, jobs = null, turn = 0, timer, note = '', picked = null;

const ago = t => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'agora' : m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} d`; };
const took = j => { if (!j?.start || !j.end) return ''; const s = Math.round((new Date(j.end) - new Date(j.start)) / 1000); return s < 0 ? '' : s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`; };
const runsOf = f => (data?.runs || []).filter(r => r.file === f);

// Uma etapa pode virar várias no GitHub, uma por sistema ou versão. Vale a pior delas.
const RANK = ['quebrou', 'rodando', 'espera', 'cancelou', 'ok', 'pulou'];
function liveOf(j) {
  const mine = (jobs || []).filter(x => x.name === j.name || x.name.startsWith(`${j.name} (`) || x.name.startsWith(`${j.name} / `));
  return mine.sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state))[0] || null;
}

// A saída aberta embaixo: a etapa que você escolheu ou, sem escolha, a que quebrou.
const shown = () => (jobs || []).find(j => j.output && (picked === null ? j.state === 'quebrou' : j.name === picked));

function station(j, p) {
  const live = liveOf(j), state = live?.state || '';
  const agent = j.agent && who(j.agent);
  const steps = p.local ? j.steps.map(name => ({ name, state, title: j.command })) : !live?.steps.length ? j.steps.map(name => ({ name, state: '' })) : live.steps.length === j.steps.length ? j.steps.map((name, i) => ({ name, state: live.steps[i].state })) : live.steps;
  return h('section', { class: 'estacao', 'data-ver': state || 'parada', 'aria-label': `${j.name}${state ? `: ${SAYS[state]}` : ''}` },
    h('header', {}, h('span', { class: 'operario', svg: agent ? agent.svg(44) : drawSprite(guessSprite(j.name, j.steps.join(' ')), 44) }), h('div', {}, h('b', {}, j.name), h('small', {}, [agent && agent.title, state && SAYS[state], took(live)].filter(Boolean).join(', ')))),
    live?.output && h('button', { class: 'ver-saida', 'aria-pressed': String(shown()?.name === j.name), onclick: () => { picked = shown()?.name === j.name ? '' : j.name; draw(); } }, 'Ver saída'),
    h('ol', {}, steps.map(s => h('li', { 'data-ver': s.state || 'parada', title: s.title || (s.state ? `${s.name}: ${SAYS[s.state]}` : s.name) }, h('i', { 'aria-hidden': 'true' }), h('span', {}, s.name)))));
}

function draw() {
  const list = data?.pipelines || [], p = list.find(x => x.file === file) || list[0];
  if (!p) {
    box.replaceChildren(h('div', { class: 'pipe-vazio' }, h('span', { svg: drawSprite({ oficio: 'lancamento' }, 72) }), h('b', {}, data ? 'Este projeto não tem pipeline' : 'Procurando a pipeline'),
      data && h('p', {}, 'Escreva /pipeline na conversa com o Claude, e ela aparece desenhada aqui. As do GitHub Actions aparecem também.')));
    return;
  }
  file = p.file;
  const runs = runsOf(p.file), run = runs.find(r => r.id === runId) || runs[0];
  const out = p.local && shown();
  const columns = [];
  for (const j of p.jobs) (columns[j.level] ||= []).push(j);
  const scroll = box.querySelector('.esteira')?.scrollLeft || 0;
  box.replaceChildren(
    list.length > 1 && h('div', { class: 'pipe-abas', role: 'tablist' }, list.map(x => h('button', { role: 'tab', 'aria-selected': String(x === p), 'data-ver': runsOf(x.file)[0]?.state || 'parada', onclick: () => { file = x.file; runId = picked = jobs = null; draw(); loadJobs(); } }, h('i', {}), x.name))) || '',
    h('div', { class: 'pipe-topo', 'data-ver': run?.state || 'parada' },
      h('div', {}, h('b', {}, run ? `${SAYS[run.state]}${run.title ? `: ${run.title}` : ''}` : p.name), h('small', {}, [run && [run.branch, ago(run.at)].filter(Boolean).join(', '), p.when.length && `Roda ${p.when.join(' e ')}`].filter(Boolean).join('. '))),
      h('button', { onclick: attempt(() => open(`${project.root}\\${p.file.replace(/\//g, '\\')}`, { pin: true })) }, 'Ver arquivo'),
      run?.url && h('button', { onclick: attempt(() => call('gh:open', run.url)) }, 'Ver no GitHub')),
    p.error ? h('p', { class: 'nota' }, `Não consegui desenhar ${p.file}. ${p.error}`)
      : h('div', { class: `esteira${p.jobs.length === 1 ? ' unica' : ''}`, tabindex: '0', 'aria-label': 'Etapas da pipeline' }, columns.filter(Boolean).flatMap((c, i) => [i > 0 && h('div', { class: 'pipe-seta', 'data-ver': c.every(j => ['', 'espera', 'pulou', 'cancelou'].includes(liveOf(j)?.state || '')) ? 'parada' : 'ok', 'aria-hidden': 'true' }), h('div', { class: 'coluna-etapas' }, c.map(j => station(j, p)))])),
    out ? h('div', { class: 'pipe-saida' }, h('b', {}, `Saída de ${out.name}`), h('pre', { tabindex: '0' }, out.output)) : '',
    runs.length > 1 ? h('div', { class: 'pipe-antes' }, h('small', {}, 'Últimas vezes'), runs.slice(0, 12).map(r => h('button', { 'data-ver': r.state, 'aria-pressed': String(r === run), title: `${SAYS[r.state]}, ${ago(r.at)}${r.title ? `: ${r.title}` : ''}`, 'aria-label': `${SAYS[r.state]}, ${ago(r.at)}`, onclick: () => { runId = r.id; picked = jobs = null; draw(); loadJobs(); } }, h('i', {})))) : '',
    p.local ? (!runs.length && !p.error ? h('p', { class: 'nota' }, 'Ainda não rodou. Para rodar, escreva /pipeline rodar na conversa com o Claude.') : '')
      : note || (!runs.length && !p.error) ? h('p', { class: 'nota' }, note || 'Ainda não rodou. Ela roda no GitHub depois que o arquivo for enviado.') : '');
  const e = box.querySelector('.esteira');
  if (e) e.scrollLeft = scroll;
}

async function loadJobs() {
  const mine = turn, run = runsOf(file).find(r => r.id === runId) || runsOf(file)[0];
  if (!run) return;
  let got = null;
  try { got = await call('pipeline:jobs', run.id); } catch (e) { note = e.message; }
  const now = runsOf(file).find(r => r.id === runId) || runsOf(file)[0];
  if (mine !== turn || now?.id !== run.id) return;
  if (got) jobs = got;
  draw();
}

export async function loadPipeline() {
  clearTimeout(timer);
  if (!project.root) return;
  const mine = ++turn, root = project.root;
  let got;
  try { got = await call('pipeline:get'); } catch (e) { got = { pipelines: data?.pipelines || [], runs: [], note: e.message }; }
  if (mine !== turn || root !== project.root) return;
  data = got; note = got.note || '';
  const last = data.pipelines.map(p => runsOf(p.file)[0]?.state);
  setBadge('pipeline', last.includes('quebrou') ? '!' : last.includes('rodando') || last.includes('espera') ? '▶' : '');
  // As internas avisam sozinhas quando mudam; só as do GitHub precisam ser consultadas de novo.
  const remote = data.pipelines.filter(p => !p.local), busy = remote.some(p => ['rodando', 'espera'].includes(runsOf(p.file)[0]?.state));
  if (isOpen('pipeline')) { draw(); await loadJobs(); }
  // Fechada e sem nada rodando, a janela não fica perguntando ao GitHub.
  if (mine === turn && remote.length && (busy || isOpen('pipeline'))) timer = setTimeout(loadPipeline, busy ? 12000 : 60000);
}
export function resetPipeline() { clearTimeout(timer); turn++; data = null; file = runId = jobs = picked = null; note = ''; setBadge('pipeline', ''); draw(); }
// O Claude criou, começou ou atualizou uma pipeline interna: mostra ela.
let lastRun = '';
on('pipeline', async f => {
  if (f !== file) jobs = null;
  file = f;
  await loadPipeline();
  const now = `${f} ${runsOf(f)[0]?.id || ''}`;
  if (now === lastRun) return;
  lastRun = now; runId = picked = null;
  openApp('pipeline', { focus: false });
});
draw();
