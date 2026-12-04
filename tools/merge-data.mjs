// Merge month chunks into data/SYMBOL_M1.btxd. Fetched days REPLACE whole days of the existing data.
// usage: node tools/merge-data.mjs XAUUSD chunksDir [fromYYYY-MM]
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { encodeBars, decodeBars, createBars } from '../www/js/data/binfmt.js';
import { SPECS, DAY } from './duka.mjs';
const [sym, dir, from = '2025-01'] = process.argv.slice(2);
const spec = SPECS[sym];
const outFile = `data/${sym}_M1.btxd`;
const verF = `data/${sym}_M1.days.json`;
const ver = fs.existsSync(verF) ? JSON.parse(fs.readFileSync(verF, 'utf8')) : { verified: {} };
const start = Date.parse(from + '-01T00:00:00Z');
const byDay = new Map(); // day index -> array of rows
const add = (b, replaceDays) => {
  const fresh = new Map();
  for (let i = 0; i < b.length; i++) {
    if (b.t[i] < start) continue;
    const d = Math.floor(b.t[i] / DAY);
    if (!fresh.has(d)) fresh.set(d, []);
    fresh.get(d).push([b.t[i], b.o[i], b.h[i], b.l[i], b.c[i], b.v[i]]);
  }
  for (const [d, rows] of fresh) {
    if (replaceDays || !byDay.has(d)) byDay.set(d, rows);
  }
  return fresh;
};
if (fs.existsSync(outFile)) add(decodeBars(zlib.gunzipSync(fs.readFileSync(outFile))).bars, true);
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.btxd')).sort() : [];
for (const f of files) {
  const b = decodeBars(zlib.gunzipSync(fs.readFileSync(path.join(dir, f)))).bars;
  const daysF = path.join(dir, f.replace(/\.btxd$/, '.days.json'));
  const fetched = fs.existsSync(daysF) ? JSON.parse(fs.readFileSync(daysF, 'utf8')) : {};
  const fresh = add(b, false);
  // replace fetched days entirely (even if the new fetch has more bars than the old partial day)
  for (const [k, info] of Object.entries(fetched)) {
    const d = Math.floor(Date.parse(k + 'T00:00:00Z') / DAY);
    const rows = fresh.get(d) || [];
    const old = byDay.get(d) || [];
    if (rows.length >= old.length || info.final) byDay.set(d, rows.length ? rows : old);
    if (info.final) ver.verified[k] = rows.length;
  }
  console.log('merged', f, b.length, 'days', Object.keys(fetched).length);
}
// also include chunk days not listed (safety)
const days = [...byDay.keys()].sort((x, y) => x - y);
let n = 0; for (const d of days) n += byDay.get(d).length;
const bars = createBars(n);
let k = 0;
for (const d of days) for (const r of byDay.get(d)) { bars.t[k] = r[0]; bars.o[k] = r[1]; bars.h[k] = r[2]; bars.l[k] = r[3]; bars.c[k] = r[4]; bars.v[k] = r[5]; k++; }
bars.length = k;
if (!k) { console.log('nothing to merge'); process.exit(0); }
const meta = { symbol: sym, name: sym, ...spec, source: 'Dukascopy (bid)', timeframe: '1', timeUnit: 60, bundled: true, updated: new Date().toISOString(), timezone: 'Etc/UTC' };
delete meta.scale;
const gz = zlib.gzipSync(encodeBars(meta, bars), { level: 9 });
fs.mkdirSync('data', { recursive: true });
fs.writeFileSync(outFile, gz);
fs.writeFileSync(verF, JSON.stringify(ver));
const L = k - 1;
const summary = { symbol: sym, description: spec.description, count: k, from: new Date(bars.t[0]).toISOString(), to: new Date(bars.t[L]).toISOString(), gzBytes: gz.length, verifiedDays: Object.keys(ver.verified).length, updated: meta.updated };
fs.writeFileSync(`data/${sym}_M1.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
