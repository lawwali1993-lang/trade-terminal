// Market data manager: bundled history (Dukascopy XAUUSD M1, UTC) + imported MT5 exports (server time, spread, tick volume).
import { decodeBars, encodeBars, createBars } from '../data/binfmt.js';
import { parseOHLCV } from '../data/csv.js';
import { idb, gunzip, gzip } from './store.js';

const cache = new Map();

async function bundledManifest() {
  try {
    const r = await fetch('data/manifest.json', { cache: 'no-store' });
    if (!r.ok) return [];
    return await r.json();
  } catch (e) { return []; }
}

export async function listSymbols() {
  const out = new Map();
  for (const m of await bundledManifest()) out.set(m.name, { ...m, source: 'bundled', serverTime: false });
  try { for (const s of (await idb.all('symbols')) || []) out.set(s.name, { ...(out.get(s.name) || {}), ...s, source: 'imported' }); } catch (e) { /* */ }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function varintEncode(arr) {
  const out = new Uint8Array(arr.length * 5 + 8);
  let p = 0;
  for (let i = 0; i < arr.length; i++) { let x = Math.max(0, arr[i] | 0); while (x >= 128) { out[p++] = (x & 127) | 128; x >>>= 7; } out[p++] = x; }
  return out.slice(0, p);
}
function varintDecode(u8, n) {
  const a = new Int32Array(n);
  let p = 0;
  for (let i = 0; i < n; i++) { let x = 0, s = 0, b; do { b = u8[p++]; x |= (b & 127) << s; s += 7; } while (b & 128); a[i] = x; }
  return a;
}

/** load bars for a symbol: { meta, bars:{t(ms),o,h,l,c,v,sp?,tv?,volScale}, serverTime } */
export async function loadSymbol(name, onProgress) {
  if (cache.has(name)) return cache.get(name);
  const syms = await listSymbols();
  const s = syms.find((x) => x.name === name);
  if (!s) throw new Error('لا توجد بيانات للرمز ' + name);
  let rec;
  if (s.source === 'imported') {
    onProgress && onProgress('فك ضغط البيانات المستوردة...');
    const blob = await idb.get('data', name);
    const r = decodeBars(await gunzip(blob.bars));
    const bars = r.bars;
    if (blob.sp) bars.sp = varintDecode(await gunzip(blob.sp), bars.length);
    if (s.hasTickVol) bars.tv = bars.v;
    bars.volScale = 1;
    rec = { meta: { ...r.meta, ...s }, bars, serverTime: true };
  } else {
    onProgress && onProgress('تحميل بيانات ' + name + '...');
    const resp = await fetch(s.file);
    if (!resp.ok) throw new Error('تعذر تحميل ملف البيانات ' + s.file);
    const u8 = new Uint8Array(await resp.arrayBuffer());
    onProgress && onProgress('فك ضغط ' + (u8.length / 1048576).toFixed(1) + ' MB...');
    const r = decodeBars(await gunzip(u8));
    r.bars.volScale = 1000; // Dukascopy volume units -> tick-volume-like integers
    rec = { meta: { ...r.meta, ...s }, bars: r.bars, serverTime: false };
  }
  cache.set(name, rec);
  return rec;
}
export function cached(name) { return cache.get(name); }
/** forget the decoded copy (the replay market keeps its own compact base); the tester reloads it on demand */
export function evict(name) { cache.delete(name); }

/** Parse MT5 "Bars" export (tab separated <DATE> <TIME> <OPEN> <HIGH> <LOW> <CLOSE> <TICKVOL> <VOL> <SPREAD>) or any OHLCV CSV. */
export function parseMarketFile(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const first = text.slice(0, 400).split(/\r?\n/)[0] || '';
  if (/<DATE>/i.test(first) && /<OPEN>/i.test(first)) {
    const lines = text.split(/\r?\n/);
    const head = lines[0].split(/\t|,|;/).map((x) => x.replace(/[<>\s]/g, '').toUpperCase());
    const ix = (k) => head.indexOf(k);
    const iD = ix('DATE'), iT = ix('TIME'), iO = ix('OPEN'), iH = ix('HIGH'), iL = ix('LOW'), iC = ix('CLOSE'), iTV = ix('TICKVOL'), iV = ix('VOL'), iS = ix('SPREAD');
    const n = lines.length;
    const bars = createBars(n);
    const sp = new Int32Array(n);
    let k = 0;
    const delim = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
    for (let i = 1; i < n; i++) {
      const L = lines[i];
      if (!L) continue;
      const f = L.split(delim);
      const d = f[iD], tm = iT >= 0 ? f[iT] : '00:00:00';
      const m = /^(\d{4})\.(\d{2})\.(\d{2})/.exec(d);
      const tt = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(tm || '');
      if (!m) continue;
      const t = Date.UTC(+m[1], +m[2] - 1, +m[3], tt ? +tt[1] : 0, tt ? +tt[2] : 0, tt && tt[3] ? +tt[3] : 0);
      bars.t[k] = t; bars.o[k] = +f[iO]; bars.h[k] = +f[iH]; bars.l[k] = +f[iL]; bars.c[k] = +f[iC];
      bars.v[k] = iTV >= 0 ? +f[iTV] : iV >= 0 ? +f[iV] : 0;
      sp[k] = iS >= 0 ? (+f[iS] | 0) : 0;
      k++;
    }
    const out = { t: bars.t.slice(0, k), o: bars.o.slice(0, k), h: bars.h.slice(0, k), l: bars.l.slice(0, k), c: bars.c.slice(0, k), v: bars.v.slice(0, k), length: k };
    // ensure ascending order
    for (let i = 1; i < k; i++) if (out.t[i] <= out.t[i - 1]) throw new Error('الأوقات غير مرتبة في الملف (سطر ' + (i + 1) + ')');
    return { bars: out, sp: iS >= 0 ? sp.slice(0, k) : null, tickVol: iTV >= 0, format: 'MT5' };
  }
  const r = parseOHLCV(text, {});
  const b = r.bars;
  return { bars: { t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, length: b.length }, sp: null, tickVol: false, format: r.format || 'CSV' };
}

export async function importSymbol(name, text, opts = {}) {
  const parsed = parseMarketFile(text);
  const bars = parsed.bars;
  if (bars.length < 100) throw new Error('عدد الشموع قليل جداً (' + bars.length + ')');
  // detect timeframe
  let dmin = Infinity;
  for (let i = 1; i < Math.min(bars.length, 2000); i++) dmin = Math.min(dmin, bars.t[i] - bars.t[i - 1]);
  if (dmin !== 60000) throw new Error('يجب أن تكون البيانات على فريم دقيقة واحدة M1 (الفاصل المكتشف ' + Math.round(dmin / 60000) + ' دقيقة)');
  // digits from prices
  let digits = 2;
  for (let i = 0; i < Math.min(bars.length, 500); i++) { const s = String(bars.c[i]); const d = s.includes('.') ? s.split('.')[1].length : 0; if (d > digits) digits = d; }
  digits = Math.min(digits, 5);
  const enc = encodeBars({ symbol: name, point: Math.pow(10, -digits), timeUnit: 60, volScale: 1 }, { ...bars, length: bars.length });
  const blob = { bars: await gzip(enc), sp: parsed.sp ? await gzip(varintEncode(parsed.sp)) : null };
  await idb.put('data', name, blob);
  const meta = { name, file: null, count: bars.length, from: new Date(bars.t[0]).toISOString(), to: new Date(bars.t[bars.length - 1]).toISOString(), digits, hasSpread: !!parsed.sp, hasTickVol: parsed.tickVol, format: parsed.format, imported: Date.now(), serverTime: true, description: opts.description || '' };
  await idb.put('symbols', name, meta);
  cache.delete(name);
  return meta;
}
export async function removeSymbol(name) {
  await idb.del('data', name).catch(() => {});
  await idb.del('symbols', name).catch(() => {});
  cache.delete(name);
}
