// Como cada arquivo estava antes de o Claude mexer. Fica em disco, para o Desfazer valer mesmo depois de fechar o app.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX = 5 * 1024 * 1024;
const same = p => path.resolve(p).toLowerCase();
const hash = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 20);
const readRaw = f => { try { return fs.readFileSync(f); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

class Changes {
  constructor(base) { this.base = base; this.items = new Map(); }

  open(root) {
    this.items.clear();
    this.dir = path.join(this.base, hash(same(root)));
    let names = [];
    try { names = fs.readdirSync(this.dir).filter(n => n.endsWith('.json')); } catch {}
    for (const n of names) {
      try {
        const m = JSON.parse(fs.readFileSync(path.join(this.dir, n), 'utf8'));
        const raw = m.isNew ? null : fs.readFileSync(path.join(this.dir, n.replace(/json$/, 'antes')));
        this.items.set(same(m.file), { file: m.file, raw, by: m.by, edited: true });
      } catch (e) { console.error('alteração guardada ilegível', n, e.message); }
    }
  }

  slot(key) { return path.join(this.dir, hash(key)); }

  // Chamado antes de cada edição. Se a anterior não chegou a acontecer, vale a versão de agora, que pode ser sua.
  before(file) {
    const key = same(file);
    if (this.items.get(key)?.edited) return;
    let raw;
    try { if (fs.statSync(file).size > MAX) return void this.items.delete(key); } catch {}
    try { raw = readRaw(file); } catch { return; }
    this.items.set(key, { file, raw, by: 'main', edited: false });
  }

  after(file, by) {
    const key = same(file), o = this.items.get(key);
    if (!o) return;
    const first = !o.edited, changed = o.by !== by;
    o.edited = true; o.by = by;
    if (!first && !changed) return;
    fs.mkdirSync(this.dir, { recursive: true });
    const slot = this.slot(key);
    if (first && o.raw !== null) fs.writeFileSync(`${slot}.antes`, o.raw);
    // O .json vem por último: sem ele, uma cópia pela metade é ignorada.
    fs.writeFileSync(`${slot}.tmp`, JSON.stringify({ file: o.file, by, isNew: o.raw === null }));
    fs.renameSync(`${slot}.tmp`, `${slot}.json`);
  }

  list() {
    const out = [];
    for (const o of this.items.values()) {
      if (!o.edited) continue;
      let now;
      try { now = readRaw(o.file); } catch { continue; }
      if (now === null ? o.raw !== null : o.raw === null || !now.equals(o.raw)) out.push({ file: o.file, by: o.by, isNew: o.raw === null, gone: now === null });
    }
    return out;
  }

  get(file) {
    const o = this.items.get(same(file));
    if (!o) throw new Error('Essa alteração já foi aceita.');
    return { before: o.raw?.toString('utf8') || '', after: readRaw(o.file)?.toString('utf8') || '' };
  }

  accept(file) {
    for (const key of file ? [same(file)] : [...this.items.keys()]) {
      this.items.delete(key);
      for (const e of ['json', 'antes']) fs.rmSync(`${this.slot(key)}.${e}`, { force: true });
    }
  }

  async undo(file, trash) {
    const o = this.items.get(same(file));
    if (!o?.edited) return;
    if (o.raw === null) { if (fs.existsSync(o.file)) await trash(o.file); }
    else { fs.mkdirSync(path.dirname(o.file), { recursive: true }); fs.writeFileSync(o.file, o.raw); }
    this.accept(file);
  }
}

module.exports = { Changes };
