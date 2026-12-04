// Indicators on the live replay chart. Built-in MT5 indicators update incrementally on every tick (no look-ahead:
// only bars up to the forming one are ever calculated). Custom MQL5 / Pine indicators are recalculated on a window
// of recent bars when a new bar opens and periodically while the bar is forming.
import { createIndicator } from '../engine/indicators.js';
import { SeriesSet } from '../engine/series.js';
import { plotsToRes, EMPTY, computeMql, computePine } from '../core/chart-ind.js';
import { colorCss } from '../mql/runtime-core.js';
import { TF_MINUTES } from '../mql/constants.js';

const css = (c) => (typeof c === 'string' ? c : colorCss(c));
const ZERO_OK = new Set(['MACD', 'OsMA', 'AO', 'AC', 'Bears', 'Bulls', 'Force', 'Gator', 'OBV', 'AD', 'Chaikin', 'Momentum', 'TriX', 'Volumes', 'BWMFI']);
const isEmpty = (v, ev) => v === undefined || v !== v || v === ev || v === EMPTY || Math.abs(v) >= 1e300;

export class LiveBuiltin {
  /** def: BUILTINS entry, params: values, s: live TFSeries */
  constructor(def, params, s) {
    this.def = def; this.s = s;
    const p = def.params.map((d, i) => params[i] ?? d[2]);
    const I = createIndicator(def.kind, p, s, null);
    this.I = I;
    this.title = I.name;
    this.window = I.window;
    const plots = I.plots.map((pl) => ({
      type: pl.type === 'line' ? 1 : pl.type === 'hist' ? 3 : pl.type === 'chist' ? 12 : pl.type === 'arrow' ? 5 : 1,
      colors: Array.isArray(pl.color) ? pl.color : [pl.color], width: pl.width, label: pl.label, buffers: pl.colorBuffer !== undefined ? [pl.buffer, pl.colorBuffer] : [pl.buffer],
      arrow: pl.arrow, arrowShift: pl.arrowShift, shift: I.shifts[pl.buffer] || 0, empty: def.kind === 'Fractals' ? EMPTY : 0, drawBegin: 0,
    }));
    this.res = plotsToRes(s.n, plots, I.bufs, { window: I.window, levels: I.levels, digits: I.digits });
    // map every output array back to its source buffer
    this.maps = [];
    let k = 0, sk = 0;
    const zeroOk = ZERO_OK.has(def.kind);
    for (const pl of plots) {
      const colors = pl.colors.map(css);
      if (pl.type === 5) { const sh = this.res.out.shapes[sk++]; if (sh) this.maps.push({ out: sh.values, buf: I.bufs[pl.buffers[0]], ev: pl.empty, zeroOk: true, started: true }); continue; }
      const out = this.res.out.plots[k++];
      if (!out) continue;
      const m = { out: out.values, buf: I.bufs[pl.buffers[0]], ev: pl.empty, zeroOk, started: zeroOk };
      if (pl.type === 12 && out.colors) { m.colors = out.colors; m.cbuf = I.bufs[pl.buffers[1]]; m.pal = colors; }
      this.maps.push(m);
    }
    for (const m of this.maps) { m.out.fill(NaN); if (m.colors) m.colors.fill(m.pal[0]); }
    this.done = 0;
  }
  copy(from, to) {
    for (const m of this.maps) {
      for (let i = from; i <= to; i++) {
        const v = m.buf[i];
        if (isEmpty(v, m.ev)) { m.out[i] = NaN; continue; }
        if (!m.started) { if (v === 0) { m.out[i] = NaN; continue; } m.started = true; }
        m.out[i] = v;
        if (m.colors) m.colors[i] = m.pal[(m.cbuf[i] | 0)] || m.pal[0];
      }
    }
  }
  update() {
    const s = this.s, cur = s.cur;
    if (cur < 0) return;
    if (this.done < cur) { this.I.calc(this.done, cur - 1); this.copy(this.done, cur - 1); this.done = cur; }
    this.I.calc(cur, cur); this.copy(cur, cur);
  }
}

/** custom indicator (MQL5 compiled or Pine source) recalculated on a window of recent bars */
export class LiveCustom {
  constructor(kind, payload, feed, tf, spec, windowBars = 3000) {
    this.kind = kind; this.payload = payload; this.feed = feed; this.tf = tf; this.spec = spec; this.win = windowBars;
    this.res = null; this.offset = 0; this.title = ''; this.window = 'main'; this.objects = []; this.lastBar = -1; this.lastRun = 0;
  }
  /** returns true if recalculated */
  update(force) {
    const s = this.feed.series.get(this.tf);
    const cur = s.cur;
    if (cur < 0) return false;
    const now = performance.now();
    if (!force && cur === this.lastBar && now - this.lastRun < 1200) return false;
    this.lastBar = cur; this.lastRun = now;
    const start = Math.max(0, cur - this.win + 1);
    if (this.kind === 'pine') {
      const n = cur - start + 1;
      const bars = { t: new Float64Array(n), o: s.o.slice(start, cur + 1), h: s.h.slice(start, cur + 1), l: s.l.slice(start, cur + 1), c: s.c.slice(start, cur + 1), v: s.v.slice(start, cur + 1), length: n };
      for (let i = 0; i < n; i++) bars.t[i] = s.t[start + i] * 1000;
      const out = computePine(this.payload.source, bars, TF_MINUTES[this.tf] || 1, { name: this.spec.name, digits: this.spec.digits, point: this.spec.point });
      this.res = out.res; this.title = out.title; this.window = out.window; this.offset = start;
      return true;
    }
    // MQL5: static series over the M1 bars of the window, forming M1 bar included
    const B = this.feed.base, st = this.feed.st;
    const m0 = s.identity ? start : s.start[start];
    const m1 = st.bi;
    const sl = (a) => a.slice(m0, m1 + 1);
    const base = { t: B.t.subarray(m0, m1 + 1), o: sl(B.o), h: sl(B.h), l: sl(B.l), c: sl(B.c), v: sl(B.v), sp: B.sp ? B.sp.slice(m0, m1 + 1) : null, n: m1 - m0 + 1 };
    const L = base.n - 1;
    base.o[L] = st.po; base.h[L] = st.ph; base.l[L] = st.pl; base.c[L] = st.pc; base.v[L] = st.pv;
    const series = new SeriesSet(base, base.n);
    const out = computeMql(this.payload.compiled, this.payload.inputs || {}, series, this.tf, this.spec, () => {});
    this.res = out.res; this.title = out.title; this.window = out.window; this.offset = start;
    this.objects = out.objects && out.objects.size ? [...out.objects.values()] : [];
    return true;
  }
}

/**
 * MT5 "Apply to: First / Previous indicator's data": a built-in indicator calculated on the main line of another
 * indicator in the same window (e.g. MA(6) on RSI(14)). parent: LiveBuiltin (or LiveDerived) already updated.
 */
export class LiveDerived {
  constructor(def, params, s, parent) {
    this.parent = parent;
    this.s = s;
    this.src = parent.res.out.plots[0] ? parent.res.out.plots[0].values : null;
    if (!this.src) throw new Error('المؤشر الأصل ليس له خط بيانات');
    this.buf = new Float64Array(s.n).fill(NaN);
    const proxy = Object.create(s);
    proxy.o = this.buf; proxy.h = this.buf; proxy.l = this.buf; proxy.c = this.buf;
    // price parameter -> close of the proxy (= the parent's data)
    const p = def.params.map((d, i) => (d[3] === 'price' ? 1 : params[i] ?? d[2]));
    this.child = new LiveBuiltin(def, p, proxy);
    this.res = this.child.res;
    this.title = this.child.title;
    this.window = this.child.window;
    this.warm = Math.max(1, +(def.params.find((d) => d[3] === 'int') ? p[def.params.findIndex((d) => d[3] === 'int')] : 1) || 1);
    this.copied = 0;
    this.fv = -1;
    this.masked = false;
  }
  update() {
    const cur = this.s.cur;
    if (cur < 0) return;
    const src = this.src, buf = this.buf;
    if (this.fv < 0) { for (let i = 0; i <= cur; i++) if (src[i] === src[i]) { this.fv = i; break; } }
    if (this.fv < 0) return;
    for (let i = Math.min(this.copied, cur); i <= cur; i++) {
      const v = src[i];
      buf[i] = v === v ? v : (i > 0 && buf[i - 1] === buf[i - 1] ? buf[i - 1] : src[this.fv]);
    }
    this.copied = cur;
    this.child.update();
    if (!this.masked) {
      const end = Math.min(cur, this.fv + this.warm - 1);
      for (const m of this.child.maps) for (let i = 0; i <= end; i++) m.out[i] = NaN;
      this.masked = true;
    }
  }
}
