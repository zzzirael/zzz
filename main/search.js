// Procura um texto dentro dos arquivos do projeto.
const fsp = require('fs').promises;
const path = require('path');

const MAX_FILE = 2 * 1024 * 1024, MAX_HITS = 500, PER_FILE = 50;

async function* files(root, hidden) {
  const queue = [root];
  while (queue.length) {
    const dir = queue.shift();
    let items;
    try { items = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const i of items) {
      if (hidden.has(i.name) || i.isSymbolicLink()) continue;
      const p = path.join(dir, i.name);
      if (i.isDirectory()) queue.push(p); else if (i.isFile()) yield p;
    }
  }
}

function hitsIn(text, needle, exact) {
  const out = [];
  let total = 0;
  if (!(exact ? text : text.toLowerCase()).includes(needle)) return { out, total };
  text.split(/\r?\n/).forEach((l, i) => {
    const hay = exact ? l : l.toLowerCase();
    for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + needle.length)) {
      total++;
      if (out.length >= PER_FILE) continue;
      // Linhas enormes viram só o pedaço em volta do achado.
      const from = Math.max(0, at - 40);
      out.push({ line: i + 1, col: at + 1, before: (from ? '…' : '') + l.slice(from, at).trimStart(), hit: l.slice(at, at + needle.length), after: l.slice(at + needle.length, at + needle.length + 160) });
    }
  });
  return { out, total };
}

async function search(root, query, { exact = false, hidden = new Set(), stop = () => false } = {}) {
  const needle = exact ? query : query.toLowerCase();
  const found = [];
  let shown = 0, total = 0, batch = [];
  const flush = async () => {
    const texts = await Promise.all(batch.map(async f => {
      try {
        if ((await fsp.stat(f)).size > MAX_FILE) return null;
        const b = await fsp.readFile(f);
        return b.subarray(0, 8000).includes(0) ? null : b.toString('utf8');
      } catch { return null; }
    }));
    texts.forEach((t, i) => {
      if (t === null || shown >= MAX_HITS) return;
      const r = hitsIn(t, needle, exact);
      if (!r.total) return;
      total += r.total; shown += r.out.length;
      found.push({ file: batch[i], total: r.total, hits: r.out });
    });
    batch = [];
  };
  for await (const f of files(root, hidden)) {
    if (stop()) return null;
    batch.push(f);
    if (batch.length === 32) await flush();
    if (shown >= MAX_HITS) break;
  }
  await flush();
  return stop() ? null : { files: found, total, more: shown >= MAX_HITS };
}

module.exports = { search };
