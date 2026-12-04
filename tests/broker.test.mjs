// Trading-server rules (MT5 semantics): retcodes, fills, SL/TP, gaps, pending orders, margin, stop out, swaps, commission.
import { Broker, RC, OT, ACT, RS, DE } from '../www/js/engine/broker.js';
import { DEFAULT_SPEC, DEFAULT_ACCOUNT } from '../www/js/engine/tester.js';
import { check } from './helpers.mjs';

const T0 = Date.UTC(2025, 2, 3, 10) / 1000; // Monday 2025-03-03 10:00
const mk = (acc = {}, spec = {}) => { const log = []; const b = new Broker({ ...DEFAULT_SPEC, ...spec }, { ...DEFAULT_ACCOUNT, ...acc }, (m, k) => log.push([k, m])); b.log$ = log; return b; };
const tick = (b, bid, dt = 60, gap = false) => { const t = (b.time || T0) + dt; b.tick(bid, Math.round((bid + 0.2) * 100) / 100, t, t * 1000, gap); };
const deal = (b, type, vol, sl = 0, tp = 0, extra = {}) => { const r = {}; b.send({ action: ACT.DEAL, symbol: 'XAUUSD', volume: vol, type, price: type === 0 ? b.ask : b.bid, sl, tp, magic: 7, ...extra }, r); return r; };
const pend = (b, type, vol, price, sl = 0, tp = 0, extra = {}) => { const r = {}; b.send({ action: ACT.PENDING, symbol: 'XAUUSD', volume: vol, type, price, sl, tp, magic: 7, ...extra }, r); return r; };
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;

// --- market orders, volume and stop validation
{
  const b = mk(); tick(b, 2650.00, 0);
  let r = deal(b, OT.BUY, 0.1, 2640, 2670);
  check('market buy executed at ask (10009)', r.retcode === RC.DONE && near(r.price, 2650.2), r);
  check('buy margin = vol*contract*ask/leverage', near(b.margin(), 0.1 * 100 * 2650.2 / 2000));
  check('invalid volume 0.001 -> 10014', deal(b, OT.BUY, 0.001).retcode === RC.INVALID_VOLUME);
  check('invalid volume step 0.015 -> 10014', deal(b, OT.BUY, 0.015).retcode === RC.INVALID_VOLUME);
  check('volume above max -> 10014', deal(b, OT.BUY, 250).retcode === RC.INVALID_VOLUME);
  check('buy with SL above bid -> invalid stops 10016', deal(b, OT.BUY, 0.01, 2655).retcode === RC.INVALID_STOPS);
  check('sell with TP above ask -> invalid stops 10016', deal(b, OT.SELL, 0.01, 0, 2660).retcode === RC.INVALID_STOPS);
  check('not enough money -> 10019', deal(b, OT.BUY, 100).retcode === RC.NO_MONEY);
  check('stops level enforced', (() => { const c = mk({}, { stopsLevel: 100 }); tick(c, 2650, 0); return deal(c, OT.BUY, 0.01, 2649.5).retcode === RC.INVALID_STOPS && deal(c, OT.BUY, 0.01, 2648.9).retcode === RC.DONE; })());
}
// --- SL / TP execution, gaps
{
  const b = mk(); tick(b, 2650.00, 0);
  deal(b, OT.BUY, 0.1, 2640, 2670);
  tick(b, 2645.00);
  check('no exit before SL', b.positions.length === 1);
  tick(b, 2639.99);
  const d = b.deals[b.deals.length - 1];
  check('buy SL hit by bid, filled at SL price', b.positions.length === 0 && d.reason === RS.SL && near(d.price, 2640) && d.entry === DE.OUT, d);
  check('SL profit = (2640-2650.20)*0.1*100 = -102.00', near(d.profit, -102), d.profit);
  check('balance updated', near(b.balance, 10000 - 102));
  deal(b, OT.SELL, 0.1, 2650, 2620); // sell at bid 2639.99
  tick(b, 2625.0); tick(b, 2619.80);  // ask 2620.00 -> TP
  const d2 = b.deals[b.deals.length - 1];
  check('sell TP hit by ask, filled at TP', d2.reason === RS.TP && near(d2.price, 2620), d2);
  deal(b, OT.BUY, 0.1, 2610, 0);
  tick(b, 2600.00, 3600, true); // gap through SL
  const d3 = b.deals[b.deals.length - 1];
  check('gap through SL fills at the gap price (2600, not 2610)', d3.reason === RS.SL && near(d3.price, 2600), d3);
}
// --- pending orders
{
  const b = mk(); tick(b, 2650.00, 0);
  check('buy stop below ask -> invalid price 10015', pend(b, OT.BUY_STOP, 0.1, 2649).retcode === RC.INVALID_PRICE);
  check('buy limit above ask -> invalid price 10015', pend(b, OT.BUY_LIMIT, 0.1, 2651).retcode === RC.INVALID_PRICE);
  let r = pend(b, OT.BUY_STOP, 0.1, 2655, 2650, 2665);
  check('buy stop placed (10008)', r.retcode === RC.PLACED && b.orders.length === 1, r);
  pend(b, OT.SELL_LIMIT, 0.1, 2660, 2670, 2640);
  pend(b, OT.SELL_STOP, 0.1, 2640, 0, 0, { type_time: 2, expiration: T0 + 600 });
  tick(b, 2654.70); // ask 2654.90 -> not yet
  check('buy stop not triggered below price', b.positions.length === 0);
  tick(b, 2654.80); // ask 2655.00 -> trigger
  check('buy stop triggered by ask, filled at order price', b.positions.length === 1 && near(b.positions[0].priceOpen, 2655) && b.positions[0].sl === 2650 && b.positions[0].tp === 2665);
  tick(b, 2660.00); // bid 2660 -> sell limit triggers
  check('sell limit triggered by bid', b.positions.length === 2 && b.positions[1].type === 1 && near(b.positions[1].priceOpen, 2660));
  tick(b, 2659.0, 600);
  check('sell stop expired at expiration time', b.orders.length === 0 && b.hOrders.some((o) => o.type === OT.SELL_STOP && o.state === 6));
  const c = mk(); tick(c, 2650.00, 0);
  pend(c, OT.BUY_LIMIT, 0.1, 2640);
  tick(c, 2630.0, 3600, true); // gap below limit
  check('gap through buy limit fills at the (better) gap ask', c.positions.length === 1 && near(c.positions[0].priceOpen, 2630.2), c.positions[0]);
  const e = mk(); tick(e, 2650.00, 0);
  pend(e, OT.BUY_STOP_LIMIT, 0.1, 2655, 0, 0, { stoplimit: 2652 });
  tick(e, 2654.8); // ask 2655 -> becomes buy limit 2652
  check('stop-limit converts to limit when stop price reached', e.orders.length === 1 && e.orders[0].type === OT.BUY_LIMIT && e.positions.length === 0);
  tick(e, 2651.8); // ask 2652.0
  check('...then fills as limit', e.positions.length === 1 && near(e.positions[0].priceOpen, 2652));
  const f = mk({ limitOrders: 2 }); tick(f, 2650, 0);
  pend(f, OT.BUY_LIMIT, 0.01, 2600); pend(f, OT.BUY_LIMIT, 0.01, 2601);
  check('pending orders limit -> 10033', pend(f, OT.BUY_LIMIT, 0.01, 2602).retcode === RC.LIMIT_ORDERS);
}
// --- hedging margin, netting
{
  const b = mk({ hedgedMargin: 0 }); tick(b, 2650.00, 0);
  deal(b, OT.BUY, 0.1); deal(b, OT.SELL, 0.1);
  check('fully hedged position margin = 0 (Exness: hedged margin 0%)', near(b.margin(), 0), b.margin());
  deal(b, OT.BUY, 0.05);
  check('uncovered volume margin only', near(b.margin(), 0.05 * 100 * 2650.2 / 2000), b.margin());
  const h = mk({ hedgedMargin: 0.5 }); tick(h, 2650.00, 0);
  deal(h, OT.BUY, 0.1); deal(h, OT.SELL, 0.1);
  check('hedged margin 50% = one leg', near(h.margin(), 0.1 * 100 * (2650.2 + 2650) / 2000 * 0.5), h.margin());
  const n = mk({ hedging: false }); tick(n, 2650.00, 0);
  deal(n, OT.BUY, 0.3); deal(n, OT.SELL, 0.1);
  check('netting: one position, volume reduced', n.positions.length === 1 && near(n.positions[0].volume, 0.2));
  deal(n, OT.SELL, 0.5);
  check('netting: reversal to sell 0.3', n.positions.length === 1 && n.positions[0].type === 1 && near(n.positions[0].volume, 0.3));
}
// --- stop out, commission, swaps
{
  const b = mk({ deposit: 1000, leverage: 100, stopOut: 50 }); tick(b, 2650.00, 0);
  deal(b, OT.BUY, 0.3);
  check('margin level > 100% after open', b.marginLevel() > 100);
  tick(b, 2635.00);
  check('still open above stop-out level', b.positions.length === 1);
  tick(b, 2629.00);
  const d = b.deals[b.deals.length - 1];
  check('stop out closes the position (reason SO)', b.positions.length === 0 && d.reason === RS.SO && b.stats.stopOuts === 1, d);
  const c = mk({ commission: 7 }); tick(c, 2650.00, 0);
  deal(c, OT.BUY, 0.5); tick(c, 2651); deal(c, OT.SELL, 0.5, 0, 0, { position: c.positions[0].ticket });
  const ins = c.deals.filter((x) => x.type <= 1);
  check('commission per lot per side ($7 x 0.5 = -3.50 on each deal)', near(ins[0].commission, -3.5) && near(ins[1].commission, -3.5));
  check('balance = deposit + profit + commissions', near(c.balance, 10000 + Math.round((2651 - 2650.2) * 50 * 100) / 100 - 7));
  const s = mk({}, { swapLong: -10, swapShort: 2, swapMode: 'points', swap3day: 3 });
  const tue = Date.UTC(2025, 2, 4, 22) / 1000; s.time = tue - 60; tick(s, 2650.0);
  deal(s, OT.BUY, 0.1); deal(s, OT.SELL, 0.1);
  for (let k = 0; k < 4; k++) tick(s, 2650.0, 3600 * 6);       // Tue night rollover
  check('daily swap long -10 pts x 0.1 lot = -1.00', near(s.positions[0].swap, -1), s.positions[0].swap);
  for (let k = 0; k < 4; k++) tick(s, 2650.0, 3600 * 6);       // Wed night: triple
  check('Wednesday triple swap (-1 -3 = -4.00)', near(s.positions[0].swap, -4) && near(s.positions[1].swap, 0.2 + 0.6), [s.positions[0].swap, s.positions[1].swap]);
}
// --- history / tickets
{
  const b = mk(); tick(b, 2650.0, 0);
  const r = deal(b, OT.BUY, 0.1);
  check('first order ticket #2 and deal #2 (deal #1 = balance)', r.order === 2 && r.deal === 2 && b.deals[0].ticket === 1 && b.deals[0].type === 2);
  b.closeAll('end of test');
  check('closeAll closes positions at last price', b.positions.length === 0 && b.deals.length === 3);
}
