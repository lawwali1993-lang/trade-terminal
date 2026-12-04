// Terminal chart (MT5 Android layout): toolbar, one-click SELL/BUY panel, live replay candles, all MT5 indicators
// (several per window, indicator on indicator), objects, trade levels (drag SL/TP), pending orders by long press.
import { Chart } from '../../chart/chart.js';
import { TOOLS } from '../../chart/drawings.js';
import { h, sheet, toast, menu, haptic, confirmBox } from '../dom.js';
import { ic } from '../icons.js';
import { BUILTINS } from '../../core/chart-ind.js';
import { tradesOverlay, objectsOverlay } from '../../core/overlays.js';
import { TF_MINUTES, tfShort } from '../../mql/constants.js';
import { compileFile } from '../../core/compile.js';
import { LiveBuiltin, LiveCustom, LiveDerived } from '../../term/live-ind.js';
import { ACT, OT, RC_AR } from '../../term/account.js';
import { priceHTML, money, vol, p2 } from '../../term/fmt.js';
import { IndicatorsPage, indicatorSettings, isPriceInd, LV_COLOR } from './indicators.js';
import { speedLabel } from './strip.js';
import { tstr, DAYS_AR } from '../../term/fmt.js';
import { MT_SVG as SVG } from './mticons.js';

export const TFS = [1, 5, 15, 30, 16385, 16388, 16408, 32769, 49153];
const THEME = {
  light: { name: 'light', bg: '#ffffff', bg2: '#f3f5f8', grid: 'rgba(206,210,216,0.95)', text: '#111111', text2: '#5c6470', axisBg: '#ffffff', border: '#d2d5da', up: '#52a39a', down: '#e0534d', wickUp: '#52a39a', wickDown: '#e0534d', volUp: 'rgba(38,166,154,0.4)', volDown: 'rgba(239,83,80,0.4)', cross: '#7d8591', crossLabel: '#2b3442', line: '#1f6fe5', selection: '#1f6fe5', pineBg: '#ffffffff', pineFg: '#1b1f26ff' },
  dark: { name: 'dark', bg: '#000000', bg2: '#121212', grid: 'rgba(70,76,88,0.7)', text: '#e4e6ea', text2: '#8a93a3', axisBg: '#000000', border: '#2a2f38', up: '#52a39a', down: '#e0534d', wickUp: '#52a39a', wickDown: '#e0534d', volUp: 'rgba(38,166,154,0.4)', volDown: 'rgba(239,83,80,0.4)', cross: '#8a94a8', crossLabel: '#2a3446', line: '#4c8dff', selection: '#4c8dff', pineBg: '#000000ff', pineFg: '#d6dae2ff' },
};

let uidc = 1;

export class TChartView {
  constructor(app) {
    this.app = app;
    this.C = app.T.chart;
    if (this.C.oneClick === undefined || this.C.oneClickV2 === undefined) { this.C.oneClick = true; this.C.oneClickV2 = 1; }
    this.inds = [];
    this.el = h('section', { class: 'tv hidden mtchart', id: 'tv-c' });
    const btn = (svg, title, fn, cls = '') => h('button', { class: 'ib ' + cls, title, html: svg, onclick: fn });
    this.crossBtn = btn(SVG.cross, 'مؤشر التقاطع', () => this.toggleCross());
    this.tfBtn = h('button', { class: 'mt-tf', onclick: () => this.pickTf() });
    // RTL toolbar like MT5 Arabic: menu at the right, then crosshair, indicators, timeframe, objects, trade
    this.rpPlay = h('button', { class: 'rp play', title: 'تشغيل / إيقاف', onclick: () => app.strip.toggle() });
    this.rpSpd = h('button', { class: 'rp spd', title: 'السرعة', onclick: () => app.strip.pickSpeed() });
    this.rpStep = h('button', { class: 'rp', title: 'شمعة للأمام', html: ic('next'), onclick: () => app.strip.step() });
    this.el.append(h('header', { class: 'mtbar' },
      btn(SVG.menu, 'القائمة', () => app.openDrawer()), h('div', { class: 'spacer' }), h('div', { class: 'rpg' }, this.rpPlay, this.rpSpd, this.rpStep), h('div', { class: 'spacer' }),
      this.crossBtn, btn(SVG.ind, 'المؤشرات', () => this.openIndicators()), this.tfBtn,
      btn(SVG.objects, 'الكائنات', () => this.objectsMenu(), 'color'), btn(SVG.trade, 'أمر جديد', () => app.openOrder({ symbol: this.C.symbol }), 'color')));
    this.oneClick = this.buildOneClick();
    this.el.append(this.oneClick);
    this.chartEl = h('div');
    this.busy = h('div', { class: 'cbusy hidden' }, h('div', { class: 'spin' }), h('span', {}, 'جارِ التحميل...'));
    this.msg = h('div', { class: 'chart-msg hidden' });
    this.drawPop = h('div', { id: 'drawPop', class: 'floatbar hidden' });
    this.symName = h('b'); this.symTf = h('span', { class: 'tf' }); this.symDesc = h('div', { class: 'desc' });
    this.clockEl = h('div', { class: 'clk', onclick: (e) => { e.stopPropagation(); app.strip.timeSheet(); } });
    this.symOv = h('div', { class: 'symov', onclick: () => this.pickSymbol() }, h('div', {}, this.symName, h('span', { class: 'car' }, '▾'), this.symTf), this.symDesc, this.clockEl);
    const box = h('div', { class: 'cbox' }, this.chartEl, this.symOv, this.drawPop, this.msg, this.busy);
    this.el.append(h('div', { class: 'cwrap' }, box));
    this.chart = new Chart(this.chartEl, {
      onSelectDrawing: (d) => this.showDrawPop(d),
      onDrawingCreated: () => { this.saveDrawings(); this.chart.setTool(null); },
      onDrawingChanged: () => this.saveDrawings(),
      onLegend: (act, ind) => this.legendAction(act, ind),
      onTradeDrag: (line, price) => this.tradeDrag(line, price),
      onTradeTap: (line) => this.tradeTap(line),
      onLongPress: (p) => this.chartLongPress(p),
    });
    this.chart.followMode = true; this.chart.follow = true;
    this.chart.opts.mt5Time = true; this.chart.opts.gridDash = true; this.chart.opts.mt5 = true;
    this.history = tradesOverlay();
    this.history.showLines = true;
    this.indObjs = objectsOverlay();
    this.seps = { pane: 'main', draw: (ch, ctx, pane) => this.drawSeparators(ch, ctx, pane) };
    this.chart.overlays = [this.seps, this.indObjs, this.history];
    this.applyTheme();
    this.C.crosshair = false;
    this.renderTf();
  }
  applyTheme() {
    const th = THEME[this.app.T.theme] || THEME.light;
    this.chart.theme = { ...th };
    this.chart.setOptions({ chartType: this.C.type === 'bars' ? 'bars' : this.C.type === 'line' ? 'line' : 'candles', showVolume: !!this.C.volumes, grid: this.C.grid !== false });
    this.chart.invalidate();
  }
  renderTf() { this.tfBtn.textContent = tfShort(this.C.tf); }
  async pickTf() {
    const v = await menu('الإطار الزمني', TFS.map((tf) => ({ label: tfShort(tf) + (tf === this.C.tf ? '  ✓' : ''), value: tf, icon: ic('clock') })));
    if (v) this.setTf(v);
  }
  setTf(tf) { this.C.tf = tf; this.renderTf(); this.app.saveState(); this.reload(); }

  // ---------------------------------------------------------------- data
  show() {
    this.oneClick.classList.toggle('hidden', !this.C.oneClick);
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
      this.symName.textContent = A.symLabel(sym); this.symTf.textContent = tfShort(this.C.tf); this.symDesc.textContent = spec.description;
      this.renderTf();
      this.loaded = true; this.loadedSym = sym; this.loadedTf = this.C.tf;
      this.pushBars(false);
      this.chart.scrollToEnd();
      this.chart.setDrawings(((A.state.drawings || {})['T:' + sym]) || []);
      this.buildIndicators();
      this.refreshHistory();
      this.refreshTrade();
      this._ock = 0; this.updateOneClick();
    } catch (e) { console.error(e); toast('تعذر تحميل الرسم: ' + e.message); }
    this.setBusy(false);
  }
  pushBars(keep) {
    const s = this.feed.series.get(this.C.tf);
    const n = s.cur + 1;
    if (n <= 0) { this.chart.setBars(null); this.showMsg('لا توجد بيانات قبل هذا التاريخ'); return; }
    const sub = (a) => a.subarray(0, n);
    this.bars = { t: this.tms.subarray(0, n), o: sub(s.o), h: sub(s.h), l: sub(s.l), c: sub(s.c), v: sub(s.v), length: n };
    // MT5 bar countdown under the price tag
    const tfSec = (TF_MINUTES[this.C.tf] || 1) * 60;
    const left = tfSec < 86400 * 7 ? Math.max(0, s.t[s.cur] + tfSec - Math.floor(this.app.market.clock / 1000)) : -1;
    this.chart.countdown = left >= 0 && !this.feed.q.closed ? (left >= 3600 ? `${Math.floor(left / 3600)}:${p2(Math.floor(left % 3600 / 60))}:${p2(left % 60)}` : `${p2(Math.floor(left / 60))}:${p2(left % 60)}`) : '';
    this.chart.setBars(this.bars, keep, true);
  }
  showMsg(t) { this.msg.textContent = t || ''; this.msg.classList.toggle('hidden', !t); }
  /** replay controls in the toolbar and the server clock under the symbol name */
  replayUi(ts) {
    const M = this.app.market;
    if (this._rpPlaying !== M.playing) { this._rpPlaying = M.playing; this.rpPlay.innerHTML = ic(M.playing ? 'pause' : 'play'); this.rpPlay.classList.toggle('on', M.playing); }
    if (this._rpSpeed !== M.speed) { this._rpSpeed = M.speed; this.rpSpd.textContent = speedLabel(M.speed); }
    if (ts - (this._rpClk || 0) < 200 && ts) return;
    this._rpClk = ts;
    const sec = Math.floor(M.clock / 1000);
    const t = tstr(sec) + '  ' + DAYS_AR[new Date(sec * 1000).getUTCDay()];
    if (t !== this._rpTxt) { this._rpTxt = t; this.clockEl.textContent = t; }
  }
  frame(dirty, ts, force) {
    this.replayUi(ts || performance.now());
    if (!this.loaded || !this.feed) return;
    const A = this.app, sym = this.C.symbol;
    if (dirty.has(sym) || force) {
      this.pushBars(true);
      for (const ind of this.inds) {
        if (!ind.live) continue;
        try {
          if (ind.live instanceof LiveBuiltin || ind.live instanceof LiveDerived) ind.live.update();
          else if (ind.live.update(force)) { ind.res = ind.live.res; this.applyLevels(ind); ind.offset = ind.live.offset; ind.title = ind.live.title; this.indObjs.set(this.inds.flatMap((x) => (x.live && x.live.objects) || [])); this._legend = true; }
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
    if (ts - (this._cd || 0) > 500 && !dirty.has(sym)) { this._cd = ts; this.pushBars(true); }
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

  // ---------------------------------------------------------------- one-click trading panel (SELL | lot | BUY)
  buildOneClick() {
    this.ocSell = h('button', { class: 'oc', onclick: () => this.quick(OT.SELL) }, h('small', {}, 'SELL'), h('b'));
    this.ocBuy = h('button', { class: 'oc', onclick: () => this.quick(OT.BUY) }, h('small', {}, 'BUY'), h('b'));
    this.ocLot = h('input', { type: 'text', inputmode: 'decimal', lang: 'en', dir: 'ltr', value: (+this.C.lot || 0.01).toFixed(2), onfocus: (e) => e.target.select(), onchange: (e) => this.setLot(+String(e.target.value).replace(',', '.')) });
    const stepBtn = (svg, d) => h('button', { class: 'lotb', html: svg, onclick: () => this.setLot((+this.C.lot || 0.01) + d) });
    return h('div', { class: 'ocbar' + (this.C.oneClick ? '' : ' hidden') }, this.ocSell, h('div', { class: 'oclot' }, stepBtn(SVG.dn, -0.01), this.ocLot, stepBtn(SVG.up, 0.01)), this.ocBuy);
  }
  setLot(v) {
    const spec = this.feed ? this.feed.spec : { volMin: 0.01, volMax: 100, volStep: 0.01 };
    v = Math.min(spec.volMax, Math.max(spec.volMin, Math.round(v / spec.volStep) * spec.volStep));
    this.C.lot = +v.toFixed(2);
    this.ocLot.value = this.C.lot.toFixed(2);
    this.app.saveState();
  }
  updateOneClick() {
    if (!this.C.oneClick || !this.feed) return;
    const q = this.feed.q, d = this.feed.spec.digits;
    if (q.msc === this._ock) return;
    this._ock = q.msc;
    this.ocSell.lastChild.innerHTML = priceHTML(q.bid, d);
    this.ocBuy.lastChild.innerHTML = priceHTML(q.ask, d);
    const cls = q.dir < 0 ? 'd' : 'u';
    this.ocSell.className = 'oc ' + cls; this.ocBuy.className = 'oc ' + cls;
  }
  toggleOneClick() {
    this.C.oneClick = !this.C.oneClick;
    this.oneClick.classList.toggle('hidden', !this.C.oneClick);
    this._ock = 0; this.updateOneClick();
    this.app.saveState();
    setTimeout(() => this.chart.resize(), 30);
  }
  quick(type) {
    haptic(10);
    const r = this.app.trade({ action: ACT.DEAL, symbol: this.C.symbol, type, volume: +this.C.lot || 0.01 });
    if (!r.ok) toast(RC_AR[r.retcode] || r.comment);
  }
  /** long press on the chart: pending orders at that price (MT5 trading from the chart) */
  async chartLongPress(p) {
    if (p.pane !== 'main' || !this.feed) return;
    haptic(15);
    const A = this.app, q = this.feed.q, spec = this.feed.spec;
    if (!q.bid) return;
    const price = Math.round(p.price / spec.point) * spec.point;
    const f = (v) => v.toFixed(spec.digits);
    const lot = +this.C.lot || 0.01;
    const above = price > q.ask, below = price < q.bid;
    const items = [];
    if (below) items.push({ label: `Buy Limit ${vol(lot)} at ${f(price)}`, value: OT.BUY_LIMIT, icon: ic('arrowup') }, { label: `Sell Stop ${vol(lot)} at ${f(price)}`, value: OT.SELL_STOP, icon: ic('arrowdn') });
    if (above) items.push({ label: `Sell Limit ${vol(lot)} at ${f(price)}`, value: OT.SELL_LIMIT, icon: ic('arrowdn') }, { label: `Buy Stop ${vol(lot)} at ${f(price)}`, value: OT.BUY_STOP, icon: ic('arrowup') });
    items.push({ label: 'أمر جديد بهذا السعر...', value: 'order', icon: ic('neworder') }, { label: 'خط أفقي هنا', value: 'hline', icon: ic('hline') }, { label: 'مؤشر التقاطع', value: 'cross', icon: ic('cross') });
    const v = await menu(`${spec.name} · ${f(price)}`, items);
    if (v === undefined || v === null) return;
    if (v === 'order') { A.openOrder({ symbol: spec.name, type: above ? OT.SELL_LIMIT : OT.BUY_LIMIT, price }); return; }
    if (v === 'cross') { this.toggleCross(p.x, p.y); return; }
    if (v === 'hline') { this.chart.drawings.push({ id: 'd' + Date.now(), type: 'hline', pts: [{ t: this.bars.t[this.bars.length - 1], p: price }], style: { color: '#2962ff', width: 1, dash: 'solid' } }); this.chart.invalidate(); this.saveDrawings(); return; }
    const r = A.trade({ action: ACT.PENDING, symbol: spec.name, type: v, volume: lot, price });
    toast(r.ok ? `#${r.order} ${['', '', 'buy limit', 'sell limit', 'buy stop', 'sell stop'][v]} ${vol(lot)} at ${f(price)}` : 'تعذّر: ' + (RC_AR[r.retcode] || r.comment));
  }
  toggleCross(x, y) {
    const ch = this.chart;
    this.C.crosshair = !this.C.crosshair;
    if (this.C.crosshair) { ch.crossLocked = true; ch.setCross(x ?? ch.W / 2, y ?? ch.H / 2); }
    else { ch.crossLocked = false; ch.cross = null; ch.invalidateOverlay(); }
    this.crossBtn.classList.toggle('on', this.C.crosshair);
  }

  // ---------------------------------------------------------------- symbol
  async pickSymbol() {
    const A = this.app;
    const v = await menu('الرمز', A.watch.map((s) => ({ label: s, sub: A.spec(s).description, value: s, icon: ic('candles2') })));
    if (v && v !== this.C.symbol) { this.C.symbol = v; A.saveState(); this.reload(); }
  }

  // ---------------------------------------------------------------- indicators (MT5: windows, several per window, apply to indicator data)
  openIndicators() { this.app.openPage(new IndicatorsPage(this.app, this)); }
  addIndicator(spec) {
    spec.uid = spec.uid || 'i' + (uidc++) + Date.now() % 100000;
    this.C.indicators.push(spec);
    this.app.saveState();
    this.buildIndicators();
  }
  /** window of an indicator spec: 'main' or a sub-window id */
  winOf(spec, liveWindow) {
    if (spec.win && spec.win !== 'main') return spec.win;
    if (liveWindow && liveWindow !== 'main') return 'w' + spec.uid;
    return 'main';
  }
  buildIndicators() {
    if (!this.feed) return;
    const A = this.app;
    const s = this.feed.series.get(this.C.tf);
    this.inds = [];
    const byWin = new Map();
    for (const spec of this.C.indicators) {
      const inst = { spec, uid: spec.uid, title: '', visible: spec.visible !== false, offset: 0, res: null, error: null, paneId: 'main', live: null };
      try {
        if (spec.src === 'builtin') {
          const def = BUILTINS.find((d) => d.kind === spec.kind);
          let L;
          const winGuess = spec.win || 'main';
          const sibs = byWin.get(winGuess) || [];
          if ((spec.applyTo === 'first' || spec.applyTo === 'prev') && isPriceInd(def) && sibs.length) {
            const par = spec.applyTo === 'first' ? sibs[0] : sibs[sibs.length - 1];
            if (!par.live || !(par.live instanceof LiveBuiltin || par.live instanceof LiveDerived)) throw new Error('التطبيق على بيانات مؤشر يتطلب مؤشراً مدمجاً قبله في النافذة');
            L = new LiveDerived(def, spec.params, s, par.live);
            L.update();
            inst.title = L.title;
            inst.scaleOf = par;
          } else {
            L = new LiveBuiltin(def, spec.params, s);
            L.update();
            inst.title = L.title;
          }
          inst.live = L; inst.res = L.res;
          inst.paneId = this.winOf(spec, L.window);
          if (inst.paneId === 'main') inst.scale = 'none';
          const I = L instanceof LiveDerived ? L.child.I : L.I;
          if (Number.isFinite(I.min) && Number.isFinite(I.max) && I.max > I.min) { inst.fixed = [I.min, I.max]; inst.scaleOf = null; }
          this.applyLevels(inst);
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
          inst.paneId = this.winOf(spec, L.window);
          if (inst.paneId === 'main') inst.scale = 'none';
          this.applyLevels(inst);
        }
      } catch (e) {
        console.error(e);
        inst.error = { msg: e.message };
        inst.title = spec.kind || (A.files.find((x) => x.id === spec.fileId) || {}).name || 'indicator';
        inst.paneId = spec.win || 'main';
        toast('خطأ في المؤشر: ' + e.message);
      }
      // remember the real window so later indicators can join it
      if (!spec.win || spec.win === 'main') spec.win = inst.paneId;
      if (!byWin.has(inst.paneId)) byWin.set(inst.paneId, []);
      byWin.get(inst.paneId).push(inst);
      this.inds.push(inst);
    }
    // order: an indicator calculated on another one must update after it (array order already guarantees it)
    this.indObjs.set(this.inds.flatMap((x) => (x.live && x.live.objects) || []));
    this.chart.setIndicators(this.inds);
  }
  /** MT5 levels: user levels (value + description) or the defaults, drawn dashed in the level colour */
  applyLevels(inst) {
    const spec = inst.spec, res = inst.res;
    if (!res) return;
    const base = spec.levels ? spec.levels : res.out.hlines.map((x) => ({ v: x.price, d: x.title || '' }));
    res.out.hlines = base.filter((x) => Number.isFinite(+x.v)).map((x, k) => ({ id: 'lv' + k, price: +x.v, title: x.d || '', color: spec.lvColor || LV_COLOR, style: spec.lvStyle || 'dashed', lineWidth: 1, display: 1 }));
  }
  legendAction(act, ind) {
    if (act === 'toggle') { ind.spec.visible = ind.visible === false; ind.visible = ind.spec.visible; this.app.saveState(); this.chart.setIndicators(this.inds); }
    else if (act === 'remove') this.removeIndicator(ind.spec.uid);
    else if (act === 'settings') indicatorSettings(this.app, this, ind.spec, ind);
    else if (act === 'source') { if (ind.spec.fileId) this.app.openEditor(ind.spec.fileId); else toast('مؤشر MT5 مدمج'); }
  }
  removeIndicator(uid) {
    const C = this.C;
    const spec = C.indicators.find((x) => x.uid === uid);
    C.indicators = C.indicators.filter((x) => x.uid !== uid);
    // indicators applied to its data fall back to Close
    if (spec) for (const o of C.indicators) if (o.win === spec.win && (o.applyTo === 'first' || o.applyTo === 'prev') && !C.indicators.some((x) => x.win === o.win && x !== o && C.indicators.indexOf(x) < C.indicators.indexOf(o))) o.applyTo = 1;
    this.app.saveState();
    this.buildIndicators();
  }

  // ---------------------------------------------------------------- objects (MT5 objects list)
  async objectsMenu() {
    const items = Object.entries(TOOLS).map(([k, t]) => ({ label: t.name, value: k, icon: ic({ trend: 'trend', ray: 'ray', extended: 'channel', arrow: 'trend', hline: 'hline', hray: 'hline', vline: 'vline', rect: 'rect', channel: 'channel', fib: 'fib', long: 'longpos', short: 'shortpos', measure: 'ruler', text: 'text' }[k] || 'trend') }));
    items.push({ label: 'المغناطيس' + (this.chart.opts.magnet ? '  ✓' : ''), value: '_mag', icon: ic('magnet') }, { label: 'حذف كل الكائنات', value: '_clear', icon: ic('trash') });
    const v = await menu('الكائنات', items);
    if (!v) return;
    if (v === '_mag') { this.chart.opts.magnet = !this.chart.opts.magnet; return; }
    if (v === '_clear') { if (await confirmBox('حذف كل الكائنات من الرسم؟', 'حذف', true)) { this.chart.setDrawings([]); this.saveDrawings(); } return; }
    this.chart.setTool(v);
    toast('اضغط على الرسم لوضع: ' + TOOLS[v].name);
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
      { label: 'التداول بنقرة واحدة' + on(C.oneClick), value: 'oc', icon: ic('oneclick') },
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
    else if (v === 'oc') { this.toggleOneClick(); return; }
    this.app.saveState();
    this.applyTheme();
    this.refreshTrade(); this.refreshHistory();
  }
}
