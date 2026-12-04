// History tab: closed positions, orders and deals with period filter and summary (MT5 style)
import { h, sheet, menu } from '../dom.js';
import { ic } from '../icons.js';
import { MT_SVG } from './mticons.js';
import { DT, DE, OS, RS } from '../../term/account.js';
import { money, vol, fp, tstr, TYPE_EN, typeCls, plClass, p2 } from '../../term/fmt.js';

const PERIODS = [['day', 'اليوم'], ['week', 'الأسبوع'], ['month', 'الشهر'], ['3m', '3 أشهر'], ['all', 'الكل'], ['custom', 'مخصص']];
const STATE_EN = ['started', 'placed', 'canceled', 'partial', 'filled', 'rejected', 'expired'];
const REASON = { 0: '', 1: '', 2: '', 3: '[expert]', 4: '[sl]', 5: '[tp]', 6: '[so]' };

export class HistoryView {
  constructor(app) {
    this.app = app;
    this.mode = 'pos';
    this.period = 'all';
    this.symbol = '';
    this.custom = null;
    this.open = new Set();
    this.el = h('section', { class: 'tv hidden', id: 'tv-h' });
    this.symBtn = h('button', { class: 'ib', title: 'الرمز', html: ic('filter'), onclick: () => this.pickSymbol() });
    this.el.append(h('header', { class: 'thead mthead' }, h('button', { class: 'ib', html: MT_SVG.menu, onclick: () => this.app.openDrawer() }), h('h1', {}, 'السجل'), h('span', { class: 'demo-tag' }, 'تدريبي'), this.symBtn,
      h('button', { class: 'ib', title: 'الفترة', html: ic('calendar'), onclick: () => this.pickCustom() })));
    this.seg = h('div', { class: 'seg' });
    this.chips = h('div', { class: 'pchips' });
    this.sum = h('div', { class: 'hsum' });
    this.list = h('div');
    this.body = h('div', { class: 'tbody' }, h('div', { class: 'hseg' }, this.seg), this.chips, this.sum, this.list);
    this.el.append(this.body);
  }
  show() { this.sig = ''; this.render(); }
  range() {
    const now = Math.floor(this.app.market.clock / 1000);
    const day = Math.floor(now / 86400) * 86400;
    switch (this.period) {
      case 'day': return [day, Infinity];
      case 'week': { const dow = new Date(day * 1000).getUTCDay(); return [day - ((dow + 6) % 7) * 86400, Infinity]; }
      case 'month': { const d = new Date(now * 1000); return [Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000, Infinity]; }
      case '3m': return [now - 90 * 86400, Infinity];
      case 'custom': return this.custom || [-Infinity, Infinity];
      default: return [-Infinity, Infinity];
    }
  }
  frame(dirty, ts) {
    if (ts - (this._t || 0) < 600) return;
    this._t = ts;
    const acc = this.app.account;
    const sig = acc.deals.length + '|' + acc.hOrders.length;
    if (sig !== this.sig) this.render();
  }
  render() {
    const A = this.app, acc = A.account;
    this.sig = acc.deals.length + '|' + acc.hOrders.length;
    this.seg.innerHTML = '';
    for (const [k, l] of [['pos', 'المراكز'], ['ord', 'الأوامر'], ['deal', 'الصفقات']]) this.seg.append(h('button', { class: this.mode === k ? 'on' : '', onclick: () => { this.mode = k; this.render(); } }, l));
    this.chips.innerHTML = '';
    for (const [k, l] of PERIODS) this.chips.append(h('button', { class: 'chip' + (this.period === k ? ' on' : ''), onclick: () => { if (k === 'custom') this.pickCustom(); else { this.period = k; this.render(); } } }, l));
    if (this.symbol) this.chips.prepend(h('button', { class: 'chip on', onclick: () => { this.symbol = ''; this.render(); } }, this.symbol + ' ✕'));
    const [from, to] = this.range();
    const symOk = (s) => !this.symbol || s === this.symbol;
    const ccy = acc.ccy;
    // summary
    const S = acc.summary(from, to);
    let profit = 0, swap = 0, comm = 0;
    for (const d of acc.deals) { if (d.type > 1 || d.time < from || d.time > to || !symOk(d.symbol)) continue; profit += d.profit; swap += d.swap; comm += d.commission; }
    const kv = (k, v, cls = '') => h('div', { class: 'kv' }, h('span', { class: 'k' }, k), h('span', { class: 'dots' }), h('span', { class: 'v ' + cls }, v));
    this.sum.innerHTML = '';
    if (this.mode === 'ord') {
      const L = acc.hOrders.filter((o) => (o.timeDone || o.timeSetup) >= from && (o.timeDone || o.timeSetup) <= to && symOk(o.symbol));
      this.sum.append(kv('منفّذة:', String(L.filter((o) => o.state === OS.FILLED).length)), kv('ملغاة:', String(L.filter((o) => o.state === OS.CANCELED || o.state === OS.EXPIRED || o.state === OS.REJECTED).length)), kv('المجموع:', String(L.length)));
    } else {
      this.sum.append(...[kv('الربح:', money(profit), plClass(profit)), kv('الإيداع:', money(S.deposit)), S.withdrawal ? kv('السحب:', money(S.withdrawal)) : null, kv('التبادل:', money(swap)), kv('العمولة:', money(comm)), kv('الرصيد:', money(acc.balance) + ' ' + ccy)].filter(Boolean));
    }
    // list
    this.list.innerHTML = '';
    const rows = [];
    const mf = (s) => A.market.feed(s);
    const dg = (s) => (mf(s) ? mf(s).spec.digits : A.spec(s).digits);
    if (this.mode === 'pos') {
      const L = acc.closedPositions(from, to).filter((p) => symOk(p.symbol)).reverse();
      for (const p of L) {
        const d = dg(p.symbol), key = 'p' + p.id;
        const net = p.profit;
        rows.push(this.row(key,
          [p.symbol + ', ', h('i', { class: typeCls(p.type) }, TYPE_EN[p.type] + ' ' + vol(p.volume))], tstr(p.timeClose),
          `${fp(p.priceOpen, d)} → ${fp(p.priceClose, d)}${REASON[p.reason] ? ' ' + REASON[p.reason] : ''}`, money(net), plClass(net),
          [['الفتح', tstr(p.timeOpen)], ['الإغلاق', tstr(p.timeClose)], ['S/L', p.sl ? fp(p.sl, d) : '—'], ['T/P', p.tp ? fp(p.tp, d) : '—'], ['التبادل', money(p.swap)], ['العمولة', money(p.commission)], ['المعرف', '#' + p.id]]));
      }
    } else if (this.mode === 'ord') {
      const L = acc.hOrders.filter((o) => (o.timeDone || o.timeSetup) >= from && (o.timeDone || o.timeSetup) <= to && symOk(o.symbol)).slice().reverse();
      for (const o of L) {
        const d = dg(o.symbol), key = 'o' + o.ticket;
        const pend = o.type >= 2 && o.type <= 7;
        rows.push(this.row(key,
          [o.symbol + ', ', h('i', { class: typeCls(o.type) }, TYPE_EN[o.type] + ' ' + vol(o.volumeInitial))], tstr(o.timeDone || o.timeSetup),
          `${pend ? 'at ' + fp(o.priceOpen, d) : o.type === 8 ? (o.comment || '') : 'at market'}${o.comment && o.type !== 8 ? ' ' + o.comment : ''}`, STATE_EN[o.state] || '', o.state === OS.FILLED ? '' : 'dim',
          [['الوضع', tstr(o.timeSetup)], ['التنفيذ', o.timeDone ? tstr(o.timeDone) : '—'], ['S/L', o.sl ? fp(o.sl, d) : '—'], ['T/P', o.tp ? fp(o.tp, d) : '—'], ['التذكرة', '#' + o.ticket]]));
      }
    } else {
      const L = acc.deals.filter((x) => x.time >= from && x.time <= to && (x.type > 1 ? !this.symbol : symOk(x.symbol))).slice().reverse();
      for (const x of L) {
        const key = 'd' + x.ticket;
        if (x.type === DT.BALANCE) { rows.push(this.row(key, [h('b', {}, 'Balance')], tstr(x.time), x.comment || '', money(x.profit), plClass(x.profit), [['الصفقة', '#' + x.ticket]])); continue; }
        const d = dg(x.symbol);
        const ent = x.entry === DE.IN ? 'in' : x.entry === DE.OUT ? 'out' : x.entry === DE.INOUT ? 'in/out' : 'out by';
        const net = x.profit + x.swap + x.commission;
        rows.push(this.row(key,
          [x.symbol + ', ', h('i', { class: typeCls(x.type) }, TYPE_EN[x.type] + ' ' + ent + ' ' + vol(x.volume))], tstr(x.time),
          `at ${fp(x.price, d)}${x.reason === RS.SL ? ' [sl]' : x.reason === RS.TP ? ' [tp]' : x.reason === RS.SO ? ' [so]' : ''}`, x.entry === DE.IN ? (x.commission ? money(x.commission) : '') : money(net), x.entry === DE.IN ? '' : plClass(net),
          [['الصفقة', '#' + x.ticket], ['الأمر', '#' + x.order], ['المركز', '#' + x.positionId], ['الربح', money(x.profit)], ['التبادل', money(x.swap)], ['العمولة', money(x.commission)]]));
      }
    }
    if (!rows.length) this.list.append(h('div', { class: 'empty-l' }, 'لا يوجد سجل في هذه الفترة'));
    const MAX = 400;
    for (const r of rows.slice(0, MAX)) this.list.append(r);
    if (rows.length > MAX) this.list.append(h('div', { class: 'empty-l' }, `يُعرض آخر ${MAX} من ${rows.length} — اختر فترة أقصر`));
  }
  row(key, name, time, line2, right, cls, details) {
    const isOpen = this.open.has(key);
    const el = h('div', { class: 'hrow' + (isOpen ? ' open' : '') },
      h('div', { class: 'r1' }, h('span', { class: 'nm' }, ...name), h('span', { class: 'tm' }, time)),
      h('div', { class: 'r2' }, h('span', {}, line2), h('span', { class: 'sp' }), h('span', { class: 'pl ' + (cls || '') }, right)),
      h('div', { class: 'det' }, details.map(([k, v]) => h('div', {}, h('span', {}, k), h('b', { class: 'ltr' }, v)))));
    el.onclick = () => { if (this.open.has(key)) this.open.delete(key); else this.open.add(key); el.classList.toggle('open'); };
    return el;
  }
  async pickSymbol() {
    const A = this.app;
    const syms = [...new Set(A.account.deals.filter((d) => d.symbol).map((d) => d.symbol))];
    const v = await menu('تصفية حسب الرمز', [{ label: 'كل الرموز', value: '*', icon: ic('quotes') }, ...syms.map((s) => ({ label: s, value: s, icon: ic('candles2') }))]);
    if (v) { this.symbol = v === '*' ? '' : v; this.render(); }
  }
  pickCustom() {
    const clk = new Date(this.app.market.clock);
    const iso = (d) => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
    const a = h('input', { type: 'date', value: iso(new Date(clk.getTime() - 30 * 86400000)) });
    const b = h('input', { type: 'date', value: iso(clk) });
    const s = sheet({
      title: 'فترة مخصصة', body: h('div', { class: 'grid2' }, h('div', { class: 'field' }, h('label', {}, 'من'), a), h('div', { class: 'field' }, h('label', {}, 'إلى'), b)),
      footer: [h('button', { class: 'btn pri', style: { flex: 1 }, onclick: () => {
        const f = Date.parse(a.value + 'T00:00:00Z') / 1000, t = Date.parse(b.value + 'T23:59:59Z') / 1000;
        if (isFinite(f) && isFinite(t)) { this.custom = [f, t]; this.period = 'custom'; s.close(); this.render(); }
      } }, 'تطبيق')],
    });
  }
}
