// Conta do GitHub. O login é o oficial do Git para Windows: quem guarda a autorização é o próprio Windows.
// O zzz pede essa autorização na hora de usar, não grava em lugar nenhum e não a passa para a tela.
const { spawn, execFile } = require('child_process');

const API = 'https://api.github.com';

// Endereço do remoto -> { owner, name }, só para o github.com.
function parseRemote(url) {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(String(url || '').trim());
  return m && { owner: m[1], name: m[2], full: `${m[1]}/${m[2]}` };
}
const repoName = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);

const view = r => ({ full: r.full_name, name: r.name, owner: r.owner?.login, private: !!r.private, about: r.description || '', url: r.html_url, clone: r.clone_url, pushed: r.pushed_at, lang: r.language || '', fork: !!r.fork, stars: r.stargazers_count || 0, branch: r.default_branch });

class GitHub {
  // fake: endereço local que imita o GitHub nos testes. Nesse caso nenhuma autorização real é lida.
  constructor({ findGit, env, fake }) {
    Object.assign(this, { findGit, env, fake: /^http:\/\/127\.0\.0\.1:\d+$/.test(fake || '') ? fake : null });
    this.me = null; this.token = null; this.login = null;
  }

  git(args, { input, timeout = 20000, silent = true, both = false } = {}) {
    const bin = this.findGit();
    if (!bin) return Promise.reject(new Error('O Git não está instalado.'));
    const env = { ...this.env(), GIT_TERMINAL_PROMPT: '0', ...(silent ? { GCM_INTERACTIVE: 'never' } : {}) };
    return new Promise((ok, fail) => {
      const p = execFile(bin, args, { env, windowsHide: true, timeout }, (e, out, err) => (e ? fail(new Error(String(err || e.message).trim())) : ok(both ? `${out}\n${err}` : out)));
      p.stdin.end(input || '');
    });
  }

  async accounts() {
    if (this.fake) return (await (await fetch(`${this.fake}/_contas`)).json());
    const out = await this.git(['credential-manager', 'github', 'list', '--no-ui'], { both: true }); // a lista sai em stderr
    return out.split(/\r?\n/).map(l => l.trim()).filter(l => /^[\w-]+$/.test(l));
  }

  async auth() {
    if (this.token) return this.token;
    const [login] = await this.accounts();
    if (!login) return null;
    if (this.fake) return (this.token = 'falso');
    const out = await this.git(['credential', 'fill'], { input: `protocol=https\nhost=github.com\nusername=${login}\n\n` });
    this.token = /^password=(.+)$/m.exec(out)?.[1].trim() || null;
    return this.token;
  }

  async api(p, { method = 'GET', body } = {}) {
    const token = await this.auth();
    if (!token) throw new Error('Entre na sua conta do GitHub primeiro.');
    let r;
    try {
      r = await fetch((this.fake || API) + p, { method, signal: AbortSignal.timeout(20000), body: body && JSON.stringify(body),
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'zzz' } });
    } catch { throw new Error('Não consegui falar com o GitHub. Confira a internet.'); }
    if (r.status === 401) { this.forget(); throw new Error('O acesso ao GitHub venceu. Entre de novo.'); }
    const data = await r.json().catch(() => null);
    if (!r.ok) {
      const e = new Error(r.status === 404 ? 'O GitHub não achou esse repositório, ou sua conta não tem acesso a ele.'
        : /name already exists/i.test(JSON.stringify(data)) ? 'Você já tem um repositório com esse nome.' : `O GitHub recusou: ${data?.message || r.status}`);
      e.status = r.status; throw e;
    }
    return data;
  }

  forget() { this.me = null; this.token = null; }

  async account() {
    if (this.me) return this.me;
    if (!(await this.auth())) return null;
    const u = await this.api('/user');
    // A tela não carrega nada da internet; a foto vai pronta.
    let avatar = '';
    try {
      const url = new URL(u.avatar_url);
      if (url.protocol === 'https:' && url.hostname.endsWith('.githubusercontent.com')) {
        url.searchParams.set('s', '80');
        const r = await fetch(url, { signal: AbortSignal.timeout(8000) }), type = r.headers.get('content-type') || '';
        if (r.ok && /^image\/(png|jpeg|gif|webp)$/.test(type)) avatar = `data:${type};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`;
      }
    } catch {}
    return (this.me = { login: u.login, name: u.name || u.login, avatar, url: u.html_url, email: `${u.id}+${u.login}@users.noreply.github.com` });
  }

  // Abre o navegador na página do GitHub e espera você autorizar.
  async signIn() {
    this.cancel();
    this.forget();
    if (this.fake) await fetch(`${this.fake}/_entrar`, { method: 'POST' });
    else {
      const bin = this.findGit();
      if (!bin) throw new Error('O Git não está instalado.');
      await new Promise((ok, fail) => {
        const p = this.login = spawn(bin, ['credential-manager', 'github', 'login', '--browser'], { env: this.env(), windowsHide: true });
        let err = '';
        p.stderr.on('data', d => { err += d; });
        const timer = setTimeout(() => this.cancel(), 5 * 60000);
        p.on('error', fail);
        p.on('exit', code => {
          clearTimeout(timer);
          const cancelled = this.login !== p;
          if (!cancelled) this.login = null;
          if (code === 0 && !cancelled) ok(); else fail(new Error(cancelled ? 'Login cancelado.' : `O login não terminou. ${err.trim().split('\n')[0] || ''}`.trim()));
        });
      });
    }
    const me = await this.account();
    if (!me) throw new Error('O navegador autorizou, mas o Git não devolveu a conta. Tente entrar de novo.');
    return me;
  }

  cancel() {
    const p = this.login;
    this.login = null;
    if (p?.pid) execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {});
  }

  async signOut() {
    const names = await this.accounts();
    this.forget();
    if (this.fake) return void await fetch(`${this.fake}/_sair`, { method: 'POST' });
    if (names[0]) await this.git(['credential-manager', 'github', 'logout', names[0], '--no-ui']);
  }

  async repos() {
    const out = [];
    for (let page = 1; page <= 10; page++) {
      const list = await this.api(`/user/repos?per_page=100&sort=pushed&page=${page}`);
      out.push(...list.map(view));
      if (list.length < 100) break;
    }
    return out;
  }

  async repo(url) { const r = parseRemote(url); return r && view(await this.api(`/repos/${r.owner}/${r.name}`)); }

  async create({ name, about, priv }) {
    const clean = repoName(name);
    if (!clean) throw new Error('Escolha um nome para o repositório.');
    return view(await this.api('/user/repos', { method: 'POST', body: { name: clean, description: String(about || '').slice(0, 300), private: priv !== false } }));
  }
}

module.exports = { GitHub, parseRemote, repoName };
