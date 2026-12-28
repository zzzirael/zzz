const { contextBridge, ipcRenderer } = require('electron');

const CALLS = ['project:recent', 'project:pick', 'project:open', 'project:current', 'fs:list', 'fs:all', 'fs:read', 'fs:stat', 'fs:write', 'fs:create',
  'fs:rename', 'fs:trash', 'fs:reveal', 'changes:list', 'changes:get', 'changes:accept', 'changes:undo', 'agents:list', 'agents:create',
  'agents:sprite', 'agents:chat', 'term:start', 'term:kill', 'perm:list', 'perm:answer', 'perm:terminal', 'perm:preview', 'claude:paste', 'claude:enter', 'editor:share', 'git:status', 'git:diff', 'git:init', 'git:commit', 'git:identity', 'git:remote', 'git:clone', 'git:fetch',
  'fs:search', 'run:options', 'run:start', 'run:stop', 'run:external', 'limits:get', 'alerts:get', 'alerts:set', 'gh:account', 'gh:login', 'gh:cancel', 'gh:logout', 'gh:repos', 'gh:repo', 'gh:publish', 'gh:open', 'pipeline:get', 'pipeline:jobs', 'lado:ask', 'claude:chat', 'lado:stop'];
const SENDS = ['term:write', 'term:resize', 'editor:state'];
const EVENTS = ['state', 'permissions', 'fs:changed', 'term:data', 'term:exit', 'edited', 'open', 'agent-made', 'run:url', 'run:console', 'limits', 'show-agent', 'pipeline', 'lado'];

contextBridge.exposeInMainWorld('zzz', {
  call: async (ch, ...a) => {
    if (!CALLS.includes(ch)) throw new Error(`Chamada desconhecida: ${ch}`);
    const r = await ipcRenderer.invoke(ch, ...a);
    if (r.error) throw new Error(r.error);
    return r.ok;
  },
  send: (ch, ...a) => { if (SENDS.includes(ch)) ipcRenderer.send(ch, ...a); },
  on: (ch, fn) => { if (EVENTS.includes(ch)) ipcRenderer.on(ch, (_, ...a) => fn(...a)); },
});
