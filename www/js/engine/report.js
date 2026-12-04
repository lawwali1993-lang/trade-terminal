// Strategy tester report: the same statistics MT5 prints in its testing report.

/**
 * deals: broker.deals (first is the balance deal)
 * track: { eqPeak, eqDDmax, eqDDmaxPct, eqDDrel, eqDDrelMoney, eqMin, ... } collected tick by tick
 */
export function buildReport(deals, deposit, track, extra = {}) {
  const r = { deposit };
  const trades = deals.filter((d) => d.entry === 1 || d.entry === 2 || d.entry === 3);
  const all = deals.filter((d) => d.type <= 1);
  let balance = deposit;
  // balance curve after each deal
  let bPeak = deposit, bDDmax = 0, bDDmaxPct = 0, bDDrelPct = 0, bDDrelMoney = 0, bMin = deposit;
  const hpr = [];
  const series = [];
  let gp = 0, gl = 0, pt = 0, lt = 0, st = 0, sw = 0, lg = 0, lw = 0;
  let maxP = 0, maxL = 0;
  let cw = 0, cl = 0, cwm = 0, clm = 0, maxCW = 0, maxCWm = 0, maxCL = 0, maxCLm = 0, maxProfitRun = 0, maxProfitRunN = 0, maxLossRun = 0, maxLossRunN = 0;
  const winRuns = [], lossRuns = [];
  let totalComm = 0, totalSwap = 0;
  for (const d of deals) {
    if (d.type > 1) continue;
    const net = d.profit + d.swap + d.commission;
    totalComm += d.commission; totalSwap += d.swap;
    const before = balance;
    balance += net;
    if (balance > bPeak) bPeak = balance;
    const dd = bPeak - balance;
    if (dd > bDDmax) { bDDmax = dd; bDDmaxPct = bPeak ? dd / bPeak * 100 : 0; }
    const pct = bPeak ? dd / bPeak * 100 : 0;
    if (pct > bDDrelPct) { bDDrelPct = pct; bDDrelMoney = dd; }
    if (balance < bMin) bMin = balance;
    if (!(d.entry === 1 || d.entry === 2 || d.entry === 3)) continue;
    // a closing deal is a "trade"
    series.push(balance);
    if (before > 0) hpr.push(balance / before);
    const isLongTrade = d.type === 1; // closing a buy position is a sell deal
    if (isLongTrade) lt++; else st++;
    if (net > 0) {
      gp += net; pt++; if (isLongTrade) lw++; else sw++;
      if (net > maxP) maxP = net;
      cw++; cwm += net;
      if (cl) { lossRuns.push(cl); if (cl > maxCL || (cl === maxCL && clm < maxCLm)) { maxCL = cl; maxCLm = clm; } if (clm < maxLossRun) { maxLossRun = clm; maxLossRunN = cl; } }
      cl = 0; clm = 0;
    } else {
      gl += net; if (net < 0) lg++;
      if (net < maxL) maxL = net;
      cl++; clm += net;
      if (cw) { winRuns.push(cw); if (cw > maxCW || (cw === maxCW && cwm > maxCWm)) { maxCW = cw; maxCWm = cwm; } if (cwm > maxProfitRun) { maxProfitRun = cwm; maxProfitRunN = cw; } }
      cw = 0; cwm = 0;
    }
  }
  if (cw) { winRuns.push(cw); if (cw > maxCW || (cw === maxCW && cwm > maxCWm)) { maxCW = cw; maxCWm = cwm; } if (cwm > maxProfitRun) { maxProfitRun = cwm; maxProfitRunN = cw; } }
  if (cl) { lossRuns.push(cl); if (cl > maxCL || (cl === maxCL && clm < maxCLm)) { maxCL = cl; maxCLm = clm; } if (clm < maxLossRun) { maxLossRun = clm; maxLossRunN = cl; } }
  const n = trades.length;
  const net = balance - deposit;
  r.netProfit = net;
  r.grossProfit = gp;
  r.grossLoss = gl;
  r.profitFactor = gl < 0 ? gp / -gl : (gp > 0 ? Infinity : 0);
  r.expectedPayoff = n ? net / n : 0;
  r.totalTrades = n;
  r.totalDeals = all.length;
  r.shortTrades = st; r.shortWon = st ? sw / st * 100 : 0;
  r.longTrades = lt; r.longWon = lt ? lw / lt * 100 : 0;
  r.profitTrades = pt; r.profitTradesPct = n ? pt / n * 100 : 0;
  r.lossTrades = n - pt; r.lossTradesPct = n ? (n - pt) / n * 100 : 0;
  r.largestProfit = maxP; r.largestLoss = maxL;
  r.avgProfit = pt ? gp / pt : 0; r.avgLoss = n - pt ? gl / (n - pt) : 0;
  r.maxConsWins = maxCW; r.maxConsWinsMoney = maxCWm;
  r.maxConsLosses = maxCL; r.maxConsLossesMoney = maxCLm;
  r.maxConsProfit = maxProfitRun; r.maxConsProfitN = maxProfitRunN;
  r.maxConsLoss = maxLossRun; r.maxConsLossN = maxLossRunN;
  r.avgConsWins = winRuns.length ? Math.round(winRuns.reduce((a, b) => a + b, 0) / winRuns.length) : 0;
  r.avgConsLosses = lossRuns.length ? Math.round(lossRuns.reduce((a, b) => a + b, 0) / lossRuns.length) : 0;
  r.commission = totalComm; r.swap = totalSwap;
  r.balanceDDAbs = Math.max(0, deposit - bMin);
  r.balanceDDMax = bDDmax; r.balanceDDMaxPct = bDDmaxPct;
  r.balanceDDRelPct = bDDrelPct; r.balanceDDRelMoney = bDDrelMoney;
  r.finalBalance = balance;
  const t = track || {};
  r.equityDDAbs = Math.max(0, deposit - (t.eqMin ?? deposit));
  r.equityDDMax = t.eqDDmax || 0; r.equityDDMaxPct = t.eqDDmaxPct || 0;
  r.equityDDRelPct = t.eqDDrelPct || 0; r.equityDDRelMoney = t.eqDDrelMoney || 0;
  r.equityMin = t.eqMin ?? deposit;
  r.recoveryFactor = r.equityDDMax > 0 ? net / r.equityDDMax : 0;
  // HPR statistics
  if (hpr.length) {
    const ahpr = hpr.reduce((a, b) => a + b, 0) / hpr.length;
    let lg2 = 0; for (const h of hpr) lg2 += Math.log(h);
    const ghpr = Math.exp(lg2 / hpr.length);
    let v = 0; for (const h of hpr) v += (h - ahpr) * (h - ahpr);
    const sd = hpr.length > 1 ? Math.sqrt(v / (hpr.length - 1)) : 0;
    r.ahpr = ahpr; r.ghpr = ghpr;
    r.sharpe = sd > 0 ? (ahpr - 1) / sd : 0;
  } else { r.ahpr = 0; r.ghpr = 0; r.sharpe = 0; }
  // Z-score (runs test)
  if (n > 1) {
    const results = trades.map((d) => (d.profit + d.swap + d.commission > 0 ? 1 : 0));
    let runs = 1;
    for (let i = 1; i < results.length; i++) if (results[i] !== results[i - 1]) runs++;
    const W = pt, L = n - pt, P = 2 * W * L;
    const den = Math.sqrt((P * (P - n)) / (n - 1));
    r.zScore = den > 0 ? (n * (runs - 0.5) - P) / den : 0;
  } else r.zScore = 0;
  // linear regression of the balance curve
  if (series.length > 2) {
    const m = series.length;
    let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < m; i++) { const y = series[i]; sx += i; sy += y; sxx += i * i; sxy += i * y; syy += y * y; }
    const b = (m * sxy - sx * sy) / (m * sxx - sx * sx);
    const a = (sy - b * sx) / m;
    let se = 0; for (let i = 0; i < m; i++) { const e = series[i] - (a + b * i); se += e * e; }
    r.lrStdError = Math.sqrt(se / (m - 2));
    const den = Math.sqrt((m * sxx - sx * sx) * (m * syy - sy * sy));
    r.lrCorrelation = den > 0 ? (m * sxy - sx * sy) / den : 0;
  } else { r.lrStdError = 0; r.lrCorrelation = 0; }
  r.minMarginLevel = extra.minMarginLevel === Infinity ? 0 : extra.minMarginLevel || 0;
  // holding times & distributions
  const hold = [];
  const byHour = new Array(24).fill(0).map(() => [0, 0]);
  const byDow = new Array(7).fill(0).map(() => [0, 0]);
  const byMonth = new Array(12).fill(0).map(() => [0, 0]);
  const monthly = new Map();
  for (const d of trades) {
    if (d.openTime !== undefined) hold.push(d.time - d.openTime);
    const net2 = d.profit + d.swap + d.commission;
    const dt = new Date((d.openTime ?? d.time) * 1000);
    const k = net2 > 0 ? 0 : 1;
    byHour[dt.getUTCHours()][k]++; byDow[dt.getUTCDay()][k]++; byMonth[dt.getUTCMonth()][k]++;
    const ct = new Date(d.time * 1000);
    const key = ct.getUTCFullYear() * 100 + ct.getUTCMonth() + 1;
    monthly.set(key, (monthly.get(key) || 0) + net2);
  }
  r.holdMin = hold.length ? Math.min(...hold) : 0;
  r.holdMax = hold.length ? Math.max(...hold) : 0;
  r.holdAvg = hold.length ? hold.reduce((a, b) => a + b, 0) / hold.length : 0;
  r.byHour = byHour; r.byDow = byDow; r.byMonth = byMonth;
  r.monthly = [...monthly.entries()].sort((a, b) => a[0] - b[0]);
  Object.assign(r, extra);
  return r;
}

/** value for TesterStatistics(ENUM_STATISTICS) */
export function statValue(r, id) {
  if (!r) return 0;
  const map = [
    r.deposit, 0, r.netProfit, r.grossProfit, r.grossLoss, r.largestProfit, r.largestLoss, r.maxConsProfit, r.maxConsProfitN, r.maxConsWinsMoney, r.maxConsWins,
    r.maxConsLoss, r.maxConsLossN, r.maxConsLossesMoney, r.maxConsLosses, r.deposit - r.balanceDDAbs, r.balanceDDMax, r.balanceDDMaxPct, r.balanceDDRelPct, r.balanceDDRelMoney,
    r.equityMin, r.equityDDMax, r.equityDDMaxPct, r.equityDDRelPct, r.equityDDRelMoney, r.expectedPayoff, isFinite(r.profitFactor) ? r.profitFactor : 0, r.recoveryFactor, r.sharpe,
    r.minMarginLevel, r.onTester || 0, r.totalDeals, r.totalTrades, r.profitTrades, r.lossTrades, r.shortTrades, r.longTrades, Math.round(r.shortTrades * r.shortWon / 100), Math.round(r.longTrades * r.longWon / 100),
    r.avgConsWins, r.avgConsLosses, complexCriterion(r),
  ];
  return map[id] ?? 0;
}
export function complexCriterion(r) {
  if (!r || !r.totalTrades) return 0;
  const pf = isFinite(r.profitFactor) ? Math.min(r.profitFactor, 5) / 5 : 1;
  const rf = Math.max(0, Math.min(r.recoveryFactor, 10)) / 10;
  const dd = 1 - Math.min(100, r.equityDDRelPct) / 100;
  const win = r.profitTradesPct / 100;
  return Math.max(0, Math.round((pf * 0.3 + rf * 0.3 + dd * 0.25 + win * 0.15) * 100 * (r.netProfit > 0 ? 1 : 0.3) * 100) / 100);
}
