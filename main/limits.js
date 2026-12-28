// Uso do plano, do jeito que o Claude Code informa. Nada é estimado: sem informação, não há número.
const NAMES = ['five_hour', 'seven_day'];

function readLimits(body, old = { windows: {} }) {
  const windows = {};
  for (const k of NAMES) {
    const w = body?.rate_limits?.[k];
    if (Number.isFinite(w?.used_percentage)) windows[k] = { used: Math.max(0, w.used_percentage), resets: Number.isFinite(w.resets_at) ? w.resets_at * 1000 : null };
  }
  const full = body?.context_window?.used_percentage;
  const context = !body?.context_window ? old.context ?? null : Number.isFinite(full) ? Math.min(100, Math.max(0, full)) : null;
  if (!Object.keys(windows).length && context === (old.context ?? null)) return null;
  return Object.keys(windows).length ? { windows: { ...old.windows, ...windows }, at: Date.now(), context } : { ...old, context };
}

// Uma janela cujo horário já passou zerou, mas só a próxima resposta diz o novo valor.
function current(l, now = Date.now()) {
  const windows = Object.fromEntries(Object.entries(l.windows || {}).map(([k, w]) => [k, w.resets && w.resets <= now ? { used: 0, resets: null, renewed: true } : w]));
  return { windows, at: l.at || null, context: l.context ?? null };
}

module.exports = { readLimits, current };
