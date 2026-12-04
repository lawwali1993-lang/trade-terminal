// MQL5 parser: preprocessed tokens -> AST
import { MqlError } from './lexer.js';

export const PRIM_TYPES = new Set(['void', 'bool', 'char', 'uchar', 'short', 'ushort', 'int', 'uint', 'long', 'ulong', 'float', 'double', 'string', 'datetime', 'color']);
const STORAGE = new Set(['static', 'const', 'input', 'sinput', 'extern', 'virtual']);

const BIN_PREC = {
  '||': 1, '&&': 2, '|': 3, '^': 4, '&': 5, '==': 6, '!=': 6, '<': 7, '>': 7, '<=': 7, '>=': 7, '<<': 8, '>>': 8, '+': 9, '-': 9, '*': 10, '/': 10, '%': 10,
};
const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);

export function parse(tokens, opts = {}) {
  const typeNames = new Set(opts.typeNames || []);
  const templateClasses = new Set();
  // ---- pre-scan for user type names ---------------------------------------------------
  for (let i = 0; i < tokens.length - 1; i++) {
    const t = tokens[i];
    if (t.t !== 'id') continue;
    if ((t.v === 'class' || t.v === 'struct' || t.v === 'interface' || t.v === 'enum' || t.v === 'union') && tokens[i + 1].t === 'id') {
      typeNames.add(tokens[i + 1].v);
      // template class?
      let k = i - 1;
      if (k >= 0 && tokens[k].t === 'op' && tokens[k].v === '>') {
        let d = 0; for (; k >= 0; k--) { if (tokens[k].v === '>') d++; else if (tokens[k].v === '<') { d--; if (d === 0) break; } }
        if (k > 0 && tokens[k - 1].v === 'template') templateClasses.add(tokens[i + 1].v);
      }
    } else if (t.v === 'typedef') {
      let j = i + 1, last = null, depth = 0;
      for (; j < tokens.length && !(tokens[j].v === ';' && depth === 0); j++) {
        if (tokens[j].v === '(') { depth++; if (tokens[j + 1] && tokens[j + 1].v === '*' && tokens[j + 2] && tokens[j + 2].t === 'id') last = tokens[j + 2].v; }
        else if (tokens[j].v === ')') depth--;
      }
      if (!last) { const p = tokens[j - 1]; if (p && p.t === 'id') last = p.v; }
      if (last) typeNames.add(last);
    } else if (t.v === 'template' && tokens[i + 1].v === '<') {
      for (let j = i + 2; j < tokens.length && tokens[j].v !== '>'; j++) {
        if ((tokens[j].v === 'typename' || tokens[j].v === 'class') && tokens[j + 1].t === 'id') typeNames.add(tokens[j + 1].v);
      }
    }
  }

  let p = 0;
  const peek = (o = 0) => tokens[Math.min(p + o, tokens.length - 1)];
  const next = () => tokens[p++];
  const isOp = (v, o = 0) => { const t = peek(o); return t.t === 'op' && t.v === v; };
  const isId = (v, o = 0) => { const t = peek(o); return t.t === 'id' && t.v === v; };
  const err = (msg, t = peek()) => { throw new MqlError(msg, t); };
  const expectOp = (v) => { const t = next(); if (t.t !== 'op' || t.v !== v) { p--; err(`'${v}' expected` + (t.t === 'eof' ? ' (unexpected end of file)' : `, found '${t.v}'`), t); } return t; };
  const expectId = (what = 'identifier') => { const t = next(); if (t.t !== 'id') { p--; err(what + ' expected, found \'' + t.v + "'", t); } return t; };
  const pos = (t) => ({ line: t.line, col: t.col, file: t.file });
  const isTypeName = (v) => PRIM_TYPES.has(v) || typeNames.has(v) || v === 'unsigned' || v === 'signed';

  // ---- types ---------------------------------------------------------------------------
  function parseType() {
    const t0 = peek();
    let isConst = false;
    while (isId('const')) { next(); isConst = true; }
    let t = expectId('type');
    let name = t.v;
    if (name === 'unsigned' || name === 'signed') {
      const u = name === 'unsigned';
      if (peek().t === 'id' && PRIM_TYPES.has(peek().v)) name = next().v; else name = 'int';
      if (u) name = { int: 'uint', char: 'uchar', short: 'ushort', long: 'ulong' }[name] || name;
    }
    if (!isTypeName(name)) { p--; err("declaration without type or unknown type '" + name + "'", t); }
    let args = null;
    if (isOp('<') && (templateClasses.has(name) || typeNames.has(name) && !PRIM_TYPES.has(name))) {
      next(); args = [];
      while (!isOp('>')) { args.push(parseTypeWithPtr()); if (isOp(',')) next(); else break; }
      expectOp('>');
    }
    // trailing const (e.g. "int const")
    while (isId('const')) { next(); isConst = true; }
    return { name, args, isConst, pos: pos(t0) };
  }
  function parseTypeWithPtr() {
    const ty = parseType();
    if (isOp('*')) { next(); ty.ptr = true; }
    if (isOp('&')) { next(); ty.ref = true; }
    return ty;
  }

  function looksLikeDecl() {
    // [storage]* Type [<..>] [*|&]* identifier
    let o = 0;
    while (peek(o).t === 'id' && STORAGE.has(peek(o).v)) o++;
    const t = peek(o);
    if (t.t !== 'id' || !isTypeName(t.v)) return false;
    if (t.v === 'unsigned' || t.v === 'signed') return true;
    o++;
    if (PRIM_TYPES.has(t.v) && peek(o).t === 'op' && peek(o).v === '(') return false; // function-style cast
    if (peek(o).t === 'op' && peek(o).v === '<') { // template args
      let d = 0;
      for (; o < 200; o++) { const x = peek(o); if (x.v === '<') d++; else if (x.v === '>') { d--; if (d === 0) { o++; break; } } else if (x.t === 'eof' || x.v === ';') return false; }
    }
    while (peek(o).t === 'id' && peek(o).v === 'const') o++;
    while (peek(o).t === 'op' && (peek(o).v === '*' || peek(o).v === '&')) o++;
    while (peek(o).t === 'id' && peek(o).v === 'const') o++;
    return peek(o).t === 'id';
  }

  // ---- expressions ---------------------------------------------------------------------
  function parseExpr() { // with comma
    const e = parseAssign();
    if (isOp(',')) {
      const list = [e];
      while (isOp(',')) { next(); list.push(parseAssign()); }
      return { k: 'comma', list, pos: e.pos };
    }
    return e;
  }
  function parseAssign() {
    const t0 = peek();
    const lhs = parseCond();
    const t = peek();
    if (t.t === 'op' && ASSIGN_OPS.has(t.v)) {
      next();
      const rhs = isOp('{') ? parseInitList() : parseAssign();
      return { k: 'assign', op: t.v, a: lhs, b: rhs, pos: pos(t0) };
    }
    return lhs;
  }
  function parseCond() {
    const c = parseBin(1);
    if (isOp('?')) {
      const t = next();
      const a = parseAssign();
      expectOp(':');
      const b = parseAssign();
      return { k: 'cond', c, a, b, pos: pos(t) };
    }
    return c;
  }
  function parseBin(minPrec) {
    let a = parseUnary();
    for (;;) {
      const t = peek();
      if (t.t !== 'op') break;
      const pr = BIN_PREC[t.v];
      if (!pr || pr < minPrec) break;
      next();
      const b = parseBin(pr + 1);
      a = { k: 'bin', op: t.v, a, b, pos: pos(t) };
    }
    return a;
  }
  function tryCast() {
    // at '(' : check '(' Type [*] ')' followed by an operand
    if (!isOp('(')) return null;
    const t1 = peek(1);
    if (t1.t !== 'id' || !isTypeName(t1.v)) return null;
    const save = p;
    try {
      next();
      const ty = parseType();
      if (isOp('*')) { next(); ty.ptr = true; }
      if (!isOp(')')) { p = save; return null; }
      next();
      const nt = peek();
      // a binary operator after ')' means it was a parenthesized expression
      if (nt.t === 'op' && !['(', '!', '~', '-', '+', '++', '--', '&'].includes(nt.v)) { p = save; return null; }
      if (nt.t === 'eof') { p = save; return null; }
      if (nt.t === 'op' && (nt.v === '-' || nt.v === '+' || nt.v === '&') && typeNames.has(t1.v) && !PRIM_TYPES.has(t1.v)) {
        // (Var) - x  with Var being a class name is unlikely; treat as cast anyway
      }
      return ty;
    } catch (e) { p = save; return null; }
  }
  function parseUnary() {
    const t = peek();
    if (t.t === 'op') {
      if (t.v === '!' || t.v === '~' || t.v === '-' || t.v === '+') { next(); return { k: 'un', op: t.v, a: parseUnary(), pos: pos(t) }; }
      if (t.v === '++' || t.v === '--') { next(); return { k: 'un', op: t.v, a: parseUnary(), pos: pos(t) }; }
      if (t.v === '&') { next(); return { k: 'addr', a: parseUnary(), pos: pos(t) }; }
      if (t.v === '*') { next(); return { k: 'deref', a: parseUnary(), pos: pos(t) }; }
      if (t.v === '(') {
        const ty = tryCast();
        if (ty) return { k: 'cast', type: ty, e: parseUnary(), pos: pos(t) };
      }
    }
    if (t.t === 'id' && t.v === 'new') {
      next();
      const ty = parseType();
      let args = [];
      if (isOp('(')) args = parseArgs();
      return parsePostfix({ k: 'new', type: ty, args, pos: pos(t) });
    }
    if (t.t === 'id' && t.v === 'sizeof') {
      next(); expectOp('(');
      let ty = null, e = null;
      if (peek().t === 'id' && isTypeName(peek().v) && (peek(1).v === ')' || peek(1).v === '*')) { ty = parseType(); if (isOp('*')) { next(); ty.ptr = true; } }
      else e = parseExpr();
      expectOp(')');
      return { k: 'sizeof', type: ty, e, pos: pos(t) };
    }
    return parsePostfix(parsePrimary());
  }
  function parseArgs() {
    expectOp('(');
    const args = [];
    if (isOp(')')) { next(); return args; }
    for (;;) {
      if (isOp(',')) { args.push({ k: 'omit', pos: pos(peek()) }); next(); continue; }
      args.push(isOp('{') ? parseInitList() : parseAssign());
      if (isOp(',')) { next(); if (isOp(')')) { args.push({ k: 'omit', pos: pos(peek()) }); } continue; }
      break;
    }
    expectOp(')');
    return args;
  }
  function parsePostfix(e) {
    for (;;) {
      const t = peek();
      if (t.t !== 'op') break;
      if (t.v === '(') { const args = parseArgs(); e = { k: 'call', f: e, args, pos: e.pos }; continue; }
      if (t.v === '[') { next(); const i = parseExpr(); expectOp(']'); e = { k: 'idx', a: e, i, pos: pos(t) }; continue; }
      if (t.v === '.' || t.v === '->') {
        next();
        let nm = expectId('member name');
        let name = nm.v;
        if (name === '~') name = '~' + expectId().v;
        e = { k: 'mem', a: e, name, pos: pos(nm) }; continue;
      }
      if (t.v === '::' && e.k === 'id') { next(); const nm = expectId(); e = { k: 'scope', cls: e.name, name: nm.v, pos: e.pos }; continue; }
      if (t.v === '++' || t.v === '--') { next(); e = { k: 'post', op: t.v, a: e, pos: pos(t) }; continue; }
      break;
    }
    return e;
  }
  function parsePrimary() {
    const t = next();
    switch (t.t) {
      case 'num': return { k: 'num', v: t.v, f: !!t.f, lit: t.lit, pos: pos(t) };
      case 'str': {
        let v = t.v;
        while (peek().t === 'str') v += next().v; // adjacent literal concatenation
        return { k: 'str', v, pos: pos(t) };
      }
      case 'id': {
        const v = t.v;
        if (v === 'true' || v === 'false') return { k: 'bool', v: v === 'true', pos: pos(t) };
        if (v === 'NULL') return { k: 'null', pos: pos(t) };
        if (v === 'this') return { k: 'this', pos: pos(t) };
        if (PRIM_TYPES.has(v) && isOp('(')) { // function-style cast
          const args = parseArgs();
          return { k: 'cast', type: { name: v }, e: args[0] || { k: 'num', v: 0, pos: pos(t) }, pos: pos(t) };
        }
        if (isOp('::')) {
          next();
          let nm = next();
          if (nm.t === 'op' && nm.v === '~') nm = { ...expectId(), v: '~' + nm.v };
          if (nm.t !== 'id') err('identifier expected', nm);
          return { k: 'scope', cls: v, name: nm.v, pos: pos(t) };
        }
        if (templateClasses.has(v) && isOp('<')) {
          // template type used in expression (e.g. function-style construction) — skip args
          let d = 0; for (;;) { const x = next(); if (x.v === '<') d++; else if (x.v === '>') { d--; if (!d) break; } else if (x.t === 'eof') break; }
        }
        return { k: 'id', name: v, pos: pos(t) };
      }
      case 'op': {
        if (t.v === '(') { const e = parseExpr(); expectOp(')'); return { k: 'paren', e, pos: pos(t) }; }
        if (t.v === '::') { const nm = expectId(); return { k: 'scope', cls: null, name: nm.v, pos: pos(t) }; }
        if (t.v === '{') { p--; return parseInitList(); }
        break;
      }
      default: break;
    }
    p--;
    err(t.t === 'eof' ? 'unexpected end of program' : `'${t.v}' - unexpected token`, t);
    return null;
  }
  function parseInitList() {
    const t = expectOp('{');
    const items = [];
    while (!isOp('}')) {
      items.push(isOp('{') ? parseInitList() : parseAssign());
      if (isOp(',')) next(); else break;
    }
    expectOp('}');
    return { k: 'initlist', items, pos: pos(t) };
  }

  // ---- declarations --------------------------------------------------------------------
  function parseStorage() {
    const s = {};
    while (peek().t === 'id' && STORAGE.has(peek().v)) s[next().v] = true;
    return s;
  }
  function parseDims() {
    const dims = [];
    while (isOp('[')) { next(); if (isOp(']')) { next(); dims.push(null); continue; } dims.push(parseCond()); expectOp(']'); }
    return dims;
  }
  // after the type: declarators "a=1, *b, c[10]"
  function parseVarDeclarators(storage, type, firstName, firstPtr, firstRef, out, inClass) {
    let name = firstName, ptr = firstPtr, ref = firstRef;
    for (;;) {
      const dims = parseDims();
      let init = null;
      if (isOp('=')) { next(); init = isOp('{') ? parseInitList() : parseAssign(); }
      else if (isOp('(') && !inClass) { // constructor-style init: CFoo obj(1,2);
        const args = parseArgs();
        init = { k: 'ctorargs', args, pos: pos(name) };
      }
      const commentTok = tokens[p - 1];
      out.push({ k: 'var', storage, type: { ...type, ptr: type.ptr || ptr, ref: ref || type.ref }, name: name.v, dims, init, pos: pos(name), comment: null, _ctok: commentTok });
      if (!isOp(',')) break;
      next();
      ptr = false; ref = false;
      while (isOp('*') || isOp('&')) { if (next().v === '*') ptr = true; else ref = true; }
      name = expectId('variable name');
    }
    const semi = expectOp(';');
    // trailing comment (input captions) attaches to the ';' or the last token on the line
    const c = semi.comment || (out.length && out[out.length - 1]._ctok && out[out.length - 1]._ctok.comment) || null;
    for (const d of out) { if (d.comment === null) d.comment = c; delete d._ctok; }
    return out;
  }

  function parseParams() {
    expectOp('(');
    const params = [];
    if (isId('void') && peek(1).v === ')') next();
    while (!isOp(')')) {
      if (isOp('...')) { next(); params.push({ variadic: true }); break; }
      const ty = parseType();
      let ptr = false, ref = false;
      while (isOp('*') || isOp('&')) { if (next().v === '*') ptr = true; else ref = true; }
      while (isId('const')) next();
      let name = null;
      if (peek().t === 'id') name = next().v;
      const dims = parseDims();
      let def = null;
      if (isOp('=')) { next(); def = parseAssign(); }
      params.push({ type: { ...ty, ptr, ref: ref || ty.ref }, name, dims, def, pos: ty.pos });
      if (isOp(',')) next(); else break;
    }
    expectOp(')');
    return params;
  }

  function parseFuncRest(storage, ret, nameTok, cls, extra = {}) {
    const params = parseParams();
    let isConstM = false, pure = false;
    for (;;) {
      if (isId('const')) { next(); isConstM = true; continue; }
      if (isId('override') || isId('final')) { next(); continue; }
      break;
    }
    let init = null;
    if (isOp(':') && (extra.isCtor)) {
      next(); init = [];
      for (;;) {
        const nm = expectId();
        let args;
        if (isOp('{')) { const il = parseInitList(); args = il.items; } else args = parseArgs();
        init.push({ name: nm.v, args, pos: pos(nm) });
        if (isOp(',')) next(); else break;
      }
    }
    if (isOp('=') && peek(1).t === 'num' && peek(1).v === 0) { next(); next(); pure = true; }
    let body = null;
    if (isOp('{')) body = parseBlock();
    else expectOp(';');
    return { k: 'func', storage, ret, name: nameTok.v, cls, params, body, isConstM, pure, init, isCtor: !!extra.isCtor, isDtor: !!extra.isDtor, template: extra.template || null, imported: extra.imported || null, pos: pos(nameTok) };
  }

  function parseEnum() {
    const t = next(); // 'enum'
    let name = null;
    if (peek().t === 'id') name = next().v;
    expectOp('{');
    const items = [];
    while (!isOp('}')) {
      const it = expectId('enumerator');
      let value = null;
      if (isOp('=')) { next(); value = parseCond(); }
      items.push({ name: it.v, value, pos: pos(it), comment: null });
      if (isOp(',')) { const c = next(); items[items.length - 1].comment = c.comment || it.comment || null; } else { items[items.length - 1].comment = it.comment || null; break; }
    }
    expectOp('}');
    if (isOp(';')) next();
    return { k: 'enum', name, items, pos: pos(t) };
  }

  function parseClass(template) {
    const kw = next(); // class/struct/interface/union
    const nameTok = expectId('class name');
    const name = nameTok.v;
    if (isOp(';')) { next(); return { k: 'fwd', name, pos: pos(nameTok) }; }
    let base = null;
    if (isOp(':')) {
      next();
      if (isId('public') || isId('private') || isId('protected') || isId('virtual')) next();
      const bt = parseType();
      base = bt.name;
    }
    expectOp('{');
    const members = [];
    let access = kw.v === 'struct' || kw.v === 'interface' ? 'public' : 'private';
    while (!isOp('}')) {
      if (isOp(';')) { next(); continue; }
      if ((isId('public') || isId('private') || isId('protected')) && isOp(':', 1)) { access = next().v; next(); continue; }
      if (isId('enum')) { const en = parseEnum(); en.scope = name; members.push(en); continue; }
      if (isId('class') || isId('struct') || isId('union') || isId('interface')) { const c = parseClass(null); c.outer = name; members.push(c); continue; }
      if (isId('template')) { const tpl = parseTemplateHead(); members.push(...parseMember(name, access, tpl)); continue; }
      if (isId('friend')) { while (!isOp(';')) next(); next(); continue; }
      if (isId('typedef')) { parseTypedef(); continue; }
      members.push(...parseMember(name, access, null, kw.v === 'interface'));
    }
    expectOp('}');
    while (peek().t === 'id' && !isOp(';')) { // struct S {...} var;  (rare)
      next(); if (isOp(',')) next();
    }
    if (isOp(';')) next();
    return { k: 'class', kind: kw.v === 'union' ? 'struct' : kw.v, name, base, members, template, pos: pos(nameTok) };
  }

  function parseMember(cls, access, template, isInterface) {
    const storage = parseStorage();
    // constructor / destructor
    if (isOp('~') && isId(cls, 1)) {
      next(); const nt = next();
      const f = parseFuncRest(storage, { name: 'void' }, { ...nt, v: '~' + cls }, null, { isDtor: true });
      f.access = access;
      return [f];
    }
    if (isId(cls) && isOp('(', 1)) {
      const nt = next();
      const f = parseFuncRest(storage, { name: 'void' }, nt, null, { isCtor: true, template });
      f.access = access;
      return [f];
    }
    const ty = parseType();
    let ptr = false, ref = false;
    while (isOp('*') || isOp('&')) { if (next().v === '*') ptr = true; else ref = true; }
    if (isId('operator')) {
      next();
      let op = '';
      if (isOp('(') && isOp(')', 1)) { next(); next(); op = '()'; } else if (isOp('[')) { next(); expectOp(']'); op = '[]'; } else op = next().v;
      const f = parseFuncRest(storage, { ...ty, ptr, ref }, { ...peek(), v: 'operator' + op }, null, { template });
      f.access = access; f.isOperator = op;
      return [f];
    }
    const nameTok = expectId('member name');
    if (isOp('(')) {
      const f = parseFuncRest(storage, { ...ty, ptr, ref }, nameTok, null, { template });
      f.access = access;
      if (isInterface) { f.storage = { ...f.storage, virtual: true }; if (!f.body) f.pure = true; }
      return [f];
    }
    const out = parseVarDeclarators(storage, ty, nameTok, ptr, ref, [], true);
    for (const d of out) d.access = access;
    return out;
  }

  function parseTemplateHead() {
    next(); // template
    expectOp('<');
    const names = [];
    while (!isOp('>')) {
      if (isId('typename') || isId('class')) next();
      const n = expectId(); names.push(n.v); typeNames.add(n.v);
      if (isOp(',')) next();
    }
    expectOp('>');
    return names;
  }

  function parseTypedef() {
    const t = next(); // typedef
    const ret = parseType();
    if (isOp('*')) { next(); ret.ptr = true; }
    if (isOp('(')) { // function pointer
      next(); expectOp('*'); const nm = expectId(); expectOp(')');
      const params = parseParams();
      expectOp(';');
      return { k: 'typedef', name: nm.v, fn: { ret, params }, pos: pos(t) };
    }
    const nm = expectId();
    expectOp(';');
    return { k: 'typedef', name: nm.v, type: ret, pos: pos(t) };
  }

  // ---- statements ----------------------------------------------------------------------
  function parseBlock() {
    const t = expectOp('{');
    const body = [];
    while (!isOp('}')) {
      if (peek().t === 'eof') err("'}' expected - unbalanced braces", t);
      body.push(parseStmt());
    }
    expectOp('}');
    return { k: 'block', body, pos: pos(t) };
  }
  function parseLocalDecl() {
    const t0 = peek();
    const storage = parseStorage();
    const ty = parseType();
    let ptr = false, ref = false;
    while (isOp('*') || isOp('&')) { if (next().v === '*') ptr = true; else ref = true; }
    const nameTok = expectId('variable name');
    const decls = parseVarDeclarators(storage, ty, nameTok, ptr, ref, [], false);
    return { k: 'vars', decls, pos: pos(t0) };
  }
  function parseStmt() {
    const t = peek();
    if (t.t === 'op') {
      if (t.v === '{') return parseBlock();
      if (t.v === ';') { next(); return { k: 'empty', pos: pos(t) }; }
    }
    if (t.t === 'id') {
      switch (t.v) {
        case 'if': {
          next(); expectOp('('); const c = parseExpr(); expectOp(')');
          const a = parseStmt();
          let b = null;
          if (isId('else')) { next(); b = parseStmt(); }
          return { k: 'if', c, a, b, pos: pos(t) };
        }
        case 'while': { next(); expectOp('('); const c = parseExpr(); expectOp(')'); return { k: 'while', c, body: parseStmt(), pos: pos(t) }; }
        case 'do': {
          next(); const body = parseStmt();
          if (!isId('while')) err("'while' expected");
          next(); expectOp('('); const c = parseExpr(); expectOp(')'); if (isOp(';')) next();
          return { k: 'do', c, body, pos: pos(t) };
        }
        case 'for': {
          next(); expectOp('(');
          let init = null;
          if (!isOp(';')) { if (looksLikeDecl()) init = parseLocalDecl(); else { init = { k: 'expr', e: parseExpr() }; expectOp(';'); } }
          else next();
          const c = isOp(';') ? null : parseExpr(); expectOp(';');
          const u = isOp(')') ? null : parseExpr(); expectOp(')');
          return { k: 'for', init, c, u, body: parseStmt(), pos: pos(t) };
        }
        case 'switch': {
          next(); expectOp('('); const e = parseExpr(); expectOp(')');
          expectOp('{');
          const cases = [];
          let cur = null;
          while (!isOp('}')) {
            if (isId('case')) {
              const ct = next();
              const v = parseCond();
              expectOp(':');
              if (cur && cur.body.length === 0 && cur.tests) cur.tests.push(v);
              else { cur = { tests: [v], body: [], pos: pos(ct) }; cases.push(cur); }
              continue;
            }
            if (isId('default')) { next(); expectOp(':'); cur = { tests: null, body: [], pos: pos(t) }; cases.push(cur); continue; }
            if (!cur) err("'case' expected");
            cur.body.push(parseStmt());
          }
          expectOp('}');
          return { k: 'switch', e, cases, pos: pos(t) };
        }
        case 'break': next(); expectOp(';'); return { k: 'break', pos: pos(t) };
        case 'continue': next(); expectOp(';'); return { k: 'continue', pos: pos(t) };
        case 'return': {
          next();
          if (isOp(';')) { next(); return { k: 'return', e: null, pos: pos(t) }; }
          const e = isOp('{') ? parseInitList() : parseExpr(); expectOp(';');
          return { k: 'return', e, pos: pos(t) };
        }
        case 'delete': {
          next();
          if (isOp('[')) { next(); expectOp(']'); }
          const e = parseExpr(); expectOp(';'); return { k: 'delete', e, pos: pos(t) };
        }
        case 'enum': { const en = parseEnum(); en.local = true; return en; }
        case 'struct': case 'class': {
          if (peek(1).t === 'id' && (peek(2).v === '{' || peek(2).v === ':')) { const c = parseClass(null); c.local = true; return c; }
          break;
        }
        case 'typedef': return parseTypedef();
        default: break;
      }
      if (looksLikeDecl()) return parseLocalDecl();
    }
    const e = parseExpr();
    expectOp(';');
    return { k: 'expr', e, pos: e.pos };
  }

  // ---- top level -----------------------------------------------------------------------
  const decls = [];
  let importing = null;
  while (peek().t !== 'eof') {
    const t = peek();
    if (t.t === 'import') { next(); importing = t.v || null; continue; }
    if (t.t === 'op' && t.v === ';') { next(); continue; }
    if (t.t === 'id' && (t.v === 'input' || t.v === 'sinput') && isId('group', 1) && peek(2).t === 'str') {
      next(); next(); const s = next(); if (isOp(';')) next();
      decls.push({ k: 'inputGroup', text: s.v, pos: pos(t) }); continue;
    }
    let template = null;
    if (isId('template')) template = parseTemplateHead();
    if (isId('class') || isId('struct') || isId('interface') || isId('union')) {
      if (peek(1).t === 'id' && (peek(2).v === '{' || peek(2).v === ':' || peek(2).v === ';')) { decls.push(parseClass(template)); continue; }
    }
    if (isId('enum')) { decls.push(parseEnum()); continue; }
    if (isId('typedef')) { decls.push(parseTypedef()); continue; }
    const storage = parseStorage();
    if (peek().t === 'id' && isOp('::', 1) && (peek(2).v === peek().v || (peek(2).v === '~'))) {
      const clsTok = next(); next();
      let dtor = false;
      if (isOp('~')) { next(); dtor = true; }
      const mt = expectId('member name');
      decls.push(parseFuncRest(storage, { name: 'void' }, { ...mt, v: dtor ? '~' + mt.v : mt.v }, clsTok.v, { isCtor: !dtor, isDtor: dtor, template }));
      continue;
    }
    const ty = parseType();
    let ptr = false, ref = false;
    while (isOp('*') || isOp('&')) { if (next().v === '*') ptr = true; else ref = true; }
    let nameTok = expectId('name');
    // out-of-class member definition: Type Class::name(...)  or ctor Class::Class(...)
    if (isOp('::')) {
      next();
      let dtor = false;
      if (isOp('~')) { next(); dtor = true; }
      const mt = expectId('member name');
      const cls = nameTok.v;
      if (isOp('(')) {
        const isCtor = !dtor && mt.v === cls;
        const f = parseFuncRest(storage, { ...ty, ptr, ref }, { ...mt, v: dtor ? '~' + mt.v : mt.v }, cls, { isCtor, isDtor: dtor, template });
        decls.push(f);
      } else {
        // static member definition: int CFoo::count = 0;
        const out = parseVarDeclarators(storage, ty, mt, ptr, ref, [], false);
        for (const d of out) { d.k = 'staticdef'; d.cls = cls; decls.push(d); }
      }
      continue;
    }
    // constructor defined outside: Class::Class(...) -> parsed above via type=Class, name=... handled when type is class & '::'
    if (isOp('(')) {
      const f = parseFuncRest(storage, { ...ty, ptr, ref }, nameTok, null, { template, imported: importing });
      decls.push(f);
      continue;
    }
    const out = parseVarDeclarators(storage, ty, nameTok, ptr, ref, [], false);
    for (const d of out) decls.push(d);
  }
  return { decls, typeNames, templateClasses };
}
