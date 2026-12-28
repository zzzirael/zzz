// Pergunta rápida (/btw): uma cópia da conversa responde ao lado, sem parar nem entrar na principal.
// A cópia não é salva e não age: toda ferramenta que ela tentar usar é recusada pela ponte.
const { spawn, execFile } = require('child_process');

const RULES = `This is a quick side question from the user, shown in a side panel next to the conversation above. You are a separate copy of that conversation. The original carries on by itself, so do not continue its work and do not say you will do anything.
Answer directly and briefly, in the user's language. Tools are switched off here. If answering needs reading files or running something, say so and suggest asking in the main conversation.`;

const prompt = (question, history) => [RULES,
  ...(history.length ? ['Earlier in this side panel:', ...history.map(x => `User: ${x.question}\nYou: ${x.answer}`)] : []), `Side question: ${question}`].join('\n\n');

class Side {
  constructor(send) { this.send = send; this.job = null; }

  ask({ id, question, history }, { file, args, cwd, env }) {
    question = String(question || '').trim().slice(0, 20000);
    if (!question) throw new Error('Escreva a pergunta.');
    if (this.job) throw new Error('Espere a resposta anterior, ou pare ela.');
    const past = (Array.isArray(history) ? history : []).slice(-10).map(x => ({ question: String(x?.question || ''), answer: String(x?.answer || '') }));
    const p = spawn(file, ['-p', ...args, '--no-session-persistence', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-mode', 'dontAsk'], { cwd, env, windowsHide: true });
    const job = this.job = { id, p, text: '', done: false };
    let rest = '', err = '';
    const end = error => {
      if (job.done) return;
      job.done = true; clearTimeout(job.timer);
      if (this.job === job) this.job = null;
      this.send({ id, text: job.text, done: true, error: error || '' });
    };
    job.end = end;
    job.timer = setTimeout(() => { this.kill(job); end('Demorou demais. Tente de novo.'); }, 5 * 60000);
    const line = l => {
      let m; try { m = JSON.parse(l); } catch { return; }
      const e = m.event;
      if (m.type === 'stream_event' && e?.type === 'content_block_delta' && e.delta?.type === 'text_delta') { job.text += e.delta.text; this.send({ id, text: job.text }); }
      // Depois de uma ação recusada ela recomeça a resposta; o rascunho anterior não interessa.
      if (m.type === 'stream_event' && e?.type === 'content_block_start' && e.content_block?.type === 'tool_use') job.text = '';
      if (m.type === 'result') { if (typeof m.result === 'string' && m.result && !m.is_error) job.text = m.result; end(m.is_error ? String(m.result || 'O Claude não conseguiu responder.') : job.text ? '' : 'O Claude não respondeu. Tente de novo.'); }
    };
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', d => { rest += d; const parts = rest.split('\n'); rest = parts.pop(); if (!job.done) parts.forEach(line); });
    p.stderr.on('data', d => { err = (err + d).slice(-2000); });
    p.stdin.on('error', () => {});
    p.on('error', e => end(e.message));
    p.on('close', () => { if (rest && !job.done) line(rest); end(err.trim().split('\n')[0] || 'O Claude fechou antes de responder.'); });
    p.stdin.end(prompt(question, past));
  }

  kill(job) { if (job.p.pid) execFile('taskkill', ['/PID', String(job.p.pid), '/T', '/F'], { windowsHide: true }, () => {}); }
  stop() { const job = this.job; if (!job) return; this.kill(job); job.end('Parada.'); }
}

module.exports = { Side, prompt };
