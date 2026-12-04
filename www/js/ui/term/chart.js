// Terminal chart: live replay candles, MT5 indicators, objects, trade levels (drag SL/TP), one-click trading
import { Chart } from '../../chart/chart.js';
import { TOOLS } from '../../chart/drawings.js';
import { h, sheet, toast, menu, haptic, confirmBox } from '../dom.js';
import { ic } from '../icons.js';
import { BUILTINS, MA_NAMES, PRICE_NAMES } from '../../core/chart-ind.js';
import { tradesOverlay, objectsOverlay } from '../../core/overlays.js';
import { TF_MINUTES, tfShort } from '../../mql/constants.js';
import { compileFile } from '../../core/compile.js';
import { LiveBuiltin, LiveCustom } from '../../term/live-ind.js';
import { ACT, OT, RC_AR } from '../../term/account.js';
import { priceHTML, money, vol } from '../../term/fmt.js';

export const TFS = [1, 5, 15, 30, 16385, 16388, 16408, 32769, 49153];
const TOOL_ICONS = { trend: 'trend', ray: 'ray', extended: 'channel', arrow: 'trend', hline: 'hline', hray: 'hline', vline: 'vline', rect: 'rect', channel: 'channel', fib: 'fib', long: 'longpos', short: 'shortpos', measure: 'ruler', text: 'text' };
const GROUPS = [
  ['مؤشرات الاتجاه', ['MA', 'Bands', 'Envelopes', 'Ichimoku', 'SAR', 'DEMA', 'TEMA', 'AMA', 'FrAMA', 'VIDyA', 'StdDev', 'ADX', 'ADXWilder']],
  ['المذبذبات', ['RSI', 'MACD', 'Stochastic', 'ATR', 'CCI', 'WPR', 'Momentum', 'OsMA', 'Bears', 'Bulls', 'DeMarker', 'RVI', 'TriX', 'Force', 'Chaikin']],
  ['مؤشرات الحجم', ['Volumes', 'MFI', 'OBV', 'AD']],
  ['بيل ويليامز', ['Alligator', 'Fractals', 'AO', 'AC', 'Gator', 'BWMFI']],
];
const THEME = {
  light: { name: 'light', bg: '#ffffff', bg2: '#f3f5f8', grid: 'rgba(214,219,227,0.65)', text: '#1b1f26', text2: '#6b7380', axisBg: '#ffffff', border: '#dfe3ea', up: '#1f9d74', down: '#e5283b', wickUp: '#1f9d74', wickDown: '#e5283b', volUp: 'rgba(31,157,116,0.35)', volDown: 'rgba(229,40,59,0.35)', cross: '#7d8591', crossLabel: '#2b3442', line: '#1f6fe5', selection: '#1f6fe5', pineBg: '#ffffffff', pineFg: '#1b1f26ff' },
  dark: { name: 'dark', bg: '#0b0f17', bg2: '#151b27', grid: 'rgba(40,50,68,0.5)', text: '#c7cedb', text2: '#6f7a90', axisBg: '#0b0f17', border: '#1f2838', up: '#26b07a', down: '#ff4d5e', wickUp: '#26b07a', wickDown: '#ff4d5e', volUp: 'rgba(38,176,122,0.35)', volDown: 'rgba(255,77,94,0.35)', cross: '#8a94a8', crossLabel: '#2a3446', line: '#4c8dff', selection: '#4c8dff', pineBg: '#0b0f17ff', pineFg: '#c7cedbff' },
};
let uidc = 1;

export class TChartView {
  constructor(app) {
    this.app = app;
    this.C = app.T.chart;
    this.inds = [];
    this.el = h('section', { class: 'tv hidden', id: 'tv-c' });
    this.symBox = h('button', { class: 'sym', onclick: () => this.pickSymbol() }, h('b'), h('span'));
    const btn = (icon, title, fn) => h('button', { class: 'ib', title, html: ic(icon), onclick: fn });
    this.crossBtn = btn('cross', 'مؤشر التقاطع', () => this.toggleCross());
    this.railBtn = btn('shapes', 'الكائنات', () => this.toggleRail());
    this.ocBtn = btn('oneclick', 'التداول بنقرة واحدة', () => this.toggleOneClick());
    this.el.append(h('header', { class: 'ctop' }, this.symBox, h('div', { class: 'spacer' }),
      this.crossBtn, btn('fx', 'المؤشرات', () => this.indicatorMenu()), this.railBtn, this.ocBtn,
      btn('neworder', 'أمر جديد', () => this.app.openOrder({ symbol: this.C.symbol })), btn('dots', 'المزيد', () => this.moreMenu())));
    this.tfRow = h('div', { class: 'tfrow' });
    this.rail = h('nav', { class: 'rail' + (this.C.rail ? '' : ' hidden') });
    this.chartEl = h('div');
    this.busy = h('div', { class: 'cbusy hidden' }, h('div', { class: 'spin' }), h('span', {}, 'جارِ التحميل...'));
    this.msg = h('div', { class: 'chart-msg hidden' });
    this.drawPop = h('div', { id: 'drawPop', class: 'floatbar hidden' });
    this.oneClick = this.buildOneClick();
    const box = h('div', { class: 'cbox' + (this.C.oneClick ? ' oc-on' : '') }, this.chartEl, this.oneClick, this.drawPop, this.msg, this.busy);
    this.el.append(this.tfRow, h('div', { class: 'cwrap' }, this.rail, box));
    this.chart = new Chart(this.chartEl, {
      onSelectDrawing: (d) => this.showDrawPop(d),
      onDrawingCreated: () => { this.saveDrawings(); this.setRailTool(null); },
      onDrawingChanged: () => this.saveDrawings(),
      onLegend: (act, ind) => this.legendAction(act, ind),
      onTradeDrag: (line, price) => this.tradeDrag(line, price),
      onTradeTap: (line) => this.tradeTap(line),
    });
    this.chart.followMode = true; this.chart.follow = true;
    this.history = tradesOverlay();
    this.history.showLines = true;
    this.indObjs = objectsOverlay();
    this.seps = { pane: 'main', draw: (ch, ctx, pane) => this.drawSeparators(ch, ctx, pane) };
    this.chart.overlays = [this.seps, this.indObjs, this.history];
    this.applyTheme();
    this.buildRail();
    this.renderTf();
    this.ocBtn.classList.toggle('on', !!this.C.oneClick);
    this.C.crosshair = false;
  }
  applyTheme() {
    const th = THEME[this.app.T.theme] || THEME.light;
    this.chart.theme = { ...th };
    this.chart.setOptions({ chartType: this.C.type === 'bars' ? 'bars' : this.C.type === 'line' ? 'line' : 'candles', showVolume: !!this.C.volumes, grid: this.C.grid !== false });
    this.chart.invalidate();
  }
  renderTf() {
    this.tfRow.innerHTML = '';
    for (const tf of TFS) this.tfRow.append(h('button', { class: tf === this.C.tf ? 'on' : '', onclick: () => this.setTf(tf) }, tfShort(tf)));
  }
  setTf(tf) { this.C.tf = tf; this.renderTf(); this.app.saveState(); this.reload(); }

  // ---------------------------------------------------------------- data
  show() {
    if (!this.loaded || this.loadedSym !== this.C.symbol || this.loadedTf !== this.C.tf) this.reload();
    else { setTimeout(() => this.chart.resize(), 20); this.frame(new Set([this.C.symbol]), performance.now(), true); }
  }
  onSeek() { this.loaded = false; if (this.app.tab === 'c' && !this.app.pages.length) this.reload(); }
  setBusy(on, t) { this.busy.classList.toggle('hidden', !on); if (t) this.busy.lastChild.textContent = t; }
  async reload() {
    const A = this.app, sym = this.C.symbol;
    this.setBusy(true, 'تحميل ' + sym + '...');
    try {
      const feed = await A.ensureFeed(sym);
      this.feed = feed;
      const s = feed.series.get(this.C.tf);
      this.s = s;
      this.tms = new Float64Array(s.n);
      for (let i = 0; i < s.n; i++) this.tms[i] = s.t[i] * 1000;
      const spec = feed.spec;
      this.chart.setSymbol({ name: sym, digits: spec.digits, point: spec.point, contractSize: spec.contract }, (TF_MINUTES[this.C.tf] || 1) * 60000, tfShort(this.C.tf));
      this.symBox.firstChild.textContent = sym + ', ' + tfShort(this.C.tf);
      this.symBox.lastChild.textContent = spec.description;
      this.loaded = true; this.loadedSym = sym; this.loadedTf = this.C.tf;
      this.pushBars(false);
      this.chart.scrollToEnd();
      this.chart.setDrawings(((A.state.drawings || {})['T:' + sym]) || []);
      this.buildIndicators();
      this.refreshHistory();
      this.refreshTrade();
      this.updateOneClick();
    } catch (e) { console.error(e); toast('تعذر تحميل الرسم: ' + e.message); }
    this.setBusy(false);
  }
  pushBars(keep) {
    const s = this.feed.series.get(this.C.tf);
    const n = s.cur + 1;
    if (n <= 0) { this.chart.setBars(null); this.showMsg('لا توجد بيانات قبل هذا التاريخ'); return; }
    const sub = (a) => a.subarray(0, n);
    this.bars = { t: this.tms.subarray(0, n), o: sub(s.o), h: sub(s.h), l: sub(s.l), c: sub(s.c), v: sub(s.v), length: n };
    this.chart.setBars(this.bars, keep, true);
  }
  showMsg(t) { this.msg.textContent = t || ''; this.msg.classList.toggle('hidden', !t); }
  frame(dirty, ts, force) {
    if (!this.loaded || !this.feed) return;
    const A = this.app, sym = this.C.symbol;
    if (dirty.has(sym) || force) {
      this.pushBars(true);
      for (const ind of this.inds) {
        if (!ind.live) continue;
        try {
          if (ind.live instanceof LiveBuiltin) ind.live.update();
          else if (ind.live.update(force)) { ind.res = ind.live.res; ind.offset = ind.live.offset; ind.title = ind.live.title; this.indObjs.set(this.inds.flatMap((x) => (x.live && x.live.objects) || [])); this._legend = true; }
        } catch (e) { console.error(e); ind.error = { msg: e.message }; ind.live = null; }
      }
      if (this._legend) { this._legend = false; this.chart.setIndicators(this.inds); }
      this.updateOneClick();
      const q = this.feed.q;
      this.showMsg(q.bid > 0 ? (q.closed ? (q.ended ? 'نهاية البيانات التاريخية' : 'السوق مغلق') : '') : 'لا توجد بيانات في هذا التاريخ');
    }
    if (dirty.has(sym) || A._accDirty || force) this.refreshTrade();
    if (A._accDirty) this.refreshHistory();
    if (this.C.crosshair && !this.chart.crossLocked) { this.C.crosshair = false; this.crossBtn.classList.remove('on'); }
  }

  // ---------------------------------------------------------------- trade levels
  refreshTrade() {
    const A = this.app, sym = this.C.symbol, acc = A.account;
    if (!acc || !this.feed) return;
    const q = this.feed.q, d = this.feed.spec.digits;
    if (this.C.levels === false) { this.chart.setTrade(this.C.askLine !== false && q.ask ? { ask: q.ask, positions: [], orders: [] } : null); return; }
    const positions = acc.positions.filter((p) => p.symbol === sym).map((p) => ({
      id: p.ticket, side: p.type === 0 ? 1 : -1, lots: vol(p.volume), openPrice: p.priceOpen, sl: p.sl || null, tp: p.tp || null,
      pnlText: money(p.profit || 0), pnlColor: (p.profit || 0) >= 0 ? '#1f6fe5' : '#e5283b', slText: '', tpText: '', ticket: p.ticket,
    }));
    const TN = ['buy', 'sell', 'buy_limit', 'sell_limit', 'buy_stop', 'sell_stop', 'buy_stop_limit', 'sell_stop_limit'];
    const orders = acc.orders.filter((o) => o.symbol === sym).map((o) => ({ id: o.ticket, side: o.type % 2 === 0 ? 1 : -1, type: TN[o.type], lots: vol(o.volumeCurrent), price: o.priceOpen, openPrice: o.priceOpen, sl: o.sl || null, tp: o.tp || null }));
    this.chart.setTrade({ ask: this.C.askLine !== false ? q.ask : null, positions, orders, digits: d });
  }
  refreshHistory() {
    if (!this.feed) return;
    const sym = this.C.symbol;
    if (this.C.history === false) { this.history.set([]); return; }
    const list = this.app.account.closedPositions().filter((p) => p.symbol === sym).map((p) => ({ ot: p.timeOpen, op: p.priceOpen, ct: p.timeClose, cp: p.priceClose, type: p.type, profit: p.profit, vol: p.volume }));
    this.history.set(list);
    this.chart.invalidate();
  }
  async tradeDrag(line, price) {
    const A = this.app, acc = A.account, spec = this.feed.spec;
    price = Math.round(price / spec.point) * spec.point;
    let r;
    if (line.kind === 'sl' || line.kind === 'tp' || line.kind === 'pos') {
      const p = acc.positions.find((x) => x.ticket === line.id);
      if (!p) return;
      let sl = p.sl, tp = p.tp;
      if (line.kind === 'sl') sl = price; else if (line.kind === 'tp') tp = price;
      else { const below = price < p.priceOpen; if ((p.type === 0) === below) sl = price; else tp = price; }
      r = A.trade({ action: ACT.SLTP, position: p.ticket, symbol: p.symbol, sl, tp });
    } else {
      const o = acc.orders.find((x) => x.ticket === line.id);
      if (!o) return;
      if (line.kind === 'order') {
        const dp = price - o.priceOpen;
        r = A.trade({ action: ACT.MODIFY, order: o.ticket, symbol: o.symbol, price, sl: o.sl ? o.sl + dp : 0, tp: o.tp ? o.tp + dp : 0, stoplimit: o.priceStopLimit ? o.priceStopLimit + dp : 0 });
      } else r = A.trade({ action: ACT.MODIFY, order: o.ticket, symbol: o.symbol, price: o.priceOpen, sl: line.kind === 'osl' ? price : o.sl, tp: line.kind === 'otp' ? price : o.tp });
    }
    if (!r.ok) toast('تعذر التعديل: ' + (RC_AR[r.retcode] || r.comment));
    this.refreshTrade();
  }
  async tradeTap(line) {
    const A = this.app, acc = A.account;
    if (line.kind === 'pos' || line.kind === 'sl' || line.kind === 'tp') {
      const p = acc.positions.find((x) => x.ticket === line.id);
      if (!p) return;
      const v = await menu(`#${p.ticket} ${p.type === 0 ? 'buy' : 'sell'} ${vol(p.volume)} ${p.symbol}`, [
        { label: 'إغلاق الصفقة', sub: 'الربح الحالي ' + money(p.profit), value: 'close', icon: ic('xmark') },
        { label: 'تعديل الصفقة', sub: 'وقف الخسارة وجني الربح', value: 'modify', icon: ic('edit2') },
        p.sl || p.tp ? { label: 'حذف SL و TP', value: 'clear', icon: ic('trash') } : null,
      ]);
      if (v === 'close') A.openOrder({ mode: 'close', ticket: p.ticket });
      else if (v === 'modify') A.openOrder({ mode: 'modify', ticket: p.ticket });
      else if (v === 'clear') { const r = A.trade({ action: ACT.SLTP, position: p.ticket, symbol: p.symbol, sl: 0, tp: 0 }); if (!r.ok) toast(RC_AR[r.retcode] || r.comment); }
    } else {
      const o = acc.orders.find((x) => x.ticket === line.id);
      if (!o) return;
      const v = await menu(`#${o.ticket} ${o.symbol}`, [
        { label: 'تعديل الأمر', value: 'modify', icon: ic('edit2') },
        { label: 'حذف الأمر', value: 'delete', icon: ic('trash') },
      ]);
      if (v === 'modify') A.openOrder({ mode: 'modify-order', ticket: o.ticket });
      else if (v === 'delete') { const r = A.trade({ action: ACT.REMOVE, order: o.ticket }); if (!r.ok) toast(RC_AR[r.retcode] || r.comment); }
    }
  }

  // ---------------------------------------------------------------- one-click trading
  buildOneClick() {
    this.ocSell = h('button', { class: 'oc sellb', onclick: () => this.quick(OT.SELL) }, h('small', {}, 'SELL'), h('b'));
    this.ocBuy = h('button', { class: 'oc buyb', onclick: () => this.quick(OT.BUY) }, h('small', {}, 'BUY'), h('b'));
    this.ocLot = h('input', { type: 'number', step: '0.01', min: '0.01', value: this.C.lot || 0.01, onchange: (e) => { this.C.lot = Math.max(0.01, +e.target.value || 0.01); e.target.value = this.C.lot; this.app.saveState(); } });
    return h('div', { class: 'oneclick' + (this.C.oneClick ? '' : ' hidden') }, this.ocSell, this.ocLot, this.ocBuy);
  }
  updateOneClick() {
    if (!this.C.oneClick || !this.feed) return;
    const q = this.feed.q, d = this.feed.spec.digits;
    const k = q.msc;
    if (k === this._ock) return;
    this._ock = k;
    this.ocSell.lastChild.innerHTML = priceHTML(q.bid, d);
    this.ocBuy.lastChild.innerHTML = priceHTML(q.ask, d);
  }
  async toggleOneClick() {
    if (!this.C.oneClick && !this.app.T.ocAccepted) {
      const ok = await confirmBox('التداول بنقرة واحدة ينفّذ الصفقة فوراً عند الضغط على BUY أو SELL بدون شاشة تأكيد. هل تريد تفعيله؟', 'تفعيل');
      if (!ok) return;
      this.app.T.ocAccepted = true;
    }
    this.C.oneClick = !this.C.oneClick;
    this.oneClick.classList.toggle('hidden', !this.C.oneClick);
    this.ocBtn.classList.toggle('on', this.C.oneClick);
    this.chartEl.parentNode.classList.toggle('oc-on', this.C.oneClick);
    this._ock = 0; this.updateOneClick();
    this.app.saveState();
  }
  quick(type) {
    haptic(10);
    const r = this.app.trade({ action: ACT.DEAL, symbol: this.C.symbol, type, volume: +this.C.lot || 0.01 });
    if (!r.ok) toast(RC_AR[r.retcode] || r.comment);
  }
  toggleCross() {
    const ch = this.chart;
    this.C.crosshair = !this.C.crosshair;
    if (this.C.crosshair) { ch.crossLocked = true; ch.setCross(ch.W / 2, ch.H / 2); }
    else { ch.crossLocked = false; ch.cross = null; ch.invalidateOverlay(); }
    this.crossBtn.classList.toggle('on', this.C.crosshair);
  }

  // ---------------------------------------------------------------- symbol
  async pickSymbol() {
    const A = this.app;
    const v = await menu('الرمز', A.watch.map((s) => ({ label: s, sub: A.spec(s).description, value: s, icon: ic('candles2') })));
    if (v && v !== this.C.symbol) { this.C.symbol = v; A.saveState(); this.reload(); }
  }

  // ---------------------------------------------------------------- indicators
  indicatorMenu() {
    const A = this.app;
    const files = A.files.filter((f) => f.kind === 'ind' || f.kind === 'pine');
    const body = h('div');
    const s = sheet({ title: 'المؤشرات', body, wide: true });
    const cur = h('div');
    body.append(cur);
    if (this.inds.length) {
      cur.append(h('div', { class: 'sec' }, 'على الرسم'));
      for (const ind of this.inds) cur.append(h('div', { class: 'lrow' }, h('div', { class: 't' }, h('b', { class: 'ltr', style: { textAlign: 'right' } }, ind.title || ind.spec.kind), h('span', {}, ind.paneId === 'main' ? 'النافذة الرئيسية' : 'نافذة منفصلة')),
        h('button', { class: 'ib sm', html: ic('sliders'), onclick: () => { s.close(); this.indicatorSettings(ind); } }),
        h('button', { class: 'ib sm', html: ic('trash'), onclick: () => { s.close(); this.legendAction('remove', ind); } })));
    }
    const add = (title, sub, fn) => body.append(h('div', { class: 'lrow', onclick: () => { s.close(); fn(); } }, h('div', { class: 't' }, h('b', { class: 'ltr', style: { textAlign: 'right' } }, title), h('span', {}, sub)), h('span', { html: ic('plus') })));
    for (const [g, kinds] of GROUPS) {
      body.append(h('div', { class: 'sec' }, g));
      for (const k of kinds) { const d = BUILTINS.find((x) => x.kind === k); if (d) add(d.name, d.ar, () => this.addIndicator({ src: 'builtin', kind: d.kind, params: d.params.map((p) => p[2]) })); }
    }
    body.append(h('div', { class: 'sec' }, 'مؤشراتي (MQL5 و Pine)'));
    if (!files.length) body.append(h('div', { class: 'note' }, 'أضف مؤشراتك من الإعدادات ← المكتبة، ثم ستظهر هنا.'));
    for (const f of files) add(f.name, f.kind === 'pine' ? 'TradingView Pine' : 'MQL5 مؤشر مخصص', () => this.addIndicator({ src: f.kind === 'pine' ? 'pine' : 'mql', fileId: f.id, inputs: {} }));
  }
  addIndicator(spec) {
    spec.uid = 'i' + (uidc++) + Date.now() % 10000;
    this.C.indicators.push(spec);
    this.app.saveState();
    this.buildIndicators();
    if (spec.src === 'builtin') this.indicatorSettings(this.inds.find((x) => x.spec.uid === spec.uid));
  }
  buildIndicators() {
    if (!this.feed) return;
    const A = this.app;
    const s = this.feed.series.get(this.C.tf);
    this.inds = [];
    for (const spec of this.C.indicators) {
      const inst = { spec, uid: spec.uid, title: '', visible: spec.visible !== false, offset: 0, res: null, error: null, paneId: 'main', live: null };
      try {
        if (spec.src === 'builtin') {
          const def = BUILTINS.find((d) => d.kind === spec.kind);
          const L = new LiveBuiltin(def, spec.params, s);
          L.update();
          inst.live = L; inst.res = L.res; inst.title = L.title;
          inst.paneId = L.window === 'main' ? 'main' : spec.uid;
          if (L.window === 'main') inst.scale = 'none';
        } else {
          const f = A.files.find((x) => x.id === spec.fileId);
          if (!f) throw new Error('الملف محذوف من المكتبة');
          let payload;
          if (spec.src === 'mql') {
            const r = compileFile(f, A.files);
            if (!r.ok) throw new Error('خطأ ترجمة: ' + r.errors[0].msg + ' (سطر ' + r.errors[0].line + ')');
            inst.meta = r.meta;
            payload = { compiled: r, inputs: spec.inputs || {} };
          } else payload = { source: f.source };
          const L = new LiveCustom(spec.src === 'pine' ? 'pine' : 'mql', payload, this.feed, this.C.tf, this.feed.spec);
          L.update(true);
          inst.live = L; inst.res = L.res; inst.offset = L.offset; inst.title = L.title;
          inst.paneId = L.window === 'main' ? 'main' : spec.uid;
          if (L.window === 'main') inst.scale = 'none';
        }
      } catch (e) {
        console.error(e);
        inst.error = { msg: e.message };
        inst.title = spec.kind || (A.files.find((x) => x.id === spec.fileId) || {}).name || 'indicator';
        toast('خطأ في المؤشر: ' + e.message);
      }
      this.inds.push(inst);
    }
    this.indObjs.set(this.inds.flatMap((x) => (x.live && x.live.objects) || []));
    this.chart.setIndicators(this.inds);
  }
  legendAction(act, ind) {
    if (act === 'toggle') { ind.spec.visible = ind.visible === false; ind.visible = ind.spec.visible; this.app.saveState(); this.chart.setIndicators(this.inds); }
    else if (act === 'remove') { this.C.indicators = this.C.indicators.filter((x) => x.uid !== ind.spec.uid); this.app.saveState(); this.buildIndicators(); }
    else if (act === 'settings') this.indicatorSettings(ind);
    else if (act === 'source') { if (ind.spec.fileId) this.app.openEditor(ind.spec.fileId); else toast('مؤشر MT5 مدمج'); }
  }
  indicatorSettings(inst) {
    if (!inst) return;
    const spec = inst.spec;
    const body = h('div', { class: 'col' });
    const vals = {};
    if (spec.src === 'builtin') {
      const def = BUILTINS.find((d) => d.kind === spec.kind);
      if (!def.params.length) { toast('لا توجد إعدادات لهذا المؤشر'); return; }
      def.params.forEach((p, i) => {
        const [label, , dflt, type] = p;
        const cur = spec.params[i] ?? dflt;
        let inp;
        if (type === 'ma') inp = h('select', {}, MA_NAMES.map((n, k) => h('option', { value: k, selected: k === cur }, n)));
        else if (type === 'price') inp = h('select', {}, Object.entries(PRICE_NAMES).map(([k, n]) => h('option', { value: k, selected: +k === cur }, n)));
        else if (type === 'sto') inp = h('select', {}, h('option', { value: 0, selected: cur === 0 }, 'Low/High'), h('option', { value: 1, selected: cur === 1 }, 'Close/Close'));
        else inp = h('input', { type: 'number', value: cur, step: type === 'double' ? 'any' : 1 });
        vals[i] = { inp, type };
        body.append(h('div', { class: 'field' }, h('label', {}, label), inp));
      });
    } else if (spec.src === 'mql' && inst.meta) {
      for (const p of inst.meta.inputs) {
        const cur = spec.inputs[p.name] ?? p.def;
        let inp;
        if (p.kind === 'bool') inp = h('select', {}, h('option', { value: 'true', selected: !!cur }, 'true'), h('option', { value: 'false', selected: !cur }, 'false'));
        else if (p.kind === 'enum' && p.options) inp = h('select', {}, p.options.map((o) => h('option', { value: o.value, selected: o.value === cur }, o.label)));
        else inp = h('input', { type: p.kind === 'string' ? 'text' : 'number', value: cur, step: 'any' });
        vals[p.name] = { inp, type: p.kind };
        body.append(h('div', { class: 'field' }, h('label', {}, p.label), inp));
      }
      if (!inst.meta.inputs.length) body.append(h('div', { class: 'note' }, 'لا توجد مدخلات لهذا المؤشر'));
    } else { toast('لا توجد إعدادات'); return; }
    const s = sheet({
      title: inst.title, body,
      footer: [h('button', { class: 'btn pri', style: { flex: 1 }, onclick: () => {
        if (spec.src === 'builtin') spec.params = Object.keys(vals).map((k) => +vals[k].inp.value);
        else for (const [k, v] of Object.entries(vals)) spec.inputs[k] = v.type === 'bool' ? v.inp.value === 'true' : v.type === 'string' ? v.inp.value : +v.inp.value;
        this.app.saveState(); s.close(); this.buildIndicators();
      } }, 'تطبيق'), h('button', { class: 'btn', onclick: () => s.close() }, 'إلغاء')],
    });
  }

  // ---------------------------------------------------------------- objects (drawings)
  buildRail() {
    this.rail.innerHTML = '';
    this.rail.append(h('button', { class: 'ib', title: 'مؤشر', html: ic('cursor'), onclick: () => this.setRailTool(null) }));
    for (const [k, t] of Object.entries(TOOLS)) this.rail.append(h('button', { class: 'ib', title: t.name, 'data-tool': k, html: ic(TOOL_ICONS[k] || 'trend'), onclick: () => this.setRailTool(k) }));
    this.rail.append(h('button', { class: 'ib', title: 'مغناطيس', html: ic('magnet'), onclick: (e) => { this.chart.opts.magnet = !this.chart.opts.magnet; e.currentTarget.classList.toggle('on', this.chart.opts.magnet); } }));
    this.rail.append(h('button', { class: 'ib', title: 'حذف كل الكائنات', html: ic('trash'), onclick: () => { this.chart.setDrawings([]); this.saveDrawings(); toast('تم حذف الكائنات'); } }));
    this.railBtn.classList.toggle('on', !!this.C.rail);
  }
  setRailTool(k) {
    this.chart.setTool(k);
    for (const b of this.rail.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === k);
    if (k) toast('اضغط على الرسم: ' + TOOLS[k].name);
  }
  toggleRail() {
    this.C.rail = !this.C.rail;
    this.rail.classList.toggle('hidden', !this.C.rail);
    this.railBtn.classList.toggle('on', this.C.rail);
    this.app.saveState();
    setTimeout(() => this.chart.resize(), 30);
  }
  showDrawPop(d) {
    const p = this.drawPop;
    if (!d) { p.classList.add('hidden'); return; }
    p.innerHTML = '';
    const col = h('input', { type: 'color', value: (d.style.color || '#2962ff').slice(0, 7), oninput: (e) => { d.style.color = e.target.value; this.chart.invalidate(); this.saveDrawings(); } });
    p.append(col,
      h('button', { class: 'ib sm', html: '<b>1</b>', onclick: () => { d.style.width = d.style.width >= 4 ? 1 : d.style.width + 1; this.chart.invalidate(); this.saveDrawings(); } }),
      h('button', { class: 'ib sm', html: ic('copy'), onclick: () => { const c = JSON.parse(JSON.stringify(d)); c.id = 'd' + Date.now(); this.chart.drawings.push(c); this.chart.invalidate(); this.saveDrawings(); } }),
      h('button', { class: 'ib sm', html: ic('trash'), onclick: () => { this.chart.setDrawings(this.chart.drawings.filter((x) => x !== d)); this.chart.select(null); this.saveDrawings(); } }));
    p.classList.remove('hidden');
  }
  saveDrawings() {
    this.app.state.drawings = this.app.state.drawings || {};
    this.app.state.drawings['T:' + this.C.symbol] = this.chart.drawings;
    this.app.saveState();
  }

  // ---------------------------------------------------------------- period separators
  drawSeparators(ch, ctx, pane) {
    if (this.C.separators === false || !ch.n) return;
    const tfMin = TF_MINUTES[this.C.tf] || 1;
    if (tfMin >= 43200) return;
    const T = ch.bars.t;
    const key = (t) => { const d = new Date(t); return tfMin >= 1440 ? d.getUTCFullYear() * 12 + d.getUTCMonth() : tfMin >= 240 ? Math.floor((Math.floor(t / 86400000) + 4) / 7) : Math.floor(t / 86400000); };
    ctx.save();
    ctx.strokeStyle = this.chart.theme.text2; ctx.globalAlpha = 0.35; ctx.setLineDash([3, 4]); ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = Math.max(1, ch.i0); i <= ch.i1; i++) if (key(T[i]) !== key(T[i - 1])) { const x = Math.round(ch.xOf(i) - ch.spacing / 2) + 0.5; ctx.moveTo(x, pane.top); ctx.lineTo(x, pane.top + pane.h); }
    ctx.stroke();
    ctx.restore();
  }

  // ---------------------------------------------------------------- menu
  async moreMenu() {
    const C = this.C;
    const on = (b) => (b !== false ? '  ✓' : '');
    const v = await menu('الرسم البياني', [
      { label: 'شموع يابانية' + (C.type === 'candles' ? '  ✓' : ''), value: 'candles', icon: ic('candles2') },
      { label: 'أعمدة (Bars)' + (C.type === 'bars' ? '  ✓' : ''), value: 'bars', icon: ic('candles') },
      { label: 'خط' + (C.type === 'line' ? '  ✓' : ''), value: 'line', icon: ic('trend') },
      { label: 'أحجام التيك' + on(!!C.volumes), value: 'vol', icon: ic('results') },
      { label: 'الشبكة' + on(C.grid), value: 'grid', icon: ic('layers') },
      { label: 'خط سعر Ask' + on(C.askLine), value: 'ask', icon: ic('hline') },
      { label: 'فواصل الفترات' + on(C.separators), value: 'sep', icon: ic('vline') },
      { label: 'مستويات التداول' + on(C.levels), value: 'levels', icon: ic('trades') },
      { label: 'سجل الصفقات على الرسم' + on(C.history), value: 'hist', icon: ic('history') },
      { label: 'حذف كل المؤشرات', value: 'clearInd', icon: ic('trash') },
    ]);
    if (!v) return;
    if (['candles', 'bars', 'line'].includes(v)) C.type = v;
    else if (v === 'vol') C.volumes = !C.volumes;
    else if (v === 'grid') C.grid = C.grid === false;
    else if (v === 'ask') C.askLine = C.askLine === false;
    else if (v === 'sep') C.separators = C.separators === false;
    else if (v === 'levels') C.levels = C.levels === false;
    else if (v === 'hist') C.history = C.history === false;
    else if (v === 'clearInd') { C.indicators = []; this.buildIndicators(); }
    this.app.saveState();
    this.applyTheme();
    this.refreshTrade(); this.refreshHistory();
  }
}
