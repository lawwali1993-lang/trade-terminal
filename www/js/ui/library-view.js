// Library (robots, indicators, includes, Pine) + full-screen code editor
import { h, sheet, toast, menu, confirmBox, promptBox, readClipboard, pickFile, download, haptic, readText } from './dom.js';
import { ic } from './icons.js';
import { compileFile, detectKind, suggestName, COMPLETIONS, BUILTIN_NAMES } from '../core/compile.js';
import { SAMPLES } from '../core/samples.js';

const KIND = {
  ea: { label: 'روبوت', badge: 'b-ea', icon: 'robot', cls: 'ea' },
  ind: { label: 'مؤشر', badge: 'b-ind', icon: 'ind', cls: 'ind' },
  inc: { label: 'مكتبة', badge: 'b-inc', icon: 'file', cls: 'inc' },
  pine: { label: 'Pine', badge: 'b-pine', icon: 'tv', cls: 'pine' },
  script: { label: 'سكربت', badge: 'b-inc', icon: 'terminal', cls: 'inc' },
};
const ago = (t) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'الآن';
  if (s < 3600) return 'قبل ' + Math.floor(s / 60) + ' د';
  if (s < 86400) return 'قبل ' + Math.floor(s / 3600) + ' س';
  return new Date(t).toISOString().slice(0, 10);
};

export class LibraryView {
  constructor(app) {
    this.app = app;
    this.filter = 'all';
    this.el = h('section', { class: 'view hidden', id: 'v-lib' });
    this.list = h('div');
    this.chips = h('div', { class: 'chips' });
    this.el.append(
      h('header', { class: 'vhead' }, h('div', { style: { flex: 1 } }, h('h1', {}, 'المكتبة'), h('div', { class: 'sub' }, 'روبوتات ومؤشرات MQL5 و TradingView')),
        h('button', { class: 'ib', html: ic('upload'), title: 'استيراد ملف', onclick: () => this.importFile() }),
        h('button', { class: 'ib', html: ic('plus'), title: 'جديد', onclick: () => this.newMenu() })),
      h('div', { class: 'vbody' },
        h('div', { class: 'hero-new' },
          h('button', { class: 'pri', onclick: () => this.pasteNew() }, h('span', { html: ic('paste') }), 'لصق كود روبوت / مؤشر'),
          h('button', { onclick: () => this.importFile() }, h('span', { html: ic('upload') }), 'فتح ملف من الجهاز')),
        this.chips, h('div', { style: { height: '10px' } }), this.list),
    );
  }
  show() { this.render(); }
  render() {
    const files = this.app.files;
    const counts = { all: files.length, ea: 0, ind: 0, inc: 0, pine: 0 };
    for (const f of files) counts[f.kind] = (counts[f.kind] || 0) + 1;
    this.chips.innerHTML = '';
    for (const [k, l] of [['all', 'الكل'], ['ea', 'روبوتات'], ['ind', 'مؤشرات'], ['inc', 'مكتبات'], ['pine', 'TradingView']]) {
      this.chips.append(h('button', { class: 'chip' + (this.filter === k ? ' on' : ''), onclick: () => { this.filter = k; this.render(); } }, l, h('span', { class: 'dim' }, String(counts[k] || 0))));
    }
    this.list.innerHTML = '';
    const list = files.filter((f) => this.filter === 'all' || f.kind === this.filter).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    if (!list.length) this.list.append(h('div', { class: 'empty' }, h('div', { html: ic('lib') }), 'لا توجد ملفات هنا بعد'));
    for (const f of list) this.list.append(this.card(f));
    const missing = SAMPLES.filter((s) => !files.some((f) => f.name === s.name));
    if (missing.length) this.list.append(h('div', { class: 'sec' }, 'أمثلة جاهزة'));
    for (const s of missing) {
      const k = KIND[s.kind];
      this.list.append(h('div', { class: 'fcard', onclick: () => this.addSample(s) },
        h('div', { class: 'ficon ' + k.cls, html: ic(k.icon) }),
        h('div', { class: 't' }, h('b', {}, s.name), h('div', { class: 'meta' }, h('span', { class: 'badge-t ' + k.badge }, k.label), s.desc)),
        h('span', { class: 'dim', html: ic('plus') })));
    }
  }
  card(f) {
    const k = KIND[f.kind] || KIND.inc;
    const st = f.status;
    return h('div', { class: 'fcard', onclick: () => this.app.openEditor(f.id) },
      h('div', { class: 'ficon ' + k.cls, html: ic(k.icon) }),
      h('div', { class: 't' }, h('b', {}, f.name),
        h('div', { class: 'meta' }, h('span', { class: 'badge-t ' + k.badge }, k.label),
          st === 'ok' ? h('span', { class: 'badge-t b-ok' }, '✓ مترجم') : st === 'err' ? h('span', { class: 'badge-t b-err' }, '✕ أخطاء') : null,
          ago(f.updated || 0))),
      f.kind === 'ea' ? h('button', { class: 'ib sm gold', html: ic('lab'), title: 'اختبار', onclick: (e) => { e.stopPropagation(); this.app.testFile(f.id); } }) : null,
      f.kind === 'ind' || f.kind === 'pine' ? h('button', { class: 'ib sm', html: ic('chart'), title: 'على الشارت', onclick: (e) => { e.stopPropagation(); this.app.addIndicatorToChart(f.id); } }) : null,
      h('button', { class: 'ib sm', html: ic('dots'), onclick: (e) => { e.stopPropagation(); this.fileMenu(f); } }));
  }
  async fileMenu(f) {
    const v = await menu(f.name, [
      { label: 'فتح في المحرر', value: 'open', icon: ic('edit') },
      f.kind === 'ea' ? { label: 'اختبار في المختبر', value: 'test', icon: ic('lab') } : null,
      f.kind === 'ind' || f.kind === 'pine' ? { label: 'إضافة إلى الشارت', value: 'chart', icon: ic('chart') } : null,
      { label: 'إعادة التسمية', value: 'rename', icon: ic('pencil') },
      { label: 'نسخة مكررة', value: 'dup', icon: ic('copy') },
      { label: 'تصدير / حفظ الملف', value: 'export', icon: ic('download') },
      { label: 'حذف', value: 'del', icon: ic('trash') },
    ]);
    if (!v) return;
    if (v === 'open') this.app.openEditor(f.id);
    else if (v === 'test') this.app.testFile(f.id);
    else if (v === 'chart') this.app.addIndicatorToChart(f.id);
    else if (v === 'rename') { const n = await promptBox('اسم الملف', f.name); if (n) { f.name = n.trim(); await this.app.saveFile(f); this.render(); } }
    else if (v === 'dup') { await this.app.createFile(f.name.replace(/(\.\w+)$/, '_copy$1'), f.source, f.kind); this.render(); }
    else if (v === 'export') download(f.name, f.source);
    else if (v === 'del') { if (await confirmBox('حذف ' + f.name + '؟', 'حذف', true)) { await this.app.deleteFile(f.id); this.render(); } }
  }
  async newMenu() {
    const v = await menu('ملف جديد', [
      { label: 'لصق كود من الحافظة', sub: 'روبوت أو مؤشر MQL5 أو Pine', value: 'paste', icon: ic('paste') },
      { label: 'روبوت MQL5 جديد', value: 'ea', icon: ic('robot') },
      { label: 'مؤشر MQL5 جديد', value: 'ind', icon: ic('ind') },
      { label: 'ملف مكتبة .mqh', value: 'inc', icon: ic('file') },
      { label: 'مؤشر TradingView (Pine)', value: 'pine', icon: ic('tv') },
    ]);
    if (!v) return;
    if (v === 'paste') return this.pasteNew();
    const tpl = {
      ea: '//+------------------------------------------------------------------+\n//| روبوت جديد                                                         |\n//+------------------------------------------------------------------+\n#include <Trade\\Trade.mqh>\n\ninput double InpLots = 0.01; // اللوت\n\nCTrade trade;\n\nint OnInit()\n  {\n   return(INIT_SUCCEEDED);\n  }\n\nvoid OnTick()\n  {\n  }\n',
      ind: '#property indicator_chart_window\n#property indicator_buffers 1\n#property indicator_plots   1\n#property indicator_type1   DRAW_LINE\n#property indicator_color1  clrGold\n\ninput int InpPeriod = 14;\ndouble Buf[];\n\nint OnInit()\n  {\n   SetIndexBuffer(0,Buf,INDICATOR_DATA);\n   return(INIT_SUCCEEDED);\n  }\n\nint OnCalculate(const int rates_total,const int prev_calculated,const datetime &time[],const double &open[],const double &high[],const double &low[],const double &close[],const long &tick_volume[],const long &volume[],const int &spread[])\n  {\n   for(int i=MathMax(prev_calculated-1,0);i<rates_total;i++) Buf[i]=close[i];\n   return(rates_total);\n  }\n',
      inc: '//+------------------------------------------------------------------+\n//| مكتبة مشتركة — استخدمها في روبوتاتك عبر #include "MyLib.mqh"         |\n//+------------------------------------------------------------------+\ndouble NormalizeLots(double lots)\n  {\n   double step=SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_STEP);\n   return(MathMax(SymbolInfoDouble(_Symbol,SYMBOL_VOLUME_MIN),MathFloor(lots/step)*step));\n  }\n',
      pine: '//@version=5\nindicator("My Pine", overlay=true)\nlen = input.int(20, "Length")\nplot(ta.ema(close, len), color=color.orange)\n',
    }[v];
    const n = await promptBox('اسم الملف', v === 'ea' ? 'MyRobot.mq5' : v === 'ind' ? 'MyIndicator.mq5' : v === 'inc' ? 'MyLib.mqh' : 'MyPine.pine');
    if (!n) return;
    const f = await this.app.createFile(n.trim(), tpl, v);
    this.app.openEditor(f.id);
  }
  async pasteNew() {
    let text = await readClipboard();
    if (text && text.trim().length > 20) return this.createFromText(text);
    // manual paste box
    const ta = h('textarea', { rows: 12, placeholder: 'الصق كود الروبوت أو المؤشر هنا...', style: { width: '100%', minHeight: '45vh' } });
    const s = sheet({
      title: 'لصق الكود', body: h('div', { class: 'col' }, h('div', { class: 'note' }, 'اضغط مطولاً داخل المربع ثم اختر «لصق». يتعرف التطبيق تلقائياً على النوع (روبوت / مؤشر / Pine).'), ta), wide: true,
      footer: [h('button', { class: 'btn pri', style: { flex: 1 }, onclick: () => { const t = ta.value; s.close(); if (t.trim()) this.createFromText(t); } }, 'إنشاء'), h('button', { class: 'btn', onclick: () => s.close() }, 'إلغاء')],
    });
    setTimeout(() => ta.focus(), 100);
  }
  async createFromText(text, fname) {
    const kind = detectKind(text, fname || '');
    let name = fname || suggestName(text, kind);
    if (!fname) { const n = await promptBox('اسم الملف (' + KIND[kind].label + ')', name); if (!n) return; name = n.trim(); }
    const f = await this.app.createFile(name, text, kind);
    const r = f.kind === 'pine' ? null : this.app.compile(f);
    if (r && !r.ok) toast(`تم الحفظ — يوجد ${r.errors.length} خطأ في الترجمة`);
    else toast(kind === 'ea' ? 'تم إضافة الروبوت وترجمته بنجاح ✓' : 'تمت الإضافة ✓');
    this.render();
    this.app.openEditor(f.id);
  }
  async importFile(given) {
    const file = given || await pickFile('.mq5,.mqh,.pine,.txt,.mq4,*/*');
    if (!file) return;
    const text = await readText(file);
    if (/\.mq4$/i.test(file.name)) toast('ملفات MQL4 غير مدعومة — المختبر يشغل كود MQL5');
    const kind = detectKind(text, file.name);
    const f = await this.app.createFile(file.name, text, kind);
    if (kind !== 'pine') this.app.compile(f);
    this.render();
    this.app.openEditor(f.id);
  }
  async addSample(s) {
    const exist = this.app.files.find((f) => f.name === s.name);
    if (exist) { this.app.openEditor(exist.id); return; }
    const f = await this.app.createFile(s.name, s.source, s.kind);
    this.app.compile(f);
    toast('تمت إضافة ' + s.name);
    this.render();
  }
}

// ------------------------------------------------------------------------------- editor
export class EditorView {
  constructor(app) {
    this.app = app;
    this.el = h('section', { class: 'view hidden', id: 'editorView' });
    this.nameInp = h('input', { class: 'ed-name', onchange: () => this.rename() });
    this.compileBtn = h('button', { class: 'btn pri sm', onclick: () => this.compile(true) }, h('span', { html: ic('compile') }), 'ترجمة');
    this.msgs = h('div', { id: 'edMsgs', class: 'hidden' });
    this.wrap = h('div', { id: 'edWrap' });
    const keys = h('div', { id: 'edKeys' });
    for (const k of ['{', '}', '(', ')', '[', ']', ';', '=', '<', '>', '"', "'", '&', '|', '!', '+', '-', '*', '/', '_', '#', ':', ',', '.']) keys.append(h('button', { onclick: (e) => { e.preventDefault(); this.ed && this.ed.insert(k); } }, k));
    keys.append(h('button', { onclick: () => this.ed && this.ed.insert('   ') }, '⇥'));
    this.el.append(
      h('header', { class: 'vhead' },
        h('button', { class: 'ib', html: ic('back'), onclick: () => this.close() }),
        this.nameInp,
        h('button', { class: 'ib sm', html: ic('undo'), onclick: () => this.ed && this.ed.undo() }),
        h('button', { class: 'ib sm', html: ic('redo'), onclick: () => this.ed && this.ed.redo() }),
        h('button', { class: 'ib sm', html: ic('dots'), onclick: () => this.more() }),
        this.compileBtn),
      this.wrap, this.msgs, keys);
    this.dirty = false;
  }
  async open(id) {
    const f = this.app.files.find((x) => x.id === id);
    if (!f) return;
    this.file = f;
    this.nameInp.value = f.name;
    this.el.classList.remove('hidden');
    if (!this.ed) {
      this.wrap.innerHTML = '';
      const { createEditor } = await import('../vendor/editor.js');
      this.ed = createEditor(this.wrap, { doc: f.source, lang: f.kind === 'pine' ? 'pine' : 'mql5', builtins: BUILTIN_NAMES, completions: COMPLETIONS, onChange: () => this.changed() });
    } else {
      this.ed.setLang(f.kind === 'pine' ? 'pine' : 'mql5');
      this.ed.value = f.source;
    }
    this.dirty = false;
    this.msgs.classList.add('hidden');
    this.ed.diagnostics([]);
    if (f.kind !== 'pine' && f.status === 'err') this.compile(false);
    this.compileBtn.classList.toggle('hidden', f.kind === 'pine');
  }
  changed() {
    this.dirty = true;
    clearTimeout(this.saveT);
    this.saveT = setTimeout(() => this.save(), 1200);
  }
  async save() {
    if (!this.file || !this.ed) return;
    this.file.source = this.ed.value;
    this.file.status = null;
    await this.app.saveFile(this.file);
    this.dirty = false;
  }
  async rename() { if (this.file) { this.file.name = this.nameInp.value.trim() || this.file.name; await this.app.saveFile(this.file); } }
  async compile(showOk) {
    await this.save();
    const f = this.file;
    if (f.kind === 'pine') return;
    const r = this.app.compile(f);
    this.msgs.innerHTML = '';
    this.msgs.classList.remove('hidden');
    const add = (cls, icon, text, line, col, file) => {
      const row = h('div', { class: 'msg ' + cls, onclick: () => { if (line && (!file || file === f.name)) this.ed.goto(line, col); } }, h('span', { class: 'ic', html: icon }), h('span', { class: 'tx' }, text), line ? h('span', { class: 'loc' }, (file && file !== f.name ? file.split('\\').pop() + ' ' : '') + line + ':' + (col || 1)) : null);
      this.msgs.append(row);
    };
    if (r.ok) {
      add('ok', '✓', `تمت الترجمة بنجاح — ${r.meta.kind === 'expert' ? 'روبوت' : r.meta.kind === 'indicator' ? 'مؤشر' : 'برنامج'} · ${r.meta.inputs.length} مدخلات · خلال ${Math.round(r.ms)} ملي ثانية`);
      for (const w of r.warnings.slice(0, 20)) add('warn', '⚠', w.msg, w.line, w.col, w.file);
      if (f.kind === 'ea') this.msgs.append(h('div', { style: { padding: '8px 12px' } }, h('button', { class: 'btn pri sm', onclick: () => { this.close(); this.app.testFile(f.id); } }, h('span', { html: ic('lab') }), 'اختبر الروبوت الآن')));
      this.ed.diagnostics([]);
      if (showOk) haptic(15);
    } else {
      for (const e of r.errors) add('err', '✕', e.msg, e.line, e.col, e.file);
      this.ed.diagnostics(r.errors.filter((e) => !e.file || e.file === f.name).map((e) => ({ line: e.line, col: e.col, msg: e.msg })));
      const e0 = r.errors[0];
      if (e0 && e0.line && (!e0.file || e0.file === f.name)) this.ed.goto(e0.line, e0.col);
    }
    this.app.views.lib.render();
  }
  async more() {
    const v = await menu('المحرر', [
      { label: 'بحث واستبدال', value: 'search', icon: ic('search') },
      { label: 'تعليق / إلغاء تعليق السطر', value: 'comment', icon: ic('edit') },
      { label: 'لصق من الحافظة (استبدال الكل)', value: 'paste', icon: ic('paste') },
      { label: 'نسخ كل الكود', value: 'copy', icon: ic('copy') },
      { label: 'تصدير الملف', value: 'export', icon: ic('download') },
    ]);
    if (v === 'search') this.ed.search();
    else if (v === 'comment') this.ed.comment();
    else if (v === 'paste') { const t = await readClipboard(); if (t) { this.ed.value = t; toast('تم اللصق'); } else toast('الحافظة فارغة أو غير متاحة — اضغط مطولاً في المحرر واختر لصق'); }
    else if (v === 'copy') { try { await navigator.clipboard.writeText(this.ed.value); toast('تم النسخ'); } catch (e) { toast('تعذر النسخ'); } }
    else if (v === 'export') download(this.file.name, this.ed.value);
  }
  async close() {
    clearTimeout(this.saveT);
    if (this.dirty) await this.save();
    this.el.classList.add('hidden');
    this.app.views.lib.render();
    this.file = null;
  }
  isOpen() { return !this.el.classList.contains('hidden'); }
}
