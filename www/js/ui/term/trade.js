// Trade tab: account state, open positions and pending orders (MT5 style)
import { h, toast, menu, confirmBox, haptic } from '../dom.js';
import { ic } from '../icons.js';
import { MT_SVG } from './mticons.js';
import { ACT, RC_AR } from '../../term/account.js';
import { money, vol, fp, tstr, TYPE_EN, typeCls, plClass } from '../../term/fmt.js';
import { CashPage } from './pages.js';

export class TradeView {
  constructor(app) {
    this.app = app;
    this.open = new Set();
    this.sort = 'time';
    this.el = h('section', { class: 'tv hidden', id: 'tv-t' });
    this.el.append(h('header', { class: 'thead mthead' }, h('button', { class: 'ib', html: MT_SVG.menu, onclick: () => this.app.openDrawer() }), h('h1', {}, 'التداول'), h('span', { class: 'demo-tag' }, 'تدريبي'),
      h('button', { class: 'ib', title: 'ترتيب', html: ic('sort'), onclick: () => this.pickSort() }),
      h('button', { class: 'ib', title: 'عمليات جماعية', html: ic('dots'), onclick: () => this.bulk() }),
      h('button', { class: 'ib', title: 'أمر جديد', html: ic('plus'), onclick: () => this.app.openOrder({ symbol: this.app.T.chart.symbol }) })));
    this.body = h('div', { class: 'tbody' });
    this.el.append(this.body);
    // account block
    this.plEl = h('b'); this.ccyEl = h('span');
    this.kv = {};
    const row = (k, label) => { const v = h('span', { class: 'v' }); this.kv[k] = v; return h('div', { class: 'kv' }, h('span', { class: 'k' }, label), h('span', { class: 'dots' }), v); };
    this.accBox = h('div', { class: 'acc-top' }, h('div', { class: 'acc-pl' }, this.plEl, this.ccyEl),
      row('balance', 'الرصيد:'), row('equity', 'حقوق الملكية:'), row('margin', 'الهامش:'), row('free', 'الهامش الحر:'), row('level', 'مستوى الهامش (%):'));
    this.posHead = h('div', { class: 'lhead' });
    this.posList = h('div');
    this.ordHead = h('div', { class: 'lhead' });
    this.ordList = h('div');
    this.body.append(this.accBox, this.posHead, this.posList, this.ordHead, this.ordList);
    this.items = new Map();
  }
  show() { this.sig = ''; this.frame(new Set(), 0, true); }
  pickSort() {
    menu('ترتيب الصفقات', [
      { label: 'حسب وقت الفتح', value: 'time', icon: ic('clock') },
      { label: 'حسب الرمز', value: 'symbol', icon: ic('quotes') },
      { label: 'حسب الربح', value: 'profit', icon: ic('money') },
      { label: 'حسب النوع', value: 'type', icon: ic('sort') },
    ]).then((v) => { if (v) { this.sort = v; this.sig = ''; this.frame(new Set(), 0, true); } });
  }
  frame(dirty, ts, force) {
    if (!force && ts - (this._t || 0) < 200) return;
    this._t = ts;
    const A = this.app, acc = A.account;
    if (!acc) return;
    acc.updateFloating();
    const ccy = acc.ccy;
    const pl = acc.floating;
    this.plEl.textContent = money(pl);
    this.plEl.className = plClass(pl);
    this.ccyEl.textContent = ccy;
    const m = acc.margin();
    this.kv.balance.textContent = money(acc.balance);
    this.kv.equity.textContent = money(acc.equity());
    this.kv.margin.textContent = money(m);
    this.kv.free.textContent = money(acc.freeMargin());
    this.kv.level.textContent = m > 0 ? money(acc.marginLevel()) : '—';
    // rebuild lists when the set of tickets changes
    const sig = acc.positions.map((p) => p.ticket + ':' + p.volume + ':' + p.sl + ':' + p.tp).join(',') + '|' + acc.orders.map((o) => o.ticket + ':' + o.priceOpen + ':' + o.type + ':' + o.sl + ':' + o.tp).join(',') + '|' + this.sort + '|' + [...this.open].join(',');
    if (sig !== this.sig) { this.sig = sig; this.build(); }
    for (const p of acc.positions) {
      const it = this.items.get('p' + p.ticket);
      if (!it) continue;
      const f = A.market.feed(p.symbol);
      const d = f ? f.spec.digits : 2;
      it.cur.textContent = fp(p.priceCurrent, d);
      it.pl.textContent = money(p.profit);
      it.pl.className = 'pl ' + plClass(p.profit);
      if (it.swap) it.swap.textContent = money(p.swap);
    }
    for (const o of acc.orders) {
      const it = this.items.get('o' + o.ticket);
      if (!it) continue;
      const q = A.market.quote(o.symbol);
      if (q) it.cur.textContent = fp(o.type % 2 === 0 ? q.ask : q.bid, q.spec.digits);
    }
  }
  sorted(list) {
    const s = this.sort;
    const L = list.slice();
    if (s === 'symbol') L.sort((a, b) => a.symbol.localeCompare(b.symbol) || a.time - b.time);
    else if (s === 'profit') L.sort((a, b) => (b.profit || 0) - (a.profit || 0));
    else if (s === 'type') L.sort((a, b) => a.type - b.type);
    return L;
  }
  build() {
    const A = this.app, acc = A.account;
    this.items.clear();
    this.posList.innerHTML = ''; this.ordList.innerHTML = '';
    this.posHead.innerHTML = ''; this.ordHead.innerHTML = '';
    this.posHead.append(h('span', {}, 'المراكز'), h('span', { class: 'cnt' }, String(acc.positions.length)), h('span', { class: 'spacer' }));
    this.ordHead.append(h('span', {}, 'الأوامر'), h('span', { class: 'cnt' }, String(acc.orders.length)), h('span', { class: 'spacer' }));
    if (!acc.positions.length) this.posList.append(h('div', { class: 'empty-l' }, 'لا توجد صفقات مفتوحة'));
    for (const p of this.sorted(acc.positions)) {
      const f = A.market.feed(p.symbol);
      const d = f ? f.spec.digits : 2;
      const key = 'p' + p.ticket;
      const cur = h('span'), pl = h('span', { class: 'pl' }), swap = h('b');
      const isOpen = this.open.has(key);
      const el = h('div', { class: 'pos' + (isOpen ? ' open' : '') },
        h('div', { class: 'r1' }, h('span', { class: 'nm' }, A.symLabel(p.symbol) + ', ', h('i', { class: typeCls(p.type) }, TYPE_EN[p.type] + ' ' + vol(p.volume))), pl),
        h('div', { class: 'r2' }, h('span', {}, fp(p.priceOpen, d) + ' → '), cur, h('span', { class: 'sp' })),
        isOpen ? h('div', { class: 'det' },
          h('div', { class: 'grid' },
            h('div', {}, 'S/L:', h('b', {}, p.sl ? fp(p.sl, d) : '—')), h('div', {}, 'T/P:', h('b', {}, p.tp ? fp(p.tp, d) : '—')),
            h('div', {}, 'التبادل:', swap), h('div', {}, 'العمولة:', h('b', {}, money(p.commission || 0))),
            h('div', {}, 'الفتح:', h('b', {}, tstr(p.time))), h('div', {}, 'التذكرة:', h('b', {}, '#' + p.ticket))),
          h('div', { class: 'acts' },
            h('button', { class: 'cl', onclick: (e) => { e.stopPropagation(); this.close(p); } }, 'إغلاق'),
            h('button', { onclick: (e) => { e.stopPropagation(); A.openOrder({ mode: 'modify', ticket: p.ticket }); } }, 'تعديل'),
            h('button', { onclick: (e) => { e.stopPropagation(); A.openOrder({ symbol: p.symbol }); } }, 'أمر جديد'),
            h('button', { onclick: (e) => { e.stopPropagation(); A.showChart(p.symbol); } }, 'الرسم'))) : null);
      el.onclick = () => { if (this.open.has(key)) this.open.delete(key); else this.open.add(key); this.sig = ''; this.frame(new Set(), 0, true); };
      el.oncontextmenu = (e) => e.preventDefault();
      longPress(el, () => this.posMenu(p));
      this.items.set(key, { el, cur, pl, swap });
      this.posList.append(el);
    }
    if (!acc.orders.length) this.ordList.append(h('div', { class: 'empty-l' }, 'لا توجد أوامر معلقة'));
    for (const o of this.sorted(acc.orders.map((x) => ({ ...x, time: x.timeSetup, _o: x })))) {
      const oo = o._o;
      const f = A.market.feed(oo.symbol);
      const d = f ? f.spec.digits : 2;
      const key = 'o' + oo.ticket;
      const cur = h('span');
      const isOpen = this.open.has(key);
      const el = h('div', { class: 'pos' + (isOpen ? ' open' : '') },
        h('div', { class: 'r1' }, h('span', { class: 'nm' }, A.symLabel(oo.symbol) + ', ', h('i', { class: typeCls(oo.type) }, TYPE_EN[oo.type] + ' ' + vol(oo.volumeCurrent))), h('span', { class: 'pl', style: { fontSize: '12.5px', color: 'var(--fg3)', fontWeight: 500 } }, 'placed')),
        h('div', { class: 'r2' }, h('span', {}, 'at ' + fp(oo.priceOpen, d) + (oo.priceStopLimit ? ' (' + fp(oo.priceStopLimit, d) + ')' : '') + ' → '), cur, h('span', { class: 'sp' })),
        isOpen ? h('div', { class: 'det' },
          h('div', { class: 'grid' },
            h('div', {}, 'S/L:', h('b', {}, oo.sl ? fp(oo.sl, d) : '—')), h('div', {}, 'T/P:', h('b', {}, oo.tp ? fp(oo.tp, d) : '—')),
            h('div', {}, 'الوضع:', h('b', {}, tstr(oo.timeSetup))), h('div', {}, 'الانتهاء:', h('b', {}, oo.timeExpiration ? tstr(oo.timeExpiration) : 'GTC')),
            h('div', {}, 'التذكرة:', h('b', {}, '#' + oo.ticket))),
          h('div', { class: 'acts' },
            h('button', { onclick: (e) => { e.stopPropagation(); A.openOrder({ mode: 'modify-order', ticket: oo.ticket }); } }, 'تعديل'),
            h('button', { class: 'cl', onclick: (e) => { e.stopPropagation(); this.cancel(oo); } }, 'حذف'),
            h('button', { onclick: (e) => { e.stopPropagation(); A.showChart(oo.symbol); } }, 'الرسم'))) : null);
      el.onclick = () => { if (this.open.has(key)) this.open.delete(key); else this.open.add(key); this.sig = ''; this.frame(new Set(), 0, true); };
      el.oncontextmenu = (e) => e.preventDefault();
      longPress(el, () => this.ordMenu(oo));
      this.items.set(key, { el, cur });
      this.ordList.append(el);
    }
  }
  close(p) { this.app.openOrder({ mode: 'close', ticket: p.ticket }); }
  cancel(o) {
    const r = this.app.trade({ action: ACT.REMOVE, order: o.ticket });
    toast(r.ok ? `تم حذف الأمر #${o.ticket}` : 'تعذر الحذف: ' + (RC_AR[r.retcode] || r.comment));
  }
  async posMenu(p) {
    haptic(10);
    const A = this.app;
    const opp = A.account.positions.filter((x) => x.symbol === p.symbol && x.type !== p.type);
    const v = await menu(`#${p.ticket} ${p.symbol} ${TYPE_EN[p.type]} ${vol(p.volume)}`, [
      { label: 'إغلاق الصفقة', value: 'close', icon: ic('xmark') },
      { label: 'تعديل الصفقة', value: 'modify', icon: ic('edit2') },
      opp.length ? { label: 'إغلاق مقابل صفقة معاكسة (Close By)', value: 'by', icon: ic('sort') } : null,
      { label: 'أمر جديد', value: 'new', icon: ic('neworder') },
      { label: 'الرسم البياني', value: 'chart', icon: ic('candles2') },
    ]);
    if (v === 'close') this.close(p);
    else if (v === 'modify') A.openOrder({ mode: 'modify', ticket: p.ticket });
    else if (v === 'new') A.openOrder({ symbol: p.symbol });
    else if (v === 'chart') A.showChart(p.symbol);
    else if (v === 'by') {
      const w = await menu('إغلاق مقابل', opp.map((x) => ({ label: `#${x.ticket} ${TYPE_EN[x.type]} ${vol(x.volume)} at ${x.priceOpen}`, value: x.ticket, icon: ic('sort') })));
      if (w) { const r = A.trade({ action: ACT.CLOSE_BY, position: p.ticket, position_by: w }); toast(r.ok ? 'تم الإغلاق المتقابل' : (RC_AR[r.retcode] || r.comment)); }
    }
  }
  async ordMenu(o) {
    haptic(10);
    const A = this.app;
    const v = await menu(`#${o.ticket} ${o.symbol} ${TYPE_EN[o.type]}`, [
      { label: 'تعديل الأمر', value: 'modify', icon: ic('edit2') },
      { label: 'حذف الأمر', value: 'del', icon: ic('trash') },
      { label: 'الرسم البياني', value: 'chart', icon: ic('candles2') },
    ]);
    if (v === 'modify') A.openOrder({ mode: 'modify-order', ticket: o.ticket });
    else if (v === 'del') this.cancel(o);
    else if (v === 'chart') A.showChart(o.symbol);
  }
  async bulk() {
    const A = this.app, acc = A.account;
    const v = await menu('عمليات جماعية', [
      { label: 'إغلاق كل الصفقات', value: 'all', icon: ic('xmark') },
      { label: 'إغلاق الصفقات الرابحة', value: 'win', icon: ic('arrowup') },
      { label: 'إغلاق الصفقات الخاسرة', value: 'loss', icon: ic('arrowdn') },
      { label: 'إغلاق كل صفقات الشراء', value: 'buys', icon: ic('tradeup') },
      { label: 'إغلاق كل صفقات البيع', value: 'sells', icon: ic('tradeup') },
      { label: 'حذف كل الأوامر المعلقة', value: 'orders', icon: ic('trash') },
      { label: 'إيداع / سحب', value: 'cash', icon: ic('money') },
    ]);
    if (!v) return;
    if (v === 'cash') { A.openPage(new CashPage(A)); return; }
    if (v === 'orders') {
      if (!acc.orders.length) { toast('لا توجد أوامر'); return; }
      if (!(await confirmBox(`حذف ${acc.orders.length} أمر معلق؟`, 'حذف', true))) return;
      const n = acc.cancelWhere(() => true); A._accDirty = true; A.saveSoon(); toast(`تم حذف ${n} أمر`); return;
    }
    const F = { all: () => true, win: (p) => p.profit > 0, loss: (p) => p.profit < 0, buys: (p) => p.type === 0, sells: (p) => p.type === 1 }[v];
    const list = acc.positions.filter(F);
    if (!list.length) { toast('لا توجد صفقات مطابقة'); return; }
    if (!(await confirmBox(`إغلاق ${list.length} صفقة؟ مجموع الربح الحالي ${money(list.reduce((s, p) => s + p.profit, 0))} ${acc.ccy}`, 'إغلاق', true))) return;
    const r = acc.closeWhere(F);
    A._accDirty = true; A.sound('ok'); A.saveSoon();
    toast(`أُغلقت ${r.n} صفقة${r.fails ? ` · تعذر ${r.fails}` : ''}`);
  }
}

export function longPress(el, fn, ms = 480) {
  let t = 0, x = 0, y = 0;
  el.addEventListener('pointerdown', (e) => { x = e.clientX; y = e.clientY; clearTimeout(t); t = setTimeout(() => { el._lp = true; fn(); }, ms); });
  el.addEventListener('pointermove', (e) => { if (Math.hypot(e.clientX - x, e.clientY - y) > 8) clearTimeout(t); });
  el.addEventListener('pointerup', () => clearTimeout(t));
  el.addEventListener('pointercancel', () => clearTimeout(t));
  el.addEventListener('click', (e) => { if (el._lp) { el._lp = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}
