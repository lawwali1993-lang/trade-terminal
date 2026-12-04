// Trade Terminal — app shell: replay market + training account + MT5-style tabs; reuses the Robot Lab
// MQL5 compiler, strategy tester, library and results as full-screen pages.
import { h, $, toast, closeTopSheet } from './ui/dom.js';
import { ic } from './ui/icons.js';
import { kv, files as fileStore } from './core/store.js';
import { listSymbols, loadSymbol, evict } from './core/data.js';
import { SeriesSet } from './engine/series.js';
import { makeBase, DEFAULT_ACCOUNT } from './engine/tester.js';
import { compileFile, indicatorLibrary, suggestName, detectKind } from './core/compile.js';
import { Runner } from './core/runner.js';
import { SAMPLES } from './core/samples.js';
import { ChartView } from './ui/chart-view.js';
import { LibraryView, EditorView } from './ui/library-view.js';
import { TesterView } from './ui/tester-view.js';
import { ResultsView } from './ui/results-view.js';
import { ReplayMarket } from './term/replay.js';
import { Account, RS } from './term/account.js';
import { makeSpec, ORDER_PREF } from './term/symbols.js';
import { QuotesView } from './ui/term/quotes.js';
import { TChartView } from './ui/term/chart.js';
import { TradeView } from './ui/term/trade.js';
import { HistoryView } from './ui/term/history.js';
import { SettingsView } from './ui/term/settings.js';
import { MessagesView } from './ui/term/messages.js';
import { ReplayStrip } from './ui/term/strip.js';
import { OrderPage } from './ui/term/order.js';
import { SetupPage } from './ui/term/setup.js';
import { DataPage } from './ui/term/pages.js';
import { money } from './term/fmt.js';

const DEFAULT_STATE = {
  // reused Robot Lab pages
  chart: { symbol: 'XAUUSD', tf: 15, indicators: [], showTrades: true, rail: false, type: 'candles' },
  tester: { fileId: null, symbol: 'XAUUSD', period: 15, preset: '3m', from: '', to: '', model: 'ohlc', deposit: 10000, currency: 'USD', leverage: 2000, spreadMode: 'fixed', spread: 20, commission: 0, visual: false, inputs: {}, opt: { enabled: false, criterion: 'net', algo: 'full', ranges: {} } },
  account: { stopOut: 0, marginCall: 60, hedgedMarginPct: 0, hedging: true, limitOrders: 0 },
  specs: {},
  settings: { serverOffset: 0, logTrades: true, everyCap: 60 },
  drawings: {},
  // terminal
  term: {
    tab: 'q', theme: 'light', quoteMode: 'advanced', sounds: true, vibrate: true,
    chart: { symbol: 'XAUUSD', tf: 16385, type: 'candles', indicators: [], volumes: false, grid: true, askLine: true, separators: true, levels: true, history: true, oneClick: false, lot: 0.01, rail: false, crosshair: false },
    symSpecs: {}, lastVolume: {}, maxTicks: 40, skipGaps: true,
  },
};
const TABS = [['q', 'طلبات الأسعار', 'quotes'], ['c', 'الرسم البياني', 'candles2'], ['t', 'التداول', 'tradeup'], ['h', 'السجل', 'history'], ['m', 'الرسائل', 'chat']];
const LEGACY = { lib: 'المكتبة', test: 'مختبر الاستراتيجيات', res: 'نتائج الاختبار', chart: 'شارت الاختبار' };

class App {
  async boot() {
    const status = (t) => { const e = $('#splashStatus'); if (e) e.textContent = t; };
    status('تحميل الإعدادات...');
    const saved = await kv.get('state', null);
    this.state = merge(structuredClone(DEFAULT_STATE), saved || {});
    this.T = this.state.term;
    this.applyTheme(this.T.theme, true);
    this.files = await fileStore.all();
    if (!this.files.length && !(await kv.get('seeded', false))) {
      for (const s of SAMPLES) await this.createFile(s.name, s.source, s.kind, true);
      await kv.set('seeded', true);
    }
    this.runner = new Runner();
    this.seriesCache = new Map();
    this.bases = new Map();
    this.specCache = new Map();
    this.loading = new Map();
    this.lastResult = await kv.get('lastResult', null);
    this.journal = [];
    this.messages = [];
    this.pages = [];
    // reused Robot Lab views (opened as pages)
    this.views = { chart: new ChartView(this), lib: new LibraryView(this), test: new TesterView(this), res: new ResultsView(this) };
    this.editor = new EditorView(this);
    $('#pages').append(this.editor.el);
    // market & account
    status('تجهيز السوق...');
    this.market = new ReplayMarket({
      tick: (f, first) => { if (this.account) this.account.tick(f.name, first); },
      focus: () => this.focusSymbols(),
      end: (s) => { toast(`انتهت البيانات التاريخية لـ ${s} — حدّث التطبيق للحصول على بيانات أحدث`, 4000); this.strip && this.strip.render(); },
      seek: () => { if (this.tabs) this.tabs.c.onSeek(); },
    });
    this.market.maxTicks = this.T.maxTicks || 40;
    this.market.skipGaps = this.T.skipGaps !== false;
    const syms = await this.symbols();
    const sess = await kv.get('term.session', null);
    this.session = sess;
    const avail = syms.map((s) => s.name);
    if (sess && sess.account) {
      this.market.clock = sess.clock;
      this.market.speed = sess.speed || 60;
      this.account = Account.restore(sess.account, this.market, this.accHooks());
      this.journal = sess.journal || [];
      this.messages = sess.messages || [];
      this.watch = (sess.watch || []).filter((s) => avail.includes(s));
      // symbols added by an app update appear in Market Watch automatically
      const known = sess.known || sess.watch || [];
      for (const s of ORDER_PREF.filter((x) => avail.includes(x)).concat(avail)) if (!known.includes(s) && !this.watch.includes(s)) this.watch.push(s);
    } else {
      this.watch = ORDER_PREF.filter((s) => avail.includes(s)).concat(avail.filter((s) => !ORDER_PREF.includes(s)));
      this.market.speed = 60;
    }
    if (!this.watch.length && avail.length) this.watch = [avail[0]];
    if (!this.watch.includes(this.T.chart.symbol)) this.T.chart.symbol = this.watch[0] || 'XAUUSD';
    // load the chart symbol first, then the rest of Market Watch in the background
    status('تحميل بيانات ' + this.T.chart.symbol + '...');
    try {
      const base = await this.baseOf(this.T.chart.symbol, status);
      if (!sess || !sess.account) this.market.clock = defaultStart(base);
      await this.ensureFeed(this.T.chart.symbol);
    } catch (e) { console.error(e); toast('تعذر تحميل البيانات: ' + e.message, 5000); }
    if (!this.account) this.account = this.newAccount({}, this.market.clock);
    // views
    this.tabs = { q: new QuotesView(this), c: new TChartView(this), t: new TradeView(this), h: new HistoryView(this), m: new MessagesView(this) };
    this.menuView = new SettingsView(this);
    const vbox = $('#views');
    for (const v of Object.values(this.tabs)) vbox.append(v.el);
    this.strip = new ReplayStrip(this);
    $('#replay').replaceWith(this.strip.el);
    const bar = $('#tabbar');
    this.tabBtns = {};
    for (const [k, label, icon] of TABS) {
      const lab = h('em', {}, label);
      const b = h('button', { onclick: () => this.go(k) }, h('span', { html: ic(icon) }), lab);
      b.lab = lab; b.label0 = label;
      this.tabBtns[k] = b;
      bar.append(b);
    }
    window.rlBack = () => this.back();
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') this.back(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this.saveSession(); } });
    window.rlIncoming = () => this.takeIncoming();
    this.go(this.T.tab && this.T.tab !== 's' ? this.T.tab : 'q');
    const sp = $('#splash');
    sp.classList.add('out');
    setTimeout(() => sp.remove(), 450);
    setTimeout(() => this.takeIncoming(), 300);
    if (!sess || !sess.account) setTimeout(() => this.openPage(new SetupPage(this, true)), 350);
    // background: remaining Market Watch symbols
    setTimeout(async () => { for (const s of this.watch) { try { await this.ensureFeed(s); await new Promise((r) => setTimeout(r, 300)); } catch (e) { console.warn(s, e); } } }, 1500);
    this._last = 0; this._lastUi = 0; this._lastSave = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  // ---------------------------------------------------------------- engine loop
  loop(ts) {
    const dt = this._last ? ts - this._last : 16;
    this._last = ts;
    const M = this.market;
    if (M.playing) {
      try { M.advance(dt); } catch (e) { console.error(e); M.playing = false; toast('خطأ في المحاكاة: ' + e.message); }
      if (this.account) this.account.afterTicks(M.clock / 1000);
      if (ts - this._lastSave > 6000) { this._lastSave = ts; this.saveSession(); }
    }
    if (M.dirty.size || this._accDirty || ts - this._lastUi > 700) {
      this._lastUi = ts;
      if (this.account && !M.playing && this._accDirty) this.account.updateFloating();
      const v = this.tabs[this.tab];
      try { if (v && v.frame && !this.pages.length) v.frame(M.dirty, ts); } catch (e) { console.error(e); }
      const top = this.pages[this.pages.length - 1];
      try { if (top && top.frame) top.frame(M.dirty, ts); } catch (e) { console.error(e); }
      M.dirty.clear();
      this._accDirty = false;
    }
    this.strip.frame(ts);
    if (ts - (this._lastBadge || 0) > 500) { this._lastBadge = ts; this.updateTabBadges(); }
    requestAnimationFrame((t) => this.loop(t));
  }
  focusSymbols() {
    const s = new Set();
    if (this.market.feed(this.T.chart.symbol)) s.add(this.T.chart.symbol);
    if (this.account) { for (const p of this.account.positions) s.add(p.symbol); for (const o of this.account.orders) s.add(o.symbol); }
    if (!s.size) for (const k of this.market.feeds.keys()) { s.add(k); break; }
    return [...s];
  }
  setPlaying(on) {
    this.market.playing = !!on;
    if (on && this.account) this.account.lastDay = Math.max(this.account.lastDay, Math.floor(this.market.clock / 86400000));
    try { if (window.RL && window.RL.keepScreenOn) window.RL.keepScreenOn(!!on); } catch (e) { /* */ }
    if (!on) this.saveSession();
    this.strip.render();
  }

  // ---------------------------------------------------------------- account
  accHooks() {
    return { journal: (m, k) => this.log(m, k), onEvent: (k, p) => this.onAccEvent(k, p) };
  }
  newAccount(opts, clockMs) {
    const a = new Account({ ...opts }, this.market, this.accHooks());
    a.start(Math.floor(clockMs / 1000));
    a.lastDay = Math.floor(clockMs / 86400000);
    return a;
  }
  addMessage(title, body, kind = 'info') {
    this.messages = this.messages || [];
    this.messages.push({ id: Date.now() + Math.random(), t: Math.floor(this.market.clock / 1000), title, body, kind });
    if (this.messages.length > 300) this.messages.splice(0, this.messages.length - 300);
    if (this.tab !== 'm') this.unread = (this.unread || 0) + 1;
  }
  /** Trade tab shows the floating profit like MT5; Messages shows unread count */
  /** symbol as shown to the user: cent accounts get the broker's "c" suffix (XAUUSDc) */
  symLabel(sym) { return this.account && this.account.ccy === 'USC' ? sym + 'c' : sym; }
  updateTabBadges() {
    const b = this.tabBtns && this.tabBtns.t;
    if (!b || !this.account) return;
    const A = this.account;
    if (A.positions.length) {
      const pl = A.floating;
      const txt = money(pl);
      if (b.lab.textContent !== txt) b.lab.textContent = txt;
      b.lab.className = 'pill ' + (pl >= 0 ? 'pos' : 'neg');
    } else if (b.lab.className) { b.lab.textContent = b.label0; b.lab.className = ''; }
    const m = this.tabBtns.m;
    if (m) m.classList.toggle('dot', !!this.unread);
  }
  openDrawer() {
    if (this._drawer) return;
    const back = h('div', { class: 'drawer-back', onclick: () => this.closeDrawer() });
    const panel = h('aside', { class: 'drawer' });
    this.menuView.render();
    panel.append(this.menuView.body);
    const wrap = h('div', { class: 'drawer-wrap' }, back, panel);
    document.body.append(wrap);
    requestAnimationFrame(() => wrap.classList.add('on'));
    this._drawer = wrap;
  }
  closeDrawer() {
    const w = this._drawer;
    if (!w) return false;
    this._drawer = null;
    w.classList.remove('on');
    setTimeout(() => w.remove(), 220);
    return true;
  }
  onAccEvent(kind, p) {
    this._accDirty = true;
    if (kind === 'close' && p.reason >= RS.SL) {
      const d = p.deal;
      this.addMessage(p.reason === RS.SL ? 'وقف الخسارة' : p.reason === RS.TP ? 'جني الربح' : 'Stop Out', `#${p.position.ticket} ${p.position.type === 0 ? 'buy' : 'sell'} ${d.volume.toFixed(2)} ${d.symbol} at ${d.price} · ${money(d.profit)} ${this.ccy}`, p.reason === RS.TP ? 'ok' : 'alert');
    } else if (kind === 'fill') this.addMessage('تفعيل أمر معلق', `#${p.ticket} ${p.symbol} ${p.volumeInitial.toFixed(2)} at ${p.priceOpen}`, 'ok');
    else if (kind === 'margincall') this.addMessage('نداء الهامش', `مستوى الهامش ${p.level.toFixed(2)}%`, 'alert');
    else if (kind === 'stopout') this.addMessage('Stop Out', `مستوى الهامش ${p.level.toFixed(2)}%`, 'alert');
    if (kind === 'close' && (p.reason === RS.SL || p.reason === RS.TP || p.reason === RS.SO)) {
      const d = p.deal;
      const what = p.reason === RS.SL ? 'وقف الخسارة' : p.reason === RS.TP ? 'جني الربح' : 'Stop Out';
      this.notify(`${d.symbol}: أُغلقت #${p.position.ticket} عند ${what}  ${money(d.profit)}`, p.reason === RS.TP ? 'ok' : 'alert');
    } else if (kind === 'fill') {
      this.notify(`تفعّل الأمر المعلق #${p.ticket} ${p.symbol}`, 'ok');
    } else if (kind === 'margincall') this.notify(`نداء الهامش: مستوى الهامش ${p.level.toFixed(1)}%`, 'alert');
    if (this.T.pauseOnEvents && this.market.playing && ((kind === 'close' && p.reason >= RS.SL) || kind === 'fill')) { this.market.playing = false; setTimeout(() => this.setPlaying(false), 0); }
    this.saveSoon();
  }
  /** send a trade request with feedback (sound, journal) */
  trade(req) {
    const r = this.account.send(req);
    this._accDirty = true;
    this.sound(r.ok ? 'ok' : 'err');
    this.saveSoon();
    return r;
  }
  notify(msg, kind = 'ok') {
    toast(msg, 3200);
    this.sound(kind);
    if (this.T.vibrate) try { if (window.RL && window.RL.vibrate) window.RL.vibrate(kind === 'alert' ? 60 : 25); } catch (e) { /* */ }
  }
  sound(kind) {
    if (!this.T.sounds) return;
    try {
      const A = this._ac || (this._ac = new (window.AudioContext || window.webkitAudioContext)());
      const tones = kind === 'ok' ? [[880, 0, 0.07], [1320, 0.08, 0.09]] : kind === 'err' ? [[300, 0, 0.12], [220, 0.13, 0.14]] : [[660, 0, 0.1], [520, 0.12, 0.1], [660, 0.24, 0.12]];
      for (const [f, at, d] of tones) {
        const o = A.createOscillator(), g = A.createGain();
        o.frequency.value = f; o.type = 'sine';
        g.gain.setValueAtTime(0.0001, A.currentTime + at);
        g.gain.exponentialRampToValueAtTime(0.12, A.currentTime + at + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, A.currentTime + at + d);
        o.connect(g); g.connect(A.destination); o.start(A.currentTime + at); o.stop(A.currentTime + at + d + 0.02);
      }
    } catch (e) { /* */ }
  }
  log(msg, kind = 'trade') {
    this.journal.push({ t: Math.floor(this.market.clock / 1000), msg, kind });
    if (this.journal.length > 3000) this.journal.splice(0, this.journal.length - 2500);
  }
  money(v) { return money(v); }
  get ccy() { return this.account ? this.account.ccy : 'USD'; }

  // ---------------------------------------------------------------- persistence
  saveState() { clearTimeout(this._st); this._st = setTimeout(() => kv.set('state', this.state), 300); }
  saveSoon() { clearTimeout(this._ss); this._ss = setTimeout(() => this.saveSession(), 800); }
  saveSession() {
    if (!this.account) return;
    const s = { v: 1, clock: this.market.clock, speed: this.market.speed, watch: this.watch, known: (this._syms || []).map((x) => x.name), account: this.account.serialize(), journal: this.journal.slice(-1000), messages: (this.messages || []).slice(-300), saved: Date.now() };
    this.session = s;
    kv.set('term.session', s);
  }

  // ---------------------------------------------------------------- symbols & data
  async symbols() { if (!this._syms || Date.now() - this._symsT > 3000) { this._syms = await listSymbols(); this._symsT = Date.now(); } return this._syms; }
  symMeta(name) { return (this._syms || []).find((s) => s.name === name) || {}; }
  spec(name) {
    let s = this.specCache.get(name);
    if (!s) { s = makeSpec(name, this.symMeta(name), this.T.symSpecs[name]); this.specCache.set(name, s); }
    return s;
  }
  setSpecOverride(name, ov) {
    this.T.symSpecs[name] = { ...(this.T.symSpecs[name] || {}), ...ov };
    this.specCache.delete(name);
    const f = this.market.feed(name);
    if (f) f.setSpec(this.spec(name));
    this.saveState();
  }
  resetSpec(name) { delete this.T.symSpecs[name]; this.specCache.delete(name); const f = this.market.feed(name); if (f) f.setSpec(this.spec(name)); this.saveState(); }
  offsetFor(rec) { return rec.serverTime ? 0 : (this.state.settings.serverOffset || 0); }
  async baseOf(name, onProgress) {
    if (this.bases.has(name)) return this.bases.get(name);
    await this.symbols();
    const rec = await loadSymbol(name, onProgress);
    const base = makeBase(rec.bars, this.offsetFor(rec));
    this.bases.set(name, base);
    evict(name); // ms times and raw volumes are not needed by the terminal (saves memory with many symbols)
    return base;
  }
  /** make sure the symbol is streaming in the replay market */
  ensureFeed(name) {
    const f = this.market.feed(name);
    if (f) return Promise.resolve(f);
    if (this.loading.has(name)) return this.loading.get(name);
    const p = (async () => {
      const base = await this.baseOf(name);
      const feed = this.market.add(name, base, this.spec(name));
      this.loading.delete(name);
      this._accDirty = true;
      return feed;
    })();
    p.catch(() => this.loading.delete(name));
    this.loading.set(name, p);
    return p;
  }
  addToWatch(name) { if (!this.watch.includes(name)) { this.watch.push(name); this.saveSession(); } return this.ensureFeed(name); }
  removeFromWatch(name) {
    if (this.account.positions.some((p) => p.symbol === name) || this.account.orders.some((o) => o.symbol === name)) { toast('لا يمكن إخفاء رمز عليه صفقات أو أوامر مفتوحة'); return false; }
    if (name === this.T.chart.symbol) { toast('الرمز معروض على الرسم البياني'); return false; }
    this.watch = this.watch.filter((s) => s !== name);
    this.market.remove(name);
    this.saveSession();
    return true;
  }
  dropSeries(sym) { this.seriesCache.delete(sym); this._syms = null; this.bases.delete(sym); this.specCache.delete(sym); if (this.views.chart.st.symbol === sym) this.views.chart.loaded = false; }
  dropAllSeries() { this.seriesCache.clear(); this.views.chart.loaded = false; }

  // ---------------------------------------------------------------- replay control
  /** go to a market time: forward with open trades is simulated bar by bar; otherwise an instant seek */
  async goTime(ms, { simulate } = {}) {
    const A = this.account, M = this.market;
    const busy = A.positions.length || A.orders.length;
    if (ms < M.clock && busy) { toast('لا يمكن الرجوع للخلف وعندك صفقات أو أوامر مفتوحة — أغلقها أولاً', 3500); return false; }
    const was = M.playing;
    M.playing = false;
    if (ms > M.clock && (busy || simulate)) {
      const target = ms;
      toast('جارِ تمرير السوق...', 60000);
      await new Promise((res) => {
        const stepF = () => {
          const chunk = Math.min(target, M.clock + 3 * 86400000);
          M.forwardTo(chunk);
          A.afterTicks(M.clock / 1000);
          if (M.clock >= target - 1) res(); else setTimeout(stepF, 0);
        };
        stepF();
      });
      toast('تم ✓', 1200);
    } else {
      M.seek(ms);
      if (A) { A.lastDay = Math.floor(ms / 86400000); A.updateFloating(); }
    }
    this._accDirty = true;
    M.playing = was && M.clock < ms + 1;
    this.saveSession();
    this.strip.render();
    return true;
  }

  // ---------------------------------------------------------------- navigation
  go(tab) {
    if (LEGACY[tab] || tab === 'more') { this.openLegacy(tab === 'more' ? 'data' : tab); return; }
    if (tab === 's') { this.openDrawer(); return; }
    this.closeDrawer();
    if (!this.tabs[tab]) tab = 'q';
    while (this.pages.length) this.closePage(true);
    if (this.editor.isOpen()) this.editor.close();
    this.tab = tab;
    this.T.tab = tab;
    for (const [k, v] of Object.entries(this.tabs)) v.el.classList.toggle('hidden', k !== tab);
    for (const [k, b] of Object.entries(this.tabBtns)) b.classList.toggle('on', k === tab);
    this.tabs[tab].show();
    this.strip.el.classList.toggle('hidden', tab === 'm' || tab === 'c');
    this.saveState();
  }
  openPage(p) {
    this.pages.push(p);
    $('#pages').append(p.el);
    if (p.show) p.show();
    return p;
  }
  closePage(silent) {
    const p = this.pages.pop();
    if (!p) return;
    if (p.legacyKey) { p.el.remove(); } else p.el.remove();
    if (p.onClose) p.onClose();
    if (!silent && !this.pages.length && this.tabs[this.tab]) { this.tabs[this.tab].show(); }
  }
  /** Robot Lab views as full-screen pages */
  openLegacy(k) {
    if (k === 'data') { this.openPage(new DataPage(this)); return; }
    const view = this.views[k];
    const idx = this.pages.findIndex((p) => p.legacyKey === k);
    if (idx >= 0) { while (this.pages.length > idx + 1) this.closePage(true); view.show(); return; }
    const el = h('section', { class: 'page' });
    const head = view.el.querySelector('.vhead');
    if (head && !head.querySelector('.pg-back')) head.prepend(h('button', { class: 'ib pg-back', html: ic('chev').replace('<svg', '<svg style="transform:scaleX(-1)"'), onclick: () => this.closePage() }));
    el.append(view.el);
    view.el.classList.remove('hidden');
    const page = { el, legacyKey: k, show: () => view.show(), onClose: () => { if (k === 'chart' && view.vis) view.stopVisual(); } };
    this.openPage(page);
  }
  back() {
    if (closeTopSheet()) return true;
    if (this.closeDrawer()) return true;
    if (this.editor.isOpen()) { this.editor.close(); return true; }
    if (this.pages.length) { const top = this.pages[this.pages.length - 1]; if (top.back && top.back()) return true; this.closePage(); return true; }
    if (this.tab !== 'q') { this.go('q'); return true; }
    return false;
  }
  openOrder(opts) { return this.openPage(new OrderPage(this, opts)); }
  showChart(sym, tf) {
    const c = this.T.chart;
    if (sym) c.symbol = sym;
    if (tf) c.tf = tf;
    this.tabs.c.renderTf();
    this.go('c');
    this.tabs.c.reload();
  }
  applyTheme(name, early) {
    this.T.theme = name;
    document.documentElement.dataset.theme = name;
    const light = name === 'light';
    try { if (window.RL && window.RL.setSystemBars) window.RL.setSystemBars(light ? '#FFFFFF' : '#0B0F17', light); } catch (e) { /* */ }
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = light ? '#ffffff' : '#0b0f17';
    if (!early) { this.tabs.c.applyTheme(); this.saveState(); }
  }

  // ---------------------------------------------------------------- files shared into the app
  async takeIncoming() {
    let name, text;
    try {
      if (!(window.RL && window.RL.hasIncoming && window.RL.hasIncoming())) return;
      name = window.RL.incomingName() || 'shared.mq5';
      text = window.RL.incomingText() || '';
    } catch (e) { return; }
    if (!text.trim()) { toast('الملف المستلم فارغ'); return; }
    const file = { name, size: text.length, text: async () => text };
    const head = text.slice(0, 600);
    if (/\.(csv)$/i.test(name) || /<DATE>|<OPEN>/i.test(head) || /^\s*\d{4}[.\-/]\d\d[.\-/]\d\d[ ,\t]/.test(head)) {
      const pg = new DataPage(this);
      this.openPage(pg);
      pg.importData(file);
      return;
    }
    if (!/\.(mq5|mqh|pine|mq4)$/i.test(name)) file.name = suggestName(text, detectKind(text, name));
    this.openLegacy('lib');
    await this.views.lib.importFile(file);
  }

  // ---------------------------------------------------------------- Robot Lab services used by the tester pages
  setRunning(on) { try { if (window.RL && window.RL.keepScreenOn) window.RL.keepScreenOn(!!on || this.market.playing); } catch (e) { /* */ } }
  async createFile(name, source, kind) {
    const f = { id: fileStore.newId(), name, source, kind, status: null };
    await fileStore.put(f);
    this.files.push(f);
    return f;
  }
  async saveFile(f) { await fileStore.put(f); }
  async deleteFile(id) { await fileStore.del(id); this.files = this.files.filter((f) => f.id !== id); }
  compile(f) {
    const r = compileFile(f, this.files);
    const st = r.ok ? 'ok' : 'err';
    if (f.status !== st) { f.status = st; this.saveFile(f); }
    return r;
  }
  openEditor(id) { this.editor.open(id); }
  async openEditorAt(id, line, col) { await this.editor.open(id); setTimeout(() => this.editor.ed && this.editor.ed.goto(line, col), 50); }
  testFile(id) { this.state.tester.fileId = id; this.saveState(); this.openLegacy('test'); }
  addIndicatorToChart(id) {
    const f = this.files.find((x) => x.id === id);
    if (!f) return;
    if (f.kind === 'ind') { const r = this.compile(f); if (!r.ok) { toast('المؤشر فيه أخطاء ترجمة'); this.openEditor(id); return; } }
    this.go('c');
    this.tabs.c.addIndicator({ src: f.kind === 'pine' ? 'pine' : 'mql', fileId: id, inputs: {} });
  }
  specOf(sym) {
    const s = this.spec(sym);
    return { ...s, base: s.base, description: s.description, ...(this.state.specs[sym] || {}) };
  }
  async getSeries(sym, onProgress) {
    if (this.seriesCache.has(sym)) return this.seriesCache.get(sym);
    const base = await this.baseOf(sym, onProgress);
    const ss = new SeriesSet(base, base.n);
    this.seriesCache.set(sym, ss);
    return ss;
  }
  async dataset(sym) {
    await this.symbols();
    const rec = await loadSymbol(sym);
    const off = this.offsetFor(rec);
    return { key: sym + '|' + rec.bars.length + '|' + (rec.meta.imported || 'b') + '|' + off, bars: rec.bars, serverOffset: off };
  }
  testConfig(file, comp, range) {
    const st = this.state.tester;
    const A = this.state.account;
    const meta = comp.meta;
    const vals = (st.inputs || {})[file.id] || {};
    const inputs = {};
    for (const p of meta.inputs) inputs[p.name] = p.name in vals ? vals[p.name] : p.def;
    return {
      program: { code: comp.code, meta: comp.meta }, name: file.name, period: st.period, from: range.from, to: range.to,
      model: st.model, spread: st.spread, spreadMode: st.spreadMode, inputs,
      spec: this.specOf(st.symbol),
      account: { ...DEFAULT_ACCOUNT, deposit: st.deposit, currency: st.currency, leverage: st.leverage, commission: st.commission, stopOut: A.stopOut, marginCall: A.marginCall, hedgedMargin: (A.hedgedMarginPct || 0) / 100, hedging: A.hedging !== false, limitOrders: A.limitOrders || 0, logTrades: this.state.settings.logTrades !== false },
      everyCap: this.state.settings.everyCap || 60,
      indicators: indicatorLibrary(this.files),
      symbol: st.symbol,
    };
  }
  onTestDone(result, cfg) {
    const st = this.state.tester;
    const fmt = (t) => new Date(t * 1000).toISOString().slice(0, 10);
    const file = this.files.find((f) => f.name === cfg.name);
    this.lastResult = { result, ea: cfg.name, fileId: file ? file.id : null, symbol: cfg.symbol || st.symbol, period: cfg.period, from: fmt(cfg.from), to: fmt(cfg.to), model: cfg.model, currency: cfg.account.currency, inputs: cfg.inputs, ticks: result.ticks, at: Date.now() };
    const slim = { ...this.lastResult, result: { ...result, journal: (result.journal || []).slice(-3000) } };
    kv.set('lastResult', slim);
    this.views.res.tab = 'sum';
    this.openLegacy('res');
    if (result.error) toast(result.initFailed ? 'فشلت تهيئة الروبوت (OnInit)' : 'توقف الاختبار بسبب خطأ في الروبوت');
    else toast('اكتمل الاختبار ✓');
  }
  showResultOnChart(t) {
    const R = this.lastResult;
    if (!R) return;
    const cv = this.views.chart;
    if (cv.st.symbol !== R.symbol || cv.st.tf !== R.period) { cv.st.symbol = R.symbol; cv.st.tf = R.period; cv.loaded = false; cv.renderTfBar(); }
    this.openLegacy('chart');
    const go = () => { cv.applyResult(); if (t) cv.goTo(t); else if (R.result.deals && R.result.deals.length > 1) cv.goTo(R.result.deals[1].time); };
    if (cv.loaded) go(); else setTimeout(function wait() { if (cv.loaded) go(); else setTimeout(wait, 100); }, 100);
  }
}

/** default replay start: three months before the end of the data, on a Monday morning */
function defaultStart(base) {
  if (!base || !base.n) return Date.UTC(2025, 5, 2);
  const end = base.t[base.n - 1] * 1000;
  const d = new Date(Math.max(base.t[0] * 1000 + 30 * 86400000, end - 90 * 86400000));
  const day = d.getUTCDay();
  const add = day === 1 ? 0 : (8 - day) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + add, 1, 0, 0);
}

function merge(a, b) {
  for (const k of Object.keys(b)) {
    if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) merge(a[k], b[k]);
    else a[k] = b[k];
  }
  return a;
}

const app = new App();
window.terminal = app;
window.robotLab = app;
app.boot().catch((e) => { console.error(e); const s = $('#splashStatus'); if (s) s.textContent = 'خطأ: ' + e.message; });
