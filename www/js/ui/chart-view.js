// Chart screen: MT5-style chart with timeframes, indicators, drawing tools, backtest overlays and visual testing.
import { Chart } from '../chart/chart.js';
import { TOOLS } from '../chart/drawings.js';
import { h, $, sheet, toast, menu, haptic, fmtTs } from './dom.js';
import { ic } from './icons.js';
import { BUILTINS, MA_NAMES, PRICE_NAMES, computeBuiltin, computeMql, computePine } from '../core/chart-ind.js';
import { tradesOverlay, objectsOverlay, tradesFromDeals } from '../core/overlays.js';
import { TF_MINUTES, tfShort } from '../mql/constants.js';
import { compileFile } from '../core/compile.js';

export const CHART_TFS = [1, 5, 15, 30, 16385, 16388, 16408, 32769, 49153];
const TOOL_ICONS = { trend: 'trend', ray: 'ray', extended: 'channel', arrow: 'trend', hline: 'hline', hray: 'hline', vline: 'vline', rect: 'rect', channel: 'channel', fib: 'fib', long: 'longpos', short: 'shortpos', measure: 'ruler', text: 'text' };
let uidc = 1;

export class ChartView {
  constructor(app) {
    this.app = app;
    this.st = app.state.chart;
    this.inds = [];
    this.el = h('section', { class: 'view hidden', id: 'v-chart' });
    this.build();
  }
  build() {
    const a = this.app;
    this.symBtn = h('button', { class: 'symchip', onclick: () => this.pickSymbol() }, h('b', {}, this.st.symbol), h('span', { class: 'muted' }, '—'));
    this.tfBar = h('div', { class: 'tfbar' });
    const btn = (icon, title, fn) => h('button', { class: 'ib sm', title, html: ic(icon), onclick: fn });
    this.drawBtn = btn('pencil', 'أدوات الرسم', () => this.toggleRail());
    this.tradesBtn = btn('trades', 'صفقات الاختبار', () => this.toggleTrades());
    const head = h('header', { class: 'vhead' },
      this.symBtn, this.tfBar,
      btn('fx', 'المؤشرات', () => this.indicatorMenu()),
      this.drawBtn,
      this.tradesBtn,
      btn('dots', 'المزيد', () => this.moreMenu()),
    );
    this.rail = h('nav', { id: 'drawRail', class: this.st.rail ? '' : 'hidden' });
    this.chartEl = h('div', { id: 'chart' });
    this.drawPop = h('div', { id: 'drawPop', class: 'floatbar hidden' });
    this.comment = h('div', { class: 'vis-comment' });
    this.busy = h('div', { class: 'chart-busy hidden' }, h('div', { class: 'spin' }), h('span', {}, 'جارِ التحميل...'));
    this.visBar = h('div', { id: 'visBar', class: 'hidden' });
    const box = h('div', { id: 'chartBox' }, this.chartEl, this.drawPop, this.comment, this.busy, this.visBar);
    this.el.append(head, h('div', { id: 'chartWrap' }, this.rail, box));
    this.chart = new Chart(this.chartEl, {
      onSelectDrawing: (d) => this.showDrawPop(d),
      onDrawingCreated: () => { this.saveDrawings(); this.setRailTool(null); },
      onDrawingChanged: () => this.saveDrawings(),
      onLegend: (act, ind) => this.legendAction(act, ind),
      onFollow: (on) => this.updateFollowBtn(on),
    });
    this.chart.setTheme('dark');
    this.chart.theme = { ...this.chart.theme, bg: '#07090d', bg2: '#121824', grid: 'rgba(40,50,68,0.45)', text: '#c7cedb', text2: '#6f7a90', axisBg: '#07090d', border: '#1f2838', up: '#23d18b', down: '#ff5d6c', wickUp: '#23d18b', wickDown: '#ff5d6c', cross: '#8a94a8', crossLabel: '#2a3446', line: '#f5c542', selection: '#f5c542' };
    this.trades = tradesOverlay();
    this.objs = objectsOverlay();
    this.indObjs = objectsOverlay();
    this.chart.overlays = [this.indObjs, this.objs, this.trades];
    this.trades.visible = this.st.showTrades !== false;
    this.tradesBtn.classList.toggle('on', this.trades.visible);
    this.buildRail();
    this.renderTfBar();
  }
  renderTfBar() {
    this.tfBar.innerHTML = '';
    for (const tf of CHART_TFS) this.tfBar.append(h('button', { class: tf === this.st.tf ? 'on' : '', onclick: () => this.setTf(tf) }, tfShort(tf)));
    const on = this.tfBar.querySelector('.on');
    if (on) setTimeout(() => on.scrollIntoView({ inline: 'center', block: 'nearest' }), 0);
  }
  buildRail() {
    this.rail.innerHTML = '';
    this.rail.append(h('button', { class: 'ib', title: 'مؤشر', html: ic('cursor'), onclick: () => this.setRailTool(null) }));
    for (const [k, t] of Object.entries(TOOLS)) {
      this.rail.append(h('button', { class: 'ib', title: t.name, 'data-tool': k, html: ic(TOOL_ICONS[k] || 'trend'), onclick: () => this.setRailTool(k) }));
    }
    this.rail.append(h('button', { class: 'ib', title: 'مغناطيس', html: ic('magnet'), onclick: (e) => { this.chart.opts.magnet = !this.chart.opts.magnet; e.currentTarget.classList.toggle('on', this.chart.opts.magnet); } }));
    this.rail.append(h('button', { class: 'ib', title: 'حذف كل الرسومات', html: ic('trash'), onclick: () => { this.chart.setDrawings([]); this.saveDrawings(); toast('تم حذف الرسومات'); } }));
  }
  setRailTool(k) {
    this.chart.setTool(k);
    for (const b of this.rail.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === k);
    if (k) toast('اضغط على الشارت: ' + TOOLS[k].name);
  }
  toggleRail() {
    this.st.rail = !this.st.rail;
    this.rail.classList.toggle('hidden', !this.st.rail);
    this.drawBtn.classList.toggle('on', this.st.rail);
    this.app.saveState();
    setTimeout(() => this.chart.resize(), 30);
  }
  toggleTrades() {
    this.trades.visible = !this.trades.visible;
    this.st.showTrades = this.trades.visible;
    this.objs.visible = this.trades.visible;
    this.tradesBtn.classList.toggle('on', this.trades.visible);
    this.app.saveState();
    this.chart.invalidate();
  }
  showDrawPop(d) {
    const p = this.drawPop;
    if (!d) { p.classList.add('hidden'); return; }
    p.innerHTML = '';
    const col = h('input', { type: 'color', value: (d.style.color || '#2962ff').slice(0, 7), oninput: (e) => { d.style.color = e.target.value; this.chart.invalidate(); this.saveDrawings(); } });
    p.append(col,
      h('button', { class: 'ib sm', html: '<b>1</b>', onclick: () => { d.style.width = d.style.width >= 4 ? 1 : d.style.width + 1; this.chart.invalidate(); this.saveDrawings(); } }),
      h('button', { class: 'ib sm', html: ic('copy'), onclick: () => { const c = JSON.parse(JSON.stringify(d)); c.id = 'd' + Date.now(); this.chart.drawings.push(c); this.chart.invalidate(); this.saveDrawings(); } }),
      h('button', { class: 'ib sm', html: ic('trash'), onclick: () => { this.chart.setDrawings(this.chart.drawings.filter((x) => x !== d)); this.chart.select(null); this.saveDrawings(); } }),
    );
    p.classList.remove('hidden');
  }
  saveDrawings() {
    const key = this.st.symbol;
    this.app.state.drawings = this.app.state.drawings || {};
    this.app.state.drawings[key] = this.chart.drawings;
    this.app.saveState();
  }

  // ---------------------------------------------------------------- data
  async show() {
    if (!this.loaded) await this.reload();
    else setTimeout(() => this.chart.resize(), 20);
  }
  setBusy(on, text) { this.busy.classList.toggle('hidden', !on); if (text) this.busy.lastChild.textContent = text; }
  async reload(keepView = false) {
    const a = this.app;
    this.setBusy(true, 'تحميل البيانات...');
    try {
      const series = await a.getSeries(this.st.symbol, (t) => this.setBusy(true, t));
      this.series = series;
      const s = series.get(this.st.tf);
      this.tfs = s;
      const bars = { t: new Float64Array(s.n), o: s.fo, h: s.fh, l: s.fl, c: s.fc, v: s.fv, length: s.n };
      for (let i = 0; i < s.n; i++) bars.t[i] = s.t[i] * 1000;
      this.bars = bars;
      const spec = a.specOf(this.st.symbol);
      this.chart.setSymbol({ name: this.st.symbol, digits: spec.digits, point: spec.point }, (TF_MINUTES[this.st.tf] || 1) * 60000, tfShort(this.st.tf));
      this.chart.setBars(bars, keepView);
      const dr = (a.state.drawings || {})[this.st.symbol] || [];
      this.chart.setDrawings(dr);
      this.symBtn.firstChild.textContent = this.st.symbol;
      const last = bars.c[bars.length - 1], prev = bars.c[bars.length - 2] || last;
      this.symBtn.lastChild.textContent = last.toFixed(spec.digits);
      this.symBtn.lastChild.className = last >= prev ? 'up' : 'dn';
      this.loaded = true;
      this.computeIndicators();
      this.applyResult();
    } catch (e) {
      console.error(e);
      toast('خطأ في تحميل البيانات: ' + e.message);
    }
    this.setBusy(false);
  }
  setTf(tf) {
    if (this.vis) { toast('أوقف الاختبار المرئي أولاً'); return; }
    this.st.tf = tf;
    this.renderTfBar();
    this.app.saveState();
    this.reload();
  }
  async pickSymbol() {
    const syms = await this.app.symbols();
    const v = await menu('الرمز', syms.map((s) => ({ label: s.name, sub: (s.source === 'imported' ? 'مستورد من MT5 · ' : 'مدمج · ') + (s.count || '?').toLocaleString() + ' شمعة M1', value: s.name, icon: ic('gold') })));
    if (v && v !== this.st.symbol) { this.st.symbol = v; this.app.saveState(); this.reload(); }
  }

  // ---------------------------------------------------------------- indicators
  async indicatorMenu() {
    const files = this.app.files.filter((f) => f.kind === 'ind' || f.kind === 'pine');
    const body = h('div');
    const s = sheet({ title: 'إضافة مؤشر', body, wide: true });
    const search = h('input', { type: 'search', placeholder: 'بحث...', oninput: () => render() });
    body.append(search);
    const list = h('div', { style: { marginTop: '10px' } });
    body.append(list);
    const render = () => {
      const q = search.value.trim().toLowerCase();
      list.innerHTML = '';
      const add = (title, sub, icon, cls, fn) => list.append(h('div', { class: 'fcard', onclick: () => { s.close(); fn(); } }, h('div', { class: 'ficon ' + cls, html: ic(icon) }), h('div', { class: 't' }, h('b', { style: { textAlign: 'left' } }, title), h('div', { class: 'meta' }, sub))));
      if (files.length) list.append(h('div', { class: 'sec' }, 'من مكتبتي'));
      for (const f of files) if (!q || f.name.toLowerCase().includes(q)) add(f.name, f.kind === 'pine' ? 'TradingView Pine' : 'MQL5 مؤشر مخصص', f.kind === 'pine' ? 'tv' : 'ind', f.kind === 'pine' ? 'pine' : 'ind', () => this.addIndicator({ src: f.kind === 'pine' ? 'pine' : 'mql', fileId: f.id, inputs: {} }));
      list.append(h('div', { class: 'sec' }, 'مؤشرات MT5 المدمجة'));
      for (const d of BUILTINS) if (!q || d.name.toLowerCase().includes(q) || d.ar.includes(q)) add(d.name, d.ar, 'ind', 'ind', () => this.addIndicator({ src: 'builtin', kind: d.kind, params: d.params.map((p) => p[2]) }));
    };
    render();
  }
  addIndicator(spec) {
    spec.uid = 'i' + (uidc++) + Date.now() % 10000;
    this.st.indicators.push(spec);
    this.app.saveState();
    this.computeIndicators();
    if (spec.src === 'builtin') this.indicatorSettings(this.inds.find((x) => x.spec.uid === spec.uid));
  }
  computeIndicators() {
    if (!this.series || !this.tfs) return;
    const a = this.app;
    const old = new Map(this.inds.map((x) => [x.spec.uid, x]));
    this.inds = [];
    const indObjects = [];
    for (const spec of this.st.indicators) {
      const inst = { spec, uid: spec.uid, title: '', visible: spec.visible !== false, offset: 0, res: null, error: null, paneId: 'main' };
      const prev = old.get(spec.uid);
      try {
        let out;
        if (spec.src === 'builtin') {
          const def = BUILTINS.find((d) => d.kind === spec.kind);
          out = computeBuiltin(def, spec.params, this.tfs);
        } else if (spec.src === 'mql') {
          const f = a.files.find((x) => x.id === spec.fileId);
          if (!f) throw new Error('الملف محذوف من المكتبة');
          const r = compileFile(f, a.files);
          if (!r.ok) throw new Error('خطأ ترجمة: ' + r.errors[0].msg + ' (سطر ' + r.errors[0].line + ')');
          out = computeMql(r, spec.inputs || {}, this.series, this.st.tf, a.specOf(this.st.symbol), (m, k) => { if (k === 'error') console.warn(m); });
          inst.meta = r.meta;
          if (out.objects.size) indObjects.push(...[...out.objects.values()]);
        } else if (spec.src === 'pine') {
          const f = a.files.find((x) => x.id === spec.fileId);
          if (!f) throw new Error('الملف محذوف من المكتبة');
          out = computePine(f.source, this.bars, TF_MINUTES[this.st.tf], { name: this.st.symbol, digits: a.specOf(this.st.symbol).digits, point: a.specOf(this.st.symbol).point });
        }
        inst.res = out.res;
        inst.title = out.title;
        inst.paneId = out.window === 'main' ? 'main' : spec.uid;
        if (out.window === 'main') inst.scale = 'none';
      } catch (e) {
        console.error(e);
        inst.error = { msg: e.message };
        inst.title = spec.kind || (a.files.find((x) => x.id === spec.fileId) || {}).name || 'indicator';
        inst.paneId = prev ? prev.paneId : 'main';
        toast('خطأ في المؤشر: ' + e.message);
      }
      this.inds.push(inst);
    }
    this.indObjs.set(indObjects);
    this.chart.setIndicators(this.inds);
  }
  legendAction(act, ind) {
    if (act === 'toggle') { ind.spec.visible = ind.visible === false; ind.visible = ind.spec.visible; this.app.saveState(); this.chart.setIndicators(this.inds); }
    else if (act === 'remove') { this.st.indicators = this.st.indicators.filter((x) => x.uid !== ind.spec.uid); this.app.saveState(); this.computeIndicators(); }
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
        this.app.saveState(); s.close(); this.computeIndicators();
      } }, 'تطبيق'), h('button', { class: 'btn', onclick: () => s.close() }, 'إلغاء')],
    });
  }

  // ---------------------------------------------------------------- results overlay
  applyResult() {
    const r = this.app.lastResult;
    if (r && r.symbol === this.st.symbol && r.result && r.result.deals) {
      this.trades.set(tradesFromDeals(r.result.deals));
      this.objs.set(r.result.objects || []);
    } else { this.trades.set([]); this.objs.set([]); }
    this.trades.open = []; this.trades.orders = [];
    this.chart.invalidate();
  }
  /** jump the chart to a time (seconds) */
  goTo(t) { if (!this.bars) return; this.chart.scrollToTime(t * 1000); }

  async moreMenu() {
    const v = await menu('الشارت', [
      { label: 'نوع الشارت: شموع', value: 'candles', icon: ic('candles') },
      { label: 'نوع الشارت: أعمدة', value: 'bars', icon: ic('candles') },
      { label: 'نوع الشارت: خط', value: 'line', icon: ic('trend') },
      { label: 'نوع الشارت: هايكن آشي', value: 'ha', icon: ic('candles') },
      { label: 'الذهاب إلى تاريخ', value: 'goto', icon: ic('calendar') },
      { label: 'إظهار/إخفاء الحجم', value: 'vol', icon: ic('results') },
      { label: 'حذف كل المؤشرات', value: 'clearInd', icon: ic('trash') },
    ]);
    if (!v) return;
    if (['candles', 'bars', 'line', 'ha'].includes(v)) { this.chart.setOptions({ chartType: v }); this.st.type = v; this.app.saveState(); }
    else if (v === 'vol') { this.chart.setOptions({ showVolume: !this.chart.opts.showVolume }); }
    else if (v === 'clearInd') { this.st.indicators = []; this.app.saveState(); this.computeIndicators(); }
    else if (v === 'goto') {
      const inp = h('input', { type: 'date' });
      const s = sheet({ title: 'الذهاب إلى تاريخ', body: inp, footer: [h('button', { class: 'btn pri', style: { flex: 1 }, onclick: () => { if (inp.value) this.goTo(Date.parse(inp.value + 'T12:00:00Z') / 1000); s.close(); } }, 'اذهب')] });
    }
  }

  // ---------------------------------------------------------------- visual testing
  async startVisual(cfg, dataset) {
    const a = this.app;
    a.setRunning(true);
    this.st.tf = cfg.period;
    this.renderTfBar();
    await this.reload();
    const s = this.tfs;
    // private copies so the forming bar can be written without touching the static data
    this.vb = { t: this.bars.t, o: Float64Array.from(s.fo), h: Float64Array.from(s.fh), l: Float64Array.from(s.fl), c: Float64Array.from(s.fc), v: s.fv };
    this.trades.set([]); this.objs.set([]);
    const first = await a.runner.visualStart(cfg, dataset);
    this.vis = { cfg, speed: 3, playing: true, deals: [], k: -1, lastK: -1, done: false, stepBusy: false };
    this.chart.followMode = true; this.chart.follow = true;
    this.buildVisBar();
    // show indicators used by the EA (built-in ones) on the chart
    this.visIndicators(first.handles || []);
    this.applyVisState(first);
    this.loop();
  }
  visIndicators(handles) {
    const keep = this.st.indicators.filter((x) => !x.fromEA);
    const add = [];
    for (const hd of handles) {
      if (hd.tf !== this.st.tf || hd.kind === 'custom') continue;
      const def = BUILTINS.find((d) => d.kind === hd.kind);
      if (!def) continue;
      add.push({ src: 'builtin', kind: hd.kind, params: hd.params, uid: 'ea' + add.length, fromEA: true });
    }
    this.st.indicators = keep.concat(add);
    this.computeIndicators();
  }
  buildVisBar() {
    const v = this.visBar;
    v.classList.remove('hidden');
    v.innerHTML = '';
    this.vStats = h('div', { class: 'vstats' });
    this.vPlay = h('button', { class: 'ib', html: ic('pause'), onclick: () => { this.vis.playing = !this.vis.playing; this.vPlay.innerHTML = ic(this.vis.playing ? 'pause' : 'play'); if (this.vis.playing) this.loop(); } });
    const speed = h('input', { type: 'range', min: 1, max: 10, value: this.vis.speed, oninput: (e) => { this.vis.speed = +e.target.value; } });
    // follow the newest candle (on by default; dragging back in time pauses it, this button resumes)
    this.vFollow = h('button', { class: 'ib vfollow', title: 'تتبع الشموع', html: ic('target'), onclick: () => {
      if (this.chart.follow) this.chart.setFollow(false); else this.chart.scrollToEnd();
      haptic(8);
    } });
    v.append(this.vStats, h('div', { class: 'row' },
      h('button', { class: 'ib', html: ic('stop'), onclick: () => this.stopVisual() }),
      this.vPlay,
      h('button', { class: 'ib', html: ic('step'), onclick: () => this.stepVisual(1) }),
      this.vFollow,
      h('span', { class: 'dim', style: { fontSize: '11px' } }, 'السرعة'), speed));
    this.updateFollowBtn(this.chart.follow);
    // keep the newest candles and the time axis above the control bar
    requestAnimationFrame(() => { if (this.vis) this.chartEl.style.bottom = (v.offsetHeight + 14) + 'px'; });
  }
  updateFollowBtn(on) {
    if (!this.vFollow) return;
    this.vFollow.classList.toggle('on', !!on);
    if (!on && this.vis) toast('توقف التتبع — اضغط زر التتبع للعودة لآخر شمعة', 1800);
  }
  async stepVisual(nbars) {
    if (!this.vis || this.vis.stepBusy || this.vis.done) return;
    this.vis.stepBusy = true;
    try {
      const m = await this.app.runner.visualStep(nbars);
      this.applyVisState(m);
    } catch (e) { toast('خطأ: ' + e.message); this.vis.done = true; }
    if (this.vis) this.vis.stepBusy = false;
  }
  loop() {
    if (!this.vis || !this.vis.playing || this.vis.done) return;
    const sp = this.vis.speed;
    const nb = sp <= 3 ? 1 : sp === 4 ? 2 : sp === 5 ? 5 : sp === 6 ? 15 : sp === 7 ? 60 : sp === 8 ? 240 : sp === 9 ? 1000 : 5000;
    const delay = sp === 1 ? 400 : sp === 2 ? 150 : sp === 3 ? 40 : 16;
    this.stepVisual(nb).then(() => { if (this.vis && this.vis.playing) setTimeout(() => this.loop(), delay); });
  }
  applyVisState(m) {
    const V = this.vis;
    if (!V) return;
    const vb = this.vb;
    if (m.bar) {
      const k = m.bar.k;
      if (V.k >= 0 && k !== V.k) { vb.o[V.k] = this.tfs.fo[V.k]; vb.h[V.k] = this.tfs.fh[V.k]; vb.l[V.k] = this.tfs.fl[V.k]; vb.c[V.k] = this.tfs.fc[V.k]; }
      vb.o[k] = m.bar.o; vb.h[k] = m.bar.h; vb.l[k] = m.bar.l; vb.c[k] = m.bar.c;
      V.k = k;
      const n = k + 1;
      const bars = { t: vb.t.subarray(0, n), o: vb.o.subarray(0, n), h: vb.h.subarray(0, n), l: vb.l.subarray(0, n), c: vb.c.subarray(0, n), v: vb.v.subarray(0, n), length: n };
      this.chart.setBars(bars, V.lastK >= 0, true);
      if (V.lastK < 0) this.chart.scrollToEnd();
      V.lastK = k;
    }
    if (m.bar) {
      const spec = this.app.specOf(this.st.symbol);
      this.symBtn.lastChild.textContent = m.bar.c.toFixed(spec.digits);
      this.symBtn.lastChild.className = m.bar.c >= m.bar.o ? 'up' : 'dn';
    }
    if (m.deals && m.deals.length) { V.deals.push(...m.deals); this.trades.set(tradesFromDeals(V.deals)); }
    if (m.objects) this.objs.set(m.objects);
    const sn = m.snap;
    if (sn) {
      this.trades.open = sn.positions; this.trades.orders = sn.orders;
      this.comment.textContent = sn.comment || '';
      const prof = sn.equity - sn.balance;
      this.vStats.innerHTML = '';
      const cell = (l, v, cls = '') => h('div', {}, h('small', {}, l), h('b', { class: cls }, v));
      this.vStats.append(cell('الوقت', fmtTs(sn.time).slice(5)), cell('الرصيد', sn.balance.toFixed(2)), cell('الربح العائم', (prof >= 0 ? '+' : '') + prof.toFixed(2), prof >= 0 ? 'up' : 'dn'), cell('التقدم', (sn.progress * 100).toFixed(1) + '%'));
    }
    this.chart.invalidate();
    if (m.done) {
      V.done = true;
      if (m.result) this.finishVisual(m.result);
    }
  }
  async stopVisual() {
    if (!this.vis) return;
    this.vis.playing = false;
    const m = await this.app.runner.visualStop();
    if (m && m.result) this.finishVisual(m.result);
    else this.endVisualUI();
  }
  finishVisual(result) {
    const cfg = this.vis.cfg;
    this.endVisualUI();
    this.app.onTestDone(result, cfg);
  }
  endVisualUI() {
    this.vis = null;
    this.vFollow = null;
    this.chart.followMode = false; this.chart.follow = false;
    this.chartEl.style.bottom = '';
    this.app.setRunning(false);
    this.visBar.classList.add('hidden');
    this.comment.textContent = '';
    this.trades.open = []; this.trades.orders = [];
    this.st.indicators = this.st.indicators.filter((x) => !x.fromEA);
    this.reload(true);
  }
}
