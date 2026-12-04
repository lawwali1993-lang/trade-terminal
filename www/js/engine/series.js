// MT5-style timeframe series built from M1 base bars (server time, seconds).
// Each TFSeries keeps "live" arrays whose element [cur] holds the forming bar during a test.
import { TF_MINUTES } from '../mql/constants.js';

export const TF_LIST = [1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30, 16385, 16386, 16387, 16388, 16390, 16392, 16396, 16408, 32769, 49153];
export const tfSeconds = (tf) => (TF_MINUTES[tf] || 1) * 60;

export function bucketStart(t, tf) {
  if (tf === 49153) { const d = new Date(t * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000; }
  if (tf === 32769) { const day = Math.floor(t / 86400); const dow = (day + 4) % 7; return (day - dow) * 86400; } // Sunday
  const s = tfSeconds(tf);
  if (s >= 86400) return Math.floor(t / 86400) * 86400;
  const day = Math.floor(t / 86400) * 86400;
  return day + Math.floor((t - day) / s) * s;
}

/**
 * base: { t: Float64Array (sec), o,h,l,c: Float64Array, v: Float64Array (tick volume), sp: Int32Array|null, n }
 */
export class TFSeries {
  constructor(base, tf, limit = base.n) {
    this.base = base;
    this.tf = tf;
    this.limit = limit;
    const n = limit;
    const bt = base.t;
    if (tf === 1) {
      this.identity = true;
      this.n = n;
      this.t = bt; this.fo = base.o; this.fh = base.h; this.fl = base.l; this.fc = base.c; this.fv = base.v; this.fsp = base.sp;
      this.start = null; this.aggIdx = null;
    } else {
      const t = new Float64Array(n), o = new Float64Array(n), h = new Float64Array(n), l = new Float64Array(n), c = new Float64Array(n), v = new Float64Array(n), sp = new Int32Array(n);
      const aggIdx = new Int32Array(n), start = new Int32Array(n);
      let k = -1, cur = -1;
      for (let i = 0; i < n; i++) {
        const s = bucketStart(bt[i], tf);
        if (s !== cur) {
          k++; cur = s;
          t[k] = s; o[k] = base.o[i]; h[k] = base.h[i]; l[k] = base.l[i]; c[k] = base.c[i]; v[k] = base.v[i]; sp[k] = base.sp ? base.sp[i] : 0;
          start[k] = i;
        } else {
          if (base.h[i] > h[k]) h[k] = base.h[i];
          if (base.l[i] < l[k]) l[k] = base.l[i];
          c[k] = base.c[i]; v[k] += base.v[i];
          if (base.sp && base.sp[i] < sp[k]) sp[k] = base.sp[i];
        }
        aggIdx[i] = k;
      }
      const m = k + 1;
      this.n = m;
      this.t = t.subarray(0, m); this.fo = o.subarray(0, m); this.fh = h.subarray(0, m); this.fl = l.subarray(0, m); this.fc = c.subarray(0, m); this.fv = v.subarray(0, m); this.fsp = sp.subarray(0, m);
      this.aggIdx = aggIdx; this.start = start.subarray(0, m);
    }
    // live arrays (copies)
    this.o = Float64Array.from(this.fo); this.h = Float64Array.from(this.fh); this.l = Float64Array.from(this.fl);
    this.c = Float64Array.from(this.fc); this.v = Float64Array.from(this.fv);
    this.sp = this.fsp ? Int32Array.from(this.fsp) : new Int32Array(this.n);
    this.cur = this.n - 1; // static mode: everything final
    this.live = false;
    this.serial = -1;
    this.runFrom = -1; this.runTo = -1; this.runH = 0; this.runL = 0; this.runV = 0;
  }
  aggOf(bi) { return this.identity ? bi : this.aggIdx[bi]; }

  /** switch to live mode (cur follows the tester) */
  beginLive() { this.live = true; this.cur = -1; this.serial = -1; }

  restore(k) {
    if (k < 0 || k >= this.n) return;
    this.o[k] = this.fo[k]; this.h[k] = this.fh[k]; this.l[k] = this.fl[k]; this.c[k] = this.fc[k]; this.v[k] = this.fv[k];
    if (this.fsp) this.sp[k] = this.fsp[k];
  }

  /** st: tester tick state { serial, bi, po, ph, pl, pc, pv } */
  sync(st) {
    if (!this.live || this.serial === st.serial) return;
    this.serial = st.serial;
    const bi = st.bi;
    const k = this.aggOf(bi);
    if (k !== this.cur) {
      if (this.cur >= 0) for (let j = this.cur; j < k && j < this.n; j++) this.restore(j);
      this.cur = k;
      this.runFrom = this.identity ? bi : this.start[k];
      this.runTo = this.runFrom; // exclusive end of accumulated complete base bars
      this.runH = -Infinity; this.runL = Infinity; this.runV = 0;
    }
    const B = this.base;
    while (this.runTo < bi) {
      const j = this.runTo++;
      if (B.h[j] > this.runH) this.runH = B.h[j];
      if (B.l[j] < this.runL) this.runL = B.l[j];
      this.runV += B.v[j];
    }
    const hasRun = this.runTo > this.runFrom;
    this.o[k] = hasRun ? B.o[this.runFrom] : st.po;
    this.h[k] = hasRun ? Math.max(this.runH, st.ph) : st.ph;
    this.l[k] = hasRun ? Math.min(this.runL, st.pl) : st.pl;
    this.c[k] = st.pc;
    this.v[k] = this.runV + st.pv;
  }
  /** number of bars visible now */
  bars() { return this.cur + 1; }
  /** index (from oldest) of the bar containing time t (seconds), or -1 */
  indexAt(t) {
    const T = this.t;
    let lo = 0, hi = this.cur + 1;
    if (hi <= 0 || t < T[0]) return -1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m + 1; else hi = m; }
    return lo - 1;
  }
}

/** Manages all timeframes for one symbol during a run */
export class SeriesSet {
  constructor(base, limit) {
    this.base = base;
    this.limit = limit === undefined ? base.n : limit;
    this.map = new Map();
    this.live = false;
    this.st = null;
  }
  get(tf) {
    let s = this.map.get(tf);
    if (!s) {
      s = new TFSeries(this.base, tf, this.limit);
      if (this.live) { s.beginLive(); if (this.st) s.sync(this.st); }
      this.map.set(tf, s);
    }
    else if (this.live && this.st) s.sync(this.st);
    return s;
  }
  beginLive(st) { this.live = true; this.st = st; for (const s of this.map.values()) s.beginLive(); }
}
