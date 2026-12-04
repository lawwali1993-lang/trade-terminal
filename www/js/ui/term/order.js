// Order screen (new order / modify position / close position / modify pending order) with live tick chart
import { h, menu, toast, haptic } from '../dom.js';
import { ic } from '../icons.js';
import { ACT, OT, RC_AR } from '../../term/account.js';
import { priceHTML, money, vol, fp, TYPE_EN } from '../../term/fmt.js';

const TYPES = [
  [-1, 'تنفيذ فوري (Market Execution)'], [OT.BUY_LIMIT, 'Buy Limit'], [OT.SELL_LIMIT, 'Sell Limit'], [OT.BUY_STOP, 'Buy Stop'], [OT.SELL_STOP, 'Sell Stop'], [OT.BUY_STOP_LIMIT, 'Buy Stop Limit'], [OT.SELL_STOP_LIMIT, 'Sell Stop Limit'],
];
const back = () => ic('chev').replace('<svg', '<svg style="transform:scaleX(-1)"');

/** numeric stepper: [-big][-][input][+][+big]; hold to repeat */
function stepper({ value, step, bigStep, digits, placeholder, onChange, init }) {
  const inp = h('input', { type: 'number', inputmode: 'decimal', step: String(step), placeholder: placeholder || '', value: value ? (+value).toFixed(digits) : '' });
  const set = (v) => { inp.value = v > 0 ? (+v).toFixed(digits) : ''; onChange && onChange(v > 0 ? +inp.value : 0); };
  const bump = (d) => { let v = +inp.value; if (!(v > 0)) { v = init ? init() : 0; if (!(v > 0)) return; set(v); return; } set(Math.max(0, Math.round((v + d) / step) * step)); };
  const btn = (label, d) => {
    const b = h('button', {}, label);
    let t = 0, n = 0;
    const stop = () => { clearTimeout(t); t = 0; };
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); bump(d); n = 0; haptic(4); const rep = () => { n++; bump(n > 12 ? d * 5 : d); t = setTimeout(rep, n > 12 ? 60 : 110); }; t = setTimeout(rep, 420); });
    b.addEventListener('pointerup', stop); b.addEventListener('pointerleave', stop); b.addEventListener('pointercancel', stop);
    return b;
  };
  inp.addEventListener('input', () => onChange && onChange(+inp.value > 0 ? +inp.value : 0));
  const el = h('div', { class: 'stepper' }, bigStep ? btn('−' + bigLabel(bigStep, digits), -bigStep) : null, btn('−', -step), inp, btn('+', step), bigStep ? btn('+' + bigLabel(bigStep, digits), bigStep) : null);
  return { el, inp, set, get: () => (+inp.value > 0 ? +inp.value : 0) };
}
const bigLabel = (v, d) => (+v).toFixed(Math.min(2, d));

export class OrderPage {
  constructor(app, opts = {}) {
    this.app = app;
    this.opts = opts;
    const acc = app.account;
    this.mode = opts.mode || 'new';
    if (this.mode === 'modify' || this.mode === 'close') { this.pos = acc.positions.find((p) => p.ticket === opts.ticket); this.symbol = this.pos ? this.pos.symbol : opts.symbol; }
    else if (this.mode === 'modify-order') { this.ord = acc.orders.find((o) => o.ticket === opts.ticket); this.symbol = this.ord ? this.ord.symbol : opts.symbol; }
    else this.symbol = opts.symbol || app.T.chart.symbol;
    this.type = opts.type ?? -1;
    this.el = h('section', { class: 'page' });
    this.titleEl = h('h1');
    this.el.append(h('header', { class: 'thead' }, h('button', { class: 'ib', html: back(), onclick: () => app.closePage() }), this.titleEl));
    this.body = h('div', { class: 'pbody ord' });
    this.btns = h('div', { class: 'obtns' });
    this.el.append(this.body, this.btns);
    this.build();
  }
  get feed() { return this.app.market.feed(this.symbol); }
  get spec() { return this.app.spec(this.symbol); }
  show() { this.app.ensureFeed(this.symbol).then(() => { this.frame(new Set([this.symbol]), 0, true); }).catch(() => {}); }
  back() { return false; }

  build() {
    const A = this.app, spec = this.spec, d = spec.digits, pt = spec.point;
    const step = pt * (d >= 3 ? 10 : 10);
    this.body.innerHTML = ''; this.btns.innerHTML = '';
    this.result = null;
    const ref = (buy) => { const q = this.feed && this.feed.q; return q ? (buy ? q.ask : q.bid) : 0; };
    const symRow = h('div', { class: 'osym', onclick: () => (this.mode === 'new' ? this.pickSymbol() : null) },
      h('div', { style: { flex: 1 } }, h('b', {}, A.symLabel(this.symbol)), h('span', {}, spec.description)), this.mode === 'new' ? h('span', { html: ic('chev'), style: { transform: 'rotate(-90deg)', color: 'var(--fg3)' } }) : null);
    this.body.append(symRow);
    this.big = h('div', { class: 'bigq' }, h('div', { class: 'sell' }, h('div', { class: 'px' }), h('small', { class: 'dim' }, 'Bid')), h('div', { class: 'buy' }, h('div', { class: 'px' }), h('small', { class: 'dim' }, 'Ask')));
    this.canvas = h('canvas');
    const tick = h('div', { class: 'tickbox' }, this.canvas);
    this.info = h('div', { class: 'info' });
    if (this.mode === 'new') {
      this.titleEl.textContent = 'أمر جديد';
      const sel = h('select', { onchange: (e) => { this.type = +e.target.value; this.build(); this.frame(new Set([this.symbol]), 0, true); } }, TYPES.map(([v, l]) => h('option', { value: v, selected: v === this.type }, l)));
      this.body.append(h('div', { class: 'orow' }, h('label', {}, 'نوع الأمر'), sel));
      const lv = A.T.lastVolume[this.symbol] || spec.volMin;
      this.vol = stepper({ value: lv, step: spec.volStep, bigStep: 0.1, digits: 2, onChange: () => this.updInfo() });
      this.body.append(h('div', { class: 'orow' }, h('label', {}, 'الحجم (لوت)'), this.vol.el));
      const pend = this.type >= 2;
      const buy = this.type % 2 === 0;
      if (pend) {
        const q = this.feed && this.feed.q;
        const init = () => { const r = ref(buy); const off = 100 * pt * ((this.type === OT.BUY_LIMIT || this.type === OT.SELL_STOP || this.type === OT.SELL_STOP_LIMIT) ? -1 : 1); return r + off; };
        this.price = stepper({ value: this.opts.price && this.type === this.opts.type ? this.opts.price : q ? init() : 0, step, digits: d, onChange: () => this.updInfo(), init });
        this.body.append(h('div', { class: 'orow' }, h('label', {}, 'السعر'), this.price.el));
        if (this.type >= 6) {
          this.slimit = stepper({ value: 0, step, digits: d, placeholder: 'سعر Stop Limit', init: () => this.price.get() + (buy ? -50 : 50) * pt, onChange: () => this.updInfo() });
          this.body.append(h('div', { class: 'orow' }, h('label', {}, 'سعر الأمر المحدد (Stop Limit)'), this.slimit.el));
        }
      }
      this.addStops(0, 0, () => (pend ? this.price.get() : ref(true)));
      if (pend) {
        this.expSel = h('select', { onchange: () => this.expDate.classList.toggle('hidden', this.expSel.value !== '2') }, h('option', { value: 0 }, 'حتى الإلغاء (GTC)'), h('option', { value: 1 }, 'اليوم'), h('option', { value: 2 }, 'تاريخ محدد'));
        this.expDate = h('input', { type: 'datetime-local', class: 'hidden', style: { marginTop: '8px' } });
        this.body.append(h('div', { class: 'orow' }, h('label', {}, 'الانتهاء'), this.expSel, this.expDate));
      }
      this.body.append(this.info, this.big, tick);
      if (pend) this.btns.append(h('button', { class: 'p', onclick: () => this.place() }, 'وضع الأمر'));
      else this.btns.append(h('button', { class: 's', onclick: () => this.market(OT.SELL) }, 'بيع بسعر السوق'), h('button', { class: 'b', onclick: () => this.market(OT.BUY) }, 'شراء بسعر السوق'));
    } else if (this.mode === 'modify') {
      const p = this.pos;
      if (!p) { this.gone(); return; }
      this.titleEl.innerHTML = `تعديل الصفقة <bdi dir="ltr">#${p.ticket}</bdi>`;
      this.body.append(h('div', { class: 'orow ltr' }, h('b', { class: p.type === 0 ? 'buy-c' : 'sell-c' }, `${TYPE_EN[p.type]} ${vol(p.volume)} ${p.symbol} at ${fp(p.priceOpen, d)}`)));
      this.addStops(p.sl, p.tp, () => p.priceOpen);
      this.body.append(this.info, this.big, tick);
      this.btns.append(h('button', { class: 'p', onclick: () => this.modify() }, 'تعديل'));
    } else if (this.mode === 'close') {
      const p = this.pos;
      if (!p) { this.gone(); return; }
      this.titleEl.innerHTML = `إغلاق الصفقة <bdi dir="ltr">#${p.ticket}</bdi>`;
      this.body.append(h('div', { class: 'orow ltr' }, h('b', { class: p.type === 0 ? 'buy-c' : 'sell-c' }, `${TYPE_EN[p.type]} ${vol(p.volume)} ${p.symbol} at ${fp(p.priceOpen, d)}`)));
      this.vol = stepper({ value: p.volume, step: spec.volStep, bigStep: 0.1, digits: 2, onChange: () => this.updInfo() });
      this.body.append(h('div', { class: 'orow' }, h('label', {}, 'الحجم المراد إغلاقه (إغلاق جزئي ممكن)'), this.vol.el));
      this.body.append(this.info, this.big, tick);
      this.closeBtn = h('button', { class: p.type === 0 ? 's' : 'b', onclick: () => this.closePos() }, 'إغلاق');
      this.btns.append(this.closeBtn);
    } else if (this.mode === 'modify-order') {
      const o = this.ord;
      if (!o) { this.gone(); return; }
      this.titleEl.innerHTML = `تعديل الأمر <bdi dir="ltr">#${o.ticket}</bdi>`;
      this.body.append(h('div', { class: 'orow ltr' }, h('b', { class: o.type % 2 === 0 ? 'buy-c' : 'sell-c' }, `${TYPE_EN[o.type]} ${vol(o.volumeCurrent)} ${o.symbol}`)));
      this.price = stepper({ value: o.priceOpen, step, digits: d, onChange: () => this.updInfo() });
      this.body.append(h('div', { class: 'orow' }, h('label', {}, 'السعر'), this.price.el));
      this.addStops(o.sl, o.tp, () => this.price.get());
      this.body.append(this.info, this.big, tick);
      this.btns.append(h('button', { class: 'g', onclick: () => this.deleteOrder() }, 'حذف'), h('button', { class: 'p', onclick: () => this.modifyOrder() }, 'تعديل'));
    }
    this.updInfo();
  }
  addStops(sl, tp, refFn) {
    const spec = this.spec, d = spec.digits, step = spec.point * 10;
    const side = () => (this.pos ? this.pos.type : this.ord ? this.ord.type % 2 : this.type >= 2 ? this.type % 2 : -1);
    const dir = (isSl) => { const s = side(); return s === 1 ? (isSl ? 1 : -1) : (isSl ? -1 : 1); };
    this.sl = stepper({ value: sl, step, digits: d, placeholder: 'غير محدد', init: () => refFn() + dir(true) * 300 * spec.point, onChange: () => this.updInfo() });
    this.tp = stepper({ value: tp, step, digits: d, placeholder: 'غير محدد', init: () => refFn() + dir(false) * 300 * spec.point, onChange: () => this.updInfo() });
    this.body.append(h('div', { class: 'orow' }, h('label', {}, 'وقف الخسارة (S/L)'), this.sl.el), h('div', { class: 'orow' }, h('label', {}, 'جني الربح (T/P)'), this.tp.el));
  }
  gone() { this.titleEl.textContent = 'غير موجود'; this.body.append(h('div', { class: 'empty-l' }, 'هذه الصفقة/الأمر لم يعد موجوداً')); }
  pickSymbol() {
    const A = this.app;
    menu('الرمز', A.watch.map((s) => ({ label: s, sub: A.spec(s).description, value: s, icon: ic('candles2') }))).then((v) => { if (v) { this.symbol = v; A.ensureFeed(v).then(() => { this.build(); this.frame(new Set([v]), 0, true); }); } });
  }

  // ---------------------------------------------------------------- info line (margin, risk)
  updInfo() {
    if (!this.info || this.result) return;
    const A = this.app, acc = A.account, spec = this.spec, q = this.feed && this.feed.q;
    if (!q || !q.bid) { this.info.textContent = 'لا يوجد سعر حالياً لهذا الرمز'; return; }
    const parts = [];
    const pv = acc.pointValue(spec, q.bid);
    const ccy = acc.ccy;
    if (this.mode === 'new') {
      const v = this.vol.get();
      const pend = this.type >= 2;
      const buy = pend ? this.type % 2 === 0 : null;
      const entry = pend ? this.price.get() : null;
      const m = acc.marginRequired(this.symbol, pend ? this.type % 2 : 0, v, entry || undefined);
      parts.push(`الهامش المطلوب: <b>${money(m)}</b> · الهامش الحر: <b>${money(acc.freeMargin())}</b> ${ccy}`);
      parts.push(`قيمة النقطة لهذا الحجم: <b>${money(pv * v, 2)}</b> ${ccy}`);
      const sl = this.sl.get(), tp = this.tp.get();
      const e = (side) => (entry || (side === 0 ? q.ask : q.bid));
      const side = buy !== null ? (buy ? 0 : 1) : sl ? (sl < q.bid ? 0 : 1) : tp ? (tp > q.ask ? 0 : 1) : -1;
      if (side >= 0 && (sl || tp)) {
        const s = [];
        if (sl) s.push(`الخسارة عند SL: <b class="dn">${money(acc.profitMoney(spec, side, v, e(side), sl))}</b>`);
        if (tp) s.push(`الربح عند TP: <b class="up">${money(acc.profitMoney(spec, side, v, e(side), tp))}</b>`);
        parts.push(`(${side === 0 ? 'شراء' : 'بيع'}) ` + s.join(' · '));
      }
    } else if (this.mode === 'modify' && this.pos) {
      const p = this.pos, sl = this.sl.get(), tp = this.tp.get();
      parts.push(`الربح الحالي: <b class="${p.profit >= 0 ? 'up' : 'dn'}">${money(p.profit)}</b> ${ccy}`);
      if (sl) parts.push(`عند SL: <b>${money(acc.profitMoney(spec, p.type, p.volume, p.priceOpen, sl))}</b>`);
      if (tp) parts.push(`عند TP: <b>${money(acc.profitMoney(spec, p.type, p.volume, p.priceOpen, tp))}</b>`);
    } else if (this.mode === 'close' && this.pos) {
      const p = this.pos, v = Math.min(this.vol.get() || p.volume, p.volume);
      const pr = acc.profitMoney(spec, p.type, v, p.priceOpen, p.type === 0 ? q.bid : q.ask);
      parts.push(`الربح عند الإغلاق: <b class="${pr >= 0 ? 'up' : 'dn'}">${money(pr)}</b> ${ccy}`);
      if (this.closeBtn) this.closeBtn.innerHTML = `إغلاق <bdi dir="ltr">#${p.ticket} ${TYPE_EN[p.type]} ${vol(v)}</bdi> ${pr >= 0 ? 'بربح' : 'بخسارة'} <bdi dir="ltr">${money(pr)}</bdi>`;
    } else if (this.mode === 'modify-order' && this.ord) {
      parts.push(`السعر الحالي: <b>${fp(this.ord.type % 2 === 0 ? q.ask : q.bid, spec.digits)}</b>`);
    }
    this.info.innerHTML = parts.join('<br>');
  }
  frame(dirty, ts, force) {
    if (this.result) return;
    if (!dirty.has(this.symbol) && !force && !this.app._accDirty) return;
    const f = this.feed;
    if (!f) return;
    const d = f.spec.digits;
    if (this.big) { this.big.children[0].firstChild.innerHTML = priceHTML(f.q.bid, d); this.big.children[1].firstChild.innerHTML = priceHTML(f.q.ask, d); }
    if (this.pos && !this.app.account.positions.includes(this.pos)) { this.pos = null; this.showResult(false, 'الصفقة أُغلقت', ''); return; }
    if (ts - (this._ti || 0) > 120 || force) { this._ti = ts; this.updInfo(); }
    this.drawTicks();
  }
  drawTicks() {
    const cv = this.canvas, f = this.feed;
    if (!cv || !f) return;
    const r = cv.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(r.width * dpr)) { cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); }
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = r.width, H = r.height, R = f.ring;
    const n = Math.min(R.count, 160);
    const cs = getComputedStyle(document.documentElement);
    const bg = cs.getPropertyValue('--bg').trim() || '#fff', fg3 = cs.getPropertyValue('--fg3').trim(), line = cs.getPropertyValue('--line').trim();
    const sellC = cs.getPropertyValue('--sell').trim(), buyC = cs.getPropertyValue('--buy').trim();
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    if (n < 2) return;
    const idx = (k) => (R.head - n + k + R.n) % R.n;
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < n; k++) { const j = idx(k); lo = Math.min(lo, R.b[j]); hi = Math.max(hi, R.a[j]); }
    const levels = [];
    const sl = this.sl && this.sl.get(), tp = this.tp && this.tp.get(), pr = this.price && this.price.get();
    if (pr) levels.push([pr, fg3, 'Price']);
    if (sl) levels.push([sl, sellC, 'SL']);
    if (tp) levels.push([tp, '#1f9d74', 'TP']);
    for (const [v] of levels) if (Math.abs(v - (hi + lo) / 2) < (hi - lo) * 6 + 50 * this.spec.point) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const pad = (hi - lo) * 0.12 + this.spec.point;
    lo -= pad; hi += pad;
    const AX = 62;
    const y = (v) => 6 + (hi - v) / (hi - lo) * (H - 12);
    const x = (k) => (k / (n - 1)) * (W - AX - 8) + 4;
    ctx.strokeStyle = line; ctx.lineWidth = 1;
    ctx.font = '10.5px sans-serif'; ctx.fillStyle = fg3; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    for (let g = 0; g <= 4; g++) { const v = lo + (hi - lo) * g / 4; const yy = Math.round(y(v)) + 0.5; ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W - AX, yy); ctx.stroke(); ctx.fillText(v.toFixed(this.spec.digits), W - AX + 4, yy); }
    for (const [v, c, t] of levels) { const yy = Math.round(y(v)) + 0.5; ctx.strokeStyle = c; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(W - AX, yy); ctx.stroke(); ctx.setLineDash([]); ctx.fillStyle = c; ctx.fillText(t, 4, yy - 7); }
    const path = (arr, c) => { ctx.strokeStyle = c; ctx.lineWidth = 1.6; ctx.beginPath(); for (let k = 0; k < n; k++) { const j = idx(k); const yy = y(arr[j]); if (k) ctx.lineTo(x(k), yy); else ctx.moveTo(x(k), yy); } ctx.stroke(); };
    path(R.b, sellC); path(R.a, buyC);
    const j = idx(n - 1);
    ctx.fillStyle = sellC; ctx.fillRect(W - AX, y(R.b[j]) - 8, AX, 16); ctx.fillStyle = '#fff'; ctx.fillText(R.b[j].toFixed(this.spec.digits), W - AX + 4, y(R.b[j]));
    ctx.fillStyle = buyC; ctx.fillRect(W - AX, y(R.a[j]) - 8, AX, 16); ctx.fillStyle = '#fff'; ctx.fillText(R.a[j].toFixed(this.spec.digits), W - AX + 4, y(R.a[j]));
  }

  // ---------------------------------------------------------------- actions
  done(r, okTitle) {
    if (r.ok) this.showResult(true, okTitle, r.text || '');
    else this.showResult(false, 'تعذّر التنفيذ', RC_AR[r.retcode] || r.comment || 'خطأ');
  }
  showResult(ok, title, text) {
    this.result = { ok };
    this.body.innerHTML = '';
    this.btns.innerHTML = '';
    this.body.append(h('div', { class: 'ores' }, h('div', { class: 'ic' + (ok ? '' : ' bad'), html: ic(ok ? 'check' : 'xmark') }), h('h3', {}, title), h('p', {}, text)));
    this.btns.append(h('button', { class: 'p', onclick: () => this.app.closePage() }, 'حسناً'));
    if (!ok && this.mode === 'new') this.btns.prepend(h('button', { class: 'g', onclick: () => { this.build(); this.frame(new Set([this.symbol]), 0, true); } }, 'رجوع للأمر'));
  }
  market(type) {
    const v = this.vol.get();
    const spec = this.spec;
    const r = this.app.trade({ action: ACT.DEAL, symbol: this.symbol, type, volume: v, sl: this.sl.get(), tp: this.tp.get() });
    if (r.ok) { this.app.T.lastVolume[this.symbol] = v; this.app.saveState(); r.text = `#${r.order} ${TYPE_EN[type]} ${vol(v)} ${this.symbol} at ${r.price.toFixed(spec.digits)}`; }
    this.done(r, 'تم التنفيذ');
  }
  place() {
    const v = this.vol.get();
    const spec = this.spec;
    let type_time = this.expSel ? +this.expSel.value : 0, expiration = 0;
    if (type_time === 2) { expiration = Date.parse(this.expDate.value + ':00Z') / 1000; if (!isFinite(expiration)) { toast('اختر تاريخ الانتهاء'); return; } }
    const r = this.app.trade({ action: ACT.PENDING, symbol: this.symbol, type: this.type, volume: v, price: this.price.get(), stoplimit: this.slimit ? this.slimit.get() : 0, sl: this.sl.get(), tp: this.tp.get(), type_time, expiration });
    if (r.ok) { this.app.T.lastVolume[this.symbol] = v; this.app.saveState(); r.text = `#${r.order} ${TYPE_EN[this.type]} ${vol(v)} ${this.symbol} at ${r.price.toFixed(spec.digits)}`; }
    this.done(r, 'تم وضع الأمر');
  }
  modify() {
    const p = this.pos;
    const r = this.app.trade({ action: ACT.SLTP, position: p.ticket, symbol: p.symbol, sl: this.sl.get(), tp: this.tp.get() });
    if (r.ok) r.text = `#${p.ticket} sl: ${this.sl.get() ? this.sl.get().toFixed(this.spec.digits) : '—'}  tp: ${this.tp.get() ? this.tp.get().toFixed(this.spec.digits) : '—'}`;
    this.done(r, 'تم التعديل');
  }
  closePos() {
    const p = this.pos;
    const v = Math.min(this.vol.get() || p.volume, p.volume);
    const before = this.app.account.balance;
    const r = this.app.trade({ action: ACT.DEAL, symbol: p.symbol, type: p.type === 0 ? OT.SELL : OT.BUY, volume: v, position: p.ticket });
    if (r.ok) r.text = `#${p.ticket} ${TYPE_EN[p.type]} ${vol(v)} ${p.symbol} at ${r.price.toFixed(this.spec.digits)} · ${money(this.app.account.balance - before)}`;
    this.pos = null;
    this.done(r, 'تم الإغلاق');
  }
  modifyOrder() {
    const o = this.ord;
    const r = this.app.trade({ action: ACT.MODIFY, order: o.ticket, symbol: o.symbol, price: this.price.get(), sl: this.sl.get(), tp: this.tp.get() });
    if (r.ok) r.text = `#${o.ticket} ${TYPE_EN[o.type]} at ${this.price.get().toFixed(this.spec.digits)}`;
    this.done(r, 'تم تعديل الأمر');
  }
  deleteOrder() {
    const o = this.ord;
    const r = this.app.trade({ action: ACT.REMOVE, order: o.ticket });
    if (r.ok) r.text = `#${o.ticket} ${TYPE_EN[o.type]} ${vol(o.volumeCurrent)} ${o.symbol}`;
    this.done(r, 'تم حذف الأمر');
  }
}
