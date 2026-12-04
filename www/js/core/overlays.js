// Chart overlays: backtest trades and MQL5 chart objects (ObjectCreate) rendering.
import { colorCss } from '../mql/runtime-core.js';
import { ENUMS } from '../mql/constants.js';
import { wingding } from './chart-ind.js';

const OBI = ENUMS.ENUM_OBJECT_PROPERTY_INTEGER, OBD = ENUMS.ENUM_OBJECT_PROPERTY_DOUBLE, OBS = ENUMS.ENUM_OBJECT_PROPERTY_STRING;
const lb = (arr, x) => { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] < x) lo = m + 1; else hi = m; } return lo; };

function tri(ctx, x, y, up, s, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  if (up) { ctx.moveTo(x, y - s); ctx.lineTo(x + s, y + s * 0.7); ctx.lineTo(x - s, y + s * 0.7); }
  else { ctx.moveTo(x, y + s); ctx.lineTo(x + s, y - s * 0.7); ctx.lineTo(x - s, y - s * 0.7); }
  ctx.closePath(); ctx.fill();
}

/** Trades overlay. trades: [{ot, op, ct, cp, type (0 buy/1 sell), profit, vol}] times in seconds */
export function tradesOverlay() {
  const ov = {
    pane: 'main', trades: [], open: [], orders: [], showLines: true,
    set(trades) { ov.trades = trades.slice().sort((a, b) => a.ot - b.ot); ov.ots = ov.trades.map((t) => t.ot * 1000); ov.maxDur = trades.reduce((m, t) => Math.max(m, (t.ct - t.ot) * 1000), 0); },
    draw(ch, ctx, pane) {
      if (!ch.n) return;
      const T = ch.bars.t;
      const tmin = ch.timeOfIndex(ch.i0) - 1, tmax = ch.timeOfIndex(ch.i1 + 1);
      const xs = (tms) => ch.xOf(ch.indexOfTime(tms));
      const sz = Math.max(3.5, Math.min(7, ch.spacing * 0.7));
      ctx.save();
      // closed trades
      const from = lb(ov.ots, tmin - ov.maxDur);
      let drawn = 0;
      for (let k = from; k < ov.trades.length && drawn < 4000; k++) {
        const t = ov.trades[k];
        const o = t.ot * 1000, c = t.ct * 1000;
        if (o > tmax) break;
        if (c < tmin) continue;
        drawn++;
        const x1 = xs(o), x2 = xs(c), y1 = ch.yOf(pane, t.op), y2 = ch.yOf(pane, t.cp);
        const win = t.profit >= 0;
        if (ov.showLines) {
          ctx.strokeStyle = win ? 'rgba(35,209,139,.85)' : 'rgba(255,93,108,.85)';
          ctx.lineWidth = 1.2; ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.setLineDash([]);
        }
        const buy = t.type === 0;
        tri(ctx, x1, buy ? y1 + sz + 2 : y1 - sz - 2, buy, sz, buy ? '#4d8dff' : '#ff5d6c');
        // exit marker
        ctx.strokeStyle = buy ? '#ff9f43' : '#7aa7ff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x2 - sz * 0.7, y2 - sz * 0.7); ctx.lineTo(x2 + sz * 0.7, y2 + sz * 0.7); ctx.moveTo(x2 + sz * 0.7, y2 - sz * 0.7); ctx.lineTo(x2 - sz * 0.7, y2 + sz * 0.7); ctx.stroke();
      }
      // open positions & orders (visual mode)
      ctx.font = '10.5px Plex, sans-serif';
      const hl = (price, color, text, dashArr) => {
        const y = Math.round(ch.yOf(pane, price)) + 0.5;
        ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash(dashArr || []);
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ch.W, y); ctx.stroke(); ctx.setLineDash([]);
        if (text) {
          const w = ctx.measureText(text).width + 10;
          ctx.fillStyle = 'rgba(12,16,23,.85)'; ctx.fillRect(6, y - 9, w, 17);
          ctx.fillStyle = color; ctx.textBaseline = 'middle'; ctx.textAlign = 'left'; ctx.fillText(text, 11, y);
        }
      };
      for (const p of ov.open) {
        hl(p.price, p.type === 0 ? '#4d8dff' : '#ff5d6c', `#${p.ticket} ${p.type === 0 ? 'buy' : 'sell'} ${p.volume} ${p.profit >= 0 ? '+' : ''}${p.profit.toFixed(2)}`);
        if (p.sl) hl(p.sl, '#ff5d6c', 'SL', [5, 4]);
        if (p.tp) hl(p.tp, '#23d18b', 'TP', [5, 4]);
        const x = xs(p.time * 1000);
        tri(ctx, x, p.type === 0 ? ch.yOf(pane, p.price) + sz + 2 : ch.yOf(pane, p.price) - sz - 2, p.type === 0, sz, p.type === 0 ? '#4d8dff' : '#ff5d6c');
      }
      const ON = ['buy', 'sell', 'buy limit', 'sell limit', 'buy stop', 'sell stop', 'buy stop limit', 'sell stop limit'];
      for (const o of ov.orders) hl(o.price, o.type % 2 === 0 ? 'rgba(77,141,255,.8)' : 'rgba(255,93,108,.8)', `#${o.ticket} ${ON[o.type]} ${o.volume}`, [2, 3]);
      ctx.restore();
      void T;
    },
  };
  return ov;
}

/** Build trade list from deals (closing deals carry openTime/openPrice) */
export function tradesFromDeals(deals) {
  const out = [];
  for (const d of deals) {
    if (d.entry === 1 || d.entry === 2 || d.entry === 3) {
      if (d.openTime === undefined) continue;
      out.push({ ot: d.openTime, op: d.openPrice, ct: d.time, cp: d.price, type: d.posType, profit: d.profit + d.swap + d.commission, vol: d.volume, pos: d.positionId });
    }
  }
  return out;
}

/** MQL5 objects overlay */
export function objectsOverlay() {
  const ov = {
    pane: 'main', objects: [],
    set(list) { ov.objects = list || []; },
    draw(ch, ctx, pane) {
      if (!ch.n || !ov.objects.length) return;
      const xs = (t) => ch.xOf(ch.indexOfTime(t * 1000));
      ctx.save();
      for (const o of ov.objects) {
        const I = o.i || {}, S = o.s || {};
        const col = colorCss(I[OBI.OBJPROP_COLOR] ?? 0xff0000) || '#f00';
        const w = I[OBI.OBJPROP_WIDTH] || 1;
        const style = I[OBI.OBJPROP_STYLE] || 0;
        const dashA = style === 1 ? [8, 5] : style === 2 ? [2, 3] : style === 3 ? [8, 3, 2, 3] : style === 4 ? [8, 3, 2, 3, 2, 3] : [];
        const text = S[OBS.OBJPROP_TEXT] || '';
        const fs = I[OBI.OBJPROP_FONTSIZE] || 10;
        ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = w; ctx.setLineDash(dashA);
        const t = o.times || [], p = o.prices || [];
        switch (o.type) {
          case 1: { // HLINE
            const y = ch.yOf(pane, p[0]);
            ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(ch.W, y); ctx.stroke();
            break;
          }
          case 0: { // VLINE
            const x = xs(t[0]);
            ctx.beginPath(); ctx.moveTo(x, pane.top); ctx.lineTo(x, pane.top + pane.h); ctx.stroke();
            break;
          }
          case 2: case 3: case 108: case 5: case 7: case 6: { // TREND / channels -> line(s)
            if (t.length < 2) break;
            let x1 = xs(t[0]), y1 = ch.yOf(pane, p[0]), x2 = xs(t[1]), y2 = ch.yOf(pane, p[1]);
            const rayR = I[OBI.OBJPROP_RAY_RIGHT] || I[OBI.OBJPROP_RAY], rayL = I[OBI.OBJPROP_RAY_LEFT];
            const k = x2 !== x1 ? (y2 - y1) / (x2 - x1) : 0;
            let ax = x1, ay = y1, bx = x2, by = y2;
            if (rayR && x2 !== x1) { bx = x2 > x1 ? ch.W + 10 : -10; by = y1 + k * (bx - x1); }
            if (rayL && x2 !== x1) { ax = x2 > x1 ? -10 : ch.W + 10; ay = y1 + k * (ax - x1); }
            ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
            if (o.type === 5 && t.length >= 3) { const dy = ch.yOf(pane, p[2]) - (y1 + k * (xs(t[2]) - x1)); ctx.beginPath(); ctx.moveTo(ax, ay + dy); ctx.lineTo(bx, by + dy); ctx.stroke(); }
            if (o.type === 108) { const ang = Math.atan2(y2 - y1, x2 - x1); ctx.setLineDash([]); ctx.beginPath(); ctx.moveTo(x2, y2); ctx.lineTo(x2 - 9 * Math.cos(ang - 0.4), y2 - 9 * Math.sin(ang - 0.4)); ctx.lineTo(x2 - 9 * Math.cos(ang + 0.4), y2 - 9 * Math.sin(ang + 0.4)); ctx.closePath(); ctx.fill(); }
            break;
          }
          case 20: case 21: case 22: { // RECTANGLE / TRIANGLE / ELLIPSE
            if (t.length < 2) break;
            const x1 = xs(t[0]), y1 = ch.yOf(pane, p[0]), x2 = xs(t[1]), y2 = ch.yOf(pane, p[1]);
            const fill = I[OBI.OBJPROP_FILL] || I[OBI.OBJPROP_BACK];
            ctx.beginPath();
            if (o.type === 20) ctx.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
            else if (o.type === 21 && t.length >= 3) { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(xs(t[2]), ch.yOf(pane, p[2])); ctx.closePath(); }
            else ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2 || 1, Math.abs(y2 - y1) / 2 || 1, 0, 0, Math.PI * 2);
            if (fill) { ctx.globalAlpha = 0.25; ctx.fill(); ctx.globalAlpha = 1; }
            ctx.stroke();
            break;
          }
          case 12: { // FIBO
            if (t.length < 2) break;
            const x1 = xs(t[0]), x2 = xs(t[1]);
            const lv = [0, 0.236, 0.382, 0.5, 0.618, 1, 1.618];
            ctx.font = '10px Plex, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
            for (const l of lv) { const pr = p[1] + (p[0] - p[1]) * l; const y = ch.yOf(pane, pr); ctx.beginPath(); ctx.moveTo(Math.min(x1, x2), y); ctx.lineTo(ch.W, y); ctx.stroke(); ctx.fillText((l * 100).toFixed(1) + '  ' + pr.toFixed(2), Math.min(x1, x2) + 3, y - 1); }
            break;
          }
          case 100: case 23: case 24: case 25: case 26: case 27: case 28: case 29: case 30: case 31: case 32: { // ARROWS
            const x = xs(t[0]), y = ch.yOf(pane, p[0]);
            let ch0;
            const code = I[OBI.OBJPROP_ARROWCODE];
            if (o.type === 100) ch0 = wingding(code ?? 159);
            else ch0 = { 23: '👍', 24: '👎', 25: '⬆', 26: '⬇', 27: '⛔', 28: '✔', 29: '◀', 30: '▶', 31: '▲', 32: '▼' }[o.type];
            if (o.type === 31) { tri(ctx, x, y + 7, true, 6, col); break; }
            if (o.type === 32) { tri(ctx, x, y - 7, false, 6, col); break; }
            if (o.type === 29 || o.type === 30) { const tx = p[0].toFixed(2); ctx.font = '10px Plex'; ctx.textBaseline = 'middle'; ctx.textAlign = o.type === 29 ? 'right' : 'left'; ctx.fillText(tx, x + (o.type === 29 ? -4 : 4), y); break; }
            ctx.font = `${8 + w * 4}px sans-serif`; ctx.textAlign = 'center';
            const anchor = I[OBI.OBJPROP_ANCHOR] || 0;
            ctx.textBaseline = anchor === 1 ? 'bottom' : 'top';
            ctx.fillText(ch0, x, y);
            break;
          }
          case 101: { // TEXT
            const x = xs(t[0]), y = ch.yOf(pane, p[0]);
            ctx.font = `${fs + 2}px ${S[OBS.OBJPROP_FONT] ? 'sans-serif' : 'Plex, sans-serif'}`;
            ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
            ctx.fillText(text, x, y);
            break;
          }
          case 102: case 103: case 107: case 110: case 106: { // LABEL / BUTTON / EDIT / RECTANGLE_LABEL (screen coordinates)
            const corner = I[OBI.OBJPROP_CORNER] || 0;
            const dx = I[OBI.OBJPROP_XDISTANCE] || 0, dy = I[OBI.OBJPROP_YDISTANCE] || 0;
            const W = ch.W, H = pane.h;
            const sx = corner === 1 || corner === 0 ? dx : W - dx;
            const sy = corner === 0 || corner === 3 ? pane.top + dy : pane.top + H - dy;
            if (o.type === 102) {
              ctx.font = `${fs + 2}px Plex, sans-serif`; ctx.textBaseline = 'top'; ctx.textAlign = corner === 2 || corner === 3 ? 'right' : 'left';
              ctx.fillText(text, sx, sy);
            } else {
              const bw = I[OBI.OBJPROP_XSIZE] || 80, bh = I[OBI.OBJPROP_YSIZE] || 20;
              const bx = corner === 2 || corner === 3 ? sx - bw : sx;
              const bg = colorCss(I[OBI.OBJPROP_BGCOLOR] ?? 0x404040) || '#333';
              ctx.fillStyle = bg; ctx.globalAlpha = 0.85; ctx.fillRect(bx, sy, bw, bh); ctx.globalAlpha = 1;
              ctx.strokeStyle = colorCss(I[OBI.OBJPROP_BORDER_COLOR] ?? 0x808080) || '#888'; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, sy + 0.5, bw - 1, bh - 1);
              if (text) { ctx.fillStyle = col; ctx.font = `${fs + 1}px Plex, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, bx + bw / 2, sy + bh / 2); }
            }
            break;
          }
          default: break;
        }
        ctx.setLineDash([]);
      }
      ctx.restore();
      void OBD;
    },
  };
  return ov;
}
