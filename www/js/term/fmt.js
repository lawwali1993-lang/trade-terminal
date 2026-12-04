// Formatting helpers for terminal screens (MT5 conventions)
export const p2 = (x) => String(x).padStart(2, '0');

/** price with MT5 "big figures": the last 2 digits large, the fractional pip as superscript (3/5-digit quotes) */
export function priceHTML(v, digits) {
  if (!(v > 0)) return '<span class="px">—</span>';
  const s = v.toFixed(digits);
  let small, big, sup = '';
  if (digits === 3 || digits === 5) { small = s.slice(0, -3); big = s.slice(-3, -1); sup = s.slice(-1); }
  else if (digits === 0) { small = s.slice(0, -2); big = s.slice(-2); }
  else { small = s.slice(0, -2); big = s.slice(-2); }
  return `<span class="px">${small}<span class="bg">${big}</span>${sup ? `<sup>${sup}</sup>` : ''}</span>`;
}
export const fp = (v, d) => (isFinite(v) ? (+v).toFixed(d) : '—');
export function money(v, d = 2) {
  if (!isFinite(v)) return '—';
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/,/g, ' ');
  return (v < 0 ? '-' : '') + s;
}
export const signed = (v, d = 2) => (v > 0 ? '' : '') + money(v, d);
export const vol = (v) => (+v).toFixed(2);
export function tstr(sec, withSec = true) {
  if (!isFinite(sec) || !sec) return '—';
  const d = new Date(sec * 1000);
  return `${d.getUTCFullYear()}.${p2(d.getUTCMonth() + 1)}.${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}${withSec ? ':' + p2(d.getUTCSeconds()) : ''}`;
}
export function hms(sec) { const d = new Date(sec * 1000); return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`; }
export const DAYS_AR = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const plClass = (v) => (v > 0.0049 ? 'up' : v < -0.0049 ? 'dn' : '');
export const TYPE_EN = ['buy', 'sell', 'buy limit', 'sell limit', 'buy stop', 'sell stop', 'buy stop limit', 'sell stop limit', 'close by'];
export const typeCls = (t) => (t % 2 === 0 ? 'buy-c' : 'sell-c');
