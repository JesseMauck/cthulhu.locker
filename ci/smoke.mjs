// Starts web.js, loads / and /app/ in headless Chrome and fails on page errors.
// No dependencies: talks to Chrome over the DevTools protocol (needs Node 22+ for WebSocket).
// Env: CHROME (binary, default google-chrome), SHOTS (folder to write screenshots to).
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = process.env.PORT || '8099';
const BASE = `http://localhost:${PORT}`;
const PAGES = [
  { name: 'site', path: '/', banner: 'shown in the product are sample data' },
  { name: 'app', path: '/app/', banner: 'notional ships and sample data' },
];
const SETTLE_MS = 8000; // time for deferred work (3D engine, first render) to throw
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Resolves with the first match of `re` in the child's output; rejects if it exits or stalls.
function waitForOutput(child, re, what) {
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`${what} did not start in 30s\n${out}`)), 30000);
    const onData = (d) => { out += d; const m = out.match(re); if (m) { clearTimeout(timer); resolve(m); } };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`${what} exited (${code})\n${out}`)); });
  });
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('Cannot connect to Chrome')); });
  const pending = new Map(), listeners = [];
  let id = 0;
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (!msg.id) { listeners.forEach((l) => l(msg)); return; }
    const p = pending.get(msg.id); pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
  };
  ws.onclose = () => { for (const p of pending.values()) p.reject(new Error('Chrome closed the connection')); };
  return {
    on: (l) => listeners.push(l),
    send: (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    }),
  };
}

async function checkPage(cdp, page) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => cdp.send(method, params, sessionId);
  const errors = [], warnings = [], urls = new Map();
  let loaded; const load = new Promise((r) => { loaded = r; });
  cdp.on(({ method, params: p, sessionId: s }) => {
    if (s !== sessionId) return;
    if (method === 'Page.loadEventFired') loaded(true);
    if (method === 'Runtime.exceptionThrown') errors.push('uncaught: ' + (p.exceptionDetails.exception?.description || p.exceptionDetails.text));
    // Caught-and-logged Error objects (e.g. the twin failing to build) are real breakage too.
    if (method === 'Runtime.consoleAPICalled' && p.type === 'error') {
      const text = 'console.error: ' + p.args.map((a) => a.description || a.value).join(' ');
      (p.args.some((a) => a.subtype === 'error') ? errors : warnings).push(text);
    }
    if (method === 'Network.requestWillBeSent') urls.set(p.requestId, p.request.url);
    if (method === 'Network.responseReceived' && p.response.status >= 400) resource(p.response.url, `HTTP ${p.response.status}`);
    if (method === 'Network.loadingFailed' && !p.canceled) resource(urls.get(p.requestId) || '', p.errorText);
  });
  // Our own files must load; a third-party outage is reported but does not fail the build.
  function resource(url, why) {
    if (url === BASE + '/favicon.ico') return; // browser default request, the pages do not declare one
    (url.startsWith(BASE) ? errors : warnings).push(`${why}: ${url}`);
  }

  for (const d of ['Page', 'Runtime', 'Network']) await send(d + '.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const nav = await send('Page.navigate', { url: BASE + page.path });
  if (nav.errorText) errors.push('navigation: ' + nav.errorText);
  if (!(await Promise.race([load, sleep(30000)]))) errors.push('load event did not fire in 30s');
  await sleep(SETTLE_MS);
  const { result } = await send('Runtime.evaluate', { expression: 'document.body.innerText', returnByValue: true });
  if (!String(result.value).toLowerCase().includes(page.banner)) errors.push(`the "${page.banner}" notice is missing`);
  if (process.env.SHOTS) {
    mkdirSync(process.env.SHOTS, { recursive: true });
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(process.env.SHOTS, page.name + '.png'), Buffer.from(data, 'base64'));
  }
  await cdp.send('Target.closeTarget', { targetId });

  warnings.forEach((w) => console.warn(`  warn ${w}`));
  errors.forEach((e) => console.error(`  FAIL ${e}`));
  console.log(`${errors.length ? 'FAIL' : 'ok'} ${page.path}`);
  return errors.length === 0;
}

const profile = mkdtempSync(join(tmpdir(), 'smoke-'));
const children = [];
let ok = false;
try {
  const web = spawn(process.execPath, [join(ROOT, 'web.js')], { env: { ...process.env, PORT } });
  children.push(web);
  await waitForOutput(web, /web on/, 'web.js');
  const chrome = spawn(process.env.CHROME || 'google-chrome', [
    '--headless=new', '--no-sandbox', '--no-first-run', '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader', // software WebGL, so the 3D twin builds without a GPU
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ]);
  children.push(chrome);
  const cdp = await connect((await waitForOutput(chrome, /DevTools listening on (ws:\S+)/, 'Chrome'))[1]);
  ok = true;
  for (const page of PAGES) ok = (await checkPage(cdp, page)) && ok;
} catch (e) {
  ok = false;
  console.error('FAIL', e);
} finally {
  await Promise.all(children.map((c) => {
    if (c.exitCode !== null || !c.pid) return null;
    const gone = once(c, 'exit'); c.kill(); return gone;
  }));
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp folder, the OS will clean it */ }
}
process.exit(ok ? 0 : 1);
