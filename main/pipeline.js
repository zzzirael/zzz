// Lê as pipelines do projeto (GitHub Actions) para a janela Pipeline desenhar.
// Aqui só se lê: nada é criado, mudado ou mandado rodar.
const fs = require('fs');
const path = require('path');

// ---------- leitor de YAML, só o pedaço que os arquivos de pipeline usam ----------
const KEY = /^(?:"([^"]*)"|'([^']*)'|((?:[^:]|:(?!\s|$))+?))\s*:(?:\s+(.*)|)$/;
const noComment = s => {
  let q = '';
  for (let i = 0; i < s.length; i++) {
    if (q) { if (s[i] === q) q = ''; } else if ((s[i] === '"' || s[i] === "'") && (!i || /[\s[{,:]/.test(s[i - 1]))) q = s[i];
    else if (s[i] === '#' && (!i || /\s/.test(s[i - 1]))) return s.slice(0, i).trimEnd();
  }
  return s.trimEnd();
};
const splitFlow = s => {
  const out = []; let depth = 0, q = '', cur = '';
  for (const c of s) {
    if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if ('[{'.includes(c)) depth++; else if (']}'.includes(c)) depth--;
    if (c === ',' && !depth && !q) { out.push(cur); cur = ''; } else cur += c;
  }
  return [...out, cur].map(x => x.trim()).filter(Boolean);
};
function scalar(s) {
  s = s.trim();
  if (/^\[.*\]$/s.test(s)) return splitFlow(s.slice(1, -1)).map(scalar);
  if (/^\{.*\}$/s.test(s) && !s.startsWith('{{')) {
    const o = Object.create(null);
    for (const p of splitFlow(s.slice(1, -1))) { const m = KEY.exec(p); if (m) o[m[1] ?? m[2] ?? m[3]] = scalar(m[4] || ''); }
    return o;
  }
  const m = /^"(.*)"$|^'(.*)'$/s.exec(s);
  return m ? m[1] ?? m[2].replace(/''/g, "'") : s;
}
function parseYaml(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  let i = 0;
  const indent = l => l.length - l.trimStart().length;
  const next = () => { while (i < lines.length && (!noComment(lines[i]).trim() || /^(---|%)/.test(lines[i]))) i++; return i < lines.length ? indent(lines[i]) : -1; };
  function value(rest, parent, inMap) {
    if (/^[|>][+-]?\d*[+-]?$/.test(rest)) {
      const out = [];
      while (i < lines.length && (!lines[i].trim() || indent(lines[i]) > parent)) out.push(lines[i++]);
      const cut = Math.min(...out.filter(l => l.trim()).map(indent));
      return out.map(l => l.slice(cut)).join('\n').trim();
    }
    if (rest) {
      // Listas e textos que continuam nas linhas de baixo.
      while (next() > parent) rest += ` ${noComment(lines[i++]).trim()}`;
      return scalar(rest);
    }
    const at = next();
    return at > parent || (inMap && at === parent && /^-(\s|$)/.test(lines[i].trim())) ? block(at) : '';
  }
  function block(at) {
    if (/^-(\s|$)/.test(lines[i].trim())) {
      const out = [];
      while (next() === at && /^-(\s|$)/.test(lines[i].trim())) {
        const rest = noComment(lines[i]).trim().slice(1).trim();
        if (rest && KEY.test(rest) && !/^["'[{]/.test(rest)) { lines[i] = lines[i].replace('-', ' '); out.push(block(indent(lines[i]))); } else { i++; out.push(value(rest, at)); }
      }
      return out;
    }
    const out = Object.create(null);
    while (next() === at) {
      const m = KEY.exec(noComment(lines[i]).trim());
      if (!m) throw new Error(`Linha ${i + 1} não entendida.`);
      i++;
      out[m[1] ?? m[2] ?? m[3]] = value(m[4] || '', at, true);
    }
    return out;
  }
  const at = next();
  if (at < 0) return null;
  const out = block(at);
  if (next() >= 0) throw new Error(`Linha ${i + 1} não entendida.`);
  return out;
}

// ---------- do arquivo para o desenho ----------
const list = x => (Array.isArray(x) ? x : x ? [x] : []).filter(v => typeof v === 'string');
const isMap = x => !!x && typeof x === 'object' && !Array.isArray(x);
const TOOLS = { node: 'Node.js', python: 'Python', java: 'Java', go: 'Go', dotnet: '.NET', ruby: 'Ruby', godot: 'Godot' };

// O nome que a pessoa deu vale sempre; sem nome, traduz os passos mais comuns.
function stepName(s) {
  if (s.name) return String(s.name);
  const uses = String(s.uses || ''), run = String(s.run || '').split('\n').find(l => l.trim() && !l.trim().startsWith('#'))?.trim() || '';
  if (/^actions\/checkout\b/.test(uses)) return 'Baixar o código';
  const tool = /\/setup-([\w-]+)/.exec(uses)?.[1];
  if (tool) return `Preparar ${TOOLS[tool] || tool}`;
  if (/^actions\/cache\b/.test(uses)) return 'Reaproveitar downloads';
  if (/^actions\/upload-artifact\b/.test(uses)) return 'Guardar o resultado';
  if (/^actions\/download-artifact\b/.test(uses)) return 'Pegar o resultado';
  if (uses) return uses.replace(/@.*$/, '');
  if (/^(npm (ci|i|install)|yarn( install)?|pnpm (i|install)|pip3? install|python -m pip install)\b/.test(run)) return 'Instalar dependências';
  if (/^(npm (run )?test|yarn test|pnpm test|pytest|cargo test|go test|dotnet test|node --test)\b/.test(run)) return 'Testar';
  if (/^(npm run build|yarn build|pnpm (run )?build|cargo build|go build|dotnet build)\b/.test(run)) return 'Montar';
  return run.slice(0, 80) || 'Passo';
}

const WHEN = { pull_request: 'a cada pull request', schedule: 'em horários marcados', workflow_dispatch: 'quando alguém manda rodar', release: 'a cada lançamento' };
function whenText(on) {
  const names = isMap(on) ? Object.keys(on) : list(on);
  return names.map(n => {
    if (n !== 'push') return WHEN[n] || n;
    const p = isMap(on) && isMap(on.push) ? on.push : {};
    const b = list(p.branches);
    return p.tags && !b.length ? 'a cada versão marcada' : b.length ? `a cada envio para ${b.join(', ')}` : 'a cada envio';
  });
}

function toDrawing(file, text) {
  const y = parseYaml(text);
  if (!isMap(y) || !isMap(y.jobs)) throw new Error('Não há etapas (jobs) neste arquivo.');
  const jobs = Object.entries(y.jobs).filter(([, j]) => isMap(j)).map(([id, j]) => ({
    id, name: String(j.name || id), needs: list(j.needs),
    steps: (Array.isArray(j.steps) ? j.steps : []).filter(isMap).map(stepName),
  }));
  // Cada etapa fica logo depois da última de que ela depende.
  const byId = new Map(jobs.map(j => [j.id, j]));
  const level = (j, seen = []) => j.level ?? (j.level = seen.includes(j.id) ? 0 : Math.max(-1, ...j.needs.filter(n => byId.has(n)).map(n => level(byId.get(n), [...seen, j.id]))) + 1);
  jobs.forEach(j => level(j));
  return { file, name: String(y.name || path.basename(file).replace(/\.ya?ml$/i, '')), when: whenText(y.on), jobs };
}

function readPipelines(root) {
  const dir = path.join(root, '.github', 'workflows');
  let names = [];
  try { names = fs.readdirSync(dir).filter(n => /\.ya?ml$/i.test(n)).sort().slice(0, 30); } catch {}
  return names.map(n => {
    const file = `.github/workflows/${n}`;
    try {
      const full = path.join(dir, n);
      if (fs.statSync(full).size > 300000) throw new Error('Arquivo grande demais.');
      return toDrawing(file, fs.readFileSync(full, 'utf8'));
    } catch (e) { return { file, name: n, when: [], jobs: [], error: e.message }; }
  });
}

// ---------- o que aconteceu no GitHub ----------
const stateOf = x => (x.status !== 'completed' ? (x.status === 'in_progress' ? 'rodando' : 'espera')
  : { success: 'ok', failure: 'quebrou', timed_out: 'quebrou', startup_failure: 'quebrou', action_required: 'espera', cancelled: 'cancelou' }[x.conclusion] || 'pulou');
const runView = r => ({ id: r.id, file: String(r.path || '').replace(/@.*$/, ''), state: stateOf(r), title: r.display_title || '', branch: r.head_branch || '', at: r.run_started_at || r.created_at, url: r.html_url });
const HIDDEN = /^(Set up job|Complete job|Post |Pre |Initialize containers|Stop containers)/;
const jobView = j => ({ name: j.name, state: stateOf(j), start: j.started_at, end: j.completed_at,
  steps: (j.steps || []).filter(s => !HIDDEN.test(s.name)).map(s => {
    const raw = s.name.replace(/^Run /, '');
    return { name: raw === s.name ? raw : stepName(/^[\w.-]+\/[\w./-]+@/.test(raw) ? { uses: raw } : { run: raw }), state: stateOf(s) };
  }) });

module.exports = { parseYaml, readPipelines, toDrawing, runView, jobView };
