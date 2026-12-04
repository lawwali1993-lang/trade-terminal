// Runs every test file; exits 1 if any check fails.
import { execFileSync } from 'child_process';
import path from 'path';
const dir = path.dirname(new URL(import.meta.url).pathname);
const files = ['compiler', 'broker', 'engine', 'report', 'crosscheck', 'indicators', 'terminal'];
let failed = 0, passed = 0;
for (const f of files) {
  let out = '', ok = true;
  const t0 = Date.now();
  try { out = execFileSync(process.execPath, [path.join(dir, f + '.test.mjs')], { maxBuffer: 1 << 26 }).toString(); } catch (e) { ok = false; out = (e.stdout || '').toString() + (e.stderr || '').toString(); }
  const fails = out.split('\n').filter((l) => l.startsWith('FAIL'));
  const oks = out.split('\n').filter((l) => l.startsWith('ok')).length;
  passed += oks;
  if (!ok || fails.length) { failed++; console.log(`FAIL ${f} (${oks} ok, ${fails.length} failed)\n${out}`); }
  else console.log(`PASS ${f.padEnd(11)} ${String(oks).padStart(3)} checks  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
console.log(`\n${passed} checks passed${failed ? `, ${failed} file(s) FAILED` : ''}`);
process.exit(failed ? 1 : 0);
