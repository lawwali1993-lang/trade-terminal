// Results: MT5-style report, graphs, trades, journal, optimization passes
import { h, toast, menu, download, fmtTs, fmtDur } from './dom.js';
import { ic } from './icons.js';
import { CRITERIA, scoreOf } from './tester-view.js';
import { tfShort } from '../mql/constants.js';

const f2 = (v) => (isFinite(v) ? (+v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v === Infinity ? '∞' : '—');
const pct = (v) => (isFinite(v) ? v.toFixed(2) + '%' : '—');
const DOW = ['أحد', 'إثنين', 'ثلاثاء', 'أربعاء', 'خميس', 'جمعة', 'سبت'];
const MON = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const TN = ['buy', 'sell', 'buy limit', 'sell limit', 'buy stop', 'sell stop', 'buy stop limit', 'sell stop limit', 'close by'];

export class ResultsView {
  constructor(app) {
    this.app = app;
    this.tab = 'sum';
    this.el = h('section', { class: 'view hidden', id: 'v-res' });
    this.seg = h('div', { class: 'seg', style: { margin: '0 14px 0', flexShrink: 0 } });
    this.body = h('div', { class: 'vbody' });
    this.title = h('div', { class: 'sub' }, '');
    this.el.append(h('header', { class: 'vhead' }, h('div', { style: { flex: 1, minWidth: 0 } }, h('h1', {}, 'النتائج'), this.title),
      h('button', { class: 'ib', html: ic('chart'), title: 'على الشارت', onclick: () => this.app.showResultOnChart() }),
      h('button', { class: 'ib', html: ic('download'), title: 'تصدير', onclick: () => this.export() })),
    h('div', { style: { padding: '10px 0 0' } }, this.seg), this.body);
  }
  show() { this.render(); }
  showOpt() { this.tab = 'opt'; this.render(); }
  render() {
    const R = this.app.lastResult;
    const tabs = [['sum', 'ملخص'], ['graph', 'الرسم'], ['deals', 'الصفقات'], ['log', 'السجل']];
    if (this.app.optimization) tabs.push(['opt', 'التحسين']);
    this.seg.innerHTML = '';
    for (const [k, l] of tabs) this.seg.append(h('button', { class: this.tab === k ? 'on' : '', onclick: () => { this.tab = k; this.render(); } }, l));
    this.body.innerHTML = '';
    if (this.lastTab !== this.tab) { this.body.scrollTop = 0; this.lastTab = this.tab; }
    if (this.tab === 'opt') return this.renderOpt();
    if (!R) {
      this.body.append(h('div', { class: 'empty' }, h('div', { html: ic('results') }), h('div', {}, 'لا توجد نتائج بعد'), h('div', { class: 'note', style: { marginTop: '6px' } }, 'شغّل اختباراً من المختبر لتظهر النتائج هنا'), h('div', { style: { marginTop: '14px' } }, h('button', { class: 'btn pri', onclick: () => this.app.go('test') }, 'إلى المختبر'))));
      this.title.textContent = '';
      return;
    }
    this.title.textContent = `${R.ea} · ${R.symbol} ${tfShort(R.period)} · ${R.from} → ${R.to}`;
    if (this.tab === 'sum') this.renderSummary(R);
    else if (this.tab === 'graph') this.renderGraphs(R);
    else if (this.tab === 'deals') this.renderDeals(R);
    else if (this.tab === 'log') this.renderLog(R);
  }

  renderSummary(R) {
    const r = R.result.report;
    const b = this.body;
    const err = R.result.error;
    if (err) b.append(h('div', { class: 'callout red', style: { marginBottom: '12px' } }, h('b', {}, R.result.initFailed ? 'فشل التهيئة: ' : 'خطأ أثناء التشغيل: '), err.msg, err.line ? ` — ${err.file ? err.file.split('\\').pop() + ' ' : ''}سطر ${err.line}:${err.col}` : '', err.line ? h('div', { style: { marginTop: '8px' } }, h('button', { class: 'btn sm red', onclick: () => this.app.openEditorAt(R.fileId, err.line, err.col) }, 'عرض في الكود')) : null));
    if (!r) return;
    const cur = R.currency || 'USD';
    b.append(h('div', { class: 'hero' },
      h('div', { class: 'lab' }, 'صافي الربح'),
      h('div', { class: 'big ' + (r.netProfit >= 0 ? 'up' : 'dn') }, (r.netProfit >= 0 ? '+' : '') + f2(r.netProfit) + ' ' + cur),
      h('div', { class: 'sub2' }, `${f2(r.deposit)} → ${f2(r.finalBalance)}  (${r.deposit ? (r.netProfit / r.deposit * 100 >= 0 ? '+' : '') + (r.netProfit / r.deposit * 100).toFixed(2) + '%' : ''})`),
      h('div', { class: 'ea' }, `${R.model === 'every' ? 'Every tick' : R.model === 'ohlc' ? '1 minute OHLC' : 'Open prices only'} · ${R.ticks.toLocaleString()} ticks · ${((R.result.elapsed || 0) / 1000).toFixed(1)}s`)));
    const win = r.profitTradesPct;
    const kpi = (label, val, cls, barPct, barColor) => h('div', { class: 'kpi' }, h('small', {}, label), h('b', { class: cls || '' }, val), barPct !== undefined ? h('div', { class: 'bar' }, h('div', { style: { width: Math.max(0, Math.min(100, barPct)) + '%', background: barColor } })) : null);
    b.append(h('div', { class: 'kpis' },
      kpi('معامل الربح', isFinite(r.profitFactor) ? r.profitFactor.toFixed(2) : '∞', r.profitFactor >= 1 ? 'up' : 'dn', Math.min(100, (isFinite(r.profitFactor) ? r.profitFactor : 3) / 3 * 100), 'var(--gold)'),
      kpi('نسبة الربح', win.toFixed(1) + '%', '', win, 'var(--green)'),
      kpi('أقصى سحب (إكويتي)', pct(r.equityDDRelPct), 'dn', r.equityDDRelPct, 'var(--red)'),
      kpi('عدد الصفقات', String(r.totalTrades)),
      kpi('العائد المتوقع', f2(r.expectedPayoff), r.expectedPayoff >= 0 ? 'up' : 'dn'),
      kpi('معامل الاسترداد', f2(r.recoveryFactor)),
      kpi('أقصى صفقات مفتوحة', String(r.maxPositions || 0)),
      kpi('أقصى لوت مفتوح', (r.maxLots || 0).toFixed(2))));
    if (r.stopOuts) b.append(h('div', { class: 'callout red', style: { marginTop: '12px' } }, `⚠ حدث Stop Out ${r.stopOuts} مرة — الحساب وصل لمستوى الإغلاق القسري.`));
    const curve = R.result.curve || [];
    if (curve.length > 1) {
      const cv = h('canvas', { class: 'graph', style: { height: '170px', marginTop: '12px' } });
      b.append(cv);
      requestAnimationFrame(() => drawCurve(cv, curve, r.deposit, { load: false }));
    }
    const table = (title, rows) => {
      const t = h('table', { class: 'rep' });
      for (const [k, v, cls] of rows) t.append(h('tr', {}, h('td', {}, k), h('td', { class: cls || '' }, v)));
      return h('div', { class: 'card' }, h('h3', {}, title), t);
    };
    b.append(h('div', { style: { height: '4px' } }));
    b.append(table('النتائج', [
      ['الإيداع الأولي', f2(r.deposit)], ['صافي الربح الكلي', f2(r.netProfit), r.netProfit >= 0 ? 'up' : 'dn'], ['إجمالي الربح', f2(r.grossProfit), 'up'], ['إجمالي الخسارة', f2(r.grossLoss), 'dn'],
      ['معامل الربح (Profit Factor)', isFinite(r.profitFactor) ? r.profitFactor.toFixed(2) : '∞'], ['العائد المتوقع (Expected Payoff)', f2(r.expectedPayoff)], ['معامل الاسترداد (Recovery)', f2(r.recoveryFactor)], ['نسبة شارب (Sharpe)', r.sharpe.toFixed(2)],
      ['Z-Score', r.zScore.toFixed(2)], ['AHPR', r.ahpr.toFixed(4)], ['GHPR', r.ghpr.toFixed(4)], ['LR Correlation', r.lrCorrelation.toFixed(2)], ['LR Standard Error', f2(r.lrStdError)],
      ['نتيجة OnTester', String(r.onTester ?? 0)], ['العمولات', f2(r.commission)], ['السواب', f2(r.swap)], ['الرصيد النهائي', f2(r.finalBalance)],
    ]));
    b.append(table('الانخفاض (Drawdown)', [
      ['انخفاض الرصيد المطلق', f2(r.balanceDDAbs)], ['انخفاض الرصيد الأقصى', `${f2(r.balanceDDMax)} (${pct(r.balanceDDMaxPct)})`], ['انخفاض الرصيد النسبي', `${pct(r.balanceDDRelPct)} (${f2(r.balanceDDRelMoney)})`],
      ['انخفاض الإكويتي المطلق', f2(r.equityDDAbs)], ['انخفاض الإكويتي الأقصى', `${f2(r.equityDDMax)} (${pct(r.equityDDMaxPct)})`, 'dn'], ['انخفاض الإكويتي النسبي', `${pct(r.equityDDRelPct)} (${f2(r.equityDDRelMoney)})`, 'dn'],
      ['أدنى مستوى هامش', r.minMarginLevel ? pct(r.minMarginLevel) : '—'], ['أدنى إكويتي', f2(r.equityMin)], ['مرات Stop Out', String(r.stopOuts || 0)], ['مرات Margin Call', String(r.marginCalls || 0)],
    ]));
    b.append(table('الصفقات', [
      ['إجمالي الصفقات', String(r.totalTrades)], ['إجمالي العمليات (Deals)', String(r.totalDeals)],
      ['صفقات البيع (رابحة %)', `${r.shortTrades} (${pct(r.shortWon)})`], ['صفقات الشراء (رابحة %)', `${r.longTrades} (${pct(r.longWon)})`],
      ['الرابحة (% من الكل)', `${r.profitTrades} (${pct(r.profitTradesPct)})`, 'up'], ['الخاسرة (% من الكل)', `${r.lossTrades} (${pct(r.lossTradesPct)})`, 'dn'],
      ['أكبر صفقة رابحة', f2(r.largestProfit), 'up'], ['أكبر صفقة خاسرة', f2(r.largestLoss), 'dn'], ['متوسط الرابحة', f2(r.avgProfit)], ['متوسط الخاسرة', f2(r.avgLoss)],
      ['أقصى انتصارات متتالية ($)', `${r.maxConsWins} (${f2(r.maxConsWinsMoney)})`], ['أقصى خسائر متتالية ($)', `${r.maxConsLosses} (${f2(r.maxConsLossesMoney)})`],
      ['أقصى ربح متتالي (عدد)', `${f2(r.maxConsProfit)} (${r.maxConsProfitN})`], ['أقصى خسارة متتالية (عدد)', `${f2(r.maxConsLoss)} (${r.maxConsLossN})`],
      ['متوسط الانتصارات المتتالية', String(r.avgConsWins)], ['متوسط الخسائر المتتالية', String(r.avgConsLosses)],
      ['أقصى صفقات مفتوحة معاً', String(r.maxPositions || 0)], ['أقصى أوامر معلقة معاً', String(r.maxOrders || 0)],
      ['مدة الاحتفاظ (أقل / متوسط / أكثر)', `${fmtDur(r.holdMin)} / ${fmtDur(r.holdAvg)} / ${fmtDur(r.holdMax)}`],
      ['الشموع / التيكات', `${(r.bars || 0).toLocaleString()} / ${(r.ticks || 0).toLocaleString()}`],
    ]));
    const inp = R.inputs || {};
    const keys = Object.keys(inp);
    if (keys.length) b.append(table('المدخلات المستخدمة', keys.map((k) => [k, String(inp[k])])));
  }

  renderGraphs(R) {
    const r = R.result.report, b = this.body;
    if (!r) return;
    const curve = R.result.curve || [];
    const cv = h('canvas', { class: 'graph', style: { height: '230px' } });
    const load = h('canvas', { class: 'graph', style: { height: '90px', marginTop: '6px' } });
    b.append(h('div', { class: 'card' }, h('h3', {}, 'الرصيد والإكويتي'), h('div', { class: 'note' }, h('span', { class: 'gold' }, '━ الرصيد'), '   ', h('span', { style: { color: 'var(--blue)' } }, '━ الإكويتي'), '   ', h('span', { class: 'dim' }, '┅ الإيداع')), cv, h('div', { class: 'note', style: { marginTop: '8px' } }, 'تحميل الإيداع (الهامش ÷ الإكويتي)'), load));
    const mon = h('canvas', { class: 'graph', style: { height: '150px' } });
    b.append(h('div', { class: 'card' }, h('h3', {}, 'الربح الشهري'), mon));
    const hr = h('canvas', { class: 'graph', style: { height: '120px' } });
    const dw = h('canvas', { class: 'graph', style: { height: '120px' } });
    b.append(h('div', { class: 'card' }, h('h3', {}, 'الدخول حسب الساعة (رابحة/خاسرة)'), hr));
    b.append(h('div', { class: 'card' }, h('h3', {}, 'الدخول حسب أيام الأسبوع'), dw));
    requestAnimationFrame(() => {
      drawCurve(cv, curve, r.deposit, {});
      drawLoad(load, curve);
      drawBars(mon, r.monthly.map(([k, v]) => [MON[(k % 100) - 1].slice(0, 3) + ' ' + String(Math.floor(k / 100)).slice(2), v]), true);
      drawStack(hr, r.byHour.map((x, i) => [String(i), x[0], x[1]]));
      drawStack(dw, r.byDow.map((x, i) => [DOW[i], x[0], x[1]]));
    });
  }

  renderDeals(R) {
    const b = this.body;
    const deals = R.result.deals || [];
    const trades = [];
    for (const d of deals) if ((d.entry === 1 || d.entry === 2 || d.entry === 3) && d.type <= 1) trades.push(d);
    const filters = [['all', 'الكل'], ['win', 'رابحة'], ['loss', 'خاسرة'], ['buy', 'شراء'], ['sell', 'بيع'], ['deals', 'كل العمليات']];
    this.dealF = this.dealF || 'all';
    const chips = h('div', { class: 'chips' });
    for (const [k, l] of filters) chips.append(h('button', { class: 'chip' + (this.dealF === k ? ' on' : ''), onclick: () => { this.dealF = k; this.render(); } }, l));
    b.append(chips);
    const list = h('div', { class: 'card', style: { marginTop: '10px', padding: '4px 12px' } });
    b.append(list);
    let rows;
    if (this.dealF === 'deals') rows = deals.filter((d) => d.type <= 1);
    else rows = trades.filter((d) => { const net = d.profit + d.swap + d.commission; if (this.dealF === 'win') return net > 0; if (this.dealF === 'loss') return net <= 0; if (this.dealF === 'buy') return d.posType === 0; if (this.dealF === 'sell') return d.posType === 1; return true; });
    rows = rows.slice().reverse();
    const dg = (this.app.specOf(R.symbol) || {}).digits || 2;
    const px = (v) => (+v).toFixed(dg);
    let shown = 0;
    const more = () => {
      const end = Math.min(rows.length, shown + 200);
      for (; shown < end; shown++) {
        const d = rows[shown];
        const isTrade = this.dealF !== 'deals';
        const buy = isTrade ? d.posType === 0 : d.type === 0;
        const net = d.profit + d.swap + d.commission;
        const mid = isTrade
          ? h('div', { class: 'mid' }, h('b', {}, `${d.volume} @ ${px(d.openPrice)} → ${px(d.price)}`), h('div', {}, `${fmtTs(d.openTime)} → ${fmtTs(d.time).slice(11)} · #${d.positionId}${d.comment ? ' · ' + d.comment : ''}`))
          : h('div', { class: 'mid' }, h('b', {}, `#${d.ticket} ${TN[d.type]} ${d.volume} @ ${px(d.price)} ${['in', 'out', 'in/out', 'out by'][d.entry]}`), h('div', {}, `${fmtTs(d.time, true)} · order #${d.order}${d.comment ? ' · ' + d.comment : ''}`));
        list.append(h('div', { class: 'deal', onclick: () => this.app.showResultOnChart(isTrade ? d.openTime : d.time) },
          h('div', { class: 'dt ' + (buy ? 'b' : 's') }, buy ? 'BUY' : 'SELL'), mid,
          h('div', { class: 'pl ' + (net > 0 ? 'up' : net < 0 ? 'dn' : 'muted') }, (net > 0 ? '+' : '') + f2(net))));
      }
      if (shown < rows.length) list.append(h('button', { class: 'btn block ghost', onclick: (e) => { e.target.remove(); more(); } }, `عرض المزيد (${rows.length - shown})`));
    };
    if (!rows.length) list.append(h('div', { class: 'empty' }, 'لا توجد صفقات'));
    more();
  }

  renderLog(R) {
    const b = this.body;
    const J = R.result.journal || [];
    const q = h('input', { type: 'search', placeholder: 'بحث في السجل...', oninput: () => fill() });
    const kinds = h('div', { class: 'chips', style: { marginTop: '8px' } });
    this.logK = this.logK || 'all';
    for (const [k, l] of [['all', 'الكل'], ['print', 'Print'], ['trade', 'التداول'], ['error', 'الأخطاء']]) kinds.append(h('button', { class: 'chip' + (this.logK === k ? ' on' : ''), onclick: () => { this.logK = k; this.render(); } }, l));
    const box = h('div', { class: 'card', style: { marginTop: '10px', padding: '6px 10px' } });
    b.append(q, kinds, box, h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn sm', onclick: () => download('journal.log', J.map((j) => fmtTs(j.t, true) + '\t' + j.msg).join('\n')) }, h('span', { html: ic('download') }), 'حفظ السجل')));
    const fill = () => {
      box.innerHTML = '';
      const s = q.value.trim().toLowerCase();
      let n = 0;
      for (const j of J) {
        if (this.logK !== 'all' && !(this.logK === 'error' ? (j.kind === 'error' || j.kind === 'warn') : j.kind === this.logK)) continue;
        if (s && !j.msg.toLowerCase().includes(s)) continue;
        box.append(h('div', { class: 'jline ' + j.kind }, h('span', { class: 'tm' }, fmtTs(j.t, true)), j.msg));
        if (++n >= 1500) { box.append(h('div', { class: 'note' }, '... استخدم البحث لعرض المزيد')); break; }
      }
      if (!n) box.append(h('div', { class: 'empty' }, 'لا توجد رسائل'));
    };
    fill();
  }

  // ---------------------------------------------------------------- optimization
  renderOpt() {
    const O = this.app.optimization;
    const b = this.body;
    if (!O) { b.append(h('div', { class: 'empty' }, 'لا يوجد تحسين')); return; }
    this.optHead = h('div', { class: 'card' });
    this.optTable = h('div', { class: 'scroll-x card', dir: 'ltr', style: { padding: 0, maxHeight: '60vh', overflowY: 'auto' } });
    b.append(this.optHead, this.optTable);
    this.updateOpt(true);
  }
  updateOpt(force) {
    const O = this.app.optimization;
    if (!O || this.tab !== 'opt' || !this.optHead) return;
    const now = Date.now();
    if (!force && now - (this.lastOptDraw || 0) < 400 && O.running) return;
    this.lastOptDraw = now;
    const crit = (CRITERIA.find((c) => c[0] === O.criterion) || [0, ''])[1];
    this.optHead.innerHTML = '';
    this.optHead.append(h('div', { class: 'row' }, h('div', { style: { flex: 1 } }, h('b', {}, O.file), h('div', { class: 'note' }, `المعيار: ${crit} · ${O.done}/${O.total} تمريرة`)),
      O.running ? h('button', { class: 'btn sm red', onclick: () => { O.running = false; this.app.runner.stopOptimization(); } }, 'إيقاف') : null),
      h('div', { class: 'progress', style: { marginTop: '10px' } }, h('div', { style: { width: (O.done / Math.max(1, O.total) * 100).toFixed(1) + '%' } })));
    const rows = O.results.filter((r) => r.report).sort((a, b2) => b2.score - a.score).slice(0, 300);
    const t = h('table', { class: 'opt-table' });
    t.append(h('tr', {}, h('th', {}, '#'), h('th', {}, 'Result'), h('th', {}, 'Profit'), h('th', {}, 'PF'), h('th', {}, 'DD%'), h('th', {}, 'Trades'), ...O.dims.map((d) => h('th', {}, d))));
    rows.forEach((r, i) => {
      const rp = r.report;
      t.append(h('tr', { class: i === 0 ? 'best' : '', onclick: () => this.optRow(r) },
        h('td', {}, String(i + 1)), h('td', {}, isFinite(r.score) ? r.score.toFixed(2) : '—'), h('td', { class: rp.netProfit >= 0 ? 'up' : 'dn' }, f2(rp.netProfit)), h('td', {}, isFinite(rp.profitFactor) ? rp.profitFactor.toFixed(2) : '∞'),
        h('td', {}, rp.equityDDRelPct.toFixed(1)), h('td', {}, String(rp.totalTrades)), ...O.dims.map((d) => h('td', {}, String(r.inputs[d])))));
    });
    this.optTable.innerHTML = '';
    this.optTable.append(t);
    if (!rows.length) this.optTable.append(h('div', { class: 'empty' }, O.running ? 'جارِ التحسين...' : 'لا توجد نتائج'));
  }
  async optRow(r) {
    const v = await menu('التمريرة', [{ label: 'اختبار كامل بهذه القيم', value: 'run', icon: ic('play') }, { label: 'نسخ القيم إلى إعدادات الروبوت', value: 'apply', icon: ic('copy') }]);
    if (!v) return;
    const a = this.app;
    const st = a.state.tester;
    st.inputs[st.fileId] = { ...(st.inputs[st.fileId] || {}), ...r.inputs };
    a.saveState();
    if (v === 'run') { st.opt.enabled = false; a.go('test'); a.views.test.start(); }
    else toast('تم نسخ القيم إلى المختبر');
  }

  export() {
    const R = this.app.lastResult;
    if (!R || !R.result.report) { toast('لا توجد نتائج'); return; }
    menu('تصدير', [{ label: 'تقرير HTML', value: 'html', icon: ic('file') }, { label: 'الصفقات CSV', value: 'csv', icon: ic('list') }]).then((v) => {
      if (v === 'csv') {
        const rows = ['Time;Deal;Order;Type;Entry;Volume;Price;Profit;Swap;Commission;Position;Comment'];
        for (const d of R.result.deals) if (d.type <= 1) rows.push([fmtTs(d.time, true), d.ticket, d.order, TN[d.type], ['in', 'out', 'inout', 'outby'][d.entry], d.volume, d.price, d.profit, d.swap, d.commission, d.positionId, d.comment].join(';'));
        download(R.ea.replace(/\.mq5$/, '') + '_deals.csv', rows.join('\n'), 'text/csv');
      } else if (v === 'html') download(R.ea.replace(/\.mq5$/, '') + '_report.html', reportHtml(R), 'text/html');
    });
  }
}

function reportHtml(R) {
  const r = R.result.report;
  const row = (k, v) => `<tr><td>${k}</td><td>${v}</td></tr>`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${R.ea}</title><style>body{font-family:Tahoma,Arial;background:#fff;color:#111;padding:20px}table{border-collapse:collapse;min-width:520px}td{border-bottom:1px solid #ddd;padding:6px 10px}td:last-child{text-align:right;font-weight:bold}h1{font-size:20px}</style></head><body>
<h1>Strategy Tester Report — ${R.ea}</h1><p>${R.symbol} ${tfShort(R.period)} · ${R.from} – ${R.to} · ${R.model}</p><table>
${row('Initial Deposit', f2(r.deposit))}${row('Total Net Profit', f2(r.netProfit))}${row('Gross Profit', f2(r.grossProfit))}${row('Gross Loss', f2(r.grossLoss))}
${row('Profit Factor', isFinite(r.profitFactor) ? r.profitFactor.toFixed(2) : 'inf')}${row('Expected Payoff', f2(r.expectedPayoff))}${row('Recovery Factor', f2(r.recoveryFactor))}${row('Sharpe Ratio', r.sharpe.toFixed(2))}
${row('Balance Drawdown Maximal', f2(r.balanceDDMax) + ' (' + pct(r.balanceDDMaxPct) + ')')}${row('Equity Drawdown Maximal', f2(r.equityDDMax) + ' (' + pct(r.equityDDMaxPct) + ')')}${row('Equity Drawdown Relative', pct(r.equityDDRelPct) + ' (' + f2(r.equityDDRelMoney) + ')')}
${row('Total Trades', r.totalTrades)}${row('Total Deals', r.totalDeals)}${row('Profit Trades (% of total)', r.profitTrades + ' (' + pct(r.profitTradesPct) + ')')}${row('Loss Trades (% of total)', r.lossTrades + ' (' + pct(r.lossTradesPct) + ')')}
${row('Largest profit trade', f2(r.largestProfit))}${row('Largest loss trade', f2(r.largestLoss))}${row('Average profit trade', f2(r.avgProfit))}${row('Average loss trade', f2(r.avgLoss))}
${row('Maximum consecutive wins ($)', r.maxConsWins + ' (' + f2(r.maxConsWinsMoney) + ')')}${row('Maximum consecutive losses ($)', r.maxConsLosses + ' (' + f2(r.maxConsLossesMoney) + ')')}
</table><p>Generated by Robot Lab (مختبر الروبوتات)</p></body></html>`;
}

// ------------------------------------------------------------------ canvas charts
function setup(cv) {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const W = cv.clientWidth || 320, H = cv.clientHeight || 150;
  cv.width = W * dpr; cv.height = H * dpr;
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#0b0f16'; ctx.fillRect(0, 0, W, H);
  ctx.font = '10px Plex, sans-serif';
  return { ctx, W, H };
}
export function drawCurve(cv, curve, deposit) {
  const { ctx, W, H } = setup(cv);
  if (curve.length < 2) return;
  let lo = deposit, hi = deposit;
  for (const p of curve) { lo = Math.min(lo, p.b, p.lo ?? p.e); hi = Math.max(hi, p.b, p.hi ?? p.e); }
  if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
  const pad = (hi - lo) * 0.06; hi += pad; lo -= pad;
  const L = 6, R = 48, T = 8, B = 18;
  const t0 = curve[0].t, t1 = curve[curve.length - 1].t;
  const x = (t) => L + (W - L - R) * (t - t0) / Math.max(1, t1 - t0);
  const y = (v) => T + (H - T - B) * (hi - v) / (hi - lo);
  ctx.fillStyle = '#6f7a90'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4; ctx.fillText(v.toFixed(0), W - R + 4, y(v)); ctx.strokeStyle = 'rgba(255,255,255,.05)'; ctx.beginPath(); ctx.moveTo(L, y(v)); ctx.lineTo(W - R, y(v)); ctx.stroke(); }
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  for (let k = 0; k <= 3; k++) { const t = t0 + (t1 - t0) * k / 3; ctx.fillText(new Date(t * 1000).toISOString().slice(0, 10), Math.min(W - R - 30, Math.max(30, x(t))), H - 4); }
  ctx.strokeStyle = 'rgba(255,255,255,.18)'; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(L, y(deposit)); ctx.lineTo(W - R, y(deposit)); ctx.stroke(); ctx.setLineDash([]);
  // equity range band
  ctx.fillStyle = 'rgba(77,141,255,.12)';
  ctx.beginPath();
  curve.forEach((p, i) => (i ? ctx.lineTo(x(p.t), y(p.hi ?? p.e)) : ctx.moveTo(x(p.t), y(p.hi ?? p.e))));
  for (let i = curve.length - 1; i >= 0; i--) ctx.lineTo(x(curve[i].t), y(curve[i].lo ?? curve[i].e));
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); curve.forEach((p, i) => (i ? ctx.lineTo(x(p.t), y(p.e)) : ctx.moveTo(x(p.t), y(p.e)))); ctx.strokeStyle = '#4d8dff'; ctx.lineWidth = 1.2; ctx.stroke();
  const g = ctx.createLinearGradient(0, T, 0, H - B); g.addColorStop(0, 'rgba(245,197,66,.25)'); g.addColorStop(1, 'rgba(245,197,66,0)');
  ctx.beginPath(); curve.forEach((p, i) => (i ? ctx.lineTo(x(p.t), y(p.b)) : ctx.moveTo(x(p.t), y(p.b))));
  ctx.strokeStyle = '#f5c542'; ctx.lineWidth = 2; ctx.stroke();
  ctx.lineTo(x(curve[curve.length - 1].t), H - B); ctx.lineTo(x(curve[0].t), H - B); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
}
function drawLoad(cv, curve) {
  const { ctx, W, H } = setup(cv);
  if (curve.length < 2) return;
  let mx = 1; for (const p of curve) mx = Math.max(mx, p.load || 0);
  const t0 = curve[0].t, t1 = curve[curve.length - 1].t;
  ctx.fillStyle = 'rgba(155,123,255,.7)';
  for (const p of curve) { const x = 6 + (W - 54) * (p.t - t0) / Math.max(1, t1 - t0); const hh = (H - 16) * (p.load || 0) / mx; ctx.fillRect(x, H - 8 - hh, 1.5, hh); }
  ctx.fillStyle = '#6f7a90'; ctx.textAlign = 'left'; ctx.fillText('max ' + mx.toFixed(1) + '%', W - 46, 12);
}
function drawBars(cv, data, money) {
  const { ctx, W, H } = setup(cv);
  if (!data.length) { ctx.fillStyle = '#6f7a90'; ctx.textAlign = 'center'; ctx.fillText('لا توجد بيانات', W / 2, H / 2); return; }
  let mx = 1e-9; for (const [, v] of data) mx = Math.max(mx, Math.abs(v));
  const bw = Math.max(4, (W - 20) / data.length);
  const mid = (H - 20) / 2 + 4;
  data.forEach(([lab, v], i) => {
    const x = 10 + i * bw;
    const hh = (H - 28) / 2 * Math.abs(v) / mx;
    ctx.fillStyle = v >= 0 ? '#23d18b' : '#ff5d6c';
    ctx.fillRect(x + 1, v >= 0 ? mid - hh : mid, bw - 2, hh);
    if (data.length <= 14) { ctx.fillStyle = '#6f7a90'; ctx.textAlign = 'center'; ctx.fillText(lab, x + bw / 2, H - 3); }
  });
  void money;
}
function drawStack(cv, data) {
  const { ctx, W, H } = setup(cv);
  let mx = 1; for (const [, a, b] of data) mx = Math.max(mx, a + b);
  const bw = (W - 16) / data.length;
  data.forEach(([lab, a, b], i) => {
    const x = 8 + i * bw;
    const ha = (H - 22) * a / mx, hb = (H - 22) * b / mx;
    ctx.fillStyle = '#23d18b'; ctx.fillRect(x + 1, H - 16 - ha, bw - 2, ha);
    ctx.fillStyle = '#ff5d6c'; ctx.fillRect(x + 1, H - 16 - ha - hb, bw - 2, hb);
    if (data.length <= 12 || i % 3 === 0) { ctx.fillStyle = '#6f7a90'; ctx.textAlign = 'center'; ctx.fillText(lab, x + bw / 2, H - 4); }
  });
}
