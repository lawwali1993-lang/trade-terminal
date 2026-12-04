// Strategy tester worker: runs backtests off the UI thread.
import { createTester, makeBase } from '../engine/tester.js';
import { bucketStart } from '../engine/series.js';

const datasets = new Map(); // key -> {bars, serverOffset}
let vis = null; // visual-mode tester

const norm = (n) => String(n || '').replace(/\.(mq5|ex5)$/i, '').split(/[\\/]/).pop().toLowerCase();

function buildTester(cfg, dataKey) {
  const ds = datasets.get(dataKey);
  if (!ds) throw new Error('data not loaded');
  const base = makeBase(ds.bars, ds.serverOffset, cfg.to);
  const lib = cfg.indicators || {};
  const libMap = new Map(Object.entries(lib).map(([k, v]) => [norm(k), v]));
  return createTester({ ...cfg, base, serverOffset: ds.serverOffset, loadIndicator: (name) => libMap.get(norm(name)) || null });
}

function handlesOf(T) {
  const out = [];
  for (const h of T.market.handles.values()) {
    if (h.kind === 'custom') out.push({ kind: 'custom', name: h.name, tf: h.tf, params: h.params || [] });
    else out.push({ kind: h.kind, tf: h.tf, params: h.params });
  }
  return out;
}
function objectsOf(T) {
  return [...T.objects.values()].map((o) => ({ name: o.name, type: o.type, times: o.times, prices: o.prices, i: o.i, d: o.d, s: o.s, window: o.window }));
}
function compactDeals(T) {
  return T.broker.deals.map((d) => ({ ticket: d.ticket, order: d.order, time: d.time, type: d.type, entry: d.entry, volume: d.volume, price: d.price, profit: d.profit, swap: d.swap, commission: d.commission, positionId: d.positionId, magic: d.magic, reason: d.reason, comment: d.comment, sl: d.sl, tp: d.tp, openPrice: d.openPrice, openTime: d.openTime, posType: d.posType }));
}
function compactOrders(T) {
  return T.broker.hOrders.map((o) => ({ ticket: o.ticket, type: o.type, state: o.state, timeSetup: o.timeSetup, timeDone: o.timeDone, volume: o.volumeInitial, price: o.priceOpen, sl: o.sl, tp: o.tp, comment: o.comment, positionId: o.positionId }));
}
function fullResult(T, light) {
  const res = { report: T.report, error: T.error, initFailed: T.initFailed, ticks: T.ticks, bars: T.bars, comment: T.market.comment };
  if (light) return res;
  res.deals = compactDeals(T);
  res.orders = compactOrders(T);
  res.curve = T.curve;
  res.journal = T.journal;
  res.objects = objectsOf(T);
  res.handles = handlesOf(T);
  return res;
}

self.onmessage = (ev) => {
  const m = ev.data;
  try {
    if (m.type === 'data') {
      datasets.set(m.key, { bars: m.bars, serverOffset: m.serverOffset || 0 });
      self.postMessage({ type: 'dataok', key: m.key });
      return;
    }
    if (m.type === 'has') { self.postMessage({ type: 'has', key: m.key, ok: datasets.has(m.key) }); return; }
    if (m.type === 'run') {
      const t0 = Date.now();
      const T = buildTester(m.cfg, m.dataKey);
      let last = 0;
      while (!T.done) {
        T.step(m.cfg.light ? 20000 : 3000);
        const now = Date.now();
        if (!m.cfg.light && now - last > 150) {
          last = now;
          const jt = T.journal.slice(-6).map((j) => [j.t, j.msg, j.kind]);
          self.postMessage({ type: 'progress', id: m.id, p: T.progress || 0, time: T.st.time, balance: T.broker.balance, equity: T.broker.equity(), deals: T.broker.deals.length - 1, ticks: T.ticks, journal: jt, curve: T.curve.length > 400 ? T.curve.filter((_, i) => i % Math.ceil(T.curve.length / 400) === 0) : T.curve });
        }
      }
      const res = fullResult(T, m.cfg.light);
      res.elapsed = Date.now() - t0;
      self.postMessage({ type: 'done', id: m.id, result: res, inputs: m.cfg.inputs });
      return;
    }
    if (m.type === 'vstart') {
      vis = buildTester({ ...m.cfg, visual: true }, m.dataKey);
      vis.objVer = -1;
      vis.$t0 = Date.now();
      vis.dealsSent = 1;
      vis.period = m.cfg.period;
      self.postMessage({ type: 'vstate', id: m.id, ...visState(), handles: handlesOf(vis) });
      return;
    }
    if (m.type === 'vstep') {
      if (!vis) return;
      if (!vis.done) vis.step(m.bars || 1);
      const st = visState();
      if (vis.done) { st.result = fullResult(vis, false); st.result.elapsed = Date.now() - vis.$t0; }
      self.postMessage({ type: 'vstate', id: m.id, ...st, handles: m.wantHandles ? handlesOf(vis) : undefined });
      return;
    }
    if (m.type === 'vstop') {
      if (vis && !vis.done) vis.finish();
      const st = visState();
      st.result = vis ? fullResult(vis, false) : null;
      if (st.result) st.result.elapsed = Date.now() - vis.$t0;
      self.postMessage({ type: 'vstate', id: m.id, ...st });
      vis = null;
      return;
    }
  } catch (e) {
    self.postMessage({ type: 'error', id: m.id, error: { msg: String(e && e.message || e), stack: String(e && e.stack || '') } });
  }
};

function visState() {
  const T = vis;
  if (!T) return { done: true };
  const snap = T.snapshot();
  const deals = T.broker.deals.slice(T.dealsSent).map((d) => ({ ticket: d.ticket, time: d.time, type: d.type, entry: d.entry, volume: d.volume, price: d.price, profit: d.profit, swap: d.swap, commission: d.commission, positionId: d.positionId, openPrice: d.openPrice, openTime: d.openTime, posType: d.posType, comment: d.comment }));
  T.dealsSent = T.broker.deals.length;
  let objects;
  if (T.market.objVersion !== T.objVer) { T.objVer = T.market.objVersion; objects = objectsOf(T); }
  // forming bar of the chart timeframe
  const s = T.market.series.get(T.period);
  if (s.live) s.sync(T.st);
  const k = s.cur;
  const bar = k >= 0 ? { t: s.t[k], o: s.o[k], h: s.h[k], l: s.l[k], c: s.c[k], k, start: bucketStart(T.st.time, T.period) } : null;
  return { snap, deals, objects, bar, done: T.done, error: T.error, journal: T.journal.slice(-8).map((j) => [j.t, j.msg, j.kind]) };
}
