// Transforma os eventos do Claude Code em "quem está fazendo o quê".
const fs = require('fs');
const path = require('path');

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

// Lê só o que foi acrescentado ao histórico desde a última leitura.
class TranscriptTail {
  constructor(file, keepFeed = false, main = false) {
    this.file = file;
    this.isMain = main;
    this.count = 0;
    this.feed = keepFeed ? [] : null;
    this.offset = 0;
    this.rest = Buffer.alloc(0);
    this.usage = new Map();
    this.progress = null;
  }

  poll() {
    let fd;
    try { fd = fs.openSync(this.file, 'r'); } catch { return false; }
    try {
      const size = fs.fstatSync(fd).size;
      if (size < this.offset) { this.offset = 0; this.rest = Buffer.alloc(0); this.usage.clear(); if (this.feed) this.feed = []; }
      if (size === this.offset) return false;
      const buf = Buffer.alloc(size - this.offset);
      const read = fs.readSync(fd, buf, 0, buf.length, this.offset);
      this.offset += read;
      const all = Buffer.concat([this.rest, buf.subarray(0, read)]);
      const end = all.lastIndexOf(10);
      this.rest = all.subarray(end + 1);
      if (end < 0) return false;
      for (const line of all.subarray(0, end).toString('utf8').split('\n')) this.line(line);
      return true;
    } finally { fs.closeSync(fd); }
  }

  line(line) {
    if (!line.includes('"assistant"') && !(this.feed && (line.includes('"user"') || line.includes('"queued_command"')))) return;
    let j;
    try { j = JSON.parse(line); } catch { return; }
    if (this.feed) this.story(j);
    if (j.type !== 'assistant' || !j.message) return;
    // Uma resposta ocupa várias linhas com o mesmo id: vale a última.
    if (j.message.usage && j.message.id) this.usage.set(j.message.id, j.message.usage);
    for (const block of Array.isArray(j.message.content) ? j.message.content : []) {
      if (block.type !== 'text') continue;
      for (const m of block.text.matchAll(/PROGRESSO:\s*(\d+)\s*\/\s*(\d+)/gi)) {
        const done = Number(m[1]), total = Number(m[2]);
        if (total > 0 && done <= total) this.progress = { done, total };
      }
    }
  }

  // O que aconteceu, na ordem, para o chat do agente.
  story(j) {
    // Mensagem que você mandou com ele trabalhando: entra no histórico como anexo.
    if (this.isMain && j.type === 'attachment' && j.attachment?.type === 'queued_command' && !j.attachment.isMeta && (j.attachment.commandMode || 'prompt') === 'prompt') j = { ...j, type: 'user', message: { content: j.attachment.prompt } };
    if (!['user', 'assistant'].includes(j.type) || !j.message || j.isMeta || (this.isMain && j.isSidechain)) return;
    const at = Date.parse(j.timestamp) || Date.now(), c = j.message.content;
    const add = (k, x) => { this.feed.push({ id: `${j.uuid || at}-${++this.count}`, at, k, ...x }); if (this.feed.length > (this.isMain ? 400 : 200)) this.feed.shift(); };
    if (this.isMain && j.isCompactSummary) return add('nota', { text: 'A conversa ficou longa, e o Claude resumiu o começo para continuar.' });
    const plain = v => (typeof v === 'string' ? v : Array.isArray(v) ? v.filter(b => b?.type === 'text').map(b => b.text).join('\n') : '');
    for (const b of typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : []) {
      if (b.type === 'text') {
        const text = String(b.text || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').replace(/^\s*PROGRESSO:\s*\d+\s*\/\s*\d+\s*$/gim, '').trim();
        if (this.isMain && j.type === 'user') { const said = typed(text); if (said) add(said.k, { text: said.text.slice(0, 8000) }); }
        else if (this.isMain && text === 'No response requested.') continue;
        else if (text) add(j.type === 'user' ? 'pedido' : 'fala', { text: text.slice(0, 8000) });
      } else if (b.type === 'tool_use') {
        const i = b.input || {};
        if (this.isMain && LIST_TOOLS.test(b.name)) continue;
        add('acao', { use: b.id, state: 'rodando', text: describe(b.name, i), detail: String(i.command || i.pattern || i.query || i.url || i.prompt || '').slice(0, 2000), file: i.file_path || i.notebook_path || '' });
      } else if (b.type === 'tool_result') {
        const a = this.feed.find(x => x.use === b.tool_use_id), said = j.toolUseResult?.answers;
        if (this.isMain && said && typeof said === 'object') add('resposta', { pairs: Object.entries(said).map(([q, v]) => [String(q), Array.isArray(v) ? v.join(', ') : String(v)]) });
        if (a) { a.state = b.is_error ? 'erro' : 'ok'; if (a.detail || b.is_error) a.out = plain(b.content).trim().slice(0, 2000); }
      }
    }
  }

  tokens() {
    const t = { fresh: 0, output: 0, cached: 0 };
    for (const u of this.usage.values()) {
      t.output += u.output_tokens || 0;
      t.fresh += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      t.cached += u.cache_read_input_tokens || 0;
    }
    return t;
  }
}

// A lista de tarefas aparece sozinha no chat, então mexer nela não conta como ação.
const LIST_TOOLS = /^(TodoWrite|Task(Create|Update|List|Get)|mcp__zzz__tarefas)$/;

// O que você escreveu, sem as marcas que o Claude Code põe em volta.
function typed(text) {
  if (/^\[Request interrupted/.test(text)) return { k: 'nota', text: 'Você parou o Claude aqui.' };
  const name = /<command-name>\s*\/?([^<]+?)\s*<\/command-name>/.exec(text);
  if (name) return { k: 'voce', text: `/${name[1].replace(/^zzz:/, '')} ${/<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1] || ''}`.trim() };
  if (!text || /^(<(local-command|bash-|task-notification|user-memory)|Caveat:)/.test(text)) return null;
  return { k: 'voce', text };
}

function newRun(id, type) {
  return { id, type, status: 'working', startedAt: Date.now(), endedAt: 0, action: 'Começando', steps: 0, waiting: '', tasks: new Map(), last: '', files: [], tail: null };
}

const base = p => String(p || '').split(/[\\/]/).pop();

function describe(tool, input = {}) {
  switch (tool) {
    case 'Read': return `Lendo ${base(input.file_path)}`;
    case 'Edit': case 'MultiEdit': return `Editando ${base(input.file_path)}`;
    case 'Write': return `Escrevendo ${base(input.file_path)}`;
    case 'NotebookEdit': return `Editando ${base(input.notebook_path)}`;
    case 'Bash': case 'PowerShell': return input.description || 'Rodando um comando';
    case 'Glob': case 'Grep': return 'Procurando nos arquivos';
    case 'WebSearch': return 'Pesquisando na web';
    case 'WebFetch': return 'Lendo uma página';
    case 'Agent': case 'Task': return `Chamando ${input.subagent_type || 'um agente'}`;
    case 'TodoWrite': case 'TaskCreate': case 'TaskUpdate': case 'TaskList': case 'mcp__zzz__tarefas': return 'Organizando as tarefas';
    case 'AskUserQuestion': return 'Fazendo uma pergunta';
    case 'ExitPlanMode': return 'Apresentando o plano';
    case 'mcp__zzz__salvar_pipeline': return 'Montando a pipeline';
    case 'mcp__zzz__comecar_pipeline': case 'mcp__zzz__marcar_etapa': return 'Rodando a pipeline';
    default: return String(tool || '').startsWith('mcp__zzz__') ? 'Olhando a IDE' : `Usando ${String(tool).split('__').pop()}`;
  }
}

class Tracker {
  constructor(onChange = () => {}) {
    this.onChange = onChange;
    this.reset();
  }

  reset() {
    this.main = newRun('main', 'main');
    this.main.status = 'off';
    this.main.action = '';
    this.runs = new Map();
    this.sessionId = null;
    this.ready = false;
    this.onChange();
  }

  run(ev) {
    if (!ev.agent_id) return this.main;
    let run = this.runs.get(ev.agent_id);
    if (!run) {
      run = newRun(ev.agent_id, ev.agent_type || 'agente');
      this.runs.set(ev.agent_id, run);
    }
    if (!run.tail && ev.transcript_path && ev.session_id) {
      const name = /^agent-/.test(ev.agent_id) ? ev.agent_id : `agent-${ev.agent_id}`;
      run.tail = new TranscriptTail(path.join(path.dirname(ev.transcript_path), ev.session_id, 'subagents', `${name}.jsonl`), true);
    }
    return run;
  }

  handle(ev) {
    const run = this.run(ev);
    if (ev.session_id && ev.session_id !== this.sessionId) {
      this.sessionId = ev.session_id;
      this.main.tail = null;
      this.main.tasks.clear();
    }
    if (ev.transcript_path && !this.main.tail) this.main.tail = new TranscriptTail(ev.transcript_path, true, true);
    const wake = () => { run.status = 'working'; run.waiting = ''; run.endedAt = 0; };

    switch (ev.hook_event_name) {
      case 'SessionStart':
        this.ready = true;
        if (run.status !== 'working') { run.status = 'idle'; run.action = ''; }
        break;
      case 'UserPromptSubmit':
        this.ready = true;
        // Recado no meio do trabalho não recomeça a contagem do tempo.
        if (run.status !== 'working') { run.startedAt = Date.now(); run.steps = 0; }
        wake();
        run.action = 'Pensando';
        // Lista terminada pertence ao pedido anterior; a que ficou pela metade continua.
        if ([...run.tasks.values()].every(t => t.state === 'completed')) run.tasks = new Map();
        break;
      case 'SubagentStart':
        wake();
        run.action = 'Começando';
        break;
      case 'PreToolUse':
        wake();
        run.steps++;
        run.action = describe(ev.tool_name, ev.tool_input);
        if (ev.tool_name === 'AskUserQuestion') { run.status = 'waiting'; run.waiting = 'Tem uma pergunta para você'; }
        this.tasks(run, ev);
        break;
      case 'PostToolUse':
        wake();
        this.tasks(run, ev);
        if (EDIT_TOOLS.has(ev.tool_name)) {
          const f = ev.tool_input?.file_path || ev.tool_input?.notebook_path;
          if (f) run.files = [f, ...run.files.filter(x => x !== f)].slice(0, 50);
        }
        break;
      case 'PostToolUseFailure':
        wake();
        break;
      case 'PermissionRequest':
        run.status = 'waiting';
        run.waiting = ev.tool_name === 'AskUserQuestion' ? 'Tem uma pergunta para você' : ev.tool_name === 'ExitPlanMode' ? 'Tem um plano para você aprovar' : `Quer permissão: ${describe(ev.tool_name, ev.tool_input)}`;
        break;
      case 'Notification':
        if (ev.notification_type === 'permission_prompt' && ![this.main, ...this.runs.values()].some(r => r.status === 'waiting')) {
          this.main.status = 'waiting';
          this.main.waiting = 'Precisa da sua permissão';
        }
        break;
      case 'SubagentStop':
        run.status = 'done';
        run.waiting = '';
        run.endedAt = Date.now();
        run.last = ev.last_assistant_message || '';
        run.action = 'Terminou';
        break;
      case 'Stop': case 'StopFailure':
        run.status = ev.hook_event_name === 'Stop' ? 'done' : 'error';
        run.waiting = '';
        run.endedAt = Date.now();
        run.last = ev.last_assistant_message || '';
        run.action = run.status === 'done' ? 'Terminou' : 'Parou com erro';
        break;
      case 'SessionEnd':
        this.main.status = 'idle';
        break;
    }
    this.onChange();
  }

  tasks(run, ev) {
    const input = ev.tool_input || {};
    const after = ev.hook_event_name === 'PostToolUse';
    if (ev.tool_name === 'TodoWrite' && Array.isArray(input.todos)) {
      run.tasks = new Map(input.todos.map((t, i) => [String(i), { state: t.status, label: String(t.content || '') }]));
    } else if (ev.tool_name === 'mcp__zzz__tarefas' && !after) {
      const STATE = { pendente: 'pending', fazendo: 'in_progress', feita: 'completed' };
      if (Array.isArray(input.itens) && input.itens.length) run.tasks = new Map(input.itens.slice(0, 40).map((t, i) => [String(i), { state: STATE[t?.estado] || 'pending', label: String(t?.texto || '').slice(0, 200) }]));
      else if (input.avancar) {
        const all = [...run.tasks.values()], now = all.find(t => t.state === 'in_progress');
        if (now) now.state = 'completed';
        const next = all.find(t => t.state === 'pending');
        if (next) next.state = 'in_progress';
      }
    } else if (ev.tool_name === 'TaskCreate' && after) {
      const r = ev.tool_response;
      const id = r?.task?.id ?? r?.id ?? r?.taskId ?? /#(\w+)/.exec(typeof r === 'string' ? r : JSON.stringify(r || ''))?.[1];
      if (id != null) run.tasks.set(String(id), { state: 'pending', label: String(input.subject || '') });
    } else if (ev.tool_name === 'TaskUpdate' && after && input.taskId != null) {
      if (input.status === 'deleted') run.tasks.delete(String(input.taskId));
      else { const t = run.tasks.get(String(input.taskId)) || { state: 'pending', label: '' }; run.tasks.set(String(input.taskId), { state: input.status || t.state, label: input.subject || t.label }); }
    }
  }

  // Esc e Ctrl+C interrompem sem gerar evento; se alguém seguir trabalhando, o próximo evento o acorda.
  interrupted() {
    for (const r of [this.main, ...this.runs.values()]) {
      if (r.status === 'working' || r.status === 'waiting') {
        r.status = 'idle'; r.waiting = ''; r.action = 'Interrompido'; r.endedAt = Date.now();
      }
    }
    this.onChange();
  }

  // O usuário respondeu a um pedido de permissão direto no terminal.
  answered() {
    let hit = false;
    for (const r of [this.main, ...this.runs.values()]) {
      if (r.status === 'waiting') { r.status = 'working'; r.waiting = ''; hit = true; }
    }
    if (hit) this.onChange();
  }

  // Um pedido saiu da tela; quem esperava volta a trabalhar.
  released(id) {
    const r = id === 'main' ? this.main : this.runs.get(id);
    if (r?.status === 'waiting') { r.status = 'working'; r.waiting = ''; this.onChange(); }
  }

  waiting() { return [this.main, ...this.runs.values()].some(r => r.status === 'waiting'); }

  poll() {
    let changed = false;
    for (const r of [this.main, ...this.runs.values()]) if (r.tail?.poll()) changed = true;
    if (changed) this.onChange();
  }

  chat(type) {
    return [...this.runs.values()].filter(r => r.type === type).map(r => ({ id: r.id, status: r.status, startedAt: r.startedAt, items: r.tail?.feed || [] }));
  }

  // A conversa principal, para a aba Chat.
  talk() { return { items: this.main.tail?.feed || [], tasks: [...this.main.tasks.values()].filter(t => t.label) }; }

  snapshot() {
    const view = r => {
      const states = [...r.tasks.values()].map(t => t.state);
      const progress = states.length
        ? { done: states.filter(s => s === 'completed').length, total: states.length }
        : (r.tail?.progress || null);
      return {
        id: r.id, type: r.type, status: r.status, startedAt: r.startedAt, endedAt: r.endedAt, action: r.action,
        waiting: r.waiting, steps: r.steps, files: r.files, last: r.last.slice(0, 1500), progress,
        tokens: r.tail ? r.tail.tokens() : { fresh: 0, output: 0, cached: 0 },
      };
    };
    return { ready: this.ready, main: view(this.main), runs: [...this.runs.values()].map(view) };
  }
}

module.exports = { Tracker, TranscriptTail, EDIT_TOOLS, describe };
