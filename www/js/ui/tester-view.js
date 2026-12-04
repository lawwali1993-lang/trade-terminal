// Strategy tester screen: settings (MT5 style), robot inputs, optimization ranges, live progress.
import { h, sheet, toast, menu, haptic, fmtTs, fmtDur } from './dom.js';
import { ic } from './icons.js';
import { tfShort } from '../mql/constants.js';
import { compileFile } from '../core/compile.js';

const TFS = [1, 5, 15, 30, 16385, 16388, 16408];
const PRESETS = [['1w', 'أسبوع'], ['1m', 'شهر'], ['3m', '3 أشهر'], ['6m', '6 أشهر'], ['1y', 'سنة'], ['all', 'كل البيانات'], ['custom', 'مخصص']];
const MODELS = [['every', 'كل تيك', 'Every tick'], ['ohlc', 'OHLC دقيقة', '1 minute OHLC'], ['open', 'الافتتاح فقط', 'Open prices only']];
const LEVERAGES = [50, 100, 200, 400, 500, 1000, 2000, 3000];
export const CRITERIA = [['net', 'صافي الربح'], ['pf', 'معامل الربح'], ['recovery', 'معامل الاسترداد'], ['sharpe', 'نسبة شارب'], ['dd', 'أقل سحب (Drawdown)'], ['complex', 'معيار مركّب'], ['custom', 'OnTester مخصص']];

const ymd = (t) => new Date(t * 1000).toISOString().slice(0, 10);
const parseYmd = (s) => Math.floor(Date.parse(s + 'T00:00:00Z') / 1000);

export class TesterView {
  constructor(app) {
    this.app = app;
    this.st = app.state.tester;
    this.el = h('section', { class: 'view hidden', id: 'v-test' });
    this.body = h('div', { class: 'vbody' });
    this.runBtnHead = h('button', { class: 'btn pri sm', onclick: () => this.start() }, h('span', { html: ic('play') }), 'ابدأ');
    this.el.append(h('header', { class: 'vhead' }, h('div', { style: { flex: 1 } }, h('h1', {}, 'مختبر الاستراتيجيات'), h('div', { class: 'sub' }, 'اختبار رجعي بقواعد MT5')), this.runBtnHead), this.body);
    this.running = null;
  }
  async show() { await this.render(); }

  async render() {
    const a = this.app, st = this.st;
    const b = this.body;
    b.innerHTML = '';
    if (this.running) { this.renderRunning(); return; }
    const eas = a.files.filter((f) => f.kind === 'ea');
    if (!st.fileId || !eas.find((f) => f.id === st.fileId)) st.fileId = eas[0] ? eas[0].id : null;
    const file = eas.find((f) => f.id === st.fileId);
    // ---- expert card
    b.append(h('div', { class: 'ea-pick', onclick: () => this.pickEA() },
      h('div', { class: 'ficon ea', html: ic('robot') }),
      h('div', { class: 't' }, h('b', {}, file ? file.name : 'اختر روبوتاً'), h('span', {}, file ? 'اضغط لتغيير الروبوت' : 'أضف روبوتاً من المكتبة أولاً')),
      file ? h('button', { class: 'ib sm', html: ic('edit'), onclick: (e) => { e.stopPropagation(); a.openEditor(file.id); } }) : null));
    let comp = null;
    if (file) {
      comp = compileFile(file, a.files);
      file.status = comp.ok ? 'ok' : 'err';
      if (!comp.ok) {
        b.append(h('div', { class: 'callout red', style: { marginTop: '10px' } }, `الروبوت يحتوي ${comp.errors.length} خطأ ترجمة: `, h('b', {}, comp.errors[0].msg), ` (سطر ${comp.errors[0].line})`, h('div', { style: { marginTop: '8px' } }, h('button', { class: 'btn sm red', onclick: () => a.openEditor(file.id) }, 'فتح المحرر لإصلاحه'))));
      }
    }
    this.comp = comp;
    // ---- market
    const syms = await a.symbols();
    if (!syms.find((s) => s.name === st.symbol) && syms[0]) st.symbol = syms[0].name;
    const symInfo = syms.find((s) => s.name === st.symbol) || {};
    const dataFrom = symInfo.from ? Math.floor(Date.parse(symInfo.from) / 1000) : 0;
    const dataTo = symInfo.to ? Math.floor(Date.parse(symInfo.to) / 1000) : 0;
    const symSel = h('select', { onchange: (e) => { st.symbol = e.target.value; this.save(); this.render(); } }, syms.map((s) => h('option', { value: s.name, selected: s.name === st.symbol }, s.name + (s.source === 'imported' ? ' (MT5)' : ''))));
    const tfSel = h('select', { onchange: (e) => { st.period = +e.target.value; this.save(); } }, TFS.map((t) => h('option', { value: t, selected: t === st.period }, tfShort(t))));
    const market = h('div', { class: 'card' }, h('h3', { html: ic('gold') + 'السوق والفترة' }),
      h('div', { class: 'grid2' }, h('div', { class: 'field' }, h('label', {}, 'الرمز'), symSel), h('div', { class: 'field' }, h('label', {}, 'فريم الشارت'), tfSel)));
    // date range
    const presetChips = h('div', { class: 'chips', style: { marginTop: '12px' } });
    const fromInp = h('input', { type: 'date', value: st.from || '', onchange: (e) => { st.from = e.target.value; st.preset = 'custom'; this.save(); this.render(); } });
    const toInp = h('input', { type: 'date', value: st.to || '', onchange: (e) => { st.to = e.target.value; st.preset = 'custom'; this.save(); this.render(); } });
    const applyPreset = (p) => {
      st.preset = p;
      if (p !== 'custom' && dataTo) {
        const end = dataTo;
        const span = { '1w': 7, '1m': 30, '3m': 91, '6m': 182, '1y': 365 }[p];
        // keep the first 2 weeks as history for indicators (MT5 also gives bars before the start date)
        const warm = dataFrom + 14 * 86400;
        const start = p === 'all' ? warm : Math.max(warm, end - span * 86400);
        st.from = ymd(start); st.to = ymd(end);
      }
      this.save();
    };
    if (!st.from || !st.to) applyPreset(st.preset || '3m');
    else if (st.preset && st.preset !== 'custom') applyPreset(st.preset);
    for (const [k, l] of PRESETS) presetChips.append(h('button', { class: 'chip' + (st.preset === k ? ' on' : ''), onclick: () => { applyPreset(k); this.render(); } }, l));
    fromInp.value = st.from; toInp.value = st.to;
    market.append(presetChips, h('div', { class: 'grid2', style: { marginTop: '10px' } }, h('div', { class: 'field' }, h('label', {}, 'من'), fromInp), h('div', { class: 'field' }, h('label', {}, 'إلى'), toInp)));
    if (dataFrom) market.append(h('div', { class: 'note', style: { marginTop: '8px' } }, 'البيانات المتوفرة: ', h('bdi', { dir: 'ltr' }, ymd(dataFrom)), ' إلى ', h('bdi', { dir: 'ltr' }, ymd(dataTo)), (symInfo.hasSpread ? ' · سبريد حقيقي من MT5' : '') + ' · الشموع قبل تاريخ البداية متاحة للمؤشرات كتاريخ سابق (مثل MT5).'));
    b.append(market);
    // ---- modelling
    const mseg = h('div', { class: 'seg' });
    for (const [k, l] of MODELS) mseg.append(h('button', { class: st.model === k ? 'on' : '', onclick: () => { st.model = k; this.save(); this.render(); } }, l));
    const mnote = { every: 'يولّد تيكات داخل كل شمعة دقيقة مروراً بالقمة والقاع (مثل Every tick في MT5). الأدق والأبطأ.', ohlc: 'أربعة أسعار لكل دقيقة: افتتاح، قاع/قمة، إغلاق — مطابق لنمط 1 minute OHLC في MT5. سريع ودقيق للروبوتات التي تعمل على إغلاق الشموع.', open: 'OnTick يُستدعى فقط عند افتتاح شمعة فريم الشارت — الأسرع، للروبوتات التي تفتح على الشمعة الجديدة فقط. الوقف والهدف يُفحصان على حركة الدقيقة.' }[st.model];
    b.append(h('div', { class: 'card' }, h('h3', { html: ic('zap') + 'نمط المحاكاة' }), mseg, h('div', { class: 'note', style: { marginTop: '8px' } }, mnote),
      h('div', { class: 'row', style: { marginTop: '12px' } }, h('div', { style: { flex: 1 } }, h('b', {}, 'الاختبار المرئي'), h('div', { class: 'note' }, 'شاهد الروبوت يتداول على الشارت شمعة بشمعة')), h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: !!st.visual, onchange: (e) => { st.visual = e.target.checked; this.save(); } }), h('span')))));
    // ---- account
    const num = (v, fn, step = 'any') => h('input', { type: 'number', value: v, step, onchange: (e) => { fn(+e.target.value); this.save(); } });
    const curSel = h('select', { onchange: (e) => { st.currency = e.target.value; this.save(); } }, h('option', { value: 'USD', selected: st.currency === 'USD' }, 'USD دولار'), h('option', { value: 'USC', selected: st.currency === 'USC' }, 'USC سنت'));
    const levSel = h('select', { onchange: (e) => { st.leverage = +e.target.value; this.save(); } }, LEVERAGES.map((l) => h('option', { value: l, selected: l === st.leverage }, '1:' + l)));
    const sprSel = h('select', { onchange: (e) => { st.spreadMode = e.target.value; this.save(); this.render(); } }, h('option', { value: 'fixed', selected: st.spreadMode !== 'data' }, 'سبريد ثابت'), symInfo.hasSpread ? h('option', { value: 'data', selected: st.spreadMode === 'data' }, 'من بيانات MT5') : null);
    b.append(h('div', { class: 'card' }, h('h3', { html: ic('wallet') + 'الحساب' }),
      h('div', { class: 'grid2' },
        h('div', { class: 'field' }, h('label', {}, 'الإيداع'), num(st.deposit, (v) => { st.deposit = v; })),
        h('div', { class: 'field' }, h('label', {}, 'العملة'), curSel),
        h('div', { class: 'field' }, h('label', {}, 'الرافعة'), levSel),
        h('div', { class: 'field' }, h('label', {}, 'عمولة/لوت (لكل جهة)'), num(st.commission, (v) => { st.commission = v; }))),
      h('div', { class: 'grid2', style: { marginTop: '10px' } },
        h('div', { class: 'field' }, h('label', {}, 'السبريد'), sprSel),
        st.spreadMode === 'data' ? h('div', { class: 'note', style: { alignSelf: 'end' } }, 'سبريد كل دقيقة من ملف MT5') : h('div', { class: 'field' }, h('label', {}, 'السبريد (نقاط)'), num(st.spread, (v) => { st.spread = v; }, 1))),
      h('div', { class: 'note', style: { marginTop: '8px' } }, st.currency === 'USC' ? 'حساب سنت: الأرقام بالسنت (USC) كما في Exness Cent.' : 'حساب قياسي بالدولار.', ' المواصفات (حجم العقد، الأرقام العشرية، مستوى الإيقاف، السواب) من «المزيد ← مواصفات الرمز».')));
    // ---- inputs
    if (comp && comp.ok) b.append(this.inputsCard(file, comp.meta));
    // ---- optimization
    if (comp && comp.ok) b.append(this.optCard(file, comp.meta));
    // ---- start
    b.append(h('div', { style: { height: '14px' } }), h('button', { class: 'btn pri big-btn', disabled: !(comp && comp.ok), onclick: () => this.start() }, h('span', { html: ic(st.opt && st.opt.enabled ? 'dna' : 'play') }), st.opt && st.opt.enabled ? 'ابدأ التحسين' : st.visual ? 'ابدأ الاختبار المرئي' : 'ابدأ الاختبار'));
    this.runBtnHead.disabled = !(comp && comp.ok);
  }

  inputsCard(file, meta) {
    const st = this.st;
    st.inputs = st.inputs || {};
    const vals = st.inputs[file.id] = st.inputs[file.id] || {};
    const card = h('div', { class: 'card' }, h('h3', { html: ic('sliders') + 'مدخلات الروبوت' + ` <span class="dim" style="font-weight:500;font-size:12px">(${meta.inputs.length})</span>` }));
    if (!meta.inputs.length) { card.append(h('div', { class: 'note' }, 'هذا الروبوت لا يحتوي على مدخلات input')); return card; }
    let group = null;
    for (const p of meta.inputs) {
      if (p.group && p.group !== group) { group = p.group; card.append(h('div', { class: 'inp-group' }, group)); }
      const cur = p.name in vals ? vals[p.name] : p.def;
      let ctl;
      const set = (v) => { vals[p.name] = v; this.save(); };
      if (p.kind === 'bool') ctl = h('label', { class: 'switch', style: { justifySelf: 'end' } }, h('input', { type: 'checkbox', checked: !!cur, onchange: (e) => set(e.target.checked) }), h('span'));
      else if (p.kind === 'enum' && p.options) ctl = h('select', { onchange: (e) => set(+e.target.value) }, p.options.map((o) => h('option', { value: o.value, selected: o.value === cur }, o.label.replace(/^(PERIOD|MODE|PRICE)_/, ''))));
      else if (p.kind === 'string') ctl = h('input', { type: 'text', value: cur ?? '', onchange: (e) => set(e.target.value) });
      else if (p.kind === 'datetime') ctl = h('input', { type: 'datetime-local', value: cur ? new Date(cur * 1000).toISOString().slice(0, 16) : '', onchange: (e) => set(Math.floor(Date.parse(e.target.value + 'Z') / 1000)) });
      else if (p.kind === 'color') { const c = cur | 0; const hex = '#' + [(c & 255), (c >> 8) & 255, (c >> 16) & 255].map((x) => x.toString(16).padStart(2, '0')).join(''); ctl = h('input', { type: 'color', value: hex, onchange: (e) => { const v = e.target.value; set(parseInt(v.slice(1, 3), 16) | (parseInt(v.slice(3, 5), 16) << 8) | (parseInt(v.slice(5, 7), 16) << 16)); } }); }
      else ctl = h('input', { type: 'number', value: cur ?? 0, step: p.kind === 'int' ? 1 : 'any', onchange: (e) => set(p.kind === 'int' ? Math.trunc(+e.target.value) : +e.target.value) });
      const changed = p.name in vals && vals[p.name] !== p.def;
      card.append(h('div', { class: 'inp-row' }, h('div', { class: 'nm' }, h('b', { class: changed ? 'gold' : '' }, p.label), p.label !== p.name ? h('small', {}, p.name) : null), ctl));
    }
    card.append(h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn sm ghost', onclick: () => { st.inputs[file.id] = {}; this.save(); this.render(); } }, 'استعادة القيم الافتراضية')));
    return card;
  }

  optCard(file, meta) {
    const st = this.st;
    st.opt = st.opt || { enabled: false, criterion: 'net', algo: 'full', ranges: {} };
    const opt = st.opt;
    const ranges = opt.ranges[file.id] = opt.ranges[file.id] || {};
    const card = h('div', { class: 'card' });
    card.append(h('div', { class: 'row' }, h('h3', { style: { flex: 1, margin: 0 }, html: ic('dna') + 'التحسين (Optimization)' }), h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: !!opt.enabled, onchange: (e) => { opt.enabled = e.target.checked; this.save(); this.render(); } }), h('span'))));
    if (!opt.enabled) { card.append(h('div', { class: 'note', style: { marginTop: '6px' } }, 'جرّب مئات التركيبات من المدخلات تلقائياً واعثر على أفضلها.')); return card; }
    const crit = h('select', { onchange: (e) => { opt.criterion = e.target.value; this.save(); } }, CRITERIA.map(([k, l]) => h('option', { value: k, selected: k === opt.criterion }, l)));
    const algo = h('select', { onchange: (e) => { opt.algo = e.target.value; this.save(); this.render(); } }, h('option', { value: 'full', selected: opt.algo === 'full' }, 'كامل (كل التركيبات)'), h('option', { value: 'genetic', selected: opt.algo === 'genetic' }, 'جيني (سريع)'));
    card.append(h('div', { class: 'grid2', style: { marginTop: '10px' } }, h('div', { class: 'field' }, h('label', {}, 'المعيار'), crit), h('div', { class: 'field' }, h('label', {}, 'الخوارزمية'), algo)));
    card.append(h('div', { class: 'opt-row dim', style: { fontSize: '11px' } }, h('span'), h('span', {}, 'من'), h('span', {}, 'خطوة'), h('span', {}, 'إلى')));
    for (const p of meta.inputs) {
      if (p.sinput || !(p.kind === 'int' || p.kind === 'double' || p.kind === 'enum' || p.kind === 'bool')) continue;
      const r = ranges[p.name] = ranges[p.name] || { on: false, start: p.kind === 'bool' ? 0 : p.def, step: p.kind === 'double' ? (Math.abs(p.def) > 0 ? +(Math.abs(p.def) / 2).toPrecision(2) : 1) : 1, stop: p.kind === 'bool' ? 1 : p.kind === 'enum' ? (p.options ? p.options[p.options.length - 1].value : p.def) : (p.def ? p.def * 3 : 10) };
      const n = (k) => {
        if (p.kind === 'enum' && p.options && k !== 'step') return h('select', { onchange: (e) => { r[k] = +e.target.value; this.save(); this.updateCount(); } }, p.options.map((o) => h('option', { value: o.value, selected: +o.value === +r[k] }, o.label || o.name)));
        return h('input', { type: 'number', value: p.kind === 'enum' && k === 'step' ? '' : r[k], placeholder: p.kind === 'enum' && k === 'step' ? '—' : '', step: 'any', disabled: p.kind === 'bool' || (p.kind === 'enum' && k === 'step'), onchange: (e) => { r[k] = +e.target.value; this.save(); this.updateCount(); } });
      };
      card.append(h('div', { class: 'opt-row' }, h('label', { class: 'row', style: { gap: '6px', minWidth: '0', maxWidth: '110px' } }, h('input', { type: 'checkbox', checked: r.on, style: { width: '18px', height: '18px', flexShrink: 0, accentColor: 'var(--gold)' }, onchange: (e) => { r.on = e.target.checked; this.save(); this.updateCount(); } }), h('span', { style: { fontSize: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, p.label)), n('start'), n('step'), n('stop')));
    }
    this.countEl = h('div', { class: 'note', style: { marginTop: '10px' } });
    card.append(this.countEl);
    this.optMeta = meta; this.optFile = file;
    this.updateCount();
    return card;
  }
  passValues(p, r) {
    if (p.kind === 'bool') return [false, true];
    if (p.kind === 'enum' && p.options) { const vs = p.options.map((o) => o.value).filter((v) => v >= Math.min(r.start, r.stop) && v <= Math.max(r.start, r.stop)); return vs.length ? vs : [p.def]; }
    const out = [];
    const step = Math.abs(r.step) || 1;
    if (r.stop < r.start) return [r.start];
    for (let v = r.start; v <= r.stop + step * 1e-9 && out.length < 10000; v += step) out.push(p.kind === 'int' ? Math.round(v) : +v.toPrecision(12));
    return out;
  }
  optDims() {
    const meta = this.optMeta, file = this.optFile;
    const ranges = this.st.opt.ranges[file.id] || {};
    return meta.inputs.filter((p) => ranges[p.name] && ranges[p.name].on).map((p) => ({ p, values: this.passValues(p, ranges[p.name]) }));
  }
  updateCount() {
    if (!this.countEl) return;
    const dims = this.optDims();
    const total = dims.reduce((m, d) => m * d.values.length, dims.length ? 1 : 0);
    this.countEl.innerHTML = '';
    this.countEl.append(total ? `عدد التمريرات: ${total.toLocaleString()}` + (this.st.opt.algo === 'genetic' && total > 256 ? ' — الخوارزمية الجينية ستختبر حوالي 256 فقط' : total > 3000 ? ' — كثيرة جداً، اختر الجينية أو قلّل النطاقات' : '') : 'فعّل مدخلاً واحداً على الأقل للتحسين');
  }
  async pickEA() {
    const eas = this.app.files.filter((f) => f.kind === 'ea');
    if (!eas.length) { toast('لا توجد روبوتات — الصق كود روبوت في المكتبة'); this.app.go('lib'); return; }
    const v = await menu('اختر الروبوت', eas.map((f) => ({ label: f.name, sub: f.status === 'err' ? 'يحتوي أخطاء' : '', value: f.id, icon: ic('robot') })));
    if (v) { this.st.fileId = v; this.save(); this.render(); }
  }
  save() { this.app.saveState(); }

  // ---------------------------------------------------------------- running
  async start() {
    if (this.running) return;
    const a = this.app, st = this.st;
    const file = a.files.find((f) => f.id === st.fileId);
    if (!file) { toast('اختر روبوتاً'); return; }
    const comp = compileFile(file, a.files);
    if (!comp.ok) { toast('أصلح أخطاء الترجمة أولاً'); a.openEditor(file.id); return; }
    const from = parseYmd(st.from), to = parseYmd(st.to) + 86399;
    if (!(to > from)) { toast('نطاق التاريخ غير صحيح'); return; }
    let dataset;
    try { dataset = await a.dataset(st.symbol); } catch (e) { toast(e.message); return; }
    const cfg = a.testConfig(file, comp, { from, to });
    haptic(15);
    if (st.opt && st.opt.enabled) return this.startOpt(cfg, dataset, file, comp);
    if (st.visual) {
      a.go('chart');
      try { await a.views.chart.startVisual(cfg, dataset); } catch (e) { a.setRunning(false); toast('خطأ: ' + e.message); }
      return;
    }
    this.running = { cfg, file, t0: Date.now(), p: 0, last: null };
    a.setRunning(true);
    this.render();
    try {
      const res = await a.runner.run(cfg, dataset, (m) => { this.running.last = m; this.updateRunning(); });
      this.running = null;
      a.setRunning(false);
      a.onTestDone(res, cfg);
    } catch (e) {
      this.running = null;
      a.setRunning(false);
      if (e.message !== 'cancelled') toast('خطأ: ' + e.message);
      this.render();
    }
  }
  renderRunning() {
    const R = this.running;
    const b = this.body;
    b.innerHTML = '';
    this.rPct = h('div', { class: 'pct' }, '0%');
    this.rBar = h('div');
    this.rInfo = h('div', { class: 'note' });
    this.rStats = h('div', { class: 'mini-stats' });
    this.rCurve = h('canvas', { class: 'graph', height: 140 });
    this.rLog = h('div', { class: 'loglive' });
    b.append(h('div', { class: 'card runbox' },
      h('div', { class: 'muted', style: { direction: 'ltr' } }, R.file.name),
      this.rPct, h('div', { class: 'progress' }, this.rBar), h('div', { style: { height: '8px' } }), this.rInfo, this.rStats, this.rCurve,
      h('div', { style: { height: '10px' } }), this.rLog,
      h('div', { style: { height: '14px' } }),
      h('button', { class: 'btn red block', onclick: () => { this.app.runner.cancel(); } }, h('span', { html: ic('stop') }), 'إيقاف الاختبار')));
    this.updateRunning();
  }
  updateRunning() {
    const R = this.running;
    if (!R || !this.rPct) return;
    const m = R.last;
    const p = m ? m.p : 0;
    this.rPct.textContent = (p * 100).toFixed(1) + '%';
    this.rBar.style.width = (p * 100).toFixed(1) + '%';
    const el = (Date.now() - R.t0) / 1000;
    const eta = p > 0.02 ? el / p - el : 0;
    this.rInfo.textContent = m ? `${fmtTs(m.time)} · مضى ${fmtDur(el)}${eta ? ' · متبقي ~' + fmtDur(eta) : ''} · ${(m.ticks / Math.max(0.1, el) / 1000).toFixed(0)}k تيك/ث` : 'جارِ التحضير...';
    if (m) {
      const prof = m.balance - R.cfg.account.deposit;
      this.rStats.innerHTML = '';
      const c = (l, v, cls) => h('div', {}, h('small', {}, l), h('b', { class: cls || '' }, v));
      this.rStats.append(c('الرصيد', m.balance.toFixed(2)), c('الربح', (prof >= 0 ? '+' : '') + prof.toFixed(2), prof >= 0 ? 'up' : 'dn'), c('الصفقات', String(m.deals)));
      this.rLog.textContent = (m.journal || []).map((j) => fmtTs(j[0], true).slice(5) + '  ' + j[1]).join('\n');
      drawMiniCurve(this.rCurve, m.curve || [], R.cfg.account.deposit);
    }
  }

  // ---------------------------------------------------------------- optimization
  async startOpt(cfg, dataset, file, comp) {
    const a = this.app;
    this.optMeta = comp.meta; this.optFile = file;
    const dims = this.optDims();
    if (!dims.length) { toast('فعّل مدخلاً واحداً على الأقل للتحسين'); return; }
    const baseInputs = { ...cfg.inputs };
    let passes = [];
    const total = dims.reduce((m, d) => m * d.values.length, 1);
    const genetic = this.st.opt.algo === 'genetic' && total > 256;
    if (!genetic) {
      if (total > 20000) { toast('عدد التمريرات كبير جداً (' + total + ') — اختر الجينية'); return; }
      const rec = (i, cur) => { if (i === dims.length) { passes.push({ ...baseInputs, ...cur }); return; } for (const v of dims[i].values) rec(i + 1, { ...cur, [dims[i].p.name]: v }); };
      rec(0, {});
    }
    const crit = this.st.opt.criterion;
    const results = [];
    a.optimization = { file: file.name, criterion: crit, dims: dims.map((d) => d.p.name), results, total: genetic ? 256 : passes.length, done: 0, running: true, cfg, symbol: this.st.symbol };
    a.go('res');
    a.views.res.showOpt();
    a.setRunning(true);
    const conc = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
    const onPass = (res, inputs) => {
      a.optimization.done++;
      if (res && res.report) results.push({ inputs, report: res.report, score: scoreOf(res.report, crit), error: res.error });
      else results.push({ inputs, report: null, score: -Infinity, error: res && res.error });
      a.views.res.updateOpt();
    };
    const optCfg = { ...cfg, journalMax: 50 };
    if (!genetic) await a.runner.optimize(optCfg, dataset, passes, onPass, conc);
    else {
      // genetic: random population then mutate the best
      const rnd = () => Object.fromEntries(dims.map((d) => [d.p.name, d.values[Math.floor(Math.random() * d.values.length)]]));
      const seen = new Set();
      const uniq = (inp) => { const k = JSON.stringify(inp); if (seen.has(k)) return false; seen.add(k); return true; };
      let gen = [];
      while (gen.length < 48) { const g = rnd(); if (uniq(g)) gen.push(g); if (seen.size >= total) break; }
      let budget = 256;
      while (budget > 0 && gen.length && a.optimization.running) {
        const batch = gen.slice(0, budget).map((g) => ({ ...baseInputs, ...g }));
        budget -= batch.length;
        const ok = await a.runner.optimize(optCfg, dataset, batch, onPass, conc);
        if (!ok) break;
        const ranked = results.filter((r) => r.report).sort((x, y) => y.score - x.score).slice(0, 8);
        gen = [];
        let guard = 0;
        while (gen.length < 32 && guard++ < 2000) {
          const p1 = ranked[Math.floor(Math.random() * ranked.length)], p2 = ranked[Math.floor(Math.random() * ranked.length)];
          if (!p1) break;
          const child = {};
          for (const d of dims) {
            let v = (Math.random() < 0.5 ? p1 : p2 || p1).inputs[d.p.name];
            if (Math.random() < 0.3) { const i = d.values.indexOf(v); const j = Math.max(0, Math.min(d.values.length - 1, (i < 0 ? 0 : i) + (Math.random() < 0.5 ? -1 : 1) * (1 + Math.floor(Math.random() * 2)))); v = d.values[j]; }
            child[d.p.name] = v;
          }
          if (uniq(child)) gen.push(child);
        }
      }
    }
    a.optimization.running = false;
    a.setRunning(false);
    a.views.res.updateOpt(true);
    haptic(30);
    toast('انتهى التحسين: ' + results.length + ' تمريرة');
  }
}

export function scoreOf(r, crit) {
  if (!r) return -Infinity;
  switch (crit) {
    case 'pf': return isFinite(r.profitFactor) ? r.profitFactor : (r.netProfit > 0 ? 100 : 0);
    case 'recovery': return r.recoveryFactor;
    case 'sharpe': return r.sharpe;
    case 'dd': return -r.equityDDRelPct + (r.netProfit > 0 ? 0 : -1000);
    case 'custom': return r.onTester || 0;
    case 'complex': { const pf = isFinite(r.profitFactor) ? Math.min(r.profitFactor, 5) : 5; return (r.netProfit > 0 ? 1 : 0.2) * (pf * 20 + Math.min(r.recoveryFactor, 10) * 8 + r.profitTradesPct * 0.3 - r.equityDDRelPct); }
    default: return r.netProfit;
  }
}

export function drawMiniCurve(cv, curve, deposit) {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const W = cv.clientWidth || 300, H = cv.clientHeight || 140;
  cv.width = W * dpr; cv.height = H * dpr;
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#0b0f16'; ctx.fillRect(0, 0, W, H);
  if (curve.length < 2) return;
  let lo = Infinity, hi = -Infinity;
  for (const p of curve) { lo = Math.min(lo, p.b, p.e, p.lo ?? p.e); hi = Math.max(hi, p.b, p.e, p.hi ?? p.e); }
  lo = Math.min(lo, deposit); hi = Math.max(hi, deposit);
  if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
  const x = (i) => 4 + (W - 8) * i / (curve.length - 1);
  const y = (v) => 6 + (H - 12) * (hi - v) / (hi - lo);
  ctx.strokeStyle = 'rgba(255,255,255,.08)'; ctx.setLineDash([3, 3]);
  ctx.beginPath(); ctx.moveTo(0, y(deposit)); ctx.lineTo(W, y(deposit)); ctx.stroke(); ctx.setLineDash([]);
  ctx.beginPath(); curve.forEach((p, i) => (i ? ctx.lineTo(x(i), y(p.e)) : ctx.moveTo(x(i), y(p.e))));
  ctx.strokeStyle = '#4d8dff'; ctx.lineWidth = 1.3; ctx.stroke();
  ctx.beginPath(); curve.forEach((p, i) => (i ? ctx.lineTo(x(i), y(p.b)) : ctx.moveTo(x(i), y(p.b))));
  ctx.strokeStyle = '#f5c542'; ctx.lineWidth = 2; ctx.stroke();
}
