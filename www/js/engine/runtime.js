// Execution environment for compiled MQL5 programs (experts and indicators).
import { createHelpers, createCoreBuiltins, sprintf, timeToString, MqlRuntimeError } from '../mql/runtime-core.js';
import { ENUMS, TF_MINUTES } from '../mql/constants.js';
import { createIndicator } from './indicators.js';

const EMPTY = 1.7976931348623157e308;
const E = (t) => ENUMS[t];
const SID = E('ENUM_SYMBOL_INFO_DOUBLE'), SII = E('ENUM_SYMBOL_INFO_INTEGER'), SIS = E('ENUM_SYMBOL_INFO_STRING');
const AID = E('ENUM_ACCOUNT_INFO_DOUBLE'), AII = E('ENUM_ACCOUNT_INFO_INTEGER'), AIS = E('ENUM_ACCOUNT_INFO_STRING');
const PPI = E('ENUM_POSITION_PROPERTY_INTEGER'), PPD = E('ENUM_POSITION_PROPERTY_DOUBLE'), PPS = E('ENUM_POSITION_PROPERTY_STRING');
const OPI = E('ENUM_ORDER_PROPERTY_INTEGER'), OPD = E('ENUM_ORDER_PROPERTY_DOUBLE'), OPS = E('ENUM_ORDER_PROPERTY_STRING');
const DPI = E('ENUM_DEAL_PROPERTY_INTEGER'), DPD = E('ENUM_DEAL_PROPERTY_DOUBLE'), DPS = E('ENUM_DEAL_PROPERTY_STRING');
const MQI = E('ENUM_MQL_INFO_INTEGER'), TII = E('ENUM_TERMINAL_INFO_INTEGER');
const OBI = E('ENUM_OBJECT_PROPERTY_INTEGER'), OBD = E('ENUM_OBJECT_PROPERTY_DOUBLE'), OBS = E('ENUM_OBJECT_PROPERTY_STRING');
const CPI = E('ENUM_CHART_PROPERTY_INTEGER'), CPD = E('ENUM_CHART_PROPERTY_DOUBLE');
const PLI = E('ENUM_PLOT_PROPERTY_INTEGER');
const CII = E('ENUM_CUSTOMIND_PROPERTY_INTEGER'), CID = E('ENUM_CUSTOMIND_PROPERTY_DOUBLE'), CIS = E('ENUM_CUSTOMIND_PROPERTY_STRING');

const ret = (box, v) => { if (box && typeof box === 'object' && 'v' in box) { box.v = v; return true; } return v; };
const round2 = (x) => Math.round(x * 100) / 100;

/** Struct factories for objects the runtime creates itself (plain objects with MQL field names). */
export const newTransaction = () => ({ deal: 0, order: 0, symbol: '', type: 0, order_type: 0, order_state: 0, deal_type: 0, time_type: 0, time_expiration: 0, price: 0, price_trigger: 0, price_sl: 0, price_tp: 0, volume: 0, position: 0, position_by: 0 });
export const newRequest = () => ({ action: 0, magic: 0, order: 0, symbol: '', volume: 0, price: 0, stoplimit: 0, sl: 0, tp: 0, deviation: 0, type: 0, type_filling: 0, type_time: 0, expiration: 0, comment: '', position: 0, position_by: 0 });
export const newResult = () => ({ retcode: 0, deal: 0, order: 0, volume: 0, price: 0, bid: 0, ask: 0, comment: '', request_id: 0, retcode_external: 0 });

/**
 * Shared market context for one run (all programs of a test share it).
 * ctx: { series: SeriesSet, spec, broker (may be null), st (tick state), period, journal, objects, flags, library, comment }
 */
export class Market {
  constructor(o) { Object.assign(this, o); this.handles = new Map(); this.handleKeys = new Map(); this.nextHandle = 10; this.globals = new Map(); this.files = new Map(); this.ticks = []; }
  tfOf(tf) { tf = tf | 0; if (!tf) return this.period; if (!TF_MINUTES[tf]) return -1; return tf; }
  symOk(sym) { return sym === null || sym === undefined || sym === '' || String(sym).toUpperCase() === String(this.spec.name).toUpperCase(); }
  ser(sym, tf) {
    if (!this.symOk(sym)) return null;
    const t = this.tfOf(tf);
    if (t < 0) return null;
    return this.series.get(t);
  }
}

/**
 * Create a program instance.
 * compiled: { code, meta }; opts: { market, kind, inputs, name, onRuntimeError }
 * returns { ex, R, V, ind (indicator state when kind==='indicator') }
 */
export function createProgram(compiled, market, opts = {}) {
  const H = createHelpers();
  const V = { symbol: market.spec.name, period: opts.period || market.period, point: market.spec.point, digits: market.spec.digits, err: 0, stop: false, uninit: 0, seed: 1 };
  const R = { H, V, B: null, userEnums: {}, inp: null, dll: () => { V.err = 4014; return 0; } };
  const inputs = opts.inputs || {};
  R.inp = (name, def, kind) => {
    if (!(name in inputs)) return def;
    let v = inputs[name];
    if (kind === 'int' || kind === 'enum' || kind === 'color' || kind === 'datetime') v = Math.trunc(+v || 0);
    else if (kind === 'double') v = +v || 0;
    else if (kind === 'bool') v = v === true || v === 'true' || v === 1 || v === '1';
    else if (kind === 'string') v = String(v);
    return v;
  };
  const M = market;
  const env = { H, V, R, now: () => M.st.time };
  const B = createCoreBuiltins(env);
  const journal = (msg, kind = 'print') => M.journal(String(msg), kind, opts.name);
  const kind = opts.kind || compiled.meta.kind;
  const setErr = (c) => { V.err = c; };
  const st = M.st;
  const spec = M.spec;
  const self = { R, V, H, kind, comment: '', removed: false, timer: null, ind: null };

  // ---------------------------------------------------------------- terminal / env
  Object.assign(B, {
    Print: (...a) => journal(a.join('')),
    PrintFormat: (f, ...a) => journal(sprintf(f, a)),
    Comment: (...a) => { self.comment = a.join(''); M.comment = self.comment; },
    Alert: (...a) => journal('Alert: ' + a.join(''), 'alert'),
    PlaySound: () => true,
    SendNotification: (s) => { journal('Notification: ' + s, 'alert'); return true; },
    SendMail: (s, b) => { journal('Mail: ' + s + ' ' + b, 'alert'); return true; },
    SendFTP: () => true,
    Sleep: () => {},
    GetTickCount: () => (Date.now() & 0xffffffff) >>> 0,
    GetTickCount64: () => Date.now(),
    GetMicrosecondCount: () => Math.floor((typeof performance !== 'undefined' ? performance.now() : Date.now()) * 1000),
    GetLastError: () => V.err,
    ResetLastError: () => { V.err = 0; },
    SetUserError: (c) => { V.err = 65536 + (c & 0xffff); },
    IsStopped: () => V.stop,
    ExpertRemove: () => { self.removed = true; },
    TesterStop: () => { self.removed = true; },
    DebugBreak: () => {},
    TesterStatistics: (id) => (M.statistics ? M.statistics(id) : 0),
    TesterHideIndicators: () => true,
    MQLInfoInteger: (id) => {
      switch (id) {
        case MQI.MQL_PROGRAM_TYPE: return kind === 'indicator' ? 3 : kind === 'script' ? 1 : 2;
        case MQI.MQL_TESTER: return M.flags.tester ? 1 : 0;
        case MQI.MQL_OPTIMIZATION: return M.flags.optimization ? 1 : 0;
        case MQI.MQL_VISUAL_MODE: return M.flags.visual ? 1 : 0;
        case MQI.MQL_TRADE_ALLOWED: return 1;
        case MQI.MQL_MEMORY_LIMIT: return 4096;
        case MQI.MQL_MEMORY_USED: return 32;
        default: return 0;
      }
    },
    MQLInfoString: (id) => (id === 100 ? String(opts.name || 'program').replace(/\.mq5$/i, '') : 'MQL5\\Experts\\' + (opts.name || 'program')),
    TerminalInfoInteger: (id) => {
      switch (id) {
        case TII.TERMINAL_BUILD: return 5000;
        case TII.TERMINAL_CONNECTED: case TII.TERMINAL_TRADE_ALLOWED: case TII.TERMINAL_X64: return 1;
        case TII.TERMINAL_MAXBARS: return 1000000;
        case TII.TERMINAL_CPU_CORES: return 8;
        case TII.TERMINAL_SCREEN_DPI: return 96;
        case TII.TERMINAL_MEMORY_PHYSICAL: case TII.TERMINAL_MEMORY_TOTAL: return 8192;
        case TII.TERMINAL_MEMORY_AVAILABLE: return 4096;
        default: return 0;
      }
    },
    TerminalInfoDouble: () => 0,
    TerminalInfoString: (id) => ({ 200: 'English', 201: 'Robot Lab', 202: 'Robot Lab Tester', 203: '/robot-lab', 204: '/robot-lab/data', 205: '/robot-lab/common' }[id] || ''),
    TerminalClose: () => true,
    Symbol: () => spec.name,
    Period: () => V.period,
    Point: () => spec.point,
    Digits: () => spec.digits,
    WebRequest: () => { V.err = 4014; return -1; },
    CryptEncode: () => 0,
    TimeCurrent: (s) => { if (s) B.TimeToStruct(st.time, s); return st.time; },
    TimeTradeServer: (s) => { if (s) B.TimeToStruct(st.time, s); return st.time; },
    TimeLocal: (s) => { const t = st.time; if (s) B.TimeToStruct(t, s); return t; },
    TimeGMT: (s) => { const t = st.time - (M.serverOffset || 0) * 60; if (s) B.TimeToStruct(t, s); return t; },
    TimeDaylightSavings: () => 0,
    TimeGMTOffset: () => -(M.serverOffset || 0) * 60,
    EventSetTimer: (sec) => { if (sec <= 0) return false; self.timer = { interval: sec, next: st.time + sec }; return true; },
    EventSetMillisecondTimer: (ms) => { if (ms <= 0) return false; const sec = Math.max(0.001, ms / 1000); self.timer = { interval: sec, next: st.time + sec }; return true; },
    EventKillTimer: () => { self.timer = null; },
    EventChartCustom: () => true,
  });

  // ---------------------------------------------------------------- global variables & files
  Object.assign(B, {
    GlobalVariableCheck: (n) => M.globals.has(n),
    GlobalVariableSet: (n, v) => { M.globals.set(n, { v: +v, t: st.time }); return st.time; },
    GlobalVariableGet: (n, box) => { const g = M.globals.get(n); if (!g) { setErr(4501); return box ? false : 0; } return ret(box, g.v); },
    GlobalVariableDel: (n) => M.globals.delete(n),
    GlobalVariablesDeleteAll: (prefix = '') => { let k = 0; for (const n of [...M.globals.keys()]) if (!prefix || n.startsWith(prefix)) { M.globals.delete(n); k++; } return k; },
    GlobalVariablesTotal: () => M.globals.size,
    GlobalVariableName: (i) => [...M.globals.keys()][i] || '',
    GlobalVariableTime: (n) => (M.globals.has(n) ? M.globals.get(n).t : 0),
    GlobalVariableTemp: (n) => { if (!M.globals.has(n)) M.globals.set(n, { v: 0, t: st.time }); return true; },
    GlobalVariableSetOnCondition: (n, v, c) => { const g = M.globals.get(n); if (g && g.v === c) { g.v = v; g.t = st.time; return true; } return false; },
    GlobalVariablesFlush: () => {},
  });
  const fh = new Map();
  let nextFh = 1;
  Object.assign(B, {
    FileOpen: (name, flags, delim = 9) => {
      const key = String(name).toLowerCase();
      const exists = M.files.has(key);
      if ((flags & 1) && !(flags & 2) && !exists) { setErr(5004); return -1; }
      if ((flags & 2) && !(flags & 1)) M.files.set(key, '');
      else if (!exists) M.files.set(key, '');
      const h = nextFh++;
      const d = typeof delim === 'string' ? delim : String.fromCharCode(delim || 9);
      fh.set(h, { key, pos: 0, flags, delim: (flags & 8) ? d : '' });
      return h;
    },
    FileClose: (h) => { fh.delete(h); },
    FileIsExist: (n) => M.files.has(String(n).toLowerCase()),
    FileDelete: (n) => M.files.delete(String(n).toLowerCase()),
    FileFlush: () => {},
    FileWrite: (h, ...a) => { const f = fh.get(h); if (!f) return 0; const s = a.join(f.delim || '') + '\r\n'; M.files.set(f.key, M.files.get(f.key) + s); return s.length; },
    FileWriteString: (h, s) => { const f = fh.get(h); if (!f) return 0; M.files.set(f.key, M.files.get(f.key) + s); return s.length; },
    FileWriteDouble: (h, x) => B.FileWriteString(h, String(x) + '\n'),
    FileWriteInteger: (h, x) => B.FileWriteString(h, String(x) + '\n'),
    FileWriteLong: (h, x) => B.FileWriteString(h, String(x) + '\n'),
    FileReadString: (h) => {
      const f = fh.get(h); if (!f) return '';
      const s = M.files.get(f.key) || '';
      if (f.pos >= s.length) return '';
      const seps = f.delim ? [f.delim, '\r\n', '\n'] : ['\r\n', '\n'];
      let end = s.length, sl = 0;
      for (const sp of seps) { const k = s.indexOf(sp, f.pos); if (k >= 0 && k < end) { end = k; sl = sp.length; } }
      const out = s.slice(f.pos, end);
      f.pos = end + sl;
      return out;
    },
    FileReadNumber: (h) => +B.FileReadString(h) || 0,
    FileReadDouble: (h) => +B.FileReadString(h) || 0,
    FileReadInteger: (h) => Math.trunc(+B.FileReadString(h) || 0),
    FileReadLong: (h) => Math.trunc(+B.FileReadString(h) || 0),
    FileReadBool: (h) => { const s = B.FileReadString(h); return s === 'true' || s === '1'; },
    FileReadDatetime: (h) => B.StringToTime(B.FileReadString(h)),
    FileIsEnding: (h) => { const f = fh.get(h); return !f || f.pos >= (M.files.get(f.key) || '').length; },
    FileIsLineEnding: (h) => { const f = fh.get(h); if (!f) return true; const s = M.files.get(f.key) || ''; return f.pos >= s.length || s[f.pos - 1] === '\n'; },
    FileSeek: (h, off, origin) => { const f = fh.get(h); if (!f) return false; const len = (M.files.get(f.key) || '').length; f.pos = Math.max(0, Math.min(len, (origin === 2 ? len : origin === 1 ? f.pos : 0) + off)); return true; },
    FileSize: (h) => { const f = fh.get(h); return f ? (M.files.get(f.key) || '').length : 0; },
    FileTell: (h) => { const f = fh.get(h); return f ? f.pos : 0; },
    FileWriteArray: () => 0,
    FileReadArray: () => 0,
    FolderCreate: () => true,
    FileFindFirst: () => -1,
    FileFindNext: () => false,
    FileFindClose: () => {},
  });

  // ---------------------------------------------------------------- symbol / account
  const tickVal = () => spec.contract * spec.point;
  const dayHL = () => { const s = M.series.get(16408); return s.cur >= 0 ? [s.h[s.cur], s.l[s.cur]] : [st.bid, st.bid]; };
  const symD = (prop) => {
    switch (prop) {
      case SID.SYMBOL_BID: case SID.SYMBOL_LAST: return st.bid;
      case SID.SYMBOL_ASK: return st.ask;
      case SID.SYMBOL_POINT: return spec.point;
      case SID.SYMBOL_TRADE_TICK_VALUE: case SID.SYMBOL_TRADE_TICK_VALUE_PROFIT: case SID.SYMBOL_TRADE_TICK_VALUE_LOSS: return tickVal();
      case SID.SYMBOL_TRADE_TICK_SIZE: return spec.point;
      case SID.SYMBOL_TRADE_CONTRACT_SIZE: return spec.contract;
      case SID.SYMBOL_VOLUME_MIN: return spec.volMin;
      case SID.SYMBOL_VOLUME_MAX: return spec.volMax;
      case SID.SYMBOL_VOLUME_STEP: return spec.volStep;
      case SID.SYMBOL_VOLUME_LIMIT: return 0;
      case SID.SYMBOL_SWAP_LONG: return spec.swapLong || 0;
      case SID.SYMBOL_SWAP_SHORT: return spec.swapShort || 0;
      case SID.SYMBOL_MARGIN_HEDGED: return spec.contract * (M.account ? M.account.hedgedMargin : 0);
      case SID.SYMBOL_BIDHIGH: case SID.SYMBOL_LASTHIGH: return dayHL()[0];
      case SID.SYMBOL_BIDLOW: case SID.SYMBOL_LASTLOW: return dayHL()[1];
      case SID.SYMBOL_ASKHIGH: return dayHL()[0] + (st.ask - st.bid);
      case SID.SYMBOL_ASKLOW: return dayHL()[1] + (st.ask - st.bid);
      default: return 0;
    }
  };
  const symI = (prop) => {
    switch (prop) {
      case SII.SYMBOL_DIGITS: return spec.digits;
      case SII.SYMBOL_SPREAD: return Math.round((st.ask - st.bid) / spec.point);
      case SII.SYMBOL_SPREAD_FLOAT: return 1;
      case SII.SYMBOL_TRADE_STOPS_LEVEL: return spec.stopsLevel || 0;
      case SII.SYMBOL_TRADE_FREEZE_LEVEL: return spec.freezeLevel || 0;
      case SII.SYMBOL_TRADE_EXEMODE: return 2;
      case SII.SYMBOL_TRADE_MODE: return 4;
      case SII.SYMBOL_TRADE_CALC_MODE: return 2;
      case SII.SYMBOL_FILLING_MODE: return 3;
      case SII.SYMBOL_EXPIRATION_MODE: return 15;
      case SII.SYMBOL_ORDER_MODE: return 127;
      case SII.SYMBOL_SWAP_MODE: return spec.swapMode === 'money' ? 2 : 1;
      case SII.SYMBOL_SWAP_ROLLOVER3DAYS: return spec.swap3day ?? 3;
      case SII.SYMBOL_TIME: return st.time;
      case SII.SYMBOL_TIME_MSC: return st.msc;
      case SII.SYMBOL_SELECT: case SII.SYMBOL_VISIBLE: case SII.SYMBOL_EXIST: return 1;
      default: return 0;
    }
  };
  const symS = (prop) => {
    switch (prop) {
      case SIS.SYMBOL_DESCRIPTION: return spec.description || spec.name;
      case SIS.SYMBOL_CURRENCY_BASE: return spec.base || spec.name.slice(0, 3);
      case SIS.SYMBOL_CURRENCY_PROFIT: return 'USD';
      case SIS.SYMBOL_CURRENCY_MARGIN: return 'USD';
      case SIS.SYMBOL_PATH: return 'Metals\\' + spec.name;
      case SIS.SYMBOL_NAME: return spec.name;
      default: return '';
    }
  };
  const unknownSym = (box, def) => { setErr(4301); return box ? false : def; };
  Object.assign(B, {
    SymbolInfoDouble: (sym, prop, box) => (M.symOk(sym) ? ret(box, symD(prop)) : unknownSym(box, 0)),
    SymbolInfoInteger: (sym, prop, box) => (M.symOk(sym) ? ret(box, symI(prop)) : unknownSym(box, 0)),
    SymbolInfoString: (sym, prop, box) => (M.symOk(sym) ? ret(box, symS(prop)) : unknownSym(box, '')),
    SymbolInfoTick: (sym, t) => {
      if (!M.symOk(sym)) { setErr(4301); return false; }
      t.time = st.time; t.bid = st.bid; t.ask = st.ask; t.last = 0; t.volume = 0; t.time_msc = st.msc; t.flags = 6; t.volume_real = 0;
      return true;
    },
    SymbolInfoSessionQuote: (sym, day, idx, from, to) => { if (idx > 0 || day === 6) return false; from.v = 0; to.v = 86400; return true; },
    SymbolInfoSessionTrade: (sym, day, idx, from, to) => { if (idx > 0 || day === 6) return false; from.v = 0; to.v = 86400; return true; },
    SymbolsTotal: () => 1,
    SymbolName: (i) => (i === 0 ? spec.name : ''),
    SymbolSelect: (s) => M.symOk(s),
    SymbolIsSynchronized: (s) => M.symOk(s),
    SymbolExist: (s, box) => { if (box) box.v = false; return M.symOk(s); },
    MarketBookAdd: () => false, MarketBookRelease: () => true, MarketBookGet: () => false,
  });
  const brk = M.broker;
  const acc = M.account || {};
  Object.assign(B, {
    AccountInfoDouble: (p) => {
      if (!brk) return 0;
      switch (p) {
        case AID.ACCOUNT_BALANCE: return round2(brk.balance);
        case AID.ACCOUNT_CREDIT: return brk.credit;
        case AID.ACCOUNT_PROFIT: brk.updateFloating(); return round2(brk.floating);
        case AID.ACCOUNT_EQUITY: brk.updateFloating(); return round2(brk.equity());
        case AID.ACCOUNT_MARGIN: return round2(brk.margin());
        case AID.ACCOUNT_MARGIN_FREE: brk.updateFloating(); return round2(brk.freeMargin());
        case AID.ACCOUNT_MARGIN_LEVEL: brk.updateFloating(); return round2(brk.marginLevel());
        case AID.ACCOUNT_MARGIN_SO_CALL: return acc.marginCall || 0;
        case AID.ACCOUNT_MARGIN_SO_SO: return acc.stopOut || 0;
        default: return 0;
      }
    },
    AccountInfoInteger: (p) => {
      switch (p) {
        case AII.ACCOUNT_LOGIN: return 77000123;
        case AII.ACCOUNT_TRADE_MODE: return 0;
        case AII.ACCOUNT_LEVERAGE: return acc.leverage || 100;
        case AII.ACCOUNT_LIMIT_ORDERS: return acc.limitOrders || 0;
        case AII.ACCOUNT_MARGIN_SO_MODE: return 0;
        case AII.ACCOUNT_TRADE_ALLOWED: case AII.ACCOUNT_TRADE_EXPERT: return 1;
        case AII.ACCOUNT_MARGIN_MODE: return acc.hedging === false ? 0 : 2;
        case AII.ACCOUNT_CURRENCY_DIGITS: return 2;
        case AII.ACCOUNT_HEDGE_ALLOWED: return acc.hedging === false ? 0 : 1;
        default: return 0;
      }
    },
    AccountInfoString: (p) => ({ [AIS.ACCOUNT_NAME]: 'Robot Lab Tester', [AIS.ACCOUNT_SERVER]: 'RobotLab-Tester', [AIS.ACCOUNT_CURRENCY]: acc.currency || 'USD', [AIS.ACCOUNT_COMPANY]: 'Robot Lab' }[p] || ''),
  });

  // ---------------------------------------------------------------- series access
  const sync = (s) => { if (s.live) s.sync(st); return s; };
  const S = (sym, tf) => { const s = M.ser(sym, tf); if (!s) { setErr(4301); return null; } return sync(s); };
  const at = (arr, s, shift) => { const i = s.cur - shift; return i >= 0 && i <= s.cur ? arr[i] : 0; };
  const fillArr = (dst, n, get) => {
    if (dst.$fx && !dst.$buf) { n = Math.min(n, dst.length); }
    else if (dst.length !== n) { if (dst instanceof Float64Array) return 0; dst.length = n; }
    for (let k = 0; k < n; k++) dst[k] = get(k);
    return n;
  };
  // resolve a copy range: returns [oldest, count] for (start_pos,count) | (time,count) | (time,time)
  const rngPos = (s, start, count) => {
    if (count <= 0) return null;
    const newest = s.cur - start;
    if (newest < 0 || start < 0 && newest > s.cur) return null;
    const oldest = Math.max(0, newest - count + 1);
    return [oldest, newest - oldest + 1];
  };
  const rngTime = (s, t, count) => { const newest = s.indexAt(t); if (newest < 0 || count <= 0) return null; const oldest = Math.max(0, newest - count + 1); return [oldest, newest - oldest + 1]; };
  const rngTT = (s, t1, t2) => {
    if (t1 > t2) [t1, t2] = [t2, t1];
    const hi = s.indexAt(t2);
    if (hi < 0) return null;
    let lo = s.indexAt(t1);
    if (lo < 0) lo = 0; else if (s.t[lo] < t1) lo++;
    if (lo > hi) return null;
    return [lo, hi - lo + 1];
  };
  const copySeries = (field, conv) => {
    const mk = (rng) => (sym, tf, a, b, dst) => {
      const s = S(sym, tf); if (!s) return -1;
      const r = rng(s, a, b); if (!r) { setErr(4401); return -1; }
      const arr = field === 'sp' ? s.sp : s[field];
      return fillArr(dst, r[1], (k) => conv(arr[r[0] + k]));
    };
    return [mk(rngPos), mk(rngTime), mk(rngTT)];
  };
  const id = (x) => x;
  const iv = (x) => Math.round(x);
  const cap = (n) => n.charAt(0).toUpperCase() + n.slice(1);
  for (const [name, field, conv] of [['Time', 't', id], ['Open', 'o', id], ['High', 'h', id], ['Low', 'l', id], ['Close', 'c', id], ['TickVolume', 'v', iv], ['RealVolume', 'v', () => 0], ['Spread', 'sp', id]]) {
    const [p, t, tt] = copySeries(field, conv);
    B['Copy' + name + '_p'] = p; B['Copy' + name + '_t'] = t; B['Copy' + name + '_tt'] = tt;
    void cap;
  }
  const ratesCopy = (rng) => (sym, tf, a, b, dst) => {
    const s = S(sym, tf); if (!s) return -1;
    const r = rng(s, a, b); if (!r) { setErr(4401); return -1; }
    let n = r[1];
    if (dst.$fx) n = Math.min(n, dst.length);
    else B.ArrayResize(dst, n);
    for (let k = 0; k < n; k++) {
      const i = r[0] + k;
      let o = dst[k];
      if (!o || typeof o !== 'object') { o = {}; dst[k] = o; }
      o.time = s.t[i]; o.open = s.o[i]; o.high = s.h[i]; o.low = s.l[i]; o.close = s.c[i]; o.tick_volume = Math.round(s.v[i]); o.spread = s.sp[i]; o.real_volume = 0;
    }
    return n;
  };
  Object.assign(B, {
    CopyRates_p: ratesCopy(rngPos), CopyRates_t: ratesCopy(rngTime), CopyRates_tt: ratesCopy(rngTT),
    Bars: (sym, tf, t1, t2) => { const s = S(sym, tf); if (!s) return 0; if (t1 === undefined) return s.cur + 1; const r = rngTT(s, t1, t2); return r ? r[1] : 0; },
    iBars: (sym, tf) => { const s = S(sym, tf); return s ? s.cur + 1 : 0; },
    iBarShift: (sym, tf, t, exact = false) => {
      const s = S(sym, tf); if (!s) return -1;
      const i = s.indexAt(t);
      if (i < 0) return -1;
      if (exact && s.t[i] !== t) return -1;
      return s.cur - i;
    },
    iClose: (sym, tf, sh) => { const s = S(sym, tf); return s ? at(s.c, s, sh) : 0; },
    iOpen: (sym, tf, sh) => { const s = S(sym, tf); return s ? at(s.o, s, sh) : 0; },
    iHigh: (sym, tf, sh) => { const s = S(sym, tf); return s ? at(s.h, s, sh) : 0; },
    iLow: (sym, tf, sh) => { const s = S(sym, tf); return s ? at(s.l, s, sh) : 0; },
    iTime: (sym, tf, sh) => { const s = S(sym, tf); return s ? at(s.t, s, sh) : 0; },
    iTickVolume: (sym, tf, sh) => { const s = S(sym, tf); return s ? Math.round(at(s.v, s, sh)) : 0; },
    iVolume: (sym, tf, sh) => { const s = S(sym, tf); return s ? Math.round(at(s.v, s, sh)) : 0; },
    iRealVolume: () => 0,
    iHighest: (sym, tf, type, count = -1, start = 0) => {
      const s = S(sym, tf); if (!s) return -1;
      const a = [s.o, s.l, s.h, s.c, s.v, s.v, s.sp][type] || s.h;
      const n = count < 0 ? s.cur + 1 - start : count;
      let best = -1, bv = -Infinity;
      for (let k = start; k < start + n && s.cur - k >= 0; k++) { const v = a[s.cur - k]; if (v > bv) { bv = v; best = k; } }
      return best;
    },
    iLowest: (sym, tf, type, count = -1, start = 0) => {
      const s = S(sym, tf); if (!s) return -1;
      const a = [s.o, s.l, s.h, s.c, s.v, s.v, s.sp][type] || s.l;
      const n = count < 0 ? s.cur + 1 - start : count;
      let best = -1, bv = Infinity;
      for (let k = start; k < start + n && s.cur - k >= 0; k++) { const v = a[s.cur - k]; if (v < bv) { bv = v; best = k; } }
      return best;
    },
    SeriesInfoInteger: (sym, tf, prop, box) => {
      const s = S(sym, tf); if (!s) return box ? false : 0;
      const v = prop === 0 ? s.cur + 1 : prop === 4 ? 1 : prop === 5 ? s.t[Math.max(0, s.cur)] : s.t[0];
      return ret(box, v);
    },
    CopyTicks: (sym, arr, flags = -1, from = 0, count = 0) => {
      const T = M.ticks;
      let list = from ? T.filter((x) => x.time_msc >= from) : T.slice(-(count || 2000));
      if (count && list.length > count) list = from ? list.slice(0, count) : list.slice(-count);
      B.ArrayResize(arr, list.length);
      list.forEach((x, k) => { const o = arr[k] && typeof arr[k] === 'object' ? arr[k] : (arr[k] = {}); Object.assign(o, x); });
      return list.length;
    },
    CopyTicksRange: (sym, arr, flags = -1, from = 0, to = 0) => {
      const list = M.ticks.filter((x) => x.time_msc >= from && (!to || x.time_msc <= to));
      B.ArrayResize(arr, list.length);
      list.forEach((x, k) => { const o = arr[k] && typeof arr[k] === 'object' ? arr[k] : (arr[k] = {}); Object.assign(o, x); });
      return list.length;
    },
  });

  // ---------------------------------------------------------------- indicators
  const mkHandle = (key, factory) => {
    if (M.handleKeys.has(key)) { const h = M.handleKeys.get(key); const o = M.handles.get(h); if (o) { o.refs++; return h; } }
    let o;
    try { o = factory(); } catch (e) { journal('cannot create indicator: ' + e.message, 'error'); setErr(4802); return -1; }
    if (!o) { setErr(4802); return -1; }
    const h = M.nextHandle++;
    o.handle = h; o.refs = 1; o.key = key;
    M.handles.set(h, o);
    M.handleKeys.set(key, h);
    if (M.onHandle) M.onHandle(o);
    return h;
  };
  const builtinInd = (kind, sym, tf, params, appliedIdx) => {
    if (!M.symOk(sym)) { setErr(4801); return -1; }
    const t = M.tfOf(tf);
    if (t < 0) { setErr(4808); return -1; }
    let dep = null;
    if (appliedIdx !== undefined && params[appliedIdx] >= 10) {
      dep = M.handles.get(params[appliedIdx]);
      if (!dep) { setErr(4807); return -1; }
    }
    const key = kind + '|' + t + '|' + params.join(',');
    return mkHandle(key, () => {
      const s = M.series.get(t);
      const ext = dep ? { get arr() { return dep.bufs()[0]; } } : null;
      const I = createIndicator(kind, params, s, ext ? { arr: dep.ind ? dep.ind.bufs[0] : null } : null);
      return builtinHandle(I, s, dep, t, kind, params);
    });
  };
  const builtinHandle = (I, s, dep, tf, kind, params) => {
    const o = {
      kind, params, tf, s, ind: I, dep, done: 0, serial: -1, name: I.name,
      bufs: () => I.bufs, nb: I.nb, shifts: I.shifts,
      ensure() {
        if (s.live) s.sync(st);
        if (o.serial === st.serial && s.live) return;
        if (dep) dep.ensure();
        const cur = s.cur;
        if (cur < 0) return;
        if (o.done < cur) { I.calc(o.done, cur - 1); o.done = cur; }
        I.calc(cur, cur);
        if (!s.live) o.done = cur + 1;
        o.serial = st.serial;
      },
      calculated() { return s.cur + 1; },
    };
    return o;
  };
  Object.assign(B, {
    iMA: (sym, tf, period, shift, method, applied) => builtinInd('MA', sym, tf, [period, shift, method, applied], 3),
    iRSI: (sym, tf, period, applied) => builtinInd('RSI', sym, tf, [period, applied], 1),
    iMACD: (sym, tf, f, s, sg, applied) => builtinInd('MACD', sym, tf, [f, s, sg, applied], 3),
    iOsMA: (sym, tf, f, s, sg, applied) => builtinInd('OsMA', sym, tf, [f, s, sg, applied], 3),
    iBands: (sym, tf, period, shift, dev, applied) => builtinInd('Bands', sym, tf, [period, shift, dev, applied], 3),
    iATR: (sym, tf, period) => builtinInd('ATR', sym, tf, [period]),
    iStochastic: (sym, tf, k, d, sl, method, field) => builtinInd('Stochastic', sym, tf, [k, d, sl, method, field]),
    iCCI: (sym, tf, period, applied) => builtinInd('CCI', sym, tf, [period, applied], 1),
    iADX: (sym, tf, period) => builtinInd('ADX', sym, tf, [period]),
    iADXWilder: (sym, tf, period) => builtinInd('ADXWilder', sym, tf, [period]),
    iWPR: (sym, tf, period) => builtinInd('WPR', sym, tf, [period]),
    iMomentum: (sym, tf, period, applied) => builtinInd('Momentum', sym, tf, [period, applied], 1),
    iSAR: (sym, tf, step, max) => builtinInd('SAR', sym, tf, [step, max]),
    iEnvelopes: (sym, tf, period, shift, method, applied, dev) => builtinInd('Envelopes', sym, tf, [period, shift, method, applied, dev], 3),
    iStdDev: (sym, tf, period, shift, method, applied) => builtinInd('StdDev', sym, tf, [period, shift, method, applied], 3),
    iDEMA: (sym, tf, period, shift, applied) => builtinInd('DEMA', sym, tf, [period, shift, applied], 2),
    iTEMA: (sym, tf, period, shift, applied) => builtinInd('TEMA', sym, tf, [period, shift, applied], 2),
    iTriX: (sym, tf, period, applied) => builtinInd('TriX', sym, tf, [period, applied], 1),
    iAO: (sym, tf) => builtinInd('AO', sym, tf, []),
    iAC: (sym, tf) => builtinInd('AC', sym, tf, []),
    iFractals: (sym, tf) => builtinInd('Fractals', sym, tf, []),
    iIchimoku: (sym, tf, a, b, c) => builtinInd('Ichimoku', sym, tf, [a, b, c]),
    iMFI: (sym, tf, period, vol) => builtinInd('MFI', sym, tf, [period, vol]),
    iOBV: (sym, tf, vol) => builtinInd('OBV', sym, tf, [vol]),
    iRVI: (sym, tf, period) => builtinInd('RVI', sym, tf, [period]),
    iForce: (sym, tf, period, method, vol) => builtinInd('Force', sym, tf, [period, method, vol]),
    iBearsPower: (sym, tf, period) => builtinInd('Bears', sym, tf, [period]),
    iBullsPower: (sym, tf, period) => builtinInd('Bulls', sym, tf, [period]),
    iDeMarker: (sym, tf, period) => builtinInd('DeMarker', sym, tf, [period]),
    iAlligator: (sym, tf, jp, js, tp, ts, lp, ls, m, a) => builtinInd('Alligator', sym, tf, [jp, js, tp, ts, lp, ls, m, a], 7),
    iGator: (sym, tf, jp, js, tp, ts, lp, ls, m, a) => builtinInd('Gator', sym, tf, [jp, js, tp, ts, lp, ls, m, a], 7),
    iAMA: (sym, tf, period, fast, slow, shift, applied) => builtinInd('AMA', sym, tf, [period, fast, slow, shift, applied], 4),
    iFrAMA: (sym, tf, period, shift, applied) => builtinInd('FrAMA', sym, tf, [period, shift, applied], 2),
    iVIDyA: (sym, tf, cmo, ema, shift, applied) => builtinInd('VIDyA', sym, tf, [cmo, ema, shift, applied], 3),
    iBWMFI: (sym, tf, vol) => builtinInd('BWMFI', sym, tf, [vol]),
    iVolumes: (sym, tf, vol) => builtinInd('Volumes', sym, tf, [vol]),
    iAD: (sym, tf, vol) => builtinInd('AD', sym, tf, [vol]),
    iChaikin: (sym, tf, f, s, m, v) => builtinInd('Chaikin', sym, tf, [f, s, m, v]),
    iCustom: (sym, tf, name, ...params) => {
      if (!M.symOk(sym)) { setErr(4801); return -1; }
      const t = M.tfOf(tf);
      if (t < 0) return -1;
      if (!M.loadIndicator) { setErr(4802); return -1; }
      const key = 'custom|' + name + '|' + t + '|' + JSON.stringify(params);
      return mkHandle(key, () => {
        const prog = M.loadIndicator(name);
        if (!prog) { journal(`cannot load custom indicator '${name}' — add it to your library`, 'error'); return null; }
        return customHandle(prog, t, params, name);
      });
    },
    IndicatorCreate: () => { setErr(4802); return -1; },
    IndicatorRelease: (h) => { const o = M.handles.get(h); if (!o) return false; if (--o.refs <= 0) { M.handles.delete(h); M.handleKeys.delete(o.key); if (M.onHandleRelease) M.onHandleRelease(o); } return true; },
    BarsCalculated: (h) => { const o = M.handles.get(h); if (!o) { setErr(4807); return -1; } o.ensure(); return o.calculated(); },
    IndicatorParameters: () => 0,
  });
  const copyBuf = (rng) => (h, bi, a, b, dst) => {
    const o = M.handles.get(h);
    if (!o) { setErr(4807); return -1; }
    if (bi < 0 || bi >= o.nb) { setErr(4812); return -1; }
    o.ensure();
    if (o.failed) { setErr(4806); return -1; }
    const s = o.s;
    const r = rng(s, a, b);
    if (!r) { setErr(4806); return -1; }
    const buf = o.bufs()[bi];
    const sh = o.shifts[bi] || 0;
    const cur = s.cur;
    // bar index j shows buffer value at j - shift
    return fillArr(dst, r[1], (k) => { const j = r[0] + k - sh; return j >= 0 && j <= cur ? buf[j] : EMPTY; });
  };
  B.CopyBuffer_p = (h, bi, start, count, dst) => {
    const o = M.handles.get(h);
    if (!o) { setErr(4807); return -1; }
    if (start < 0) { // shifted plots may expose future values
      o.ensure();
      if (o.failed) { setErr(4806); return -1; }
      const s = o.s, sh = o.shifts[bi] || 0, buf = o.bufs()[bi];
      const newest = s.cur - start, oldest = Math.max(0, newest - count + 1);
      return fillArr(dst, newest - oldest + 1, (k) => { const j = oldest + k - sh; return j >= 0 && j <= s.cur ? buf[j] : EMPTY; });
    }
    return copyBuf(rngPos)(h, bi, start, count, dst);
  };
  B.CopyBuffer_t = copyBuf(rngTime);
  B.CopyBuffer_tt = copyBuf(rngTT);

  // custom indicator (iCustom) handle
  const customHandle = (prog, tf, params, name) => {
    const s = M.series.get(tf);
    const meta = prog.meta;
    const inpNames = meta.inputs.map((x) => x.name);
    const inputs = {};
    let applied = 1;
    params.forEach((v, i) => { if (i < inpNames.length) inputs[inpNames[i]] = v; });
    if (meta.calcForm === 'price' && params.length > inpNames.length) applied = params[inpNames.length];
    const sub = createProgram(prog, M, { kind: 'indicator', inputs, name, period: tf });
    const host = sub.ind;
    sub.init();
    let prev = 0;
    let views = null;
    let priceSrc = null;
    if (meta.calcForm === 'price') {
      if (applied >= 10) { const dep = M.handles.get(applied); priceSrc = dep ? { dep } : null; }
      else priceSrc = { arr: new Float64Array(s.n), applied };
    }
    const o = {
      kind: 'custom', name, tf, s, prog, sub, serial: -1,
      bufs: () => host.buffers,
      get nb() { return host.buffers.length; },
      get shifts() { return host.shifts; },
      failed: null,
      ensure() {
        if (o.failed) return;
        if (s.live) s.sync(st);
        if (o.serial === st.serial && s.live) return;
        o.serial = st.serial;
        const rt = s.cur + 1;
        if (rt <= 0) return;
        try { o.calc(rt); } catch (e) {
          // MT5: a critical error stops only the indicator; the expert keeps running and CopyBuffer fails
          const m = sub.mapErr(e);
          o.failed = m;
          M.journal(`critical runtime error in indicator '${name}': ${m.msg}${m.line ? ` in '${m.file}' (${m.line},${m.col})` : ''}`, 'error');
        }
      },
      calc(rt) {
        views = makeViews(s, rt, views);
        host.resize(rt);
        let r;
        if (meta.calcForm === 'price') {
          let pa;
          if (priceSrc && priceSrc.dep) { priceSrc.dep.ensure(); pa = priceSrc.dep.bufs()[0]; }
          else {
            const A = priceSrc.arr, ap = priceSrc.applied;
            for (let i = Math.max(0, prev - 1); i < rt; i++) A[i] = ap === 2 ? s.o[i] : ap === 3 ? s.h[i] : ap === 4 ? s.l[i] : ap === 5 ? (s.h[i] + s.l[i]) / 2 : ap === 6 ? (s.h[i] + s.l[i] + s.c[i]) / 3 : ap === 7 ? (s.h[i] + s.l[i] + 2 * s.c[i]) / 4 : s.c[i];
            pa = A;
          }
          const pv = viewOf(pa, rt, views.price);
          views.price = pv;
          r = sub.call('OnCalculate', rt, prev, 0, pv);
        } else r = sub.call('OnCalculate', rt, prev, views.t, views.o, views.h, views.l, views.c, views.v, views.rv, views.sp);
        prev = typeof r === 'number' ? r : rt;
      },
      calculated() { return prev; },
    };
    return o;
  };
  const viewOf = (arr, n, old) => {
    const v = arr.subarray ? arr.subarray(0, n) : arr;
    if (old && old.$s) v.$s = true;
    return v;
  };
  const makeViews = (s, rt, old) => {
    if (old && old.rt === rt) return old;
    const rv = new Float64Array(rt);
    const v = { rt, t: viewOf(s.t, rt, old && old.t), o: viewOf(s.o, rt, old && old.o), h: viewOf(s.h, rt, old && old.h), l: viewOf(s.l, rt, old && old.l), c: viewOf(s.c, rt, old && old.c), v: viewOf(s.v, rt, old && old.v), rv: viewOf(rv, rt, old && old.rv), sp: viewOf(s.sp, rt, old && old.sp), price: old ? old.price : null };
    return v;
  };

  // ---------------------------------------------------------------- trading
  if (brk) {
    let selPos = null, selOrd = null;
    const posD = (p, prop) => {
      switch (prop) {
        case PPD.POSITION_VOLUME: return p.volume;
        case PPD.POSITION_PRICE_OPEN: return p.priceOpen;
        case PPD.POSITION_SL: return p.sl;
        case PPD.POSITION_TP: return p.tp;
        case PPD.POSITION_PRICE_CURRENT: return p.type === 0 ? st.bid : st.ask;
        case PPD.POSITION_SWAP: return round2(p.swap);
        case PPD.POSITION_PROFIT: return p.closed ? 0 : round2(brk.posProfit(p));
        case PPD.POSITION_COMMISSION: return 0;
        default: setErr(4751); return 0;
      }
    };
    const posI = (p, prop) => {
      switch (prop) {
        case PPI.POSITION_TICKET: return p.ticket;
        case PPI.POSITION_TIME: return p.time;
        case PPI.POSITION_TIME_MSC: return p.msc;
        case PPI.POSITION_TIME_UPDATE: return p.timeUpdate;
        case PPI.POSITION_TIME_UPDATE_MSC: return p.mscUpdate;
        case PPI.POSITION_TYPE: return p.type;
        case PPI.POSITION_MAGIC: return p.magic;
        case PPI.POSITION_IDENTIFIER: return p.identifier;
        case PPI.POSITION_REASON: return p.reason;
        default: setErr(4751); return 0;
      }
    };
    const posS = (p, prop) => (prop === PPS.POSITION_SYMBOL ? p.symbol : prop === PPS.POSITION_COMMENT ? p.comment : '');
    const ordD = (o, prop) => {
      switch (prop) {
        case OPD.ORDER_VOLUME_INITIAL: return o.volumeInitial;
        case OPD.ORDER_VOLUME_CURRENT: return o.volumeCurrent;
        case OPD.ORDER_PRICE_OPEN: return o.priceOpen;
        case OPD.ORDER_SL: return o.sl;
        case OPD.ORDER_TP: return o.tp;
        case OPD.ORDER_PRICE_CURRENT: return o.type % 2 === 0 ? st.ask : st.bid;
        case OPD.ORDER_PRICE_STOPLIMIT: return o.priceStopLimit;
        default: return 0;
      }
    };
    const ordI = (o, prop) => {
      switch (prop) {
        case OPI.ORDER_TICKET: return o.ticket;
        case OPI.ORDER_TIME_SETUP: return o.timeSetup;
        case OPI.ORDER_TYPE: return o.type;
        case OPI.ORDER_STATE: return o.state;
        case OPI.ORDER_TIME_EXPIRATION: return o.timeExpiration;
        case OPI.ORDER_TIME_DONE: return o.timeDone;
        case OPI.ORDER_TIME_SETUP_MSC: return o.mscSetup;
        case OPI.ORDER_TIME_DONE_MSC: return o.mscDone;
        case OPI.ORDER_TYPE_FILLING: return o.typeFilling;
        case OPI.ORDER_TYPE_TIME: return o.typeTime;
        case OPI.ORDER_MAGIC: return o.magic;
        case OPI.ORDER_REASON: return o.reason;
        case OPI.ORDER_POSITION_ID: return o.positionId;
        case OPI.ORDER_POSITION_BY_ID: return o.positionById || 0;
        default: return 0;
      }
    };
    const ordS = (o, prop) => (prop === OPS.ORDER_SYMBOL ? o.symbol : prop === OPS.ORDER_COMMENT ? o.comment : '');
    const dealD = (d, prop) => ({ [DPD.DEAL_VOLUME]: d.volume, [DPD.DEAL_PRICE]: d.price, [DPD.DEAL_COMMISSION]: d.commission, [DPD.DEAL_SWAP]: d.swap, [DPD.DEAL_PROFIT]: d.profit, [DPD.DEAL_FEE]: d.fee, [DPD.DEAL_SL]: d.sl, [DPD.DEAL_TP]: d.tp }[prop] ?? 0);
    const dealI = (d, prop) => ({ [DPI.DEAL_TICKET]: d.ticket, [DPI.DEAL_ORDER]: d.order, [DPI.DEAL_TIME]: d.time, [DPI.DEAL_TIME_MSC]: d.msc, [DPI.DEAL_TYPE]: d.type, [DPI.DEAL_ENTRY]: d.entry, [DPI.DEAL_MAGIC]: d.magic, [DPI.DEAL_REASON]: d.reason, [DPI.DEAL_POSITION_ID]: d.positionId }[prop] ?? 0);
    const dealS = (d, prop) => (prop === DPS.DEAL_SYMBOL ? d.symbol : prop === DPS.DEAL_COMMENT ? d.comment : '');
    const noPos = (box, def) => { setErr(4753); return box ? false : def; };
    const noOrd = (box, def) => { setErr(4754); return box ? false : def; };
    const noDeal = (box, def) => { setErr(4755); return box ? false : def; };
    const sendWrap = (req, res, async) => {
      const ok = brk.send(req, res, { async });
      if (!ok) setErr(4756);
      if (M.afterTrade) M.afterTrade();
      return ok;
    };
    Object.assign(B, {
      OrderSend: (req, res) => sendWrap(req, res, false),
      OrderSendAsync: (req, res) => sendWrap(req, res, true),
      OrderCheck: (req, cr) => {
        const res = newResult();
        const clone = Object.assign(Object.create(Object.getPrototypeOf(brk)), brk);
        // dry-run on a shallow snapshot: validate only
        cr.balance = round2(brk.balance); cr.equity = round2(brk.equity()); cr.profit = round2(brk.floating);
        let ok = true;
        if (req.action === 1 && !req.position) {
          const v = +req.volume;
          if (!brk.checkVolume(v)) { cr.retcode = 10014; ok = false; }
          else if (!brk.stopsValidPos(req.type, +req.sl || 0, +req.tp || 0)) { cr.retcode = 10016; ok = false; }
          else {
            const inc = brk.marginIncrease(req.type, v);
            cr.margin = round2(brk.margin() + inc);
            cr.margin_free = round2(brk.freeMargin() - inc);
            cr.margin_level = cr.margin > 0 ? round2(brk.equity() / cr.margin * 100) : 0;
            if (cr.margin_free < 0) { cr.retcode = 10019; ok = false; }
          }
        } else if (req.action === 5) {
          if (!brk.checkVolume(+req.volume)) { cr.retcode = 10014; ok = false; }
          else if (!brk.priceValidOrder(req.type, +req.price)) { cr.retcode = 10015; ok = false; }
        }
        if (ok) { cr.retcode = 0; cr.comment = 'Done'; if (!cr.margin) { cr.margin = round2(brk.margin()); cr.margin_free = round2(brk.freeMargin()); cr.margin_level = round2(brk.marginLevel()); } }
        else cr.comment = 'Invalid request';
        void res; void clone;
        return ok;
      },
      OrderCalcMargin: (type, sym, vol, price, box) => { if (!M.symOk(sym)) { setErr(4301); return false; } box.v = round2(brk.calcMargin(type, vol, price)); return true; },
      OrderCalcProfit: (type, sym, vol, open, close, box) => { if (!M.symOk(sym)) { setErr(4301); return false; } box.v = round2(brk.profitOf(type % 2 === 0 ? 0 : 1, vol, open, close)); return true; },
      PositionsTotal: () => brk.positions.length,
      PositionGetSymbol: (i) => { const p = brk.positions[i]; if (!p) { setErr(4753); selPos = null; return ''; } selPos = p; return p.symbol; },
      PositionSelect: (sym) => { if (!M.symOk(sym)) { setErr(4301); return false; } const p = brk.positions.find(() => true); if (!p) { setErr(4753); selPos = null; return false; } selPos = p; return true; },
      PositionSelectByTicket: (t) => { const p = brk.positions.find((x) => x.ticket === t); if (!p) { setErr(4753); selPos = null; return false; } selPos = p; return true; },
      PositionGetTicket: (i) => { const p = brk.positions[i]; if (!p) { setErr(4753); selPos = null; return 0; } selPos = p; return p.ticket; },
      PositionGetDouble: (prop, box) => (selPos ? ret(box, posD(selPos, prop)) : noPos(box, 0)),
      PositionGetInteger: (prop, box) => (selPos ? ret(box, posI(selPos, prop)) : noPos(box, 0)),
      PositionGetString: (prop, box) => (selPos ? ret(box, posS(selPos, prop)) : noPos(box, '')),
      OrdersTotal: () => brk.orders.length,
      OrderGetTicket: (i) => { const o = brk.orders[i]; if (!o) { setErr(4754); selOrd = null; return 0; } selOrd = o; return o.ticket; },
      OrderSelect: (t) => { const o = brk.orders.find((x) => x.ticket === t); if (!o) { setErr(4754); selOrd = null; return false; } selOrd = o; return true; },
      OrderGetDouble: (prop, box) => (selOrd ? ret(box, ordD(selOrd, prop)) : noOrd(box, 0)),
      OrderGetInteger: (prop, box) => (selOrd ? ret(box, ordI(selOrd, prop)) : noOrd(box, 0)),
      OrderGetString: (prop, box) => (selOrd ? ret(box, ordS(selOrd, prop)) : noOrd(box, '')),
      HistorySelect: (from, to) => brk.histSelect(from, to),
      HistorySelectByPosition: (id) => brk.histSelectByPosition(id),
      HistoryDealSelect: (t) => { const ok = brk.histDealSelect(t); if (!ok) setErr(4755); return ok; },
      HistoryDealsTotal: () => brk.histDealsTotal(),
      HistoryDealGetTicket: (i) => { const d = brk.histDealAt(i); if (!d) { setErr(4755); return 0; } return d.ticket; },
      HistoryDealGetDouble: (t, prop, box) => { const d = brk.histDealAccessible(t); return d ? ret(box, dealD(d, prop)) : noDeal(box, 0); },
      HistoryDealGetInteger: (t, prop, box) => { const d = brk.histDealAccessible(t); return d ? ret(box, dealI(d, prop)) : noDeal(box, 0); },
      HistoryDealGetString: (t, prop, box) => { const d = brk.histDealAccessible(t); return d ? ret(box, dealS(d, prop)) : noDeal(box, ''); },
      HistoryOrderSelect: (t) => { const ok = brk.histOrderSelect(t); if (!ok) setErr(4754); return ok; },
      HistoryOrdersTotal: () => brk.histOrdersTotal(),
      HistoryOrderGetTicket: (i) => { const o = brk.histOrderAt(i); if (!o) { setErr(4754); return 0; } return o.ticket; },
      HistoryOrderGetDouble: (t, prop, box) => { const o = brk.histOrderAccessible(t); return o ? ret(box, ordD(o, prop)) : noOrd(box, 0); },
      HistoryOrderGetInteger: (t, prop, box) => { const o = brk.histOrderAccessible(t); return o ? ret(box, ordI(o, prop)) : noOrd(box, 0); },
      HistoryOrderGetString: (t, prop, box) => { const o = brk.histOrderAccessible(t); return o ? ret(box, ordS(o, prop)) : noOrd(box, ''); },
    });
  } else {
    const noTrade = () => { setErr(4752); return false; };
    for (const n of ['OrderSend', 'OrderSendAsync', 'OrderCheck', 'OrderCalcMargin', 'OrderCalcProfit', 'PositionSelect', 'PositionSelectByTicket', 'OrderSelect', 'HistorySelect', 'HistorySelectByPosition', 'HistoryDealSelect', 'HistoryOrderSelect']) B[n] = noTrade;
    for (const n of ['PositionsTotal', 'OrdersTotal', 'HistoryDealsTotal', 'HistoryOrdersTotal', 'PositionGetTicket', 'OrderGetTicket', 'HistoryDealGetTicket', 'HistoryOrderGetTicket']) B[n] = () => 0;
    for (const n of ['PositionGetDouble', 'PositionGetInteger', 'OrderGetDouble', 'OrderGetInteger', 'HistoryDealGetDouble', 'HistoryDealGetInteger', 'HistoryOrderGetDouble', 'HistoryOrderGetInteger']) B[n] = () => 0;
    for (const n of ['PositionGetString', 'OrderGetString', 'HistoryDealGetString', 'HistoryOrderGetString', 'PositionGetSymbol']) B[n] = () => '';
  }

  // ---------------------------------------------------------------- chart & objects
  const objs = M.objects;
  const objType = (o) => o.type;
  const pt = (o, i) => { while (o.times.length <= i) { o.times.push(0); o.prices.push(0); } };
  Object.assign(B, {
    ChartID: () => 0,
    ChartRedraw: () => true,
    ChartOpen: () => 0, ChartFirst: () => 0, ChartNext: () => -1, ChartClose: () => true,
    ChartSymbol: () => spec.name,
    ChartPeriod: () => V.period,
    ChartSetInteger: () => true, ChartSetDouble: () => true, ChartSetString: (c, p, v) => { if (p === 300) { self.comment = v; M.comment = v; } return true; },
    ChartGetInteger: (c, prop, sub = 0, box) => {
      let v = 0;
      switch (prop) {
        case CPI.CHART_VISIBLE_BARS: case CPI.CHART_WIDTH_IN_BARS: v = 120; break;
        case CPI.CHART_FIRST_VISIBLE_BAR: v = 119; break;
        case CPI.CHART_WIDTH_IN_PIXELS: v = 1200; break;
        case CPI.CHART_HEIGHT_IN_PIXELS: v = 600; break;
        case CPI.CHART_WINDOWS_TOTAL: v = 1; break;
        case CPI.CHART_COLOR_BACKGROUND: v = 0; break;
        case CPI.CHART_COLOR_FOREGROUND: v = 0xffffff; break;
        case CPI.CHART_SCALE: v = 3; break;
        case CPI.CHART_MODE: v = 1; break;
        case CPI.CHART_SHOW_GRID: case CPI.CHART_SHOW_TRADE_LEVELS: v = 1; break;
        default: v = 0;
      }
      return ret(box, v);
    },
    ChartGetDouble: (c, prop, sub = 0, box) => {
      const s = M.series.get(V.period);
      let v = 0;
      if (prop === CPD.CHART_PRICE_MAX || prop === CPD.CHART_PRICE_MIN) {
        let hi = -Infinity, lo = Infinity;
        for (let i = Math.max(0, s.cur - 119); i <= s.cur; i++) { if (s.h[i] > hi) hi = s.h[i]; if (s.l[i] < lo) lo = s.l[i]; }
        v = prop === CPD.CHART_PRICE_MAX ? hi : lo;
      }
      return ret(box, v);
    },
    ChartGetString: (c, prop, box) => ret(box, prop === 300 ? self.comment : prop === 301 ? (opts.name || '') : ''),
    ChartNavigate: () => true, ChartWindowFind: () => 0,
    ChartTimePriceToXY: () => false, ChartXYToTimePrice: () => false,
    ChartApplyTemplate: () => true, ChartSaveTemplate: () => true, ChartScreenShot: () => true, ChartSetSymbolPeriod: () => true,
    ChartIndicatorAdd: () => true, ChartIndicatorDelete: () => true, ChartIndicatorGet: () => -1, ChartIndicatorsTotal: () => 0, ChartIndicatorName: () => '',
    ObjectCreate: (chart, name, type, win, ...tp) => {
      if (objs.has(name)) { setErr(4200); return false; }
      const o = { name, type, window: win, times: [], prices: [], i: {}, d: {}, s: {}, created: st.time, order: objs.size };
      o.i[OBI.OBJPROP_COLOR] = type === 102 || type === 101 ? 0xffffff : 0xff0000;
      o.i[OBI.OBJPROP_WIDTH] = 1;
      o.i[OBI.OBJPROP_FONTSIZE] = 10;
      o.i[OBI.OBJPROP_ARROWCODE] = 159;
      for (let k = 0; k + 1 < tp.length; k += 2) { o.times.push(tp[k] || 0); o.prices.push(tp[k + 1] || 0); }
      objs.set(name, o);
      M.objVersion = (M.objVersion || 0) + 1;
      return true;
    },
    ObjectDelete: (c, name) => { const ok = objs.delete(name); if (ok) M.objVersion = (M.objVersion || 0) + 1; return ok; },
    ObjectsDeleteAll: (c, a, b, d) => {
      let prefix = '', win = -1, type = -1;
      if (typeof a === 'string') { prefix = a; win = b ?? -1; type = d ?? -1; } else { win = a ?? -1; type = b ?? -1; }
      let n = 0;
      for (const [k, o] of [...objs]) if ((!prefix || k.startsWith(prefix)) && (type < 0 || o.type === type)) { objs.delete(k); n++; }
      if (n) M.objVersion = (M.objVersion || 0) + 1;
      void win;
      return n;
    },
    ObjectFind: (c, name) => (objs.has(name) ? 0 : (setErr(4202), -1)),
    ObjectsTotal: (c, w = -1, type = -1) => { let n = 0; for (const o of objs.values()) if (type < 0 || o.type === type) n++; return n; },
    ObjectName: (c, i, w = -1, type = -1) => { let k = 0; for (const o of objs.values()) { if (type >= 0 && o.type !== type) continue; if (k++ === i) return o.name; } return ''; },
    ObjectMove: (c, name, idx, t, p) => { const o = objs.get(name); if (!o) return false; pt(o, idx); o.times[idx] = t; o.prices[idx] = p; M.objVersion = (M.objVersion || 0) + 1; return true; },
    ObjectSetInteger: (c, name, prop, a, b) => {
      const o = objs.get(name); if (!o) { setErr(4202); return false; }
      if (b === undefined) { if (prop === OBI.OBJPROP_TIME) { pt(o, 0); o.times[0] = a; } else o.i[prop] = a; }
      else { if (prop === OBI.OBJPROP_TIME) { pt(o, a); o.times[a] = b; } else o.i[prop + '_' + a] = b; }
      M.objVersion = (M.objVersion || 0) + 1;
      return true;
    },
    ObjectSetDouble: (c, name, prop, a, b) => {
      const o = objs.get(name); if (!o) { setErr(4202); return false; }
      if (b === undefined) { if (prop === OBD.OBJPROP_PRICE) { pt(o, 0); o.prices[0] = a; } else o.d[prop] = a; }
      else { if (prop === OBD.OBJPROP_PRICE) { pt(o, a); o.prices[a] = b; } else if (prop === OBD.OBJPROP_LEVELVALUE) o.d['lv' + a] = b; else o.d[prop + '_' + a] = b; }
      M.objVersion = (M.objVersion || 0) + 1;
      return true;
    },
    ObjectSetString: (c, name, prop, a, b) => {
      const o = objs.get(name); if (!o) { setErr(4202); return false; }
      if (b === undefined) o.s[prop] = String(a); else o.s[prop + '_' + a] = String(b);
      M.objVersion = (M.objVersion || 0) + 1;
      return true;
    },
    ObjectGetInteger: (c, name, prop, mod = 0, box) => {
      const o = objs.get(name); if (!o) { setErr(4202); return box ? false : 0; }
      let v;
      if (prop === OBI.OBJPROP_TIME) v = o.times[mod] || 0;
      else if (prop === OBI.OBJPROP_TYPE) v = objType(o);
      else if (prop === OBI.OBJPROP_CREATETIME) v = o.created;
      else v = (mod ? o.i[prop + '_' + mod] : o.i[prop]) ?? 0;
      return ret(box, v);
    },
    ObjectGetDouble: (c, name, prop, mod = 0, box) => {
      const o = objs.get(name); if (!o) { setErr(4202); return box ? false : 0; }
      const v = prop === OBD.OBJPROP_PRICE ? o.prices[mod] || 0 : (mod ? o.d[prop + '_' + mod] : o.d[prop]) ?? 0;
      return ret(box, v);
    },
    ObjectGetString: (c, name, prop, mod = 0, box) => {
      const o = objs.get(name); if (!o) { setErr(4202); return box ? false : ''; }
      const v = prop === OBS.OBJPROP_NAME ? o.name : (mod ? o.s[prop + '_' + mod] : o.s[prop]) ?? '';
      return ret(box, v);
    },
    ObjectGetValueByTime: (c, name, t, line = 0) => {
      const o = objs.get(name); if (!o) { setErr(4202); return 0; }
      if (o.type === 1) return o.prices[0];
      if (o.times.length < 2) return o.prices[0] || 0;
      const s = M.series.get(V.period);
      const x = (tt) => { const i = s.indexAt(tt); return i < 0 ? 0 : i + (tt - s.t[i]) / Math.max(1, (TF_MINUTES[V.period] || 1) * 60); };
      const x1 = x(o.times[0]), x2 = x(o.times[1]);
      if (x2 === x1) return o.prices[0];
      return o.prices[0] + (o.prices[1] - o.prices[0]) * (x(t) - x1) / (x2 - x1);
      void line;
    },
    ObjectGetTimeByValue: (c, name, v) => { const o = objs.get(name); if (!o || o.times.length < 2 || o.prices[1] === o.prices[0]) return 0; return Math.round(o.times[0] + (o.times[1] - o.times[0]) * (v - o.prices[0]) / (o.prices[1] - o.prices[0])); },
  });

  // ---------------------------------------------------------------- custom indicator support
  if (kind === 'indicator') {
    const props = compiled.meta.props || {};
    const nBuf = +props.indicator_buffers || 0;
    const nPlot = +props.indicator_plots || 0;
    const ind = {
      buffers: [], bufTypes: [], plots: [], shifts: [], shortName: String(opts.name || '').replace(/\.mq5$/i, ''), digits: null, levels: [], levelColors: [], min: null, max: null,
      window: props.indicator_separate_window ? 'sep' : 'main',
      resize(rt) {
        for (const b of ind.buffers) {
          if (!b) continue;
          const len = b.length;
          if (len < rt) { const empty = b.$empty; for (let i = len; i < rt; i++) b.push(empty); }
          else if (len > rt) b.length = rt;
        }
      },
    };
    for (let i = 0; i < Math.max(nPlot, 1); i++) {
      const k = i + 1;
      const colors = props['indicator_color' + k];
      ind.plots.push({
        type: props['indicator_type' + k] ?? (i < nPlot ? 1 : 0),
        colors: colors === undefined ? [[0xff0000, 0x00ff00, 0x0000ff, 0x00ffff][i % 4]] : Array.isArray(colors) ? colors : [colors],
        style: props['indicator_style' + k] ?? 0, width: props['indicator_width' + k] ?? 1,
        label: props['indicator_label' + k] !== undefined ? String(props['indicator_label' + k]) : 'Plot ' + k,
        arrow: 159, arrowShift: 0, drawBegin: 0, shift: 0, empty: EMPTY, show: true, buffers: [],
      });
    }
    for (let k = 1; k <= 32; k++) { if (props['indicator_level' + k] !== undefined) ind.levels.push(+props['indicator_level' + k]); }
    if (props.indicator_minimum !== undefined) ind.min = +props.indicator_minimum;
    if (props.indicator_maximum !== undefined) ind.max = +props.indicator_maximum;
    if (props.indicator_levelcolor !== undefined) ind.levelColor = props.indicator_levelcolor;
    ind.nBuf = nBuf; ind.nPlot = nPlot;
    // map buffers to plots: each plot consumes N data buffers + color buffer depending on draw type
    const need = (t) => ({ 0: 1, 1: 1, 2: 1, 3: 1, 4: 2, 5: 1, 6: 2, 7: 2, 8: 4, 9: 4, 10: 2, 11: 2, 12: 2, 13: 3, 14: 2, 15: 3, 16: 5, 17: 5 }[t] || 1);
    ind.mapPlots = () => {
      let b = 0;
      for (const p of ind.plots) { const n = need(p.type); p.buffers = []; for (let j = 0; j < n; j++) p.buffers.push(b++); }
    };
    ind.mapPlots();
    self.ind = ind;
    Object.assign(B, {
      SetIndexBuffer: (i, arr, type = 0) => {
        if (i < 0 || i >= Math.max(nBuf, 64)) { setErr(4602); return false; }
        arr.$buf = 1;
        arr.$empty = type === 2 ? 0 : 0;
        ind.buffers[i] = arr;
        ind.bufTypes[i] = type;
        while (ind.shifts.length <= i) ind.shifts.push(0);
        return true;
      },
      IndicatorSetDouble: (prop, a, b) => {
        if (b === undefined) { if (prop === CID.INDICATOR_MINIMUM) ind.min = a; else if (prop === CID.INDICATOR_MAXIMUM) ind.max = a; else if (prop === CID.INDICATOR_LEVELVALUE) ind.levels[0] = a; }
        else if (prop === CID.INDICATOR_LEVELVALUE) ind.levels[a] = b;
        return true;
      },
      IndicatorSetInteger: (prop, a, b) => {
        if (prop === CII.INDICATOR_DIGITS) ind.digits = a;
        else if (prop === CII.INDICATOR_LEVELS) ind.levels.length = a;
        else if (prop === CII.INDICATOR_LEVELCOLOR) ind.levelColor = b === undefined ? a : b;
        return true;
      },
      IndicatorSetString: (prop, a, b) => { if (prop === CIS.INDICATOR_SHORTNAME) ind.shortName = String(b === undefined ? a : b); return true; },
      PlotIndexSetDouble: (pl, prop, v) => { const p = ind.plots[pl]; if (!p) return false; if (prop === 0) p.empty = v; return true; },
      PlotIndexSetInteger: (pl, prop, a, b) => {
        const p = ind.plots[pl]; if (!p) return false;
        switch (prop) {
          case PLI.PLOT_ARROW: p.arrow = a; break;
          case PLI.PLOT_ARROW_SHIFT: p.arrowShift = a; break;
          case PLI.PLOT_DRAW_BEGIN: p.drawBegin = a; break;
          case PLI.PLOT_DRAW_TYPE: p.type = a; ind.mapPlots(); break;
          case PLI.PLOT_SHOW_DATA: p.show = !!a; break;
          case PLI.PLOT_SHIFT: p.shift = a; for (const bi of p.buffers) { while (ind.shifts.length <= bi) ind.shifts.push(0); ind.shifts[bi] = a; } break;
          case PLI.PLOT_LINE_STYLE: p.style = a; break;
          case PLI.PLOT_LINE_WIDTH: p.width = a; break;
          case PLI.PLOT_COLOR_INDEXES: p.colors.length = a; break;
          case PLI.PLOT_LINE_COLOR: if (b === undefined) p.colors[0] = a; else p.colors[a] = b; break;
          default: break;
        }
        return true;
      },
      PlotIndexSetString: (pl, prop, s) => { const p = ind.plots[pl]; if (!p) return false; p.label = s; return true; },
      PlotIndexGetInteger: (pl, prop, mod = 0) => { const p = ind.plots[pl]; if (!p) return 0; return { [PLI.PLOT_DRAW_TYPE]: p.type, [PLI.PLOT_ARROW]: p.arrow, [PLI.PLOT_SHIFT]: p.shift, [PLI.PLOT_DRAW_BEGIN]: p.drawBegin, [PLI.PLOT_LINE_WIDTH]: p.width, [PLI.PLOT_LINE_STYLE]: p.style, [PLI.PLOT_LINE_COLOR]: p.colors[mod] || 0 }[prop] ?? 0; },
    });
  } else {
    for (const n of ['SetIndexBuffer', 'IndicatorSetDouble', 'IndicatorSetInteger', 'IndicatorSetString', 'PlotIndexSetDouble', 'PlotIndexSetInteger', 'PlotIndexSetString']) B[n] = () => false;
    B.PlotIndexGetInteger = () => 0;
  }

  // ---------------------------------------------------------------- instantiate
  R.B = B;
  let ex;
  const mapErr = (e) => {
    if (e instanceof MqlRuntimeError) {
      const p = compiled.meta.posTab[e.P] || null;
      return { msg: e.message, line: p ? p.line : 0, col: p ? p.col : 0, file: p ? p.file : '', kind: 'runtime' };
    }
    // map JS stack line -> source line
    let line = 0, col = 0, file = '';
    const m = /<anonymous>:(\d+):(\d+)/.exec(String(e && e.stack));
    if (m) {
      const gl = +m[1] - 3; // new Function adds 2 header lines (1-based)
      const map = compiled.meta.lineMap;
      for (let k = Math.min(gl, map.length - 1); k >= 0; k--) { if (map[k] >= 0) { const p = compiled.meta.posTab[map[k]]; line = p.line; col = p.col; file = p.file; break; } }
    }
    let msg = String(e && e.message || e);
    if (/Cannot read properties of null|Cannot set properties of null|null is not an object|undefined is not an object|Cannot read properties of undefined/.test(msg)) msg = 'invalid pointer access';
    else if (e instanceof RangeError && /call stack/.test(msg)) msg = 'stack overflow';
    return { msg, line, col, file, kind: 'runtime' };
  };
  self.mapErr = mapErr;
  self.call = (fn, ...args) => {
    const f = ex && ex[fn];
    if (!f) return undefined;
    return f(...args);
  };
  self.has = (fn) => !!(ex && ex[fn]);
  self.init = () => {
    ex = new Function('$R', compiled.code)(R);
    self.ex = ex;
    ex.$ginit();
    let r = 0;
    if (ex.OnInit) { const x = ex.OnInit(); r = typeof x === 'number' ? x : 0; }
    return r;
  };
  self.deinit = (reason) => { if (ex && ex.OnDeinit) ex.OnDeinit(reason); if (ex) ex.$gdeinit(); };
  self.B = B;
  return self;
}

export { timeToString };
