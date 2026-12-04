// MQL5 compiler: AST -> type-checked JavaScript module.
// The generated module is a factory  (function($R){ ... return exports; })  executed by the runtime.
import { lex, MqlError } from './lexer.js';
import { preprocess } from './preproc.js';
import { parse, PRIM_TYPES } from './parser.js';
import { ENUMS, CONSTS, ENUM_CONSTS } from './constants.js';
import { BUILTINS } from './builtins-sig.js';
import { PRELUDE, STDLIB } from './stdlib.js';

// ---------------------------------------------------------------------------------- types
const P = (n) => ({ k: 'p', n });
const TY = {};
for (const n of PRIM_TYPES) TY[n] = P(n);
const DYN = { k: 'd' }, NULLT = { k: 'null' }, ANY = { k: 'any' }, FN = (fn) => ({ k: 'fn', fn });
const INT_SIZE = { char: 1, uchar: 1, short: 2, ushort: 2, int: 4, uint: 4, color: 4, long: 8, ulong: 8, datetime: 8 };
const UNSIGNED = new Set(['uchar', 'ushort', 'uint', 'ulong']);
const isInt = (t) => (t.k === 'p' && INT_SIZE[t.n] !== undefined) || t.k === 'e';
const isBool = (t) => t.k === 'p' && t.n === 'bool';
const isFloat = (t) => t.k === 'p' && (t.n === 'double' || t.n === 'float');
const isNum = (t) => isInt(t) || isFloat(t) || isBool(t);
const isStr = (t) => t.k === 'p' && t.n === 'string';
const isVoid = (t) => t.k === 'p' && t.n === 'void';
const isObj = (t) => t.k === 'c' && !t.ptr;
const isPtr = (t) => t.k === 'c' && t.ptr;
const isArr = (t) => t.k === 'a';
const isDyn = (t) => t.k === 'd' || t.k === 'any';
const intRank = (t) => { if (isFloat(t)) return 9; if (t.k !== 'p') return 1; const n = t.n; return n === 'ulong' ? 4 : n === 'long' || n === 'datetime' ? 3 : n === 'uint' ? 2 : 1; };
function promote(a, b) {
  if (isDyn(a) || isDyn(b)) return DYN;
  if (isFloat(a) || isFloat(b)) return TY.double;
  const r = Math.max(intRank(a), intRank(b));
  return r === 4 ? TY.ulong : r === 3 ? TY.long : r === 2 ? TY.uint : TY.int;
}
function tstr(t) {
  if (!t) return '?';
  switch (t.k) {
    case 'p': return t.n;
    case 'e': return t.n;
    case 'c': return t.n + (t.ptr ? '*' : '');
    case 'a': return tstr(t.of) + '[]'.repeat(t.dims.length);
    case 'null': return 'NULL';
    case 'fn': return 'function';
    case 'fp': return t.n || 'function pointer';
    default: return 'any';
  }
}
const sameT = (a, b) => a && b && a.k === b.k && a.n === b.n && !!a.ptr === !!b.ptr && (a.k !== 'a' || (sameT(a.of, b.of) && a.dims.length === b.dims.length));

const JS_RESERVED = new Set(('break case catch class const continue debugger default delete do else enum export extends false finally for function if import in instanceof new null return super switch this throw true try typeof var void while with yield let static implements interface package private protected public await arguments eval undefined NaN Infinity Math Number String Object Array Date JSON Error Boolean Symbol Map Set constructor prototype toString valueOf hasOwnProperty isPrototypeOf __proto__ globalThis window self console Reflect Proxy Promise Function RegExp BigInt Int32Array Float64Array').split(' '));
const jsId = (n) => (JS_RESERVED.has(n) ? n + '$' : n);

const PREDEF_VARS = {
  _Symbol: ['$V.symbol', TY.string], _Period: ['$V.period', { k: 'e', n: 'ENUM_TIMEFRAMES' }], _Point: ['$V.point', TY.double], _Digits: ['$V.digits', TY.int],
  _LastError: ['$V.err', TY.int], _StopFlag: ['$V.stop', TY.bool], _UninitReason: ['$V.uninit', TY.int], _RandomSeed: ['$V.seed', TY.uint], _IsX64: ['true', TY.bool], _AppliedTo: ['0', TY.int],
};
const HANDLERS = ['OnInit', 'OnDeinit', 'OnTick', 'OnTimer', 'OnTrade', 'OnTradeTransaction', 'OnTester', 'OnTesterInit', 'OnTesterDeinit', 'OnTesterPass', 'OnChartEvent', 'OnCalculate', 'OnStart', 'OnBookEvent'];
const BUILTIN_ENUM_TYPES = Object.keys(ENUMS).concat(['ENUM_DATATYPE']);

// ---------------------------------------------------------------------------------- compiler
class FuncInfo {
  constructor(o) { Object.assign(this, o); }
}

export class Compiler {
  constructor(opts = {}) {
    this.opts = opts;
    this.errors = [];
    this.warnings = [];
    this.classes = new Map();
    this.funcs = new Map(); // name -> [FuncInfo]
    this.globals = new Map(); // name -> var info
    this.globalOrder = [];
    this.enumTypes = new Map(); // user enum name -> {items: Map name->value}
    this.enumConsts = new Map(); // user const name -> {type, value}
    this.typedefs = new Map();
    this.inputs = [];
    this.posTab = [];
    this.posMap = new Map();
    this.lines = [];
    this.lineSrc = [];
    this.usedBuiltins = new Set();
    this.statics = []; // hoisted static locals
    this.uid = 0;
    this.importsUsed = new Set();
  }

  err(msg, pos) { throw new MqlError(msg, pos || this.curPos); }
  warn(msg, pos) { const p = pos || this.curPos || {}; this.warnings.push({ msg, line: p.line || 0, col: p.col || 0, file: p.file || '' }); }
  P(pos) {
    pos = pos || this.curPos || { line: 0, col: 0, file: '' };
    const key = pos.file + ':' + pos.line + ':' + pos.col;
    let i = this.posMap.get(key);
    if (i === undefined) { i = this.posTab.length; this.posTab.push({ line: pos.line, col: pos.col, file: pos.file }); this.posMap.set(key, i); }
    return i;
  }
  emit(code, pos) { this.lines.push(code); this.lineSrc.push(pos ? this.P(pos) : -1); }

  // ------------------------------------------------------------------ type resolution
  resolveType(tn, dims) {
    let t;
    const n = tn.name;
    if (PRIM_TYPES.has(n)) t = TY[n];
    else if (this.classes.has(n)) t = { k: 'c', n, ptr: !!tn.ptr };
    else if (this.enumTypes.has(n) || BUILTIN_ENUM_TYPES.includes(n)) t = { k: 'e', n };
    else if (this.typedefs.has(n)) { const td = this.typedefs.get(n); t = td.fn ? { k: 'fp', n, sig: td.fn } : this.resolveType(td.type); }
    else if (this.tplParams && this.tplParams.has(n)) t = DYN;
    else this.err(`'${n}' - unknown type`, tn.pos);
    if (tn.ptr && t.k === 'c') t = { ...t, ptr: true };
    if (dims && dims.length) {
      const ds = dims.map((d) => (d === null ? 0 : this.constInt(d)));
      t = { k: 'a', of: t, dims: ds };
    }
    return t;
  }
  constInt(e) {
    const v = this.evalConst(e);
    if (typeof v !== 'number' || !Number.isFinite(v)) this.err('constant expression required', e.pos);
    return Math.trunc(v);
  }
  evalConst(e) {
    switch (e.k) {
      case 'num': return e.v;
      case 'str': return e.v;
      case 'bool': return e.v;
      case 'null': return 0;
      case 'paren': return this.evalConst(e.e);
      case 'id': {
        const n = e.name;
        if (this.enumConsts.has(n)) return this.enumConsts.get(n).value;
        if (ENUM_CONSTS.has(n)) return ENUM_CONSTS.get(n).value;
        if (CONSTS[n]) return CONSTS[n][1];
        const g = this.globals.get(n);
        if (g && g.isConst && g.decl.init && g.decl.init.k !== 'initlist') return this.evalConst(g.decl.init);
        this.err(`'${n}' - constant expression required`, e.pos);
        break;
      }
      case 'scope': {
        if (this.enumConsts.has(e.name)) return this.enumConsts.get(e.name).value;
        if (ENUM_CONSTS.has(e.name)) return ENUM_CONSTS.get(e.name).value;
        this.err('constant expression required', e.pos);
        break;
      }
      case 'un': {
        const a = this.evalConst(e.a);
        switch (e.op) { case '-': return -a; case '+': return +a; case '!': return !a ? 1 : 0; case '~': return ~a; default: break; }
        break;
      }
      case 'cast': {
        const v = this.evalConst(e.e);
        const tn = e.type.name;
        if (tn === 'string') return String(v);
        if (INT_SIZE[tn] || tn === 'bool') return Math.trunc(+v);
        return +v;
      }
      case 'bin': {
        const a = this.evalConst(e.a), b = this.evalConst(e.b);
        const bothInt = Number.isInteger(a) && Number.isInteger(b) && !(e.a.f || e.b.f);
        switch (e.op) {
          case '+': return a + b; case '-': return a - b; case '*': return a * b;
          case '/': return bothInt ? Math.trunc(a / b) : a / b;
          case '%': return a % b;
          case '<<': return a << b; case '>>': return a >> b; case '&': return a & b; case '|': return a | b; case '^': return a ^ b;
          case '==': return +(a === b); case '!=': return +(a !== b); case '<': return +(a < b); case '>': return +(a > b); case '<=': return +(a <= b); case '>=': return +(a >= b);
          case '&&': return +(a && b); case '||': return +(a || b);
          default: break;
        }
        break;
      }
      case 'cond': return this.evalConst(e.c) ? this.evalConst(e.a) : this.evalConst(e.b);
      case 'sizeof': return 8;
      default: break;
    }
    this.err('constant expression required', e.pos);
    return 0;
  }

  // ------------------------------------------------------------------ entry
  compile(mainName, source, resolveInclude) {
    const resolve = (name, isSys, from) => {
      const r = resolveInclude ? resolveInclude(name, isSys, from) : null;
      if (r) return r;
      const key = name.replace(/\//g, '\\').replace(/\\+/g, '\\').replace(/^\\+/, '').toLowerCase();
      for (const [k, v] of Object.entries(STDLIB)) if (k.toLowerCase() === key) return { name: k, text: v };
      return null;
    };
    const pre = preprocess('<prelude>', PRELUDE, () => null);
    const pp = preprocess(mainName, source, resolve);
    this.props = pp.props;
    for (const w of pp.warnings) this.warnings.push(w);
    const tokens = pre.tokens.slice(0, -1).concat(pp.tokens);
    const typeNames = BUILTIN_ENUM_TYPES;
    const ast = parse(tokens, { typeNames });
    this.ast = ast;
    this.collect(ast.decls);
    this.generate();
  }

  // ------------------------------------------------------------------ declaration collection
  collect(decls) {
    // pass 1: enums, class shells, typedefs
    const classDecls = [];
    const walkClass = (d, outer) => {
      if (this.classes.has(d.name) && this.classes.get(d.name).decl) this.err(`'${d.name}' - struct/class already defined`, d.pos);
      const ci = this.classes.get(d.name) || {};
      Object.assign(ci, { name: d.name, kind: d.kind, baseName: d.base, decl: d, fields: new Map(), fieldOrder: [], methods: new Map(), ctors: [], dtor: null, template: d.template, outer });
      this.classes.set(d.name, ci);
      classDecls.push(ci);
      for (const m of d.members) {
        if (m.k === 'enum') this.addEnum(m);
        else if (m.k === 'class') walkClass(m, d.name);
      }
    };
    for (const d of decls) {
      if (d.k === 'enum') this.addEnum(d);
      else if (d.k === 'class') walkClass(d, null);
      else if (d.k === 'fwd') { if (!this.classes.has(d.name)) this.classes.set(d.name, { name: d.name, fwd: true }); }
      else if (d.k === 'typedef') this.typedefs.set(d.name, d);
    }
    for (const ci of classDecls) {
      if (ci.baseName) {
        const b = this.classes.get(ci.baseName);
        if (!b || !b.decl) this.err(`'${ci.baseName}' - base class not defined`, ci.decl.pos);
        ci.base = b;
      }
    }
    // pass 2: class members
    for (const ci of classDecls) {
      this.tplParams = ci.template ? new Set(ci.template) : null;
      for (const m of ci.decl.members) {
        if (m.k === 'var') {
          const t = this.resolveType(m.type, m.dims);
          if (ci.fields.has(m.name)) this.err(`'${m.name}' - member already defined`, m.pos);
          ci.fields.set(m.name, { name: m.name, js: jsId(m.name), t, isStatic: !!m.storage.static, isConst: !!m.storage.const, decl: m, cls: ci });
          ci.fieldOrder.push(m.name);
        } else if (m.k === 'func') {
          this.tplParams = new Set([...(ci.template || []), ...(m.template || [])]);
          const fi = this.makeFunc(m, ci);
          if (m.isCtor) ci.ctors.push(fi);
          else if (m.isDtor) ci.dtor = fi;
          else { if (!ci.methods.has(m.name)) ci.methods.set(m.name, []); ci.methods.get(m.name).push(fi); }
          this.tplParams = ci.template ? new Set(ci.template) : null;
        }
      }
      this.tplParams = null;
    }
    // pass 3: functions, globals, out-of-class definitions
    let group = '';
    for (const d of decls) {
      if (d.k === 'inputGroup') { group = d.text; continue; }
      if (d.k === 'func') {
        this.tplParams = d.template ? new Set(d.template) : null;
        if (d.cls) {
          const ci = this.classes.get(d.cls);
          if (!ci || !ci.decl) this.err(`'${d.cls}' - class not defined`, d.pos);
          this.tplParams = new Set([...(ci.template || []), ...(d.template || [])]);
          const fi = this.makeFunc(d, ci);
          let list;
          if (d.isCtor) list = ci.ctors; else if (d.isDtor) list = ci.dtor ? [ci.dtor] : []; else list = ci.methods.get(d.name) || [];
          const match = list.find((f) => this.sameSig(f, fi));
          if (!match) {
            if (d.isDtor) { ci.dtor = fi; continue; }
            this.err(`'${d.cls}::${d.name}' - function not declared in the class`, d.pos);
          }
          if (match.body) this.err(`'${d.name}' - function already defined`, d.pos);
          match.body = d.body; match.decl = d; match.pos = d.pos;
          match.params = fi.params; // names from definition
          if (d.init) match.init = d.init;
        } else {
          const fi = this.makeFunc(d, null);
          const list = this.funcs.get(d.name) || [];
          const ex = list.find((f) => this.sameSig(f, fi));
          if (ex) {
            if (ex.body && fi.body) this.err(`'${d.name}' - function already defined and has body`, d.pos);
            if (fi.body) { ex.body = fi.body; ex.decl = d; ex.params = fi.params; ex.pos = d.pos; }
          } else list.push(fi);
          this.funcs.set(d.name, list);
        }
        this.tplParams = null;
        continue;
      }
      if (d.k === 'var') {
        const t = this.resolveType(d.type, d.dims);
        if (this.globals.has(d.name)) this.err(`'${d.name}' - variable already defined`, d.pos);
        const g = { name: d.name, js: jsId(d.name), t, kind: 'global', isConst: !!d.storage.const || !!d.storage.input || !!d.storage.sinput, decl: d };
        this.globals.set(d.name, g);
        this.globalOrder.push(g);
        if (d.storage.input || d.storage.sinput) this.addInput(g, d, group);
        continue;
      }
      if (d.k === 'staticdef') {
        const ci = this.classes.get(d.cls);
        const f = ci && ci.fields.get(d.name);
        if (!f || !f.isStatic) this.err(`'${d.cls}::${d.name}' - static member not declared`, d.pos);
        f.defInit = d;
        this.globalOrder.push({ staticDef: true, field: f, decl: d });
      }
    }
    // method JS names (mangling for overloads)
    this.assignNames();
  }

  addEnum(d) {
    const items = new Map();
    let v = -1;
    for (const it of d.items) {
      v = it.value ? this.constInt(it.value) : v + 1;
      items.set(it.name, { value: v, comment: it.comment });
      if (this.enumConsts.has(it.name) || ENUM_CONSTS.has(it.name)) this.warn(`'${it.name}' - enumerator redefinition`, it.pos);
      this.enumConsts.set(it.name, { type: d.name || '$anon', value: v });
    }
    if (d.name) this.enumTypes.set(d.name, { name: d.name, items });
  }

  makeFunc(d, ci) {
    const params = [];
    let variadic = false;
    for (const p of d.params) {
      if (p.variadic) { variadic = true; continue; }
      const t = this.resolveType(p.type, p.dims);
      params.push({ name: p.name, js: p.name ? jsId(p.name) : null, t, ref: !!p.type.ref, def: p.def, pos: p.pos });
    }
    const ret = d.isCtor || d.isDtor ? TY.void : this.resolveType(d.ret);
    return new FuncInfo({ name: d.name, cls: ci, ret, params, variadic, body: d.body, decl: d, pos: d.pos, isStatic: !!(d.storage && d.storage.static), isVirtual: !!(d.storage && d.storage.virtual), isCtor: d.isCtor, isDtor: d.isDtor, init: d.init, imported: d.imported, pure: d.pure, template: d.template, op: d.isOperator });
  }
  sigKey(f) { return f.params.map((p) => tstr(p.t).replace(/\W/g, (c) => ({ '*': 'P', '[': 'A', ']': '' }[c] || '_')) + (p.ref ? 'R' : '')).join('_'); }
  sameSig(a, b) { return a.params.length === b.params.length && a.params.every((p, i) => sameT(p.t, b.params[i].t)); }

  assignNames() {
    // free functions
    for (const [name, list] of this.funcs) {
      if (list.length === 1) list[0].js = jsId(name);
      else list.forEach((f) => { f.js = name + '$' + this.sigKey(f); });
    }
    // class families: methods sharing a name across a hierarchy use the same mangling scheme
    const root = (ci) => { while (ci.base) ci = ci.base; return ci; };
    const fam = new Map();
    for (const ci of this.classes.values()) {
      if (!ci.decl) continue;
      const r = root(ci).name;
      if (!fam.has(r)) fam.set(r, new Map());
      const m = fam.get(r);
      for (const [name, list] of ci.methods) {
        if (!m.has(name)) m.set(name, new Set());
        for (const f of list) m.get(name).add(this.sigKey(f));
      }
    }
    for (const ci of this.classes.values()) {
      if (!ci.decl) continue;
      const m = fam.get(root(ci).name);
      for (const [name, list] of ci.methods) {
        const many = m.get(name).size > 1;
        for (const f of list) f.js = many ? name + '$' + this.sigKey(f) : jsId(name);
      }
      ci.ctors.forEach((f, i) => { f.js = '$k' + (i + 1) + '$' + ci.name; f.idx = i + 1; });
    }
  }

  addInput(g, d, group) {
    const t = g.t;
    let kind = 'double', options = null;
    if (isBool(t)) kind = 'bool';
    else if (isStr(t)) kind = 'string';
    else if (t.k === 'p' && t.n === 'datetime') kind = 'datetime';
    else if (t.k === 'p' && t.n === 'color') kind = 'color';
    else if (t.k === 'e') {
      kind = 'enum';
      if (this.enumTypes.has(t.n)) options = [...this.enumTypes.get(t.n).items].map(([k, v]) => ({ name: k, value: v.value, label: v.comment || k }));
      else if (ENUMS[t.n]) options = Object.entries(ENUMS[t.n]).map(([k, v]) => ({ name: k, value: v, label: k }));
    } else if (isInt(t)) kind = 'int';
    let def = null;
    try { def = d.init ? this.evalConst(d.init) : (kind === 'string' ? '' : kind === 'bool' ? false : 0); } catch (e) { def = null; }
    if (kind === 'bool' && typeof def === 'number') def = !!def;
    this.inputs.push({ name: d.name, type: tstr(t), kind, def, label: d.comment || d.name, group, sinput: !!d.storage.sinput, options });
  }

  // ------------------------------------------------------------------ lookup helpers
  findField(ci, name) {
    for (let c = ci; c; c = c.base) { const f = c.fields.get(name); if (f) return f; }
    return null;
  }
  findMethods(ci, name) {
    const out = [];
    const seen = new Set();
    for (let c = ci; c; c = c.base) {
      const l = c.methods.get(name);
      if (l) for (const f of l) { const k = this.sigKey(f); if (!seen.has(k)) { seen.add(k); out.push(f); } }
    }
    return out;
  }
  isDerived(ci, baseName) { for (let c = ci; c; c = c.base) if (c.name === baseName) return true; return false; }
  allFields(ci) {
    const chain = [];
    for (let c = ci; c; c = c.base) chain.unshift(c);
    const out = [];
    for (const c of chain) for (const n of c.fieldOrder) { const f = c.fields.get(n); if (!f.isStatic) out.push(f); }
    return out;
  }

  // ------------------------------------------------------------------ conversions
  scoreConv(F, T) {
    if (!F || !T) return 99;
    if (T.k === 'any' || isDyn(T)) return 0;
    if (isDyn(F)) return 1;
    if (F.k === 'null') { if (isPtr(T) || T.k === 'fp') return 0; if (isStr(T)) return 1; if (isNum(T)) return 2; return Infinity; }
    if (F.k === 'fn') return T.k === 'fp' ? 0 : Infinity;
    if (isArr(T)) return isArr(F) ? (sameT(F.of, T.of) || isDyn(T.of) || isDyn(F.of) ? 0 : 3) : Infinity;
    if (isArr(F)) return Infinity;
    if (T.k === 'c') {
      if (F.k !== 'c') return Infinity;
      if (F.n === T.n) return F.ptr === T.ptr ? 0 : 1;
      const fc = this.classes.get(F.n);
      if (fc && this.isDerived(fc, T.n)) return 1;
      return Infinity;
    }
    if (F.k === 'c') { if (isBool(T) && F.ptr) return 3; return Infinity; }
    if (isStr(T)) return isStr(F) ? 0 : isNum(F) ? 6 : Infinity;
    if (isStr(F)) return isNum(T) ? 6 : Infinity;
    if (isNum(T) && isNum(F)) {
      if (sameT(F, T)) return 0;
      if (T.k === 'e' && F.k === 'e') return 2;
      if (T.k === 'e') return 2;
      if (F.k === 'e') return isInt(T) ? 1 : 2;
      if (isBool(T) || isBool(F)) return 2;
      if (isInt(F) && isInt(T)) return 1;
      if (isInt(F) && isFloat(T)) return 2;
      if (isFloat(F) && isFloat(T)) return 1;
      if (isFloat(F) && isInt(T)) return 3;
    }
    if (T.k === 'fp') return F.k === 'fn' || F.k === 'fp' ? 0 : Infinity;
    return Infinity;
  }

  /** convert code c of type F to type T (implicit or explicit) */
  conv(c, F, T, explicit = false, pos) {
    if (!T || isVoid(T) || T.k === 'any') return c;
    if (sameT(F, T)) return c;
    if (isDyn(T)) return c;
    if (F.k === 'null') {
      if (isStr(T)) return '""';
      if (isNum(T)) return isBool(T) ? 'false' : '0';
      return 'null';
    }
    if (isStr(T)) {
      if (isStr(F)) return c;
      if (isBool(F)) return `(${c}?"true":"false")`;
      if (isFloat(F)) return `$H.fd(${c})`;
      if (isNum(F) || isDyn(F)) return `$H.str(${c})`;
      this.err(`cannot convert '${tstr(F)}' to 'string'`, pos);
    }
    if (isBool(T)) {
      if (isNum(F)) return `(${c}!==0)`;
      if (isStr(F)) return `(${c}!=="")`;
      if (F.k === 'c' || F.k === 'fp' || F.k === 'fn') return `(${c}!=null)`;
      if (isDyn(F)) return `!!(${c})`;
      this.err(`cannot convert '${tstr(F)}' to 'bool'`, pos);
    }
    if (isInt(T)) {
      const tn = T.k === 'e' ? 'int' : T.n;
      if (isStr(F)) return this.wrapInt(`$H.s2n(${c})`, tn);
      if (isBool(F)) return `(${c}?1:0)`;
      if (isFloat(F) || isDyn(F)) return this.wrapInt(c, tn, true);
      if (isInt(F)) {
        const fn = F.k === 'e' ? 'int' : F.n;
        const fs = INT_SIZE[fn], ts = INT_SIZE[tn];
        if (ts < fs || (ts === fs && ts <= 4 && UNSIGNED.has(fn) !== UNSIGNED.has(tn) && tn !== 'color' && fn !== 'color')) return this.wrapInt(c, tn);
        return c;
      }
      if (F.k === 'c' && explicit) return c;
      this.err(`cannot convert '${tstr(F)}' to '${tstr(T)}'`, pos);
    }
    if (isFloat(T)) {
      if (isStr(F)) return `$H.s2d(${c})`;
      if (isBool(F)) return `(${c}?1:0)`;
      if (T.n === 'float' && !(F.k === 'p' && F.n === 'float')) return `Math.fround(${c})`;
      if (isNum(F) || isDyn(F)) return c;
      this.err(`cannot convert '${tstr(F)}' to '${tstr(T)}'`, pos);
    }
    if (T.k === 'c') {
      if (F.k === 'c') {
        if (F.n === T.n || this.isDerived(this.classes.get(F.n), T.n)) return c;
        if (explicit && T.ptr) return `$H.dcast(${c},${T.n})`;
        this.err(`cannot convert '${tstr(F)}' to '${tstr(T)}'`, pos);
      }
      if (isDyn(F)) return c;
      this.err(`cannot convert '${tstr(F)}' to '${tstr(T)}'`, pos);
    }
    if (T.k === 'fp') return c;
    if (isArr(T)) { if (isArr(F) || isDyn(F)) return c; this.err(`cannot convert '${tstr(F)}' to array`, pos); }
    return c;
  }
  wrapInt(c, tn, fromFloat = false) {
    switch (tn) {
      case 'char': return `((${c})<<24>>24)`;
      case 'uchar': return `((${c})&255)`;
      case 'short': return `((${c})<<16>>16)`;
      case 'ushort': return `((${c})&65535)`;
      case 'int': case 'color': return `((${c})|0)`;
      case 'uint': return `((${c})>>>0)`;
      default: return fromFloat ? `$H.trunc(${c})` : c;
    }
  }
  defaultValue(t) {
    if (isNum(t)) return isBool(t) ? 'false' : '0';
    if (isStr(t)) return '""';
    if (isPtr(t) || t.k === 'fp' || t.k === 'null') return 'null';
    if (isObj(t)) return `${this.clsJs(t.n)}.$a0()`;
    if (isArr(t)) return this.arrayCreate(t);
    return '0';
  }
  clsJs(n) { return 'C$' + n; }
  elemDefault(t) { // value or factory for array elements
    if (isObj(t)) return `()=>${this.clsJs(t.n)}.$a0()`;
    if (isStr(t)) return '""';
    if (isBool(t)) return 'false';
    if (isPtr(t) || t.k === 'fp') return 'null';
    return '0';
  }
  arrayCreate(t, initItems) {
    const el = t.of;
    const dims = t.dims;
    const def = this.elemDefault(el);
    if (dims.length === 1) {
      if (initItems) return `$H.AL([${initItems.join(',')}],${def},${dims[0] || 0})`;
      return dims[0] ? `$H.A(${dims[0]},${def})` : `$H.D(${def})`;
    }
    // multi-dimensional: first dim may be dynamic, inner dims fixed
    const inner = dims.slice(1);
    if (initItems) return `$H.ALn([${initItems.join(',')}],${def},${JSON.stringify(dims)})`;
    return `$H.An(${JSON.stringify(dims)},${def})`;
  }

  // ------------------------------------------------------------------ generation
  generate() {
    const em = (c, p) => this.emit(c, p);
    em('"use strict";');
    em('const $H=$R.H,$V=$R.V,$B=$R.B;');
    const builtinLine = this.lines.length;
    em('/*builtins*/');
    // user enums for EnumToString
    const enumsObj = {};
    for (const [n, en] of this.enumTypes) enumsObj[n] = Object.fromEntries([...en.items].map(([k, v]) => [v.value, k]));
    em('$R.userEnums=' + JSON.stringify(enumsObj) + ';');
    // classes in dependency order
    const done = new Set();
    const order = [];
    const visit = (ci) => {
      if (!ci.decl || done.has(ci.name)) return;
      done.add(ci.name);
      if (ci.base) visit(ci.base);
      for (const f of ci.fields.values()) { const et = f.t.k === 'a' ? f.t.of : f.t; if (et.k === 'c' && !et.ptr) { const c = this.classes.get(et.n); if (c) visit(c); } }
      order.push(ci);
    };
    for (const ci of this.classes.values()) visit(ci);
    for (const ci of order) this.genClass(ci);
    // globals (declared, initialized in $ginit)
    for (const g of this.globalOrder) if (!g.staticDef) em(`let ${g.js}=${this.cheapDefault(g.t)};`, g.decl.pos);
    const staticsLine = this.lines.length;
    em('/*statics*/');
    // functions
    for (const list of this.funcs.values()) for (const f of list) this.genFunction(f);
    // global init
    em('function $ginit(){', null);
    this.ctx = this.newCtx(null, null);
    for (const g of this.globalOrder) {
      this.curPos = g.decl.pos;
      if (g.staticDef) {
        const f = g.field;
        const init = g.decl.init ? this.genInitValue(f.t, g.decl.init) : this.defaultValue(f.t);
        em(`${this.clsJs(f.cls.name)}.${f.js}=${init};`, g.decl.pos);
        continue;
      }
      const d = g.decl;
      if (d.storage.input || d.storage.sinput) {
        const inp = this.inputs.find((x) => x.name === d.name);
        const defc = d.init ? this.genInitValue(g.t, d.init) : this.defaultValue(g.t);
        em(`${g.js}=$R.inp(${JSON.stringify(d.name)},${defc},${JSON.stringify(inp.kind)});`, d.pos);
      } else if (d.init) em(`${g.js}=${this.genInitValue(g.t, d.init, d)};`, d.pos);
      else em(`${g.js}=${this.defaultValue(g.t)};`, d.pos);
    }
    this.flushTemps(this.lines.length);
    em('}');
    // global deinit: destructors of global objects
    em('function $gdeinit(){');
    for (const g of [...this.globalOrder].reverse()) {
      if (g.staticDef) continue;
      if (isObj(g.t)) em(`if(${g.js})${g.js}.$dt();`);
    }
    em('}');
    // exports
    const ex = [];
    for (const h of HANDLERS) {
      const l = this.funcs.get(h);
      if (l && l.length) {
        const f = l.find((x) => x.body) || l[0];
        if (f.body) ex.push(`${h}:${f.js}`);
      }
    }
    em(`return {$ginit,$gdeinit,${ex.join(',')}};`);
    // statics
    this.lines[staticsLine] = this.statics.join('\n') || '';
    // builtins header
    const bl = [...this.usedBuiltins].map((b) => `$${b}=$B.${b}`);
    this.lines[builtinLine] = bl.length ? 'const ' + bl.join(',') + ';' : '';
    // the statics/builtin lines may contain newlines -> keep line map consistent
    const outLines = [], outSrc = [];
    this.lines.forEach((l, i) => { const parts = String(l).split('\n'); for (const p of parts) { outLines.push(p); outSrc.push(this.lineSrc[i]); } });
    this.code = outLines.join('\n');
    this.lineMap = outSrc;
  }
  cheapDefault(t) {
    if (isNum(t)) return isBool(t) ? 'false' : '0';
    if (isStr(t)) return '""';
    return 'null';
  }

  newCtx(fn, ci) {
    return { fn, cls: ci, scopes: [new Map()], temps: 0, maxTemps: 0, isStatic: fn ? fn.isStatic : false };
  }
  temp() { const n = '$t' + this.ctx.temps++; if (this.ctx.temps > this.ctx.maxTemps) this.ctx.maxTemps = this.ctx.temps; return n; }
  flushTemps(atLine) { void atLine; }

  // ------------------------------------------------------------------ classes
  genClass(ci) {
    const em = (c, p) => this.emit(c, p);
    const J = this.clsJs(ci.name);
    this.tplParams = ci.template ? new Set(ci.template) : null;
    const ext = ci.base ? ` extends ${this.clsJs(ci.base.name)}` : '';
    em(`class ${J}${ext}{`, ci.decl.pos);
    // raw constructor: field defaults
    const own = ci.fieldOrder.map((n) => ci.fields.get(n)).filter((f) => !f.isStatic);
    const fl = own.map((f) => `this.${f.js}=${f.t.k === 'c' && !f.t.ptr ? `new ${this.clsJs(f.t.n)}()` : this.rawDefault(f.t)};`).join('');
    em(`constructor(){${ci.base ? 'super();' : ''}${fl}}`);
    // static factories
    em(`static $a0(){const o=new this();o.$k0();return o;}`);
    em(`static $n0(){const o=new this();o.$dyn=1;o.$k0();return o;}`);
    for (const c of ci.ctors) {
      em(`static $a${c.idx}(...a){const o=new this();o.${c.js}(...a);return o;}`);
      em(`static $n${c.idx}(...a){const o=new this();o.$dyn=1;o.${c.js}(...a);return o;}`);
    }
    // copy / clone
    const all = this.allFields(ci);
    const cp = all.map((f) => {
      if (isObj(f.t)) return `${this.clsJs(f.t.n)}.$as(d.${f.js},s.${f.js});`;
      if (isArr(f.t)) return `d.${f.js}=$H.acp(s.${f.js});`;
      return `d.${f.js}=s.${f.js};`;
    }).join('');
    em(`static $as(d,s){${cp}return d;}`);
    em(`static $cl(s){return this.$as(new this(),s);}`);
    // constructors: every explicit ctor is $k<idx>; $k0 is the default constructor
    const defCtor = ci.ctors.find((c) => c.params.length === 0) || ci.ctors.find((c) => c.params.every((p) => p.def));
    for (const c of ci.ctors) this.genMethod(ci, c, true);
    if (defCtor) {
      this.ctx = this.newCtx(defCtor, ci);
      const args = defCtor.params.map((p) => this.genInitValue(p.t, p.def));
      em(`$k0(){this.${defCtor.js}(${args.join(',')});}`);
    } else {
      this.ctx = this.newCtx(new FuncInfo({ name: ci.name, cls: ci, params: [], ret: TY.void, isCtor: true }), ci);
      em(`$k0(){${this.ctorPrologue(ci, null)}}`);
    }
    // destructor
    if (ci.dtor && ci.dtor.body) this.genMethod(ci, ci.dtor, false);
    else if (!ci.base) em('$dt(){}');
    // methods
    for (const list of ci.methods.values()) for (const m of list) { if (m.body) this.genMethod(ci, m, false); else if (!m.pure && !m.isVirtual && !m.imported) { /* declared only */ } }
    em('}');
    em(`${J}.$cn=${JSON.stringify(ci.name)};`);
    // static fields default
    for (const n of ci.fieldOrder) { const f = ci.fields.get(n); if (f.isStatic) em(`${J}.${f.js}=${this.rawDefault(f.t)};`); }
    this.tplParams = null;
  }
  rawDefault(t) {
    if (isArr(t)) return this.arrayCreate(t);
    if (isObj(t)) return `new ${this.clsJs(t.n)}()`;
    return this.cheapDefault(t);
  }
  ctorPrologue(ci, ctor) {
    // base ctor + member objects + init list scalars
    const parts = [];
    const init = (ctor && ctor.init) || [];
    const used = new Set();
    if (ci.base) {
      const bi = init.find((x) => x.name === ci.base.name);
      if (bi) {
        used.add(bi.name);
        const c = this.resolveCall(ci.base.ctors, bi.args, bi.pos, ci.base.name);
        parts.push(`super.${c.f.js || '$k0'}(${c.args});`);
      } else parts.push('super.$k0();');
    }
    for (const n of ci.fieldOrder) {
      const f = ci.fields.get(n);
      if (f.isStatic) continue;
      const it = init.find((x) => x.name === n);
      if (it) used.add(n);
      if (isObj(f.t)) {
        const fc = this.classes.get(f.t.n);
        if (it && it.args.length) {
          const c = this.resolveCall(fc.ctors, it.args, it.pos, fc.name);
          parts.push(`this.${f.js}.${c.f.js || '$k0'}(${c.args});`);
        } else parts.push(`this.${f.js}.$k0();`);
      } else if (isArr(f.t) && isObj(f.t.of) && f.t.dims[0]) {
        parts.push(`for(const o of this.${f.js})o.$k0();`);
      } else if (it) {
        if (it.args.length !== 1) this.err(`'${n}' - invalid initialization`, it.pos);
        const v = this.genExpr(it.args[0]);
        parts.push(`this.${f.js}=${this.conv(v.c, v.t, f.t, false, it.pos)};`);
      }
    }
    for (const it of init) if (!used.has(it.name)) this.err(`'${it.name}' - not a member or base class`, it.pos);
    return parts.join('');
  }
  genMethod(ci, f, isCtor) {
    this.ctx = this.newCtx(f, ci);
    this.curPos = f.pos;
    const params = this.declareParams(f);
    let name = f.js;
    if (isCtor) name = f.js;
    if (f.isDtor) name = '$dt';
    const head = (f.isStatic ? 'static ' : '') + `${name}(${params}){`;
    this.emit(head, f.pos);
    const tempLine = this.lines.length;
    this.emit('');
    if (isCtor) this.emit(this.ctorPrologue(ci, f), f.pos);
    this.genBlockBody(f.body);
    if (f.isDtor && ci.base) this.emit('super.$dt();');
    this.emit('}');
    this.lines[tempLine] = this.ctx.maxTemps ? 'let ' + Array.from({ length: this.ctx.maxTemps }, (_, i) => '$t' + i).join(',') + ';' : '';
  }
  declareParams(f) {
    const names = [];
    f.params.forEach((p, i) => {
      const js = p.js || '$p' + i;
      const boxed = p.ref && !isArr(p.t) && !isObj(p.t);
      if (p.name) this.ctx.scopes[0].set(p.name, { name: p.name, js, t: p.t, kind: 'param', boxed });
      names.push(js);
    });
    return names.join(',');
  }

  // ------------------------------------------------------------------ functions
  genFunction(f) {
    if (!f.body) {
      if (f.imported) {
        this.emit(`function ${f.js}(){return $R.dll(${JSON.stringify(f.imported)},${JSON.stringify(f.name)});}`, f.pos);
        return;
      }
      return; // prototype only (error raised on use)
    }
    this.tplParams = f.template ? new Set(f.template) : null;
    this.ctx = this.newCtx(f, null);
    this.curPos = f.pos;
    const params = this.declareParams(f);
    this.emit(`function ${f.js}(${params}){`, f.pos);
    const tempLine = this.lines.length;
    this.emit('');
    try {
      this.genBlockBody(f.body);
    } catch (e) {
      if (!(e instanceof MqlError)) throw e;
      this.errors.push({ msg: e.message, line: e.line, col: e.col, file: e.file });
      if (this.errors.length > 50) throw e;
    }
    this.emit('}');
    this.lines[tempLine] = this.ctx.maxTemps ? 'let ' + Array.from({ length: this.ctx.maxTemps }, (_, i) => '$t' + i).join(',') + ';' : '';
    this.tplParams = null;
  }

  genBlockBody(block) {
    for (const s of block.body) this.genStmt(s);
  }

  pushScope() { this.ctx.scopes.push(new Map()); }
  popScope() { this.ctx.scopes.pop(); }
  declareLocal(name, t, pos, extra = {}) {
    const sc = this.ctx.scopes[this.ctx.scopes.length - 1];
    if (sc.has(name)) this.err(`'${name}' - variable already defined`, pos);
    const js = this.ctx.scopes.length > 1 || this.ctx.fn ? this.uniqueLocal(name) : jsId(name);
    const v = { name, js, t, kind: 'local', ...extra };
    sc.set(name, v);
    return v;
  }
  uniqueLocal(name) {
    // a local shadowing an outer local gets a unique JS name (avoids JS temporal-dead-zone differences)
    for (let i = 0; i < this.ctx.scopes.length - 1; i++) if (this.ctx.scopes[i].has(name)) return name + '$' + (this.uid++);
    if (this.globals.has(name)) return name + '$' + (this.uid++);
    return jsId(name);
  }

  // ------------------------------------------------------------------ statements
  genStmt(s) {
    const em = (c) => this.emit(c, s.pos);
    this.curPos = s.pos;
    this.ctx.temps = 0;
    switch (s.k) {
      case 'block': em('{'); this.pushScope(); this.genBlockBody(s); this.popScope(); this.emit('}'); return;
      case 'empty': return;
      case 'vars': {
        for (const d of s.decls) this.genLocalVar(d);
        return;
      }
      case 'expr': {
        const v = this.genExpr(s.e, true);
        em(v.c + ';');
        return;
      }
      case 'if': {
        em(`if(${this.cond(s.c)}){`);
        this.pushScope(); this.genSub(s.a); this.popScope();
        if (s.b) {
          this.emit('}else{');
          this.pushScope(); this.genSub(s.b); this.popScope();
        }
        this.emit('}');
        return;
      }
      case 'while': {
        em(`while(${this.cond(s.c)}){`);
        this.pushScope(); this.genSub(s.body); this.popScope();
        this.emit('}');
        return;
      }
      case 'do': {
        em('do{');
        this.pushScope(); this.genSub(s.body); this.popScope();
        this.curPos = s.pos; this.ctx.temps = 0;
        this.emit(`}while(${this.cond(s.c)});`, s.pos);
        return;
      }
      case 'for': {
        this.pushScope();
        let init = '';
        if (s.init) {
          if (s.init.k === 'vars') {
            const parts = [];
            for (const d of s.init.decls) {
              const t = this.resolveType(d.type, d.dims);
              const val = d.init ? this.genInitValue(t, d.init) : this.defaultValue(t);
              const v = this.declareLocal(d.name, t, d.pos);
              parts.push(`${v.js}=${val}`);
            }
            init = 'let ' + parts.join(',');
          } else init = this.genExpr(s.init.e, true).c;
        }
        const c = s.c ? this.cond(s.c) : '';
        const u = s.u ? this.genExpr(s.u, true).c : '';
        em(`for(${init};${c};${u}){`);
        this.pushScope(); this.genSub(s.body); this.popScope();
        this.emit('}');
        this.popScope();
        return;
      }
      case 'switch': {
        const v = this.genExpr(s.e);
        if (!isInt(v.t) && !isDyn(v.t) && !isBool(v.t)) this.err('switch expression must be integer', s.pos);
        em(`switch(${v.c}){`);
        for (const cs of s.cases) {
          if (cs.tests) for (const t of cs.tests) { const tv = this.genExpr(t); this.emit(`case ${tv.c}:`, cs.pos); }
          else this.emit('default:', cs.pos);
          this.emit('{');
          this.pushScope();
          for (const st of cs.body) this.genStmt(st);
          this.popScope();
          this.emit('}');
        }
        this.emit('}');
        return;
      }
      case 'break': em('break;'); return;
      case 'continue': em('continue;'); return;
      case 'return': {
        const f = this.ctx.fn;
        const rt = f ? f.ret : TY.void;
        if (!s.e) { em('return;'); return; }
        if (isVoid(rt)) { const v = this.genExpr(s.e, true); em(v.c + ';return;'); return; }
        if (s.e.k === 'initlist') { em(`return ${this.genInitValue(rt, s.e)};`); return; }
        const v = this.genExpr(s.e);
        let c = this.conv(v.c, v.t, rt, false, s.pos);
        if (isObj(rt) && s.e.k !== 'call' && s.e.k !== 'new') c = `${this.clsJs(rt.n)}.$cl(${c})`;
        em(`return ${c};`);
        return;
      }
      case 'delete': {
        const v = this.genExpr(s.e);
        if (!isPtr(v.t) && !isDyn(v.t)) this.err("'delete' - pointer expected", s.pos);
        em(`$H.del(${v.c});`);
        return;
      }
      case 'enum': this.addEnum(s); return;
      case 'class': this.err('local class/struct declarations are not supported, declare it globally', s.pos); return;
      case 'typedef': this.typedefs.set(s.name, s); return;
      default: this.err('unsupported statement ' + s.k, s.pos);
    }
  }
  genSub(s) {
    if (s.k === 'block') this.genBlockBody(s);
    else this.genStmt(s);
  }
  cond(e) {
    const v = this.genExpr(e);
    if (isBool(v.t)) return v.c;
    if (isNum(v.t)) return v.c;
    if (isPtr(v.t) || v.t.k === 'fp') return `${v.c}!=null`;
    if (isStr(v.t)) this.err("cannot convert 'string' to 'bool'", e.pos);
    if (isObj(v.t)) this.err('object cannot be used as condition', e.pos);
    return v.c;
  }

  genLocalVar(d) {
    const t = this.resolveType(d.type, d.dims);
    if (isVoid(t)) this.err("'void' - illegal type of variable", d.pos);
    if (d.storage.static) {
      // hoist to module scope
      const js = '$s' + (this.uid++) + '_' + d.name;
      let constInit = null;
      if (!d.init) constInit = this.defaultValue(t);
      else if (d.init.k !== 'initlist' && d.init.k !== 'ctorargs') { try { this.evalConst(d.init); constInit = this.genInitValue(t, d.init); } catch (e) { constInit = null; } }
      if (constInit !== null && !isObj(t) && !isArr(t)) {
        this.statics.push(`let ${js}=${constInit};`);
      } else {
        this.statics.push(`let ${js}=${this.cheapDefault(t)},${js}$i=false;`);
        const val = d.init ? this.genInitValue(t, d.init, d) : this.defaultValue(t);
        this.emit(`if(!${js}$i){${js}$i=true;${js}=${val};}`, d.pos);
      }
      const v = this.declareLocal(d.name, t, d.pos);
      v.js = js; v.kind = 'static';
      return;
    }
    // initializer evaluated before the variable is in scope (C semantics allow self-reference, rare)
    const val = d.init || d.ctorArgs ? this.genInitValue(t, d.init, d) : this.defaultValue(t);
    const v = this.declareLocal(d.name, t, d.pos);
    this.emit(`let ${v.js}=${val};`, d.pos);
  }

  /** code for initial value of a variable of type t from initializer AST (or ctor args) */
  genInitValue(t, init, decl) {
    if (init && init.k === 'ctorargs') {
      if (!isObj(t)) {
        if (init.args.length === 1) { const v = this.genExpr(init.args[0]); return this.conv(v.c, v.t, t, false, init.pos); }
        this.err('invalid initialization', init.pos);
      }
      const ci = this.classes.get(t.n);
      const c = this.resolveCall(ci.ctors, init.args, init.pos, ci.name);
      return `${this.clsJs(t.n)}.$a${c.f.idx}(${c.args})`;
    }
    if (!init) return this.defaultValue(t);
    if (init.k === 'initlist') return this.genInitList(t, init);
    if (isArr(t)) this.err('array initialization requires {..} list', init.pos);
    const v = this.genExpr(init);
    if (isObj(t)) {
      if (v.t.k === 'c' && (v.t.n === t.n || this.isDerived(this.classes.get(v.t.n), t.n))) {
        if (init.k === 'call' && !v.t.ptr) return v.c; // fresh object from function returning struct
        return `${this.clsJs(t.n)}.$cl(${v.c})`;
      }
      // implicit conversion via single-arg constructor
      const ci = this.classes.get(t.n);
      const c = this.resolveCall(ci.ctors, [init], init.pos, ci.name);
      return `${this.clsJs(t.n)}.$a${c.f.idx}(${c.args})`;
    }
    return this.conv(v.c, v.t, t, false, init.pos);
  }
  genInitList(t, il) {
    if (isArr(t)) {
      const el = t.dims.length > 1 ? { k: 'a', of: t.of, dims: t.dims.slice(1) } : t.of;
      const items = il.items.map((x) => {
        if (t.dims.length > 1) {
          if (x.k !== 'initlist') this.err('{..} expected for array row', x.pos);
          return '[' + x.items.map((y) => this.genInitValue(t.of, y)).join(',') + ']';
        }
        return this.genInitValue(el, x);
      });
      return this.arrayCreate(t, items);
    }
    if (isObj(t)) {
      const ci = this.classes.get(t.n);
      const fields = this.allFields(ci);
      if (il.items.length > fields.length) this.err('too many initializers', il.pos);
      const tmp = '$o';
      const parts = il.items.map((x, i) => {
        const f = fields[i];
        if (isObj(f.t) || isArr(f.t)) {
          const val = this.genInitValue(f.t, x);
          return isObj(f.t) ? `${this.clsJs(f.t.n)}.$as(${tmp}.${f.js},${val});` : `${tmp}.${f.js}=${val};`;
        }
        return `${tmp}.${f.js}=${this.genInitValue(f.t, x)};`;
      });
      return `(${tmp}=>{${parts.join('')}return ${tmp};})(${this.clsJs(t.n)}.$a0())`;
    }
    // scalar: {x}
    if (il.items.length === 0) return this.defaultValue(t);
    if (il.items.length === 1) return this.genInitValue(t, il.items[0]);
    this.err('invalid initializer list', il.pos);
    return '0';
  }

  // ------------------------------------------------------------------ name resolution
  lookup(name) {
    const ctx = this.ctx;
    for (let i = ctx.scopes.length - 1; i >= 0; i--) {
      const v = ctx.scopes[i].get(name);
      if (v) return v;
    }
    if (ctx.cls) {
      const f = this.findField(ctx.cls, name);
      if (f) {
        if (f.isStatic) return { kind: 'sfield', f, t: f.t, js: `${this.clsJs(f.cls.name)}.${f.js}` };
        if (ctx.isStatic) this.err(`'${name}' - access to non-static member from static method`, this.curPos);
        return { kind: 'field', f, t: f.t, js: `this.${f.js}` };
      }
    }
    const g = this.globals.get(name);
    if (g) return g;
    return null;
  }

  // ------------------------------------------------------------------ expressions
  /** returns {c, t, lv?} */
  genExpr(e, stmt = false) {
    const prevPos = this.curPos;
    if (e.pos) this.curPos = e.pos;
    const r = this.genExpr1(e, stmt);
    this.curPos = prevPos;
    return r;
  }
  genExpr1(e, stmt) {
    switch (e.k) {
      case 'num': {
        let t;
        if (e.lit === 'datetime') t = TY.datetime;
        else if (e.lit === 'color') t = TY.color;
        else if (e.lit === 'char') t = TY.ushort;
        else if (e.f) t = TY.double;
        else t = Math.abs(e.v) > 2147483647 ? TY.long : TY.int;
        let c = String(e.v);
        if (c === 'Infinity') c = '1.7976931348623157e308';
        return { c, t };
      }
      case 'str': return { c: JSON.stringify(e.v), t: TY.string };
      case 'bool': return { c: e.v ? 'true' : 'false', t: TY.bool };
      case 'null': return { c: 'null', t: NULLT };
      case 'paren': { const v = this.genExpr(e.e, stmt); return { ...v, c: `(${v.c})` }; }
      case 'this': {
        if (!this.ctx.cls || this.ctx.isStatic) this.err("'this' - can be used only in class methods", e.pos);
        return { c: 'this', t: { k: 'c', n: this.ctx.cls.name, ptr: true } };
      }
      case 'id': return this.genId(e);
      case 'scope': return this.genScope(e);
      case 'un': return this.genUnary(e);
      case 'post': {
        const lv = this.genLv(e.a);
        if (!isNum(lv.t) && !isDyn(lv.t)) this.err(`'${e.op}' - illegal operation`, e.pos);
        return { c: `(${lv.pre}${lv.get}${e.op})`, t: lv.t };
      }
      case 'addr': {
        if (e.a.k === 'id') {
          const fl = this.funcs.get(e.a.name);
          if (fl && !this.lookup(e.a.name)) return { c: fl[0].js, t: FN(fl[0]) };
        }
        const v = this.genExpr(e.a);
        if (v.t.k === 'c') return { c: v.c, t: { ...v.t, ptr: true } };
        this.err("'&' - object expected", e.pos);
        break;
      }
      case 'deref': {
        const v = this.genExpr(e.a);
        if (isPtr(v.t)) return { c: v.c, t: { ...v.t, ptr: false } };
        this.err("'*' - pointer expected", e.pos);
        break;
      }
      case 'bin': return this.genBinary(e);
      case 'assign': return this.genAssign(e, stmt);
      case 'cond': {
        const c = this.cond(e.c);
        const a = this.genExpr(e.a), b = this.genExpr(e.b);
        let t;
        if (isNum(a.t) && isNum(b.t)) t = isBool(a.t) && isBool(b.t) ? TY.bool : promote(a.t, b.t);
        else if (isStr(a.t) || isStr(b.t)) t = TY.string;
        else if (a.t.k === 'null') t = b.t;
        else t = a.t;
        return { c: `(${c}?${this.conv(a.c, a.t, t, false, e.pos)}:${this.conv(b.c, b.t, t, false, e.pos)})`, t };
      }
      case 'comma': {
        const parts = e.list.map((x) => this.genExpr(x, true));
        return { c: `(${parts.map((p) => p.c).join(',')})`, t: parts[parts.length - 1].t };
      }
      case 'call': return this.genCall(e);
      case 'idx': {
        const a = this.genExpr(e.a);
        if (!isArr(a.t)) {
          if (isDyn(a.t)) { const i = this.genExpr(e.i); return { c: `${a.c}[${i.c}]`, t: DYN }; }
          if (a.t.k === 'c') {
            const ci = this.classes.get(a.t.n);
            const ms = this.findMethods(ci, 'operator[]');
            if (ms.length) { const r = this.resolveCall(ms, [e.i], e.pos, 'operator[]'); return { c: `${a.c}.${r.f.js}(${r.args})`, t: r.f.ret }; }
          }
          this.err(`'[' - array required`, e.pos);
        }
        const i = this.genExpr(e.i);
        let ic = i.c;
        if (isFloat(i.t)) ic = `(${ic}|0)`;
        else if (!isNum(i.t) && !isDyn(i.t)) this.err('invalid array index', e.i.pos);
        const et = a.t.dims.length > 1 ? { k: 'a', of: a.t.of, dims: a.t.dims.slice(1) } : a.t.of;
        const P = this.P(e.pos);
        if (/^[\w$.]+$/.test(a.c)) return { c: `${a.c}[$H.ix(${a.c},${ic},${P})]`, t: et };
        const tmp = this.temp();
        return { c: `(${tmp}=${a.c})[$H.ix(${tmp},${ic},${P})]`, t: et };
      }
      case 'mem': return this.genMember(e);
      case 'cast': {
        const t = e.type.ptr ? this.resolveType({ ...e.type, ptr: true }) : this.resolveType(e.type);
        if (e.e.k === 'initlist') return { c: this.genInitValue(t, e.e), t };
        const v = this.genExpr(e.e);
        if (isObj(t) && isObj(v.t) && v.t.n !== t.n) this.err(`cannot cast '${tstr(v.t)}' to '${tstr(t)}'`, e.pos);
        return { c: this.conv(v.c, v.t, t, true, e.pos), t };
      }
      case 'new': {
        const t = this.resolveType(e.type);
        if (t.k !== 'c') this.err("'new' - class type expected", e.pos);
        const ci = this.classes.get(t.n);
        if (!ci || !ci.decl) this.err(`'${t.n}' - class not defined`, e.pos);
        if (this.isAbstract(ci)) this.err(`'${t.n}' - cannot instantiate abstract class`, e.pos);
        if (!e.args.length) return { c: `${this.clsJs(t.n)}.$n0()`, t: { k: 'c', n: t.n, ptr: true } };
        const r = this.resolveCall(ci.ctors, e.args, e.pos, ci.name);
        return { c: `${this.clsJs(t.n)}.$n${r.f.idx}(${r.args})`, t: { k: 'c', n: t.n, ptr: true } };
      }
      case 'sizeof': {
        let t = e.type ? this.resolveType(e.type) : this.genExpr(e.e).t;
        const sz = isArr(t) ? 0 : t.k === 'p' ? ({ bool: 1, char: 1, uchar: 1, short: 2, ushort: 2, int: 4, uint: 4, color: 4, float: 4, long: 8, ulong: 8, datetime: 8, double: 8, string: 12 }[t.n] || 8) : t.k === 'e' ? 4 : 8;
        return { c: String(sz), t: TY.int };
      }
      case 'initlist': this.err('initializer list is not allowed here', e.pos); break;
      case 'omit': this.err('parameter missing', e.pos); break;
      default: this.err('unsupported expression ' + e.k, e.pos);
    }
    return { c: '0', t: DYN };
  }

  isAbstract(ci) {
    const impl = new Map();
    const chain = [];
    for (let c = ci; c; c = c.base) chain.unshift(c);
    for (const c of chain) for (const [n, l] of c.methods) for (const f of l) impl.set(n + '|' + this.sigKey(f), !!f.body || (!f.pure));
    for (const v of impl.values()) if (!v) return true;
    return false;
  }

  genId(e) {
    const n = e.name;
    const v = this.lookup(n);
    if (v) {
      if (v.boxed) return { c: `${v.js}.v`, t: v.t, lv: true };
      return { c: v.js, t: v.t, lv: true, isConstVar: v.isConst };
    }
    if (this.enumConsts.has(n)) { const c = this.enumConsts.get(n); return { c: String(c.value), t: c.type === '$anon' ? TY.int : { k: 'e', n: c.type } }; }
    if (PREDEF_VARS[n]) { const [c, t] = PREDEF_VARS[n]; return { c, t, lv: n === '_LastError' }; }
    if (ENUM_CONSTS.has(n)) { const c = ENUM_CONSTS.get(n); return { c: String(c.value), t: { k: 'e', n: c.type } }; }
    if (CONSTS[n]) {
      const [tn, val] = CONSTS[n];
      return { c: typeof val === 'boolean' ? String(val) : val === 1.7976931348623157e308 ? '1.7976931348623157e308' : String(val), t: TY[tn] };
    }
    if (n === '__FUNCTION__' || n === '__FUNCSIG__') return { c: JSON.stringify(this.ctx.fn ? this.ctx.fn.name : ''), t: TY.string };
    const fl = this.funcs.get(n);
    if (fl) return { c: fl[0].js, t: FN(fl[0]) };
    if (this.ctx.cls) {
      const ms = this.findMethods(this.ctx.cls, n);
      if (ms.length) return { c: `this.${ms[0].js}.bind(this)`, t: FN(ms[0]) };
    }
    if (BUILTINS.has(n)) { this.usedBuiltins.add(n); return { c: '$' + n, t: FN(null) }; }
    this.err(`'${n}' - undeclared identifier`, e.pos);
    return null;
  }

  genScope(e) {
    if (!e.cls) {
      const g = this.globals.get(e.name);
      if (g) return { c: g.js, t: g.t, lv: true };
      const fl = this.funcs.get(e.name);
      if (fl) return { c: fl[0].js, t: FN(fl[0]) };
      if (BUILTINS.has(e.name)) { this.usedBuiltins.add(e.name); return { c: '$' + e.name, t: FN(null) }; }
      return this.genId({ k: 'id', name: e.name, pos: e.pos });
    }
    const ci = this.classes.get(e.cls);
    if (ci && ci.decl) {
      const f = this.findField(ci, e.name);
      if (f && f.isStatic) return { c: `${this.clsJs(f.cls.name)}.${f.js}`, t: f.t, lv: true };
      if (f && this.ctx.cls && this.isDerived(this.ctx.cls, ci.name)) return { c: `this.${f.js}`, t: f.t, lv: true };
    }
    if (this.enumConsts.has(e.name)) { const c = this.enumConsts.get(e.name); return { c: String(c.value), t: c.type === '$anon' ? TY.int : { k: 'e', n: c.type } }; }
    if (ENUM_CONSTS.has(e.name)) { const c = ENUM_CONSTS.get(e.name); return { c: String(c.value), t: { k: 'e', n: c.type } }; }
    this.err(`'${e.cls}::${e.name}' - undeclared identifier`, e.pos);
    return null;
  }

  genUnary(e) {
    const op = e.op;
    if (op === '++' || op === '--') {
      const lv = this.genLv(e.a);
      if (!isNum(lv.t) && !isDyn(lv.t)) this.err(`'${op}' - illegal operation`, e.pos);
      return { c: `(${lv.pre}${op}${lv.get})`, t: lv.t };
    }
    const a = this.genExpr(e.a);
    if (op === '!') return { c: `(!${this.boolOf(a, e.pos)})`, t: TY.bool };
    if (op === '-') {
      if (!isNum(a.t) && !isDyn(a.t)) this.err("'-' - illegal operation use", e.pos);
      const t = isBool(a.t) || (a.t.k === 'e') ? TY.int : a.t;
      return { c: `(-${a.c})`, t };
    }
    if (op === '+') return { c: `(+${a.c})`, t: a.t };
    if (op === '~') {
      if (!isInt(a.t) && !isDyn(a.t)) this.err("'~' - illegal operation use", e.pos);
      if (a.t.k === 'p' && UNSIGNED.has(a.t.n)) return { c: this.wrapInt(`~${a.c}`, a.t.n), t: a.t };
      return { c: `(~${a.c})`, t: a.t };
    }
    this.err('unknown unary operator ' + op, e.pos);
    return null;
  }
  boolOf(v, pos) {
    if (isBool(v.t)) return v.c;
    return this.conv(v.c, v.t, TY.bool, false, pos);
  }

  genBinary(e) {
    const op = e.op;
    const a = this.genExpr(e.a), b = this.genExpr(e.b);
    if (op === '&&' || op === '||') return { c: `(${this.boolOf(a, e.pos)}${op}${this.boolOf(b, e.pos)})`, t: TY.bool };
    if (op === '==' || op === '!=') {
      const jsop = op === '==' ? '===' : '!==';
      if (a.t.k === 'null' || b.t.k === 'null') {
        const o = a.t.k === 'null' ? b : a;
        if (isStr(o.t)) return { c: `(${op === '!=' ? '!' : ''}$H.isnull(${o.c}))`, t: TY.bool };
        if (isNum(o.t)) return { c: `(${o.c}${jsop}0)`, t: TY.bool };
        return { c: `(${o.c}${op}null)`, t: TY.bool };
      }
      if (isStr(a.t) && isStr(b.t)) return { c: `(${a.c}${jsop}${b.c})`, t: TY.bool };
      if (isNum(a.t) && isNum(b.t)) {
        if (isBool(a.t) !== isBool(b.t)) return { c: `((+${a.c})${jsop}(+${b.c}))`, t: TY.bool };
        return { c: `(${a.c}${jsop}${b.c})`, t: TY.bool };
      }
      if (a.t.k === 'c' && b.t.k === 'c') return { c: `(${a.c}${jsop}${b.c})`, t: TY.bool };
      if (isStr(a.t) || isStr(b.t)) return { c: `($H.str(${a.c})${jsop}$H.str(${b.c}))`, t: TY.bool };
      if (isDyn(a.t) || isDyn(b.t) || a.t.k === 'fp' || b.t.k === 'fp' || a.t.k === 'fn' || b.t.k === 'fn') return { c: `(${a.c}${op}${b.c})`, t: TY.bool };
      this.err(`'${op}' - illegal operation use (${tstr(a.t)} vs ${tstr(b.t)})`, e.pos);
    }
    if (op === '<' || op === '>' || op === '<=' || op === '>=') {
      if ((isNum(a.t) || isDyn(a.t)) && (isNum(b.t) || isDyn(b.t))) return { c: `(${a.c}${op}${b.c})`, t: TY.bool };
      if (isStr(a.t) && isStr(b.t)) return { c: `(${a.c}${op}${b.c})`, t: TY.bool };
      this.err(`'${op}' - illegal operation use`, e.pos);
    }
    // operator overloading on classes
    if (a.t.k === 'c' && !a.t.ptr) {
      const ci = this.classes.get(a.t.n);
      const ms = this.findMethods(ci, 'operator' + op);
      if (ms.length) { const r = this.resolveCall(ms, [e.b], e.pos, 'operator' + op); return { c: `${a.c}.${r.f.js}(${r.args})`, t: r.f.ret }; }
    }
    if (op === '+' && (isStr(a.t) || isStr(b.t))) {
      return { c: `(${this.conv(a.c, a.t, TY.string, false, e.pos)}+${this.conv(b.c, b.t, TY.string, false, e.pos)})`, t: TY.string };
    }
    if (!(isNum(a.t) || isDyn(a.t)) || !(isNum(b.t) || isDyn(b.t))) this.err(`'${op}' - illegal operation use (${tstr(a.t)} ${op} ${tstr(b.t)})`, e.pos);
    const t = promote(a.t, b.t);
    const bothInt = isInt(t);
    switch (op) {
      case '+': case '-': return { c: `(${a.c}${op}${b.c})`, t };
      case '*':
        if (bothInt && (t.n === 'int')) return { c: `Math.imul(${a.c},${b.c})`, t };
        if (bothInt && t.n === 'uint') return { c: `(Math.imul(${a.c},${b.c})>>>0)`, t };
        return { c: `(${a.c}*${b.c})`, t };
      case '/':
        if (bothInt) return { c: `$H.idiv(${a.c},${b.c},${this.P(e.pos)})`, t };
        return { c: `(${a.c}/${b.c})`, t };
      case '%':
        if (bothInt) return { c: `$H.imod(${a.c},${b.c},${this.P(e.pos)})`, t };
        return { c: `(${a.c}%${b.c})`, t };
      case '&': case '|': case '^': {
        if (!bothInt && !isDyn(t)) this.err(`'${op}' - illegal operation use`, e.pos);
        if (t.n === 'uint') return { c: `((${a.c}${op}${b.c})>>>0)`, t };
        if (t.n === 'long' || t.n === 'ulong') return { c: `$H.bit64(${a.c},${b.c},${JSON.stringify(op)})`, t };
        return { c: `(${a.c}${op}${b.c})`, t };
      }
      case '<<': case '>>': {
        const lt = isBool(a.t) || a.t.k === 'e' ? TY.int : a.t.k === 'p' && INT_SIZE[a.t.n] < 4 ? TY.int : a.t;
        if (lt.k === 'p' && (lt.n === 'long' || lt.n === 'ulong' || lt.n === 'datetime')) return { c: `$H.shift64(${a.c},${b.c},${JSON.stringify(op)})`, t: lt };
        if (lt.n === 'uint') return { c: op === '>>' ? `(${a.c}>>>${b.c})` : `((${a.c}<<${b.c})>>>0)`, t: lt };
        return { c: `(${a.c}${op}${b.c})`, t: lt };
      }
      default: break;
    }
    this.err('unknown operator ' + op, e.pos);
    return null;
  }

  /** lvalue access: {get, set(v), pre, t} where pre caches sub-expressions (ends with ',' when non-empty) */
  genLv(e) {
    switch (e.k) {
      case 'paren': return this.genLv(e.e);
      case 'id': {
        const v = this.lookup(e.name);
        if (!v) {
          if (e.name === '_LastError') return { get: '$V.err', pre: '', t: TY.int };
          this.err(`'${e.name}' - undeclared identifier`, e.pos);
        }
        if (v.kind === 'global' && v.decl && (v.decl.storage.input || v.decl.storage.sinput)) this.err(`'${e.name}' - constant cannot be modified`, e.pos);
        if (v.isConst && v.kind === 'global') this.err(`'${e.name}' - constant cannot be modified`, e.pos);
        const get = v.boxed ? `${v.js}.v` : v.js;
        return { get, pre: '', t: v.t, simple: true };
      }
      case 'scope': {
        const g = this.genScope(e);
        if (!g.lv) this.err('l-value required', e.pos);
        return { get: g.c, pre: '', t: g.t, simple: true };
      }
      case 'idx': {
        const a = this.genExpr(e.a);
        if (!isArr(a.t)) {
          if (isDyn(a.t)) { const i = this.genExpr(e.i); return { get: `${a.c}[${i.c}]`, pre: '', t: DYN }; }
          this.err("'[' - array required", e.pos);
        }
        const i = this.genExpr(e.i);
        const et = a.t.dims.length > 1 ? { k: 'a', of: a.t.of, dims: a.t.dims.slice(1) } : a.t.of;
        let ic = isFloat(i.t) ? `(${i.c}|0)` : i.c;
        const P = this.P(e.pos);
        const ta = /^[\w$.]+$/.test(a.c) ? null : this.temp();
        const ti = this.temp();
        const arr = ta || a.c;
        const pre = (ta ? `${ta}=${a.c},` : '') + `${ti}=$H.ix(${arr},${ic},${P}),`;
        return { get: `${arr}[${ti}]`, pre, t: et };
      }
      case 'mem': {
        const m = this.memberInfo(e);
        if (m.kind !== 'field') this.err('l-value required', e.pos);
        if (m.static) return { get: m.c, pre: '', t: m.t, simple: true };
        if (/^[\w$.]+$/.test(m.obj)) return { get: `${m.obj}.${m.js}`, pre: '', t: m.t, simple: true };
        const to = this.temp();
        return { get: `${to}.${m.js}`, pre: `${to}=${m.obj},`, t: m.t };
      }
      case 'deref': return this.genLv(e.a);
      default: this.err('l-value required', e.pos);
    }
    return null;
  }

  genAssign(e, stmt) {
    const op = e.op;
    // struct/class object assignment
    const lhsType = this.peekType(e.a);
    if (lhsType && isObj(lhsType) && op === '=') {
      const lv = this.genExpr(e.a);
      if (e.b.k === 'initlist') return { c: `${this.clsJs(lhsType.n)}.$as(${lv.c},${this.genInitList(lhsType, e.b)})`, t: lhsType };
      const r = this.genExpr(e.b);
      if (r.t.k !== 'c' || !(r.t.n === lhsType.n || this.isDerived(this.classes.get(r.t.n), lhsType.n))) {
        const ci = this.classes.get(lhsType.n);
        const ms = this.findMethods(ci, 'operator=');
        if (ms.length) { const rr = this.resolveCall(ms, [e.b], e.pos, 'operator='); return { c: `${lv.c}.${rr.f.js}(${rr.args})`, t: lhsType }; }
        this.err(`cannot assign '${tstr(r.t)}' to '${tstr(lhsType)}'`, e.pos);
      }
      return { c: `${this.clsJs(lhsType.n)}.$as(${lv.c},${r.c})`, t: lhsType };
    }
    if (lhsType && isArr(lhsType)) {
      if (e.b.k === 'initlist') { const lv = this.genLv(e.a); return { c: `(${lv.pre}${lv.get}=${this.genInitList(lhsType, e.b)})`, t: lhsType }; }
      this.err('arrays cannot be assigned, use ArrayCopy', e.pos);
    }
    const lv = this.genLv(e.a);
    const T = lv.t;
    const rhs = e.b.k === 'initlist' ? { c: this.genInitValue(T, e.b), t: T } : this.genExpr(e.b);
    if (op === '=') {
      const c = this.conv(rhs.c, rhs.t, T, false, e.pos);
      return { c: `(${lv.pre}${lv.get}=${c})`, t: T };
    }
    const bop = op.slice(0, -1);
    if (isStr(T)) {
      if (bop !== '+') this.err(`'${op}' - illegal operation for string`, e.pos);
      return { c: `(${lv.pre}${lv.get}+=${this.conv(rhs.c, rhs.t, TY.string, false, e.pos)})`, t: T };
    }
    if (!isNum(T) && !isDyn(T)) this.err(`'${op}' - illegal operation use`, e.pos);
    const rt = promote(T, rhs.t);
    // fast paths
    if ((bop === '+' || bop === '-') && (isFloat(T) || isDyn(T) || (isInt(T) && isInt(rhs.t) && (INT_SIZE[T.n] || 4) >= 4 && !UNSIGNED.has(T.n)))) {
      return { c: `(${lv.pre}${lv.get}${op}${rhs.c})`, t: T };
    }
    if ((bop === '*' || bop === '/') && isFloat(T)) return { c: `(${lv.pre}${lv.get}${op}${rhs.c})`, t: T };
    // generic: L = conv(L op R)
    const fake = { k: 'bin', op: bop, a: { k: '$raw', c: lv.get, t: T }, b: { k: '$raw', c: rhs.c, t: rhs.t }, pos: e.pos };
    const v = this.genBinaryRaw(fake);
    void rt;
    return { c: `(${lv.pre}${lv.get}=${this.conv(v.c, v.t, T, false, e.pos)})`, t: T };
  }
  genBinaryRaw(e) {
    // reuse genBinary with pre-generated operands
    const save = this.genExpr;
    const self = this;
    this.genExpr = function (x, s) { if (x.k === '$raw') return { c: x.c, t: x.t }; return save.call(self, x, s); };
    try { return this.genBinary(e); } finally { this.genExpr = save; }
  }
  peekType(e) {
    // type of an expression without emitting code (used for assignment dispatch)
    try {
      const saveT = this.ctx.temps;
      const v = this.genExpr(e);
      this.ctx.temps = saveT;
      return v.t;
    } catch (err) { return null; }
  }

  memberInfo(e) {
    const o = this.genExpr(e.a);
    if (o.t.k !== 'c') {
      if (isDyn(o.t)) return { kind: 'field', obj: o.c, js: e.name, t: DYN, c: `${o.c}.${e.name}` };
      this.err(`'${e.name}' - object or struct expected (${tstr(o.t)})`, e.pos);
    }
    const ci = this.classes.get(o.t.n);
    if (!ci || !ci.decl) this.err(`'${o.t.n}' - class is not defined`, e.pos);
    const f = this.findField(ci, e.name);
    if (f) {
      if (f.isStatic) return { kind: 'field', static: true, c: `${this.clsJs(f.cls.name)}.${f.js}`, t: f.t };
      this.checkAccess(f, ci, e.pos);
      return { kind: 'field', obj: o.c, js: f.js, t: f.t, c: `${o.c}.${f.js}` };
    }
    const ms = this.findMethods(ci, e.name);
    if (ms.length) return { kind: 'method', obj: o.c, ms, ci, objT: o.t };
    this.err(`'${e.name}' - undeclared identifier (member of '${ci.name}')`, e.pos);
    return null;
  }
  /** MetaEditor rule: private members only inside their own class, protected also in derived classes */
  checkAccess(f, ci, pos) {
    void ci;
    const acc = f && f.decl && f.decl.access;
    const owner = f && f.cls;
    if (!acc || acc === 'public' || !owner) return;
    const cur = this.ctx && this.ctx.cls;
    if (cur && cur.name === owner.name) return;
    if (acc === 'protected' && cur && this.isDerived(cur, owner.name)) return;
    this.err(`'${f.name}' - cannot access ${acc} member declared in class '${owner.name}'`, pos);
  }
  genMember(e) {
    const m = this.memberInfo(e);
    if (m.kind === 'field') return { c: m.c, t: m.t, lv: true };
    this.err(`'${e.name}' - method used without call`, e.pos);
    return null;
  }

  // ------------------------------------------------------------------ calls
  /** choose overload among user FuncInfos; returns {f, args(code string)} */
  resolveCall(cands, argAsts, pos, name, extraFirst) {
    if (!cands || !cands.length) {
      if (!argAsts.length) return { f: { idx: 0, params: [], ret: TY.void }, args: '' };
      this.err(`'${name}' - no suitable constructor/function`, pos);
    }
    const argVals = argAsts.map((a) => (a.k === 'initlist' || a.k === 'omit' ? { c: null, t: ANY, ast: a } : { ...this.genExprNoTemps(a), ast: a }));
    let best = null, bestScore = Infinity, ambiguous = false;
    for (const f of cands) {
      const n = f.params.length;
      const req = f.params.filter((p) => !p.def).length;
      if (argVals.length > n || argVals.length < req) continue;
      let s = 0;
      for (let i = 0; i < argVals.length; i++) {
        const p = f.params[i];
        const a = argVals[i];
        if (a.t === ANY) continue;
        let sc = this.scoreConv(a.t, p.t);
        if (p.ref && !isArr(p.t) && !isObj(p.t) && !a.lvok && !this.isLvalueAst(a.ast)) sc = Infinity;
        s += sc;
      }
      s += (n - argVals.length) * 0.01;
      if (s < bestScore) { best = f; bestScore = s; ambiguous = false; } else if (s === bestScore) ambiguous = true;
    }
    if (!best || bestScore === Infinity) {
      const exp = cands.map((f) => `${name}(${f.params.map((p) => tstr(p.t) + (p.ref ? '&' : '')).join(',')})`).join(' / ');
      this.err(`'${name}' - no overload can be applied to (${argVals.map((a) => tstr(a.t)).join(', ')}); candidates: ${exp}`, pos);
    }
    if (ambiguous && bestScore > 0) this.warn(`'${name}' - ambiguous call to overloaded function`, pos);
    const f = best;
    const args = [];
    if (extraFirst) args.push(extraFirst);
    f.params.forEach((p, i) => {
      if (i < argVals.length && argVals[i].ast.k !== 'omit') args.push(this.genArg(argAsts[i], p.t, p.ref, pos));
      else if (p.def) {
        const save = this.ctx; this.ctx = this.newCtx(null, null);
        try { args.push(this.genInitValue(p.t, p.def)); } finally { this.ctx = save; }
      }
    });
    return { f, args: args.join(',') };
  }
  genExprNoTemps(a) {
    const save = this.ctx.temps;
    try {
      const v = this.genExpr(a);
      return v;
    } finally { this.ctx.temps = save; }
  }
  isLvalueAst(a) {
    if (!a) return false;
    if (a.k === 'paren') return this.isLvalueAst(a.e);
    return a.k === 'id' || a.k === 'idx' || a.k === 'mem' || a.k === 'scope';
  }
  /** argument code for a parameter of type T (ref = by reference) */
  genArg(ast, T, ref, pos) {
    if (ast.k === 'initlist') return this.genInitValue(T, ast);
    if (ref && !isArr(T) && !isObj(T) && T.k !== 'any') return this.genBox(ast, T);
    if (ref && T.k === 'any') {
      const v = this.genExpr(ast);
      if (isArr(v.t) || isObj(v.t) || isPtr(v.t)) return v.c;
      return this.genBox(ast, v.t);
    }
    const v = this.genExpr(ast);
    if (isArr(T)) { if (!isArr(v.t) && !isDyn(v.t)) this.err(`array expected for parameter`, ast.pos); return v.c; }
    if (isObj(T)) {
      if (v.t.k !== 'c' && !isDyn(v.t)) this.err(`'${tstr(v.t)}' - object of '${T.n}' expected`, ast.pos);
      return v.c;
    }
    return this.conv(v.c, v.t, T, false, pos);
  }
  /** reference box for a scalar lvalue */
  genBox(ast, T) {
    if (ast.k === 'paren') return this.genBox(ast.e, T);
    if (ast.k === 'id') {
      const v = this.lookup(ast.name);
      if (v && v.boxed) return v.js;
      if (v && (v.kind === 'field')) return `$H.refF(this,${JSON.stringify(v.f.js)})`;
      if (v && v.kind === 'sfield') return `$H.refF(${this.clsJs(v.f.cls.name)},${JSON.stringify(v.f.js)})`;
      if (v) return `{get v(){return ${v.js}},set v($){${v.js}=$}}`;
      if (ast.name === '_LastError') return '$H.refF($V,"err")';
    }
    if (ast.k === 'idx') {
      const a = this.genExpr(ast.a);
      if (!isArr(a.t)) this.err('array required', ast.pos);
      const i = this.genExpr(ast.i);
      return `$H.refA(${a.c},${isFloat(i.t) ? `(${i.c}|0)` : i.c},${this.P(ast.pos)})`;
    }
    if (ast.k === 'mem') {
      const m = this.memberInfo(ast);
      if (m.kind !== 'field') this.err('l-value required', ast.pos);
      if (m.static) { const ix = m.c.lastIndexOf('.'); return `$H.refF(${m.c.slice(0, ix)},${JSON.stringify(m.c.slice(ix + 1))})`; }
      return `$H.refF(${m.obj},${JSON.stringify(m.js)})`;
    }
    if (ast.k === 'scope') {
      const g = this.genScope(ast);
      const ix = g.c.lastIndexOf('.');
      if (ix > 0) return `$H.refF(${g.c.slice(0, ix)},${JSON.stringify(g.c.slice(ix + 1))})`;
      return `{get v(){return ${g.c}},set v($){${g.c}=$}}`;
    }
    // non-lvalue: temporary box
    const v = this.genExpr(ast);
    return `{v:${this.conv(v.c, v.t, T, false, ast.pos)}}`;
  }

  genCall(e) {
    const f = e.f;
    const pos = e.pos;
    if (f.k === 'id') {
      const name = f.name;
      // local variable holding a function pointer
      const lv = this.lookup(name);
      if (lv && (lv.t.k === 'fp' || isDyn(lv.t))) {
        const sig = lv.t.sig;
        const args = e.args.map((a, i) => {
          if (!sig) return this.genExpr(a).c;
          const p = sig.params[i];
          const pt = p ? this.resolveType(p.type, p.dims) : DYN;
          return this.genArg(a, pt, p && p.type.ref, pos);
        });
        return { c: `${lv.boxed ? lv.js + '.v' : lv.js}(${args.join(',')})`, t: sig ? this.resolveType(sig.ret) : DYN };
      }
      if (lv && !(lv.t.k === 'fn')) this.err(`'${name}' - is not a function`, pos);
      // methods of current class (implicit this)
      if (this.ctx.cls) {
        const ms = this.findMethods(this.ctx.cls, name);
        if (ms.length) {
          const r = this.resolveCall(ms, e.args, pos, name);
          if (r.f.isStatic) return { c: `${this.clsJs(r.f.cls.name)}.${r.f.js}(${r.args})`, t: r.f.ret };
          if (this.ctx.isStatic) this.err(`'${name}' - call of non-static method from static method`, pos);
          return { c: `this.${r.f.js}(${r.args})`, t: r.f.ret };
        }
      }
      const fl = this.funcs.get(name);
      if (fl) {
        const r = this.resolveCall(fl, e.args, pos, name);
        if (!r.f.body && !r.f.imported) this.err(`'${name}' - function declared but not defined`, pos);
        if (r.f.imported) this.importsUsed.add(r.f.imported + ':' + name);
        return { c: `${r.f.js}(${r.args})`, t: this.retType(r.f) };
      }
      if (BUILTINS.has(name)) return this.genBuiltinCall(name, e.args, pos);
      this.err(`'${name}' - undeclared identifier`, pos);
    }
    if (f.k === 'mem') {
      const m = this.memberInfo(f);
      if (m.kind === 'field') {
        if (m.t.k === 'fp') {
          const sig = m.t.sig;
          const args = e.args.map((a, i) => { const p = sig.params[i]; return this.genArg(a, p ? this.resolveType(p.type, p.dims) : DYN, p && p.type.ref, pos); });
          return { c: `${m.c}(${args.join(',')})`, t: this.resolveType(sig.ret) };
        }
        this.err(`'${f.name}' - is not a method`, pos);
      }
      const r = this.resolveCall(m.ms, e.args, pos, f.name);
      this.checkAccess(r.f, null, pos);
      if (r.f.isStatic) return { c: `${this.clsJs(r.f.cls.name)}.${r.f.js}(${r.args})`, t: r.f.ret };
      const objc = m.obj;
      if (!r.f.body && !r.f.pure && !r.f.isVirtual && !this.hasImplInDerived(r.f)) this.err(`'${f.name}' - function declared but not defined`, pos);
      return { c: `${objc}.${r.f.js}(${r.args})`, t: this.retType(r.f) };
    }
    if (f.k === 'scope') {
      if (!f.cls) {
        const fl = this.funcs.get(f.name);
        if (fl) { const r = this.resolveCall(fl, e.args, pos, f.name); return { c: `${r.f.js}(${r.args})`, t: this.retType(r.f) }; }
        if (BUILTINS.has(f.name)) return this.genBuiltinCall(f.name, e.args, pos);
        this.err(`'::${f.name}' - undeclared identifier`, pos);
      }
      const ci = this.classes.get(f.cls);
      if (!ci || !ci.decl) this.err(`'${f.cls}' - class not defined`, pos);
      const ms = this.findMethods(ci, f.name);
      if (!ms.length) this.err(`'${f.cls}::${f.name}' - undeclared identifier`, pos);
      const r = this.resolveCall(ms, e.args, pos, f.name);
      if (r.f.isStatic) return { c: `${this.clsJs(r.f.cls.name)}.${r.f.js}(${r.args})`, t: r.f.ret };
      if (!this.ctx.cls || this.ctx.isStatic) this.err(`'${f.cls}::${f.name}' - non-static call outside of class`, pos);
      return { c: `${this.clsJs(r.f.cls.name)}.prototype.${r.f.js}.call(this${r.args ? ',' + r.args : ''})`, t: r.f.ret };
    }
    // call on arbitrary expression (function pointer result)
    const v = this.genExpr(f);
    const args = e.args.map((a) => this.genExpr(a).c);
    return { c: `(${v.c})(${args.join(',')})`, t: v.t.k === 'fp' ? this.resolveType(v.t.sig.ret) : DYN };
  }
  retType(f) { return f.ret; }
  hasImplInDerived(f) { void f; return true; }

  genBuiltinCall(name, argAsts, pos) {
    const sigs = BUILTINS.get(name);
    const argVals = argAsts.map((a) => ({ ...this.genExprNoTemps(a), ast: a }));
    // choose signature
    let best = null, bestScore = Infinity;
    for (const s of sigs) {
      const fixed = s.params.filter((p) => !p.variadic);
      const variadic = s.params.some((p) => p.variadic);
      const req = fixed.filter((p) => !p.opt).length;
      if (argVals.length < req || (!variadic && argVals.length > fixed.length)) continue;
      let sc = 0;
      for (let i = 0; i < Math.min(argVals.length, fixed.length); i++) {
        const p = fixed[i];
        const a = argVals[i];
        if (p.arr) { if (!isArr(a.t) && !isDyn(a.t)) { sc = Infinity; break; } if (p.type !== 'any') { const pt = this.sigType(p.type); if (!sameT(a.t.of, pt) && !isDyn(a.t.of) && !(isInt(a.t.of) && isInt(pt) && INT_SIZE[a.t.of.n === undefined ? 'int' : a.t.of.n] === INT_SIZE[pt.n])) sc += 3; } continue; }
        if (p.type === 'any') { continue; }
        const pt = this.sigType(p.type);
        if (pt.k === 'c') { if (a.t.k !== 'c' || (a.t.n !== pt.n && !isDyn(a.t))) { sc = Infinity; break; } continue; }
        let s1 = this.scoreConv(a.t, pt);
        if (p.ref && !this.isLvalueAst(a.ast)) s1 = Infinity;
        sc += s1;
      }
      if (sc < bestScore) { best = s; bestScore = sc; }
    }
    if (!best || bestScore === Infinity) {
      const exp = sigs.map((s) => `${s.ret} ${name}(${s.params.map((p) => (p.variadic ? '...' : p.type + (p.ref ? '&' : '') + (p.arr ? '[]' : ''))).join(',')})`).join(' | ');
      this.err(`'${name}' - wrong parameters count or types (${argVals.map((a) => tstr(a.t)).join(', ')}); expected ${exp}`, pos);
    }
    const s = best;
    this.usedBuiltins.add(s.impl);
    const fixed = s.params.filter((p) => !p.variadic);
    const args = [];
    const fmtVariadic = ['Print', 'Comment', 'Alert', 'StringConcatenate', 'FileWrite'].includes(name);
    argAsts.forEach((a, i) => {
      const p = fixed[i];
      if (!p) { // variadic part
        const v = this.genExpr(a);
        if (fmtVariadic) args.push(this.printArg(v));
        else if (isBool(v.t)) args.push(`(${v.c}?1:0)`);
        else args.push(v.c);
        return;
      }
      if (p.arr) { args.push(this.genExpr(a).c); return; }
      if (p.type === 'any') {
        if (p.ref) args.push(this.genArg(a, ANY, true, pos));
        else { const v = this.genExpr(a); args.push(isBool(v.t) ? `(${v.c}?1:0)` : v.c); }
        return;
      }
      const pt = this.sigType(p.type);
      if (pt.k === 'c') { args.push(this.genExpr(a).c); return; }
      args.push(this.genArg(a, pt, p.ref, pos));
    });
    // special cases
    let ret = s.ret === '$num' ? (argVals.length ? argVals.slice(0, 2).reduce((acc, v) => (acc ? promote(acc, v.t) : (isBool(v.t) ? TY.int : v.t)), null) : TY.double) : this.sigType(s.ret);
    if (name === 'EnumToString') {
      const t = argVals[0].t;
      args.push(JSON.stringify(t.k === 'e' ? t.n : ''));
    }
    if (name === 'GetPointer') ret = argVals[0].t.k === 'c' ? { ...argVals[0].t, ptr: true } : argVals[0].t;
    if (name === 'ZeroMemory') {
      const t = argVals[0].t;
      if (!isObj(t) && !isArr(t)) { const lv = this.genLv(argAsts[0]); return { c: `(${lv.pre}${lv.get}=${this.defaultValue(t)})`, t: TY.void }; }
    }
    if (name === 'MathSwap') {
      const a = this.genLv(argAsts[0]), b = this.genLv(argAsts[1]);
      const t = this.temp();
      return { c: `(${a.pre}${b.pre}${t}=${a.get},${a.get}=${b.get},${b.get}=${t},undefined)`, t: TY.void };
    }
    if (name === 'IndicatorSetDouble' || name === 'IndicatorSetInteger' || name === 'IndicatorSetString' || name === 'PlotIndexSetInteger' || name === 'ObjectSetInteger' || name === 'ObjectSetDouble' || name === 'ObjectSetString' || name === 'ChartSetInteger') {
      // arity decides overload at runtime
    }
    return { c: `$${s.impl}(${args.join(',')})`, t: ret };
  }
  printArg(v) {
    const t = v.t;
    if (isFloat(t)) return `$H.fd(${v.c})`;
    if (isBool(t)) return `(${v.c}?"true":"false")`;
    if (t.k === 'p' && t.n === 'datetime') return `$H.fdt(${v.c})`;
    if (t.k === 'p' && t.n === 'color') return `$H.fclr(${v.c})`;
    if (t.k === 'e') return `$H.str(${v.c})`;
    if (t.k === 'c') return `$H.fobj(${v.c})`;
    return v.c;
  }
  sigType(n) {
    if (TY[n]) return TY[n];
    if (n === '$num') return TY.double;
    if (n === 'any') return ANY;
    if (this.classes.has(n)) return { k: 'c', n, ptr: false };
    return TY.int;
  }
}

/**
 * Compile MQL5 source. Returns {ok, errors, warnings, code, meta}.
 * resolveInclude(name, isSystem, fromFile) -> {name, text} | null (user library files)
 */
export function compileMql(source, opts = {}) {
  const c = new Compiler(opts);
  const name = opts.name || 'program.mq5';
  try {
    c.compile(name, source, opts.resolveInclude);
  } catch (e) {
    if (e instanceof MqlError) c.errors.push({ msg: e.message, line: e.line, col: e.col, file: e.file });
    else c.errors.push({ msg: 'internal compiler error: ' + (e && e.message), line: 0, col: 0, file: name, stack: e && e.stack });
  }
  const errors = c.errors.filter((x, i, a) => a.findIndex((y) => y.msg === x.msg && y.line === x.line) === i);
  if (errors.length) return { ok: false, errors, warnings: c.warnings };
  const handlers = HANDLERS.filter((h) => { const l = c.funcs.get(h); return l && l.some((f) => f.body); });
  const onCalc = c.funcs.get('OnCalculate');
  let calcForm = null;
  if (onCalc && onCalc[0]) calcForm = onCalc[0].params.length >= 10 ? 'full' : 'price';
  const kind = handlers.includes('OnCalculate') ? 'indicator' : handlers.includes('OnTick') ? 'expert' : handlers.includes('OnStart') ? 'script' : 'unknown';
  const props = {};
  for (const p of c.props || []) props[p.name] = evalProp(p.toks, c);
  if (kind === 'unknown') return { ok: false, errors: [{ msg: 'event handling function not found (OnTick / OnCalculate / OnStart)', line: 0, col: 0, file: name }], warnings: c.warnings };
  // validate generated JS
  try { new Function('$R', c.code); } catch (e) { return { ok: false, errors: [{ msg: 'internal code generation error: ' + e.message, line: 0, col: 0, file: name }], warnings: c.warnings, code: c.code }; }
  return {
    ok: true, errors: [], warnings: c.warnings, code: c.code,
    meta: { kind, handlers, calcForm, inputs: c.inputs, props, posTab: c.posTab, lineMap: c.lineMap, imports: [...c.importsUsed], name },
  };
}

function evalProp(toks, c) {
  if (!toks.length) return true;
  const parts = [];
  let cur = [];
  for (const t of toks) { if (t.t === 'op' && t.v === ',') { parts.push(cur); cur = []; } else cur.push(t); }
  parts.push(cur);
  const val = (ts) => {
    if (!ts.length) return null;
    if (ts.length === 1) {
      const t = ts[0];
      if (t.t === 'str' || t.t === 'num') return t.v;
      if (t.t === 'id') {
        if (CONSTS[t.v]) return CONSTS[t.v][1];
        if (ENUM_CONSTS.has(t.v)) return ENUM_CONSTS.get(t.v).value;
        if (c.enumConsts.has(t.v)) return c.enumConsts.get(t.v).value;
        if (t.v === 'true') return true;
        if (t.v === 'false') return false;
        return t.v;
      }
    }
    if (ts.length === 2 && ts[0].v === '-' && ts[1].t === 'num') return -ts[1].v;
    return ts.map((t) => t.v).join(' ');
  };
  const vals = parts.map(val);
  return vals.length === 1 ? vals[0] : vals;
}

export { lex };
