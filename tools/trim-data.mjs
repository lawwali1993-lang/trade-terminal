// Slice the XAUUSD M1 history to start at a given date and write data/XAUUSD_M1.btxd (+ .json summary)
// usage: node tools/trim-data.mjs <source.btxd> <fromISO> [outDir]
import fs from 'fs';
import zlib from 'zlib';
import { decodeBars, encodeBars, sliceBars } from '../www/js/data/binfmt.js';
const [src, from = '2025-01-01', outDir = 'data'] = process.argv.slice(2);
const raw = fs.readFileSync(src);
const u8 = raw[0] === 0x1f ? zlib.gunzipSync(raw) : raw;
const { meta, bars } = decodeBars(new Uint8Array(u8.buffer, u8.byteOffset, u8.length));
const t0 = Date.parse(from + 'T00:00:00Z');
let i = 0; while (i < bars.length && bars.t[i] < t0) i++;
const sub = sliceBars(bars, i, bars.length);
const enc = encodeBars({ symbol: meta.symbol || 'XAUUSD', description: meta.description || 'Gold Spot / U.S. Dollar', point: meta.point || 0.01, timeUnit: 60, volScale: meta.volScale }, sub);
const gz = zlib.gzipSync(enc, { level: 9 });
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(`${outDir}/XAUUSD_M1.btxd`, gz);
const n = sub.length;
const summary = { symbol: 'XAUUSD', description: 'Gold Spot / U.S. Dollar', count: n, from: new Date(sub.t[0]).toISOString(), to: new Date(sub.t[n - 1]).toISOString(), gzBytes: gz.length, updated: new Date().toISOString() };
fs.writeFileSync(`${outDir}/XAUUSD_M1.json`, JSON.stringify(summary, null, 2));
console.log(summary);
