// First run / new training account: deposit, currency, leverage, account type, replay start date, speed
import { h, toast } from '../dom.js';
import { ic } from '../icons.js';
import { Page } from './pages.js';
import { LOGO } from './logo.js';
import { SPEEDS } from '../../term/replay.js';
import { speedLabel } from './strip.js';
import { p2 } from '../../term/fmt.js';

export class SetupPage extends Page {
  constructor(app, first) {
    super(app, first ? 'مرحباً' : 'حساب تدريبي جديد');
    this.first = first;
    this.v = { deposit: 10000, currency: 'USD', leverage: 2000, hedging: true, speed: app.market.speed || 60 };
  }
  back() { return false; }
  render() {
    const A = this.app, M = A.market, b = this.body, v = this.v;
    b.innerHTML = '';
    b.append(h('div', { class: 'setup-hero', html: LOGO + `<h2>${this.first ? 'محطة التداول' : 'حساب تدريبي جديد'}</h2><p>${this.first ? 'اختر رصيدك وتاريخ البداية، ثم يبدأ السوق من ذلك اليوم بالأسعار الحقيقية دقيقة بدقيقة.' : 'سيُحذف الحساب الحالي بصفقاته وأوامره وسجله.'}</p>` }));
    const dep = h('input', { type: 'number', value: v.deposit, step: 'any', oninput: (e) => { v.deposit = +e.target.value; } });
    const chips = h('div', { class: 'row wrap', style: { marginTop: '8px' } }, ...[100, 1000, 5000, 10000, 50000, 100000].map((x) => h('button', { class: 'chip' + (x === v.deposit ? ' on' : ''), onclick: () => { v.deposit = x; this.render(); } }, x.toLocaleString('en-US'))));
    const cur = h('div', { class: 'seg' }, h('button', { class: v.currency === 'USD' ? 'on' : '', onclick: () => { v.currency = 'USD'; this.render(); } }, 'USD (قياسي)'), h('button', { class: v.currency === 'USC' ? 'on' : '', onclick: () => { v.currency = 'USC'; this.render(); } }, 'USC (سنت)'));
    const lev = h('div', { class: 'levgrid' }, ...[50, 100, 200, 500, 1000, 2000, 3000].map((x) => h('button', { class: x === v.leverage ? 'on' : '', onclick: () => { v.leverage = x; this.render(); } }, '1:' + x)));
    const typ = h('div', { class: 'seg' }, h('button', { class: v.hedging ? 'on' : '', onclick: () => { v.hedging = true; this.render(); } }, 'Hedging'), h('button', { class: !v.hedging ? 'on' : '', onclick: () => { v.hedging = false; this.render(); } }, 'Netting'));
    const [a, z] = M.range();
    const d = new Date(this.v.start || M.clock);
    const iso = (t) => { const x = new Date(t); return `${x.getUTCFullYear()}-${p2(x.getUTCMonth() + 1)}-${p2(x.getUTCDate())}`; };
    const date = h('input', { type: 'date', value: iso(d), min: isFinite(a) ? iso(a) : '', max: isFinite(z) ? iso(z) : '', onchange: (e) => { v.start = Date.parse(e.target.value + 'T00:00:00Z'); } });
    const spd = h('div', { class: 'spdgrid' }, ...SPEEDS.map((s) => h('button', { class: s === v.speed ? 'on' : '', onclick: () => { v.speed = s; this.render(); } }, speedLabel(s))));
    b.append(
      h('div', { class: 'card' }, h('div', { class: 'field' }, h('label', {}, 'الإيداع الأولي (' + (v.currency === 'USC' ? 'سنت USC' : 'دولار USD') + ')'), dep), chips),
      h('div', { class: 'card' }, h('div', { class: 'field' }, h('label', {}, 'عملة الحساب'), cur), h('div', { class: 'note', style: { marginTop: '6px' } }, v.currency === 'USC' ? 'حساب سنت مثل Exness Cent: الرصيد والأرباح بالسنت (1 دولار = 100 سنت).' : 'حساب قياسي بالدولار.')),
      h('div', { class: 'card' }, h('div', { class: 'field' }, h('label', {}, 'الرافعة المالية'), lev)),
      h('div', { class: 'card' }, h('div', { class: 'field' }, h('label', {}, 'نوع الحساب'), typ), h('div', { class: 'note', style: { marginTop: '6px' } }, 'Hedging: كل صفقة مستقلة ويمكن فتح شراء وبيع معاً (مثل Exness). Netting: مركز واحد لكل رمز.')),
      h('div', { class: 'card' }, h('div', { class: 'field' }, h('label', {}, 'تاريخ بدء السوق'), date), h('div', { class: 'note', style: { marginTop: '6px' } }, `يبدأ السوق من هذا اليوم، وما قبله يظهر على الرسم كتاريخ. البيانات من ${isFinite(a) ? iso(a) : '—'} إلى ${isFinite(z) ? iso(z) : '—'}.`)),
      h('div', { class: 'card' }, h('div', { class: 'field' }, h('label', {}, 'سرعة التشغيل'), spd)),
      h('button', { class: 'btn pri big-btn', style: { marginTop: '14px' }, onclick: () => this.start() }, h('span', { html: ic('play') }), 'ابدأ التدريب'));
    if (!this.first) b.append(h('button', { class: 'btn block', style: { marginTop: '10px' }, onclick: () => A.closePage() }, 'إلغاء'));
    else b.append(h('button', { class: 'btn block', style: { marginTop: '10px' }, onclick: async () => { const { BackupPage } = await import('./pages.js'); new BackupPage(A).restore(); } }, h('span', { html: ic('upload') }), 'لدي نسخة احتياطية — استعادة'));
  }
  start() {
    const A = this.app, M = A.market, v = this.v;
    if (!(v.deposit > 0)) { toast('أدخل مبلغ الإيداع'); return; }
    let ms = v.start || M.clock;
    const [a, z] = M.range();
    if (isFinite(a) && ms < a) ms = a;
    if (isFinite(z) && ms > z - 3600000) ms = z - 86400000;
    // start on the first market minute of that day
    M.playing = false;
    A.account = A.newAccount({ deposit: v.deposit, currency: v.currency, leverage: v.leverage, hedging: v.hedging }, ms);
    A.journal.length = 0;
    A.messages = [];
    A.addMessage('مرحباً بك في محطة التداول', `حساب تدريبي #${A.account.opts.login}: ${v.deposit} ${v.currency}، رافعة 1:${v.leverage}. السوق يبدأ من ${new Date(ms).toISOString().slice(0, 10)} — اضغط ▶ للتشغيل. اضغط مطولاً على الرسم لوضع أمر معلق عند السعر.`, 'info');
    A.log(`training account #${A.account.opts.login} created: ${v.deposit} ${v.currency}, leverage 1:${v.leverage}, ${v.hedging ? 'hedging' : 'netting'}`, 'info');
    M.speed = v.speed;
    M.seek(ms);
    const f = M.feed(A.T.chart.symbol);
    if (f && f.q.closed) { const g = f.gapEnd(M.clock); if (g) M.seek(g); }
    A.account.lastDay = Math.floor(M.clock / 86400000);
    A._accDirty = true;
    A.saveSession();
    A.strip.render();
    A.closePage();
    A.go('c');
    toast('اضغط ▶ لتشغيل السوق', 2600);
  }
}
