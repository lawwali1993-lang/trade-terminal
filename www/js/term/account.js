// Training trade account: a multi-symbol MT5 trade server emulation (hedging or netting).
// Prices come from the replay market; money is kept in the account currency (USD, or USC for cent accounts).
import { ccyMult, toUSD } from './symbols.js';

export const RC = {
  REQUOTE: 10004, REJECT: 10006, PLACED: 10008, DONE: 10009, ERROR: 10011, INVALID: 10013, INVALID_VOLUME: 10014, INVALID_PRICE: 10015,
  INVALID_STOPS: 10016, TRADE_DISABLED: 10017, MARKET_CLOSED: 10018, NO_MONEY: 10019, INVALID_EXPIRATION: 10022, NO_CHANGES: 10025,
  FROZEN: 10029, LIMIT_ORDERS: 10033, INVALID_ORDER: 10035, POSITION_CLOSED: 10036, INVALID_CLOSE_VOLUME: 10038, LIMIT_POSITIONS: 10040,
};
export const RC_AR = {
  10004: 'إعادة تسعير', 10006: 'تم رفض الطلب', 10008: 'تم وضع الأمر', 10009: 'تم التنفيذ', 10011: 'خطأ في المعالجة', 10013: 'طلب غير صالح',
  10014: 'حجم غير صالح', 10015: 'سعر غير صالح', 10016: 'وقف خسارة أو جني ربح غير صالح', 10017: 'التداول معطل', 10018: 'السوق مغلق',
  10019: 'لا يوجد هامش كافٍ', 10022: 'تاريخ انتهاء غير صالح', 10025: 'لا توجد تغييرات', 10029: 'الأمر مجمّد', 10033: 'عدد الأوامر المعلقة بلغ الحد',
  10035: 'أمر غير صالح', 10036: 'الصفقة مغلقة مسبقاً', 10038: 'حجم الإغلاق غير صالح', 10040: 'عدد الصفقات بلغ الحد',
};
const RC_EN = { 10004: 'Requote', 10006: 'Request rejected', 10008: 'Order placed', 10009: 'Request executed', 10013: 'Invalid request', 10014: 'Invalid volume', 10015: 'Invalid price', 10016: 'Invalid stops', 10017: 'Trade disabled', 10018: 'Market closed', 10019: 'No money', 10022: 'Invalid expiration', 10025: 'No changes', 10029: 'Frozen', 10033: 'Too many pending orders', 10035: 'Invalid order', 10036: 'Position already closed', 10038: 'Invalid close volume', 10040: 'Too many positions' };

export const OT = { BUY: 0, SELL: 1, BUY_LIMIT: 2, SELL_LIMIT: 3, BUY_STOP: 4, SELL_STOP: 5, BUY_STOP_LIMIT: 6, SELL_STOP_LIMIT: 7, CLOSE_BY: 8 };
export const ACT = { DEAL: 1, PENDING: 5, SLTP: 6, MODIFY: 7, REMOVE: 8, CLOSE_BY: 10 };
export const OS = { STARTED: 0, PLACED: 1, CANCELED: 2, PARTIAL: 3, FILLED: 4, REJECTED: 5, EXPIRED: 6 };
export const DT = { BUY: 0, SELL: 1, BALANCE: 2, CREDIT: 3 };
export const DE = { IN: 0, OUT: 1, INOUT: 2, OUT_BY: 3 };
export const RS = { CLIENT: 0, MOBILE: 1, WEB: 2, EXPERT: 3, SL: 4, TP: 5, SO: 6 };
export const TYPE_NAMES = ['buy', 'sell', 'buy limit', 'sell limit', 'buy stop', 'sell stop', 'buy stop limit', 'sell stop limit', 'close by'];
export const TYPE_AR = ['شراء', 'بيع', 'شراء محدد', 'بيع محدد', 'شراء إيقاف', 'بيع إيقاف', 'شراء إيقاف محدد', 'بيع إيقاف محدد', 'إغلاق مقابل'];

export const DEFAULT_OPTS = { name: 'حساب تدريبي', login: 0, deposit: 10000, currency: 'USD', leverage: 2000, stopOut: 0, marginCall: 60, hedging: true, hedgedMargin: 0, commission: 0, limitOrders: 0, limitPositions: 0 };

const r2 = (v) => Math.round(v * 100) / 100;
const r8 = (v) => Math.round(v * 1e8) / 1e8;

export class Account {
  /**
   * market: { quote(sym) -> {spec, bid, ask, time, msc, closed} | null, rate(sym) -> mid price or 0, now() -> {time, msc} }
   */
  constructor(opts, market, hooks = {}) {
    this.opts = { ...DEFAULT_OPTS, ...(opts || {}) };
    if (!this.opts.login) this.opts.login = 50000000 + Math.floor(Math.random() * 9e6);
    this.market = market;
    this.journal = hooks.journal || (() => {});
    this.onEvent = hooks.onEvent || (() => {});
    this.balance = 0; this.credit = 0;
    this.positions = []; this.orders = []; this.deals = []; this.hOrders = [];
    this.nextOrder = 2; this.nextDeal = 2;
    this.lastDay = -1;
    this.floating = 0;
    this.stats = { stopOuts: 0, marginCalls: 0 };
    this._mc = false;
    this.created = Date.now();
  }
  get mult() { return ccyMult(this.opts.currency); }
  get ccy() { return this.opts.currency; }

  /** first deposit (balance deal) */
  start(time) {
    this.deposit(this.opts.deposit, 'Deposit', time);
  }

  // ------------------------------------------------------------------ money
  rate(sym) { return this.market.rate(sym); }
  /** profit of `vol` lots from open->close in account currency */
  profitMoney(spec, type, vol, open, close) {
    const dir = type === 0 ? 1 : -1;
    const q = (close - open) * dir * vol * spec.contract;
    return toUSD(q, spec.quote, (s) => (s === spec.name ? close : this.rate(s))) * this.mult;
  }
  /** margin of `vol` lots (MT5 forex / CFD calculation) in account currency */
  marginMoney(spec, vol, price) {
    const lev = Math.min(this.opts.leverage || 100, spec.maxLev || Infinity); // indices / crypto have a lower maximum leverage (like Exness)
    if (spec.calc === 'forex') return toUSD(vol * spec.contract / lev, spec.base, (s) => (s === spec.name ? price : this.rate(s))) * this.mult;
    return toUSD(vol * spec.contract * price / lev, spec.quote, (s) => this.rate(s)) * this.mult;
  }
  /** money value of one point for one lot (for SL/TP estimates) */
  pointValue(spec, price) { return Math.abs(this.profitMoney(spec, 0, 1, price, price + spec.point)); }

  posProfit(p) {
    const q = this.market.quote(p.symbol);
    if (!q) return p.profit || 0;
    const close = p.type === 0 ? q.bid : q.ask;
    return this.profitMoney(q.spec, p.type, p.volume, p.priceOpen, close);
  }
  updateFloating() {
    let f = 0;
    for (const p of this.positions) {
      const q = this.market.quote(p.symbol);
      if (q) { p.priceCurrent = p.type === 0 ? q.bid : q.ask; p.profit = r2(this.profitMoney(q.spec, p.type, p.volume, p.priceOpen, p.priceCurrent)); }
      f += (p.profit || 0) + p.swap;
    }
    this.floating = f;
    return f;
  }
  equity() { return this.balance + this.credit + this.floating; }
  profit() { return this.floating; }

  /** margin of one symbol given its buy/sell volumes (MT5 hedged rule: larger leg at full margin + covered volume at hedged rate) */
  symMargin(sym, buyVol, sellVol) {
    if (buyVol <= 0 && sellVol <= 0) return 0;
    const q = this.market.quote(sym);
    if (!q) return 0;
    const bl = this.marginMoney(q.spec, 1, q.ask), sl = this.marginMoney(q.spec, 1, q.bid);
    if (!this.opts.hedging) return buyVol >= sellVol ? (buyVol - sellVol) * bl : (sellVol - buyVol) * sl;
    const h = this.opts.hedgedMargin || 0;
    const covered = Math.min(buyVol, sellVol);
    const unc = buyVol >= sellVol ? (buyVol - covered) * bl : (sellVol - covered) * sl;
    return unc + covered * (bl + sl) * h; // h: 0 = fully hedged volume needs no margin (Exness), 0.5 = one leg, 1 = both legs
  }
  volumes(sym) {
    let b = 0, s = 0;
    for (const p of this.positions) if (p.symbol === sym) { if (p.type === 0) b += p.volume; else s += p.volume; }
    return [b, s];
  }
  margin() {
    const syms = new Set(this.positions.map((p) => p.symbol));
    let m = 0;
    for (const s of syms) { const [b, se] = this.volumes(s); m += this.symMargin(s, b, se); }
    return m;
  }
  freeMargin() { return this.equity() - this.margin(); }
  marginLevel() { const m = this.margin(); return m > 0 ? this.equity() / m * 100 : 0; }
  marginIncrease(sym, type, vol) {
    const [b, s] = this.volumes(sym);
    return this.symMargin(sym, type === 0 ? b + vol : b, type === 1 ? s + vol : s) - this.symMargin(sym, b, s);
  }
  /** margin a new order would need (as shown in the order screen) */
  marginRequired(sym, type, vol, price) {
    const q = this.market.quote(sym);
    if (!q) return 0;
    return this.marginMoney(q.spec, vol, price || (type % 2 === 0 ? q.ask : q.bid));
  }
  commission(vol) { return (this.opts.commission || 0) * vol; }

  // ------------------------------------------------------------------ validation
  checkVolume(spec, v) {
    if (!(v > 0) || v < spec.volMin - 1e-9 || v > spec.volMax + 1e-9) return false;
    const k = v / spec.volStep;
    return Math.abs(k - Math.round(k)) < 1e-6;
  }
  lvl(spec) { return (spec.stopsLevel || 0) * spec.point; }
  stopsValidPos(q, type, sl, tp) {
    const l = this.lvl(q.spec) - 1e-9;
    if (type === 0) {
      if (sl > 0 && !(q.bid - sl >= l && sl < q.bid)) return false;
      if (tp > 0 && !(tp - q.bid >= l && tp > q.bid)) return false;
    } else {
      if (sl > 0 && !(sl - q.ask >= l && sl > q.ask)) return false;
      if (tp > 0 && !(q.ask - tp >= l && tp < q.ask)) return false;
    }
    return true;
  }
  stopsValidOrder(spec, type, price, sl, tp) {
    const l = this.lvl(spec) - 1e-9;
    const buy = type % 2 === 0;
    if (buy) { if (sl > 0 && !(price - sl >= l && sl < price)) return false; if (tp > 0 && !(tp - price >= l && tp > price)) return false; }
    else { if (sl > 0 && !(sl - price >= l && sl > price)) return false; if (tp > 0 && !(price - tp >= l && tp < price)) return false; }
    return true;
  }
  priceValidOrder(q, type, price) {
    const l = this.lvl(q.spec) - 1e-9;
    switch (type) {
      case OT.BUY_LIMIT: return q.ask - price >= l && price < q.ask;
      case OT.BUY_STOP: case OT.BUY_STOP_LIMIT: return price - q.ask >= l && price > q.ask;
      case OT.SELL_LIMIT: return price - q.bid >= l && price > q.bid;
      case OT.SELL_STOP: case OT.SELL_STOP_LIMIT: return q.bid - price >= l && price < q.bid;
      default: return false;
    }
  }

  // ------------------------------------------------------------------ records
  now() { return this.market.now(); }
  fmt(spec, p) { return (+p).toFixed(spec.digits); }
  addDeal(d) { this.deals.push(d); this.onEvent('deal', d); return d; }
  addHistOrder(o) { this.hOrders.push(o); }
  log(msg, kind = 'trade') { this.journal(msg, kind); }

  deposit(amount, comment, time) {
    amount = r2(+amount);
    if (!amount) return null;
    const t = time ?? this.now().time;
    const d = this.addDeal({ ticket: this.nextDeal++, order: 0, time: t, msc: t * 1000, type: DT.BALANCE, entry: DE.IN, symbol: '', volume: 0, price: 0, commission: 0, swap: 0, profit: amount, comment: comment || (amount > 0 ? 'Deposit' : 'Withdrawal'), positionId: 0, magic: 0, reason: RS.CLIENT });
    this.balance = r2(this.balance + amount);
    this.log(`${amount > 0 ? 'deposit' : 'withdrawal'} ${Math.abs(amount).toFixed(2)} ${this.ccy}, balance ${this.balance.toFixed(2)}`, 'info');
    this.onEvent('balance', d);
    return d;
  }

  // ------------------------------------------------------------------ requests
  /** OrderSend: returns { ok, retcode, deal, order, volume, price, comment } */
  send(req) {
    const res = { ok: false, retcode: 0, deal: 0, order: 0, volume: 0, price: 0, comment: '' };
    const sym = req.symbol || (req.position && (this.positions.find((p) => p.ticket === req.position) || {}).symbol) || (req.order && (this.orders.find((o) => o.ticket === req.order) || {}).symbol);
    const q = sym ? this.market.quote(sym) : null;
    const fail = (rc, msg) => {
      res.retcode = rc; res.comment = RC_EN[rc] || 'error';
      this.log(`failed ${this.describe(req, q)} [${RC_EN[rc] || rc}]${msg ? ' ' + msg : ''}`, 'error');
      this.onEvent('reject', { req, res });
      return res;
    };
    if (!q) return fail(RC.INVALID, '(unknown symbol)');
    const spec = q.spec;
    const act = req.action;
    if (q.closed && act !== ACT.REMOVE && act !== ACT.MODIFY && act !== ACT.SLTP) return fail(RC.MARKET_CLOSED);
    if (act === ACT.DEAL) {
      const type = req.type;
      if (type !== OT.BUY && type !== OT.SELL) return fail(RC.INVALID);
      const vol = r8(+req.volume);
      if (!this.checkVolume(spec, vol) && !req.position) return fail(RC.INVALID_VOLUME);
      if (req.position) {
        const p = this.positions.find((x) => x.ticket === req.position);
        if (!p) return fail(RC.POSITION_CLOSED);
        if (p.type === type) return fail(RC.INVALID);
        if (!(vol > 0) || vol > p.volume + 1e-9) return fail(RC.INVALID_CLOSE_VOLUME);
        const order = this.newMarketOrder(q, req, type, vol);
        this.log(`instant ${TYPE_NAMES[type]} ${vol.toFixed(2)} ${spec.name} at ${this.fmt(spec, type === OT.BUY ? q.ask : q.bid)}, close #${p.ticket} ${TYPE_NAMES[p.type]} ${p.volume.toFixed(2)} ${spec.name} ${this.fmt(spec, p.priceOpen)}`);
        const d = this.closePosition(p, vol, type === OT.BUY ? q.ask : q.bid, RS.MOBILE, order, req.comment || '');
        Object.assign(res, { ok: true, retcode: RC.DONE, deal: d.ticket, order: order.ticket, volume: vol, price: d.price, comment: 'Request executed' });
        return res;
      }
      if (!this.opts.hedging) return this.sendNetting(q, req, vol, res, fail);
      if (this.opts.limitPositions && this.positions.length >= this.opts.limitPositions) return fail(RC.LIMIT_POSITIONS);
      const sl = +req.sl || 0, tp = +req.tp || 0;
      if (!this.stopsValidPos(q, type, sl, tp)) return fail(RC.INVALID_STOPS);
      const price = type === OT.BUY ? q.ask : q.bid;
      const inc = this.marginIncrease(sym, type, vol);
      const comm = this.commission(vol);
      if (this.freeMargin() - Math.max(0, inc) - comm < 0) return fail(RC.NO_MONEY);
      const order = this.newMarketOrder(q, req, type, vol);
      this.log(`market ${TYPE_NAMES[type]} ${vol.toFixed(2)} ${spec.name}${sl ? ' sl: ' + this.fmt(spec, sl) : ''}${tp ? ' tp: ' + this.fmt(spec, tp) : ''}`);
      const d = this.openPosition(q, type, vol, price, sl, tp, req.magic || 0, req.comment || '', order, req.reason ?? RS.MOBILE);
      Object.assign(res, { ok: true, retcode: RC.DONE, deal: d.ticket, order: order.ticket, volume: vol, price, comment: 'Request executed' });
      return res;
    }
    if (act === ACT.PENDING) {
      const type = req.type;
      if (type < 2 || type > 7) return fail(RC.INVALID);
      const vol = r8(+req.volume);
      if (!this.checkVolume(spec, vol)) return fail(RC.INVALID_VOLUME);
      const price = this.norm(spec, +req.price);
      if (!(price > 0) || !this.priceValidOrder(q, type, price)) return fail(RC.INVALID_PRICE);
      const sl = +req.sl || 0, tp = +req.tp || 0;
      let stoplimit = 0;
      if (type >= 6) {
        stoplimit = this.norm(spec, +req.stoplimit);
        if (!(stoplimit > 0)) return fail(RC.INVALID_PRICE);
        if (type === OT.BUY_STOP_LIMIT && stoplimit > price) return fail(RC.INVALID_PRICE);
        if (type === OT.SELL_STOP_LIMIT && stoplimit < price) return fail(RC.INVALID_PRICE);
      }
      if (!this.stopsValidOrder(spec, type, type >= 6 ? stoplimit : price, sl, tp)) return fail(RC.INVALID_STOPS);
      const exp = this.expiration(req);
      if (exp < 0) return fail(RC.INVALID_EXPIRATION);
      if (this.opts.limitOrders && this.orders.length >= this.opts.limitOrders) return fail(RC.LIMIT_ORDERS);
      const { time, msc } = this.now();
      const o = {
        ticket: this.nextOrder++, symbol: sym, type, state: OS.PLACED, volumeInitial: vol, volumeCurrent: vol, priceOpen: price, priceStopLimit: stoplimit,
        sl, tp, timeSetup: time, mscSetup: msc, timeExpiration: exp, typeTime: req.type_time || 0, magic: req.magic || 0, comment: req.comment || '',
        positionId: 0, reason: req.reason ?? RS.MOBILE, timeDone: 0, mscDone: 0,
      };
      this.orders.push(o);
      this.log(`order #${o.ticket} ${TYPE_NAMES[type]} ${vol.toFixed(2)} ${spec.name} at ${this.fmt(spec, price)}${stoplimit ? ' (' + this.fmt(spec, stoplimit) + ')' : ''}${sl ? ' sl: ' + this.fmt(spec, sl) : ''}${tp ? ' tp: ' + this.fmt(spec, tp) : ''} placed`);
      Object.assign(res, { ok: true, retcode: RC.PLACED, order: o.ticket, volume: vol, price, comment: 'Order placed' });
      this.onEvent('order', o);
      return res;
    }
    if (act === ACT.SLTP) {
      const p = this.positions.find((x) => x.ticket === req.position);
      if (!p) return fail(RC.POSITION_CLOSED);
      const sl = this.norm(spec, +req.sl || 0), tp = this.norm(spec, +req.tp || 0);
      if (Math.abs(sl - p.sl) < 1e-9 && Math.abs(tp - p.tp) < 1e-9) return fail(RC.NO_CHANGES);
      if (!this.stopsValidPos(q, p.type, sl, tp)) return fail(RC.INVALID_STOPS);
      p.sl = sl; p.tp = tp;
      const { time, msc } = this.now();
      p.timeUpdate = time; p.mscUpdate = msc;
      this.log(`modify #${p.ticket} ${TYPE_NAMES[p.type]} ${p.volume.toFixed(2)} ${spec.name} sl: ${this.fmt(spec, sl)}, tp: ${this.fmt(spec, tp)} done`);
      Object.assign(res, { ok: true, retcode: RC.DONE, comment: 'Request executed' });
      this.onEvent('position', p);
      return res;
    }
    if (act === ACT.MODIFY) {
      const o = this.orders.find((x) => x.ticket === req.order);
      if (!o) return fail(RC.INVALID_ORDER);
      const price = req.price ? this.norm(spec, +req.price) : o.priceOpen;
      const sl = this.norm(spec, +req.sl || 0), tp = this.norm(spec, +req.tp || 0);
      const exp = req.type_time === undefined ? o.timeExpiration : this.expiration(req);
      if (exp < 0) return fail(RC.INVALID_EXPIRATION);
      const sp = o.type >= 6 ? (+req.stoplimit || o.priceStopLimit) : 0;
      if (price === o.priceOpen && Math.abs(sl - o.sl) < 1e-9 && Math.abs(tp - o.tp) < 1e-9 && exp === o.timeExpiration && sp === o.priceStopLimit) return fail(RC.NO_CHANGES);
      if (!this.priceValidOrder(q, o.type, price)) return fail(RC.INVALID_PRICE);
      if (!this.stopsValidOrder(spec, o.type, o.type >= 6 ? sp : price, sl, tp)) return fail(RC.INVALID_STOPS);
      o.priceOpen = price; o.sl = sl; o.tp = tp; o.timeExpiration = exp; if (req.type_time !== undefined) o.typeTime = req.type_time; o.priceStopLimit = sp;
      this.log(`order #${o.ticket} ${TYPE_NAMES[o.type]} ${o.volumeCurrent.toFixed(2)} ${spec.name} modified -> ${this.fmt(spec, price)} sl: ${this.fmt(spec, sl)} tp: ${this.fmt(spec, tp)}`);
      Object.assign(res, { ok: true, retcode: RC.DONE, order: o.ticket, comment: 'Request executed' });
      this.onEvent('order', o);
      return res;
    }
    if (act === ACT.REMOVE) {
      const i = this.orders.findIndex((x) => x.ticket === req.order);
      if (i < 0) return fail(RC.INVALID_ORDER);
      const o = this.orders[i];
      this.orders.splice(i, 1);
      const { time, msc } = this.now();
      o.state = OS.CANCELED; o.timeDone = time; o.mscDone = msc;
      this.addHistOrder(o);
      this.log(`order #${o.ticket} ${TYPE_NAMES[o.type]} ${o.volumeCurrent.toFixed(2)} ${spec.name} at ${this.fmt(spec, o.priceOpen)} canceled`);
      Object.assign(res, { ok: true, retcode: RC.DONE, order: o.ticket, comment: 'Request executed' });
      this.onEvent('order', o);
      return res;
    }
    if (act === ACT.CLOSE_BY) {
      const a = this.positions.find((x) => x.ticket === req.position);
      const b = this.positions.find((x) => x.ticket === req.position_by);
      if (!a || !b) return fail(RC.POSITION_CLOSED);
      if (a.type === b.type || a.symbol !== b.symbol) return fail(RC.INVALID);
      const vol = Math.min(a.volume, b.volume);
      const { time, msc } = this.now();
      const order = { ticket: this.nextOrder++, symbol: a.symbol, type: OT.CLOSE_BY, state: OS.FILLED, volumeInitial: vol, volumeCurrent: 0, priceOpen: 0, priceStopLimit: 0, sl: 0, tp: 0, timeSetup: time, mscSetup: msc, timeExpiration: 0, typeTime: 0, magic: 0, comment: `#${a.ticket} by #${b.ticket}`, positionId: a.ticket, positionById: b.ticket, reason: RS.MOBILE, timeDone: time, mscDone: msc };
      this.addHistOrder(order);
      this.log(`close #${a.ticket} ${TYPE_NAMES[a.type]} ${a.volume.toFixed(2)} ${spec.name} by #${b.ticket} ${TYPE_NAMES[b.type]} ${b.volume.toFixed(2)} ${spec.name}`);
      const pa = b.priceOpen;
      const d1 = this.closePosition(a, vol, pa, RS.MOBILE, order, order.comment, DE.OUT_BY);
      this.closePosition(b, vol, a.priceOpen, RS.MOBILE, order, order.comment, DE.OUT_BY, true);
      Object.assign(res, { ok: true, retcode: RC.DONE, deal: d1.ticket, order: order.ticket, volume: vol, comment: 'Request executed' });
      return res;
    }
    return fail(RC.INVALID);
  }

  sendNetting(q, req, vol, res, fail) {
    const spec = q.spec, sym = spec.name, type = req.type;
    const p = this.positions.find((x) => x.symbol === sym);
    const price = type === OT.BUY ? q.ask : q.bid;
    const sl = +req.sl || 0, tp = +req.tp || 0;
    if (!p || p.type === type) {
      if (!this.stopsValidPos(q, type, sl, tp)) return fail(RC.INVALID_STOPS);
      const inc = this.marginIncrease(sym, type, vol);
      if (this.freeMargin() - Math.max(0, inc) - this.commission(vol) < 0) return fail(RC.NO_MONEY);
      const order = this.newMarketOrder(q, req, type, vol);
      let d;
      if (!p) d = this.openPosition(q, type, vol, price, sl, tp, req.magic || 0, req.comment || '', order, RS.MOBILE);
      else {
        const nv = r8(p.volume + vol);
        p.priceOpen = this.norm(spec, (p.priceOpen * p.volume + price * vol) / nv);
        p.volume = nv;
        if (sl) p.sl = sl; if (tp) p.tp = tp;
        const comm = this.commission(vol);
        const { time, msc } = this.now();
        d = this.addDeal({ ticket: this.nextDeal++, order: order.ticket, time, msc, symbol: sym, type, entry: DE.IN, volume: vol, price, commission: -comm, swap: 0, profit: 0, comment: req.comment || '', positionId: p.identifier, magic: req.magic || 0, reason: RS.MOBILE });
        this.balance = r2(this.balance - comm);
        order.positionId = p.identifier;
        this.log(`deal #${d.ticket} ${TYPE_NAMES[type]} ${vol.toFixed(2)} ${sym} at ${this.fmt(spec, price)} done (based on order #${order.ticket})`);
        this.onEvent('position', p);
      }
      Object.assign(res, { ok: true, retcode: RC.DONE, deal: d.ticket, order: order.ticket, volume: vol, price, comment: 'Request executed' });
      return res;
    }
    const order = this.newMarketOrder(q, req, type, vol);
    if (vol <= p.volume + 1e-9) {
      const d = this.closePosition(p, vol, price, RS.MOBILE, order, req.comment || '');
      Object.assign(res, { ok: true, retcode: RC.DONE, deal: d.ticket, order: order.ticket, volume: vol, price, comment: 'Request executed' });
      return res;
    }
    const rest = r8(vol - p.volume);
    this.closePosition(p, p.volume, price, RS.MOBILE, order, req.comment || '');
    const d = this.openPosition(q, type, rest, price, sl, tp, req.magic || 0, req.comment || '', order, RS.MOBILE, true);
    Object.assign(res, { ok: true, retcode: RC.DONE, deal: d.ticket, order: order.ticket, volume: vol, price, comment: 'Request executed' });
    return res;
  }

  norm(spec, p) { const f = Math.pow(10, spec.digits); return Math.round(p * f) / f; }
  expiration(req) {
    const tt = req.type_time || 0;
    const now = this.now().time;
    if (tt === 0) return 0;
    if (tt === 1) return Math.floor(now / 86400) * 86400 + 86399;
    let e = Math.trunc(+req.expiration || 0);
    if (tt === 3) e = Math.floor(e / 86400) * 86400 + 86399;
    if (e <= now) return -1;
    return e;
  }
  newMarketOrder(q, req, type, vol) {
    const { time, msc } = this.now();
    const o = { ticket: this.nextOrder++, symbol: q.spec.name, type, state: OS.FILLED, volumeInitial: vol, volumeCurrent: 0, priceOpen: type === OT.BUY ? q.ask : q.bid, priceStopLimit: 0, sl: +req.sl || 0, tp: +req.tp || 0, timeSetup: time, mscSetup: msc, timeExpiration: 0, typeTime: 0, magic: req.magic || 0, comment: req.comment || '', positionId: req.position || 0, reason: req.reason ?? RS.MOBILE, timeDone: time, mscDone: msc };
    this.addHistOrder(o);
    return o;
  }
  describe(req, q) {
    const spec = q ? q.spec : { name: req.symbol || '?', digits: 2 };
    const t = TYPE_NAMES[req.type] || '?';
    if (req.action === ACT.DEAL) return `${req.position ? 'close' : 'market'} ${t} ${(+req.volume || 0).toFixed(2)} ${spec.name}${req.position ? ' #' + req.position : ''}`;
    if (req.action === ACT.PENDING) return `${t} ${(+req.volume || 0).toFixed(2)} ${spec.name} at ${(+req.price || 0).toFixed(spec.digits)}`;
    if (req.action === ACT.SLTP) return `modify #${req.position} sl: ${(+req.sl || 0).toFixed(spec.digits)}, tp: ${(+req.tp || 0).toFixed(spec.digits)}`;
    if (req.action === ACT.MODIFY) return `modify order #${req.order}`;
    if (req.action === ACT.REMOVE) return `cancel order #${req.order}`;
    if (req.action === ACT.CLOSE_BY) return `close #${req.position} by #${req.position_by}`;
    return 'request';
  }

  openPosition(q, type, vol, price, sl, tp, magic, comment, order, reason, reversal = false) {
    const spec = q.spec;
    const comm = this.commission(vol);
    const { time, msc } = this.now();
    const p = { ticket: order.ticket, identifier: order.ticket, symbol: spec.name, type, volume: vol, priceOpen: price, priceCurrent: price, sl, tp, time, msc, timeUpdate: time, mscUpdate: msc, magic, comment, reason, swap: 0, commission: -comm, profit: 0 };
    this.positions.push(p);
    order.positionId = p.ticket;
    const d = this.addDeal({ ticket: this.nextDeal++, order: order.ticket, time, msc, symbol: spec.name, type, entry: reversal ? DE.INOUT : DE.IN, volume: vol, price, commission: -comm, swap: 0, profit: 0, comment, positionId: p.identifier, magic, reason });
    this.balance = r2(this.balance - comm);
    this.log(`deal #${d.ticket} ${TYPE_NAMES[type]} ${vol.toFixed(2)} ${spec.name} at ${this.fmt(spec, price)} done (based on order #${order.ticket})`);
    this.updateFloating();
    this.onEvent('position', p);
    return d;
  }
  closePosition(p, vol, price, reason, order, comment, entry = DE.OUT, silentCommission = false) {
    const q = this.market.quote(p.symbol);
    const spec = q.spec;
    const dealType = p.type === 0 ? DT.SELL : DT.BUY;
    const profit = r2(this.profitMoney(spec, p.type, vol, p.priceOpen, price));
    const frac = vol / p.volume;
    const swap = r2(p.swap * frac);
    const comm = entry === DE.OUT_BY || silentCommission ? 0 : this.commission(vol);
    const { time, msc } = this.now();
    const d = this.addDeal({ ticket: this.nextDeal++, order: order ? order.ticket : 0, time, msc, symbol: p.symbol, type: dealType, entry, volume: vol, price, commission: -comm, swap, profit, comment, positionId: p.identifier, magic: p.magic, reason, openPrice: p.priceOpen, openTime: p.time, posType: p.type, sl: p.sl, tp: p.tp });
    this.balance = r2(this.balance + profit + swap - comm);
    p.swap = r2(p.swap - swap);
    const left = r8(p.volume - vol);
    if (left <= 1e-9) {
      const i = this.positions.indexOf(p);
      if (i >= 0) this.positions.splice(i, 1);
      p.volume = 0; p.closed = true;
    } else p.volume = left;
    if (order && !order.positionId) order.positionId = p.identifier;
    const how = reason === RS.SL ? ' [sl ' + this.fmt(spec, p.sl) + ']' : reason === RS.TP ? ' [tp ' + this.fmt(spec, p.tp) + ']' : reason === RS.SO ? ' [stop out]' : '';
    this.log(`deal #${d.ticket} ${TYPE_NAMES[dealType]} ${vol.toFixed(2)} ${p.symbol} at ${this.fmt(spec, price)} done (based on order #${order ? order.ticket : 0})${how}, profit ${profit.toFixed(2)}`);
    this.updateFloating();
    this.onEvent('close', { position: p, deal: d, reason });
    return d;
  }

  // ------------------------------------------------------------------ convenience operations (UI)
  closeTicket(ticket, vol) {
    const p = this.positions.find((x) => x.ticket === ticket);
    if (!p) return { ok: false, retcode: RC.POSITION_CLOSED };
    return this.send({ action: ACT.DEAL, symbol: p.symbol, type: p.type === 0 ? OT.SELL : OT.BUY, volume: vol || p.volume, position: p.ticket });
  }
  /** bulk close: filter(p) => bool */
  closeWhere(filter) {
    let n = 0, fails = 0;
    for (const p of [...this.positions]) if (filter(p)) { const r = this.closeTicket(p.ticket); if (r.ok) n++; else fails++; }
    return { n, fails };
  }
  cancelWhere(filter) {
    let n = 0;
    for (const o of [...this.orders]) if (filter(o)) { const r = this.send({ action: ACT.REMOVE, order: o.ticket }); if (r.ok) n++; }
    return n;
  }

  // ------------------------------------------------------------------ price processing
  /** new quote for one symbol (called by the replay market for every tick) */
  tick(sym, gap) {
    const q = this.market.quote(sym);
    if (!q) return;
    const day = Math.floor(q.time / 86400);
    if (day > this.lastDay) { if (this.lastDay >= 0 && this.positions.length) for (let d = this.lastDay + 1; d <= day; d++) this.rollover(d); this.lastDay = day; }
    if (this.orders.length) this.checkOrders(q, gap);
    if (this.positions.length) {
      this.checkStops(q, gap);
      // MT5 checks the margin level on every tick
      if (this.positions.some((p) => p.symbol === sym)) this.checkStopOut();
    }
  }
  /** after a batch of ticks: floating P/L, margin call / stop out, day rollover */
  afterTicks(time) {
    const day = Math.floor(time / 86400);
    if (this.lastDay >= 0 && day > this.lastDay && this.positions.length) for (let d = this.lastDay + 1; d <= day; d++) this.rollover(d);
    if (day > this.lastDay) this.lastDay = day;
    this.updateFloating();
  }
  rollover(day) {
    const dow = new Date(day * 86400000).getUTCDay();
    const prevDow = (dow + 6) % 7;
    if (prevDow === 6 || prevDow === 0) return;
    for (const p of this.positions) {
      const q = this.market.quote(p.symbol);
      if (!q) continue;
      const s = q.spec;
      if (!s.swapLong && !s.swapShort) continue;
      const mult = prevDow === (s.swap3day ?? 3) ? 3 : 1;
      const pts = p.type === 0 ? s.swapLong : s.swapShort;
      const v = s.swapMode === 'money' ? pts * p.volume * mult * this.mult : this.pointValue(s, q.bid) * pts * p.volume * mult;
      p.swap = r2(p.swap + v);
    }
  }
  checkOrders(q, gap) {
    const spec = q.spec, sym = spec.name, bid = q.bid, ask = q.ask;
    const { time, msc } = this.now();
    for (let i = 0; i < this.orders.length; i++) {
      const o = this.orders[i];
      if (o.symbol !== sym) continue;
      if (o.timeExpiration && time >= o.timeExpiration) {
        this.orders.splice(i--, 1);
        o.state = OS.EXPIRED; o.timeDone = time; o.mscDone = msc;
        this.addHistOrder(o);
        this.log(`order #${o.ticket} ${TYPE_NAMES[o.type]} ${o.volumeCurrent.toFixed(2)} ${sym} at ${this.fmt(spec, o.priceOpen)} expired`);
        this.onEvent('order', o);
        continue;
      }
      let hit = false, fill = 0;
      switch (o.type) {
        case OT.BUY_LIMIT: if (ask <= o.priceOpen) { hit = true; fill = gap ? ask : o.priceOpen; } break;
        case OT.BUY_STOP: if (ask >= o.priceOpen) { hit = true; fill = gap ? ask : o.priceOpen; } break;
        case OT.SELL_LIMIT: if (bid >= o.priceOpen) { hit = true; fill = gap ? bid : o.priceOpen; } break;
        case OT.SELL_STOP: if (bid <= o.priceOpen) { hit = true; fill = gap ? bid : o.priceOpen; } break;
        case OT.BUY_STOP_LIMIT:
          if (ask >= o.priceOpen) { o.type = OT.BUY_LIMIT; o.priceOpen = o.priceStopLimit; this.log(`order #${o.ticket} buy stop limit triggered, buy limit ${o.volumeCurrent.toFixed(2)} ${sym} at ${this.fmt(spec, o.priceOpen)} placed`); this.onEvent('order', o); i--; }
          continue;
        case OT.SELL_STOP_LIMIT:
          if (bid <= o.priceOpen) { o.type = OT.SELL_LIMIT; o.priceOpen = o.priceStopLimit; this.log(`order #${o.ticket} sell stop limit triggered, sell limit ${o.volumeCurrent.toFixed(2)} ${sym} at ${this.fmt(spec, o.priceOpen)} placed`); this.onEvent('order', o); i--; }
          continue;
        default: break;
      }
      if (!hit) continue;
      const ptype = o.type % 2 === 0 ? OT.BUY : OT.SELL;
      this.orders.splice(i--, 1);
      o.timeDone = time; o.mscDone = msc;
      const inc = this.marginIncrease(sym, ptype, o.volumeCurrent);
      if (inc > 0 && this.freeMargin() - inc < 0) {
        o.state = OS.REJECTED;
        this.addHistOrder(o);
        this.log(`order #${o.ticket} ${TYPE_NAMES[o.type]} ${o.volumeCurrent.toFixed(2)} ${sym} at ${this.fmt(spec, o.priceOpen)} activation failed [No money]`, 'error');
        this.onEvent('order', o);
        continue;
      }
      o.state = OS.FILLED;
      this.addHistOrder(o);
      this.log(`order #${o.ticket} ${TYPE_NAMES[o.type]} ${o.volumeCurrent.toFixed(2)} ${sym} at ${this.fmt(spec, o.priceOpen)} triggered`);
      if (!this.opts.hedging && this.positions.some((p) => p.symbol === sym)) {
        const save = { ask: q.ask, bid: q.bid };
        if (ptype === OT.BUY) q.ask = fill; else q.bid = fill;
        this.sendNetting(q, { type: ptype, sl: o.sl, tp: o.tp, magic: o.magic, comment: o.comment }, o.volumeCurrent, { }, () => ({}));
        q.ask = save.ask; q.bid = save.bid;
      } else this.openPosition(q, ptype, o.volumeCurrent, fill, o.sl, o.tp, o.magic, o.comment, o, o.reason);
      this.onEvent('fill', o);
    }
  }
  checkStops(q, gap) {
    const spec = q.spec, sym = spec.name, bid = q.bid, ask = q.ask;
    for (let i = 0; i < this.positions.length; i++) {
      const p = this.positions[i];
      if (p.symbol !== sym || (!p.sl && !p.tp)) continue;
      let reason = -1, price = 0;
      if (p.type === 0) {
        if (p.sl && bid <= p.sl) { reason = RS.SL; price = gap ? bid : p.sl; }
        else if (p.tp && bid >= p.tp) { reason = RS.TP; price = gap ? bid : p.tp; }
      } else {
        if (p.sl && ask >= p.sl) { reason = RS.SL; price = gap ? ask : p.sl; }
        else if (p.tp && ask <= p.tp) { reason = RS.TP; price = gap ? ask : p.tp; }
      }
      if (reason < 0) continue;
      const { time, msc } = this.now();
      const otype = p.type === 0 ? OT.SELL : OT.BUY;
      const o = { ticket: this.nextOrder++, symbol: sym, type: otype, state: OS.FILLED, volumeInitial: p.volume, volumeCurrent: 0, priceOpen: price, priceStopLimit: 0, sl: 0, tp: 0, timeSetup: time, mscSetup: msc, timeExpiration: 0, typeTime: 0, magic: p.magic, comment: (reason === RS.SL ? '[sl ' : '[tp ') + this.fmt(spec, reason === RS.SL ? p.sl : p.tp) + ']', positionId: p.ticket, reason, timeDone: time, mscDone: msc };
      this.addHistOrder(o);
      this.log(`${reason === RS.SL ? 'stop loss' : 'take profit'} triggered #${p.ticket} ${TYPE_NAMES[p.type]} ${p.volume.toFixed(2)} ${sym} ${this.fmt(spec, p.priceOpen)} ${reason === RS.SL ? 'sl' : 'tp'}: ${this.fmt(spec, reason === RS.SL ? p.sl : p.tp)} [#${o.ticket} ${TYPE_NAMES[otype]} ${p.volume.toFixed(2)} ${sym} at ${this.fmt(spec, price)}]`);
      this.closePosition(p, p.volume, price, reason, o, o.comment);
      i--;
    }
  }
  checkStopOut() {
    this.updateFloating();
    const m = this.margin();
    if (m <= 0) { this._mc = false; return; }
    let lvl = this.equity() / m * 100;
    const mc = this.opts.marginCall || 0;
    if (mc && lvl <= mc && !this._mc) { this._mc = true; this.stats.marginCalls++; this.log(`margin call (margin level ${lvl.toFixed(2)}%)`, 'warn'); this.onEvent('margincall', { level: lvl }); }
    if (lvl > mc) this._mc = false;
    const so = this.opts.stopOut || 0;
    let guard = 0;
    while (this.positions.length && lvl <= so && guard++ < 10000) {
      let worst = null, wp = Infinity;
      for (const p of this.positions) { if ((p.profit || 0) < wp) { wp = p.profit || 0; worst = p; } }
      const q = this.market.quote(worst.symbol);
      const price = worst.type === 0 ? q.bid : q.ask;
      const otype = worst.type === 0 ? OT.SELL : OT.BUY;
      const { time, msc } = this.now();
      const o = { ticket: this.nextOrder++, symbol: worst.symbol, type: otype, state: OS.FILLED, volumeInitial: worst.volume, volumeCurrent: 0, priceOpen: price, priceStopLimit: 0, sl: 0, tp: 0, timeSetup: time, mscSetup: msc, timeExpiration: 0, typeTime: 0, magic: worst.magic, comment: `[so ${lvl.toFixed(2)}%]`, positionId: worst.ticket, reason: RS.SO, timeDone: time, mscDone: msc };
      this.addHistOrder(o);
      this.log(`stop out (margin level ${lvl.toFixed(2)}% <= ${so}%), close #${worst.ticket} ${TYPE_NAMES[worst.type]} ${worst.volume.toFixed(2)} ${worst.symbol}`, 'error');
      this.stats.stopOuts++;
      this.closePosition(worst, worst.volume, price, RS.SO, o, o.comment);
      this.onEvent('stopout', { level: lvl });
      const mm = this.margin();
      lvl = mm > 0 ? this.equity() / mm * 100 : Infinity;
    }
  }

  // ------------------------------------------------------------------ history
  /** closed positions built from deals (MT5 "Positions" history view) */
  closedPositions(from = -Infinity, to = Infinity) {
    const byId = new Map();
    for (const d of this.deals) {
      if (d.type > 1) continue;
      let r = byId.get(d.positionId);
      if (!r) { r = { id: d.positionId, symbol: d.symbol, ins: [], outs: [] }; byId.set(d.positionId, r); }
      if (d.entry === DE.IN) r.ins.push(d); else if (d.entry === DE.INOUT) { r.outs.push(d); } else r.outs.push(d);
    }
    const out = [];
    for (const r of byId.values()) {
      if (!r.outs.length) continue;
      const first = r.ins[0] || r.outs[0];
      const last = r.outs[r.outs.length - 1];
      if (last.time < from || last.time > to) continue;
      const open = this.positions.find((p) => p.identifier === r.id);
      if (open) continue; // still open (partially closed)
      let vin = 0, pin = 0;
      for (const d of r.ins) { vin += d.volume; pin += d.price * d.volume; }
      let vout = 0, pout = 0, profit = 0, swap = 0, comm = 0;
      for (const d of r.outs) { vout += d.volume; pout += d.price * d.volume; profit += d.profit; swap += d.swap; comm += d.commission; }
      for (const d of r.ins) comm += d.commission;
      out.push({ id: r.id, symbol: r.symbol, type: first.entry === DE.IN ? first.type : (last.posType ?? 0), volume: r8(vin || vout), priceOpen: vin ? pin / vin : last.openPrice, priceClose: vout ? pout / vout : 0, timeOpen: first.time, timeClose: last.time, profit: r2(profit), swap: r2(swap), commission: r2(comm), sl: last.sl || 0, tp: last.tp || 0, reason: last.reason, comment: first.comment });
    }
    out.sort((a, b) => a.timeClose - b.timeClose);
    return out;
  }
  summary(from = -Infinity, to = Infinity) {
    let profit = 0, deposit = 0, withdrawal = 0, swap = 0, commission = 0, credit = 0;
    for (const d of this.deals) {
      if (d.time < from || d.time > to) continue;
      if (d.type === DT.BALANCE) { if (d.profit >= 0) deposit += d.profit; else withdrawal += d.profit; continue; }
      if (d.type === DT.CREDIT) { credit += d.profit; continue; }
      profit += d.profit; swap += d.swap; commission += d.commission;
    }
    return { profit: r2(profit), deposit: r2(deposit), withdrawal: r2(withdrawal), swap: r2(swap), commission: r2(commission), credit: r2(credit), balance: this.balance };
  }

  // ------------------------------------------------------------------ persistence
  serialize() {
    return { v: 1, opts: this.opts, balance: this.balance, credit: this.credit, positions: this.positions, orders: this.orders, deals: this.deals, hOrders: this.hOrders, nextOrder: this.nextOrder, nextDeal: this.nextDeal, lastDay: this.lastDay, stats: this.stats, created: this.created };
  }
  static restore(o, market, hooks) {
    const a = new Account(o.opts, market, hooks);
    a.balance = o.balance; a.credit = o.credit || 0;
    a.positions = o.positions || []; a.orders = o.orders || []; a.deals = o.deals || []; a.hOrders = o.hOrders || [];
    a.nextOrder = o.nextOrder || 2; a.nextDeal = o.nextDeal || 2; a.lastDay = o.lastDay ?? -1; a.stats = o.stats || a.stats; a.created = o.created || Date.now();
    return a;
  }
}
