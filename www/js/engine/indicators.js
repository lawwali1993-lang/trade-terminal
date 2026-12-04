// MT5 built-in technical indicators. Each indicator computes buffers incrementally:
//   calc(from, to) fills indices from..to assuming all indices < from are valid.
// Arrays come from a TFSeries (live arrays, element [cur] = forming bar).

const EMPTY = 1.7976931348623157e308;
const MODE = { SMA: 0, EMA: 1, SMMA: 2, LWMA: 3 };

/** price source for ENUM_APPLIED_PRICE (1..7) */
export function priceSource(s, applied) {
  if (applied === 1 || applied === undefined) return { arr: s.c, fill() {} };
  if (applied === 2) return { arr: s.o, fill() {} };
  if (applied === 3) return { arr: s.h, fill() {} };
  if (applied === 4) return { arr: s.l, fill() {} };
  const arr = new Float64Array(s.n);
  const O = s.o, H = s.h, L = s.l, C = s.c;
  let f;
  if (applied === 5) f = (i) => (H[i] + L[i]) / 2;
  else if (applied === 6) f = (i) => (H[i] + L[i] + C[i]) / 3;
  else f = (i) => (H[i] + L[i] + 2 * C[i]) / 4;
  return { arr, fill(from, to) { for (let i = from; i <= to; i++) arr[i] = f(i); } };
  void O;
}

/** one MA step for index i on src -> dst (MT5 Custom Moving Average algorithms), begin = first valid src index */
export function maStep(method, period, src, dst, i, begin = 0) {
  const first = begin + period - 1;
  switch (method) {
    case MODE.EMA: {
      if (i < begin) { dst[i] = 0; return; }
      if (i === begin) { dst[i] = src[i]; return; }
      const k = 2 / (1 + period);
      dst[i] = src[i] * k + dst[i - 1] * (1 - k);
      return;
    }
    case MODE.SMMA: {
      if (i < first) { dst[i] = 0; return; }
      if (i === first) { let s = 0; for (let j = begin; j <= first; j++) s += src[j]; dst[i] = s / period; return; }
      dst[i] = (dst[i - 1] * (period - 1) + src[i]) / period;
      return;
    }
    case MODE.LWMA: {
      if (i < first) { dst[i] = 0; return; }
      let sum = 0;
      const wsum = period * (period + 1) / 2;
      for (let j = 0; j < period; j++) sum += (period - j) * src[i - j];
      dst[i] = sum / wsum;
      return;
    }
    default: { // SMA
      if (i < first) { dst[i] = 0; return; }
      if (i === first) { let s = 0; for (let j = begin; j <= first; j++) s += src[j]; dst[i] = s / period; return; }
      dst[i] = dst[i - 1] + (src[i] - src[i - period]) / period;
    }
  }
}
function highest(a, period, i) { let m = -Infinity; for (let j = Math.max(0, i - period + 1); j <= i; j++) if (a[j] > m) m = a[j]; return m; }
function lowest(a, period, i) { let m = Infinity; for (let j = Math.max(0, i - period + 1); j <= i; j++) if (a[j] < m) m = a[j]; return m; }
const buf = (n) => new Float64Array(n);

/**
 * Create an indicator. s = TFSeries; src = optional external price array provider {arr, ensure()} for indicator-on-indicator.
 * Returns { name, bufs, nb, shifts, calc(from,to), plots, window, levels, digits }
 */
export function createIndicator(kind, p, s, ext) {
  const n = s.n;
  const H = s.h, L = s.l, C = s.c, O = s.o, V = s.v;
  const srcOf = (applied) => {
    if (ext) return { arr: ext.arr, fill() {} };
    return priceSource(s, applied);
  };
  const I = { name: kind, bufs: [], nb: 1, shifts: [], plots: [], window: 'main', levels: [], digits: null };
  const P = (buffer, type, color, label, extra = {}) => I.plots.push({ buffer, type, color, label, width: 1, ...extra });
  switch (kind) {
    case 'MA': {
      const [period, shift, method, applied] = p;
      const src = srcOf(applied); const b = buf(n);
      I.bufs = [b]; I.shifts = [shift]; I.name = `MA(${period})`;
      I.calc = (f, t) => { src.fill(f, t); for (let i = f; i <= t; i++) maStep(method, period, src.arr, b, i); };
      P(0, 'line', 0xff0000, I.name);
      break;
    }
    case 'RSI': {
      const [period, applied] = p;
      const src = srcOf(applied); const r = buf(n), pos = buf(n), neg = buf(n);
      I.bufs = [r]; I.name = `RSI(${period})`; I.window = 'sep'; I.levels = [30, 70]; I.min = 0; I.max = 100; I.digits = 2;
      I.calc = (f, t) => {
        src.fill(Math.max(0, f - 1), t);
        const a = src.arr;
        for (let i = f; i <= t; i++) {
          if (i < period) { r[i] = 0; pos[i] = 0; neg[i] = 0; continue; }
          if (i === period) {
            let sp = 0, sn = 0;
            for (let j = 1; j <= period; j++) { const d = a[j] - a[j - 1]; if (d > 0) sp += d; else sn -= d; }
            pos[i] = sp / period; neg[i] = sn / period;
          } else {
            const d = a[i] - a[i - 1];
            pos[i] = (pos[i - 1] * (period - 1) + (d > 0 ? d : 0)) / period;
            neg[i] = (neg[i - 1] * (period - 1) + (d < 0 ? -d : 0)) / period;
          }
          r[i] = neg[i] !== 0 ? 100 - 100 / (1 + pos[i] / neg[i]) : pos[i] !== 0 ? 100 : 50;
        }
      };
      P(0, 'line', 0xff901e, I.name);
      break;
    }
    case 'MACD': case 'OsMA': {
      const [fast, slow, signal, applied] = p;
      const src = srcOf(applied); const ef = buf(n), es = buf(n), m = buf(n), sg = buf(n), os = buf(n);
      I.window = 'sep';
      I.calc = (f, t) => {
        src.fill(f, t);
        for (let i = f; i <= t; i++) {
          maStep(MODE.EMA, fast, src.arr, ef, i); maStep(MODE.EMA, slow, src.arr, es, i);
          m[i] = ef[i] - es[i];
          maStep(MODE.SMA, signal, m, sg, i);
          os[i] = m[i] - sg[i];
        }
      };
      if (kind === 'MACD') { I.bufs = [m, sg]; I.nb = 2; I.name = `MACD(${fast},${slow},${signal})`; P(0, 'hist', 0xc0c0c0, 'MACD'); P(1, 'line', 0x0000ff, 'Signal', { style: 2 }); }
      else { I.bufs = [os]; I.name = `OsMA(${fast},${slow},${signal})`; P(0, 'hist', 0xc0c0c0, I.name); }
      break;
    }
    case 'Bands': {
      const [period, shift, dev, applied] = p;
      const src = srcOf(applied); const mid = buf(n), up = buf(n), lo = buf(n);
      I.bufs = [mid, up, lo]; I.nb = 3; I.shifts = [shift, shift, shift]; I.name = `Bands(${period},${dev})`;
      I.calc = (f, t) => {
        src.fill(Math.max(0, f - period), t);
        const a = src.arr;
        for (let i = f; i <= t; i++) {
          if (i < period - 1) { mid[i] = 0; up[i] = 0; lo[i] = 0; continue; }
          let s = 0; for (let j = 0; j < period; j++) s += a[i - j];
          const ma = s / period;
          let sd = 0; for (let j = 0; j < period; j++) { const d = a[i - j] - ma; sd += d * d; }
          sd = Math.sqrt(sd / period);
          mid[i] = ma; up[i] = ma + dev * sd; lo[i] = ma - dev * sd;
        }
      };
      P(0, 'line', 0x8b8b00, 'Middle'); P(1, 'line', 0x8b8b00, 'Upper'); P(2, 'line', 0x8b8b00, 'Lower');
      break;
    }
    case 'ATR': {
      const [period] = p;
      const tr = buf(n), atr = buf(n);
      I.bufs = [atr]; I.name = `ATR(${period})`; I.window = 'sep';
      I.calc = (f, t) => {
        for (let i = f; i <= t; i++) {
          tr[i] = i === 0 ? 0 : Math.max(H[i], C[i - 1]) - Math.min(L[i], C[i - 1]);
          if (i < period) { atr[i] = 0; continue; }
          if (i === period) { let s = 0; for (let j = 1; j <= period; j++) s += j === i ? tr[i] : (Math.max(H[j], C[j - 1]) - Math.min(L[j], C[j - 1])); atr[i] = s / period; continue; }
          atr[i] = atr[i - 1] + (tr[i] - tr[i - period]) / period;
        }
      };
      P(0, 'line', 0xff901e, I.name);
      break;
    }
    case 'Stochastic': {
      const [K, D, slowing, method, field] = p;
      const hh = buf(n), ll = buf(n), main = buf(n), sig = buf(n);
      const HI = field === 1 ? C : H, LO = field === 1 ? C : L;
      I.bufs = [main, sig]; I.nb = 2; I.name = `Stoch(${K},${D},${slowing})`; I.window = 'sep'; I.levels = [20, 80]; I.min = 0; I.max = 100; I.digits = 2;
      I.calc = (f, t) => {
        for (let i = f; i <= t; i++) {
          if (i < K - 1) { hh[i] = 0; ll[i] = 0; main[i] = 0; sig[i] = 0; continue; }
          let mn = 1e300, mx = -1e300;
          for (let k = i - K + 1; k <= i; k++) { if (LO[k] < mn) mn = LO[k]; if (HI[k] > mx) mx = HI[k]; }
          ll[i] = mn; hh[i] = mx;
          if (i < K - 1 + slowing - 1) { main[i] = 0; sig[i] = 0; continue; }
          let sl = 0, sh = 0;
          for (let k = i - slowing + 1; k <= i; k++) { sl += C[k] - ll[k]; sh += hh[k] - ll[k]; }
          main[i] = sh === 0 ? 100 : sl / sh * 100;
          maStep(method, D, main, sig, i, K - 1 + slowing - 1);
        }
      };
      P(0, 'line', 0x20b2aa, 'Main'); P(1, 'line', 0x0000ff, 'Signal', { style: 2 });
      break;
    }
    case 'CCI': {
      const [period, applied] = p;
      const src = srcOf(applied || 6); const cci = buf(n);
      I.bufs = [cci]; I.name = `CCI(${period})`; I.window = 'sep'; I.levels = [-100, 100];
      I.calc = (f, t) => {
        src.fill(Math.max(0, f - period), t);
        const a = src.arr;
        for (let i = f; i <= t; i++) {
          if (i < period - 1) { cci[i] = 0; continue; }
          let s = 0; for (let j = 0; j < period; j++) s += a[i - j];
          const ma = s / period;
          let d = 0; for (let j = 0; j < period; j++) d += Math.abs(a[i - j] - ma);
          d *= 0.015 / period;
          cci[i] = d !== 0 ? (a[i] - ma) / d : 0;
        }
      };
      P(0, 'line', 0x20b2aa, I.name);
      break;
    }
    case 'ADX': {
      const [period] = p;
      const adx = buf(n), pdi = buf(n), ndi = buf(n), pd = buf(n), nd = buf(n), tmp = buf(n);
      I.bufs = [adx, pdi, ndi]; I.nb = 3; I.name = `ADX(${period})`; I.window = 'sep';
      const k = 2 / (period + 1);
      I.calc = (f, t) => {
        for (let i = f; i <= t; i++) {
          if (i === 0) { adx[0] = pdi[0] = ndi[0] = pd[0] = nd[0] = tmp[0] = 0; continue; }
          let tp = H[i] - H[i - 1], tn = L[i - 1] - L[i];
          if (tp < 0) tp = 0; if (tn < 0) tn = 0;
          if (tp > tn) tn = 0; else if (tp < tn) tp = 0; else { tp = 0; tn = 0; }
          const tr = Math.max(Math.max(Math.abs(H[i] - L[i]), Math.abs(H[i] - C[i - 1])), Math.abs(L[i] - C[i - 1]));
          if (tr !== 0) { pd[i] = 100 * tp / tr; nd[i] = 100 * tn / tr; } else { pd[i] = 0; nd[i] = 0; }
          pdi[i] = pd[i] * k + pdi[i - 1] * (1 - k);
          ndi[i] = nd[i] * k + ndi[i - 1] * (1 - k);
          const sum = pdi[i] + ndi[i];
          tmp[i] = sum !== 0 ? 100 * Math.abs((pdi[i] - ndi[i]) / sum) : 0;
          adx[i] = tmp[i] * k + adx[i - 1] * (1 - k);
        }
      };
      P(0, 'line', 0x20b2aa, 'ADX', { width: 2 }); P(1, 'line', 0x32cd32, '+DI', { style: 2 }); P(2, 'line', 0x2f4fff, '-DI', { style: 2 });
      break;
    }
    case 'ADXWilder': {
      const [period] = p;
      const adx = buf(n), pdi = buf(n), ndi = buf(n), str = buf(n), spd = buf(n), snd = buf(n), dx = buf(n);
      I.bufs = [adx, pdi, ndi]; I.nb = 3; I.name = `ADX Wilder(${period})`; I.window = 'sep';
      I.calc = (f, t) => {
        for (let i = f; i <= t; i++) {
          if (i === 0) { adx[0] = pdi[0] = ndi[0] = str[0] = spd[0] = snd[0] = dx[0] = 0; continue; }
          const up = H[i] - H[i - 1], dn = L[i - 1] - L[i];
          const pdm = up > dn && up > 0 ? up : 0, ndm = dn > up && dn > 0 ? dn : 0;
          const tr = Math.max(H[i], C[i - 1]) - Math.min(L[i], C[i - 1]);
          if (i <= period) { str[i] = str[i - 1] + tr; spd[i] = spd[i - 1] + pdm; snd[i] = snd[i - 1] + ndm; }
          else { str[i] = str[i - 1] - str[i - 1] / period + tr; spd[i] = spd[i - 1] - spd[i - 1] / period + pdm; snd[i] = snd[i - 1] - snd[i - 1] / period + ndm; }
          pdi[i] = str[i] ? 100 * spd[i] / str[i] : 0; ndi[i] = str[i] ? 100 * snd[i] / str[i] : 0;
          const s2 = pdi[i] + ndi[i];
          dx[i] = s2 ? 100 * Math.abs(pdi[i] - ndi[i]) / s2 : 0;
          if (i < 2 * period) { adx[i] = i === 2 * period - 1 ? (() => { let s = 0; for (let j = period; j <= i; j++) s += dx[j]; return s / period; })() : 0; }
          else adx[i] = (adx[i - 1] * (period - 1) + dx[i]) / period;
        }
      };
      P(0, 'line', 0x20b2aa, 'ADX', { width: 2 }); P(1, 'line', 0x32cd32, '+DI', { style: 2 }); P(2, 'line', 0x2f4fff, '-DI', { style: 2 });
      break;
    }
    case 'WPR': {
      const [period] = p;
      const w = buf(n);
      I.bufs = [w]; I.name = `WPR(${period})`; I.window = 'sep'; I.levels = [-20, -80]; I.min = -100; I.max = 0; I.digits = 2;
      I.calc = (f, t) => {
        for (let i = f; i <= t; i++) {
          if (i < period - 1) { w[i] = 0; continue; }
          const mx = highest(H, period, i), mn = lowest(L, period, i);
          w[i] = mx !== mn ? -(mx - C[i]) * 100 / (mx - mn) : (i > 0 ? w[i - 1] : 0);
        }
      };
      P(0, 'line', 0x20b2aa, I.name);
      break;
    }
    case 'Momentum': {
      const [period, applied] = p;
      const src = srcOf(applied); const m = buf(n);
      I.bufs = [m]; I.name = `Momentum(${period})`; I.window = 'sep'; I.levels = [100];
      I.calc = (f, t) => { src.fill(Math.max(0, f - period), t); const a = src.arr; for (let i = f; i <= t; i++) m[i] = i < period || a[i - period] === 0 ? 0 : a[i] * 100 / a[i - period]; };
      P(0, 'line', 0x20b2aa, I.name);
      break;
    }
    case 'SAR': {
      const [step, maxAf] = p;
      const sar = buf(n), ep = buf(n), af = buf(n), dir = buf(n);
      I.bufs = [sar]; I.name = `SAR(${step},${maxAf})`;
      I.calc = (f, t) => {
        for (let i = f; i <= t; i++) {
          if (i === 0) { sar[0] = L[0]; ep[0] = H[0]; af[0] = step; dir[0] = 1; continue; }
          if (i === 1) {
            const long = C[1] >= C[0];
            dir[1] = long ? 1 : -1; sar[1] = long ? Math.min(L[0], L[1]) : Math.max(H[0], H[1]); ep[1] = long ? Math.max(H[0], H[1]) : Math.min(L[0], L[1]); af[1] = step; continue;
          }
          let d = dir[i - 1], a = af[i - 1], e = ep[i - 1];
          let s = sar[i - 1] + a * (e - sar[i - 1]);
          if (d > 0) {
            s = Math.min(s, L[i - 1], L[i - 2]);
            if (L[i] < s) { d = -1; s = e; e = L[i]; a = step; }
            else if (H[i] > e) { e = H[i]; a = Math.min(a + step, maxAf); }
          } else {
            s = Math.max(s, H[i - 1], H[i - 2]);
            if (H[i] > s) { d = 1; s = e; e = H[i]; a = step; }
            else if (L[i] < e) { e = L[i]; a = Math.min(a + step, maxAf); }
          }
          sar[i] = s; dir[i] = d; af[i] = a; ep[i] = e;
        }
      };
      P(0, 'arrow', 0x00ff00, I.name, { arrow: 159 });
      break;
    }
    case 'Envelopes': {
      const [period, shift, method, applied, dev] = p;
      const src = srcOf(applied); const ma = buf(n), up = buf(n), lo = buf(n);
      I.bufs = [up, lo]; I.nb = 2; I.shifts = [shift, shift]; I.name = `Envelopes(${period},${dev})`;
      I.calc = (f, t) => { src.fill(f, t); for (let i = f; i <= t; i++) { maStep(method, period, src.arr, ma, i); up[i] = ma[i] * (1 + dev / 100); lo[i] = ma[i] * (1 - dev / 100); } };
      P(0, 'line', 0x0000ff, 'Upper'); P(1, 'line', 0xff0000, 'Lower');
      break;
    }
    case 'StdDev': {
      const [period, shift, method, applied] = p;
      const src = srcOf(applied); const ma = buf(n), sd = buf(n);
      I.bufs = [sd]; I.shifts = [shift]; I.name = `StdDev(${period})`; I.window = 'sep';
      I.calc = (f, t) => {
        src.fill(Math.max(0, f - period), t); const a = src.arr;
        for (let i = f; i <= t; i++) {
          maStep(method, period, a, ma, i);
          if (i < period - 1) { sd[i] = 0; continue; }
          let s = 0; for (let j = 0; j < period; j++) { const d = a[i - j] - ma[i]; s += d * d; }
          sd[i] = Math.sqrt(s / period);
        }
      };
      P(0, 'line', 0x0000ff, I.name);
      break;
    }
    case 'DEMA': case 'TEMA': {
      const [period, shift, applied] = p;
      const src = srcOf(applied); const e1 = buf(n), e2 = buf(n), e3 = buf(n), out = buf(n);
      I.bufs = [out]; I.shifts = [shift]; I.name = `${kind}(${period})`;
      I.calc = (f, t) => {
        src.fill(f, t);
        for (let i = f; i <= t; i++) {
          maStep(MODE.EMA, period, src.arr, e1, i, 0);
          maStep(MODE.EMA, period, e1, e2, i, period - 1);
          if (kind === 'DEMA') out[i] = i >= 2 * period - 2 ? 2 * e1[i] - e2[i] : 0;
          else { maStep(MODE.EMA, period, e2, e3, i, 2 * period - 2); out[i] = i >= 3 * period - 3 ? 3 * e1[i] - 3 * e2[i] + e3[i] : 0; }
        }
      };
      P(0, 'line', 0x0000ff, I.name);
      break;
    }
    case 'TriX': {
      const [period, applied] = p;
      const src = srcOf(applied); const e1 = buf(n), e2 = buf(n), e3 = buf(n), out = buf(n);
      I.bufs = [out]; I.name = `TRIX(${period})`; I.window = 'sep';
      I.calc = (f, t) => {
        src.fill(f, t);
        for (let i = f; i <= t; i++) {
          maStep(MODE.EMA, period, src.arr, e1, i, 0); maStep(MODE.EMA, period, e1, e2, i, period - 1); maStep(MODE.EMA, period, e2, e3, i, 2 * period - 2);
          out[i] = i > 3 * period - 3 && e3[i - 1] !== 0 ? (e3[i] - e3[i - 1]) / e3[i - 1] : 0;
        }
      };
      P(0, 'line', 0xff0000, I.name);
      break;
    }
    case 'AO': case 'AC': {
      const med = buf(n), f5 = buf(n), s34 = buf(n), ao = buf(n), ac = buf(n), sma5 = buf(n), col = buf(n);
      I.window = 'sep';
      I.calc = (f, t) => {
        for (let i = f; i <= t; i++) {
          med[i] = (H[i] + L[i]) / 2;
          maStep(MODE.SMA, 5, med, f5, i); maStep(MODE.SMA, 34, med, s34, i);
          ao[i] = i >= 33 ? f5[i] - s34[i] : 0;
          maStep(MODE.SMA, 5, ao, sma5, i, 33);
          ac[i] = i >= 37 ? ao[i] - sma5[i] : 0;
          const v = kind === 'AO' ? ao : ac;
          col[i] = i > 0 && v[i] < v[i - 1] ? 1 : 0;
        }
      };
      I.bufs = [kind === 'AO' ? ao : ac, col]; I.nb = 2; I.name = kind;
      P(0, 'chist', [0x008000, 0x0000ff], kind, { colorBuffer: 1 });
      break;
    }
    case 'Fractals': {
      const up = buf(n), dn = buf(n);
      I.bufs = [up, dn]; I.nb = 2; I.name = 'Fractals';
      I.calc = (f, t) => {
        const rt = t + 1;
        for (let i = Math.max(0, f - 3); i <= t; i++) {
          if (i < 2 || i >= rt - 3) { up[i] = EMPTY; dn[i] = EMPTY; continue; }
          up[i] = H[i] > H[i + 1] && H[i] > H[i + 2] && H[i] >= H[i - 1] && H[i] >= H[i - 2] ? H[i] : EMPTY;
          dn[i] = L[i] < L[i + 1] && L[i] < L[i + 2] && L[i] <= L[i - 1] && L[i] <= L[i - 2] ? L[i] : EMPTY;
        }
      };
      P(0, 'arrow', 0x808080, 'Fractal Up', { arrow: 217, arrowShift: -10 }); P(1, 'arrow', 0x808080, 'Fractal Down', { arrow: 218, arrowShift: 10 });
      break;
    }
    case 'Ichimoku': {
      const [tk, kj, sk] = p;
      const ten = buf(n), kij = buf(n), sa = buf(n), sb = buf(n), chi = buf(n);
      I.bufs = [ten, kij, sa, sb, chi]; I.nb = 5; I.shifts = [0, 0, kj, kj, -kj]; I.name = `Ichimoku(${tk},${kj},${sk})`;
      I.calc = (f, t) => {
        for (let i = f; i <= t; i++) {
          ten[i] = (highest(H, tk, i) + lowest(L, tk, i)) / 2;
          kij[i] = (highest(H, kj, i) + lowest(L, kj, i)) / 2;
          sa[i] = (ten[i] + kij[i]) / 2;
          sb[i] = (highest(H, sk, i) + lowest(L, sk, i)) / 2;
          chi[i] = C[i];
        }
      };
      P(0, 'line', 0x0000ff, 'Tenkan-sen'); P(1, 'line', 0x0000ff, 'Kijun-sen'); P(2, 'line', 0x2020ff, 'Senkou Span A', { style: 2 }); P(3, 'line', 0xff2020, 'Senkou Span B', { style: 2 }); P(4, 'line', 0x00ff00, 'Chikou Span');
      break;
    }
    case 'MFI': {
      const [period] = p;
      const m = buf(n), tp = buf(n);
      I.bufs = [m]; I.name = `MFI(${period})`; I.window = 'sep'; I.levels = [20, 80]; I.min = 0; I.max = 100;
      I.calc = (f, t) => {
        for (let i = Math.max(0, f - period); i <= t; i++) tp[i] = (H[i] + L[i] + C[i]) / 3;
        for (let i = f; i <= t; i++) {
          if (i < period) { m[i] = 0; continue; }
          let pos = 0, neg = 0;
          for (let j = i - period + 1; j <= i; j++) { if (tp[j] > tp[j - 1]) pos += tp[j] * V[j]; else if (tp[j] < tp[j - 1]) neg += tp[j] * V[j]; }
          m[i] = neg !== 0 ? 100 - 100 / (1 + pos / neg) : 100;
        }
      };
      P(0, 'line', 0x1e90ff, I.name);
      break;
    }
    case 'OBV': {
      const o = buf(n);
      I.bufs = [o]; I.name = 'OBV'; I.window = 'sep';
      I.calc = (f, t) => { for (let i = f; i <= t; i++) o[i] = i === 0 ? V[0] : C[i] > C[i - 1] ? o[i - 1] + V[i] : C[i] < C[i - 1] ? o[i - 1] - V[i] : o[i - 1]; };
      P(0, 'line', 0x1e90ff, 'OBV');
      break;
    }
    case 'RVI': {
      const [period] = p;
      const main = buf(n), sig = buf(n);
      I.bufs = [main, sig]; I.nb = 2; I.name = `RVI(${period})`; I.window = 'sep';
      I.calc = (f, t) => {
        for (let i = f; i <= t; i++) {
          if (i < period + 3) { main[i] = 0; sig[i] = 0; continue; }
          let num = 0, den = 0;
          for (let j = i; j > i - period; j--) {
            num += ((C[j] - O[j]) + 2 * (C[j - 1] - O[j - 1]) + 2 * (C[j - 2] - O[j - 2]) + (C[j - 3] - O[j - 3])) / 6;
            den += ((H[j] - L[j]) + 2 * (H[j - 1] - L[j - 1]) + 2 * (H[j - 2] - L[j - 2]) + (H[j - 3] - L[j - 3])) / 6;
          }
          main[i] = den !== 0 ? num / den : num;
          sig[i] = i >= period + 6 ? (main[i] + 2 * main[i - 1] + 2 * main[i - 2] + main[i - 3]) / 6 : 0;
        }
      };
      P(0, 'line', 0x008000, 'RVI'); P(1, 'line', 0x0000ff, 'Signal');
      break;
    }
    case 'Force': {
      const [period, method] = p;
      const ma = buf(n), fo = buf(n);
      I.bufs = [fo]; I.name = `Force(${period})`; I.window = 'sep';
      I.calc = (f, t) => { for (let i = f; i <= t; i++) { maStep(method, period, C, ma, i); fo[i] = i > 0 && i >= period ? (ma[i] - ma[i - 1]) * V[i] : 0; } };
      P(0, 'line', 0x1e90ff, I.name);
      break;
    }
    case 'Bears': case 'Bulls': {
      const [period] = p;
      const ema = buf(n), out = buf(n);
      I.bufs = [out]; I.name = `${kind}(${period})`; I.window = 'sep';
      I.calc = (f, t) => { for (let i = f; i <= t; i++) { maStep(MODE.EMA, period, C, ema, i); out[i] = (kind === 'Bears' ? L[i] : H[i]) - ema[i]; } };
      P(0, 'hist', 0xc0c0c0, I.name);
      break;
    }
    case 'DeMarker': {
      const [period] = p;
      const mx = buf(n), mn = buf(n), smx = buf(n), smn = buf(n), dm = buf(n);
      I.bufs = [dm]; I.name = `DeMarker(${period})`; I.window = 'sep'; I.levels = [0.3, 0.7]; I.min = 0; I.max = 1;
      I.calc = (f, t) => {
        for (let i = f; i <= t; i++) {
          if (i === 0) { mx[0] = mn[0] = 0; } else { const a = H[i] - H[i - 1], b = L[i - 1] - L[i]; mx[i] = a > 0 ? a : 0; mn[i] = b > 0 ? b : 0; }
          maStep(MODE.SMA, period, mx, smx, i); maStep(MODE.SMA, period, mn, smn, i);
          const s = smx[i] + smn[i];
          dm[i] = s !== 0 ? smx[i] / s : 0;
        }
      };
      P(0, 'line', 0x1e90ff, I.name);
      break;
    }
    case 'Alligator': case 'Gator': {
      const [jp, js, tp, ts, lp, ls, method, applied] = p;
      const src = srcOf(applied || 5); const jaw = buf(n), teeth = buf(n), lips = buf(n);
      I.calc = (f, t) => { src.fill(f, t); for (let i = f; i <= t; i++) { maStep(method, jp, src.arr, jaw, i); maStep(method, tp, src.arr, teeth, i); maStep(method, lp, src.arr, lips, i); } };
      if (kind === 'Alligator') {
        I.bufs = [jaw, teeth, lips]; I.nb = 3; I.shifts = [js, ts, ls]; I.name = `Alligator(${jp},${tp},${lp})`;
        P(0, 'line', 0xff0000, 'Jaws'); P(1, 'line', 0x0000ff, 'Teeth'); P(2, 'line', 0x00ff00, 'Lips');
      } else {
        const up = buf(n), upc = buf(n), dn = buf(n), dnc = buf(n);
        const base = I.calc;
        I.calc = (f, t) => {
          base(f, t);
          for (let i = f; i <= t; i++) {
            const ij = i - js, it = i - ts, il = i - ls;
            up[i] = ij >= 0 && it >= 0 ? Math.abs(jaw[ij] - teeth[it]) : 0;
            dn[i] = it >= 0 && il >= 0 ? -Math.abs(teeth[it] - lips[il]) : 0;
            upc[i] = i > 0 && up[i] < up[i - 1] ? 1 : 0; dnc[i] = i > 0 && dn[i] > dn[i - 1] ? 1 : 0;
          }
        };
        I.bufs = [up, upc, dn, dnc]; I.nb = 4; I.name = 'Gator'; I.window = 'sep';
        P(0, 'chist', [0x008000, 0x0000ff], 'Up', { colorBuffer: 1 }); P(2, 'chist', [0x008000, 0x0000ff], 'Down', { colorBuffer: 3 });
      }
      break;
    }
    case 'AMA': {
      const [period, fastP, slowP, shift, applied] = p;
      const src = srcOf(applied); const ama = buf(n);
      const fsc = 2 / (fastP + 1), ssc = 2 / (slowP + 1);
      I.bufs = [ama]; I.shifts = [shift]; I.name = `AMA(${period},${fastP},${slowP})`;
      I.calc = (f, t) => {
        src.fill(Math.max(0, f - period - 1), t); const a = src.arr;
        for (let i = f; i <= t; i++) {
          if (i < period) { ama[i] = i === period - 1 ? a[i] : 0; continue; }
          const sig = Math.abs(a[i] - a[i - period]);
          let noise = 0; for (let j = i - period + 1; j <= i; j++) noise += Math.abs(a[j] - a[j - 1]);
          const er = noise !== 0 ? sig / noise : 0;
          const sc = Math.pow(er * (fsc - ssc) + ssc, 2);
          ama[i] = ama[i - 1] + sc * (a[i] - ama[i - 1]);
        }
      };
      P(0, 'line', 0xff0000, I.name);
      break;
    }
    case 'FrAMA': {
      const [period, shift, applied] = p;
      const src = srcOf(applied); const fr = buf(n);
      I.bufs = [fr]; I.shifts = [shift]; I.name = `FrAMA(${period})`;
      I.calc = (f, t) => {
        src.fill(f, t); const a = src.arr;
        for (let i = f; i <= t; i++) {
          if (i < 2 * period - 1) { fr[i] = a[i]; continue; }
          const n1 = (highest(H, period, i) - lowest(L, period, i)) / period;
          const n2 = (highest(H, period, i - period) - lowest(L, period, i - period)) / period;
          const n3 = (highest(H, 2 * period, i) - lowest(L, 2 * period, i)) / (2 * period);
          let alpha = 0.01;
          if (n1 > 0 && n2 > 0 && n3 > 0) { const d = (Math.log(n1 + n2) - Math.log(n3)) / Math.LN2; alpha = Math.exp(-4.6 * (d - 1)); }
          if (alpha < 0.01) alpha = 0.01; if (alpha > 1) alpha = 1;
          fr[i] = alpha * a[i] + (1 - alpha) * fr[i - 1];
        }
      };
      P(0, 'line', 0x0000ff, I.name);
      break;
    }
    case 'VIDyA': {
      const [cmoP, emaP, shift, applied] = p;
      const src = srcOf(applied); const v = buf(n);
      const k = 2 / (emaP + 1);
      I.bufs = [v]; I.shifts = [shift]; I.name = `VIDyA(${cmoP},${emaP})`;
      I.calc = (f, t) => {
        src.fill(Math.max(0, f - cmoP - 1), t); const a = src.arr;
        for (let i = f; i <= t; i++) {
          if (i < cmoP) { v[i] = a[i]; continue; }
          let up = 0, dn = 0;
          for (let j = i - cmoP + 1; j <= i; j++) { const d = a[j] - a[j - 1]; if (d > 0) up += d; else dn -= d; }
          const cmo = up + dn !== 0 ? Math.abs((up - dn) / (up + dn)) : 0;
          v[i] = a[i] * k * cmo + v[i - 1] * (1 - k * cmo);
        }
      };
      P(0, 'line', 0x0000ff, I.name);
      break;
    }
    case 'Volumes': case 'BWMFI': {
      const out = buf(n), col = buf(n);
      I.bufs = [out, col]; I.nb = 2; I.name = kind === 'Volumes' ? 'Volumes' : 'MFI (BW)'; I.window = 'sep';
      I.calc = (f, t) => {
        for (let i = f; i <= t; i++) {
          out[i] = kind === 'Volumes' ? V[i] : (V[i] ? (H[i] - L[i]) / V[i] : (i ? out[i - 1] : 0));
          col[i] = i > 0 && out[i] < out[i - 1] ? 1 : 0;
        }
      };
      P(0, 'chist', [0x008000, 0x0000ff], I.name, { colorBuffer: 1 });
      break;
    }
    case 'AD': case 'Chaikin': {
      const ad = buf(n);
      const calcAD = (i) => { const r = H[i] - L[i]; const v = r !== 0 ? ((C[i] - L[i]) - (H[i] - C[i])) / r * V[i] : 0; ad[i] = (i > 0 ? ad[i - 1] : 0) + v; };
      if (kind === 'AD') {
        I.bufs = [ad]; I.name = 'A/D'; I.window = 'sep';
        I.calc = (f, t) => { for (let i = f; i <= t; i++) calcAD(i); };
        P(0, 'line', 0x1e90ff, 'A/D');
      } else {
        const [fastP, slowP, method] = p;
        const fm = buf(n), sm = buf(n), ch = buf(n);
        I.bufs = [ch]; I.name = `Chaikin(${fastP},${slowP})`; I.window = 'sep';
        I.calc = (f, t) => { for (let i = f; i <= t; i++) { calcAD(i); maStep(method, fastP, ad, fm, i); maStep(method, slowP, ad, sm, i); ch[i] = fm[i] - sm[i]; } };
        P(0, 'line', 0x1e90ff, I.name);
      }
      break;
    }
    default:
      throw new Error('unknown indicator ' + kind);
  }
  if (!I.shifts.length) I.shifts = I.bufs.map(() => 0);
  while (I.shifts.length < I.bufs.length) I.shifts.push(0);
  I.nb = I.bufs.length;
  return I;
}
