// Pipelines internas: as etapas ficam num arquivo do projeto (.zzz/pipelines) e o histórico fica no zzz.
// Aqui nada é executado. Quem roda as etapas é o Claude, quando a pessoa pede; o zzz só anota e mostra.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FOLDER = '.zzz/pipelines';
const KEEP = 30, OUTPUT = 20000;
const STATES = ['rodando', 'ok', 'quebrou', 'pulou'];
const str = (x, n) => (typeof x === 'string' ? x.trim().slice(0, n) : '');
const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
const like = (a, b) => slug(a) === slug(b);
const clean = s => String(s || '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').trim();

// Confere o que veio do Claude ou do arquivo. Os erros são escritos para o Claude conseguir corrigir.
function normalize(p) {
  const nome = str(p?.nome, 60);
  if (!slug(nome)) throw new Error('A pipeline precisa de um nome.');
  if (!Array.isArray(p.etapas) || !p.etapas.length || p.etapas.length > 30) throw new Error('A pipeline precisa ter de 1 a 30 etapas.');
  const etapas = p.etapas.map(e => {
    const out = { nome: str(e?.nome, 60), faz: str(e?.faz, 200), comando: str(e?.comando, 2000), agente: str(e?.agente, 60), depois_de: (Array.isArray(e?.depois_de) ? e.depois_de : []).map(x => str(x, 60)).filter(Boolean) };
    if (!slug(out.nome)) throw new Error('Toda etapa precisa de um nome.');
    if (!out.comando && !out.faz) throw new Error(`A etapa "${out.nome}" precisa de "comando" ou "faz".`);
    return out;
  });
  etapas.forEach((e, i) => { if (etapas.findIndex(x => like(x.nome, e.nome)) !== i) throw new Error(`Há duas etapas chamadas "${e.nome}".`); });
  const level = new Map(), find = n => etapas.find(x => like(x.nome, n));
  const visit = (e, trail) => {
    if (trail.includes(e)) throw new Error(`As etapas dependem uma da outra em círculo: "${e.nome}".`);
    if (!level.has(e)) level.set(e, Math.max(-1, ...e.depois_de.map(n => { const d = find(n); if (!d) throw new Error(`"${e.nome}" depende de "${n}", que não existe.`); return visit(d, [...trail, e]); })) + 1);
    return level.get(e);
  };
  etapas.forEach(e => { visit(e, []); e.depois_de = e.depois_de.map(n => find(n).nome); });
  return { nome, etapas, level: e => level.get(e) };
}

class Esteiras {
  constructor(base, onChange = () => {}) { this.base = base; this.onChange = onChange; this.root = null; this.runs = {}; }

  open(root) {
    this.root = root;
    this.file = path.join(this.base, `${crypto.createHash('sha1').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 20)}.json`);
    try { this.runs = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.runs = {}; }
    // O que estava rodando quando o zzz fechou não terminou.
    this.halt(true);
  }

  store() { fs.mkdirSync(this.base, { recursive: true }); fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.runs)); fs.renameSync(`${this.file}.tmp`, this.file); }

  read() {
    if (!this.root) return [];
    const dir = path.join(this.root, FOLDER);
    let names = [];
    try { names = fs.readdirSync(dir).filter(n => /\.json$/i.test(n)).sort().slice(0, 30); } catch {}
    return names.map(n => {
      const file = `${FOLDER}/${n}`;
      try {
        const full = path.join(dir, n);
        if (fs.statSync(full).size > 300000) throw new Error('Arquivo grande demais.');
        return { file, ...normalize(JSON.parse(fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, ''))) };
      } catch (e) { return { file, nome: n.replace(/\.json$/i, ''), etapas: [], error: e instanceof SyntaxError ? 'O arquivo não é um JSON válido.' : e.message }; }
    });
  }

  find(name) {
    const all = this.read().filter(p => !p.error);
    const p = name ? all.find(x => like(x.nome, String(name))) : all.length === 1 ? all[0] : null;
    if (!p) throw new Error(all.length ? `Diga qual pipeline: ${all.map(x => x.nome).join(', ')}.` : 'Este projeto ainda não tem pipeline interna. Crie uma com salvar_pipeline.');
    return p;
  }

  save(input) {
    if (!this.root) throw new Error('Nenhum projeto aberto.');
    const { nome, etapas } = normalize(input);
    const old = this.read().find(p => like(p.nome, nome));
    const file = old?.file || `${FOLDER}/${slug(nome)}.json`, full = path.join(this.root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    const tidy = etapas.map(e => Object.fromEntries(Object.entries(e).filter(([, v]) => v.length)));
    fs.writeFileSync(full, `${JSON.stringify({ nome, etapas: tidy }, null, 2)}\n`);
    this.onChange(file);
    return { file, nome, isNew: !old };
  }

  start(name, title) {
    const p = this.find(name);
    this.halt(false);
    const run = { id: `z${Date.now()}`, title: str(title, 120), at: new Date().toISOString(), jobs: p.etapas.map(e => ({ name: e.nome, state: 'espera' })) };
    this.runs[p.file] = [run, ...(this.runs[p.file] || [])].slice(0, KEEP);
    this.store(); this.onChange(p.file);
    return p.etapas.map(e => ({ e, n: p.level(e) })).sort((a, b) => a.n - b.n).map(x => x.e);
  }

  mark(name, stage, state, output) {
    if (!STATES.includes(state)) throw new Error(`O estado precisa ser: ${STATES.join(', ')}.`);
    const p = this.find(name), run = this.runs[p.file]?.[0];
    if (!run) throw new Error('Chame comecar_pipeline antes de marcar etapas.');
    const job = run.jobs.find(j => like(j.name, String(stage)));
    if (!job) throw new Error(`Não há etapa "${stage}". As etapas são: ${run.jobs.map(j => j.name).join(', ')}.`);
    const now = new Date().toISOString();
    if (state === 'rodando') { Object.assign(job, { state, start: now }); delete job.end; delete job.output; } else {
      if (state !== 'pulou') job.start ??= now;
      Object.assign(job, { state, end: now });
      const text = clean(output);
      if (text) job.output = text.length > OUTPUT ? `[começo cortado]\n${text.slice(-OUTPUT)}` : text;
    }
    // Se uma etapa quebra, as que dependem dela não têm como rodar.
    if (state === 'quebrou') {
      const lost = new Set([job.name]);
      for (let grew = true; grew;) { grew = false; for (const e of p.etapas) if (!lost.has(e.nome) && e.depois_de.some(n => lost.has(n))) { lost.add(e.nome); grew = true; } }
      for (const j of run.jobs) if (j !== job && lost.has(j.name) && ['espera', 'cancelou'].includes(j.state)) j.state = 'pulou';
    }
    this.store(); this.onChange(p.file);
    const left = run.jobs.filter(j => ['espera', 'rodando', 'cancelou'].includes(j.state)).map(j => j.name);
    return left.length ? `Marked. Still to finish: ${left.join(', ')}.` : 'Marked. The pipeline is finished; tell the user how it went.';
  }

  // O Claude parou no meio: o que não terminou fica como cancelado, e não rodando para sempre.
  halt(quiet) {
    let changed = null;
    for (const [file, [run]] of Object.entries(this.runs)) for (const j of run?.jobs || []) if (['rodando', 'espera'].includes(j.state)) { if (j.state === 'rodando') j.end = new Date().toISOString(); j.state = 'cancelou'; changed = file; }
    if (!changed) return;
    this.store();
    if (!quiet) this.onChange(changed);
  }

  // No mesmo formato das pipelines do GitHub, para a janela desenhar as duas do mesmo jeito.
  view() {
    const list = this.read();
    return {
      pipelines: list.map(p => ({ file: p.file, name: p.nome, local: true, when: p.error ? [] : ['quando você pede ao Claude'], error: p.error, jobs: p.etapas.map(e => ({ id: e.nome, name: e.nome, level: p.level(e), needs: e.depois_de, agent: e.agente, command: e.comando, steps: [e.faz || e.comando] })) })),
      runs: list.flatMap(p => (this.runs[p.file] || []).map(r => ({ id: r.id, file: p.file, title: r.title, branch: '', at: r.at, state: overall(r.jobs) }))),
    };
  }

  jobs(id) {
    const run = Object.values(this.runs).flat().find(r => r.id === id);
    return (run?.jobs || []).map(j => ({ ...j, steps: [] }));
  }
}
const overall = jobs => ['quebrou', 'rodando', 'espera', 'cancelou'].find(s => jobs.some(j => j.state === s && (s !== 'quebrou' || !jobs.some(x => ['rodando', 'espera'].includes(x.state))))) || 'ok';

// O comando /pipeline do Claude Code. É um plugin que mora numa pasta do zzz, e não no projeto, e vale só na conversa aberta por ele.
const SKILL = `---
name: pipeline
description: Create, change, show or run this project's internal zzz pipeline (the "esteira" in the Pipeline window). Use when the user asks for a pipeline, or asks to run it.
argument-hint: "[rodar | o que a pipeline deve fazer]"
---
The user is asking about the project's internal pipeline, drawn in the Pipeline window of zzz. Request: "$ARGUMENTS"

Call ver_pipeline first, then pick one:

- **Create** (none exists, or they describe a new one): look at the project to see how it is really checked, tested and built. Then call salvar_pipeline with short stage names in the user's language. Only use commands that exist in this project, and run a check first if unsure. Stages that can run side by side should not depend on each other. If one of the project's agents fits a stage, set "agente". Do not run the pipeline after creating it: say what it does and that "/pipeline rodar" runs it.
- **Change**: call salvar_pipeline with the same name and the complete list of stages.
- **Run** (only when they ask, e.g. "rodar"): call comecar_pipeline, then follow the stages it returns, in order. For each one call marcar_etapa with "rodando", do the work (run the command, or delegate to the stage's agent), then call marcar_etapa with "ok" or "quebrou" and the real output in "saida". Never mark "ok" without having seen it pass. If a stage breaks, do not run the ones that depend on it, do not fix anything on your own: explain what broke and ask whether to fix it.
- **Nothing specific and one exists**: say in a line or two what it does and how the last run went, and ask whether to run or change it.

Do not create GitHub Actions files unless the user asks for GitHub.
`;
function writeCommands(dir) {
  const f = path.join(dir, 'skills', 'pipeline', 'SKILL.md'), about = path.join(dir, '.claude-plugin', 'plugin.json');
  fs.mkdirSync(path.dirname(about), { recursive: true });
  fs.writeFileSync(about, JSON.stringify({ name: 'zzz', version: '0.1.0', description: 'Comandos do zzz' }));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, SKILL);
  return dir;
}

module.exports = { Esteiras, normalize, writeCommands };
