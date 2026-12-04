// Full-screen pages: symbol specification, deposit/withdrawal, account, replay settings, data import, journal, about
import { h, sheet, toast, confirmBox, pickFile, readText, download, menu } from '../dom.js';
import { ic } from '../icons.js';
import { importSymbol, removeSymbol } from '../../core/data.js';
import { money, fp, tstr } from '../../term/fmt.js';
import { SPEEDS } from '../../term/replay.js';
import { speedLabel } from './strip.js';
import { LOGO } from './logo.js';

const back = () => ic('chev').replace('<svg', '<svg style="transform:scaleX(-1)"');

export class Page {
  constructor(app, title, pad = true) {
    this.app = app;
    this.el = h('section', { class: 'page' });
    this.titleEl = h('h1', {}, title);
    this.head = h('header', { class: 'thead' }, h('button', { class: 'ib', html: back(), onclick: () => app.closePage() }), this.titleEl);
    this.body = h('div', { class: 'pbody' + (pad ? ' pad' : '') });
    this.el.append(this.head, this.body);
  }
  show() { this.render(); }
  render() {}
}
const kv = (k, v, cls = '') => h('div', { class: 'kv' }, h('span', { class: 'k' }, k), h('span', { class: 'dots' }), h('span', { class: 'v ' + cls }, v));
const sw = (checked, onchange) => h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: !!checked, onchange: (e) => onchange(e.target.checked) }), h('span'));
const setRow = (title, note, ctl) => h('div', { class: 'row', style: { padding: '10px 0', borderBottom: '1px solid var(--line)' } }, h('div', { style: { flex: 1 } }, h('b', {}, title), note ? h('div', { class: 'note' }, note) : null), ctl);

// ------------------------------------------------------------------ symbol specification
export class SpecPage extends Page {
  constructor(app, sym) { super(app, sym); this.sym = sym; }
  render() {
    const A = this.app, sym = this.sym, s = A.spec(sym), meta = A.symMeta(sym);
    const f = A.market.feed(sym);
    const q = f ? f.q : null;
    const b = this.body;
    b.innerHTML = '';
    b.append(h('div', { class: 'note', style: { marginBottom: '10px' } }, s.description + (s.ar && s.ar !== s.description ? ' — ' + s.ar : '')));
    if (q && q.bid) {
      const chg = q.prevClose ? (q.bid - q.prevClose) / q.prevClose * 100 : 0;
      b.append(h('div', { class: 'card' }, h('h3', { html: ic('results') + 'إحصائيات السوق' }),
        kv('Bid:', fp(q.bid, s.digits)), kv('Ask:', fp(q.ask, s.digits)), kv('السبريد:', q.spreadPts + ' نقطة'),
        kv('افتتاح اليوم:', fp(q.dayOpen, s.digits)), kv('أعلى اليوم:', fp(q.dayHigh, s.digits)), kv('أدنى اليوم:', fp(q.dayLow, s.digits)),
        kv('إغلاق الأمس:', fp(q.prevClose, s.digits)), kv('التغير:', (chg >= 0 ? '+' : '') + chg.toFixed(2) + '%', chg >= 0 ? 'up' : 'dn')));
    }
    b.append(h('div', { class: 'card' }, h('h3', { html: ic('spec') + 'المواصفات' }),
      kv('الأرقام العشرية:', String(s.digits)), kv('حجم العقد:', String(s.contract)), kv('طريقة الحساب:', s.calc === 'forex' ? 'Forex' : 'CFD'),
      kv('عملة الهامش:', s.calc === 'forex' ? s.base : s.quote), kv('عملة الربح:', s.quote),
      kv('أقل حجم:', String(s.volMin)), kv('أكبر حجم:', String(s.volMax)), kv('خطوة الحجم:', String(s.volStep)),
      kv('مستوى الإيقاف:', s.stopsLevel + ' نقطة'), kv('السواب الثلاثي:', 'الأربعاء'), s.maxLev ? kv('أقصى رافعة للرمز:', '1:' + s.maxLev) : null,
      kv('البيانات:', meta.from ? `${String(meta.from).slice(0, 10)} → ${String(meta.to).slice(0, 10)}` : '—')));
    // editable
    const num = (k, label, step = 'any') => h('div', { class: 'field' }, h('label', {}, label), h('input', { type: 'number', step, value: s[k], onchange: (e) => { A.setSpecOverride(sym, { [k]: +e.target.value }); toast('تم الحفظ'); } }));
    const mode = h('select', { onchange: (e) => { const v = e.target.value; A.setSpecOverride(sym, { spreadMode: v === 'data' ? 'data' : 'fixed', spreadVar: v === 'var' }); toast('تم الحفظ'); } },
      h('option', { value: 'fixed', selected: s.spreadMode !== 'data' && !s.spreadVar }, 'ثابت'),
      h('option', { value: 'var', selected: !!s.spreadVar && s.spreadMode !== 'data' }, 'متغير (حول القيمة الثابتة)'),
      s.hasSpread ? h('option', { value: 'data', selected: s.spreadMode === 'data' }, 'من البيانات المستوردة (سبريد وسيطك)') : null);
    b.append(h('div', { class: 'card' }, h('h3', { html: ic('sliders') + 'إعدادات المحاكاة لهذا الرمز' }),
      h('div', { class: 'grid2' }, num('spread', 'السبريد (نقاط)', 1), h('div', { class: 'field' }, h('label', {}, 'نوع السبريد'), mode), num('swapLong', 'سواب الشراء (نقاط/لوت)'), num('swapShort', 'سواب البيع (نقاط/لوت)'), num('stopsLevel', 'مستوى الإيقاف (نقاط)', 1), num('volMax', 'أكبر حجم')),
      h('div', { class: 'note', style: { marginTop: '8px' } }, `النقطة = ${s.point.toFixed(s.digits)}. ذهب Exness الحقيقي: سبريد يقارب 16–25 نقطة على الحساب القياسي.`),
      h('button', { class: 'btn sm ghost', style: { marginTop: '6px' }, onclick: () => { A.resetSpec(sym); this.render(); } }, 'استعادة الافتراضي')));
  }
}

// ------------------------------------------------------------------ deposit / withdrawal
export class CashPage extends Page {
  constructor(app) { super(app, 'إيداع / سحب'); }
  render() {
    const A = this.app, acc = A.account, b = this.body;
    b.innerHTML = '';
    const amt = h('input', { type: 'number', value: 1000, step: 'any' });
    b.append(h('div', { class: 'card' }, kv('الرصيد:', money(acc.balance) + ' ' + acc.ccy), kv('حقوق الملكية:', money(acc.equity()) + ' ' + acc.ccy),
      h('div', { class: 'field', style: { marginTop: '12px' } }, h('label', {}, 'المبلغ (' + acc.ccy + ')'), amt),
      h('div', { class: 'row wrap', style: { marginTop: '8px' } }, ...[100, 500, 1000, 5000, 10000].map((v) => h('button', { class: 'chip', onclick: () => { amt.value = v * (acc.ccy === 'USC' ? 100 : 1); } }, String(v * (acc.ccy === 'USC' ? 100 : 1))))),
      h('div', { class: 'row', style: { marginTop: '14px' } },
        h('button', { class: 'btn green', style: { flex: 1 }, onclick: () => { const v = +amt.value; if (!(v > 0)) return; acc.deposit(v, 'Deposit'); A._accDirty = true; A.saveSession(); A.sound('ok'); toast('تم الإيداع ✓'); this.render(); } }, 'إيداع'),
        h('button', { class: 'btn red', style: { flex: 1 }, onclick: () => { const v = +amt.value; if (!(v > 0)) return; if (v > acc.freeMargin()) { toast('المبلغ أكبر من الهامش الحر'); return; } acc.deposit(-v, 'Withdrawal'); A._accDirty = true; A.saveSession(); A.sound('ok'); toast('تم السحب ✓'); this.render(); } }, 'سحب'))));
  }
}

// ------------------------------------------------------------------ account
export class AccountPage extends Page {
  constructor(app) { super(app, 'الحساب التدريبي'); }
  render() {
    const A = this.app, acc = A.account, o = acc.opts, b = this.body;
    b.innerHTML = '';
    b.append(h('div', { class: 'card' }, h('h3', { html: ic('user') + o.name }),
      kv('رقم الحساب:', String(o.login)), kv('السيرفر:', 'Replay-Training'), kv('العملة:', o.currency === 'USC' ? 'USC (حساب سنت)' : o.currency),
      kv('الرافعة:', '1:' + o.leverage), kv('نوع الحساب:', o.hedging ? 'Hedging' : 'Netting'), kv('الرصيد:', money(acc.balance)), kv('حقوق الملكية:', money(acc.equity())),
      kv('عدد الصفقات المغلقة:', String(acc.closedPositions().length)), h('div', { class: 'row', style: { marginTop: '12px' } },
        h('button', { class: 'btn sm', style: { flex: 1 }, onclick: () => A.openPage(new CashPage(A)) }, h('span', { html: ic('money') }), 'إيداع / سحب'))));
    const n = (k, label, step = 'any', note) => h('div', { class: 'field' }, h('label', {}, label), h('input', { type: 'number', step, value: o[k], onchange: (e) => { o[k] = +e.target.value; A._accDirty = true; A.saveSession(); toast('تم الحفظ'); } }), note ? h('small', { class: 'dim' }, note) : null);
    const lev = h('select', { onchange: (e) => { o.leverage = +e.target.value; A._accDirty = true; A.saveSession(); toast('الرافعة 1:' + o.leverage); } }, [50, 100, 200, 400, 500, 1000, 2000, 3000].map((v) => h('option', { value: v, selected: v === o.leverage }, '1:' + v)));
    b.append(h('div', { class: 'card' }, h('h3', { html: ic('sliders') + 'شروط الحساب' }),
      h('div', { class: 'grid2' }, h('div', { class: 'field' }, h('label', {}, 'الرافعة المالية'), lev), n('stopOut', 'Stop Out (%)'), n('marginCall', 'Margin Call (%)'), n('commission', 'العمولة لكل لوت لكل جهة'), n('hedgedMargin', 'هامش المتحوط (0–1)')),
      h('div', { class: 'note', style: { marginTop: '8px' } }, 'إعدادات افتراضية مثل Exness: Stop Out عند 0%، وهامش الصفقات المتحوطة صفر، وبدون عمولة على الحساب القياسي.')));
    b.append(h('div', { class: 'card' }, h('h3', { html: ic('replay') + 'حساب جديد' }),
      h('div', { class: 'note' }, 'يحذف الصفقات والأوامر والسجل الحالي ويبدأ حساباً تدريبياً جديداً برصيد وتاريخ تختارهما.'),
      h('button', { class: 'btn red', style: { marginTop: '10px', width: '100%' }, onclick: async () => {
        const { SetupPage } = await import('./setup.js');
        A.openPage(new SetupPage(A, false));
      } }, 'إعادة ضبط الحساب')));
  }
}

// ------------------------------------------------------------------ replay settings
export class ReplayPage extends Page {
  constructor(app) { super(app, 'إعادة تشغيل السوق'); }
  render() {
    const A = this.app, M = A.market, T = A.T, b = this.body;
    b.innerHTML = '';
    const [a, z] = M.range();
    b.append(h('div', { class: 'callout' }, 'السوق هنا يُعاد من البيانات التاريخية الحقيقية دقيقة بدقيقة، فتتداول وكأنك في ذلك اليوم: الأسعار تتحرك، والصفقات تُفتح وتُغلق بقواعد MT5، ولا ترى المستقبل.'));
    b.append(h('div', { class: 'card' }, h('h3', { html: ic('clock') + 'الوقت الحالي في السوق' }),
      h('div', { style: { fontSize: '20px', fontWeight: 700, direction: 'ltr', textAlign: 'right' } }, tstr(Math.floor(M.clock / 1000))),
      h('div', { class: 'note' }, `البيانات المتوفرة من ${tstr(a / 1000, false).slice(0, 10)} إلى ${tstr(z / 1000, false).slice(0, 10)}`),
      h('button', { class: 'btn sm', style: { marginTop: '8px' }, onclick: () => A.strip.timeSheet() }, h('span', { html: ic('calendar') }), 'الانتقال في الزمن')));
    const grid = h('div', { class: 'spdgrid' });
    for (const s of SPEEDS) grid.append(h('button', { class: s === M.speed ? 'on' : '', onclick: () => { M.speed = s; A.strip.render(); A.saveSoon(); this.render(); } }, speedLabel(s)));
    b.append(h('div', { class: 'card' }, h('h3', { html: ic('ffwd') + 'السرعة' }), grid, h('div', { class: 'note', style: { marginTop: '8px' } }, 'x1 = الوقت الحقيقي، x60 = دقيقة كل ثانية، x3600 = ساعة كل ثانية.')));
    const ticks = h('select', { onchange: (e) => { T.maxTicks = +e.target.value; M.maxTicks = T.maxTicks; A.saveState(); } }, [8, 20, 40, 60, 100].map((v) => h('option', { value: v, selected: v === (T.maxTicks || 40) }, v + ' تيك')));
    b.append(h('div', { class: 'card' }, h('h3', { html: ic('sliders') + 'المحاكاة' }),
      setRow('تخطي أوقات إغلاق السوق', 'القفز فوق عطلة نهاية الأسبوع والاستراحة اليومية', sw(T.skipGaps !== false, (v) => { T.skipGaps = v; M.skipGaps = v; A.saveState(); })),
      setRow('إيقاف مؤقت عند الأحداث', 'يتوقف التشغيل عند ضرب وقف الخسارة أو جني الربح أو تفعيل أمر معلق', sw(!!T.pauseOnEvents, (v) => { T.pauseOnEvents = v; A.saveState(); })),
      h('div', { class: 'field', style: { marginTop: '10px' } }, h('label', {}, 'أقصى عدد تيكات لكل دقيقة'), ticks),
      h('div', { class: 'note', style: { marginTop: '6px' } }, 'كل شمعة دقيقة تُعاد بتيكات تمر بالافتتاح ثم القمة/القاع الأقرب ثم الآخر ثم الإغلاق — نفس مبدأ نمط "1 minute OHLC" في مختبر MT5.')));
  }
}

// ------------------------------------------------------------------ historical data (injection)
export class DataPage extends Page {
  constructor(app) { super(app, 'البيانات التاريخية'); }
  async render() {
    const A = this.app, b = this.body;
    b.innerHTML = '';
    A._syms = null;
    const syms = await A.symbols();
    const card = h('div', { class: 'card' }, h('h3', { html: ic('data') + 'الرموز المتوفرة' }));
    for (const s of syms) {
      card.append(h('div', { class: 'lrow' },
        h('div', { class: 't' }, h('b', { class: 'ltr', style: { textAlign: 'right' } }, s.name + (s.source === 'imported' ? '  · MT5' : '')),
          h('span', {}, `${(s.count || 0).toLocaleString('en-US')} شمعة M1 · `, h('bdi', { dir: 'ltr' }, String(s.from || '').slice(0, 10)), ' → ', h('bdi', { dir: 'ltr' }, String(s.to || '').slice(0, 10)), s.hasSpread ? ' · سبريد حقيقي' : '')),
        s.source === 'imported' ? h('button', { class: 'ib sm', html: ic('trash'), onclick: async () => {
          if (A.account.positions.some((p) => p.symbol === s.name) || A.account.orders.some((o) => o.symbol === s.name)) { toast('أغلق صفقات هذا الرمز أولاً'); return; }
          if (!(await confirmBox('حذف بيانات ' + s.name + ' المستوردة؟', 'حذف', true))) return;
          await removeSymbol(s.name); A.dropSeries(s.name); A.market.remove(s.name); A.watch = A.watch.filter((x) => x !== s.name); A.saveSession(); this.render();
        } }) : h('span', { class: 'badge-t b-ok' }, 'مدمج')));
    }
    b.append(card,
      h('div', { class: 'card' }, h('h3', { html: ic('upload') + 'حقن بيانات جديدة' }),
        h('div', { class: 'note' }, 'استورد بيانات دقيقة بدقيقة (M1) لأي رمز من MT5 على اللابتوب — ذهب حسابك (XAUUSDc مثلاً)، عملات، مؤشرات، كريبتو. الملف يحمل السبريد الحقيقي لوسيطك.'),
        h('div', { class: 'row wrap', style: { marginTop: '10px' } },
          h('button', { class: 'btn pri sm', onclick: () => this.importData() }, h('span', { html: ic('upload') }), 'استيراد ملف CSV'),
          h('button', { class: 'btn sm', onclick: () => sheet({ title: 'تصدير البيانات من MT5', body: h('div', { class: 'note', html: HOWTO }) }) }, h('span', { html: ic('info') }), 'كيف أصدّر من MT5؟'))),
      h('div', { class: 'card' }, h('h3', { html: ic('clock') + 'توقيت السيرفر' }),
        h('div', { class: 'field' }, h('label', {}, 'توقيت البيانات المدمجة مقارنة بـ UTC'),
          h('select', { onchange: (e) => { A.state.settings.serverOffset = +e.target.value; A.saveState(); toast('أعد فتح التطبيق لتطبيق التوقيت الجديد'); } },
            [-5, -4, 0, 1, 2, 3].map((o) => h('option', { value: o * 60, selected: A.state.settings.serverOffset === o * 60 }, (o >= 0 ? 'GMT+' : 'GMT') + o + (o === 0 ? ' (Exness)' : o === 2 ? ' (أغلب الوسطاء شتاءً)' : o === 3 ? ' (أغلب الوسطاء صيفاً)' : ''))))),
        h('div', { class: 'note', style: { marginTop: '6px' } }, 'البيانات المدمجة تُحدَّث أسبوعياً مع كل إصدار جديد للتطبيق. البيانات المستوردة تُستخدم بتوقيت سيرفر وسيطك كما هي.')));
  }
  async importData(given) {
    const A = this.app;
    const file = given || await pickFile('.csv,.txt,text/csv,text/plain,*/*');
    if (!file) return;
    const guess = (file.name.match(/^([A-Za-z0-9._#]+?)(?:_M1|_\d|\.csv|\.txt)/) || [])[1] || 'XAUUSD';
    const nameInp = h('input', { type: 'text', value: guess.toUpperCase() });
    const s = sheet({
      title: 'استيراد بيانات', body: h('div', { class: 'col' }, h('div', { class: 'note' }, `الملف: ${file.name} (${((file.size || 0) / 1048576).toFixed(1)} MB)`), h('div', { class: 'field' }, h('label', {}, 'اسم الرمز'), nameInp),
        h('div', { class: 'callout gold' }, 'إذا استوردت باسم رمز موجود (مثل XAUUSD) ستحل بياناتك محل البيانات المدمجة لهذا الرمز.')),
      footer: [h('button', { class: 'btn pri', style: { flex: 1 }, onclick: async () => {
        const name = nameInp.value.trim().toUpperCase();
        if (!name) return;
        if (A.account.positions.some((p) => p.symbol === name) || A.account.orders.some((o) => o.symbol === name)) { toast('أغلق صفقات ' + name + ' أولاً'); return; }
        s.close();
        toast('جارِ قراءة الملف...', 60000);
        try {
          const text = await readText(file);
          const meta = await importSymbol(name, text);
          A.dropSeries(name); A.market.remove(name);
          A._syms = null; await A.symbols();
          if (!A.watch.includes(name)) A.watch.push(name);
          await A.ensureFeed(name);
          A.saveSession();
          toast(`تم استيراد ${meta.count.toLocaleString('en-US')} شمعة ${meta.hasSpread ? 'مع السبريد' : ''} ✓`, 3500);
          this.render();
        } catch (e) { toast('فشل الاستيراد: ' + e.message, 5000); }
      } }, 'استيراد'), h('button', { class: 'btn', onclick: () => s.close() }, 'إلغاء')],
    });
  }
}
const HOWTO = `<ol style="padding-inline-start:18px;line-height:2">
<li>في MT5 على اللابتوب افتح <b>View ← Symbols</b> (أو Ctrl+U).</li>
<li>اختر تبويب <b>Bars</b> ثم الرمز (مثل XAUUSD أو XAUUSDc) والفريم <b>M1</b>.</li>
<li>حدد التاريخ من <b>2025.01.01</b> إلى اليوم واضغط <b>Request</b>.</li>
<li>اضغط <b>Export Bars</b> واحفظ ملف CSV.</li>
<li>انقل الملف إلى الهاتف ثم من هنا اضغط <b>استيراد ملف CSV</b>، أو شاركه مباشرة إلى التطبيق من تيليجرام أو مدير الملفات.</li>
</ol>`;

// ------------------------------------------------------------------ journal
export class JournalPage extends Page {
  constructor(app) { super(app, 'السجل (Journal)', false); }
  render() {
    const A = this.app, b = this.body;
    b.innerHTML = '';
    const top = h('div', { class: 'row', style: { padding: '10px 12px' } },
      h('button', { class: 'btn sm', onclick: () => download('journal.txt', A.journal.map((j) => `${tstr(j.t)}\t${j.msg}`).join('\n')) }, h('span', { html: ic('download') }), 'تصدير'),
      h('button', { class: 'btn sm ghost', onclick: async () => { if (await confirmBox('مسح السجل؟', 'مسح', true)) { A.journal.length = 0; A.saveSession(); this.render(); } } }, 'مسح'));
    b.append(top);
    if (!A.journal.length) { b.append(h('div', { class: 'empty-l' }, 'السجل فارغ')); return; }
    const box = h('div', { style: { padding: '0 10px' } });
    for (const j of A.journal.slice(-600).reverse()) box.append(h('div', { class: 'jline ' + (j.kind || '') }, h('span', { class: 'tm' }, tstr(j.t)), j.msg));
    b.append(box);
  }
}

// ------------------------------------------------------------------ symbols list (specifications)
export class SymbolsPage extends Page {
  constructor(app) { super(app, 'مواصفات الرموز', false); }
  render() {
    const A = this.app, b = this.body;
    b.innerHTML = '';
    for (const s of A.watch) {
      const spec = A.spec(s);
      b.append(h('button', { class: 'mitem', onclick: () => A.openPage(new SpecPage(A, s)) }, h('span', { class: 'mi', html: ic('spec') }), h('div', { class: 't' }, h('b', { class: 'ltr' }, s), h('small', {}, spec.description + ' · سبريد ' + spec.spread)), h('span', { class: 'chev', html: ic('chev') })));
    }
  }
}

export class AboutPage extends Page {
  constructor(app) { super(app, 'حول التطبيق'); }
  render() {
    const v = (window.RL && window.RL.version && window.RL.version()) || window.RL_BUILD || 'dev';
    this.body.innerHTML = '';
    this.body.append(h('div', { class: 'setup-hero', html: LOGO + '<h2>محطة التداول</h2>' }),
      h('div', { class: 'card' }, h('h3', { html: ic('info') + 'محطة التداول' }),
        h('div', { class: 'note' }, `محطة تداول تدريبية تعمل بدون إنترنت: قائمة أسعار، رسوم بيانية بكل مؤشرات MT5، تداول يدوي بقواعد MT5 (Hedging/Netting، أوامر معلقة، SL/TP، الهامش و Stop Out)، وإعادة تشغيل السوق من البيانات التاريخية الحقيقية، مع مترجم MQL5 ومختبر استراتيجيات. الإصدار ${v}`)),
      h('div', { class: 'card' }, h('h3', { html: ic('shield') + 'تنبيه' }), h('div', { class: 'note' }, 'هذا حساب تدريبي بأموال افتراضية على بيانات تاريخية. النتائج هنا لا تضمن نتائج التداول الحقيقي.')));
  }
}

// ------------------------------------------------------------------ backup / restore (account, replay time, settings, library)
export class BackupPage extends Page {
  constructor(app) { super(app, 'نسخة احتياطية'); }
  render() {
    const A = this.app, b = this.body;
    b.innerHTML = '';
    b.append(h('div', { class: 'callout gold' }, 'قبل تثبيت إصدار جديد من التطبيق احفظ نسخة احتياطية، ثم بعد التثبيت استعدها: يرجع حسابك التدريبي وصفقاتك وسجلك ووقت السوق وروبوتاتك ومؤشراتك كما كانت.'),
      h('div', { class: 'card' }, h('h3', { html: ic('download') + 'حفظ نسخة' }),
        h('div', { class: 'note', html: `الرصيد <bdi dir="ltr">${money(A.account.balance)} ${A.account.ccy}</bdi> · ${A.account.positions.length} صفقة مفتوحة · ${A.account.closedPositions().length} صفقة مغلقة · ${A.files.length} ملف في المكتبة` }),
        h('button', { class: 'btn pri', style: { marginTop: '10px', width: '100%' }, onclick: () => this.save() }, h('span', { html: ic('download') }), 'حفظ في مجلد التنزيلات')),
      h('div', { class: 'card' }, h('h3', { html: ic('upload') + 'استعادة نسخة' }),
        h('div', { class: 'note' }, 'اختر ملف النسخة الاحتياطية (TradeTerminal-backup-....json) من مجلد Download/TradeTerminal. سيُستبدل الحساب الحالي.'),
        h('button', { class: 'btn', style: { marginTop: '10px', width: '100%' }, onclick: () => this.restore() }, h('span', { html: ic('upload') }), 'استعادة من ملف')));
  }
  save() {
    const A = this.app;
    A.saveSession();
    const data = { kind: 'trade-terminal-backup', v: 1, at: Date.now(), session: A.session, state: A.state, files: A.files.map((f) => ({ name: f.name, source: f.source, kind: f.kind })) };
    const d = new Date();
    const p = (x) => String(x).padStart(2, '0');
    download(`TradeTerminal-backup-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`, JSON.stringify(data), 'application/json');
  }
  async restore() {
    const A = this.app;
    const file = await pickFile('.json,application/json,*/*');
    if (!file) return;
    let data;
    try { data = JSON.parse(await readText(file)); } catch (e) { toast('الملف غير صالح'); return; }
    if (!data || data.kind !== 'trade-terminal-backup' || !data.session) { toast('هذا ليس ملف نسخة احتياطية لمحطة التداول'); return; }
    const acc = data.session.account || {};
    if (!(await confirmBox(`استعادة النسخة؟ الرصيد ${money(acc.balance)} · ${(acc.positions || []).length} صفقة مفتوحة · ${(data.files || []).length} ملف. سيُستبدل الحساب الحالي.`, 'استعادة', true))) return;
    const { kv } = await import('../../core/store.js');
    A.market.playing = false;
    await kv.set('term.session', data.session);
    if (data.state) await kv.set('state', data.state);
    for (const f of data.files || []) if (!A.files.some((x) => x.name === f.name && x.source === f.source)) await A.createFile(f.name, f.source, f.kind);
    A.saveSession = () => {}; A.saveState = () => {}; A.saveSoon = () => {};
    clearTimeout(A._st); clearTimeout(A._ss);
    toast('تمت الاستعادة — إعادة التشغيل...', 2000);
    setTimeout(() => location.reload(), 700);
  }
}
