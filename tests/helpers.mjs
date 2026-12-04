import { compileMql } from '../www/js/mql/compiler.js';
import { createHelpers, createCoreBuiltins, fmtDouble } from '../www/js/mql/runtime-core.js';

export function runScript(src, { inputs = {}, extra = {} } = {}) {
  const r = compileMql(src, { name: 'test.mq5' });
  if (!r.ok) return { ok: false, errors: r.errors, out: [] };
  const out = [];
  const H = createHelpers();
  const V = { symbol: 'XAUUSD', period: 1, point: 0.01, digits: 2, err: 0, stop: false, uninit: 0, seed: 1 };
  const R = { H, V, B: null, inp: (n, d) => (n in inputs ? inputs[n] : d), userEnums: {} };
  const B = createCoreBuiltins({ H, V, R });
  B.Print = (...a) => out.push(a.map((x) => H.str(x)).join(''));
  B.PrintFormat = (f, ...a) => out.push(B.StringFormat(f, ...a));
  B.Alert = B.Print; B.Comment = () => {};
  B.GetLastError = () => V.err; B.ResetLastError = () => { V.err = 0; };
  B.Symbol = () => 'XAUUSD'; B.Point = () => 0.01; B.Digits = () => 2; B.Period = () => 1;
  Object.assign(B, extra);
  R.B = new Proxy(B, { get: (t, k) => { if (!(k in t)) throw new Error('builtin not implemented in test: ' + String(k)); return t[k]; } });
  let ex;
  try {
    ex = new Function('$R', r.code)(R);
    ex.$ginit();
    if (ex.OnStart) ex.OnStart();
    else if (ex.OnInit) ex.OnInit();
  } catch (e) {
    return { ok: false, runtime: e, out, code: r.code, meta: r.meta };
  }
  return { ok: true, out, code: r.code, meta: r.meta, ex, warnings: r.warnings };
}
export function check(name, cond, info) {
  if (!cond) { console.log('FAIL', name, info !== undefined ? JSON.stringify(info) : ''); process.exitCode = 1; }
  else console.log('ok  ', name);
}
export { fmtDouble };
