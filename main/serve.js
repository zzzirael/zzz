// Entrega a interface e as mídias do projeto para a janela.
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

const TYPES = {
  html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', ttf: 'font/ttf', woff2: 'font/woff2', svg: 'image/svg+xml',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac', weba: 'audio/webm',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime', mkv: 'video/x-matroska',
};
const PUBLIC = ['renderer/', 'node_modules/monaco-editor/min/', 'node_modules/@xterm/'];

function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (!m[1] && !m[2])) return null;
  let start, end;
  if (!m[1]) { start = Math.max(0, size - Number(m[2])); end = size - 1; }
  else { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
  return start > end || start >= size ? { bad: true } : { start, end };
}

async function serve(req, appRoot, safe) {
  try {
    const url = new URL(req.url);
    let file;
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    if (url.pathname === '/__midia') {
      file = safe(url.searchParams.get('p'));
      headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
    } else {
      const name = path.posix.normalize(decodeURIComponent(url.pathname)).replace(/^\/+/, '');
      if (!PUBLIC.some(p => name.startsWith(p))) return new Response('', { status: 404 });
      file = path.join(appRoot, name);
    }
    const { size } = await fs.promises.stat(file);
    headers['Content-Type'] = TYPES[path.extname(file).slice(1).toLowerCase()] || 'application/octet-stream';
    headers['Accept-Ranges'] = 'bytes';
    // Sem isso não dá para pular para o meio de um vídeo.
    const range = parseRange(req.headers.get('range'), size);
    if (range?.bad) return new Response('', { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    const { start, end } = range || { start: 0, end: size - 1 };
    headers['Content-Length'] = String(size ? end - start + 1 : 0);
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    const body = size ? Readable.toWeb(fs.createReadStream(file, { start, end })) : '';
    return new Response(body, { status: range ? 206 : 200, headers });
  } catch { return new Response('', { status: 404 }); }
}

module.exports = { serve, parseRange, TYPES };
