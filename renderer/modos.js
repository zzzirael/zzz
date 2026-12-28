// Seletor de modo de permissão. O nome mostrado vem sempre do que o Claude Code diz na tela, não do que pedimos.
import { h, menu, confirmBox, attempt, toast } from './ui.js';
import { setMode, onMode, startClaude } from './terms.js';

export const MODES = [
  ['ask', 'Pedir permissão', 'Pergunta antes de editar ou rodar comandos'],
  ['edits', 'Aceitar edições', 'Edita arquivos sozinho e pergunta o resto'],
  ['plan', 'Só planejar', 'Lê e propõe um plano, sem mexer em nada'],
  ['auto', 'Automático', 'Um verificador decide e só barra o arriscado'],
  ['bypass', 'Permitir tudo', 'Não pergunta nada, nem para comandos'],
];
let mode = null;
const buttons = new Set();

function paint(b) {
  const m = MODES.find(x => x[0] === mode);
  b.textContent = m ? m[1] : 'Modo';
  b.disabled = !m;
  b.dataset.modo = mode || '';
  b.title = m ? `Permissões: ${m[2]}. Clique para trocar.` : 'O Claude ainda não está pronto';
}

const choose = attempt(async id => {
  if (id === mode) return;
  if (id !== 'bypass') return setMode(id);
  const ok = await confirmBox('Permitir tudo?', 'O Claude e os agentes vão apagar arquivos, rodar comandos e usar a internet sem perguntar. A conversa reabre para isso, e o que estiver em andamento para. Vale só para esta conversa.', [{ id: 1, label: 'Permitir tudo', kind: 'perigo' }]);
  if (!ok) return;
  await startClaude('same', false, true);
  toast('Se o Claude pedir uma confirmação no terminal, responda lá.');
});

export function modeButton() {
  const b = h('button', { type: 'button', class: 'modo', onclick: () => {
    const r = b.getBoundingClientRect();
    menu(r.left, r.bottom + 4, MODES.map(([id, label, hint]) => ({ label, hint, on: id === mode, kind: id === 'bypass' ? 'perigo' : '', run: () => choose(id) })));
  } });
  for (const x of buttons) if (!x.isConnected && x.dataset.velho) buttons.delete(x); else x.dataset.velho = '1';
  buttons.add(b);
  paint(b);
  return b;
}
onMode(m => { mode = m; buttons.forEach(paint); });
