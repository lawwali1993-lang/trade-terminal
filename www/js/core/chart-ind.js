// Chart indicators: MT5 built-ins, MQL5 custom indicators (compiled from the library) and TradingView Pine scripts.
import { createIndicator } from '../engine/indicators.js';
import { Market, createProgram } from '../engine/runtime.js';
import { colorCss } from '../mql/runtime-core.js';
import { PineRuntime } from '../pine/runtime.js';
import { parse as parsePine } from '../pine/parser.js';
import { parseTf } from '../data/aggregate.js';

export const EMPTY = 1.7976931348623157e308;
const isEmpty = (v, ev) => v === undefined || v === null || v !== v || v === ev || v === EMPTY || Math.abs(v) >= 1e300;

// MT5 built-in indicators available from the chart menu
// params: [label, key, default, type]  type: int|double|ma|price|sto
export const BUILTINS = [
  { kind: 'MA', name: 'Moving Average', ar: 'المتوسط المتحرك', params: [['الفترة', 'period', 20, 'int'], ['الإزاحة', 'shift', 0, 'int'], ['الطريقة', 'method', 0, 'ma'], ['السعر', 'price', 1, 'price']] },
  { kind: 'Bands', name: 'Bollinger Bands', ar: 'بولينجر باند', params: [['الفترة', 'period', 20, 'int'], ['الإزاحة', 'shift', 0, 'int'], ['الانحراف', 'dev', 2, 'double'], ['السعر', 'price', 1, 'price']] },
  { kind: 'Envelopes', name: 'Envelopes', ar: 'الأغلفة', params: [['الفترة', 'period', 14, 'int'], ['الإزاحة', 'shift', 0, 'int'], ['الطريقة', 'method', 0, 'ma'], ['السعر', 'price', 1, 'price'], ['الانحراف %', 'dev', 0.1, 'double']] },
  { kind: 'Ichimoku', name: 'Ichimoku Kinko Hyo', ar: 'إيشيموكو', params: [['تينكان', 'a', 9, 'int'], ['كيجون', 'b', 26, 'int'], ['سينكو', 'c', 52, 'int']] },
  { kind: 'SAR', name: 'Parabolic SAR', ar: 'بارابوليك سار', params: [['الخطوة', 'step', 0.02, 'double'], ['الحد الأقصى', 'max', 0.2, 'double']] },
  { kind: 'Alligator', name: 'Alligator', ar: 'التمساح', params: [['فك', 'jp', 13, 'int'], ['إزاحة الفك', 'js', 8, 'int'], ['أسنان', 'tp', 8, 'int'], ['إزاحة الأسنان', 'ts', 5, 'int'], ['شفاه', 'lp', 5, 'int'], ['إزاحة الشفاه', 'ls', 3, 'int'], ['الطريقة', 'method', 2, 'ma'], ['السعر', 'price', 5, 'price']] },
  { kind: 'Fractals', name: 'Fractals', ar: 'الفراكتلات', params: [] },
  { kind: 'DEMA', name: 'Double EMA', ar: 'DEMA', params: [['الفترة', 'period', 14, 'int'], ['الإزاحة', 'shift', 0, 'int'], ['السعر', 'price', 1, 'price']] },
  { kind: 'TEMA', name: 'Triple EMA', ar: 'TEMA', params: [['الفترة', 'period', 14, 'int'], ['الإزاحة', 'shift', 0, 'int'], ['السعر', 'price', 1, 'price']] },
  { kind: 'AMA', name: 'Adaptive MA', ar: 'AMA', params: [['الفترة', 'period', 9, 'int'], ['السريع', 'fast', 2, 'int'], ['البطيء', 'slow', 30, 'int'], ['الإزاحة', 'shift', 0, 'int'], ['السعر', 'price', 1, 'price']] },
  { kind: 'FrAMA', name: 'Fractal Adaptive MA', ar: 'FrAMA', params: [['الفترة', 'period', 14, 'int'], ['الإزاحة', 'shift', 0, 'int'], ['السعر', 'price', 1, 'price']] },
  { kind: 'VIDyA', name: 'VIDYA', ar: 'VIDYA', params: [['CMO', 'cmo', 9, 'int'], ['EMA', 'ema', 12, 'int'], ['الإزاحة', 'shift', 0, 'int'], ['السعر', 'price', 1, 'price']] },
  { kind: 'RSI', name: 'Relative Strength Index', ar: 'مؤشر القوة النسبية', params: [['الفترة', 'period', 14, 'int'], ['السعر', 'price', 1, 'price']] },
  { kind: 'MACD', name: 'MACD', ar: 'الماكد', params: [['السريع', 'fast', 12, 'int'], ['البطيء', 'slow', 26, 'int'], ['الإشارة', 'signal', 9, 'int'], ['السعر', 'price', 1, 'price']] },
  { kind: 'Stochastic', name: 'Stochastic Oscillator', ar: 'ستوكاستيك', params: [['%K', 'k', 5, 'int'], ['%D', 'd', 3, 'int'], ['التباطؤ', 'slowing', 3, 'int'], ['الطريقة', 'method', 0, 'ma'], ['حقل السعر', 'field', 0, 'sto']] },
  { kind: 'ATR', name: 'Average True Range', ar: 'متوسط المدى الحقيقي', params: [['الفترة', 'period', 14, 'int']] },
  { kind: 'CCI', name: 'Commodity Channel Index', ar: 'CCI', params: [['الفترة', 'period', 14, 'int'], ['السعر', 'price', 6, 'price']] },
  { kind: 'ADX', name: 'Average Directional Index', ar: 'ADX', params: [['الفترة', 'period', 14, 'int']] },
  { kind: 'ADXWilder', name: 'ADX Wilder', ar: 'ADX وايلدر', params: [['الفترة', 'period', 14, 'int']] },
  { kind: 'WPR', name: "Williams' Percent Range", ar: 'ويليامز %R', params: [['الفترة', 'period', 14, 'int']] },
  { kind: 'Momentum', name: 'Momentum', ar: 'الزخم', params: [['الفترة', 'period', 14, 'int'], ['السعر', 'price', 1, 'price']] },
  { kind: 'StdDev', name: 'Standard Deviation', ar: 'الانحراف المعياري', params: [['الفترة', 'period', 20, 'int'], ['الإزاحة', 'shift', 0, 'int'], ['الطريقة', 'method', 0, 'ma'], ['السعر', 'price', 1, 'price']] },
  { kind: 'OsMA', name: 'Moving Average of Oscillator', ar: 'OsMA', params: [['السريع', 'fast', 12, 'int'], ['البطيء', 'slow', 26, 'int'], ['الإشارة', 'signal', 9, 'int'], ['السعر', 'price', 1, 'price']] },
  { kind: 'AO', name: 'Awesome Oscillator', ar: 'المذبذب الرائع', params: [] },
  { kind: 'AC', name: 'Accelerator Oscillator', ar: 'مذبذب التسارع', params: [] },
  { kind: 'Bears', name: 'Bears Power', ar: 'قوة الدببة', params: [['الفترة', 'period', 13, 'int']] },
  { kind: 'Bulls', name: 'Bulls Power', ar: 'قوة الثيران', params: [['الفترة', 'period', 13, 'int']] },
  { kind: 'DeMarker', name: 'DeMarker', ar: 'ديماركر', params: [['الفترة', 'period', 14, 'int']] },
  { kind: 'RVI', name: 'Relative Vigor Index', ar: 'RVI', params: [['الفترة', 'period', 10, 'int']] },
  { kind: 'TriX', name: 'TRIX', ar: 'TRIX', params: [['الفترة', 'period', 14, 'int'], ['السعر', 'price', 1, 'price']] },
  { kind: 'MFI', name: 'Money Flow Index', ar: 'تدفق الأموال', params: [['الفترة', 'period', 14, 'int'], ['الحجم', 'vol', 0, 'int']] },
  { kind: 'OBV', name: 'On Balance Volume', ar: 'OBV', params: [['الحجم', 'vol', 0, 'int']] },
  { kind: 'Force', name: 'Force Index', ar: 'مؤشر القوة', params: [['الفترة', 'period', 13, 'int'], ['الطريقة', 'method', 0, 'ma'], ['الحجم', 'vol', 0, 'int']] },
  { kind: 'AD', name: 'Accumulation/Distribution', ar: 'التجميع/التوزيع', params: [['الحجم', 'vol', 0, 'int']] },
  { kind: 'Chaikin', name: 'Chaikin Oscillator', ar: 'تشايكن', params: [['السريع', 'fast', 3, 'int'], ['البطيء', 'slow', 10, 'int'], ['الطريقة', 'method', 1, 'ma'], ['الحجم', 'vol', 0, 'int']] },
  { kind: 'Gator', name: 'Gator Oscillator', ar: 'غيتور', params: [['فك', 'jp', 13, 'int'], ['إزاحة الفك', 'js', 8, 'int'], ['أسنان', 'tp', 8, 'int'], ['إزاحة الأسنان', 'ts', 5, 'int'], ['شفاه', 'lp', 5, 'int'], ['إزاحة الشفاه', 'ls', 3, 'int'], ['الطريقة', 'method', 2, 'ma'], ['السعر', 'price', 5, 'price']] },
  { kind: 'Volumes', name: 'Volumes', ar: 'الأحجام', params: [['الحجم', 'vol', 0, 'int']] },
  { kind: 'BWMFI', name: 'Market Facilitation Index', ar: 'BW MFI', params: [['الحجم', 'vol', 0, 'int']] },
];
export const MA_NAMES = ['SMA', 'EMA', 'SMMA', 'LWMA'];
export const PRICE_NAMES = { 1: 'Close', 2: 'Open', 3: 'High', 4: 'Low', 5: 'Median', 6: 'Typical', 7: 'Weighted' };

// Wingdings codes used by MT5 arrows -> glyph
const WD = { 159: '•', 158: '·', 108: '●', 110: '■', 115: '◆', 116: '◆', 117: '❖', 119: '◆', 167: '▪', 168: '□', 171: '★', 181: '✪', 217: '▲', 218: '▼', 219: '◀', 220: '▶', 221: '⬆', 222: '⬇', 225: '←', 226: '→', 227: '↑', 228: '↓', 233: '⬆', 234: '⬇', 235: '⇧', 236: '⇩', 241: '⇧', 242: '⇩', 251: '✗', 252: '✓', 253: '☒', 254: '☑', 161: '○', 164: '◉', 113: '❑', 120: '☒', 74: '☺', 76: '☹', 77: '💣', 78: '☠', 82: '☼', 83: '❄', 89: '✡', 140: '①', 141: '②', 142: '③', 143: '④', 174: '◎', 175: '◎', 176: '⊕', 177: '◇', 178: '◈', 200: '⇐', 201: '⇒', 202: '⇑', 203: '⇓' };
export const wingding = (code) => WD[code] || '●';

const css = (c) => (typeof c === 'string' ? c : colorCss(c));

function emptyRes(n) {
  return { n, decl: { precision: null }, out: { plots: [], shapes: [], candles: [], hlines: [], fills: [], bgcolors: [], barcolors: [] }, objs: { label: [], line: [], box: [], table: [], linefill: [], polyline: [] }, warnings: [] };
}
function vals(buf, n, ev, drawBegin = 0) {
  const a = new Float64Array(n);
  for (let i = 0; i < n; i++) { const v = buf[i]; a[i] = i < drawBegin || isEmpty(v, ev) ? NaN : v; }
  return a;
}

/** Convert generic plot definitions + buffers to chart res */
export function plotsToRes(n, plots, bufs, opts = {}) {
  const res = emptyRes(n);
  res.decl.precision = opts.digits ?? null;
  let id = 0;
  for (const p of plots) {
    const ev = p.empty ?? EMPTY;
    const db = p.drawBegin || 0;
    const shift = p.shift || 0;
    const colors = p.colors.map(css);
    const width = Math.max(1, p.width || 1);
    const title = p.label || 'plot';
    const show = p.show !== false;
    const t = p.type;
    const B = (k) => bufs[p.buffers[k]] || [];
    const colorIdx = (k) => { const cb = B(k); return (i) => colors[(cb[i] | 0)] || colors[0]; };
    const perBar = (fn) => { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = fn(i); return a; };
    switch (t) {
      case 0: break; // DRAW_NONE
      case 1: case 10: case 2: case 11: case 6: case 15: { // LINE, COLOR_LINE, SECTION, COLOR_SECTION, ZIGZAG
        let v;
        if (t === 6 || t === 15) { const a = B(0), b = B(1); v = new Float64Array(n); for (let i = 0; i < n; i++) { const x = !isEmpty(a[i], ev) && a[i] !== 0 ? a[i] : !isEmpty(b[i], ev) && b[i] !== 0 ? b[i] : NaN; v[i] = i < db ? NaN : x; } }
        else { v = vals(B(0), n, ev, db); if (t === 2 || t === 11) for (let i = 0; i < n; i++) if (v[i] === 0) v[i] = NaN; }
        const style = t === 1 || t === 10 ? 'linebr' : 'line';
        const pl = { id: 'p' + id++, title, values: v, colors0: colors[0], lineWidth: width, style, display: show ? 1 | 4 | 8 : 1, offset: shift };
        if (t === 10 || t === 11 || t === 15) pl.colors = perBar(colorIdx(t === 15 ? 2 : 1));
        res.out.plots.push(pl);
        break;
      }
      case 3: case 12: { // HISTOGRAM
        const v = vals(B(0), n, ev, db);
        const pl = { id: 'p' + id++, title, values: v, colors0: colors[0], lineWidth: Math.max(width, 2), style: opts.window === 'main' ? 'histogram' : 'columns', display: show ? 1 | 8 : 1, offset: shift, histbase: 0 };
        if (t === 12) pl.colors = perBar(colorIdx(1));
        res.out.plots.push(pl);
        break;
      }
      case 5: case 14: { // ARROW
        const v = vals(B(0), n, ev, db);
        const sh = { id: 'p' + id++, title, kind: 'char', char: wingding(p.arrow ?? 159), values: v, colors0: colors[0], location: 'absolute', size: width > 1 ? 'normal' : 'small', display: show ? 1 | 8 : 1, offset: shift, arrowShift: p.arrowShift || 0 };
        if (t === 14) sh.colors = perBar(colorIdx(1));
        res.out.shapes.push(sh);
        break;
      }
      case 4: case 13: { // HISTOGRAM2
        const a = vals(B(0), n, ev, db), b = vals(B(1), n, ev, db);
        const o = new Float64Array(n), h = new Float64Array(n), l = new Float64Array(n), c = new Float64Array(n);
        for (let i = 0; i < n; i++) { o[i] = a[i]; c[i] = b[i]; h[i] = Math.max(a[i], b[i]); l[i] = Math.min(a[i], b[i]); }
        const cd = { kind: 'candle', o, h, l, c, colors0: colors[0], display: 1 };
        if (t === 13) cd.colors = perBar(colorIdx(2));
        res.out.candles.push(cd);
        break;
      }
      case 7: { // FILLING
        const a = vals(B(0), n, ev, db), b = vals(B(1), n, ev, db);
        const ida = 'p' + id++, idb = 'p' + id++;
        res.out.plots.push({ id: ida, title: title + ' 1', values: a, colors0: 'rgba(0,0,0,0)', lineWidth: 1, style: 'linebr', display: show ? 8 : 0, offset: shift });
        res.out.plots.push({ id: idb, title: title + ' 2', values: b, colors0: 'rgba(0,0,0,0)', lineWidth: 1, style: 'linebr', display: show ? 8 : 0, offset: shift });
        const c1 = colorCss(p.colors[0], 0.35), c2 = colorCss(p.colors[1] ?? p.colors[0], 0.35);
        res.out.fills.push({ a: { type: 'plot', id: ida }, b: { type: 'plot', id: idb }, colors0: c1, colors: perBar((i) => (a[i] >= b[i] ? c1 : c2)) });
        break;
      }
      case 8: case 9: case 16: case 17: { // BARS / CANDLES
        const o = vals(B(0), n, ev, db), h = vals(B(1), n, ev, db), l = vals(B(2), n, ev, db), c = vals(B(3), n, ev, db);
        const cd = { kind: t === 8 || t === 16 ? 'bar' : 'candle', o, h, l, c, colors0: colors[0], display: 1 };
        if (t === 16 || t === 17) cd.colors = perBar(colorIdx(4));
        res.out.candles.push(cd);
        break;
      }
      default: break;
    }
  }
  for (const lv of opts.levels || []) if (isFinite(lv)) res.out.hlines.push({ id: 'h' + id++, price: lv, color: css(opts.levelColor ?? 0x808080) || '#888', style: 'dotted', lineWidth: 1, display: 1 });
  return res;
}

/** Built-in MT5 indicator on a static TFSeries */
export function computeBuiltin(def, params, s) {
  const p = def.params.map((d, i) => params[i] ?? d[2]);
  const I = createIndicator(def.kind, p, s, null);
  I.calc(0, s.n - 1);
  const plots = I.plots.map((pl) => ({
    type: pl.type === 'line' ? 1 : pl.type === 'hist' ? 3 : pl.type === 'chist' ? 12 : pl.type === 'arrow' ? 5 : 1,
    colors: Array.isArray(pl.color) ? pl.color : [pl.color], width: pl.width, label: pl.label, buffers: pl.colorBuffer !== undefined ? [pl.buffer, pl.colorBuffer] : [pl.buffer],
    arrow: pl.arrow, arrowShift: pl.arrowShift, shift: I.shifts[pl.buffer] || 0, empty: def.kind === 'Fractals' ? EMPTY : 0, drawBegin: 0,
  }));
  // zero values before warm-up are treated as empty for oscillators/MAs
  const bufs = I.bufs.map((b) => b);
  const res = plotsToRes(s.n, plots, bufs, { window: I.window, levels: I.levels, digits: I.digits });
  for (const pl of res.out.plots) if (def.kind !== 'MACD' && def.kind !== 'OsMA' && def.kind !== 'AO' && def.kind !== 'AC' && def.kind !== 'Bears' && def.kind !== 'Bulls' && def.kind !== 'Force' && def.kind !== 'Gator' && def.kind !== 'OBV' && def.kind !== 'AD' && def.kind !== 'Chaikin') {
    let k = 0; while (k < pl.values.length && pl.values[k] === 0) pl.values[k++] = NaN;
  }
  return { res, window: I.window, title: I.name };
}

/** MQL5 custom indicator from the library, computed on the whole static series */
export function computeMql(compiled, inputs, series, tf, spec, journal) {
  const s = series.get(tf);
  const objects = new Map();
  const st = { serial: 1, time: s.t[s.n - 1], bid: s.c[s.n - 1], ask: s.c[s.n - 1], msc: s.t[s.n - 1] * 1000 };
  const market = new Market({ series, spec, broker: null, st, period: tf, journal: journal || (() => {}), objects, flags: { tester: false }, account: null, comment: '' });
  const prog = createProgram(compiled, market, { kind: 'indicator', inputs, name: compiled.meta.name, period: tf });
  const ind = prog.ind;
  const r = prog.init();
  if (r !== 0) throw new Error('OnInit returned ' + r);
  const n = s.n;
  ind.resize(n);
  const v = (a) => a.subarray(0, n);
  try {
    if (compiled.meta.calcForm === 'price') prog.call('OnCalculate', n, 0, 0, v(s.c));
    else prog.call('OnCalculate', n, 0, v(s.t), v(s.o), v(s.h), v(s.l), v(s.c), v(s.v), new Float64Array(n), v(s.sp));
  } catch (e) {
    const m = prog.mapErr(e);
    throw new Error(`${m.msg}${m.line ? ` (سطر ${m.line}:${m.col})` : ''}`);
  }
  // physical buffers: if the indicator used series indexing the data is still stored oldest->newest
  const plots = ind.plots.slice(0, Math.max(ind.nPlot, 1)).map((p) => ({ ...p }));
  const res = plotsToRes(n, plots, ind.buffers, { window: ind.window, levels: ind.levels, digits: ind.digits, levelColor: ind.levelColor });
  return { res, window: ind.window, title: ind.shortName || compiled.meta.name, objects, comment: market.comment, prog };
}

/** TradingView Pine indicator */
export function computePine(source, bars, tfMinutes, symbol) {
  const ast = parsePine(source);
  const tf = parseTf(String(tfMinutes >= 43200 ? 'M' : tfMinutes >= 10080 ? 'W' : tfMinutes >= 1440 ? 'D' : tfMinutes));
  const rt = new PineRuntime({ ast, bars, symbol, tf, align: { mode: 'utc', offsetMin: 0 }, inputs: [], theme: { bg: '#0b0f16ff', fg: '#e8ebf2ff' }, getBars: () => null, now: bars.t[bars.length - 1] });
  rt.run(bars.length);
  const res = rt.result();
  return { res, window: res.decl.overlay ? 'main' : 'sep', title: res.decl.shorttitle || res.decl.title || 'Pine' };
}
