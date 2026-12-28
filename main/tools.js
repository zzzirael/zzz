const fs = require('fs');
const path = require('path');
const os = require('os');

const home = os.homedir();
const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');

function onPath(name, env = process.env) {
  for (const dir of (env.PATH || env.Path || '').split(';')) {
    if (!dir) continue;
    const f = path.join(dir.replace(/"/g, ''), name);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

// O PATH do app pode ser mais velho que a instalação, por isso também olhamos os lugares de costume.
function findClaude(env) {
  if (process.env.ZZZ_CLAUDE) return process.env.ZZZ_CLAUDE;
  const found = onPath('claude.exe', env);
  if (found) return found;
  const winget = path.join(local, 'Microsoft', 'WinGet');
  const fixed = [path.join(home, '.local', 'bin', 'claude.exe'), path.join(winget, 'Links', 'claude.exe')];
  try {
    for (const d of fs.readdirSync(path.join(winget, 'Packages'))) if (d.startsWith('Anthropic.ClaudeCode_')) fixed.push(path.join(winget, 'Packages', d, 'claude.exe'));
  } catch {}
  return fixed.find(f => fs.existsSync(f)) || null;
}

function findGit() {
  return onPath('git.exe') || [
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'cmd', 'git.exe'),
    path.join(local, 'Programs', 'Git', 'cmd', 'git.exe'),
  ].find(f => fs.existsSync(f)) || null;
}

function cleanEnv(src) {
  const env = { ...src };
  // Aberto de dentro de outra sessão do Claude, o app não pode herdar a identidade dela.
  if (env.CLAUDECODE) for (const k of Object.keys(env)) if (/^(CLAUDECODE$|CLAUDE_CODE_|CLAUDE_AGENT_)/.test(k)) delete env[k];
  for (const k of Object.keys(env)) if (/^(ZZZ_|ELECTRON_)/.test(k)) delete env[k];
  const git = findGit();
  const key = Object.keys(env).find(k => k.toLowerCase() === 'path') || 'Path';
  if (git && !onPath('git.exe', { PATH: env[key] })) env[key] = `${env[key]};${path.dirname(git)}`;
  env.COLORTERM = 'truecolor';
  return env;
}

module.exports = { findClaude, findGit, cleanEnv, onPath };
