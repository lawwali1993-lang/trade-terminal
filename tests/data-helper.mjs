import fs from 'fs';
import zlib from 'zlib';
import { decodeBars } from '../www/js/data/binfmt.js';
import { compileMql } from '../www/js/mql/compiler.js';
import { makeBase, runTest } from '../www/js/engine/tester.js';

let cache = null;
export function loadGold(file = new URL('../data/XAUUSD_M1.btxd', import.meta.url)) {
  if (cache) return cache;
  const raw = fs.readFileSync(file);
  const u8 = raw[0] === 0x1f ? zlib.gunzipSync(raw) : raw;
  cache = decodeBars(new Uint8Array(u8.buffer, u8.byteOffset, u8.length));
  return cache;
}
export const D = (s) => Math.floor(Date.parse(s.replace(' ', 'T') + 'Z') / 1000);
export function backtest(src, opts = {}) {
  const r = compileMql(src, { name: opts.name || 'ea.mq5' });
  if (!r.ok) throw new Error('compile: ' + JSON.stringify(r.errors));
  const { bars } = loadGold();
  const base = makeBase(bars, 0, D(opts.to || '2025-03-01'));
  const t0 = Date.now();
  const T = runTest({ program: r, base, period: opts.period || 1, from: D(opts.from || '2025-01-02'), to: D(opts.to || '2025-03-01'), model: opts.model || 'ohlc', spread: opts.spread ?? 20, inputs: opts.inputs || {}, account: opts.account, spec: opts.spec, loadIndicator: opts.loadIndicator });
  T.elapsed = Date.now() - t0;
  return T;
}
