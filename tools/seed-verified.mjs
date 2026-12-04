// Mark days of the existing data that look complete as verified (so only holes get refetched).
import fs from 'node:fs';
import zlib from 'node:zlib';
import { decodeBars } from '../www/js/data/binfmt.js';
import { DAY } from './duka.mjs';
const sym = process.argv[2] || 'XAUUSD';
const b = decodeBars(zlib.gunzipSync(fs.readFileSync(`data/${sym}_M1.btxd`))).bars;
const cnt = new Map();
for (let i = 0; i < b.length; i++) { const d = Math.floor(b.t[i] / DAY); cnt.set(d, (cnt.get(d) || 0) + 1); }
const verified = {};
const cutoff = Math.floor(Date.now() / DAY) - 3;
for (const [d, c] of cnt) {
  if (d >= cutoff) continue;
  const dow = new Date(d * DAY).getUTCDay();
  const full = dow >= 1 && dow <= 4 ? 1300 : dow === 5 ? 1200 : 1;
  if (c >= full) verified[new Date(d * DAY).toISOString().slice(0, 10)] = c;
}
fs.writeFileSync(`data/${sym}_M1.days.json`, JSON.stringify({ verified }));
console.log('verified days', Object.keys(verified).length, 'of', cnt.size);
