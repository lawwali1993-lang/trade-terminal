// Report statistics recomputed independently from the deal list (MT5 report definitions).
import fs from 'fs';
import path from 'path';
import { backtest } from './data-helper.mjs';
import { check } from './helpers.mjs';

const dir = path.dirname(new URL(import.meta.url).pathname);
const T = backtest(fs.readFileSync(path.join(dir, 'crosscheck/ma_cross.mq5'), 'utf8'), { from: '2025-01-02', to: '2025-07-01', model: 'ohlc', period: 1 });
const r = T.report;
const outs = T.broker.deals.filter((d) => d.type <= 1 && d.entry === 1);
const res = outs.map((d) => d.profit + d.swap + d.commission);
const gp = res.filter((x) => x > 0).reduce((a, b) => a + b, 0), gl = res.filter((x) => x < 0).reduce((a, b) => a + b, 0);
const near = (a, b, e = 0.005) => Math.abs(a - b) <= e;
check(`trades ${r.totalTrades} = closing deals ${outs.length}`, r.totalTrades === outs.length);
check(`gross profit ${r.grossProfit.toFixed(2)}`, near(r.grossProfit, gp));
check(`gross loss ${r.grossLoss.toFixed(2)}`, near(r.grossLoss, gl));
check(`net profit ${r.netProfit.toFixed(2)} = final balance - deposit`, near(r.netProfit, gp + gl) && near(r.netProfit, T.broker.balance - 10000));
check(`profit factor ${r.profitFactor.toFixed(4)}`, near(r.profitFactor, gp / -gl, 1e-9));
check(`expected payoff ${r.expectedPayoff.toFixed(4)}`, near(r.expectedPayoff, (gp + gl) / outs.length, 1e-9));
check('profit trades count', r.profitTrades === res.filter((x) => x > 0).length && r.lossTrades === res.filter((x) => x < 0).length);
// consecutive wins / losses
let cw = 0, cl = 0, mw = 0, ml = 0;
for (const x of res) { if (x > 0) { cw++; cl = 0; } else if (x < 0) { cl++; cw = 0; } mw = Math.max(mw, cw); ml = Math.max(ml, cl); }
check(`max consecutive wins ${r.maxConsWins} / losses ${r.maxConsLosses}`, r.maxConsWins === mw && r.maxConsLosses === ml);
// balance drawdown maximal (peak-to-trough of the balance line)
let bal = 10000, peak = 10000, mdd = 0, mddPct = 0;
for (const x of res) { bal += x; if (bal > peak) peak = bal; const dd = peak - bal; if (dd > mdd) mdd = dd; if (peak > 0 && dd / peak * 100 > mddPct) mddPct = dd / peak * 100; }
check(`balance DD maximal ${r.balanceDDMax.toFixed(2)}`, near(r.balanceDDMax, mdd, 0.01), [r.balanceDDMax, mdd]);
check(`balance DD relative ${r.balanceDDRelPct.toFixed(2)}%`, near(r.balanceDDRelPct, mddPct, 0.01), [r.balanceDDRelPct, mddPct]);
check('equity DD >= balance DD', r.equityDDMax >= r.balanceDDMax - 1e-9);
check(`recovery factor ${r.recoveryFactor.toFixed(4)} = net / equity DD`, near(r.recoveryFactor, r.netProfit / r.equityDDMax, 1e-6));
check('long + short = total', r.longTrades + r.shortTrades === r.totalTrades);
const months = Object.values(r.byMonth || {}).length || (r.monthly || []).length;
check('monthly breakdown present', months >= 6, months);
