// MQL5 preprocessor: #define / #undef / #ifdef / #ifndef / #else / #endif / #include / #property / #import / #resource
import { lex, MqlError } from './lexer.js';

const BUILD = 5000;

function normInc(name) { return name.replace(/\//g, '\\').replace(/\\+/g, '\\').replace(/^\\+/, '').toLowerCase(); }

/**
 * preprocess(mainName, mainText, resolve)
 *   resolve(name, isSystem) -> { name, text } | null
 * returns { tokens, props: [{name, toks, line, file}], warnings, files }
 */
export function preprocess(mainName, mainText, resolve, opts = {}) {
  const macros = new Map();
  const props = [];
  const warnings = [];
  const included = new Set();
  const out = [];
  const files = [mainName];
  const now = opts.now || Date.now();

  const def = (name, body) => macros.set(name, { params: null, body: lex(String(body), { file: '<builtin>' }).slice(0, -1) });
  def('__MQL5__', '1');
  def('__MQL__', '1');
  def('__MQLBUILD__', BUILD);
  def('__MQL5BUILD__', BUILD);
  for (const [k, v] of Object.entries(opts.defines || {})) def(k, v);

  function parseDirective(tok) {
    const text = tok.v;
    const m = /^\s*([A-Za-z_]+)\s*([\s\S]*)$/.exec(text);
    if (!m) return { name: '', rest: '' };
    return { name: m[1], rest: m[2] };
  }

  function relex(text, tok) {
    // lex directive arguments keeping the original position
    const t = lex(text, { file: tok.file, lineOffset: tok.line - 1 }).slice(0, -1);
    for (const x of t) { x.col += tok.col; }
    return t;
  }

  function processFile(name, text, depth) {
    if (depth > 32) throw new MqlError('#include nesting too deep', null, name);
    const toks = lex(text, { file: name });
    const cond = []; // stack of {active, taken, parentActive}
    let active = true;
    let importBlock = null;
    const stream = [];
    let pending = [];
    const flush = () => { if (pending.length) { for (const x of expand(pending, new Set(), null)) stream.push(x); pending = []; } };
    for (let i = 0; i < toks.length; i++) {
      const tok = toks[i];
      if (tok.t === 'eof') break;
      if (tok.t !== 'dir') { if (active) pending.push(tok); continue; }
      const { name: d, rest } = parseDirective(tok);
      switch (d) {
        case 'ifdef': case 'ifndef': {
          const id = rest.trim().split(/\s+/)[0];
          const has = macros.has(id);
          const val = d === 'ifdef' ? has : !has;
          cond.push({ parentActive: active, taken: val });
          active = active && val;
          break;
        }
        case 'else': {
          const c = cond[cond.length - 1];
          if (!c) throw new MqlError('#else without #ifdef', tok);
          active = c.parentActive && !c.taken;
          c.taken = true;
          break;
        }
        case 'endif': {
          const c = cond.pop();
          if (!c) throw new MqlError('#endif without #ifdef', tok);
          active = c.parentActive;
          break;
        }
        default: {
          if (!active) break;
          if (d === 'define' || d === 'undef' || d === 'include' || d === 'import') flush();
          if (d === 'define') {
            const mm = /^([A-Za-z_]\w*)(\(([^)]*)\))?\s*([\s\S]*)$/.exec(rest.replace(/^\s+/, ''));
            if (!mm) throw new MqlError('invalid #define', tok);
            const nm = mm[1];
            // function-like only when '(' immediately follows the name
            const fnLike = mm[2] !== undefined && rest.replace(/^\s+/, '').startsWith(nm + '(');
            let params = null, body;
            if (fnLike) {
              params = mm[3].split(',').map((s) => s.trim()).filter(Boolean);
              body = mm[4];
            } else {
              body = rest.replace(/^\s+/, '').slice(nm.length);
            }
            const btoks = body.trim() ? relex(body, tok) : [];
            macros.set(nm, { params, body: btoks, file: tok.file, line: tok.line });
          } else if (d === 'undef') {
            macros.delete(rest.trim());
          } else if (d === 'include') {
            const mm = /^\s*[<"]([^>"]+)[>"]/.exec(rest);
            if (!mm) throw new MqlError('invalid #include', tok);
            const isSys = rest.trim().startsWith('<');
            const key = normInc(mm[1]);
            const res = resolve(mm[1], isSys, name);
            if (!res) throw new MqlError("can't open \"" + mm[1] + '" include file', tok);
            const rkey = normInc(res.name || mm[1]);
            if (included.has(rkey) || included.has(key)) break;
            included.add(rkey); included.add(key);
            files.push(res.name || mm[1]);
            const sub = processFile(res.name || mm[1], res.text, depth + 1);
            for (const t of sub) stream.push(t);
          } else if (d === 'property') {
            const mm = /^([A-Za-z_]\w*)\s*([\s\S]*)$/.exec(rest.trim());
            if (mm) props.push({ name: mm[1], toks: mm[2].trim() ? relex(mm[2], tok) : [], line: tok.line, file: tok.file });
          } else if (d === 'import') {
            const mm = /^\s*"([^"]*)"/.exec(rest);
            if (mm) { importBlock = mm[1]; stream.push({ t: 'import', v: mm[1], line: tok.line, col: tok.col, file: tok.file }); }
            else if (importBlock !== null) { importBlock = null; stream.push({ t: 'import', v: '', line: tok.line, col: tok.col, file: tok.file }); }
          } else if (d === 'resource' || d === 'pragma' || d === 'line' || d === 'error' || d === 'warning') {
            if (d === 'error') throw new MqlError('#error ' + rest, tok);
          } else {
            warnings.push({ msg: 'unknown directive #' + d, line: tok.line, file: tok.file });
          }
        }
      }
    }
    flush();
    if (cond.length) throw new MqlError('unterminated #ifdef', toks[toks.length - 1]);
    if (importBlock !== null) stream.push({ t: 'import', v: '', line: 0, col: 0, file: name });
    return stream;
  }

  // ---- macro expansion -------------------------------------------------------------
  let counter = 0;
  function expand(tokens, disabled, ctxTok) {
    const res = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.t !== 'id') { res.push(tok); continue; }
      const v = tok.v;
      if (v === '__LINE__') { res.push({ ...tok, t: 'num', v: (ctxTok || tok).line, f: false }); continue; }
      if (v === '__FILE__') { res.push({ ...tok, t: 'str', v: (ctxTok || tok).file }); continue; }
      if (v === '__PATH__') { res.push({ ...tok, t: 'str', v: (ctxTok || tok).file }); continue; }
      if (v === '__DATE__' || v === '__DATETIME__') {
        const d = new Date(now);
        const s = v === '__DATE__' ? Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) : now;
        res.push({ ...tok, t: 'num', v: Math.floor(s / 1000), f: false, lit: 'datetime' }); continue;
      }
      if (v === '__COUNTER__') { res.push({ ...tok, t: 'num', v: counter++, f: false }); continue; }
      const m = macros.get(v);
      if (!m || disabled.has(v)) { res.push(tok); continue; }
      if (m.params === null) {
        const body = m.body.map((b) => ({ ...b, line: tok.line, col: tok.col, file: tok.file, ws: b === m.body[0] ? tok.ws : b.ws, nl: false }));
        const sub = new Set(disabled); sub.add(v);
        for (const x of expand(body, sub, ctxTok || tok)) res.push(x);
        continue;
      }
      // function-like: need '('
      let j = i + 1;
      if (!(tokens[j] && tokens[j].t === 'op' && tokens[j].v === '(')) { res.push(tok); continue; }
      const args = [];
      let cur = [], depth = 0;
      j++;
      for (; j < tokens.length; j++) {
        const t = tokens[j];
        if (t.t === 'op' && (t.v === '(' || t.v === '[' || t.v === '{')) depth++;
        if (t.t === 'op' && (t.v === ')' || t.v === ']' || t.v === '}')) {
          if (depth === 0 && t.v === ')') break;
          depth--;
        }
        if (t.t === 'op' && t.v === ',' && depth === 0) { args.push(cur); cur = []; continue; }
        cur.push(t);
      }
      if (j >= tokens.length) throw new MqlError("unterminated macro call '" + v + "'", tok);
      if (cur.length || args.length) args.push(cur);
      if (args.length !== m.params.length && !(m.params.length === 0 && args.length === 0)) {
        throw new MqlError(`wrong parameters count for macro '${v}'`, tok);
      }
      const sub = new Set(disabled); sub.add(v);
      const expArgs = args.map((a) => expand(a, disabled, ctxTok || tok));
      const body = [];
      const B = m.body;
      for (let k = 0; k < B.length; k++) {
        const b = B[k];
        if (b.t === 'op' && b.v === '#' && B[k + 1] && B[k + 1].t === 'id' && m.params.includes(B[k + 1].v)) {
          const a = args[m.params.indexOf(B[k + 1].v)];
          body.push({ ...tok, t: 'str', v: a.map((x) => tokText(x)).join(' ') });
          k++; continue;
        }
        if (b.t === 'op' && b.v === '##' && body.length && B[k + 1]) {
          const left = body.pop();
          let right = B[k + 1];
          let rightToks = [right];
          if (right.t === 'id' && m.params.includes(right.v)) rightToks = args[m.params.indexOf(right.v)];
          const txt = tokText(left) + (rightToks.length ? tokText(rightToks[0]) : '');
          const nt = lex(txt, { file: tok.file }).slice(0, -1).map((x) => ({ ...x, line: tok.line, col: tok.col }));
          for (const x of nt) body.push(x);
          for (const x of rightToks.slice(1)) body.push(x);
          k++; continue;
        }
        if (b.t === 'id' && m.params.includes(b.v)) {
          const a = expArgs[m.params.indexOf(b.v)];
          for (const x of a) body.push(x);
          continue;
        }
        body.push({ ...b, line: tok.line, col: tok.col, file: tok.file });
      }
      for (const x of expand(body, sub, ctxTok || tok)) res.push(x);
      i = j;
    }
    return res;
  }

  included.add(normInc(mainName));
  const raw = processFile(mainName, mainText, 0);
  for (const t of raw) out.push(t);
  const last = raw.length ? raw[raw.length - 1] : { line: 1, col: 1, file: mainName };
  out.push({ t: 'eof', v: '', line: last.line, col: last.col, file: last.file || mainName });
  return { tokens: out, props, warnings, files, macros };
}

export function tokText(t) {
  if (t.t === 'str') return JSON.stringify(t.v);
  if (t.t === 'num') return t.raw || String(t.v);
  return String(t.v);
}
