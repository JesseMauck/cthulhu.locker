// Compiles (without running) every inline script in the two pages, and the Node entry points.
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PAGES = ['app/index.html', 'site/index.html'];
// Node entry points, and the app's own ES modules (package.json sets "type": "module", so --check parses them as such).
const NODE_FILES = ['server/index.js', 'web.js', ...readdirSync(ROOT + 'app').filter((f) => f.endsWith('.js')).map((f) => 'app/' + f)];
let failed = false;
const fail = (msg) => { failed = true; console.error('FAIL ' + msg); };

for (const page of PAGES) {
  const html = readFileSync(ROOT + page, 'utf8');
  let count = 0;
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const [, attrs, code] = m;
    if (/\bsrc\s*=/i.test(attrs)) continue;
    const type = attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i)?.[1];
    if (type && type !== 'text/javascript' && type !== 'module') { fail(`${page}: this check does not support type="${type}"; extend ci/syntax.mjs`); continue; }
    count++;
    const bodyStart = m.index + m[0].indexOf('>') + 1;
    const lineOffset = html.slice(0, bodyStart).split('\n').length - 1;
    if (type === 'module') {
      // vm.Script cannot parse import/export; pad with blank lines so errors show the page's line numbers.
      try { execFileSync(process.execPath, ['--input-type=module', '--check', '-'], { input: '\n'.repeat(lineOffset) + code, stdio: 'pipe' }); }
      catch (e) { fail(`${page}\n${e.stderr}`); }
      continue;
    }
    try { new vm.Script(code, { filename: page, lineOffset }); }
    catch (e) { fail(e.stack.split('\n    at ')[0]); }
  }
  if (!count) fail(`${page}: no inline scripts found`);
  else console.log(`checked ${page}: ${count} inline script(s)`);
}

for (const file of NODE_FILES) {
  try { execFileSync(process.execPath, ['--check', ROOT + file], { stdio: 'pipe' }); console.log(`checked ${file}`); }
  catch (e) { fail(`${file}\n${e.stderr}`); }
}
process.exit(failed ? 1 : 0);
