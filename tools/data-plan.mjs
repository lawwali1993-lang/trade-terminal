// Decide which symbol-months contain days that must be (re)fetched.
// usage: node tools/data-plan.mjs "XAUUSD,EURUSD" 2025-01   -> prints a JSON array of "SYMBOL:YYYY-MM"
// A day is final once it has been fetched after it ended ("verified"); unverified or missing days are refetched.
import fs from 'node:fs';
import { SPECS, DAY, tradingDays, monthRange } from './duka.mjs';
const list = (process.argv[2] || 'XAUUSD').split(/[,\s]+/).filter(Boolean);
const from = process.argv[3] || '2025-01';
const now = new Date();
const months = [];
for (let y = +from.slice(0, 4), m = +from.slice(5, 7); y < now.getUTCFullYear() || (y === now.getUTCFullYear() && m <= now.getUTCMonth() + 1); m === 12 ? (y++, m = 1) : m++) months.push(`${y}-${String(m).padStart(2, '0')}`);
const today = Math.floor(Date.now() / DAY) * DAY;
const out = [];
for (const sym of list) {
  if (!SPECS[sym]) { console.error('unknown symbol', sym); continue; }
  const verF = `data/${sym}_M1.days.json`;
  const verified = fs.existsSync(verF) ? JSON.parse(fs.readFileSync(verF, 'utf8')).verified || {} : {};
  let missing = 0;
  const need = [];
  for (const ym of months) {
    const [a, b] = monthRange(ym);
    const days = tradingDays(a, Math.min(b, today + DAY)).filter((d) => verified[new Date(d).toISOString().slice(0, 10)] === undefined);
    missing += days.length;
    if (days.length) need.push(ym);
  }
  console.error(`${sym}: unverified days ${missing}, months to fetch: ${need.join(' ')}`);
  for (const ym of need) out.push(`${sym}:${ym}`);
}
process.stdout.write(JSON.stringify(out));
