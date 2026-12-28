// Quando você está em outra janela, um Claudinho aparece no canto da tela para chamar.
const { BrowserWindow, screen } = require('electron');

const W = 360, H = 116;

// Compara o antes e o depois de cada agente e diz se vale chamar você.
class Watcher {
  constructor() { this.last = new Map(); }

  news(state) {
    const all = [state.main, ...state.runs], was = this.last;
    this.last = new Map(all.map(r => [r.id, r.status]));
    const busy = ['working', 'waiting'].includes(state.main.status);
    const out = [];
    for (const r of all) {
      const before = was.get(r.id);
      if (before === r.status) continue;
      if (r.status === 'waiting') out.push({ kind: 'espera', who: r.type, text: r.waiting });
      else if (!['working', 'waiting'].includes(before)) continue;
      // Um agente terminar no meio do trabalho não é notícia: o Claude ainda vai juntar tudo.
      else if (r.status === 'done' && (r.id === 'main' || !busy)) out.push({ kind: 'pronto', who: r.type, text: r.last });
      else if (r.status === 'error') out.push({ kind: 'erro', who: r.type, text: 'Parou com erro' });
    }
    return out.find(n => n.kind === 'espera') || out.find(n => n.kind === 'erro') || out[0] || null;
  }
}

class Notifier {
  constructor({ main, onClick, hidden }) { this.main = main; this.onClick = onClick; this.hidden = hidden; this.box = null; this.kind = null; }

  show(n, { sound }) {
    // Uma pergunta esperando não some por causa de um "terminei".
    if (this.kind === 'espera' && n.kind !== 'espera') return;
    this.hide();
    const { workArea: a } = screen.getDisplayMatching(this.main.getBounds());
    const box = this.box = new BrowserWindow({
      width: W, height: H, x: this.hidden ? -4000 : a.x + a.width - W - 14, y: a.y + a.height - H - 14, frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
      skipTaskbar: true, alwaysOnTop: true, focusable: false, show: false, backgroundColor: '#f4efe3', title: 'Aviso do zzz',
      webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    this.kind = n.kind;
    box.setAlwaysOnTop(true, 'pop-up-menu');
    box.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    box.webContents.on('will-navigate', e => { e.preventDefault(); this.hide(); if (e.url.endsWith('#abrir')) this.onClick(n); });
    box.once('ready-to-show', () => { if (!box.isDestroyed()) box.showInactive(); });
    box.loadURL(`zzz://app/renderer/aviso.html?d=${encodeURIComponent(JSON.stringify({ ...n, sound: sound && !this.hidden }))}`).catch(() => {});
    clearTimeout(this.timer);
    if (n.kind !== 'espera') this.timer = setTimeout(() => this.hide(), 9000);
  }

  hide() {
    clearTimeout(this.timer);
    this.kind = null;
    if (this.box && !this.box.isDestroyed()) this.box.destroy();
    this.box = null;
  }
}

module.exports = { Watcher, Notifier };
