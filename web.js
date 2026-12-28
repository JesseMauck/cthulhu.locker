// Static host for cthulhu.locker: the website at / and the app at /app/.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname, sep } from 'node:path';

const ROOT = new URL('.', import.meta.url).pathname;
const MOUNTS = [['/app', join(ROOT, 'app')], ['', join(ROOT, 'site')]];
const TYPES = { '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.ico': 'image/x-icon', '.txt': 'text/plain', '.glb': 'model/gltf-binary' };
const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'X-Frame-Options': 'SAMEORIGIN',
};

async function resolve(urlPath) {
  for (const [prefix, dir] of MOUNTS) {
    if (prefix && !(urlPath === prefix || urlPath.startsWith(prefix + '/'))) continue;
    let rel = decodeURIComponent(urlPath.slice(prefix.length)) || '/';
    const file = normalize(join(dir, rel));
    if (file !== dir && !file.startsWith(dir + sep)) return null; // no path traversal
    try {
      const s = await stat(file);
      if (s.isDirectory()) return { file: join(file, 'index.html'), redirect: !urlPath.endsWith('/') ? urlPath + '/' : null };
      return { file };
    } catch { return prefix ? null : null; }
  }
  return null;
}

http.createServer(async (req, res) => {
  try {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, HEADERS).end(); return; }
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain', ...HEADERS }).end('ok'); return; }
    const r = await resolve(path);
    if (r?.redirect) { res.writeHead(301, { Location: r.redirect, ...HEADERS }).end(); return; }
    if (!r) { res.writeHead(404, { 'Content-Type': 'text/plain', ...HEADERS }).end('Not found'); return; }
    const body = await readFile(r.file);
    const ext = extname(r.file);
    res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=604800', ...HEADERS });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain', ...HEADERS }).end('Not found');
  }
}).listen(process.env.PORT || 8080, () => console.log('cthulhu.locker web on', process.env.PORT || 8080));
