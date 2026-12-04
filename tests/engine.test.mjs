// Strategy tester end-to-end on the bundled gold history: samples, events, history API, custom indicators, models, speed.
import { backtest } from './data-helper.mjs';
import { check } from './helpers.mjs';
import { compileMql } from '../www/js/mql/compiler.js';
import { SAMPLES } from '../www/js/core/samples.js';
import { makeResolver } from '../www/js/core/compile.js';
import { createTester } from '../www/js/engine/tester.js';
import { makeBase } from '../www/js/engine/tester.js';
import { loadGold, D } from './data-helper.mjs';

const resolve = makeResolver([]);
const comp = (name, src) => compileMql(src, { name, resolveInclude: resolve });
const indLib = new Map(SAMPLES.filter((s) => s.kind === 'ind').map((s) => [s.name.replace(/\.mq5$/, ''), comp(s.name, s.source)]));

// --- every sample EA in every model
for (const s of SAMPLES.filter((x) => x.kind === 'ea')) {
  for (const model of ['every', 'ohlc', 'open']) {
    const T = backtest(s.source, { model, period: 15, from: '2025-02-03', to: '2025-03-01', loadIndicator: (n) => indLib.get(n) || null });
    check(`${s.name} [${model}] runs (${T.report.totalTrades} trades, net ${T.report.netProfit.toFixed(2)}, ${T.elapsed}ms)`, !T.error && !T.initFailed && T.report.totalTrades > 0, T.error || T.journal.slice(-3));
  }
}

// --- custom indicator through iCustom == built-in iMA (incl. the forming bar)
const mySma = comp('MySMA.mq5', `
#property indicator_chart_window
#property indicator_buffers 1
#property indicator_plots 1
input int Period=20;
double Buf[];
int OnInit(){ SetIndexBuffer(0,Buf,INDICATOR_DATA); return INIT_SUCCEEDED; }
int OnCalculate(const int rates_total,const int prev_calculated,const datetime &time[],const double &open[],const double &high[],const double &low[],const double &close[],const long &tick_volume[],const long &volume[],const int &spread[]){
  if(rates_total<Period) return 0;
  int start = prev_calculated>0 ? prev_calculated-1 : Period-1;
  for(int i=start;i<rates_total;i++){ double s=0; for(int k=0;k<Period;k++) s+=close[i-k]; Buf[i]=s/Period; }
  return rates_total;
}`);
check('custom indicator compiles', mySma.ok, mySma.errors);
{ // an indicator crashing with a runtime error stops itself, not the expert (as in MT5)
  const bad = comp('Bad.mq5', `#property indicator_chart_window
#property indicator_buffers 1
#property indicator_plots 1
double B[];
int OnInit(){ SetIndexBuffer(0,B); return 0; }
int OnCalculate(const int rt,const int pc,const int b,const double &p[]){ int z=0; if(rt>50) B[rt-1]=1/z; return rt; }`);
  const T = backtest(`int h; int fails=0, ticks=0;
int OnInit(){ h=iCustom(_Symbol,PERIOD_M1,"Bad"); return 0; }
void OnTick(){ ticks++; double a[1]; if(CopyBuffer(h,0,0,1,a)<0) fails++; }
void OnDeinit(const int r){ PrintFormat("BAD %d %d %d", ticks, fails, GetLastError()); }`, { to: '2025-01-10', loadIndicator: (n) => (n === 'Bad' ? bad : null) });
  const j = T.journal.find((x) => /critical runtime error in indicator 'Bad'/.test(x.msg));
  const r = T.journal.find((x) => x.msg.startsWith('BAD'));
  check("indicator error reported with the indicator's own line ('Bad.mq5' line 6)", j && /zero divide in 'Bad.mq5' \(6,/.test(j.msg), j);
  check('expert keeps running and CopyBuffer returns -1 (error 4806)', !T.error && r && +r.msg.split(' ')[1] > 1000 && +r.msg.split(' ')[2] > 1000 && r.msg.endsWith(' 4806'), r);
}
const T1 = backtest(`
int hc, hb; int cnt=0; double md=0;
int OnInit(){ hc=iCustom(_Symbol,PERIOD_H1,"MySMA",20); hb=iMA(_Symbol,PERIOD_H1,20,0,MODE_SMA,PRICE_CLOSE); return hc==INVALID_HANDLE?INIT_FAILED:INIT_SUCCEEDED; }
void OnTick(){ double a[2],b[2]; if(CopyBuffer(hc,0,0,2,a)==2 && CopyBuffer(hb,0,0,2,b)==2){ cnt++; md=MathMax(md,MathMax(MathAbs(a[0]-b[0]),MathAbs(a[1]-b[1]))); } }
void OnDeinit(const int r){ PrintFormat("CMP %d %.12f", cnt, md); }`, { model: 'ohlc', loadIndicator: (n) => (n === 'MySMA' ? mySma : null) });
const cmp = T1.journal.find((j) => j.msg.startsWith('CMP'));
const [, n1, d1] = cmp ? cmp.msg.split(' ') : [0, 0, 1];
check(`iCustom(MySMA) equals iMA SMA on ${n1} ticks incl. forming bar (max diff ${d1})`, +n1 > 100000 && +d1 < 1e-9, cmp);

// --- events, history API, OnTester, ExpertRemove
const T2 = backtest(`
#include <Trade\\Trade.mqh>
CTrade trade; int nDealAdd=0, nTrade=0; bool done=false, opened=false;
void OnTradeTransaction(const MqlTradeTransaction &t,const MqlTradeRequest &r,const MqlTradeResult &res){ if(t.type==TRADE_TRANSACTION_DEAL_ADD) nDealAdd++; }
void OnTrade(){ nTrade++; }
void OnTick(){
  if(done) return;
  if(!opened){ double a=SymbolInfoDouble(_Symbol,SYMBOL_ASK); trade.Buy(0.1,_Symbol,a,a-5,a+5); opened=true; return; }
  if(HistoryDealsTotal()!=0) Print("BUG: history visible without HistorySelect");
  if(PositionsTotal()==0){
    HistorySelect(0,TimeCurrent());
    int n=HistoryDealsTotal(); ulong tk=HistoryDealGetTicket(n-1);
    PrintFormat("HIST %d %d %d %.2f %s", n, (int)HistoryDealGetInteger(tk,DEAL_ENTRY), (int)HistoryDealGetInteger(tk,DEAL_REASON), HistoryDealGetDouble(tk,DEAL_PROFIT), HistoryDealGetString(tk,DEAL_SYMBOL));
    PrintFormat("EVT %d %d", nDealAdd, nTrade);
    done=true; ExpertRemove();
  }
}
double OnTester(){ return 123.5; }`, { model: 'every' });
const hist = T2.journal.find((j) => j.msg.startsWith('HIST'));
const evt = T2.journal.find((j) => j.msg.startsWith('EVT'));
check('history: 3 deals (balance, in, out), last is OUT by SL/TP, symbol XAUUSD', hist && /^HIST 3 1 [45] -?\d+\.\d\d XAUUSD$/.test(hist.msg), hist);
check('OnTradeTransaction DEAL_ADD x2 and OnTrade delivered', evt && evt.msg === 'EVT 2 4' || (evt && +evt.msg.split(' ')[1] === 2 && +evt.msg.split(' ')[2] >= 2), evt);
check('ExpertRemove stops the test early', T2.journal.some((j) => /ExpertRemove/.test(j.msg)) && T2.report.totalTrades === 1);
check('HistoryDealsTotal() is 0 until HistorySelect() (MT5 rule)', !T2.journal.some((j) => /BUG/.test(j.msg)));
check('OnTester value in report', T2.report.onTester === 123.5, T2.report.onTester);

// --- visual (step-by-step) run gives exactly the same result as a normal run
{
  const src = SAMPLES.find((s) => s.name === 'Session_Breakout_EA.mq5').source;
  const c = comp('S.mq5', src);
  const { bars } = loadGold();
  const cfg = { program: c, base: makeBase(bars, 0, D('2025-03-01')), period: 15, from: D('2025-02-03'), to: D('2025-03-01'), model: 'ohlc', spread: 20, inputs: {} };
  const A = createTester(cfg); while (!A.done) A.step(5000);
  const B = createTester({ ...cfg, visual: true }); while (!B.done) B.step(1 + (B.bars % 7));
  check(`visual stepping == normal run (${A.report.totalTrades} trades, ${A.report.netProfit.toFixed(2)})`, A.report.netProfit === B.report.netProfit && A.broker.deals.length === B.broker.deals.length && A.report.totalTrades > 0);
}

// --- model sanity and speed
{
  const src = SAMPLES.find((s) => s.name === 'MA_Cross_EA.mq5').source;
  const r = {};
  for (const model of ['every', 'ohlc', 'open']) r[model] = backtest(src, { model, period: 15, from: '2025-01-02', to: '2025-07-01' });
  check(`6 months MA cross: every tick ${r.every.elapsed}ms (${r.every.ticks} ticks), OHLC ${r.ohlc.elapsed}ms, open ${r.open.elapsed}ms`, r.every.elapsed < 15000 && r.ohlc.elapsed < 5000);
  check('every-tick generates more ticks than OHLC', r.every.ticks > r.ohlc.ticks * 2);
  check('bar-open EA trades the same signals in all models (trade count within 5%)', Math.abs(r.every.report.totalTrades - r.ohlc.report.totalTrades) <= Math.max(2, r.ohlc.report.totalTrades * 0.05), [r.every.report.totalTrades, r.ohlc.report.totalTrades]);
}
