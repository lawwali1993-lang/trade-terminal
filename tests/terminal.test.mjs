// Terminal engine: replay market ticks + training account (MT5 trade rules, multi-symbol money).
import { check } from './helpers.mjs';
import { loadGold, D } from './data-helper.mjs';
import { makeBase } from '../www/js/engine/tester.js';
import { ReplayMarket } from '../www/js/term/replay.js';
import { Account, ACT, OT, RS, DE } from '../www/js/term/account.js';
import { makeSpec } from '../www/js/term/symbols.js';

const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

// ---------------------------------------------------------------- synthetic market
function synth(n, t0, start, fn) {
  const t = new Float64Array(n), o = new Float64Array(n), h = new Float64Array(n), l = new Float64Array(n), c = new Float64Array(n), v = new Float64Array(n);
  let p = start;
  for (let i = 0; i < n; i++) {
    const [oo, hh, ll, cc] = fn(i, p);
    t[i] = t0 + i * 60; o[i] = oo; h[i] = hh; l[i] = ll; c[i] = cc; v[i] = 30; p = cc;
  }
  return { t, o, h, l, c, v, sp: null, n };
}
const T0 = D('2025-03-03 10:00'); // Monday
const gold = synth(600, T0, 2900, (i, p) => [p, p + 1.5, p - 1.0, p + 0.2]);
const goldSpec = makeSpec('XAUUSD', {}, { spread: 200 }); // 3 digits: 200 points = $0.20

function setup(opts = {}, bases = { XAUUSD: [gold, goldSpec] }) {
  const log = [];
  let acc;
  const mk = new ReplayMarket({ tick: (f, first) => acc && acc.tick(f.name, first), focus: () => ['XAUUSD'] });
  for (const [k, [b, s]] of Object.entries(bases)) mk.add(k, b, s);
  mk.seek(T0 * 1000);
  acc = new Account({ deposit: 10000, leverage: 2000, ...opts }, mk, { journal: (m) => log.push(m) });
  acc.start(T0);
  return { mk, acc, log, run: (sec) => { mk.runUntil(mk.clock + sec * 1000); acc.afterTicks(mk.clock / 1000); } };
}

{
  const { mk } = setup();
  const f = mk.feed('XAUUSD');
  check('seek positions at the first bar open', near(f.q.bid, 2900) && near(f.q.ask, 2900.2), f.q);
  // ticks of one bar follow open -> low -> high -> close (bullish) and stay inside the bar
  const seen = [];
  let prevBi = f.bi;
  while (f.bi === prevBi || seen.length === 0) { const t = f.nextTime(); mk.runUntil(t); seen.push(f.q.bid); if (f.bi !== prevBi) break; }
  const bar0 = seen.slice(0, -1);
  check('all ticks inside high/low', bar0.every((x) => x <= 2901.5 + 1e-9 && x >= 2899 - 1e-9), bar0);
  const iL = bar0.indexOf(Math.min(...bar0)), iH = bar0.indexOf(Math.max(...bar0));
  check('bullish bar visits low before high', iL < iH && near(Math.min(...bar0), 2899) && near(Math.max(...bar0), 2901.5), { iL, iH });
  check('bar closes at close price', near(bar0[bar0.length - 1], 2900.2), bar0[bar0.length - 1]);
  check('next bar opens at its open', near(seen[seen.length - 1], 2900.2));
}

{
  // gold P/L: 0.10 lot, 100 oz contract: $1 move = $10
  const { acc, mk, run } = setup();
  const q = mk.quote('XAUUSD');
  const r = acc.send({ action: ACT.DEAL, symbol: 'XAUUSD', type: OT.BUY, volume: 0.1 });
  check('market buy executed at ask', r.ok && near(r.price, q.ask), r);
  const p = acc.positions[0];
  check('margin = lots*100*price/leverage', near(acc.margin(), 0.1 * 100 * q.ask / 2000, 1e-6), acc.margin());
  check('floating P/L right after open = -spread', near(acc.updateFloating(), -0.1 * 100 * 0.2, 0.01), acc.floating);
  run(60);
  const exp = (q.bid - p.priceOpen) * 0.1 * 100;
  check('profit follows bid', near(acc.updateFloating(), Math.round(exp * 100) / 100, 0.011), [acc.floating, exp]);
  const bal = acc.balance;
  const res = acc.closeTicket(p.ticket);
  check('close realises the profit into balance', res.ok && near(acc.balance, bal + Math.round(exp * 100) / 100, 0.011) && acc.positions.length === 0, [acc.balance, bal, exp]);
  const cp = acc.closedPositions();
  check('closed position in history', cp.length === 1 && cp[0].volume === 0.1 && cp[0].type === 0, cp);
}

{
  // SL / TP triggering inside the bar and pending orders
  const { acc, mk, run, log } = setup();
  const q = mk.quote('XAUUSD');
  const r1 = acc.send({ action: ACT.DEAL, symbol: 'XAUUSD', type: OT.SELL, volume: 0.01, sl: q.ask + 0.8, tp: 0 });
  check('sell with SL accepted', r1.ok, r1);
  const bad = acc.send({ action: ACT.DEAL, symbol: 'XAUUSD', type: OT.BUY, volume: 0.01, sl: q.bid + 1 });
  check('buy with SL above bid rejected (Invalid stops)', !bad.ok && bad.retcode === 10016, bad);
  const lim = acc.send({ action: ACT.PENDING, symbol: 'XAUUSD', type: OT.BUY_LIMIT, volume: 0.02, price: q.ask - 0.5 });
  check('buy limit placed', lim.ok && acc.orders.length === 1, lim);
  const wrong = acc.send({ action: ACT.PENDING, symbol: 'XAUUSD', type: OT.BUY_LIMIT, volume: 0.02, price: q.ask + 5 });
  check('buy limit above ask rejected (Invalid price)', !wrong.ok && wrong.retcode === 10015, wrong);
  run(120);
  const sl = acc.deals.find((d) => d.reason === RS.SL);
  check('stop loss closed the sell at the SL price', sl && near(sl.price, r1.price + 0.2 + 0.8, 1e-6), sl);
  check('buy limit filled', acc.orders.length === 0 && acc.positions.some((p) => p.type === 0 && p.volume === 0.02), acc.positions);
  check('journal has the MT5 style lines', log.some((l) => /stop loss triggered/.test(l)) && log.some((l) => /order #\d+ buy limit 0\.02 XAUUSD at .* triggered/.test(l)), log.slice(-6));
}

{
  // stop out: leverage 100, 1000 USD, stop out 50%
  const crash = synth(300, T0, 3000, (i, p) => [p, p + 0.1, p - 3, p - 3]);
  const { acc, run } = setup({ deposit: 1000, leverage: 100, stopOut: 50, marginCall: 80 }, { XAUUSD: [crash, goldSpec] });
  acc.send({ action: ACT.DEAL, symbol: 'XAUUSD', type: OT.BUY, volume: 0.3 });
  run(60 * 60);
  check('stop out closed the position', acc.positions.length === 0 && acc.stats.stopOuts >= 1 && acc.deals.some((d) => d.reason === RS.SO), acc.stats);
  check('margin call raised before stop out', acc.stats.marginCalls >= 1);
  check('balance not negative', acc.balance > 0, acc.balance);
}

{
  // hedging margin (Exness: hedged volume needs no margin), netting merge, close by
  const { acc, mk } = setup();
  const q = mk.quote('XAUUSD');
  acc.send({ action: ACT.DEAL, symbol: 'XAUUSD', type: OT.BUY, volume: 0.05 });
  acc.send({ action: ACT.DEAL, symbol: 'XAUUSD', type: OT.SELL, volume: 0.03 });
  check('hedged margin = uncovered 0.02 lots', near(acc.margin(), 0.02 * 100 * q.ask / 2000, 1e-6), acc.margin());
  const [a, b] = acc.positions;
  const cb = acc.send({ action: ACT.CLOSE_BY, position: a.ticket, position_by: b.ticket });
  check('close by leaves 0.02 buy', cb.ok && acc.positions.length === 1 && near(acc.positions[0].volume, 0.02), acc.positions);
  check('close by deals are OUT_BY', acc.deals.filter((d) => d.entry === DE.OUT_BY).length === 2);
  const n = setup({ hedging: false });
  n.acc.send({ action: ACT.DEAL, symbol: 'XAUUSD', type: OT.BUY, volume: 0.05 });
  n.acc.send({ action: ACT.DEAL, symbol: 'XAUUSD', type: OT.BUY, volume: 0.05 });
  check('netting merges same direction', n.acc.positions.length === 1 && near(n.acc.positions[0].volume, 0.1));
  n.acc.send({ action: ACT.DEAL, symbol: 'XAUUSD', type: OT.SELL, volume: 0.15 });
  check('netting reversal', n.acc.positions.length === 1 && n.acc.positions[0].type === 1 && near(n.acc.positions[0].volume, 0.05), n.acc.positions);
}

{
  // multi-currency: USDJPY profit converts JPY -> USD at the current rate; EURUSD margin in EUR -> USD
  const jpy = synth(100, T0, 150, (i, p) => [p, p + 0.02, p - 0.01, p + 0.01]);
  const eur = synth(100, T0, 1.08, (i, p) => [p, p + 0.0002, p - 0.0001, p + 0.0001]);
  const { acc, mk } = setup({ leverage: 100 }, { XAUUSD: [gold, goldSpec], USDJPY: [jpy, makeSpec('USDJPY', {}, { spread: 10 })], EURUSD: [eur, makeSpec('EURUSD', {}, { spread: 10 })] });
  const qj = mk.quote('USDJPY');
  acc.send({ action: ACT.DEAL, symbol: 'USDJPY', type: OT.BUY, volume: 1 });
  check('USDJPY margin = 100000/leverage USD', near(acc.margin(), 1000, 1e-6), acc.margin());
  acc.updateFloating();
  const p = acc.positions[0];
  check('USDJPY floating P/L converted with bid', near(p.profit, Math.round((qj.bid - qj.ask) * 100000 / qj.bid * 100) / 100, 0.011), [p.profit, qj]);
  acc.closeTicket(p.ticket);
  const qe = mk.quote('EURUSD');
  acc.send({ action: ACT.DEAL, symbol: 'EURUSD', type: OT.SELL, volume: 0.5 });
  check('EURUSD sell margin = lots*100000*bid/leverage', near(acc.margin(), 0.5 * 100000 * qe.bid / 100, 1e-6), [acc.margin(), qe]);
}

{
  // cent account: money values x100
  const { acc, mk } = setup({ currency: 'USC', deposit: 100000 });
  const q = mk.quote('XAUUSD');
  acc.send({ action: ACT.DEAL, symbol: 'XAUUSD', type: OT.BUY, volume: 0.01 });
  acc.updateFloating();
  check('cent account P/L in cents', near(acc.positions[0].profit, -0.01 * 100 * 0.2 * 100, 0.011), acc.positions[0].profit);
  check('cent account margin in cents', near(acc.margin(), 0.01 * 100 * q.ask / 2000 * 100, 1e-6), acc.margin());
}

{
  // serialization round trip
  const { acc, mk } = setup();
  acc.send({ action: ACT.DEAL, symbol: 'XAUUSD', type: OT.BUY, volume: 0.03, tp: mk.quote('XAUUSD').ask + 5 });
  const b = Account.restore(JSON.parse(JSON.stringify(acc.serialize())), mk, {});
  b.updateFloating();
  check('restored account keeps positions and money', b.positions.length === 1 && b.balance === acc.balance && near(b.equity(), acc.equity(), 1e-9));
}

{
  // real gold data: weekend gap is skipped, market closed flag, speed advance
  const { bars } = loadGold();
  const base = makeBase(bars, 0);
  const spec = makeSpec('XAUUSD', {}, { spread: 200 });
  const mk = new ReplayMarket({ focus: () => ['XAUUSD'] });
  mk.add('XAUUSD', base, spec);
  mk.seek(Date.parse('2025-03-07T21:50:00Z')); // Friday close
  mk.playing = true; mk.speed = 3600;
  const f = mk.feed('XAUUSD');
  for (let k = 0; k < 40; k++) mk.advance(100);
  check('replay jumped over the weekend', new Date(mk.clock).getUTCDay() === 1 || (new Date(mk.clock).getUTCDay() === 0 && new Date(mk.clock).getUTCHours() >= 22), new Date(mk.clock).toISOString());
  check('quote is live after the weekend', !f.q.closed && f.q.bid > 2000, f.q);
  const s = f.series.get(16385);
  check('H1 forming bar matches the clock', s.t[s.cur] <= mk.clock / 1000 && s.t[s.cur] + 3600 > mk.clock / 1000, [s.t[s.cur], mk.clock]);
  check('H1 forming close = bid', near(s.c[s.cur], f.q.bid), [s.c[s.cur], f.q.bid]);
  // forming bar never sees the future: high of forming H1 <= final H1 high
  check('forming H1 within final bar range', s.h[s.cur] <= s.fh[s.cur] + 1e-9 && s.l[s.cur] >= s.fl[s.cur] - 1e-9);
  const t0 = Date.now();
  mk.seek(Date.parse('2025-04-01T00:00:00Z'));
  const n = mk.forwardTo(Date.parse('2025-05-01T00:00:00Z'));
  check('fast forward one month', n > 20000 && Date.now() - t0 < 4000, { n, ms: Date.now() - t0 });
}

{
  // every MT5 built-in indicator on the live replay chart equals the static calculation on completed bars
  const { LiveBuiltin } = await import('../www/js/term/live-ind.js');
  const { BUILTINS, computeBuiltin } = await import('../www/js/core/chart-ind.js');
  const { SeriesSet } = await import('../www/js/engine/series.js');
  const { bars } = loadGold();
  const base = makeBase(bars, 0);
  const mk = new ReplayMarket({ focus: () => ['XAUUSD'] });
  mk.add('XAUUSD', base, makeSpec('XAUUSD'));
  mk.seek(Date.parse('2025-06-02T08:00:00Z'));
  const f = mk.feed('XAUUSD');
  const s = f.series.get(15);
  const stat = new SeriesSet(base, base.n).get(15);
  let bad = [];
  for (const def of BUILTINS) {
    const params = def.params.map((p) => p[2]);
    const L = new LiveBuiltin(def, params, s);
    L.update();
    const S = computeBuiltin(def, params, stat);
    const cur = s.cur;
    let diff = 0;
    const cmp = (a, b, upto) => { for (let i = Math.max(0, cur - 400); i < upto; i++) { if (isNaN(a[i]) && isNaN(b[i])) continue; if (!(Math.abs(a[i] - b[i]) < 1e-6)) diff++; } };
    L.res.out.plots.forEach((p, k) => cmp(p.values, S.res.out.plots[k].values, cur));
    L.res.out.shapes.forEach((p, k) => cmp(p.values, S.res.out.shapes[k].values, cur - 2));
    const future = L.res.out.plots.concat(L.res.out.shapes).every((p) => p.values.slice(cur + 3, cur + 50).every((v) => isNaN(v)));
    if (diff || !future) bad.push(def.kind);
  }
  check(`all ${BUILTINS.length} MT5 built-in indicators match on the live chart and never see future bars`, bad.length === 0, bad);
}

{
  // indices: Dow Jones / Nasdaq CFDs (contract 1, maximum leverage 1:400 like Exness)
  const us30 = synth(100, T0, 42000, (i, p) => [p, p + 6, p - 4, p + 2]);
  const { acc, mk } = setup({ leverage: 2000 }, { XAUUSD: [gold, goldSpec], US30: [us30, makeSpec('US30', {}, {})] });
  const q = mk.quote('US30');
  acc.send({ action: ACT.DEAL, symbol: 'US30', type: OT.BUY, volume: 1 });
  check('US30 margin uses 1:400 cap', near(acc.margin(), 1 * 1 * q.ask / 400, 1e-6), [acc.margin(), q.ask]);
  acc.updateFloating();
  check('US30 1 lot = $1 per index point', near(acc.positions[0].profit, Math.round((q.bid - q.ask) * 100) / 100, 0.011), acc.positions[0].profit);
  check('imported NAS100 maps to the Nasdaq spec', makeSpec('NAS100').contract === 1 && makeSpec('NAS100').maxLev === 400 && makeSpec('US30m').digits === 2);
}

{
  // indicator on indicator: MA(6) applied to RSI(14) data equals a hand-computed SMA of the RSI values
  const { LiveBuiltin, LiveDerived } = await import('../www/js/term/live-ind.js');
  const { BUILTINS } = await import('../www/js/core/chart-ind.js');
  const { bars } = loadGold();
  const base = makeBase(bars, 0);
  const mk = new ReplayMarket({ focus: () => ['XAUUSD'] });
  mk.add('XAUUSD', base, makeSpec('XAUUSD'));
  mk.seek(Date.parse('2025-06-02T08:00:00Z'));
  const s = mk.feed('XAUUSD').series.get(15);
  const RSI = BUILTINS.find((d) => d.kind === 'RSI'), MA = BUILTINS.find((d) => d.kind === 'MA');
  const rsi = new LiveBuiltin(RSI, [14, 1], s); rsi.update();
  const ma = new LiveDerived(MA, [6, 0, 0, 1], s, rsi); ma.update();
  const r = rsi.res.out.plots[0].values, m = ma.res.out.plots[0].values;
  let bad = 0;
  for (let i = s.cur - 300; i < s.cur; i++) { let sum = 0; for (let k = 0; k < 6; k++) sum += r[i - k]; if (!(Math.abs(sum / 6 - m[i]) < 1e-9)) bad++; }
  check('MA(6) on RSI(14) = SMA of the RSI line', bad === 0, bad);
  check('derived indicator has no values before its parent starts', Number.isNaN(m[0]) && Number.isNaN(m[5]));
  // live: keeps following the forming bar
  mk.playing = true; mk.speed = 600;
  for (let k = 0; k < 30; k++) { mk.advance(100); s.sync ? 0 : 0; mk.feed('XAUUSD').series.get(15); rsi.update(); ma.update(); }
  const i = s.cur; let sum = 0; for (let k = 0; k < 6; k++) sum += r[i - k];
  check('MA on RSI updates on the forming bar', Math.abs(sum / 6 - m[i]) < 1e-9, [sum / 6, m[i]]);
}
