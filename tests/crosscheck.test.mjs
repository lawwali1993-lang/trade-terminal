// Trade-by-trade cross-check of the JS tester against an independent Python implementation
// of the same EA and the same MT5 "1 minute OHLC" rules (tests/crosscheck/ma_cross.py).
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { loadGold, D, backtest } from './data-helper.mjs';
import { check } from './helpers.mjs';

const dir = path.dirname(new URL(import.meta.url).pathname);
const FROM = '2025-01-02', TO = '2025-07-01';
const { bars } = loadGold();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rlx-'));
const csv = path.join(tmp, 'bars.csv');
const upto = D(TO) * 1000;
let out = '';
for (let i = 0; i < bars.length && bars.t[i] <= upto; i++) out += `${Math.round(bars.t[i] / 1000)},${bars.o[i]},${bars.h[i]},${bars.l[i]},${bars.c[i]}\n`;
fs.writeFileSync(csv, out);
try { execFileSync('python3', ['--version']); } catch (e) { console.log('python3 not available — cross-check skipped'); process.exit(0); }

for (const name of ['ma_cross', 'straddle']) {
console.log('-- ' + name);
const src = fs.readFileSync(path.join(dir, `crosscheck/${name}.mq5`), 'utf8');
const T = backtest(src, { from: FROM, to: TO, model: 'ohlc', period: 1, spread: 20 });
check('engine run without error', !T.error, T.error);
const js = T.broker.deals.filter((d) => d.type <= 1).map((d) => ({ time: d.time, type: d.type, entry: d.entry, price: +d.price.toFixed(2), profit: +d.profit.toFixed(2) }));
const py = JSON.parse(execFileSync('python3', [path.join(dir, `crosscheck/${name}.py`), csv, String(D(FROM)), String(D(TO))], { maxBuffer: 1 << 26 }).toString());
check(`same number of deals (js ${js.length}, py ${py.length})`, js.length === py.length && js.length > 50, { js: js.length, py: py.length });
let firstDiff = -1;
for (let i = 0; i < Math.min(js.length, py.length); i++) {
  const a = js[i], b = py[i];
  if (a.time !== b.time || a.type !== b.type || a.entry !== b.entry || Math.abs(a.price - b.price) > 0.001 || Math.abs(a.profit - b.profit) > 0.011) { firstDiff = i; break; }
}
check('every deal identical (time, type, entry, price, profit)', firstDiff < 0, firstDiff >= 0 ? { i: firstDiff, js: js[firstDiff], py: py[firstDiff] } : undefined);
const sum = (a) => a.reduce((s, d) => s + d.profit, 0);
check(`net profit identical (js ${sum(js).toFixed(2)}, py ${sum(py).toFixed(2)})`, Math.abs(sum(js) - sum(py)) < 0.05);
const bySl = js.filter((d) => d.entry === 1).length;
console.log(`   ${js.length} deals, ${bySl} exits, net ${sum(js).toFixed(2)} USD over ${FROM}..${TO}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
