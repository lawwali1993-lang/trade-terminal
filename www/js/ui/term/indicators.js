// MT5-style indicators screen: windows (main + indicator windows), several indicators per window,
// "Apply to" prices or the first / previous indicator's data (indicator on indicator).
import { h, sheet, toast, menu } from '../dom.js';
import { ic } from '../icons.js';
import { BUILTINS, MA_NAMES, PRICE_NAMES } from '../../core/chart-ind.js';
import { Page } from './pages.js';

export const GROUPS = [
  ['مؤشرات الاتجاه', ['MA', 'Bands', 'Envelopes', 'Ichimoku', 'SAR', 'DEMA', 'TEMA', 'AMA', 'FrAMA', 'VIDyA', 'StdDev', 'ADX', 'ADXWilder']],
  ['المذبذبات', ['RSI', 'MACD', 'Stochastic', 'ATR', 'CCI', 'WPR', 'Momentum', 'OsMA', 'Bears', 'Bulls', 'DeMarker', 'RVI', 'TriX', 'Force', 'Chaikin']],
  ['مؤشرات الحجم', ['Volumes', 'MFI', 'OBV', 'AD']],
  ['بيل ويليامز', ['Alligator', 'Fractals', 'AO', 'AC', 'Gator', 'BWMFI']],
];
export const isPriceInd = (def) => !!def && def.params.some((p) => p[3] === 'price');
const SEPARATE = new Set(['RSI', 'MACD', 'Stochastic', 'ATR', 'CCI', 'WPR', 'Momentum', 'OsMA', 'Bears', 'Bulls', 'DeMarker', 'RVI', 'TriX', 'Force', 'Chaikin', 'Volumes', 'MFI', 'OBV', 'AD', 'AO', 'AC', 'Gator', 'BWMFI', 'StdDev', 'ADX', 'ADXWilder']);

function paramText(spec) {
  if (spec.src !== 'builtin') return spec.src === 'pine' ? 'Pine' : 'MQL5';
  const def = BUILTINS.find((d) => d.kind === spec.kind);
  if (!def) return '';
  const nums = def.params.filter((p) => p[3] === 'int' || p[3] === 'double').map((p) => spec.params[def.params.indexOf(p)] ?? p[2]);
  const ap = spec.applyTo === 'first' ? 'بيانات المؤشر الأول' : spec.applyTo === 'prev' ? 'بيانات المؤشر السابق' : '';
  return `(${nums.join(', ')})${ap ? ' · ' + ap : ''}`;
}

export class IndicatorsPage extends Page {
  constructor(app, cv) { super(app, 'المؤشرات', false); this.cv = cv; }
  windows() {
    const wins = ['main'];
    for (const s of this.cv.C.indicators) { const w = s.win || 'main'; if (!wins.includes(w)) wins.push(w); }
    return wins;
  }
  render() {
    const cv = this.cv, C = cv.C, b = this.body;
    b.innerHTML = '';
    const wins = this.windows();
    wins.forEach((w, k) => {
      const list = C.indicators.filter((s) => (s.win || 'main') === w);
      if (w !== 'main' && !list.length) return;
      b.append(h('div', { class: 'iwin' }, h('span', {}, w === 'main' ? 'النافذة الرئيسية' : `نافذة المؤشر ${k}`),
        h('button', { class: 'ib', title: 'إضافة مؤشر إلى هذه النافذة', html: ic('plus'), onclick: () => this.add(w) })));
      for (const spec of list) {
        const inst = cv.inds.find((x) => x.spec === spec || x.uid === spec.uid);
        const title = inst && inst.title ? inst.title : spec.kind || 'indicator';
        b.append(h('div', { class: 'irow', onclick: () => indicatorSettings(this.app, cv, spec, inst, false, () => this.render()) },
          h('div', { class: 't' }, h('b', { class: 'ltr' }, title), h('small', { class: 'ltr' }, paramText(spec) + (inst && inst.error ? ' · خطأ: ' + inst.error.msg : ''))),
          h('button', { class: 'ib sm', html: ic(spec.visible === false ? 'eyeoff' : 'eye'), onclick: (e) => { e.stopPropagation(); spec.visible = spec.visible === false; this.app.saveState(); cv.buildIndicators(); this.render(); } }),
          h('button', { class: 'ib sm', html: ic('trash'), onclick: (e) => { e.stopPropagation(); cv.removeIndicator(spec.uid); this.render(); } })));
      }
      if (w === 'main' && !list.length) b.append(h('div', { class: 'empty-l', style: { padding: '10px 16px', textAlign: 'right' } }, 'لا توجد مؤشرات'));
    });
    b.append(h('div', { class: 'qhint' }, 'اضغط + بجانب النافذة لإضافة مؤشر إليها. يمكنك وضع عدة مؤشرات في نافذة واحدة، وتطبيق مؤشر على بيانات مؤشر آخر من خيار «تطبيق على» (مثل متوسط متحرك على RSI).'));
  }
  async add(win) {
    const A = this.app;
    const cats = GROUPS.map(([g]) => ({ label: g, value: g, icon: ic('fx') }));
    const files = A.files.filter((f) => f.kind === 'ind' || f.kind === 'pine');
    cats.push({ label: 'مؤشراتي (MQL5 و Pine)', sub: files.length ? `${files.length} مؤشر` : 'أضفها من المكتبة', value: '_custom', icon: ic('code') });
    const g = await menu(win === 'main' ? 'إضافة مؤشر — النافذة الرئيسية' : 'إضافة مؤشر إلى النافذة', cats);
    if (!g) return;
    if (g === '_custom') {
      if (!files.length) { toast('لا توجد مؤشرات في المكتبة'); return; }
      const id = await menu('مؤشراتي', files.map((f) => ({ label: f.name, sub: f.kind === 'pine' ? 'Pine' : 'MQL5', value: f.id, icon: ic('code') })));
      if (!id) return;
      const f = files.find((x) => x.id === id);
      this.cv.addIndicator({ src: f.kind === 'pine' ? 'pine' : 'mql', fileId: id, inputs: {}, win: win === 'main' ? undefined : win });
      this.render();
      return;
    }
    const kinds = GROUPS.find((x) => x[0] === g)[1];
    const kind = await menu(g, kinds.map((k) => { const d = BUILTINS.find((x) => x.kind === k); return { label: d.name, sub: d.ar, value: k, icon: ic('fx') }; }));
    if (!kind) return;
    const def = BUILTINS.find((d) => d.kind === kind);
    const spec = { src: 'builtin', kind, params: def.params.map((p) => p[2]) };
    // an oscillator added from the main window opens its own window, like MT5
    if (win !== 'main') spec.win = win;
    else if (!SEPARATE.has(kind)) spec.win = 'main';
    if (win !== 'main' && isPriceInd(def) && this.cv.C.indicators.some((s) => s.win === win)) spec.applyTo = 'prev';
    indicatorSettings(A, this.cv, spec, null, true, () => this.render());
  }
}

/** parameters + "Apply to" sheet (new or existing indicator) */
export function indicatorSettings(app, cv, spec, inst, isNew, done) {
  const body = h('div', { class: 'col' });
  const vals = [];
  let applySel = null;
  if (spec.src === 'builtin') {
    const def = BUILTINS.find((d) => d.kind === spec.kind);
    def.params.forEach((p, i) => {
      const [label, , dflt, type] = p;
      const cur = spec.params[i] ?? dflt;
      if (type === 'price') {
        const win = spec.win || 'main';
        const others = cv.C.indicators.filter((s) => (s.win || 'main') === win && s !== spec && cv.C.indicators.indexOf(s) < (isNew ? Infinity : cv.C.indicators.indexOf(spec)));
        const cur2 = spec.applyTo === 'first' || spec.applyTo === 'prev' ? spec.applyTo : String(cur);
        applySel = h('select', {}, Object.entries(PRICE_NAMES).map(([k, n]) => h('option', { value: k, selected: cur2 === k }, n)),
          others.length ? [h('option', { value: 'first', selected: cur2 === 'first' }, "First Indicator's Data — بيانات المؤشر الأول"), h('option', { value: 'prev', selected: cur2 === 'prev' }, "Previous Indicator's Data — بيانات المؤشر السابق")] : null);
        vals.push({ i, type, inp: applySel });
        body.append(h('div', { class: 'field' }, h('label', {}, 'تطبيق على (Apply to)'), applySel));
        return;
      }
      let inp;
      if (type === 'ma') inp = h('select', {}, MA_NAMES.map((n, k) => h('option', { value: k, selected: k === cur }, n)));
      else if (type === 'sto') inp = h('select', {}, h('option', { value: 0, selected: cur === 0 }, 'Low/High'), h('option', { value: 1, selected: cur === 1 }, 'Close/Close'));
      else inp = h('input', { type: 'number', value: cur, step: type === 'double' ? 'any' : 1 });
      vals.push({ i, type, inp });
      body.append(h('div', { class: 'field' }, h('label', {}, label), inp));
    });
    if (!def.params.length) body.append(h('div', { class: 'note' }, 'لا توجد مدخلات لهذا المؤشر'));
  } else if (spec.src === 'mql' && inst && inst.meta) {
    for (const p of inst.meta.inputs) {
      const cur = (spec.inputs || {})[p.name] ?? p.def;
      let inp;
      if (p.kind === 'bool') inp = h('select', {}, h('option', { value: 'true', selected: !!cur }, 'true'), h('option', { value: 'false', selected: !cur }, 'false'));
      else if (p.kind === 'enum' && p.options) inp = h('select', {}, p.options.map((o) => h('option', { value: o.value, selected: o.value === cur }, o.label)));
      else inp = h('input', { type: p.kind === 'string' ? 'text' : 'number', value: cur, step: 'any' });
      vals.push({ name: p.name, type: p.kind, inp });
      body.append(h('div', { class: 'field' }, h('label', {}, p.label), inp));
    }
    if (!inst.meta.inputs.length) body.append(h('div', { class: 'note' }, 'لا توجد مدخلات لهذا المؤشر'));
  } else body.append(h('div', { class: 'note' }, 'هذا المؤشر بلا إعدادات قابلة للتعديل هنا.'));
  // MT5 "Levels": value + description, colour and style
  const lv = levelsEditor(spec, inst);
  body.append(lv.el);
  const title = spec.src === 'builtin' ? (BUILTINS.find((d) => d.kind === spec.kind) || {}).name : (inst && inst.title) || 'المؤشر';
  const s = sheet({
    title, body,
    footer: [h('button', { class: 'btn pri', style: { flex: 1 }, onclick: () => {
      if (spec.src === 'builtin') {
        const def = BUILTINS.find((d) => d.kind === spec.kind);
        const params = def.params.map((p) => p[2]);
        for (const v of vals) {
          if (v.type === 'price') {
            const x = v.inp.value;
            if (x === 'first' || x === 'prev') { spec.applyTo = x; params[v.i] = 1; } else { spec.applyTo = +x; params[v.i] = +x; }
          } else params[v.i] = +v.inp.value;
        }
        spec.params = params;
      } else {
        spec.inputs = spec.inputs || {};
        for (const v of vals) spec.inputs[v.name] = v.type === 'bool' ? v.inp.value === 'true' : v.type === 'string' ? v.inp.value : +v.inp.value;
      }
      lv.save();
      s.close();
      if (isNew) cv.addIndicator(spec); else { app.saveState(); cv.buildIndicators(); }
      if (done) done();
    } }, isNew ? 'إضافة' : 'تطبيق'), h('button', { class: 'btn', onclick: () => s.close() }, 'إلغاء')],
  });
}

// ---------------------------------------------------------------- levels (MT5 indicator "Levels" tab)
export const LV_COLOR = '#d0453a';
const LV_COLORS = ['#d0453a', '#9e9e9e', '#2f6fe8', '#26a69a', '#f0a500', '#000000'];
const DEF_LEVELS = { RSI: [30, 70], Stochastic: [20, 80], WPR: [-20, -80], CCI: [-100, 100], MFI: [20, 80], DeMarker: [0.3, 0.7], Momentum: [100] };
/** default levels of an indicator spec (MT5 defaults for built-ins, the code's levels for custom indicators) */
export function defaultLevels(spec, inst) {
  if (spec.src === 'builtin') return (DEF_LEVELS[spec.kind] || []).map((v) => ({ v, d: '' }));
  const hl = inst && inst.res ? inst.res.out.hlines : [];
  return hl.map((x) => ({ v: x.price, d: x.title || '' }));
}
function levelsEditor(spec, inst) {
  const rows = h('div', { class: 'col', style: { gap: '6px' } });
  const list = (spec.levels || defaultLevels(spec, inst)).map((x) => ({ ...x }));
  let color = spec.lvColor || LV_COLOR, style = spec.lvStyle || 'dashed';
  const render = () => {
    rows.innerHTML = '';
    list.forEach((lv, k) => {
      const v = h('input', { type: 'text', inputmode: 'decimal', lang: 'en', dir: 'ltr', value: String(lv.v), style: { width: '92px', flex: 'none' }, oninput: (e) => { lv.v = e.target.value; } });
      const d = h('input', { type: 'text', placeholder: 'الوصف (اختياري)', value: lv.d || '', oninput: (e) => { lv.d = e.target.value; } });
      rows.append(h('div', { class: 'row lvrow' }, v, d, h('button', { class: 'ib sm', html: ic('trash'), onclick: () => { list.splice(k, 1); render(); } })));
    });
    if (!list.length) rows.append(h('div', { class: 'note' }, 'لا توجد مستويات'));
  };
  render();
  const sw = h('div', { class: 'row lvsw' }, LV_COLORS.map((c) => h('button', { class: 'sw' + (c === color ? ' on' : ''), style: { background: c }, onclick: (e) => { color = c; for (const b of sw.children) b.classList.toggle('on', b === e.currentTarget); } })));
  const st = h('select', { onchange: (e) => { style = e.target.value; } }, [['dashed', 'متقطع - - -'], ['dotted', 'منقط ....'], ['solid', 'متصل ____']].map(([k, n]) => h('option', { value: k, selected: k === style }, n)));
  const el = h('div', { class: 'lvbox' },
    h('div', { class: 'lvh' }, h('b', {}, 'المستويات (Levels)'), h('button', { class: 'btn sm', onclick: () => { list.push({ v: list.length ? +list[list.length - 1].v || 0 : 50, d: '' }); render(); } }, '+ مستوى')),
    rows, h('div', { class: 'row', style: { marginTop: '8px', gap: '10px', alignItems: 'center' } }, sw, st));
  return {
    el,
    save() {
      spec.levels = list.map((x) => ({ v: +String(x.v).replace(',', '.'), d: (x.d || '').trim() })).filter((x) => isFinite(x.v));
      spec.lvColor = color; spec.lvStyle = style;
    },
  };
}
