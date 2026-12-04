// Strategy tester: replays M1 history as ticks (MT5 modelling modes) through an expert advisor.
import { SeriesSet, bucketStart } from './series.js';
import { Broker, TT } from './broker.js';
import { Market, createProgram, newTransaction, newRequest, newResult } from './runtime.js';
import { buildReport, statValue } from './report.js';
import { timeToString } from '../mql/runtime-core.js';

export const DEFAULT_SPEC = { name: 'XAUUSD', description: 'Gold vs US Dollar', base: 'XAU', digits: 2, point: 0.01, contract: 100, volMin: 0.01, volMax: 200, volStep: 0.01, stopsLevel: 0, freezeLevel: 0, swapLong: 0, swapShort: 0, swapMode: 'points', swap3day: 3 };
export const DEFAULT_ACCOUNT = { deposit: 10000, currency: 'USD', leverage: 2000, stopOut: 0, marginCall: 60, hedgedMargin: 0, commission: 0, hedging: true, limitOrders: 0, limitPositions: 0, logTrades: true };

/** Build the base (server-time seconds) arrays from bar data {t(ms), o,h,l,c,v, sp?}. */
export function makeBase(bars, serverOffsetMin = 0, upto = Infinity) {
  let n = bars.length;
  const off = serverOffsetMin * 60;
  // cut at upto (server seconds)
  if (upto < Infinity) { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; if (bars.t[m] / 1000 + off <= upto) lo = m + 1; else hi = m; } n = lo; }
  const t = new Float64Array(n);
  for (let i = 0; i < n; i++) t[i] = Math.round(bars.t[i] / 1000) + off;
  const sub = (a) => (a ? (a.subarray ? a.subarray(0, n) : a.slice(0, n)) : null);
  const v = new Float64Array(n);
  const src = bars.tv || bars.v;
  const scale = bars.tv ? 1 : (bars.volScale || 1);
  for (let i = 0; i < n; i++) v[i] = Math.max(1, Math.round(src[i] * scale));
  return { t, o: sub(bars.o), h: sub(bars.h), l: sub(bars.l), c: sub(bars.c), v, sp: bars.sp ? Int32Array.from(sub(bars.sp)) : null, n, realVolume: !!bars.tv };
}

/**
 * cfg: { program (compiled), base, spec, account, period, from, to (server seconds), model: 'every'|'ohlc'|'open',
 *        spreadMode: 'fixed'|'data', spread (points), inputs, visual, optimization, loadIndicator, everyCap, journalMax, serverOffset }
 */
export function createTester(cfg) {
  const spec = { ...DEFAULT_SPEC, ...(cfg.spec || {}) };
  const account = { ...DEFAULT_ACCOUNT, ...(cfg.account || {}) };
  const base = cfg.base;
  const journalArr = [];
  let journalDropped = 0;
  const jmax = cfg.journalMax || 20000;
  const st = { serial: 0, bi: 0, po: 0, ph: 0, pl: 0, pc: 0, pv: 0, bid: 0, ask: 0, time: 0, msc: 0 };
  const journal = (msg, kind = 'print') => {
    if (journalArr.length >= jmax) { journalDropped++; return; }
    journalArr.push({ t: st.time, msg, kind });
  };
  const broker = new Broker(spec, account, journal);
  const series = new SeriesSet(base, base.n);
  const objects = new Map();
  const market = new Market({ series, spec, broker, st, period: cfg.period || 1, journal, objects, flags: { tester: true, visual: !!cfg.visual, optimization: !!cfg.optimization }, account, serverOffset: cfg.serverOffset || 0, loadIndicator: cfg.loadIndicator, comment: '' });
  // locate test range
  const findIdx = (t) => { let lo = 0, hi = base.n; while (lo < hi) { const m = (lo + hi) >> 1; if (base.t[m] < t) lo = m + 1; else hi = m; } return lo; };
  const b0 = findIdx(cfg.from);
  let bEnd = findIdx(cfg.to + 1) - 1;
  if (bEnd >= base.n) bEnd = base.n - 1;
  const model = cfg.model || 'ohlc';
  const fixedSpread = cfg.spread ?? 20;
  const useDataSpread = cfg.spreadMode === 'data' && base.sp;
  const cap = cfg.everyCap || 60;
  const point = spec.point;
  const pd = Math.pow(10, spec.digits);
  const norm = (p) => Math.round(p * pd) / pd;

  const T = {
    journal: journalArr, broker, market, objects, spec, account, st, base, b0, bEnd, model,
    done: false, error: null, initFailed: false, ticks: 0, bars: 0, curve: [], startTime: 0,
    track: { eqPeak: account.deposit, eqDDmax: 0, eqDDmaxPct: 0, eqDDrelPct: 0, eqDDrelMoney: 0, eqMin: account.deposit, maxLoad: 0 },
    report: null, onTester: 0,
  };
  if (b0 > bEnd || b0 >= base.n) { T.done = true; T.error = { msg: 'no data in the selected date range' }; return T; }

  const ea = createProgram(cfg.program, market, { kind: 'expert', inputs: cfg.inputs || {}, name: cfg.name || cfg.program.meta.name, period: market.period });
  T.ea = ea;
  const hasTT = () => ea.has('OnTradeTransaction');
  const hasTrade = () => ea.has('OnTrade');
  const wantTicks = /\$CopyTicks/.test(cfg.program.code);
  // tick ring for CopyTicks
  const TR = 4096; const rt = new Float64Array(TR), rb = new Float64Array(TR), ra = new Float64Array(TR); let rpos = 0, rcount = 0;
  if (wantTicks) {
    Object.defineProperty(market, 'ticks', { get() { const out = []; for (let k = rcount; k > 0; k--) { const j = (rpos - k + TR * 2) % TR; out.push({ time: Math.floor(rt[j] / 1000), bid: rb[j], ask: ra[j], last: 0, volume: 0, time_msc: rt[j], flags: 6, volume_real: 0 }); } return out; } });
  }

  const deliver = () => {
    const ev = broker.events;
    if (!ev.length) return;
    broker.events = [];
    if (!hasTT() && !hasTrade()) return;
    let any = false;
    if (hasTT()) {
      for (const e of ev) {
        const tr = newTransaction();
        let rq = newRequest(), rs = newResult();
        tr.symbol = spec.name; tr.type = e.type;
        if (e.type === TT.DEAL_ADD) {
          const d = e.deal;
          tr.deal = d.ticket; tr.order = d.order; tr.deal_type = d.type; tr.price = d.price; tr.volume = d.volume; tr.position = d.positionId; tr.price_sl = d.sl; tr.price_tp = d.tp;
        } else if (e.type === TT.ORDER_ADD || e.type === TT.ORDER_UPDATE || e.type === TT.ORDER_DELETE) {
          const o = e.order;
          tr.order = o.ticket; tr.order_type = o.type; tr.order_state = o.state; tr.price = o.priceOpen; tr.price_trigger = o.priceStopLimit; tr.price_sl = o.sl; tr.price_tp = o.tp; tr.volume = o.volumeCurrent; tr.time_type = o.typeTime; tr.time_expiration = o.timeExpiration; tr.position = o.positionId;
        } else if (e.type === TT.POSITION) {
          const p = e.position; tr.position = p.ticket; tr.price_sl = p.sl; tr.price_tp = p.tp; tr.volume = p.volume; tr.price = p.priceOpen;
        } else if (e.type === TT.REQUEST) {
          rq = Object.assign(newRequest(), e.req); rs = Object.assign(newResult(), e.res);
        }
        if (e.type !== TT.REQUEST) any = true;
        ea.call('OnTradeTransaction', tr, rq, rs);
        if (broker.events.length) { /* nested trades from the handler are delivered next round */ }
      }
    } else any = ev.some((e) => e.type !== TT.REQUEST);
    if (any && hasTrade()) ea.call('OnTrade');
    if (broker.events.length) deliver();
  };

  const trackEquity = () => {
    const eq = broker.equity();
    const tk = T.track;
    if (eq > tk.eqPeak) tk.eqPeak = eq;
    const dd = tk.eqPeak - eq;
    if (dd > tk.eqDDmax) { tk.eqDDmax = dd; tk.eqDDmaxPct = tk.eqPeak > 0 ? dd / tk.eqPeak * 100 : 0; }
    const pct = tk.eqPeak > 0 ? dd / tk.eqPeak * 100 : 0;
    if (pct > tk.eqDDrelPct) { tk.eqDDrelPct = pct; tk.eqDDrelMoney = dd; }
    if (eq < tk.eqMin) tk.eqMin = eq;
    return eq;
  };
  // equity curve sampling
  let sampleNext = 0, bucketMin = Infinity, bucketMax = -Infinity;
  const sampleSec = Math.max(60, Math.floor((base.t[bEnd] - base.t[b0]) / 4000 / 60) * 60);
  const sample = (force) => {
    const eq = broker.equity();
    if (eq < bucketMin) bucketMin = eq;
    if (eq > bucketMax) bucketMax = eq;
    if (force || st.time >= sampleNext) {
      const m = broker.margin();
      T.curve.push({ t: st.time, b: broker.balance, e: eq, lo: bucketMin, hi: bucketMax, load: eq > 0 ? m / eq * 100 : 0 });
      bucketMin = Infinity; bucketMax = -Infinity;
      sampleNext = Math.floor(st.time / sampleSec) * sampleSec + sampleSec;
    }
  };
  broker.onDeal = () => { T.newDeals = (T.newDeals || 0) + 1; };

  let timer = () => ea.timer;
  const runTimers = (t) => {
    const tm = timer();
    if (!tm) return;
    if (tm.next > t) return;
    if ((t - tm.next) / tm.interval > 1000) tm.next = t - ((t - tm.next) % tm.interval);
    let guard = 0;
    while (ea.timer && ea.timer.next <= t && guard++ < 2000) {
      const save = st.time;
      st.time = Math.floor(ea.timer.next); st.msc = Math.round(ea.timer.next * 1000);
      broker.time = st.time;
      ea.timer.next += ea.timer.interval;
      ea.call('OnTimer');
      deliver();
      st.time = save;
    }
  };

  // ------------------------------------------------------------------ init
  try {
    st.bi = b0; st.serial = 1;
    const sp0 = useDataSpread && base.sp[b0] > 0 ? base.sp[b0] : fixedSpread;
    st.bid = base.o[b0]; st.ask = norm(st.bid + sp0 * point); st.time = base.t[b0]; st.msc = st.time * 1000;
    st.po = st.ph = st.pl = st.pc = base.o[b0]; st.pv = 0;
    broker.bid = st.bid; broker.ask = st.ask; broker.time = st.time; broker.msc = st.msc;
    series.beginLive(st);
    // indicators requested in OnInit see history up to the first test bar
    const r = ea.init();
    if (r !== 0) {
      T.initFailed = true; T.done = true;
      journal(`OnInit returned ${r === 1 ? 'INIT_FAILED' : r === 2 ? 'INIT_PARAMETERS_INCORRECT' : r}; testing stopped`, 'error');
      T.error = { msg: 'initialization failed (OnInit returned ' + r + ')' };
      return T;
    }
    deliver();
  } catch (e) {
    T.done = true; T.error = ea.mapErr ? ea.mapErr(e) : { msg: String(e) };
    journal('critical error in OnInit: ' + T.error.msg + (T.error.line ? ` (${T.error.file} ${T.error.line}:${T.error.col})` : ''), 'error');
    return T;
  }
  T.startTime = st.time;

  // ------------------------------------------------------------------ tick generation
  const tickP = new Float64Array(256), tickT = new Float64Array(256);
  function genTicks(b) {
    const o = base.o[b], h = base.h[b], l = base.l[b], c = base.c[b];
    const t0 = base.t[b];
    const bull = c > o || (c === o && o - l <= h - o);
    const e1 = bull ? l : h, e2 = bull ? h : l;
    let n = 0;
    const push = (p, t) => { if (n && tickP[n - 1] === p) return; tickP[n] = p; tickT[n] = t; n++; };
    if (model === 'every') {
      let cnt = base.realVolume ? Math.min(cap, Math.max(1, base.v[b])) : Math.min(cap, Math.max(4, Math.round((h - l) / point / 3) + 4));
      if (cnt > 250) cnt = 250;
      const seg = [Math.abs(e1 - o), Math.abs(e2 - e1), Math.abs(c - e2)];
      const tot = seg[0] + seg[1] + seg[2];
      push(o, t0);
      if (tot > 0 && cnt > 1) {
        const pts = [o, e1, e2, c];
        const counts = seg.map((x) => (x > 0 ? Math.max(1, Math.round((cnt - 1) * x / tot)) : 0));
        const total = counts[0] + counts[1] + counts[2];
        let k = 1;
        for (let si = 0; si < 3; si++) {
          const a = pts[si], z = pts[si + 1], m = counts[si];
          for (let j = 1; j <= m; j++) { push(j === m ? z : norm(a + (z - a) * j / m), t0 + Math.floor(k * 59 / total)); k++; }
        }
      }
    } else {
      push(o, t0);
      push(e1, t0 + 20);
      push(e2, t0 + 40);
      push(c, t0 + 59);
    }
    return n;
  }

  let b = b0;
  let lastClose = b0 > 0 ? base.c[b0 - 1] : base.o[b0];
  const tfPeriodStart = (bi) => bucketStart(base.t[bi], market.period);
  const doTick = (bid, time, gap, callTick) => {
    const sp = useDataSpread && base.sp[st.bi] > 0 ? base.sp[st.bi] : fixedSpread;
    st.bid = bid; st.ask = norm(bid + sp * point); st.time = time; st.msc = time * 1000; st.serial++;
    if (bid > st.ph) st.ph = bid;
    if (bid < st.pl) st.pl = bid;
    st.pc = bid;
    T.ticks++;
    if (wantTicks) { rt[rpos] = st.msc; rb[rpos] = st.bid; ra[rpos] = st.ask; rpos = (rpos + 1) % TR; if (rcount < TR) rcount++; }
    runTimers(time);
    broker.tick(st.bid, st.ask, time, st.msc, gap);
    deliver();
    if (callTick) { ea.call('OnTick'); deliver(); }
    trackEquity();
    sample(false);
  };

  /** process up to maxBars M1 bars; returns true when finished */
  T.step = (maxBars = 2000) => {
    if (T.done) return true;
    try {
      let k = 0;
      while (b <= bEnd && k < maxBars) {
        if (ea.removed) break;
        st.bi = b;
        st.po = base.o[b]; st.ph = base.o[b]; st.pl = base.o[b]; st.pc = base.o[b]; st.pv = 0;
        if (model === 'open') {
          const isOpen = b === b0 || tfPeriodStart(b) !== tfPeriodStart(b - 1);
          const gap = true;
          if (isOpen) doTick(base.o[b], base.t[b], gap, true);
          else { st.serial++; } // keep series in sync (bar-level)
          // intrabar virtual ticks: check stops without calling OnTick
          const o = base.o[b], h = base.h[b], l = base.l[b], c = base.c[b];
          const bull = c > o || (c === o && o - l <= h - o);
          const path = bull ? [l, h, c] : [h, l, c];
          for (const p of path) {
            st.bid = p; st.ask = norm(p + fixedSpread * point);
            if (p > st.ph) st.ph = p; if (p < st.pl) st.pl = p; st.pc = p; st.serial++;
            broker.tick(st.bid, st.ask, base.t[b] + 30, (base.t[b] + 30) * 1000, false);
            deliver();
            trackEquity();
          }
          sample(false);
        } else {
          const n = genTicks(b);
          const vol = base.v[b];
          for (let i = 0; i < n; i++) {
            st.pv = Math.round(vol * (i + 1) / n);
            const gap = i === 0 && Math.abs(tickP[0] - lastClose) >= point * 0.5;
            doTick(tickP[i], tickT[i], gap, true);
            if (ea.removed) break;
          }
        }
        lastClose = base.c[b];
        T.bars++;
        b++; k++;
      }
      T.progress = (b - b0) / Math.max(1, bEnd - b0 + 1);
      if (b > bEnd || ea.removed) { T.finish(); return true; }
      return false;
    } catch (e) {
      T.error = ea.mapErr(e);
      journal(`critical runtime error: ${T.error.msg}${T.error.line ? ` in '${T.error.file}' (${T.error.line},${T.error.col})` : ''}`, 'error');
      T.finish(true);
      return true;
    }
  };

  T.finish = (failed = false) => {
    if (T.done) return;
    T.done = true;
    if (ea.removed) journal('ExpertRemove() called — testing stopped by the expert', 'warn');
    sample(true);
    // close everything at the last price (as MT5 does at the end of testing)
    if (broker.positions.length) journal(`${broker.positions.length} open position(s) closed at the end of test`, 'warn');
    broker.closeAll('end of test');
    broker.events = [];
    trackEquity();
    sample(true);
    const extra = { minMarginLevel: broker.stats.minMarginLevel, maxPositions: broker.stats.maxPositions, maxOrders: broker.stats.maxOrders, maxLots: broker.stats.maxLots, stopOuts: broker.stats.stopOuts, marginCalls: broker.stats.marginCalls, ticks: T.ticks, bars: T.bars, from: T.startTime, to: st.time };
    let rep = buildReport(broker.deals, account.deposit, T.track, extra);
    market.statistics = (id) => statValue(rep, id);
    if (!failed) {
      try {
        if (ea.has('OnTester')) { const v = ea.call('OnTester'); rep.onTester = typeof v === 'number' ? v : 0; }
        ea.deinit(ea.removed ? 0 : 1);
      } catch (e) {
        const er = ea.mapErr(e);
        journal(`runtime error in OnTester/OnDeinit: ${er.msg} (${er.line}:${er.col})`, 'error');
      }
    }
    T.report = rep;
    journal(`final balance ${broker.balance.toFixed(2)} ${account.currency}`, 'info');
    if (journalDropped) journalArr.push({ t: st.time, msg: `... ${journalDropped} more journal lines were not stored`, kind: 'warn' });
  };

  T.snapshot = () => ({
    time: st.time, bid: st.bid, ask: st.ask, bi: b, progress: (b - b0) / Math.max(1, bEnd - b0 + 1),
    balance: broker.balance, equity: broker.equity(), margin: broker.margin(),
    positions: broker.positions.map((p) => ({ ticket: p.ticket, type: p.type, volume: p.volume, price: p.priceOpen, sl: p.sl, tp: p.tp, profit: broker.posProfit(p), time: p.time })),
    orders: broker.orders.map((o) => ({ ticket: o.ticket, type: o.type, volume: o.volumeCurrent, price: o.priceOpen, sl: o.sl, tp: o.tp })),
    comment: market.comment,
  });
  T.fmtTime = (t) => timeToString(t, 7);
  return T;
}

/** run a full test synchronously (used by workers and unit tests) */
export function runTest(cfg, onProgress) {
  const T = createTester(cfg);
  let last = 0;
  while (!T.done) {
    T.step(5000);
    if (onProgress) { const now = Date.now(); if (now - last > 200) { last = now; onProgress(T.progress || 0, T); } }
  }
  return T;
}
