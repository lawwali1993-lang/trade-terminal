// Compile service: compiles library files with #include resolution from the user's library.
import { compileMql } from '../mql/compiler.js';
import { BUILTINS } from '../mql/builtins-sig.js';

const cache = new Map(); // key -> result

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + ':' + s.length; }

export function detectKind(src, name = '') {
  if (/\.pine$/i.test(name) || /^\s*\/\/\s*@version\s*=|\bindicator\s*\(|\bstrategy\s*\(\s*["']/m.test(src) && !/\bOnTick\s*\(|\bOnCalculate\s*\(/.test(src)) return 'pine';
  if (/\.mqh$/i.test(name)) return 'inc';
  if (/\bOnCalculate\s*\(/.test(src)) return 'ind';
  if (/\bOnTick\s*\(/.test(src)) return 'ea';
  if (/\bOnStart\s*\(/.test(src)) return 'script';
  if (/#property\s+indicator_/.test(src)) return 'ind';
  return 'inc';
}
export function suggestName(src, kind) {
  const m = /#property\s+description\s+"([^"]+)"/.exec(src) || /\/\/\|\s+([\w\-. ]+\.mq[5h])\s*\|/.exec(src);
  let n = m ? m[1].trim() : '';
  if (n && !/\.(mq5|mqh|pine)$/i.test(n)) n = n.replace(/[^\w\-. ؀-ۿ]/g, '').slice(0, 40);
  if (!n) n = kind === 'ea' ? 'MyRobot' : kind === 'ind' ? 'MyIndicator' : kind === 'pine' ? 'MyPine' : 'MyInclude';
  if (!/\.(mq5|mqh|pine)$/i.test(n)) n += kind === 'pine' ? '.pine' : kind === 'inc' ? '.mqh' : '.mq5';
  return n;
}

export function makeResolver(files) {
  const byName = new Map();
  for (const f of files) {
    const base = f.name.split(/[\\/]/).pop().toLowerCase();
    byName.set(base, f);
    byName.set(f.name.toLowerCase(), f);
  }
  return (name) => {
    const n = name.replace(/\//g, '\\').toLowerCase();
    const f = byName.get(n) || byName.get(n.split('\\').pop());
    return f ? { name: f.name, text: f.source } : null;
  };
}

/** compile a library file. files = whole library (for includes) */
export function compileFile(file, files) {
  const incs = files.filter((f) => f.kind === 'inc').map((f) => f.name + '=' + hash(f.source)).join('|');
  const key = file.name + '|' + hash(file.source) + '|' + hash(incs);
  if (cache.has(key)) return cache.get(key);
  const t0 = performance.now();
  const r = compileMql(file.source, { name: file.name, resolveInclude: makeResolver(files) });
  r.ms = performance.now() - t0;
  cache.set(key, r);
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  return r;
}

/** compiled indicators of the library, for iCustom */
export function indicatorLibrary(files) {
  const out = {};
  for (const f of files) {
    if (f.kind !== 'ind') continue;
    const r = compileFile(f, files);
    if (r.ok) out[f.name.replace(/\.mq5$/i, '')] = { code: r.code, meta: r.meta };
  }
  return out;
}

export const COMPLETIONS = (() => {
  const out = [];
  for (const [name, sigs] of BUILTINS) {
    const s = sigs[0];
    out.push({ label: name, type: 'function', detail: '(' + s.params.map((p) => (p.variadic ? '...' : p.type + (p.ref ? '&' : '') + (p.arr ? '[]' : ''))).join(', ') + ')' });
  }
  const kw = 'input sinput int double bool string datetime color long ulong uint void class struct enum return if else for while switch case break continue static const new delete OnInit OnDeinit OnTick OnTimer OnCalculate OnTradeTransaction OnTester true false NULL _Symbol _Point _Digits _Period CTrade CPositionInfo COrderInfo CSymbolInfo CAccountInfo MqlTick MqlRates MqlDateTime MqlTradeRequest MqlTradeResult INIT_SUCCEEDED INIT_FAILED PERIOD_CURRENT PERIOD_M1 PERIOD_M5 PERIOD_M15 PERIOD_M30 PERIOD_H1 PERIOD_H4 PERIOD_D1 MODE_SMA MODE_EMA PRICE_CLOSE ORDER_TYPE_BUY ORDER_TYPE_SELL POSITION_TYPE_BUY POSITION_TYPE_SELL SYMBOL_BID SYMBOL_ASK ACCOUNT_BALANCE ACCOUNT_EQUITY TRADE_ACTION_DEAL TRADE_ACTION_PENDING DRAW_LINE INDICATOR_DATA EMPTY_VALUE';
  for (const k of kw.split(' ')) out.push({ label: k, type: 'keyword' });
  return out;
})();
export const BUILTIN_NAMES = [...BUILTINS.keys()].join(' ');
