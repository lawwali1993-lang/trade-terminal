// Runtime helpers ($H) used by generated code, and pure MQL5 built-in functions.
import { COLORS, COLOR_NAMES, ENUM_NAMES } from './constants.js';

export class MqlRuntimeError extends Error {
  constructor(msg, P, kind = 'critical') { super(msg); this.P = P; this.kind = kind; }
}

const EMPTY = 1.7976931348623157e308;

// ------------------------------------------------------------------ number formatting (C-like)
function trimZeros(s) {
  if (s.indexOf('.') < 0) return s;
  s = s.replace(/0+$/, '');
  if (s.endsWith('.')) s += '0';
  return s;
}
/** MQL5 implicit double -> string (16 significant digits, like %.16g but keeps ".0") */
export function fmtDouble(x) {
  if (x !== x) return 'nan';
  if (x === Infinity) return 'inf';
  if (x === -Infinity) return '-inf';
  if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
  const ax = Math.abs(x);
  const ex = Math.floor(Math.log10(ax));
  if (ex < -4 || ex >= 16) {
    let s = x.toExponential(15);
    let [m, e] = s.split('e');
    m = m.replace(/0+$/, '').replace(/\.$/, '');
    const sign = e[0] === '-' ? '-' : '+';
    let d = e.replace(/^[-+]/, '');
    if (d.length < 2) d = '0' + d;
    return m + 'e' + sign + d;
  }
  return trimZeros(x.toPrecision(16));
}
function cExp(x, prec, upper) {
  let s = x.toExponential(prec);
  let [m, e] = s.split('e');
  const sign = e[0] === '-' ? '-' : '+';
  let d = e.replace(/^[-+]/, '');
  if (d.length < 2) d = '0' + d;
  s = m + 'e' + sign + d;
  return upper ? s.toUpperCase() : s;
}
function cG(x, prec, alt, upper) {
  if (prec === 0) prec = 1;
  if (x === 0) return '0';
  const ex = Math.floor(Math.log10(Math.abs(x)));
  let s;
  if (ex < -4 || ex >= prec) {
    s = cExp(x, prec - 1, upper);
    if (!alt) s = s.replace(/\.?0+e/, 'e').replace(/\.?0+E/, 'E');
  } else {
    s = x.toFixed(Math.max(0, prec - 1 - ex));
    if (!alt && s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
  }
  return s;
}
export function toFixedSafe(x, d) {
  if (x !== x) return 'nan';
  if (!isFinite(x)) return x > 0 ? 'inf' : '-inf';
  d = Math.max(0, Math.min(100, d | 0));
  if (Math.abs(x) >= 1e21) {
    // toFixed switches to exponential: build manually
    const s = BigInt(Math.trunc(x)).toString();
    return d ? s + '.' + '0'.repeat(d) : s;
  }
  return x.toFixed(d);
}

export function sprintf(fmt, args) {
  let ai = 0;
  const next = () => args[ai++];
  return String(fmt).replace(/%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+))?(hh|h|ll|l|I64|I32|L|q|j|z|t)?([diouxXeEfFgGaAcCsSp%])/g, (m, flags, width, prec, size, type) => {
    if (type === '%') return '%';
    if (width === '*') width = next();
    if (prec === '*') prec = next();
    width = width === undefined ? 0 : +width;
    const hasPrec = prec !== undefined;
    prec = hasPrec ? +prec : undefined;
    const left = flags.includes('-'), plus = flags.includes('+'), space = flags.includes(' '), zero = flags.includes('0') && !left, alt = flags.includes('#');
    let v = next();
    let s;
    let numeric = true;
    switch (type) {
      case 'd': case 'i': {
        let n = typeof v === 'string' ? parseInt(v, 10) || 0 : typeof v === 'boolean' ? +v : Math.trunc(+v || 0);
        s = String(Math.abs(n));
        if (hasPrec) s = s.padStart(prec, '0');
        if (n < 0) s = '-' + s; else if (plus) s = '+' + s; else if (space) s = ' ' + s;
        break;
      }
      case 'u': {
        let n = Math.trunc(+v || 0);
        if (n < 0) n = size === 'I64' || size === 'll' ? Number(BigInt.asUintN(64, BigInt(n))) : n >>> 0;
        s = String(n);
        break;
      }
      case 'x': case 'X': case 'o': {
        let n = Math.trunc(+v || 0);
        let big;
        if (n < 0) big = (size === 'I64' || size === 'll' || n < -2147483648) ? BigInt.asUintN(64, BigInt(n)) : BigInt(n >>> 0);
        else big = BigInt(n);
        s = big.toString(type === 'o' ? 8 : 16);
        if (type === 'X') s = s.toUpperCase();
        if (alt && n !== 0) s = (type === 'o' ? '0' : type === 'x' ? '0x' : '0X') + s;
        if (hasPrec) s = s.padStart(prec, '0');
        break;
      }
      case 'f': case 'F': {
        const x = +v;
        s = toFixedSafe(Math.abs(x), hasPrec ? prec : 6);
        if (x < 0 || Object.is(x, -0)) s = '-' + s; else if (plus) s = '+' + s; else if (space) s = ' ' + s;
        break;
      }
      case 'e': case 'E': {
        const x = +v;
        s = cExp(Math.abs(x), hasPrec ? prec : 6, type === 'E');
        if (x < 0) s = '-' + s; else if (plus) s = '+' + s; else if (space) s = ' ' + s;
        break;
      }
      case 'g': case 'G': {
        const x = +v;
        s = cG(Math.abs(x), hasPrec ? prec : 6, alt, type === 'G');
        if (x < 0) s = '-' + s; else if (plus) s = '+' + s; else if (space) s = ' ' + s;
        break;
      }
      case 'a': case 'A': s = (+v).toString(16); break;
      case 'c': case 'C': numeric = false; s = String.fromCharCode(+v || 0); break;
      case 's': case 'S': numeric = false; s = v === undefined || v === null ? '' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : fmtDouble(v)) : String(v); if (hasPrec) s = s.slice(0, prec); break;
      case 'p': s = '0x' + (+v || 0).toString(16); break;
      default: s = m;
    }
    if (s.length < width) {
      if (left) s = s.padEnd(width, ' ');
      else if (zero && numeric) {
        const sign = /^[-+ ]/.test(s) ? s[0] : '';
        const body = sign ? s.slice(1) : s;
        const pre = /^0[xX]/.test(body) ? body.slice(0, 2) : '';
        s = sign + pre + body.slice(pre.length).padStart(width - sign.length - pre.length, '0');
      } else s = s.padStart(width, ' ');
    }
    return s;
  });
}

// ------------------------------------------------------------------ time
const p2 = (x) => (x < 10 ? '0' : '') + x;
export function timeToString(t, mode = 3) {
  t = Math.trunc(+t || 0);
  const d = new Date(t * 1000);
  let s = '';
  if (mode & 1) s = d.getUTCFullYear() + '.' + p2(d.getUTCMonth() + 1) + '.' + p2(d.getUTCDate());
  if (mode & 6) {
    if (s) s += ' ';
    s += p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes());
    if (mode & 4) s += ':' + p2(d.getUTCSeconds());
  }
  return s;
}
export function stringToTime(s, now = 0) {
  s = String(s || '').trim();
  let m = /^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})(?:[ T]+(\d{1,2})(?::(\d{1,2})(?::(\d{1,2}))?)?)?/.exec(s);
  if (m) return Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) / 1000);
  m = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(s);
  if (m) { const day = Math.floor(now / 86400) * 86400; return day + (+m[1]) * 3600 + (+m[2]) * 60 + (+(m[3] || 0)); }
  m = /^(\d{4})[.\-/](\d{1,2})$/.exec(s);
  if (m) return Math.floor(Date.UTC(+m[1], +m[2] - 1, 1) / 1000);
  return 0;
}
export function timeToStruct(t, st) {
  t = Math.trunc(+t || 0);
  const d = new Date(t * 1000);
  st.year = d.getUTCFullYear(); st.mon = d.getUTCMonth() + 1; st.day = d.getUTCDate();
  st.hour = d.getUTCHours(); st.min = d.getUTCMinutes(); st.sec = d.getUTCSeconds();
  st.day_of_week = d.getUTCDay();
  st.day_of_year = Math.floor((Date.UTC(st.year, st.mon - 1, st.day) - Date.UTC(st.year, 0, 1)) / 86400000);
  return true;
}
export function structToTime(st) {
  return Math.floor(Date.UTC(st.year, st.mon - 1, st.day, st.hour, st.min, st.sec) / 1000);
}

// ------------------------------------------------------------------ colors
export function colorToString(c, showName) {
  c = c | 0;
  if (c === -1) return showName ? 'clrNONE' : 'CLR_NONE';
  if (showName && COLOR_NAMES.has(c)) return COLOR_NAMES.get(c);
  return (c & 255) + ',' + ((c >> 8) & 255) + ',' + ((c >> 16) & 255);
}
export function stringToColor(s) {
  s = String(s || '').trim();
  if (COLORS[s] !== undefined) return COLORS[s];
  if (COLORS['clr' + s] !== undefined) return COLORS['clr' + s];
  const m = /^(?:C')?(\d+)\s*,\s*(\d+)\s*,\s*(\d+)'?$/.exec(s);
  if (m) return (+m[1]) | ((+m[2]) << 8) | ((+m[3]) << 16);
  if (/^0x[0-9a-f]+$/i.test(s)) return parseInt(s, 16) | 0;
  return 0;
}
/** MQL color (BGR int) -> CSS */
export function colorCss(c, alpha = 1) {
  c = c | 0;
  if (c === -1) return null;
  const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255;
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${alpha})`;
}

// ------------------------------------------------------------------ helpers for generated code
export function createHelpers() {
  const H = {
    ix(a, i, P) {
      if (i >= 0 && i < a.length) return a.$s ? a.length - 1 - i : i;
      throw new MqlRuntimeError(`array out of range (index ${i}, size ${a.length})`, P);
    },
    idiv(a, b, P) {
      if (b === 0) throw new MqlRuntimeError('zero divide', P);
      return Math.trunc(a / b);
    },
    imod(a, b, P) {
      if (b === 0) throw new MqlRuntimeError('zero divide', P);
      return a % b;
    },
    trunc(x) { const v = Math.trunc(x); return v === v ? v : 0; },
    str(x) {
      if (typeof x === 'string') return x;
      if (typeof x === 'number') return Number.isInteger(x) ? String(x) : fmtDouble(x);
      if (typeof x === 'boolean') return x ? 'true' : 'false';
      if (x === null || x === undefined) return '';
      return String(x);
    },
    fd: fmtDouble,
    fdt: (t) => timeToString(t, 7),
    fclr: (c) => colorToString(c, true),
    fobj: (o) => (o ? String(o.$id || (o.$id = ++H.objId)) : '0'),
    objId: 0,
    s2n(s) { const m = /^\s*[-+]?\d+/.exec(String(s)); return m ? parseInt(m[0], 10) : 0; },
    s2d(s) { const v = parseFloat(String(s).trim()); return v === v ? v : 0; },
    isnull(s) { return s === null || s === undefined || s === ''; },
    D(def) { const a = []; a.$d = def; a.$dy = 1; return a; },
    A(n, def) {
      const a = new Array(n);
      if (typeof def === 'function') for (let i = 0; i < n; i++) a[i] = def(); else a.fill(def);
      a.$d = def; a.$fx = 1; return a;
    },
    AL(items, def, n) {
      const len = Math.max(n || 0, items.length);
      const a = new Array(len);
      for (let i = 0; i < len; i++) a[i] = i < items.length ? items[i] : (typeof def === 'function' ? def() : def);
      a.$d = def; a.$fx = 1; return a;
    },
    An(dims, def) {
      const inner = dims.slice(1);
      const rowF = inner.length > 1 ? () => H.An(inner, def) : () => H.A(inner[0], def);
      if (dims[0]) { const a = H.A(dims[0], rowF); return a; }
      const a = []; a.$d = rowF; a.$dy = 1; return a;
    },
    ALn(items, def, dims) {
      const inner = dims.slice(1);
      const rowF = inner.length > 1 ? () => H.An(inner, def) : () => H.A(inner[0], def);
      const rows = items.map((r) => { const row = rowF(); for (let i = 0; i < r.length && i < row.length; i++) row[i] = r[i]; return row; });
      const len = Math.max(dims[0] || 0, rows.length);
      const a = new Array(len);
      for (let i = 0; i < len; i++) a[i] = i < rows.length ? rows[i] : rowF();
      a.$d = rowF; if (dims[0]) a.$fx = 1; else a.$dy = 1;
      return a;
    },
    acp(a) {
      if (!a) return a;
      const b = a.map((x) => (x && typeof x === 'object' ? (Array.isArray(x) ? H.acp(x) : x.constructor.$cl ? x.constructor.$cl(x) : x) : x));
      b.$d = a.$d; b.$fx = a.$fx; b.$dy = a.$dy; b.$s = a.$s;
      return b;
    },
    del(p) {
      if (!p) return;
      if (p.$deleted) return;
      if (p.$dt) p.$dt();
      p.$deleted = true;
    },
    dcast(p, C) { return p instanceof C ? p : null; },
    refF(o, k) { return { get v() { return o[k]; }, set v(x) { o[k] = x; } }; },
    refA(a, i, P) { const k = H.ix(a, i, P); return { get v() { return a[k]; }, set v(x) { a[k] = x; } }; },
    bit64(a, b, op) {
      if (Math.abs(a) < 2147483648 && Math.abs(b) < 2147483648 && a >= 0 && b >= 0) return op === '&' ? (a & b) >>> 0 : op === '|' ? (a | b) >>> 0 : (a ^ b) >>> 0;
      const A = BigInt.asIntN(64, BigInt(Math.trunc(a))), B = BigInt.asIntN(64, BigInt(Math.trunc(b)));
      return Number(op === '&' ? A & B : op === '|' ? A | B : A ^ B);
    },
    shift64(a, b, op) {
      const A = BigInt.asIntN(64, BigInt(Math.trunc(a)));
      const r = op === '<<' ? BigInt.asIntN(64, A << BigInt(b & 63)) : A >> BigInt(b & 63);
      return Number(r);
    },
    zero(x) {
      if (Array.isArray(x)) { const d = x.$d; for (let i = 0; i < x.length; i++) x[i] = typeof d === 'function' ? d() : (d === undefined ? 0 : d); return; }
      if (x && typeof x === 'object') { const z = new x.constructor(); for (const k of Object.keys(z)) x[k] = z[k]; }
    },
  };
  return H;
}

// ------------------------------------------------------------------ pure built-ins
function arrLen(a) {
  if (!Array.isArray(a)) return 0;
  if (a.length && Array.isArray(a[0])) { let n = 0; for (const r of a) n += arrLen(r); return n; }
  return a.length;
}
const fillDef = (d) => (typeof d === 'function' ? d() : d === undefined ? 0 : d);

export function createCoreBuiltins(env) {
  const H = env.H;
  const V = env.V;
  const setErr = (code) => { V.err = code; };
  let seed = 1;
  const B = {
    // ---- math
    MathAbs: Math.abs, fabs: Math.abs, abs: Math.abs,
    MathArccos: Math.acos, MathArcsin: Math.asin, MathArctan: Math.atan, MathArctan2: Math.atan2,
    acos: Math.acos, asin: Math.asin, atan: Math.atan,
    MathCeil: Math.ceil, ceil: Math.ceil, MathFloor: Math.floor, floor: Math.floor,
    MathCos: Math.cos, cos: Math.cos, MathSin: Math.sin, sin: Math.sin, MathTan: Math.tan, tan: Math.tan,
    MathExp: Math.exp, exp: Math.exp, MathLog: Math.log, log: Math.log, MathLog10: Math.log10, log10: Math.log10,
    MathMax: (a, b) => (a > b ? a : b), fmax: (a, b) => (a > b ? a : b), MathMin: (a, b) => (a < b ? a : b), fmin: (a, b) => (a < b ? a : b),
    MathMod: (a, b) => a % b, fmod: (a, b) => a % b,
    MathPow: Math.pow, pow: Math.pow, MathSqrt: Math.sqrt, sqrt: Math.sqrt,
    MathRound: (x) => (x < 0 ? -Math.round(-x) : Math.round(x)), round: (x) => (x < 0 ? -Math.round(-x) : Math.round(x)),
    MathIsValidNumber: (x) => typeof x === 'number' && isFinite(x),
    MathExpm1: Math.expm1, MathLog1p: Math.log1p, MathArccosh: Math.acosh, MathArcsinh: Math.asinh, MathArctanh: Math.atanh,
    MathCosh: Math.cosh, MathSinh: Math.sinh, MathTanh: Math.tanh,
    MathRand: () => { seed = (Math.imul(seed, 214013) + 2531011) | 0; return (seed >>> 16) & 0x7fff; },
    rand: () => B.MathRand(),
    MathSrand: (s) => { seed = s | 0; },
    srand: (s) => { seed = s | 0; },
    NormalizeDouble(x, d) {
      if (!isFinite(x)) return x;
      d = Math.max(0, Math.min(8, d | 0));
      const p = Math.pow(10, d);
      const v = x * p;
      const r = v < 0 ? -Math.round(-v) : Math.round(v);
      return r / p;
    },
    // ---- conversion
    DoubleToString(x, d = 8) {
      if (d < 0) return cExp(x, Math.min(16, -d), false);
      return toFixedSafe(x, Math.min(16, d));
    },
    IntegerToString(n, len = 0, fill = 32) {
      let s = String(Math.trunc(n));
      if (len > s.length) s = String.fromCharCode(fill).repeat(len - s.length) + s;
      return s;
    },
    CharToString: (c) => String.fromCharCode(c & 255),
    ShortToString: (c) => String.fromCharCode(c & 65535),
    TimeToString: (t, m = 3) => timeToString(t, m),
    StringToTime: (s) => stringToTime(s, env.now ? env.now() : 0),
    StringToDouble: (s) => H.s2d(s),
    StringToInteger: (s) => H.s2n(s),
    ColorToString: (c, n = false) => colorToString(c, n),
    StringToColor: stringToColor,
    ColorToARGB: (c, a = 255) => ((((a & 255) << 24) | ((c & 255) << 16) | (c & 0xff00) | ((c >> 16) & 255)) >>> 0),
    EnumToString(v, type) {
      if (type) {
        if (ENUM_NAMES[type] && ENUM_NAMES[type].has(v)) return ENUM_NAMES[type].get(v);
        const ue = env.R && env.R.userEnums && env.R.userEnums[type];
        if (ue && ue[v] !== undefined) return ue[v];
        return type + '::' + v;
      }
      return String(v);
    },
    CharArrayToString(a, start = 0, count = -1) {
      let s = '';
      const n = a.length;
      const end = count < 0 ? n : Math.min(n, start + count);
      const bytes = [];
      for (let i = start; i < end; i++) { const b = a[H.ix(a, i, -1)] & 255; if (b === 0) break; bytes.push(b); }
      try { s = new TextDecoder('utf-8').decode(new Uint8Array(bytes)); } catch (e) { s = String.fromCharCode(...bytes); }
      return s;
    },
    StringToCharArray(s, a, start = 0, count = -1) {
      const bytes = [...new TextEncoder().encode(String(s)), 0];
      const n = count < 0 ? bytes.length : Math.min(count, bytes.length);
      if (a.$dy && a.length < start + n) B.ArrayResize(a, start + n);
      let k = 0;
      for (; k < n && start + k < a.length; k++) a[start + k] = bytes[k];
      return k;
    },
    StringToShortArray(s, a, start = 0, count = -1) {
      s = String(s) + '\0';
      const n = count < 0 ? s.length : Math.min(count, s.length);
      if (a.$dy && a.length < start + n) B.ArrayResize(a, start + n);
      let k = 0;
      for (; k < n && start + k < a.length; k++) a[start + k] = s.charCodeAt(k);
      return k;
    },
    ShortArrayToString(a, start = 0, count = -1) {
      let s = '';
      const end = count < 0 ? a.length : Math.min(a.length, start + count);
      for (let i = start; i < end; i++) { if (!a[i]) break; s += String.fromCharCode(a[i]); }
      return s;
    },
    // ---- strings
    StringLen: (s) => (s ? s.length : 0),
    StringBufferLen: (s) => (s ? s.length : 0),
    StringFind(s, sub, start = 0) { if (!s || !sub) return -1; return String(s).indexOf(sub, Math.max(0, start)); },
    StringSubstr(s, start, len = -1) {
      s = s || '';
      if (start < 0) start = 0;
      if (start >= s.length) return '';
      return len < 0 ? s.slice(start) : s.substr(start, len);
    },
    StringReplace(box, find, repl) {
      if (!find) return -1;
      const s = box.v || '';
      const parts = s.split(find);
      box.v = parts.join(repl);
      return parts.length - 1;
    },
    StringSplit(s, sep, out) {
      s = s || '';
      const res = s.length ? s.split(String.fromCharCode(sep)) : [];
      B.ArrayResize(out, res.length);
      for (let i = 0; i < res.length; i++) out[i] = res[i];
      return res.length;
    },
    StringToUpper(box) { box.v = (box.v || '').toUpperCase(); return true; },
    StringToLower(box) { box.v = (box.v || '').toLowerCase(); return true; },
    StringTrimLeft(box) { const s = box.v || ''; const t = s.replace(/^[\s\0]+/, ''); box.v = t; return s.length - t.length; },
    StringTrimRight(box) { const s = box.v || ''; const t = s.replace(/[\s\0]+$/, ''); box.v = t; return s.length - t.length; },
    StringGetCharacter(s, i) { s = s || ''; return i >= 0 && i < s.length ? s.charCodeAt(i) : 0; },
    StringSetCharacter(box, i, c) {
      const s = box.v || '';
      if (i < 0 || i > s.length) return false;
      box.v = s.slice(0, i) + (c ? String.fromCharCode(c) : '') + (c ? s.slice(i + 1) : '');
      return true;
    },
    StringSetLength(box, n) { const s = box.v || ''; box.v = n <= s.length ? s.slice(0, n) : s + ' '.repeat(n - s.length); return true; },
    StringReserve: () => true,
    StringCompare(a, b, cs = true) {
      a = a || ''; b = b || '';
      if (!cs) { a = a.toLowerCase(); b = b.toLowerCase(); }
      return a < b ? -1 : a > b ? 1 : 0;
    },
    StringAdd(box, s) { box.v = (box.v || '') + (s || ''); return true; },
    StringConcatenate(box, ...args) { box.v = args.map((x) => H.str(x)).join(''); return box.v.length; },
    StringFill(box, c) { box.v = String.fromCharCode(c).repeat((box.v || '').length); return true; },
    StringInit(box, n = 0, c = 0) { box.v = c ? String.fromCharCode(c).repeat(n) : (n ? ' '.repeat(n) : ''); return true; },
    StringFormat: (fmt, ...a) => sprintf(fmt, a),
    // ---- arrays
    ArraySize: (a) => arrLen(a),
    ArrayRange(a, dim) {
      let x = a;
      for (let i = 0; i < dim; i++) x = x && x[0];
      return Array.isArray(x) ? x.length : 0;
    },
    ArrayResize(a, n, reserve = 0) {
      void reserve;
      if (!Array.isArray(a)) return -1;
      n = Math.max(0, n | 0);
      if (a.$fx && !a.$buf) { if (n === a.length) return n; setErr(4007); return -1; }
      const len = a.length;
      if (n < len) a.length = n; // physical truncation (series flag only changes indexing)
      else if (n > len) { const d = a.$d; for (let i = len; i < n; i++) a.push(fillDef(d)); }
      return n;
    },
    ArrayFree(a) { if (Array.isArray(a) && !a.$fx) a.length = 0; },
    ArraySetAsSeries(a, f) { if (!Array.isArray(a)) return false; if (a.$fx && !a.$buf) return false; a.$s = !!f; return true; },
    ArrayGetAsSeries: (a) => !!(a && a.$s),
    ArrayIsSeries: (a) => !!(a && a.$ts),
    ArrayIsDynamic: (a) => !!(a && a.$dy),
    ArrayInitialize(a, v) {
      if (!Array.isArray(a)) return 0;
      let n = 0;
      const rec = (x) => { if (x.length && Array.isArray(x[0])) { for (const r of x) rec(r); } else { x.fill(v); n += x.length; } };
      rec(a);
      return n;
    },
    ArrayFill(a, start, count, v) { const end = Math.min(a.length, start + count); for (let i = Math.max(0, start); i < end; i++) a[i] = v; },
    ArrayCopy(dst, src, ds = 0, ss = 0, count = -1) {
      if (!Array.isArray(dst) || !Array.isArray(src)) return 0;
      if (ss < 0) ss = 0;
      if (ds < 0) ds = 0;
      let n = count < 0 ? src.length - ss : Math.min(count, src.length - ss);
      if (n <= 0) return 0;
      if (dst.length < ds + n) {
        if (dst.$fx && !dst.$buf) n = Math.max(0, dst.length - ds);
        else B.ArrayResize(dst, ds + n);
      }
      const tmp = new Array(n);
      for (let k = 0; k < n; k++) { const x = src[src.$s ? src.length - 1 - (ss + k) : ss + k]; tmp[k] = x && typeof x === 'object' && !Array.isArray(x) && x.constructor.$cl ? x.constructor.$cl(x) : x; }
      for (let k = 0; k < n; k++) dst[dst.$s ? dst.length - 1 - (ds + k) : ds + k] = tmp[k];
      return n;
    },
    ArrayMaximum(a, start = 0, count = -1) {
      const n = a.length;
      const end = count < 0 ? n : Math.min(n, start + count);
      let best = -1, bv = -Infinity;
      for (let i = start; i < end; i++) { const v = a[a.$s ? n - 1 - i : i]; if (best < 0 || v > bv) { bv = v; best = i; } }
      return best;
    },
    ArrayMinimum(a, start = 0, count = -1) {
      const n = a.length;
      const end = count < 0 ? n : Math.min(n, start + count);
      let best = -1, bv = Infinity;
      for (let i = start; i < end; i++) { const v = a[a.$s ? n - 1 - i : i]; if (best < 0 || v < bv) { bv = v; best = i; } }
      return best;
    },
    ArraySort(a) {
      if (!Array.isArray(a)) return false;
      const cmp = (x, y) => (Array.isArray(x) ? x[0] - y[0] : typeof x === 'string' ? (x < y ? -1 : x > y ? 1 : 0) : x - y);
      a.sort(cmp);
      if (a.$s) a.reverse();
      return true;
    },
    ArrayBsearch(a, v) {
      const n = a.length;
      if (!n) return -1;
      const get = (i) => a[a.$s ? n - 1 - i : i];
      let lo = 0, hi = n - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (get(m) < v) lo = m + 1; else hi = m; }
      if (lo > 0 && Math.abs(get(lo - 1) - v) < Math.abs(get(lo) - v)) return lo - 1;
      return lo;
    },
    ArrayReverse(a, start = 0, count = -1) {
      const end = count < 0 ? a.length : Math.min(a.length, start + count);
      for (let i = start, j = end - 1; i < j; i++, j--) { const t = a[i]; a[i] = a[j]; a[j] = t; }
      return true;
    },
    ArrayRemove(a, start, count = -1) {
      if (a.$fx) return false;
      const n = count < 0 ? a.length - start : count;
      if (start < 0 || start >= a.length) return false;
      a.splice(start, n);
      return true;
    },
    ArrayInsert(dst, src, ds, ss = 0, count = -1) {
      if (dst.$fx) return false;
      const n = count < 0 ? src.length - ss : Math.min(count, src.length - ss);
      dst.splice(ds, 0, ...src.slice(ss, ss + n));
      return true;
    },
    ArraySwap(a, b) {
      if (a.$fx || b.$fx) return false;
      const t = a.slice(); a.length = 0; a.push(...b); b.length = 0; b.push(...t);
      return true;
    },
    ArrayCompare(a, b, as = 0, bs = 0, count = -1) {
      const n = count < 0 ? Math.max(a.length - as, b.length - bs) : count;
      for (let i = 0; i < n; i++) {
        const x = a[as + i], y = b[bs + i];
        if (x === undefined && y !== undefined) return -1;
        if (y === undefined && x !== undefined) return 1;
        if (x < y) return -1; if (x > y) return 1;
      }
      return 0;
    },
    // ---- time conversions
    TimeToStruct: (t, st) => timeToStruct(t, st),
    StructToTime: (st) => structToTime(st),
    // ---- misc
    ZeroMemory: (x) => H.zero(x),
    GetPointer: (x) => x,
    CheckPointer: (p) => (!p || p.$deleted ? 0 : p.$dyn ? 1 : 2),
  };
  return B;
}

export { EMPTY };
