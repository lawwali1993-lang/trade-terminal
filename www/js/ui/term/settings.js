// Settings tab: account card + menu (MT5 Android layout) + training tools (replay, tester, library, data)
import { h } from '../dom.js';
import { ic } from '../icons.js';
import { money, tstr } from '../../term/fmt.js';
import { speedLabel } from './strip.js';
import { AccountPage, ReplayPage, DataPage, JournalPage, SymbolsPage, AboutPage, CashPage, BackupPage } from './pages.js';

export class SettingsView {
  constructor(app) {
    this.app = app;
    this.body = h('div', { class: 'dbody' });
  }
  show() { this.render(); }
  frame(dirty, ts) { if (ts - (this._t || 0) > 1000) { this._t = ts; if (this.balEl) this.balEl.textContent = `${money(this.app.account.balance)} ${this.app.account.ccy} · 1:${this.app.account.opts.leverage}`; } }
  render() {
    const A = this.app, acc = A.account, T = A.T, b = this.body;
    b.innerHTML = '';
    this.balEl = h('span', { class: 'ltr', style: { textAlign: 'right' } }, `${money(acc.balance)} ${acc.ccy} · 1:${acc.opts.leverage}`);
    b.append(h('div', { class: 'acc-card', onclick: () => { A.closeDrawer(); A.openPage(new AccountPage(A)); } },
      h('div', { class: 'av' }, 'ت'),
      h('div', { class: 't' }, h('b', {}, acc.opts.name), h('span', { class: 'ltr', style: { textAlign: 'right' } }, `${acc.opts.login} — Replay-Training`), this.balEl),
      h('span', { class: 'demo-tag' }, 'تدريبي')));
    const item = (icon, title, sub, fn) => h('button', { class: 'mitem', onclick: () => { A.closeDrawer(); setTimeout(fn, 60); } }, h('span', { class: 'mi', html: ic(icon) }), h('div', { class: 't' }, title, sub ? h('small', {}, sub) : null), h('span', { class: 'chev', html: ic('chev') }));
    const swItem = (icon, title, sub, on, fn) => h('label', { class: 'mitem' }, h('span', { class: 'mi', html: ic(icon) }), h('div', { class: 't' }, title, sub ? h('small', {}, sub) : null), h('span', { class: 'switch' }, h('input', { type: 'checkbox', checked: !!on, onchange: (e) => fn(e.target.checked) }), h('span')));
    b.append(
      h('div', { class: 'msec' }, 'التدريب'),
      item('replay', 'إعادة تشغيل السوق', `${tstr(Math.floor(A.market.clock / 1000), false)} · السرعة ${speedLabel(A.market.speed)}`, () => A.openPage(new ReplayPage(A))),
      item('user', 'الحساب التدريبي', 'الرافعة، Stop Out، العمولة، حساب جديد', () => A.openPage(new AccountPage(A))),
      item('money', 'إيداع / سحب', null, () => A.openPage(new CashPage(A))),
      h('div', { class: 'msec' }, 'الاستراتيجيات'),
      item('lab', 'مختبر الاستراتيجيات', 'اختبار روبوتات MQL5 بقواعد MT5 + التحسين', () => A.openLegacy('test')),
      item('lib', 'المكتبة', 'الروبوتات والمؤشرات (MQL5 و Pine) والمحرر', () => A.openLegacy('lib')),
      item('results', 'نتائج آخر اختبار', A.lastResult ? `${A.lastResult.ea} · ${A.lastResult.symbol}` : 'لا توجد نتائج بعد', () => A.openLegacy('res')),
      h('div', { class: 'msec' }, 'البيانات'),
      item('data', 'البيانات التاريخية', 'حقن بيانات MT5 لأي رمز', () => A.openPage(new DataPage(A))),
      item('spec', 'مواصفات الرموز', 'السبريد، السواب، مستوى الإيقاف', () => A.openPage(new SymbolsPage(A))),
      item('journal', 'السجل (Journal)', `${A.journal.length} سطر`, () => A.openPage(new JournalPage(A))),
      item('candles2', 'إعدادات الرسم البياني', 'نوع الرسم، الأحجام، الشبكة، التداول بنقرة واحدة', () => { A.go('c'); A.tabs.c.moreMenu(); }),
      item('download', 'نسخة احتياطية', 'احفظ حسابك قبل تثبيت تحديث، واستعده بعده', () => A.openPage(new BackupPage(A))),
      h('div', { class: 'msec' }, 'عام'),
      swItem('theme', 'الوضع الداكن', null, T.theme === 'dark', (v) => { A.applyTheme(v ? 'dark' : 'light'); }),
      swItem('bell', 'أصوات التداول', null, T.sounds, (v) => { T.sounds = v; A.saveState(); }),
      swItem('zap', 'الاهتزاز', null, T.vibrate, (v) => { T.vibrate = v; A.saveState(); }),
      item('info', 'حول التطبيق', null, () => A.openPage(new AboutPage(A))));
  }
}
