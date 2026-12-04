// Replay market: turns M1 history into a live-looking tick stream for every symbol in Market Watch.
// A single market clock (server time, ms) moves at a chosen speed; each symbol replays the ticks of its current
// minute bar (MT5 "1 minute OHLC" path: open -> nearer extreme -> other extreme -> close, with intermediate ticks).
import { SeriesSet } from '../engine/series.js';

export const SPEEDS = [1, 2, 5, 10, 30, 60, 180, 600, 1800, 3600];
const MIN = 60000;
const GAP_CLOSED = 10 * MIN; // a pause in the data longer than this = market closed (weekend, daily break)

function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

class SymbolFeed {
  constructor(name, base, spec, market) {
    this.name = name;
    this.base = base;
    this.spec = spec;
    this.m = market;
    this.seed = hashStr(name);
    this.st = { serial: 0, bi: 0, po: 0, ph: 0, pl: 0, pc: 0, pv: 0, bid: 0, ask: 0, time: 0, msc: 0 };
    this.series = null;
    this.bi = -1;
    this.pk = 0;
    this.px = new Float64Array(0); this.tm = new Float64Array(0);
    this.q = { spec, name, bid: 0, ask: 0, last: 0, time: 0, msc: 0, closed: true, ended: false, dir: 0, dayOpen: 0, dayHigh: 0, dayLow: 0, prevClose: 0, spreadPts: 0, ticks: 0 };
    const R = 600;
    this.ring = { n: R, t: new Float64Array(R), b: new Float64Array(R), a: new Float64Array(R), head: 0, count: 0 };
    this.day = -1;
    // typical minute volume of this symbol: tick density does not depend on the data source's volume units
    const V = base.v, step = Math.max(1, Math.floor(base.n / 4000)), smp = [];
    for (let i = 0; i < base.n; i += step) smp.push(V[i]);
    smp.sort((a, b) => a - b);
    this.vRef = Math.max(1e-9, smp.length ? smp[smp.length >> 1] : 1);
  }
  setSpec(spec) { this.spec = spec; this.q.spec = spec; }
  /** index of the last bar starting at or before ms (-1 if none) */
  barAt(ms) {
    const T = this.base.t, s = ms / 1000;
    let lo = 0, hi = this.base.n;
    while (lo < hi) { const m = (lo + hi) >> 1; if (T[m] <= s) lo = m + 1; else hi = m; }
    return lo - 1;
  }
  spreadPts(i) {
    const s = this.spec;
    let sp = s.spreadMode === 'data' && this.base.sp && this.base.sp[i] > 0 ? this.base.sp[i] : s.spread;
    if (s.spreadVar) { const r = mulberry(this.seed ^ (i * 2654435761))(); sp = Math.max(1, Math.round(sp * (0.75 + r * 0.7))); }
    return sp;
  }
  /** tick path of bar i. fast: anchors only (used when catching up a long way) */
  genPath(i, fast) {
    const B = this.base;
    const o = B.o[i], h = B.h[i], l = B.l[i], c = B.c[i];
    const t0 = B.t[i] * 1000;
    const pt = this.spec.point, f = 1 / pt;
    const rnd = mulberry(this.seed ^ Math.imul(B.t[i] | 0, 2246822519));
    const anchors = c >= o ? [o, l, h, c] : [o, h, l, c];
    // drop repeated anchors (flat segments)
    const A = [anchors[0]];
    for (let k = 1; k < 4; k++) if (Math.abs(anchors[k] - A[A.length - 1]) > pt / 2) A.push(anchors[k]);
    let n;
    if (fast) n = A.length;
    else {
      const range = Math.round((h - l) * f);
      const byVol = 2 + 18 * B.v[i] / this.vRef;
      n = Math.max(A.length, Math.min(this.m.maxTicks, Math.max(4, Math.round(Math.min(byVol, range * 1.5 + 4)))));
    }
    const px = new Float64Array(n), tm = new Float64Array(n);
    if (A.length === 1) { px.fill(Math.round(o * f) / f); }
    else {
      // split n-1 steps over segments by distance
      const segs = [];
      let D = 0;
      for (let k = 1; k < A.length; k++) { const d = Math.abs(A[k] - A[k - 1]); segs.push(d); D += d; }
      const steps = segs.map(() => 1);
      let left = n - 1 - segs.length;
      if (left > 0) {
        const want = segs.map((d) => d / D * (n - 1));
        while (left > 0) { let best = 0, bv = -Infinity; for (let k = 0; k < segs.length; k++) { const v = want[k] - steps[k]; if (v > bv) { bv = v; best = k; } } steps[best]++; left--; }
      }
      let j = 0;
      px[j++] = o;
      for (let s = 0; s < segs.length; s++) {
        const a = A[s], b = A[s + 1], k = steps[s];
        for (let q = 1; q <= k; q++) {
          let p = a + (b - a) * q / k;
          if (q < k) {
            const amp = Math.abs(b - a) / k * 0.9 + pt;
            p += (rnd() - 0.5) * amp;
            if (p > h) p = h; if (p < l) p = l;
          } else p = b;
          px[j++] = p;
        }
      }
      for (let k = 0; k < n; k++) px[k] = Math.round(px[k] * f) / f;
    }
    // times: first tick at the bar open, the rest spread over the minute
    tm[0] = t0;
    if (n > 1) {
      const span = 58500;
      for (let k = 1; k < n; k++) tm[k] = t0 + Math.round(span * (k - 0.5 + rnd() * 0.9) / (n - 1));
      for (let k = 1; k < n; k++) if (tm[k] <= tm[k - 1]) tm[k] = tm[k - 1] + 1;
    }
    this.px = px; this.tm = tm; this.pk = 0;
    this.sp = this.spreadPts(i);
  }
  nextTime() {
    if (this.bi >= 0 && this.pk < this.px.length) return this.tm[this.pk];
    const j = this.bi + 1;
    return j < this.base.n ? this.base.t[j] * 1000 : Infinity;
  }
  /** apply the next tick; returns true when it is the first tick of a new bar */
  step(fast) {
    let first = false;
    if (this.bi < 0 || this.pk >= this.px.length) {
      const j = this.bi + 1;
      if (j >= this.base.n) return false;
      this.bi = j;
      this.genPath(j, fast);
      first = true;
    }
    this.apply(this.pk++, first);
    return first;
  }
  apply(k, first) {
    const i = this.bi, q = this.q, st = this.st, pt = this.spec.point;
    const bid = this.px[k];
    const ms = this.tm[k];
    const ask = Math.round((bid + this.sp * pt) / pt) * pt;
    const day = Math.floor(ms / 86400000);
    if (day !== this.day) {
      if (this.day >= 0 && q.bid) q.prevClose = q.bid;
      this.day = day; q.dayOpen = bid; q.dayHigh = bid; q.dayLow = bid;
    }
    q.dir = bid > q.bid ? 1 : bid < q.bid ? -1 : q.dir;
    q.bid = bid; q.ask = ask; q.last = bid; q.msc = ms; q.time = Math.floor(ms / 1000); q.spreadPts = this.sp; q.ticks++;
    if (bid > q.dayHigh) q.dayHigh = bid; if (bid < q.dayLow) q.dayLow = bid;
    q.closed = false;
    // forming bar state for the timeframe series
    st.serial++; st.bi = i; st.bid = bid; st.ask = ask; st.time = q.time; st.msc = ms;
    if (first || k === 0) { st.po = bid; st.ph = bid; st.pl = bid; st.pv = 0; }
    if (bid > st.ph) st.ph = bid; if (bid < st.pl) st.pl = bid;
    st.pc = bid; st.pv = Math.max(1, Math.round(this.base.v[i] * (k + 1) / this.px.length));
    const R = this.ring;
    R.t[R.head] = ms; R.b[R.head] = bid; R.a[R.head] = ask; R.head = (R.head + 1) % R.n; if (R.count < R.n) R.count++;
    this.m.onTick(this, first);
  }
  /** position the feed at clock ms without generating events (seek) */
  positionAt(ms) {
    const i = this.barAt(ms);
    this.series = new SeriesSet(this.base, this.base.n);
    this.series.beginLive(this.st);
    const q = this.q;
    q.bid = 0; q.ask = 0; q.dir = 0; q.ticks = 0; q.ended = false;
    this.ring.head = 0; this.ring.count = 0;
    if (i < 0) { this.bi = -1; this.pk = 0; this.px = new Float64Array(0); q.closed = true; this.day = -1; return; }
    // recent ticks for the tick charts: paths of the previous bars
    for (let x = Math.max(0, i - 3); x < i; x++) {
      this.genPath(x, false);
      const sp = this.sp * this.spec.point, R = this.ring;
      for (let y = 0; y < this.px.length; y++) { R.t[R.head] = this.tm[y]; R.b[R.head] = this.px[y]; R.a[R.head] = this.px[y] + sp; R.head = (R.head + 1) % R.n; if (R.count < R.n) R.count++; }
    }
    this.bi = i;
    this.genPath(i, false);
    let k = 0;
    while (k + 1 < this.px.length && this.tm[k + 1] <= ms) k++;
    // day statistics from the bars of the current day
    const B = this.base;
    const dayStart = Math.floor(ms / 86400000) * 86400;
    let j = i;
    while (j > 0 && B.t[j - 1] >= dayStart) j--;
    this.day = Math.floor(ms / 86400000);
    q.prevClose = j > 0 ? B.c[j - 1] : B.o[j];
    q.dayOpen = B.o[j]; q.dayHigh = -Infinity; q.dayLow = Infinity;
    for (let x = j; x < i; x++) { if (B.h[x] > q.dayHigh) q.dayHigh = B.h[x]; if (B.l[x] < q.dayLow) q.dayLow = B.l[x]; }
    // replay the ticks of the current bar silently (prices only)
    const st = this.st;
    st.po = this.px[0]; st.ph = this.px[0]; st.pl = this.px[0];
    for (let x = 0; x <= k; x++) {
      const b = this.px[x];
      if (b > st.ph) st.ph = b; if (b < st.pl) st.pl = b;
      if (b > q.dayHigh) q.dayHigh = b; if (b < q.dayLow) q.dayLow = b;
      const R = this.ring; R.t[R.head] = this.tm[x]; R.b[R.head] = b; R.a[R.head] = b + this.sp * this.spec.point; R.head = (R.head + 1) % R.n; if (R.count < R.n) R.count++;
    }
    const bid = this.px[k];
    q.bid = bid; q.last = bid; q.ask = Math.round((bid + this.sp * this.spec.point) / this.spec.point) * this.spec.point; q.msc = this.tm[k]; q.time = Math.floor(q.msc / 1000); q.spreadPts = this.sp;
    st.serial++; st.bi = i; st.bid = q.bid; st.ask = q.ask; st.pc = bid; st.time = q.time; st.msc = q.msc; st.pv = Math.max(1, Math.round(B.v[i] * (k + 1) / this.px.length));
    this.pk = k + 1;
    q.closed = false;
  }
  /** market closed = between bars with a long pause, or after the last bar */
  refreshClosed(clock) {
    const q = this.q;
    if (this.bi < 0) { q.closed = true; return; }
    if (this.pk < this.px.length) { q.closed = false; return; }
    const endCur = this.base.t[this.bi] * 1000 + MIN;
    const j = this.bi + 1;
    if (j >= this.base.n) { q.closed = clock >= endCur; q.ended = q.closed; return; }
    const next = this.base.t[j] * 1000;
    q.closed = clock >= endCur && next - endCur >= GAP_CLOSED;
  }
  /** time of the next bar start if this feed is idle in a long gap, else 0 */
  gapEnd(clock) {
    if (this.bi < 0) { return this.base.n && this.base.t[0] * 1000 > clock ? this.base.t[0] * 1000 : 0; }
    if (this.pk < this.px.length) return 0;
    const j = this.bi + 1;
    if (j >= this.base.n) return 0;
    const next = this.base.t[j] * 1000;
    const endCur = this.base.t[this.bi] * 1000 + MIN;
    return next - endCur >= GAP_CLOSED && clock >= endCur ? next : 0;
  }
}

export class ReplayMarket {
  constructor(hooks = {}) {
    this.feeds = new Map();
    this.clock = 0;
    this.playing = false;
    this.speed = 1;
    this.maxTicks = 40;
    this.skipGaps = true;
    this.hooks = hooks; // { tick(feed, firstOfBar), focus() -> [names], end(name) }
    this.dirty = new Set();
    this.lastAdvance = 0;
  }
  // ------------------------------------------------------------------ symbols
  add(name, base, spec) {
    const f = new SymbolFeed(name, base, spec, this);
    this.feeds.set(name, f);
    f.positionAt(this.clock);
    f.refreshClosed(this.clock);
    this.dirty.add(name);
    return f;
  }
  remove(name) { this.feeds.delete(name); }
  feed(name) { return this.feeds.get(name) || null; }
  quote(name) { const f = this.feeds.get(name); return f && f.q.bid > 0 ? f.q : null; }
  rate(name) { const f = this.feeds.get(name); return f && f.q.bid > 0 ? (f.q.bid + f.q.ask) / 2 : 0; }
  now() { return { time: Math.floor(this.clock / 1000), msc: this.clock }; }
  onTick(feed, first) { this.dirty.add(feed.name); if (this.hooks.tick) this.hooks.tick(feed, first); }

  /** data range covered by the loaded symbols */
  range() {
    let a = Infinity, b = -Infinity;
    for (const f of this.feeds.values()) if (f.base.n) { a = Math.min(a, f.base.t[0] * 1000); b = Math.max(b, f.base.t[f.base.n - 1] * 1000 + MIN); }
    return [a, b];
  }

  // ------------------------------------------------------------------ clock
  seek(ms) {
    this.clock = ms;
    for (const f of this.feeds.values()) { f.positionAt(ms); f.refreshClosed(ms); this.dirty.add(f.name); }
    if (this.hooks.seek) this.hooks.seek(ms);
  }
  /** process every tick with time <= target (in time order across symbols) */
  runUntil(target, budget = 400000) {
    let n = 0;
    const feeds = [...this.feeds.values()];
    for (;;) {
      let best = null, bt = Infinity;
      for (const f of feeds) { const t = f.nextTime(); if (t < bt) { bt = t; best = f; } }
      if (!best || bt > target) break;
      if (bt > this.clock) this.clock = bt;
      // far behind the clock target: replay whole bars with their 4 OHLC ticks only
      const fast = target - bt > 45 * MIN && (best.bi < 0 || best.pk >= best.px.length || best.px.length <= 4);
      best.step(fast);
      if (++n >= budget) return n;
    }
    if (target > this.clock) this.clock = target;
    return n;
  }
  /** advance by real elapsed ms at the current speed; skips closed-market gaps of the focused symbols */
  advance(realMs) {
    if (!this.playing) return 0;
    const dt = Math.min(realMs, 250) * this.speed;
    let n = this.runUntil(this.clock + dt);
    if (this.skipGaps) {
      const focus = (this.hooks.focus ? this.hooks.focus() : [...this.feeds.keys()]).map((s) => this.feeds.get(s)).filter(Boolean);
      if (focus.length) {
        let allGap = true, next = Infinity;
        for (const f of focus) { const g = f.gapEnd(this.clock); if (!g) { allGap = false; break; } next = Math.min(next, g); }
        if (allGap && next < Infinity && next > this.clock) n += this.runUntil(next);
      }
    }
    for (const f of this.feeds.values()) f.refreshClosed(this.clock);
    this.checkEnd();
    return n;
  }
  /** run to the start of the next bar of `tfSec` for symbol `name` (step button) */
  stepBar(name, tfSec) {
    const f = this.feeds.get(name);
    if (!f) return 0;
    const t = this.clock / 1000;
    let target;
    if (tfSec >= 86400) target = (Math.floor(t / 86400) + Math.max(1, Math.round(tfSec / 86400))) * 86400;
    else target = (Math.floor(t / tfSec) + 1) * tfSec;
    // jump over a closed market to the next bar of the symbol
    const j = f.barAt(target * 1000 - 1) + 1;
    if (j < f.base.n && f.base.t[j] > target) target = f.base.t[j];
    const n = this.runUntil(target * 1000);
    for (const g of this.feeds.values()) g.refreshClosed(this.clock);
    this.checkEnd();
    return n;
  }
  /** jump forward to time ms processing every bar on the way (OHLC ticks) */
  forwardTo(ms) {
    const n = this.runUntil(ms, 20000000);
    for (const g of this.feeds.values()) g.refreshClosed(this.clock);
    return n;
  }
  checkEnd() {
    const focus = this.hooks.focus ? this.hooks.focus() : [];
    for (const s of focus) {
      const f = this.feeds.get(s);
      if (f && f.q.ended && this.playing) { this.playing = false; if (this.hooks.end) this.hooks.end(s); return; }
    }
  }
}
