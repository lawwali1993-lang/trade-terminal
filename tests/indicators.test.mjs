// Built-in indicators vs independent Python implementations of the MT5 formulas (H1 bars, Jan–Jun 2025).
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { loadGold, D, backtest } from './data-helper.mjs';
import { check } from './helpers.mjs';

const dir = path.dirname(new URL(import.meta.url).pathname);
const FROM = '2025-01-02', TO = '2025-07-01';
try { execFileSync('python3', ['--version']); } catch (e) { console.log('python3 not available — skipped'); process.exit(0); }
const { bars } = loadGold();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rli-'));
const csv = path.join(tmp, 'bars.csv');
let out = '';
for (let i = 0; i < bars.length && bars.t[i] <= D(TO) * 1000; i++) out += `${Math.round(bars.t[i] / 1000)},${bars.o[i]},${bars.h[i]},${bars.l[i]},${bars.c[i]}\n`;
fs.writeFileSync(csv, out);
const ref = JSON.parse(execFileSync('python3', [path.join(dir, 'crosscheck/indicators.py'), csv], { maxBuffer: 1 << 28 }).toString());
const T = backtest(fs.readFileSync(path.join(dir, 'crosscheck/indicators.mq5'), 'utf8'), { from: FROM, to: TO, model: 'open', period: 60 });
check('indicator EA ran', !T.error, T.error);
const names = ['RSI', 'ATR', 'BB upper', 'BB middle', 'BB lower', 'Stoch %K', 'Stoch %D', 'MACD', 'MACD signal', 'CCI', 'Momentum', 'WPR', 'SMMA(median)'];
const maxd = names.map(() => 0), cnt = names.map(() => 0);
let rows = 0;
for (const j of T.journal) {
  if (!j.msg.startsWith('IND,')) continue;
  const v = j.msg.split(',').slice(1).map(Number);
  const r = ref[String(v[0])];
  if (!r) continue;
  rows++;
  if (rows < 300) continue; // let EMA-based values converge (seed differences decay)
  for (let k = 0; k < names.length; k++) {
    if (r[k] === null || v[k + 1] > 1e300) continue;
    const scale = Math.max(1, Math.abs(r[k]));
    maxd[k] = Math.max(maxd[k], Math.abs(v[k + 1] - r[k]) / scale);
    cnt[k]++;
  }
}
check(`collected ${rows} H1 bars`, rows > 2500, rows);
for (let k = 0; k < names.length; k++) check(`${names[k].padEnd(13)} ${cnt[k]} values, max rel diff ${maxd[k].toExponential(1)}`, cnt[k] > 2000 && maxd[k] < 1e-7, { cnt: cnt[k], maxd: maxd[k] });
fs.rmSync(tmp, { recursive: true, force: true });
