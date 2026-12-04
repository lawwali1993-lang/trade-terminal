// Quotes (Market Watch): live bid/ask of every symbol, MT5 style
import { h, sheet, toast, menu, haptic } from '../dom.js';
import { ic } from '../icons.js';
import { priceHTML, hms, fp } from '../../term/fmt.js';
import { SpecPage } from './pages.js';
import { MT_SVG } from './mticons.js';

export class QuotesView {
  constructor(app) {
    this.app = app;
    this.editing = false;
    this.rows = new Map();
    this.el = h('section', { class: 'tv hidden', id: 'tv-q' });
    this.modeBtn = h('button', { class: 'ib', title: 'عرض مبسط / متقدم', html: ic('list'), onclick: () => this.toggleMode() });
    this.editBtn = h('button', { class: 'ib', title: 'تعديل القائمة', html: ic('edit2'), onclick: () => { this.editing = !this.editing; this.render(); } });
    this.title = h('h1', {}, 'طلبات الأسعار');
    this.el.append(h('header', { class: 'thead mthead' }, h('button', { class: 'ib', html: MT_SVG.menu, onclick: () => app.openDrawer() }), this.title,
      this.modeBtn,
      h('button', { class: 'ib', title: 'إضافة رمز', html: ic('plus'), onclick: () => this.addSymbol() }),
      this.editBtn));
    this.body = h('div', { class: 'tbody' });
    this.el.append(this.body);
  }
  show() { this.render(); }
  toggleMode() { const T = this.app.T; T.quoteMode = T.quoteMode === 'simple' ? 'advanced' : 'simple'; this.app.saveState(); this.render(); }
  render() {
    const A = this.app;
    this.body.innerHTML = '';
    this.rows.clear();
    this.editBtn.classList.toggle('on', this.editing);
    this.title.textContent = this.editing ? 'تعديل الأسعار' : 'طلبات الأسعار';
    const adv = A.T.quoteMode !== 'simple';
    A.watch.forEach((sym, idx) => {
      if (this.editing) {
        const spec = A.spec(sym);
        this.body.append(h('div', { class: 'qrow edit' },
          h('div', { class: 'qs' }, h('b', {}, A.symLabel(sym)), h('span', {}, spec.description)),
          h('div', { class: 'ed-btns' },
            h('button', { class: 'ib sm', html: ic('arrowup'), onclick: () => this.move(idx, -1) }),
            h('button', { class: 'ib sm', html: ic('arrowdn'), onclick: () => this.move(idx, 1) }),
            h('button', { class: 'ib sm', html: ic('trash'), onclick: () => { if (A.removeFromWatch(sym)) this.render(); } }))));
        return;
      }
      const sub = h('span', { class: 'sub' });
      const chg = h('span', { class: 'chg' });
      const bid = h('div', { class: 'px' }), ask = h('div', { class: 'px' });
      const lb = h('div', { class: 'lh' }), la = h('div', { class: 'lh' });
      const qb = h('div', { class: 'qp flat' }, bid, adv ? lb : null);
      const qa = h('div', { class: 'qp flat' }, ask, adv ? la : null);
      const row = h('div', { class: 'qrow' + (adv ? ' adv' : ''), onclick: () => this.rowMenu(sym) }, h('div', { class: 'qs' }, adv ? chg : null, h('b', {}, A.symLabel(sym)), sub), qb, qa);
      this.rows.set(sym, { row, sub, chg, bid, ask, lb, la, qb, qa, last: '' });
      this.body.append(row);
      this.update(sym, true);
    });
    if (!this.editing) this.body.append(h('div', { class: 'qhint' }, 'اضغط على الرمز للتداول أو فتح الرسم البياني. الأسعار تُعاد من البيانات التاريخية حسب ساعة إعادة التشغيل في الأسفل.'));
  }
  move(i, d) {
    const W = this.app.watch, j = i + d;
    if (j < 0 || j >= W.length) return;
    [W[i], W[j]] = [W[j], W[i]];
    this.app.saveSession();
    this.render();
  }
  update(sym, force) {
    const r = this.rows.get(sym);
    if (!r) return;
    const A = this.app;
    const f = A.market.feed(sym);
    if (!f) { if (r.last !== 'load') { r.row.classList.add('loading'); r.bid.innerHTML = '<span class="bg">…</span>'; r.ask.innerHTML = '<span class="bg">…</span>'; r.sub.textContent = A.loading.has(sym) ? 'جارِ التحميل...' : ''; r.last = 'load'; if (!A.loading.has(sym)) A.ensureFeed(sym).catch(() => {}); } return; }
    r.row.classList.remove('loading');
    const q = f.q, d = f.spec.digits;
    const key = q.msc + '|' + q.closed;
    if (!force && key === r.last) return;
    r.last = key;
    const cls = 'qp ' + (q.dir > 0 ? 'up' : q.dir < 0 ? 'dn' : 'flat');
    r.qb.className = cls; r.qa.className = cls;
    r.bid.innerHTML = priceHTML(q.bid, d); r.ask.innerHTML = priceHTML(q.ask, d);
    r.row.classList.toggle('closed', q.closed);
    const chgP = q.prevClose ? (q.bid - q.prevClose) / q.prevClose * 100 : 0;
    const chgPts = q.prevClose ? Math.round((q.bid - q.prevClose) / f.spec.point) : 0;
    const adv = A.T.quoteMode !== 'simple';
    if (adv) { r.chg.textContent = q.bid > 0 ? `${chgPts >= 0 ? '+' : ''}${chgPts}  ${chgP >= 0 ? '+' : ''}${chgP.toFixed(2)}%` : ''; r.chg.className = 'chg ' + (chgPts >= 0 ? 'up' : 'dn'); }
    r.sub.innerHTML = q.bid > 0 ? `${q.closed ? (q.ended ? 'نهاية البيانات' : 'السوق مغلق') : hms(q.time)}&nbsp;&nbsp;⇔ ${q.spreadPts}` : 'لا توجد بيانات في هذا التاريخ';
    if (adv) { r.lb.textContent = 'L: ' + fp(q.dayLow, d); r.la.textContent = 'H: ' + fp(q.dayHigh, d); }
  }
  frame(dirty, ts) {
    if (this.editing || ts - (this._t || 0) < 180) return;
    this._t = ts;
    for (const sym of this.rows.keys()) if (dirty.has(sym) || !this.app.market.feed(sym)) this.update(sym);
  }
  async rowMenu(sym) {
    haptic(6);
    const A = this.app;
    const v = await menu(sym, [
      { label: 'أمر جديد', sub: 'شراء أو بيع أو أمر معلق', value: 'trade', icon: ic('neworder') },
      { label: 'الرسم البياني', value: 'chart', icon: ic('candles2') },
      { label: 'المواصفات والإحصائيات', value: 'spec', icon: ic('spec') },
      { label: 'إخفاء', value: 'hide', icon: ic('xmark') },
    ]);
    if (v === 'trade') A.openOrder({ symbol: sym });
    else if (v === 'chart') A.showChart(sym);
    else if (v === 'spec') A.openPage(new SpecPage(A, sym));
    else if (v === 'hide') { if (A.removeFromWatch(sym)) this.render(); }
  }
  async addSymbol() {
    const A = this.app;
    const syms = await A.symbols();
    const rest = syms.filter((s) => !A.watch.includes(s.name));
    const body = h('div');
    const s = sheet({ title: 'إضافة رمز', body });
    if (!rest.length) body.append(h('div', { class: 'note', style: { padding: '10px 0' } }, 'كل الرموز المتوفرة معروضة. يمكنك حقن بيانات أي رمز آخر (مصدّرة من MT5) من: الإعدادات ← البيانات التاريخية.'));
    for (const m of rest) {
      const spec = A.spec(m.name);
      body.append(h('div', { class: 'lrow', onclick: async () => { s.close(); toast('جارِ تحميل ' + m.name + '...'); try { await A.addToWatch(m.name); this.render(); } catch (e) { toast('تعذر التحميل: ' + e.message); } } },
        h('div', { class: 't' }, h('b', { class: 'ltr' }, m.name), h('span', {}, spec.description + (m.source === 'imported' ? ' · مستورد' : ''))),
        h('span', { html: ic('plus') })));
    }
  }
}
