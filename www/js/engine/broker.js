// Trading server emulation for the strategy tester (MT5 rules, hedging or netting account).
// Prices: bid/ask. Times: server-time seconds. Money: account currency.

export const RC = {
  REQUOTE: 10004, REJECT: 10006, CANCEL: 10007, PLACED: 10008, DONE: 10009, DONE_PARTIAL: 10010, ERROR: 10011, INVALID: 10013,
  INVALID_VOLUME: 10014, INVALID_PRICE: 10015, INVALID_STOPS: 10016, TRADE_DISABLED: 10017, MARKET_CLOSED: 10018, NO_MONEY: 10019,
  INVALID_EXPIRATION: 10022, NO_CHANGES: 10025, FROZEN: 10029, INVALID_FILL: 10030, LIMIT_ORDERS: 10033, LIMIT_VOLUME: 10034,
  INVALID_ORDER: 10035, POSITION_CLOSED: 10036, INVALID_CLOSE_VOLUME: 10038, LIMIT_POSITIONS: 10040, HEDGE_PROHIBITED: 10046,
};
const RC_TEXT = { 10004: 'Requote', 10006: 'Request rejected', 10008: 'Order placed', 10009: 'Request executed', 10013: 'Invalid request', 10014: 'Invalid volume', 10015: 'Invalid price', 10016: 'Invalid stops', 10017: 'Trade disabled', 10018: 'Market closed', 10019: 'No money', 10022: 'Invalid expiration', 10025: 'No changes', 10029: 'Frozen', 10030: 'Unsupported filling mode', 10033: 'Too many pending orders', 10035: 'Invalid order', 10036: 'Position already closed', 10038: 'Invalid close volume', 10040: 'Too many positions' };
export const rcText = (c) => RC_TEXT[c] || 'retcode ' + c;

const OT = { BUY: 0, SELL: 1, BUY_LIMIT: 2, SELL_LIMIT: 3, BUY_STOP: 4, SELL_STOP: 5, BUY_STOP_LIMIT: 6, SELL_STOP_LIMIT: 7, CLOSE_BY: 8 };
const ACT = { DEAL: 1, PENDING: 5, SLTP: 6, MODIFY: 7, REMOVE: 8, CLOSE_BY: 10 };
const OS = { STARTED: 0, PLACED: 1, CANCELED: 2, PARTIAL: 3, FILLED: 4, REJECTED: 5, EXPIRED: 6 };
const DT = { BUY: 0, SELL: 1, BALANCE: 2 };
const DE = { IN: 0, OUT: 1, INOUT: 2, OUT_BY: 3 };
const RS = { CLIENT: 0, EXPERT: 3, SL: 4, TP: 5, SO: 6 };
const TT = { ORDER_ADD: 0, ORDER_UPDATE: 1, ORDER_DELETE: 2, HISTORY_ADD: 3, DEAL_ADD: 6, POSITION: 9, REQUEST: 10 };
export { OT, ACT, OS, DT, DE, RS, TT };

const TYPE_NAMES = ['buy', 'sell', 'buy limit', 'sell limit', 'buy stop', 'sell stop', 'buy stop limit', 'sell stop limit', 'close by'];

export class Broker {
  /**
   * spec: { name, digits, point, contract, volMin, volMax, volStep, stopsLevel, freezeLevel, swapLong, swapShort, swapMode('points'|'money'), swap3day }
   * acc:  { deposit, currency, leverage, stopOut, marginCall, hedgedMargin, commission (per lot per side), hedging, limitOrders, limitPositions, logTrades }
   */
  constructor(spec, acc, journal) {
    this.spec = spec;
    this.acc = acc;
    this.journal = journal || (() => {});
    this.balance = acc.deposit;
    this.credit = 0;
    this.positions = [];
    this.orders = [];
    this.deals = [];
    this.hOrders = [];
    this.dealByTicket = new Map();
    this.hOrderByTicket = new Map();
    this.nextOrder = 2;
    this.nextDeal = 2;
    this.bid = 0; this.ask = 0; this.time = 0; this.msc = 0;
    this.events = []; // trade transactions to deliver
    this.selPos = null; this.selOrder = null;
    this.hsel = { lo: 0, hi: 0, list: null, olo: 0, ohi: 0, olist: null };
    this.lastDay = -1;
    this.stats = { maxPositions: 0, maxOrders: 0, maxLots: 0, minMarginLevel: Infinity, stopOuts: 0, marginCalls: 0 };
    this.onDeal = null;
    // balance deal #1
    this.addDeal({ ticket: 1, order: 0, time: 0, msc: 0, type: DT.BALANCE, entry: DE.IN, magic: 0, reason: RS.CLIENT, positionId: 0, volume: 0, price: 0, commission: 0, swap: 0, profit: acc.deposit, fee: 0, symbol: '', comment: 'initial deposit', sl: 0, tp: 0 });
    this.floating = 0;
  }

  // ------------------------------------------------------------------ prices & money
  norm(p) { const d = this.spec.digits; return Math.round(p * Math.pow(10, d)) / Math.pow(10, d); }
  profitOf(type, vol, open, close) { const dir = type === 0 ? 1 : -1; return (close - open) * dir * vol * this.spec.contract; }
  posProfit(p) { return this.profitOf(p.type, p.volume, p.priceOpen, p.type === 0 ? this.bid : this.ask); }
  updateFloating() {
    let f = 0;
    const ps = this.positions, c = this.spec.contract, bid = this.bid, ask = this.ask;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      f += (p.type === 0 ? bid - p.priceOpen : p.priceOpen - ask) * p.volume * c + p.swap;
    }
    this.floating = f;
    return f;
  }
  equity() { return this.balance + this.credit + this.floating; }
  marginFor(buyVol, sellVol) {
    const c = this.spec.contract, lev = this.acc.leverage || 100;
    const bl = c * this.ask / lev, sl = c * this.bid / lev; // margin of one lot per side
    if (!this.acc.hedging) return buyVol >= sellVol ? (buyVol - sellVol) * bl : (sellVol - buyVol) * sl;
    // MT5 hedged rule (by volume): uncovered volume of the larger side at full margin,
    // covered (hedged) volume at the "hedged margin" rate of both legs (Exness gold: 0)
    const h = this.acc.hedgedMargin || 0;
    const covered = Math.min(buyVol, sellVol);
    const unc = buyVol >= sellVol ? (buyVol - covered) * bl : (sellVol - covered) * sl;
    return unc + covered * (bl + sl) * h;
  }
  volumes(extraType = -1, extraVol = 0) {
    let b = 0, s = 0;
    for (const p of this.positions) { if (p.type === 0) b += p.volume; else s += p.volume; }
    if (extraType === 0) b += extraVol; else if (extraType === 1) s += extraVol;
    return [b, s];
  }
  margin() { const [b, s] = this.volumes(); return this.marginFor(b, s); }
  marginLevel() { const m = this.margin(); return m > 0 ? this.equity() / m * 100 : 0; }
  freeMargin() { return this.equity() - this.margin(); }
  marginIncrease(type, vol) {
    const [b, s] = this.volumes();
    return this.marginFor(type === 0 ? b + vol : b, type === 1 ? s + vol : s) - this.marginFor(b, s);
  }
  calcMargin(type, vol, price) {
    const c = this.spec.contract, lev = this.acc.leverage || 100;
    return vol * c * (price || (type % 2 === 0 ? this.ask : this.bid)) / lev;
  }

  // ------------------------------------------------------------------ validation helpers
  checkVolume(v) {
    const s = this.spec;
    if (!(v > 0) || v < s.volMin - 1e-9 || v > s.volMax + 1e-9) return false;
    const k = v / s.volStep;
    return Math.abs(k - Math.round(k)) < 1e-6;
  }
  symOk(sym) { return !sym || String(sym).toUpperCase() === String(this.spec.name).toUpperCase(); }
  lvl() { return (this.spec.stopsLevel || 0) * this.spec.point; }
  stopsValidPos(type, sl, tp) {
    const l = this.lvl() - 1e-9;
    if (type === 0) {
      if (sl > 0 && !(this.bid - sl >= l)) return false;
      if (tp > 0 && !(tp - this.bid >= l)) return false;
    } else {
      if (sl > 0 && !(sl - this.ask >= l)) return false;
      if (tp > 0 && !(this.ask - tp >= l)) return false;
    }
    return true;
  }
  stopsValidOrder(type, price, sl, tp) {
    const l = this.lvl() - 1e-9;
    const buy = type === OT.BUY_LIMIT || type === OT.BUY_STOP || type === OT.BUY_STOP_LIMIT;
    if (buy) { if (sl > 0 && !(price - sl >= l)) return false; if (tp > 0 && !(tp - price >= l)) return false; if (sl > 0 && sl >= price) return false; if (tp > 0 && tp <= price) return false; }
    else { if (sl > 0 && !(sl - price >= l)) return false; if (tp > 0 && !(price - tp >= l)) return false; if (sl > 0 && sl <= price) return false; if (tp > 0 && tp >= price) return false; }
    return true;
  }
  priceValidOrder(type, price) {
    const l = this.lvl() - 1e-9;
    switch (type) {
      case OT.BUY_LIMIT: return this.ask - price >= l && price < this.ask + 1e-12;
      case OT.BUY_STOP: case OT.BUY_STOP_LIMIT: return price - this.ask >= l && price > this.ask - 1e-12;
      case OT.SELL_LIMIT: return price - this.bid >= l && price > this.bid - 1e-12;
      case OT.SELL_STOP: case OT.SELL_STOP_LIMIT: return this.bid - price >= l && price < this.bid + 1e-12;
      default: return false;
    }
  }

  // ------------------------------------------------------------------ records
  addDeal(d) {
    d.idx = this.deals.length;
    this.deals.push(d);
    this.dealByTicket.set(d.ticket, d);
    if (this.onDeal) this.onDeal(d);
    return d;
  }
  addHistOrder(o) { this.hOrders.push(o); this.hOrderByTicket.set(o.ticket, o); }
  emit(type, o) { this.events.push({ type, ...o }); }
  log(msg) { if (this.acc.logTrades !== false) this.journal(msg, 'trade'); }
  fmt(p) { return p.toFixed(this.spec.digits); }

  // ------------------------------------------------------------------ requests
  /** OrderSend: fills result object, returns bool */
  send(req, res, opts = {}) {
    res.retcode = 0; res.deal = 0; res.order = 0; res.volume = 0; res.price = 0; res.bid = this.bid; res.ask = this.ask; res.comment = ''; res.request_id = 0; res.retcode_external = 0;
    const fail = (rc, msg) => {
      res.retcode = rc; res.comment = rcText(rc);
      if (!opts.silent) this.journal(`failed ${this.describeReq(req)} [${rcText(rc)}]${msg ? ' ' + msg : ''}`, 'error');
      this.emit(TT.REQUEST, { req, res: { ...res } });
      return false;
    };
    if (this.marketClosed) return fail(RC.MARKET_CLOSED);
    const act = req.action;
    if (act === ACT.DEAL) {
      if (!this.symOk(req.symbol) && !req.position) return fail(RC.INVALID, `(unknown symbol "${req.symbol}")`);
      const type = req.type;
      if (type !== OT.BUY && type !== OT.SELL) return fail(RC.INVALID);
      const vol = +req.volume;
      if (!this.checkVolume(vol)) return fail(RC.INVALID_VOLUME);
      if (req.type_filling === 2 && this.acc.strictFilling) return fail(RC.INVALID_FILL);
      if (req.position) {
        const p = this.positions.find((x) => x.ticket === req.position);
        if (!p) return fail(RC.POSITION_CLOSED);
        if (p.type === type) return fail(RC.INVALID);
        if (vol > p.volume + 1e-9) return fail(RC.INVALID_CLOSE_VOLUME);
        const order = this.newMarketOrder(req, type, vol);
        const d = this.closePosition(p, vol, type === OT.BUY ? this.ask : this.bid, RS.EXPERT, order, req.comment || '');
        res.retcode = RC.DONE; res.deal = d.ticket; res.order = order.ticket; res.volume = vol; res.price = d.price; res.comment = 'Request executed';
        this.emit(TT.REQUEST, { req, res: { ...res } });
        return true;
      }
      if (!this.acc.hedging) return this.sendNetting(req, res, vol, fail);
      if (this.acc.limitPositions && this.positions.length >= this.acc.limitPositions) return fail(RC.LIMIT_POSITIONS);
      if (!this.stopsValidPos(type, +req.sl || 0, +req.tp || 0)) return fail(RC.INVALID_STOPS);
      const price = type === OT.BUY ? this.ask : this.bid;
      const inc = this.marginIncrease(type, vol);
      const comm = this.commission(vol);
      if (inc > 0 && this.freeMargin() - inc - comm < 0) return fail(RC.NO_MONEY);
      const order = this.newMarketOrder(req, type, vol);
      const d = this.openPosition(type, vol, price, +req.sl || 0, +req.tp || 0, req.magic || 0, req.comment || '', order, RS.EXPERT);
      res.retcode = RC.DONE; res.deal = d.ticket; res.order = order.ticket; res.volume = vol; res.price = price; res.comment = 'Request executed';
      this.emit(TT.REQUEST, { req, res: { ...res } });
      return true;
    }
    if (act === ACT.PENDING) {
      if (!this.symOk(req.symbol)) return fail(RC.INVALID);
      const type = req.type;
      if (type < 2 || type > 7) return fail(RC.INVALID);
      const vol = +req.volume;
      if (!this.checkVolume(vol)) return fail(RC.INVALID_VOLUME);
      const price = this.norm(+req.price);
      if (!(price > 0) || !this.priceValidOrder(type, price)) return fail(RC.INVALID_PRICE);
      let sl = +req.sl || 0, tp = +req.tp || 0;
      const ref = type >= 6 ? +req.stoplimit : price;
      if (type >= 6) {
        const sp = +req.stoplimit;
        if (!(sp > 0)) return fail(RC.INVALID_PRICE);
        if (type === OT.BUY_STOP_LIMIT && sp > price) return fail(RC.INVALID_PRICE);
        if (type === OT.SELL_STOP_LIMIT && sp < price) return fail(RC.INVALID_PRICE);
      }
      if (!this.stopsValidOrder(type, ref, sl, tp)) return fail(RC.INVALID_STOPS);
      const exp = this.expiration(req);
      if (exp < 0) return fail(RC.INVALID_EXPIRATION);
      if (this.acc.limitOrders && this.orders.length >= this.acc.limitOrders) return fail(RC.LIMIT_ORDERS);
      const o = {
        ticket: this.nextOrder++, type, state: OS.PLACED, volumeInitial: vol, volumeCurrent: vol, priceOpen: price, priceStopLimit: type >= 6 ? +req.stoplimit : 0,
        sl, tp, timeSetup: this.time, mscSetup: this.msc, timeExpiration: exp, typeTime: req.type_time || 0, typeFilling: req.type_filling || 0,
        magic: req.magic || 0, comment: req.comment || '', positionId: 0, reason: RS.EXPERT, timeDone: 0, mscDone: 0, symbol: this.spec.name,
      };
      this.orders.push(o);
      if (this.orders.length > this.stats.maxOrders) this.stats.maxOrders = this.orders.length;
      this.log(`${TYPE_NAMES[type]} ${vol} ${this.spec.name} at ${this.fmt(price)}${sl ? ' sl: ' + this.fmt(sl) : ''}${tp ? ' tp: ' + this.fmt(tp) : ''} (${this.fmt(this.bid)} / ${this.fmt(this.ask)})`);
      res.retcode = RC.PLACED; res.order = o.ticket; res.volume = vol; res.price = price; res.comment = 'Request executed';
      this.emit(TT.ORDER_ADD, { order: o });
      this.emit(TT.REQUEST, { req, res: { ...res } });
      return true;
    }
    if (act === ACT.SLTP) {
      let p = null;
      if (req.position) p = this.positions.find((x) => x.ticket === req.position);
      else if (!this.acc.hedging) p = this.positions[0];
      else p = this.positions.find((x) => this.symOk(req.symbol));
      if (!p) return fail(RC.POSITION_CLOSED);
      const sl = +req.sl || 0, tp = +req.tp || 0;
      if (Math.abs(sl - p.sl) < 1e-9 && Math.abs(tp - p.tp) < 1e-9) return fail(RC.NO_CHANGES);
      if (!this.stopsValidPos(p.type, sl, tp)) return fail(RC.INVALID_STOPS);
      p.sl = sl; p.tp = tp; p.timeUpdate = this.time; p.mscUpdate = this.msc;
      this.log(`position modified #${p.ticket} ${TYPE_NAMES[p.type]} ${p.volume} ${this.spec.name} sl: ${this.fmt(sl)} tp: ${this.fmt(tp)}`);
      res.retcode = RC.DONE; res.comment = 'Request executed';
      this.emit(TT.POSITION, { position: p });
      this.emit(TT.REQUEST, { req, res: { ...res } });
      return true;
    }
    if (act === ACT.MODIFY) {
      const o = this.orders.find((x) => x.ticket === req.order);
      if (!o) return fail(RC.INVALID_ORDER);
      const price = req.price ? this.norm(+req.price) : o.priceOpen;
      const sl = +req.sl || 0, tp = +req.tp || 0;
      const exp = this.expiration(req);
      if (exp < 0) return fail(RC.INVALID_EXPIRATION);
      const sp = o.type >= 6 ? (+req.stoplimit || o.priceStopLimit) : 0;
      if (price === o.priceOpen && Math.abs(sl - o.sl) < 1e-9 && Math.abs(tp - o.tp) < 1e-9 && exp === o.timeExpiration && sp === o.priceStopLimit) return fail(RC.NO_CHANGES);
      if (!this.priceValidOrder(o.type, price)) return fail(RC.INVALID_PRICE);
      if (!this.stopsValidOrder(o.type, o.type >= 6 ? sp : price, sl, tp)) return fail(RC.INVALID_STOPS);
      o.priceOpen = price; o.sl = sl; o.tp = tp; o.timeExpiration = exp; o.typeTime = req.type_time || 0; o.priceStopLimit = sp;
      this.log(`order modified #${o.ticket} ${TYPE_NAMES[o.type]} ${o.volumeCurrent} at ${this.fmt(price)}`);
      res.retcode = RC.DONE; res.order = o.ticket; res.comment = 'Request executed';
      this.emit(TT.ORDER_UPDATE, { order: o });
      this.emit(TT.REQUEST, { req, res: { ...res } });
      return true;
    }
    if (act === ACT.REMOVE) {
      const i = this.orders.findIndex((x) => x.ticket === req.order);
      if (i < 0) return fail(RC.INVALID_ORDER);
      const o = this.orders[i];
      this.orders.splice(i, 1);
      o.state = OS.CANCELED; o.timeDone = this.time; o.mscDone = this.msc;
      this.addHistOrder(o);
      this.log(`order canceled #${o.ticket} ${TYPE_NAMES[o.type]} ${o.volumeCurrent} at ${this.fmt(o.priceOpen)}`);
      res.retcode = RC.DONE; res.order = o.ticket; res.comment = 'Request executed';
      this.emit(TT.ORDER_DELETE, { order: o });
      this.emit(TT.REQUEST, { req, res: { ...res } });
      return true;
    }
    if (act === ACT.CLOSE_BY) {
      const a = this.positions.find((x) => x.ticket === req.position);
      const b = this.positions.find((x) => x.ticket === req.position_by);
      if (!a || !b) return fail(RC.POSITION_CLOSED);
      if (a.type === b.type) return fail(RC.INVALID);
      const vol = Math.min(a.volume, b.volume);
      const order = { ticket: this.nextOrder++, type: OT.CLOSE_BY, state: OS.FILLED, volumeInitial: vol, volumeCurrent: 0, priceOpen: 0, priceStopLimit: 0, sl: 0, tp: 0, timeSetup: this.time, mscSetup: this.msc, timeExpiration: 0, typeTime: 0, typeFilling: 0, magic: req.magic || 0, comment: req.comment || '', positionId: a.ticket, positionById: b.ticket, reason: RS.EXPERT, timeDone: this.time, mscDone: this.msc, symbol: this.spec.name };
      this.addHistOrder(order);
      const pa = b.priceOpen;
      const d1 = this.closePosition(a, vol, pa, RS.EXPERT, order, '', DE.OUT_BY);
      this.closePosition(b, vol, pa, RS.EXPERT, order, '', DE.OUT_BY);
      res.retcode = RC.DONE; res.deal = d1.ticket; res.order = order.ticket; res.volume = vol; res.comment = 'Request executed';
      this.emit(TT.REQUEST, { req, res: { ...res } });
      return true;
    }
    return fail(RC.INVALID);
  }

  sendNetting(req, res, vol, fail) {
    const type = req.type;
    const p = this.positions[0];
    const price = type === OT.BUY ? this.ask : this.bid;
    if (!p || p.type === type) {
      const inc = this.marginIncrease(type, vol);
      if (inc > 0 && this.freeMargin() - inc < 0) return fail(RC.NO_MONEY);
      const order = this.newMarketOrder(req, type, vol);
      let d;
      if (!p) d = this.openPosition(type, vol, price, +req.sl || 0, +req.tp || 0, req.magic || 0, req.comment || '', order, RS.EXPERT);
      else {
        // increase position: weighted price
        const nv = p.volume + vol;
        p.priceOpen = (p.priceOpen * p.volume + price * vol) / nv;
        p.volume = Math.round(nv * 1e8) / 1e8;
        if (req.sl) p.sl = +req.sl; if (req.tp) p.tp = +req.tp;
        d = this.addDeal({ ticket: this.nextDeal++, order: order.ticket, time: this.time, msc: this.msc, type, entry: DE.IN, magic: req.magic || 0, reason: RS.EXPERT, positionId: p.ticket, volume: vol, price, commission: -this.commission(vol), swap: 0, profit: 0, fee: 0, symbol: this.spec.name, comment: req.comment || '', sl: p.sl, tp: p.tp });
        this.balance += d.commission;
        order.positionId = p.ticket;
        this.emit(TT.DEAL_ADD, { deal: d });
      }
      res.retcode = RC.DONE; res.deal = d.ticket; res.order = order.ticket; res.volume = vol; res.price = price; res.comment = 'Request executed';
      return true;
    }
    // opposite: reduce / close / reverse
    const order = this.newMarketOrder(req, type, vol);
    if (vol <= p.volume + 1e-9) {
      const d = this.closePosition(p, vol, price, RS.EXPERT, order, req.comment || '');
      res.retcode = RC.DONE; res.deal = d.ticket; res.order = order.ticket; res.volume = vol; res.price = price; res.comment = 'Request executed';
      return true;
    }
    const rest = Math.round((vol - p.volume) * 1e8) / 1e8;
    this.closePosition(p, p.volume, price, RS.EXPERT, order, req.comment || '');
    const d = this.openPosition(type, rest, price, +req.sl || 0, +req.tp || 0, req.magic || 0, req.comment || '', order, RS.EXPERT, true);
    res.retcode = RC.DONE; res.deal = d.ticket; res.order = order.ticket; res.volume = vol; res.price = price; res.comment = 'Request executed';
    return true;
  }

  expiration(req) {
    const tt = req.type_time || 0;
    if (tt === 0) return 0;
    if (tt === 1) return Math.floor(this.time / 86400) * 86400 + 86399; // DAY
    if (tt === 2 || tt === 3) {
      let e = Math.trunc(+req.expiration || 0);
      if (tt === 3) e = Math.floor(e / 86400) * 86400 + 86399;
      if (e <= this.time) return -1;
      return e;
    }
    return 0;
  }
  commission(vol) { return (this.acc.commission || 0) * vol; }
  newMarketOrder(req, type, vol) {
    const o = { ticket: this.nextOrder++, type, state: OS.FILLED, volumeInitial: vol, volumeCurrent: 0, priceOpen: type === OT.BUY ? this.ask : this.bid, priceStopLimit: 0, sl: +req.sl || 0, tp: +req.tp || 0, timeSetup: this.time, mscSetup: this.msc, timeExpiration: 0, typeTime: 0, typeFilling: req.type_filling || 0, magic: req.magic || 0, comment: req.comment || '', positionId: req.position || 0, reason: RS.EXPERT, timeDone: this.time, mscDone: this.msc, symbol: this.spec.name };
    this.addHistOrder(o);
    return o;
  }
  describeReq(req) {
    const t = TYPE_NAMES[req.type] || '?';
    if (req.action === ACT.DEAL) return `market ${t} ${(+req.volume).toFixed(2)} ${req.symbol || this.spec.name}${req.position ? ' position #' + req.position : ''}`;
    if (req.action === ACT.PENDING) return `${t} ${(+req.volume).toFixed(2)} ${req.symbol || this.spec.name} at ${this.fmt(+req.price || 0)}${req.sl ? ' sl: ' + this.fmt(+req.sl) : ''}${req.tp ? ' tp: ' + this.fmt(+req.tp) : ''}`;
    if (req.action === ACT.SLTP) return `modify position #${req.position} sl: ${this.fmt(+req.sl || 0)} tp: ${this.fmt(+req.tp || 0)}`;
    if (req.action === ACT.MODIFY) return `modify order #${req.order}`;
    if (req.action === ACT.REMOVE) return `cancel order #${req.order}`;
    return 'request';
  }

  openPosition(type, vol, price, sl, tp, magic, comment, order, reason, reversal = false) {
    const comm = this.commission(vol);
    const p = { ticket: order.ticket, type, volume: vol, priceOpen: price, sl, tp, time: this.time, msc: this.msc, timeUpdate: this.time, mscUpdate: this.msc, magic, comment, reason, swap: 0, commission: -comm, symbol: this.spec.name, identifier: order.ticket };
    if (!this.acc.hedging && reversal) p.identifier = order.ticket;
    this.positions.push(p);
    order.positionId = p.ticket;
    const d = this.addDeal({ ticket: this.nextDeal++, order: order.ticket, time: this.time, msc: this.msc, type, entry: reversal ? DE.INOUT : DE.IN, magic, reason, positionId: p.identifier, volume: vol, price, commission: -comm, swap: 0, profit: 0, fee: 0, symbol: this.spec.name, comment, sl, tp });
    this.balance -= comm;
    if (this.positions.length > this.stats.maxPositions) this.stats.maxPositions = this.positions.length;
    const [b, s] = this.volumes();
    if (b + s > this.stats.maxLots) this.stats.maxLots = b + s;
    this.log(`deal #${d.ticket} ${TYPE_NAMES[type]} ${vol} ${this.spec.name} at ${this.fmt(price)} done (based on order #${order.ticket})`);
    this.emit(TT.DEAL_ADD, { deal: d });
    this.updateFloating();
    return d;
  }
  closePosition(p, vol, price, reason, order, comment, entry = DE.OUT) {
    const dealType = p.type === 0 ? DT.SELL : DT.BUY;
    const profit = Math.round(this.profitOf(p.type, vol, p.priceOpen, price) * 100) / 100;
    const frac = vol / p.volume;
    const swap = Math.round(p.swap * frac * 100) / 100;
    const comm = entry === DE.OUT_BY ? 0 : this.commission(vol);
    const d = this.addDeal({ ticket: this.nextDeal++, order: order ? order.ticket : 0, time: this.time, msc: this.msc, type: dealType, entry, magic: p.magic, reason, positionId: p.identifier, volume: vol, price, commission: -comm, swap, profit, fee: 0, symbol: this.spec.name, comment, sl: p.sl, tp: p.tp });
    d.openPrice = p.priceOpen; d.openTime = p.time; d.posType = p.type;
    this.balance += profit + swap - comm;
    p.swap -= swap;
    const left = Math.round((p.volume - vol) * 1e8) / 1e8;
    if (left <= 1e-9) {
      const i = this.positions.indexOf(p);
      if (i >= 0) this.positions.splice(i, 1);
      p.volume = 0;
      p.closed = true;
    } else p.volume = left;
    if (order && !order.positionId) order.positionId = p.ticket;
    const how = reason === RS.SL ? 'sl' : reason === RS.TP ? 'tp' : reason === RS.SO ? 'so' : '';
    this.log(`deal #${d.ticket} ${TYPE_NAMES[dealType]} ${vol} ${this.spec.name} at ${this.fmt(price)} done (based on order #${order ? order.ticket : 0})${how ? ' [' + how + ']' : ''}, profit ${profit.toFixed(2)}`);
    this.emit(TT.DEAL_ADD, { deal: d });
    this.updateFloating();
    return d;
  }

  // ------------------------------------------------------------------ tick processing
  /**
   * Called for every tick before the EA's OnTick.
   * gap: true when this tick is the first of a bar that opened beyond the previous price (fills at the tick price).
   */
  tick(bid, ask, time, msc, gap) {
    this.bid = bid; this.ask = ask; this.time = time; this.msc = msc;
    // daily rollover (swaps)
    const day = Math.floor(time / 86400);
    if (this.lastDay >= 0 && day !== this.lastDay && this.positions.length) this.rollover(day);
    this.lastDay = day;
    if (this.orders.length) this.checkOrders(gap);
    if (this.positions.length) this.checkStops(gap);
    this.updateFloating();
    if (this.positions.length) this.checkStopOut();
  }
  rollover(day) {
    const s = this.spec;
    if (!s.swapLong && !s.swapShort) return;
    const dow = new Date(day * 86400000).getUTCDay();
    // swap is charged for the night that just passed; triple on rollover day (Wednesday->Thursday by default)
    const prevDow = (dow + 6) % 7;
    if (prevDow === 6 || prevDow === 0) return; // no rollover charged into Sat/Sun
    const mult = prevDow === (s.swap3day ?? 3) ? 3 : 1;
    for (const p of this.positions) {
      const pts = p.type === 0 ? s.swapLong : s.swapShort;
      const v = s.swapMode === 'money' ? pts * p.volume * mult : pts * s.point * s.contract * p.volume * mult;
      p.swap += Math.round(v * 100) / 100;
    }
  }
  checkOrders(gap) {
    const bid = this.bid, ask = this.ask;
    for (let i = 0; i < this.orders.length; i++) {
      const o = this.orders[i];
      if (o.timeExpiration && this.time >= o.timeExpiration) {
        this.orders.splice(i--, 1);
        o.state = OS.EXPIRED; o.timeDone = this.time; o.mscDone = this.msc;
        this.addHistOrder(o);
        this.log(`order #${o.ticket} ${TYPE_NAMES[o.type]} ${o.volumeCurrent} at ${this.fmt(o.priceOpen)} expired`);
        this.emit(TT.ORDER_DELETE, { order: o });
        continue;
      }
      let hit = false, fill = 0;
      switch (o.type) {
        case OT.BUY_LIMIT: if (ask <= o.priceOpen) { hit = true; fill = gap ? ask : o.priceOpen; } break;
        case OT.BUY_STOP: if (ask >= o.priceOpen) { hit = true; fill = gap ? ask : o.priceOpen; } break;
        case OT.SELL_LIMIT: if (bid >= o.priceOpen) { hit = true; fill = gap ? bid : o.priceOpen; } break;
        case OT.SELL_STOP: if (bid <= o.priceOpen) { hit = true; fill = gap ? bid : o.priceOpen; } break;
        case OT.BUY_STOP_LIMIT:
          if (ask >= o.priceOpen) { o.type = OT.BUY_LIMIT; o.priceOpen = o.priceStopLimit; this.log(`order #${o.ticket} buy stop limit triggered -> buy limit at ${this.fmt(o.priceOpen)}`); this.emit(TT.ORDER_UPDATE, { order: o }); i--; }
          continue;
        case OT.SELL_STOP_LIMIT:
          if (bid <= o.priceOpen) { o.type = OT.SELL_LIMIT; o.priceOpen = o.priceStopLimit; this.log(`order #${o.ticket} sell stop limit triggered -> sell limit at ${this.fmt(o.priceOpen)}`); this.emit(TT.ORDER_UPDATE, { order: o }); i--; }
          continue;
        default: break;
      }
      if (!hit) continue;
      const ptype = o.type % 2 === 0 ? OT.BUY : OT.SELL;
      // margin check at activation
      const inc = this.marginIncrease(ptype, o.volumeCurrent);
      this.orders.splice(i--, 1);
      o.timeDone = this.time; o.mscDone = this.msc;
      if (inc > 0 && this.freeMargin() - inc < 0) {
        o.state = OS.REJECTED;
        this.addHistOrder(o);
        this.journal(`failed to activate order #${o.ticket} ${TYPE_NAMES[o.type]} ${o.volumeCurrent} at ${this.fmt(o.priceOpen)} [No money]`, 'error');
        this.emit(TT.ORDER_DELETE, { order: o });
        continue;
      }
      o.state = OS.FILLED;
      this.addHistOrder(o);
      this.log(`order #${o.ticket} ${TYPE_NAMES[o.type]} ${o.volumeCurrent} at ${this.fmt(o.priceOpen)} triggered`);
      if (!this.acc.hedging && this.positions.length) {
        const res = {};
        this.sendNetting({ type: ptype, sl: o.sl, tp: o.tp, magic: o.magic, comment: o.comment }, res, o.volumeCurrent, () => false);
      } else this.openPosition(ptype, o.volumeCurrent, fill, o.sl, o.tp, o.magic, o.comment, o, RS.EXPERT);
      this.emit(TT.ORDER_DELETE, { order: o });
    }
  }
  checkStops(gap) {
    const bid = this.bid, ask = this.ask;
    for (let i = 0; i < this.positions.length; i++) {
      const p = this.positions[i];
      if (!p.sl && !p.tp) continue;
      let reason = -1, price = 0;
      if (p.type === 0) {
        if (p.sl && bid <= p.sl) { reason = RS.SL; price = gap ? bid : p.sl; }
        else if (p.tp && bid >= p.tp) { reason = RS.TP; price = gap ? bid : p.tp; }
      } else {
        if (p.sl && ask >= p.sl) { reason = RS.SL; price = gap ? ask : p.sl; }
        else if (p.tp && ask <= p.tp) { reason = RS.TP; price = gap ? ask : p.tp; }
      }
      if (reason < 0) continue;
      const otype = p.type === 0 ? OT.SELL : OT.BUY;
      const o = { ticket: this.nextOrder++, type: otype, state: OS.FILLED, volumeInitial: p.volume, volumeCurrent: 0, priceOpen: price, priceStopLimit: 0, sl: 0, tp: 0, timeSetup: this.time, mscSetup: this.msc, timeExpiration: 0, typeTime: 0, typeFilling: 0, magic: p.magic, comment: (reason === RS.SL ? 'sl ' : 'tp ') + this.fmt(reason === RS.SL ? p.sl : p.tp), positionId: p.ticket, reason, timeDone: this.time, mscDone: this.msc, symbol: this.spec.name };
      this.addHistOrder(o);
      this.closePosition(p, p.volume, price, reason, o, o.comment);
      i--;
    }
  }
  checkStopOut() {
    const m = this.margin();
    if (m <= 0) return;
    let lvl = this.equity() / m * 100;
    if (lvl < this.stats.minMarginLevel) this.stats.minMarginLevel = lvl;
    if (this.acc.marginCall && lvl <= this.acc.marginCall && !this._mc) { this._mc = true; this.stats.marginCalls++; this.journal(`margin call (margin level ${lvl.toFixed(2)}%)`, 'warn'); }
    if (lvl > (this.acc.marginCall || 0)) this._mc = false;
    const so = this.acc.stopOut || 0;
    let guard = 0;
    while (this.positions.length && lvl <= so && guard++ < 10000) {
      // close the most unprofitable position
      let worst = null, wp = Infinity;
      for (const p of this.positions) { const pr = this.posProfit(p); if (pr < wp) { wp = pr; worst = p; } }
      const price = worst.type === 0 ? this.bid : this.ask;
      const otype = worst.type === 0 ? OT.SELL : OT.BUY;
      const o = { ticket: this.nextOrder++, type: otype, state: OS.FILLED, volumeInitial: worst.volume, volumeCurrent: 0, priceOpen: price, priceStopLimit: 0, sl: 0, tp: 0, timeSetup: this.time, mscSetup: this.msc, timeExpiration: 0, typeTime: 0, typeFilling: 0, magic: worst.magic, comment: 'so ' + lvl.toFixed(2) + '%', positionId: worst.ticket, reason: RS.SO, timeDone: this.time, mscDone: this.msc, symbol: this.spec.name };
      this.addHistOrder(o);
      this.journal(`stop out triggered: margin level ${lvl.toFixed(2)}% <= ${so}%, closing position #${worst.ticket}`, 'error');
      this.stats.stopOuts++;
      this.closePosition(worst, worst.volume, price, RS.SO, o, o.comment);
      const mm = this.margin();
      lvl = mm > 0 ? this.equity() / mm * 100 : Infinity;
    }
  }

  /** close everything at the end of the test (MT5 closes open positions at the last price) */
  closeAll(reasonText = 'end of test') {
    for (const p of [...this.positions]) {
      const otype = p.type === 0 ? OT.SELL : OT.BUY;
      const price = p.type === 0 ? this.bid : this.ask;
      const o = { ticket: this.nextOrder++, type: otype, state: OS.FILLED, volumeInitial: p.volume, volumeCurrent: 0, priceOpen: price, priceStopLimit: 0, sl: 0, tp: 0, timeSetup: this.time, mscSetup: this.msc, timeExpiration: 0, typeTime: 0, typeFilling: 0, magic: p.magic, comment: reasonText, positionId: p.ticket, reason: RS.CLIENT, timeDone: this.time, mscDone: this.msc, symbol: this.spec.name };
      this.addHistOrder(o);
      this.closePosition(p, p.volume, price, RS.CLIENT, o, reasonText);
    }
    for (const o of [...this.orders]) {
      o.state = OS.CANCELED; o.timeDone = this.time; o.mscDone = this.msc;
      this.addHistOrder(o);
    }
    this.orders.length = 0;
  }

  // ------------------------------------------------------------------ history selection
  histSelect(from, to) {
    const D = this.deals;
    let lo = 0, hi = D.length;
    // deals are in chronological order
    let a = 0, b = D.length;
    while (a < b) { const m = (a + b) >> 1; if (D[m].time < from) a = m + 1; else b = m; }
    lo = a;
    a = lo; b = D.length;
    while (a < b) { const m = (a + b) >> 1; if (D[m].time <= to) a = m + 1; else b = m; }
    hi = a;
    const O = this.hOrders;
    let oa = 0, ob = O.length;
    // history orders sorted by insertion (time done); use timeSetup filter
    const ol = [];
    for (let i = 0; i < O.length; i++) { const o = O[i]; if (o.timeSetup >= from && o.timeSetup <= to) ol.push(o); }
    void oa; void ob;
    this.hsel = { lo, hi, list: null, olist: ol };
    return true;
  }
  histSelectByPosition(id) {
    this.hsel = { lo: 0, hi: 0, list: this.deals.filter((d) => d.positionId === id), olist: this.hOrders.filter((o) => o.positionId === id) };
    return true;
  }
  histDealsTotal() { const s = this.hsel; return s.list ? s.list.length : s.hi - s.lo; }
  histDealAt(i) { const s = this.hsel; if (s.list) return s.list[i] || null; return i >= 0 && s.lo + i < s.hi ? this.deals[s.lo + i] : null; }
  histDealAccessible(ticket) {
    const d = this.dealByTicket.get(ticket);
    if (!d) return null;
    if (this.acc.lenientHistory) return d;
    const s = this.hsel;
    if (s.list) return s.list.includes(d) ? d : null;
    return d.idx >= s.lo && d.idx < s.hi ? d : null;
  }
  histDealSelect(ticket) {
    const d = this.dealByTicket.get(ticket);
    if (!d) return false;
    this.hsel = { ...this.hsel, list: [d], lo: 0, hi: 0 };
    return true;
  }
  histOrdersTotal() { return this.hsel.olist ? this.hsel.olist.length : 0; }
  histOrderAt(i) { const l = this.hsel.olist; return l && l[i] ? l[i] : null; }
  histOrderAccessible(ticket) {
    const o = this.hOrderByTicket.get(ticket);
    if (!o) return null;
    if (this.acc.lenientHistory) return o;
    const l = this.hsel.olist;
    return l && l.includes(o) ? o : null;
  }
  histOrderSelect(ticket) {
    const o = this.hOrderByTicket.get(ticket);
    if (!o) return false;
    this.hsel = { ...this.hsel, olist: [o] };
    return true;
  }
}
