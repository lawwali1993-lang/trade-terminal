// Fetch the unverified days of one month: node tools/fetch-month.mjs XAUUSD 2025-05 chunk/XAUUSD_2025-05.btxd
// Writes the chunk (bars of the fetched days) and chunk/...days.json (days fetched + whether final).
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { encodeBars, createBars } from '../www/js/data/binfmt.js';
import { SPECS, DAY, tradingDays, monthRange, fetchDayCandles, fetchTodayFromTicks, stats, sleep } from './duka.mjs';
const [sym, ym, outFile] = process.argv.slice(2);
const spec = SPECS[sym];
const [a, b] = monthRange(ym);
const now = Date.now();
const today = Math.floor(now / DAY) * DAY;
const verF = `data/${sym}_M1.days.json`;
const verified = fs.existsSync(verF) ? JSON.parse(fs.readFileSync(verF, 'utf8')).verified || {} : {};
const key = (d) => new Date(d).toISOString().slice(0, 10);
const days = tradingDays(a, Math.min(b, today)).filter((d) => verified[key(d)] === undefined);
const rows = [];
const fetched = {}; // day -> {count, final}
let failed = 0, next = 0;
const t0 = Date.now();
const DEADLINE = t0 + 40 * 60000;
await Promise.all(Array.from({ length: 3 }, async (_, w) => {
  await sleep(w * 400);
  while (next < days.length && Date.now() < DEADLINE) {
    const d = days[next++];
    try {
      const r = await fetchDayCandles(sym, d);
      for (const x of r) rows.push(x);
      // a day is final once its data was fetched more than 3 hours after it ended
      fetched[key(d)] = { count: r.length, final: now > d + DAY + 3 * 3600000 };
    } catch (e) { failed++; console.log('  day failed', key(d)); }
    await sleep(150);
  }
}));
if (b > today && new Date(today).getUTCDay() !== 6) {
  const r = await fetchTodayFromTicks(sym, today, new Date().getUTCHours());
  for (const x of r) rows.push(x);
  fetched[key(today)] = { count: r.length, final: false };
  console.log('  today minutes', r.length);
}
rows.sort((x, y) => x[0] - y[0]);
const bars = createBars(rows.length);
let k = 0;
for (const r of rows) { if (k && r[0] === bars.t[k - 1]) continue; bars.t[k] = r[0]; bars.o[k] = r[1]; bars.h[k] = r[2]; bars.l[k] = r[3]; bars.c[k] = r[4]; bars.v[k] = r[5]; k++; }
for (const f of ['t', 'o', 'h', 'l', 'c', 'v']) bars[f] = bars[f].subarray(0, k);
bars.length = k;
fs.mkdirSync(path.dirname(outFile), { recursive: true });
if (Object.keys(fetched).length || k) fs.writeFileSync(outFile, zlib.gzipSync(encodeBars({ symbol: sym, ...spec, timeUnit: 60 }, bars)));
fs.writeFileSync(outFile.replace(/\.btxd$/, '.days.json'), JSON.stringify(fetched));
console.log(`${sym} ${ym}: ${days.length} days to fetch, ${k} bars, failed ${failed}, requests ${stats.req}, retries ${stats.retries}, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
