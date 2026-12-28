// Pedidos de permissão que esperam um clique seu no balão.
// Só a tela responde aqui: o Claude e os agentes não têm como aprovar a si mesmos por este caminho.
const { describe } = require('./tracker');

// Do que o Claude Code sugere, só oferecemos o que dá para explicar numa frase, e só para esta conversa.
function sessionOption(suggestions) {
  for (const s of Array.isArray(suggestions) ? suggestions : []) {
    if (s?.type === 'setMode' && s.mode === 'acceptEdits') return { label: 'Aceitar todas as edições nesta conversa', update: { type: 'setMode', mode: 'acceptEdits', destination: 'session' } };
    if (s?.type === 'addRules' && s.behavior === 'allow' && s.rules?.length) {
      const names = s.rules.map(r => (r.ruleContent ? `${r.toolName}(${r.ruleContent})` : `${r.toolName} (qualquer uso)`));
      return { label: `Sempre permitir nesta conversa: ${names.join(', ')}`, update: { type: 'addRules', rules: s.rules, behavior: 'allow', destination: 'session' } };
    }
  }
  return null;
}

const validQuestions = q => Array.isArray(q) && q.length > 0 && q.every(x => typeof x?.question === 'string' && Array.isArray(x.options) && x.options.every(o => typeof o?.label === 'string'));

class Permissions {
  constructor(onChange) {
    this.onChange = onChange;
    this.items = new Map();
    this.next = 1;
  }

  // Devolve uma promessa com a decisão, ou null quando quem deve perguntar é o terminal.
  ask(ev, extra = {}) {
    // Uma pergunta num formato que não conhecemos fica com o terminal, que sabe mostrar.
    if (ev.tool_name === 'AskUserQuestion' && !validQuestions(ev.tool_input?.questions)) return null;
    const id = this.next++;
    const option = sessionOption(ev.permission_suggestions);
    return { id, answer: new Promise(resolve => {
      this.items.set(id, { id, agent: ev.agent_id || 'main', by: ev.agent_id ? ev.agent_type || 'agente' : 'main', tool: ev.tool_name, input: ev.tool_input || {}, title: describe(ev.tool_name, ev.tool_input), option, ...extra, resolve });
      this.onChange();
    }) };
  }

  finish(id, output) {
    const item = this.items.get(id);
    if (!item) return null;
    this.items.delete(id);
    item.resolve(output);
    this.onChange();
    return item;
  }

  answer(id, choice, reason = '') {
    const item = this.items.get(id);
    if (!item) throw new Error('Esse pedido já foi respondido.');
    let decision;
    if (item.tool === 'AskUserQuestion' && choice !== 'deny') {
      const given = choice === 'answers' && reason && typeof reason === 'object' ? reason : {};
      const answers = {};
      for (const { question } of item.input.questions) {
        const text = typeof given[question] === 'string' ? given[question].trim() : '';
        if (!text) throw new Error('Falta responder uma das perguntas.');
        answers[question] = text;
      }
      decision = { behavior: 'allow', updatedInput: { ...item.input, answers } };
    } else if (item.tool === 'ExitPlanMode' && (choice === 'allow' || choice === 'edits')) {
      // Aprovar um plano nunca liga mais liberdade do que o botão diz.
      decision = { behavior: 'allow', updatedInput: item.input, updatedPermissions: [{ type: 'setMode', mode: choice === 'edits' ? 'acceptEdits' : 'default', destination: 'session' }] };
    } else if (choice === 'allow') decision = { behavior: 'allow' };
    else if (choice === 'session' && item.option) decision = { behavior: 'allow', updatedPermissions: [item.option.update] };
    else if (choice === 'deny') decision = { behavior: 'deny', message: String(reason).trim() ? `The user declined this and said: ${String(reason).trim()}` : 'The user declined this action. Do not retry it; ask what they want instead.' };
    else throw new Error('Resposta desconhecida.');
    return this.finish(id, { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } });
  }

  // O pedido deixou de valer (respondido no terminal, interrompido ou encerrado): some da tela sem decidir nada.
  drop(filter = () => true) { for (const i of [...this.items.values()]) if (filter(i)) this.finish(i.id, null); }

  has(agent) { return [...this.items.values()].some(i => i.agent === agent); }

  list() { return [...this.items.values()].map(({ resolve, option, ...i }) => ({ ...i, option: option?.label || '' })); }
}

function preview(before, tool, input) {
  if (tool === 'Write') return String(input.content ?? '');
  const edits = tool === 'MultiEdit' ? input.edits || [] : [input];
  return edits.reduce((text, e) => {
    const from = String(e.old_string ?? '').replace(/\r\n/g, '\n'), to = String(e.new_string ?? '').replace(/\r\n/g, '\n');
    if (!from) return to;
    if (!text.includes(from)) throw new Error('O trecho que o agente quer trocar não está mais no arquivo.');
    return e.replace_all ? text.split(from).join(to) : text.replace(from, () => to);
  }, before);
}

module.exports = { preview, Permissions, sessionOption };
