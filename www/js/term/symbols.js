// Symbol catalog for the terminal: contract specification, currencies and money conversion (MT5 calculation modes).

// calc: 'forex' (margin in base currency, profit in quote currency) | 'cfd' (margin = lots*contract*price/leverage)
export const CATALOG = {
  XAUUSD: { description: 'Gold Spot / U.S. Dollar', ar: 'الذهب مقابل الدولار', digits: 2, contract: 100, base: 'XAU', quote: 'USD', calc: 'cfd', spread: 20, group: 'Metals', volMax: 200 },
  XAGUSD: { description: 'Silver Spot / U.S. Dollar', ar: 'الفضة مقابل الدولار', digits: 3, contract: 5000, base: 'XAG', quote: 'USD', calc: 'cfd', spread: 25, group: 'Metals', volMax: 100 },
  EURUSD: { description: 'Euro vs US Dollar', ar: 'اليورو مقابل الدولار', digits: 5, contract: 100000, base: 'EUR', quote: 'USD', calc: 'forex', spread: 10, group: 'Forex', volMax: 200 },
  GBPUSD: { description: 'Great Britain Pound vs US Dollar', ar: 'الجنيه الإسترليني مقابل الدولار', digits: 5, contract: 100000, base: 'GBP', quote: 'USD', calc: 'forex', spread: 12, group: 'Forex', volMax: 200 },
  USDJPY: { description: 'US Dollar vs Japanese Yen', ar: 'الدولار مقابل الين الياباني', digits: 3, contract: 100000, base: 'USD', quote: 'JPY', calc: 'forex', spread: 12, group: 'Forex', volMax: 200 },
  BTCUSD: { description: 'Bitcoin vs US Dollar', ar: 'البيتكوين مقابل الدولار', digits: 2, contract: 1, base: 'BTC', quote: 'USD', calc: 'cfd', spread: 1500, group: 'Crypto', volMax: 20, maxLev: 400 },
  US30: { description: 'US Wall Street 30 Index', ar: 'مؤشر داو جونز 30', digits: 2, contract: 1, base: 'USD', quote: 'USD', calc: 'cfd', spread: 250, group: 'Indices', volMax: 100, maxLev: 400 },
  USTEC: { description: 'US Tech 100 Index', ar: 'مؤشر ناسداك 100', digits: 2, contract: 1, base: 'USD', quote: 'USD', calc: 'cfd', spread: 150, group: 'Indices', volMax: 100, maxLev: 400 },
};
export const ORDER_PREF = ['XAUUSD', 'US30', 'USTEC', 'BTCUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'XAGUSD'];

const FX = ['USD', 'EUR', 'GBP', 'JPY', 'CHF', 'CAD', 'AUD', 'NZD'];

/** Guess currencies of an imported symbol from its name (XAUUSDc, EURUSD.m, US30 ...). */
export function guessInfo(name, digits) {
  const n = String(name).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const core = Object.keys(CATALOG).find((k) => n.startsWith(k));
  if (core) return { ...CATALOG[core], description: CATALOG[core].description, digits: digits ?? CATALOG[core].digits };
  if (/^(NAS|NDX|US100|USTEC|USTECH)/.test(n)) return { ...CATALOG.USTEC, digits: digits ?? 2 };
  if (/^(DJ|DOW|US30|WS30|USA30)/.test(n)) return { ...CATALOG.US30, digits: digits ?? 2 };
  const b = n.slice(0, 3), q = n.slice(3, 6);
  if (FX.includes(b) && FX.includes(q)) return { description: b + ' vs ' + q, ar: b + '/' + q, digits: digits ?? (q === 'JPY' ? 3 : 5), contract: 100000, base: b, quote: q, calc: 'forex', spread: 15, group: 'Forex', volMax: 200 };
  if (b === 'XAU' || b === 'XAG' || b === 'XPT' || b === 'XPD') return { description: name, ar: name, digits: digits ?? 2, contract: b === 'XAG' ? 5000 : 100, base: b, quote: 'USD', calc: 'cfd', spread: 25, group: 'Metals', volMax: 100 };
  return { description: name, ar: name, digits: digits ?? 2, contract: 1, base: n.slice(0, 3), quote: 'USD', calc: 'cfd', spread: 20, group: 'CFD', volMax: 100 };
}

/**
 * Full symbol specification (what MT5 shows under "Specification"): catalog defaults + data meta + user overrides.
 * spread: points (used when the data has no spread column or spreadMode is 'fixed').
 */
export function makeSpec(name, meta = {}, ov = {}) {
  const info = guessInfo(name, meta.digits);
  const s = {
    name, description: info.description, ar: info.ar, group: info.group,
    digits: info.digits, contract: info.contract, base: info.base, quote: info.quote, calc: info.calc,
    volMin: 0.01, volMax: info.volMax || 100, volStep: 0.01, stopsLevel: 0, freezeLevel: 0,
    swapLong: 0, swapShort: 0, swapMode: 'points', swap3day: 3,
    spread: info.spread, spreadMode: meta.hasSpread ? 'data' : 'fixed', commission: 0, maxLev: info.maxLev || 0,
    hasSpread: !!meta.hasSpread,
  };
  Object.assign(s, ov || {});
  s.point = Math.pow(10, -s.digits);
  return s;
}

/** account currency multiplier (cent accounts keep money in USC = USD*100) */
export const ccyMult = (ccy) => (ccy === 'USC' ? 100 : 1);

/**
 * Conversion of an amount in currency `ccy` to USD. rate(sym) returns the current mid price of a symbol or 0.
 */
export function toUSD(amount, ccy, rate) {
  if (!amount || ccy === 'USD') return amount;
  const direct = rate(ccy + 'USD');
  if (direct > 0) return amount * direct;
  const inv = rate('USD' + ccy);
  if (inv > 0) return amount / inv;
  // well-known fallbacks so a lone symbol still produces sensible numbers
  const FALLBACK = { EUR: 1.1, GBP: 1.3, JPY: 1 / 150, CHF: 1.15, CAD: 0.72, AUD: 0.65, NZD: 0.6 };
  return amount * (FALLBACK[ccy] || 1);
}
