// Agentes são os mesmos arquivos .md que o Claude Code já usa, então funcionam fora da IDE também.
const fs = require('fs');
const path = require('path');
const os = require('os');

const configDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const userDir = () => path.join(configDir(), 'agents');
const projectDir = root => path.join(root, '.claude', 'agents');

function unquote(v) {
  v = v.trim();
  if (v.startsWith('"') && v.endsWith('"')) { try { return JSON.parse(v); } catch { return v.slice(1, -1); } }
  if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

function parseFrontmatter(text) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const out = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let value = kv[2];
    if (/^[|>][+-]?$/.test(value.trim())) {
      const block = [];
      while (i + 1 < lines.length && (/^\s+/.test(lines[i + 1]) || !lines[i + 1])) block.push(lines[++i].trim());
      value = block.join(' ').trim();
    } else value = unquote(value);
    out[kv[1]] = value;
  }
  return out;
}

function scan(dir, scope, out) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) scan(file, scope, out);
    else if (e.name.endsWith('.md')) {
      try {
        const f = parseFrontmatter(fs.readFileSync(file, 'utf8'));
        // Mesmo nome no projeto e no usuário: vale o do projeto.
        if (f.name && f.description && !out.has(f.name)) out.set(f.name, { name: f.name, description: f.description, model: f.model || '', color: f.color || '', scope, file });
      } catch {}
    }
  }
}

function listAgents(root) {
  const out = new Map();
  if (root) scan(projectDir(root), 'projeto', out);
  scan(userDir(), 'usuario', out);
  return [...out.values()];
}

const slug = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

function createAgent(root, { name, description, instructions, model, scope }) {
  const id = slug(name);
  if (!id) throw new Error('Dê um nome com letras ou números.');
  if (!String(description || '').trim()) throw new Error('Diga o que esse agente faz.');
  if (listAgents(root).some(a => a.name === id)) throw new Error(`Já existe um agente chamado "${id}".`);
  const dir = scope === 'usuario' ? userDir() : projectDir(root);
  const newDir = !fs.existsSync(dir);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${id}.md`);
  const head = [`name: ${id}`, `description: ${JSON.stringify(description.trim())}`];
  if (['opus', 'sonnet', 'haiku', 'fable'].includes(model)) head.push(`model: ${model}`);
  const body = `${(instructions || '').trim() || `Você cuida de: ${description.trim()}`}

## Progresso

Em trabalhos com mais de um passo, conte os passos antes de começar. Ao terminar cada um, escreva uma linha só com \`PROGRESSO: feitos/total\` (por exemplo, \`PROGRESSO: 2/5\`). A IDE usa essa linha para mostrar o andamento.
`;
  fs.writeFileSync(file, `---\n${head.join('\n')}\n---\n\n${body}`, { flag: 'wx' });
  return { name: id, file, newDir };
}

module.exports = { listAgents, createAgent, parseFrontmatter, slug, userDir, projectDir };
