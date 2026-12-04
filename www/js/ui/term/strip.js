// Replay control strip (always visible above the tab bar): play/pause, speed, step, time travel
import { h, sheet, toast, menu } from '../dom.js';
import { ic } from '../icons.js';
import { SPEEDS } from '../../term/replay.js';
import { tstr, DAYS_AR, p2 } from '../../term/fmt.js';
import { TF_MINUTES } from '../../mql/constants.js';

export const speedLabel = (s) => (s >= 3600 ? `x${s / 3600}h` : s >= 60 ? `x${s}` : `x${s}`);
const SPEED_AR = { 1: 'الوقت الحقيقي', 2: 'ضعفان', 5: '5 أضعاف', 10: '10 أضعاف', 30: '30 ضعفاً', 60: 'دقيقة في الثانية', 180: '3 دقائق في الثانية', 600: '10 دقائق في الثانية', 1800: 'نصف ساعة في الثانية', 3600: 'ساعة في الثانية' };

export class ReplayStrip {
  constructor(app) {
    this.app = app;
    this.playBtn = h('button', { class: 'rb play', title: 'تشغيل / إيقاف', onclick: () => this.toggle() });
    this.spdBtn = h('button', { class: 'rb spd', onclick: () => this.pickSpeed() });
    this.stepBtn = h('button', { class: 'rb', title: 'شمعة واحدة للأمام', html: ic('next'), onclick: () => this.step() });
    this.dot = h('span', { class: 'st-dot' });
    this.clockTxt = h('span');
    this.dayTxt = h('small');
    this.clock = h('div', { class: 'clock', onclick: () => this.timeSheet() }, this.dot, this.clockTxt, this.dayTxt);
    this.el = h('div', { id: 'replay' }, this.playBtn, this.spdBtn, this.stepBtn, this.clock, h('button', { class: 'rb', title: 'الانتقال في الزمن', html: ic('calendar'), onclick: () => this.timeSheet() }));
    this.render();
  }
  render() {
    const M = this.app.market;
    this.playBtn.innerHTML = ic(M.playing ? 'pause' : 'play');
    this.playBtn.classList.toggle('on', M.playing);
    this.spdBtn.textContent = speedLabel(M.speed);
    this.frame(0, true);
    const cv = this.app.tabs && this.app.tabs.c;
    if (cv && cv.replayUi) cv.replayUi(0);
  }
  frame(ts, force) {
    if (!force && ts - (this._t || 0) < 150) return;
    this._t = ts;
    const M = this.app.market;
    const sec = Math.floor(M.clock / 1000);
    const txt = tstr(sec);
    if (txt !== this._last) { this.clockTxt.textContent = txt; this._last = txt; this.dayTxt.textContent = DAYS_AR[new Date(sec * 1000).getUTCDay()]; }
    const f = M.feed(this.app.T.chart.symbol);
    const live = M.playing && f && !f.q.closed;
    this.dot.className = 'st-dot' + (live ? ' live' : '');
  }
  toggle() {
    const A = this.app;
    const f = A.market.feed(A.T.chart.symbol);
    if (!A.market.playing && f && f.q.ended) { toast('وصلت لنهاية البيانات التاريخية'); return; }
    A.setPlaying(!A.market.playing);
  }
  async pickSpeed() {
    const M = this.app.market;
    const v = await menu('سرعة إعادة التشغيل', SPEEDS.map((s) => ({ label: speedLabel(s) + (s === M.speed ? '  ✓' : ''), sub: SPEED_AR[s], value: s, icon: ic('ffwd') })));
    if (v) { M.speed = v; this.render(); this.app.saveSoon(); }
  }
  step() {
    const A = this.app, M = A.market;
    const tf = A.T.chart.tf;
    const sec = (TF_MINUTES[tf] || 1) * 60;
    M.stepBar(A.T.chart.symbol, Math.min(sec, 86400 * 7));
    A.account.afterTicks(M.clock / 1000);
    A._accDirty = true;
    this.frame(0, true);
  }
  timeSheet() {
    const A = this.app, M = A.market;
    const busy = A.account.positions.length || A.account.orders.length;
    const [a, b] = M.range();
    const d = new Date(M.clock);
    const inp = h('input', { type: 'datetime-local', value: `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` });
    const quick = (label, ms) => h('button', { class: 'btn sm', onclick: async () => { s.close(); await A.goTime(M.clock + ms, { simulate: true }); } }, label);
    const s = sheet({
      title: 'الانتقال في الزمن',
      body: h('div', { class: 'col' },
        h('div', { class: 'note' }, 'التقدم للأمام يمرّر كل الشموع على صفقاتك وأوامرك (وقف الخسارة وجني الربح والأوامر المعلقة تُنفَّذ في طريقها).'),
        h('div', { class: 'row wrap' }, quick('+15 دقيقة', 15 * 60000), quick('+1 ساعة', 3600000), quick('+4 ساعات', 4 * 3600000), quick('+1 يوم', 86400000), quick('+1 أسبوع', 7 * 86400000)),
        h('div', { class: 'field', style: { marginTop: '6px' } }, h('label', {}, 'الذهاب إلى تاريخ ووقت (بتوقيت السيرفر)'), inp),
        h('div', { class: 'note' }, `البيانات المتوفرة من ${tstr(a / 1000, false).slice(0, 10)} إلى ${tstr(b / 1000, false).slice(0, 10)}.` + (busy ? ' الرجوع للخلف غير متاح ما دامت عندك صفقات أو أوامر مفتوحة.' : ' الرجوع للخلف يبدأ السوق من التاريخ الجديد مع الإبقاء على رصيدك وسجلك.'))),
      footer: [h('button', { class: 'btn pri', style: { flex: 1 }, onclick: async () => {
        if (!inp.value) return;
        const ms = Date.parse(inp.value + ':00Z');
        if (!isFinite(ms)) return;
        if (ms < a || ms > b) { toast('التاريخ خارج نطاق البيانات'); return; }
        s.close();
        await A.goTime(ms);
      } }, 'اذهب'), h('button', { class: 'btn', onclick: () => s.close() }, 'إغلاق')],
    });
  }
}
