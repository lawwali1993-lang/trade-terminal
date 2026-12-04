// MQL5 lexer: turns source text into tokens. Directive lines (#...) become single 'dir' tokens.
// Token: { t, v, line, col, file, nl (first token on its line), ws (whitespace before) }
//   t: 'id' | 'num' | 'str' | 'op' | 'dir' | 'eof'
//   num tokens carry `f` (true for floating literals); char/color/datetime literals become num tokens.

export class MqlError extends Error {
  constructor(msg, tok, file) {
    super(msg);
    this.line = tok ? tok.line : 0;
    this.col = tok ? tok.col : 0;
    this.file = (tok && tok.file) || file || '';
  }
}

const OPS3 = ['<<=', '>>=', '...'];
const OPS2 = ['++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '::', '->', '##'];
const OPS1 = '+-*/%=<>!&|^~?:;,.()[]{}#@';

const isIdStart = (c) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_' || c > '\x7f';
const isIdChar = (c) => isIdStart(c) || (c >= '0' && c <= '9');
const isDigit = (c) => c >= '0' && c <= '9';

/** Parse a MQL datetime literal body (without D'') into seconds since 1970 (UTC). */
export function parseDateLiteral(s, now = Date.now()) {
  s = s.trim();
  let y, mo, d, h = 0, mi = 0, se = 0;
  let m = /^(\d{4})\.(\d{1,2})\.(\d{1,2})(?:\s+(\d{1,2})(?::(\d{1,2})(?::(\d{1,2}))?)?)?$/.exec(s);
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; h = +(m[4] || 0); mi = +(m[5] || 0); se = +(m[6] || 0); }
  else if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2})(?::(\d{1,2})(?::(\d{1,2}))?)?)?$/.exec(s))) { d = +m[1]; mo = +m[2]; y = +m[3]; h = +(m[4] || 0); mi = +(m[5] || 0); se = +(m[6] || 0); }
  else if ((m = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(s))) {
    const t = new Date(now); y = t.getUTCFullYear(); mo = t.getUTCMonth() + 1; d = t.getUTCDate(); h = +m[1]; mi = +m[2]; se = +(m[3] || 0);
  } else if ((m = /^(\d{4})\.(\d{1,2})$/.exec(s))) { y = +m[1]; mo = +m[2]; d = 1; }
  else if (s === '') return 0;
  else return NaN;
  return Math.floor(Date.UTC(y, mo - 1, d, h, mi, se) / 1000);
}

function decodeEscape(src, i, tokFn) {
  // src[i] is the char after backslash. returns [string, newIndex]
  const c = src[i];
  switch (c) {
    case 'n': return ['\n', i + 1];
    case 't': return ['\t', i + 1];
    case 'r': return ['\r', i + 1];
    case '0': return ['\0', i + 1];
    case 'a': return ['\x07', i + 1];
    case 'b': return ['\b', i + 1];
    case 'f': return ['\f', i + 1];
    case 'v': return ['\v', i + 1];
    case '\\': return ['\\', i + 1];
    case '"': return ['"', i + 1];
    case "'": return ["'", i + 1];
    case '?': return ['?', i + 1];
    case 'x': case 'X': {
      let j = i + 1, h = '';
      while (j < src.length && h.length < 4 && /[0-9a-fA-F]/.test(src[j])) h += src[j++];
      if (!h) return ['x', i + 1];
      return [String.fromCharCode(parseInt(h, 16)), j];
    }
    case 'u': case 'U': {
      let j = i + 1, h = '';
      while (j < src.length && h.length < 4 && /[0-9a-fA-F]/.test(src[j])) h += src[j++];
      if (!h) return ['u', i + 1];
      return [String.fromCharCode(parseInt(h, 16)), j];
    }
    default: return [c, i + 1];
  }
  void tokFn;
}

/**
 * Tokenize MQL5 source. Returns tokens (with a final eof token).
 * opts: { file, lineOffset }
 */
export function lex(src, opts = {}) {
  const file = opts.file || '';
  const toks = [];
  let i = 0, line = 1 + (opts.lineOffset || 0), lineStart = 0;
  let nl = true, ws = false;
  const n = src.length;
  const err = (msg, l = line, c = i - lineStart + 1) => { throw new MqlError(msg, { line: l, col: c, file }); };
  const push = (t, v, l, c, extra) => {
    const tok = { t, v, line: l, col: c, file, nl, ws };
    if (extra) Object.assign(tok, extra);
    toks.push(tok);
    nl = false; ws = false;
    return tok;
  };
  while (i < n) {
    const c = src[i];
    if (c === '\n') { i++; line++; lineStart = i; nl = true; ws = true; continue; }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v' || c === '﻿' || c === ' ') { i++; ws = true; continue; }
    if (c === '/' && src[i + 1] === '/') {
      const s = i + 2;
      while (i < n && src[i] !== '\n') i++;
      // keep the last line comment (used for input parameter captions)
      const txt = src.slice(s, i).trim();
      if (toks.length && toks[toks.length - 1].line === line) toks[toks.length - 1].comment = txt;
      ws = true; continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const sl = line, sc = i - lineStart + 1;
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') { line++; lineStart = i + 1; } i++; }
      if (i >= n) err('unterminated comment', sl, sc);
      i += 2; ws = true; continue;
    }
    const l = line, col = i - lineStart + 1;
    // preprocessor directive: '#' first on a line
    if (c === '#' && nl) {
      let j = i + 1, text = '';
      let endLine = line;
      while (j < n) {
        const ch = src[j];
        if (ch === '\\' && (src[j + 1] === '\n' || (src[j + 1] === '\r' && src[j + 2] === '\n'))) { j += src[j + 1] === '\r' ? 3 : 2; endLine++; lineStart = j; text += ' '; continue; }
        if (ch === '\n') break;
        if (ch === '/' && src[j + 1] === '/') { while (j < n && src[j] !== '\n') j++; break; }
        if (ch === '/' && src[j + 1] === '*') {
          j += 2;
          while (j < n && !(src[j] === '*' && src[j + 1] === '/')) { if (src[j] === '\n') { endLine++; lineStart = j + 1; } j++; }
          j += 2; text += ' '; continue;
        }
        if (ch === '"' || ch === "'") {
          const q = ch; text += ch; j++;
          while (j < n && src[j] !== q && src[j] !== '\n') { if (src[j] === '\\') { text += src[j]; j++; } text += src[j]; j++; }
          if (src[j] === q) { text += q; j++; }
          continue;
        }
        text += ch; j++;
      }
      line = endLine;
      push('dir', text, l, col);
      i = j;
      continue;
    }
    if (isIdStart(c)) {
      let j = i + 1;
      while (j < n && isIdChar(src[j])) j++;
      const word = src.slice(i, j);
      // C'..' color literal, D'..' datetime literal
      if ((word === 'C' || word === 'D') && src[j] === "'") {
        let k = j + 1;
        while (k < n && src[k] !== "'" && src[k] !== '\n') k++;
        if (src[k] !== "'") err('unterminated literal');
        const body = src.slice(j + 1, k);
        if (word === 'C') {
          const parts = body.split(',').map((x) => x.trim());
          if (parts.length === 3) {
            const v = parts.map((x) => (/^0x/i.test(x) ? parseInt(x, 16) : parseInt(x, 10)));
            if (v.some((x) => !(x >= 0 && x <= 255))) err('invalid color literal');
            push('num', v[0] | (v[1] << 8) | (v[2] << 16), l, col, { lit: 'color' });
          } else {
            // C'name' web color is resolved by the compiler
            push('id', 'clr' + body.trim(), l, col);
          }
        } else {
          const v = parseDateLiteral(body);
          if (!(v === v)) err("invalid date literal D'" + body + "'");
          push('num', v, l, col, { lit: 'datetime' });
        }
        i = k + 1;
        continue;
      }
      push('id', word, l, col);
      i = j;
      continue;
    }
    if (isDigit(c) || (c === '.' && isDigit(src[i + 1]))) {
      let j = i, f = false, v;
      if (c === '0' && (src[i + 1] === 'x' || src[i + 1] === 'X')) {
        j = i + 2;
        while (j < n && /[0-9a-fA-F]/.test(src[j])) j++;
        v = parseInt(src.slice(i + 2, j), 16);
        if (!(v === v)) err('invalid hex literal');
      } else {
        while (j < n && isDigit(src[j])) j++;
        if (src[j] === '.' && src[j + 1] !== '.') { f = true; j++; while (j < n && isDigit(src[j])) j++; }
        if ((src[j] === 'e' || src[j] === 'E') && (isDigit(src[j + 1]) || ((src[j + 1] === '+' || src[j + 1] === '-') && isDigit(src[j + 2])))) {
          f = true; j += 2; while (j < n && isDigit(src[j])) j++;
        }
        v = Number(src.slice(i, j));
      }
      // optional C suffixes
      while (j < n && /[uUlLfF]/.test(src[j])) { if (src[j] === 'f' || src[j] === 'F') f = true; j++; }
      if (j < n && isIdStart(src[j])) err('invalid number');
      push('num', v, l, col, { f, raw: src.slice(i, j) });
      i = j;
      continue;
    }
    if (c === '"') {
      let j = i + 1, s = '';
      while (true) {
        if (j >= n || src[j] === '\n') err('unterminated string', l, col);
        const ch = src[j];
        if (ch === '"') { j++; break; }
        if (ch === '\\') {
          if (src[j + 1] === '\n') { j += 2; line++; lineStart = j; continue; }
          const [e, k] = decodeEscape(src, j + 1); s += e; j = k; continue;
        }
        s += ch; j++;
      }
      push('str', s, l, col);
      i = j;
      continue;
    }
    if (c === "'") {
      let j = i + 1, v;
      if (src[j] === '\\') { const [e, k] = decodeEscape(src, j + 1); v = e.charCodeAt(0); j = k; }
      else { v = src.charCodeAt(j); j++; }
      if (src[j] !== "'") err('invalid character literal');
      push('num', v, l, col, { lit: 'char' });
      i = j + 1;
      continue;
    }
    let op = null;
    for (const o of OPS3) if (src.startsWith(o, i)) { op = o; break; }
    if (!op) for (const o of OPS2) if (src.startsWith(o, i)) { op = o; break; }
    if (!op && OPS1.includes(c)) op = c;
    if (!op) err("unexpected character '" + c + "'");
    push('op', op, l, col);
    i += op.length;
  }
  toks.push({ t: 'eof', v: '', line, col: i - lineStart + 1, file, nl: true, ws: true });
  return toks;
}
