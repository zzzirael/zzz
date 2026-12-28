// Ponte local entre o Claude Code e a IDE: recebe os eventos (hooks) e oferece as ferramentas da IDE (MCP).
// Só escuta em 127.0.0.1 e só aceita quem tem a chave sorteada a cada abertura do app.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HTTP_EVENTS = ['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest',
  'Notification', 'SubagentStart', 'SubagentStop', 'Stop', 'StopFailure', 'SessionEnd'];

// O que o Claude precisa saber sobre a casa onde está. Vai junto no começo de cada conversa.
const ABOUT = `You are running inside zzz, the user's own desktop IDE built around Claude Code. It is not VS Code: do not suggest VS Code commands, extensions or shortcuts.
How zzz works:
- It looks like a desktop. Apps open as windows: Arquivos (files), Editor, Claude (you: a Chat tab, a Detalhado tab with this terminal, and a message box), Agentes, Terminal, Alterações (review, accept or undo your edits, with before/after), GitHub (commit, pull, push, clone), Buscar (search text inside files, Ctrl+Shift+F; Ctrl+P opens a file by name), Rodar (runs the project, with a live preview for browser games; one click sends its errors to you).
- Each agent is a small Claude mascot in the scene. The user sees who is working, the current action, tokens and progress, and clicks a mascot to talk to it (sent to you as @agent-name).
- Permission requests, AskUserQuestion questions and plans appear as speech bubbles with buttons, so AskUserQuestion is comfortable for the user here.
- The user follows you in the Chat tab, which shows only your messages, a checklist and the current action with a timer. Tool calls and their output are folded away there. So for any request that takes more than one step, call tarefas before starting, with the whole plan in the user's language, and keep it true: avancar when a step ends, or send the list again when the plan changes. Finish it before your closing message. Use it instead of TodoWrite or TaskCreate. Between steps, tell the user in a sentence what worked and what comes next.
- The user picks the permission mode from a menu by the message box.
- When the user says the game or project failed to run, call saida_do_projeto to read what Rodar printed instead of asking them to paste it.
- An <ide> block in a message tells what the user has open or selected. Call contexto for a fresh view, and abrir to show a file to the user.
- When the user asks for a new agent, use criar_agente rather than writing the file by hand: it also picks the costume. Agents are normal .claude/agents/*.md files, so edit those files to change an existing one.
- You lead the agents. When a task clearly fits an existing agent's job, delegate it so the user can follow it live in that agent's chat window; run independent tasks in parallel. Do small things yourself. Messages starting with @agent-name come from that agent's chat: pass them on to it.
- The Pipeline window draws the project's pipelines as an assembly line and only displays them. A project can have internal ones, which you create with salvar_pipeline and run yourself, only when the user asks, reporting each stage with comecar_pipeline and marcar_etapa. The user can type /pipeline for this. When they ask for "a pipeline", they mean an internal one unless they mention GitHub.
- /btw opens a side panel where a separate copy of this conversation answers a quick question without interrupting you.
- Lines like "PROGRESSO: 2/5" written by you or an agent move the progress bar.`;
const JOBS = ['lider', 'design', 'codigo', 'arte', 'animacao', 'modelo', 'mapa', 'interface', 'efeitos', 'som', 'historia', 'inimigos', 'servidor', 'dados', 'loja', 'teste', 'desempenho', 'seguranca', 'pesquisa', 'traducao', 'divulgacao', 'lancamento'];

const TOOLS = [
  {
    name: 'tarefas',
    description: 'The checklist the user follows in the zzz chat. Send itens with the whole list to create or replace it (3 to 12 short steps, exactly one "fazendo"), or only avancar: true to finish the current step and start the next.',
    inputSchema: { type: 'object', properties: {
      itens: { type: 'array', items: { type: 'object', properties: { texto: { type: 'string', description: 'At most seven words, starting with a verb, in the user\'s language' }, estado: { type: 'string', enum: ['pendente', 'fazendo', 'feita'] } }, required: ['texto', 'estado'] } },
      avancar: { type: 'boolean' },
    } },
    annotations: { readOnlyHint: true },
    _meta: { 'anthropic/alwaysLoad': true },
  },
  {
    name: 'criar_agente',
    description: 'Create a project agent in zzz, with its mascot costume. The user approves it first.',
    inputSchema: { type: 'object', properties: {
      nome: { type: 'string', description: 'Short name, in the user\'s language' },
      faz: { type: 'string', description: 'What it does and when to use it. You read this to decide when to delegate.' },
      instrucoes: { type: 'string', description: 'How it should work: its system prompt' },
      profissao: { type: 'string', enum: JOBS, description: 'Costume that best fits the job' },
      modelo: { type: 'string', enum: ['opus', 'sonnet', 'haiku', 'fable'], description: 'Leave out to use the same model as the conversation' },
    }, required: ['nome', 'faz', 'instrucoes', 'profissao'] },
  },
  {
    name: 'contexto',
    description: 'What the user is looking at in the IDE right now: active file, cursor, selected text, open tabs, unsaved files and editor-reported problems.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'saida_do_projeto',
    description: 'Latest output and errors from the project the user ran with the Rodar app, and whether it is still running.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'ver_pipeline',
    description: 'The project\'s internal pipelines: their stages and how the last run went.',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'salvar_pipeline',
    description: 'Create or replace an internal pipeline of the project, drawn in the Pipeline window. Saves a file in .zzz/pipelines and runs nothing. The user approves it first.',
    inputSchema: { type: 'object', properties: {
      nome: { type: 'string', description: 'Pipeline name. Reusing a name replaces that pipeline.' },
      etapas: { type: 'array', items: { type: 'object', properties: {
        nome: { type: 'string', description: 'One to three words, in the user\'s language' },
        faz: { type: 'string', description: 'What the stage does, in a few plain words' },
        comando: { type: 'string', description: 'Shell command, when the stage is a command' },
        agente: { type: 'string', description: 'Project agent responsible for it, if any' },
        depois_de: { type: 'array', items: { type: 'string' }, description: 'Names of the stages that must pass first' },
      }, required: ['nome', 'faz'] } },
    }, required: ['nome', 'etapas'] },
  },
  {
    name: 'comecar_pipeline',
    description: 'Start recording a run of an internal pipeline and get its stages in order. It executes nothing: you run each stage and report it with marcar_etapa. Only when the user asked to run it.',
    inputSchema: { type: 'object', properties: { pipeline: { type: 'string', description: 'Name; optional if there is only one' }, motivo: { type: 'string', description: 'Short title for the history, such as what changed' } } },
  },
  {
    name: 'marcar_etapa',
    description: 'Update a stage in the current run so the user sees it live: "rodando" right before doing it, then "ok" or "quebrou" with its real output.',
    inputSchema: { type: 'object', properties: { pipeline: { type: 'string' }, etapa: { type: 'string' }, estado: { type: 'string', enum: ['rodando', 'ok', 'quebrou', 'pulou'] }, saida: { type: 'string', description: 'Relevant output. On failure, the full error.' } }, required: ['etapa', 'estado'] },
  },
  {
    name: 'abrir',
    description: 'Open a project file (code, image, audio or video) in the IDE so the user sees it, optionally at a line.',
    inputSchema: { type: 'object', properties: { path: { type: 'string' }, line: { type: 'integer' } }, required: ['path'] },
    annotations: { readOnlyHint: true },
  },
];

class Bridge {
  constructor({ dir, onEvent, promptContext, getContext, openFile, permission, newAgent, runOutput, onStatus, pipeline }) {
    Object.assign(this, { dir, onEvent, promptContext, getContext, openFile, permission, newAgent, runOutput, onStatus, pipeline });
    this.token = crypto.randomBytes(24).toString('hex');
  }

  start() {
    this.server = http.createServer((req, res) => this.route(req, res).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); }));
    return new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', () => { this.port = this.server.address().port; this.writeConfig(); resolve(); });
    });
  }

  stop() {
    this.server?.close();
    for (const f of [this.settingsFile, this.mcpFile, this.sideFile]) if (f) try { fs.unlinkSync(f); } catch {}
  }

  writeConfig() {
    const url = `http://127.0.0.1:${this.port}`;
    const auth = { Authorization: `Bearer ${this.token}` };
    const hook = { type: 'http', url: `${url}/hook`, timeout: 5, headers: auth };
    const hooks = Object.fromEntries(HTTP_EVENTS.map(e => [e, [{ hooks: [hook] }]]));
    // Este espera você clicar no balão. Se o app fechar ou o tempo acabar, a pergunta segue no terminal.
    hooks.PermissionRequest = [{ hooks: [{ ...hook, timeout: 3600 }] }];
    // SessionStart não aceita hook http; o curl já vem no Windows.
    hooks.SessionStart = [{ hooks: [{ type: 'command', command: 'curl.exe', timeout: 5,
      args: ['-s', '-m', '4', '-H', `Authorization: Bearer ${this.token}`, '-H', 'Content-Type: application/json', '--data-binary', '@-', `${url}/hook`] }] }];
    // É assim que o Claude Code conta quanto do plano já foi usado. O curl não imprime nada, então a linha fica vazia.
    const statusLine = { type: 'command', command: `curl.exe -s -m 4 -H "Authorization: Bearer ${this.token}" -H "Content-Type: application/json" --data-binary "@-" ${url}/estado` };
    fs.mkdirSync(this.dir, { recursive: true });
    this.settingsFile = path.join(this.dir, `claude-${process.pid}.json`);
    this.sideFile = path.join(this.dir, `lado-${process.pid}.json`);
    fs.writeFileSync(this.sideFile, JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ ...hook, url: `${url}/lado` }] }] } }, null, 1), { mode: 0o600 });
    this.mcpFile = path.join(this.dir, `mcp-${process.pid}.json`);
    // Estas só leem o que está no zzz, abrem uma aba ou anotam o andamento da pipeline, por isso não pedem permissão.
    // Criar agente e salvar pipeline mexem no projeto, então pedem.
    fs.writeFileSync(this.settingsFile, JSON.stringify({ hooks, statusLine, permissions: { allow: ['mcp__zzz__tarefas', 'mcp__zzz__contexto', 'mcp__zzz__abrir', 'mcp__zzz__saida_do_projeto', 'mcp__zzz__ver_pipeline', 'mcp__zzz__comecar_pipeline', 'mcp__zzz__marcar_etapa'] } }, null, 1), { mode: 0o600 });
    fs.writeFileSync(this.mcpFile, JSON.stringify({ mcpServers: { zzz: { type: 'http', url: `${url}/mcp`, headers: auth } } }, null, 1), { mode: 0o600 });
  }

  allowed(req) {
    const given = Buffer.from(String(req.headers.authorization || ''));
    const want = Buffer.from(`Bearer ${this.token}`);
    return !req.headers.origin && given.length === want.length && crypto.timingSafeEqual(given, want);
  }

  async route(req, res) {
    if (!this.allowed(req)) { res.writeHead(403); return res.end(); }
    if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { res.writeHead(400); return res.end(); }
    if (req.url === '/hook') return this.hook(body, res);
    if (req.url === '/estado') { try { this.onStatus(body); } catch (e) { console.error('estado', e); } res.writeHead(200); return res.end(); }
    // A pergunta rápida só responde: qualquer ação dela é recusada aqui.
    if (req.url === '/lado') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'Tools are switched off for side questions. Answer with what you already know.' } })); }
    if (req.url === '/mcp') return this.mcp(body, res);
    res.writeHead(404); res.end();
  }

  async hook(ev, res) {
    let out = '';
    try {
      this.onEvent(ev);
      if (ev.hook_event_name === 'UserPromptSubmit') {
        const text = this.promptContext(ev.session_id);
        if (text) out = JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text } });
      }
      if (ev.hook_event_name === 'PermissionRequest') {
        const held = this.permission(ev);
        if (held) {
          res.on('close', () => { if (!res.writableEnded) held.cancel(); });
          const decision = await held.answer;
          if (res.destroyed) return;
          if (decision) out = JSON.stringify(decision);
        }
      }
    } catch (e) { console.error('hook', e); }
    // Um erro aqui nunca pode atrapalhar o Claude.
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(out);
  }

  async mcp(msg, res) {
    if (msg.id === undefined) { res.writeHead(202); return res.end(); }
    const reply = body => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...body }));
    };
    const text = (t, isError = false) => reply({ result: { content: [{ type: 'text', text: t }], isError } });
    switch (msg.method) {
      case 'initialize':
        return reply({ result: { protocolVersion: msg.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'zzz', version: '0.1.0' }, instructions: ABOUT } });
      case 'ping': return reply({ result: {} });
      case 'tools/list': return reply({ result: { tools: TOOLS } });
      case 'tools/call': {
        const { name, arguments: args = {} } = msg.params || {};
        try {
          // Quem lê a lista é o rastreador, pelo aviso que chega antes de cada ação.
          if (name === 'tarefas') return text('ok');
          if (name === 'contexto') return text(JSON.stringify(await this.getContext()));
          if (name === 'saida_do_projeto') return text(this.runOutput());
          if (name === 'abrir') { await this.openFile(String(args.path || ''), args.line); return text('ok'); }
          if (['ver_pipeline', 'salvar_pipeline', 'comecar_pipeline', 'marcar_etapa'].includes(name)) return text(this.pipeline(name, args));
          if (name === 'criar_agente') return text(this.newAgent({ ...args, profissao: JOBS.includes(args.profissao) ? args.profissao : '' }));
        } catch (e) { return text(e.message, true); }
        return reply({ error: { code: -32602, message: 'Unknown tool' } });
      }
      default: return reply({ error: { code: -32601, message: 'Method not found' } });
    }
  }
}

module.exports = { ABOUT, JOBS, Bridge, HTTP_EVENTS };
