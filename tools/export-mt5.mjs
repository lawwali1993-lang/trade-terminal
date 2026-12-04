// Writes bundled M1 bars as the LabImport.mq5 binary format: int64 time, 4 doubles, int64 tickvol, int32 spread.
// usage: node tools/export-mt5.mjs data/XAUUSD_M1.btxd out.bin [spread=20] [fromISO] [toISO]
import fs from 'fs';
import zlib from 'zlib';
import { decodeBars } from '../www/js/data/binfmt.js';
const [inp, out, spreadArg = '20', fromArg, toArg] = process.argv.slice(2);
let buf = fs.readFileSync(inp);
if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
const dec = decodeBars(new Uint8Array(buf.buffer, buf.byteOffset, buf.length));
const bars = dec.bars || dec;
const t0 = fromArg ? Date.parse(fromArg) : -Infinity, t1 = toArg ? Date.parse(toArg) : Infinity;
const sp = +spreadArg, scale = 1000; // Dukascopy volume units -> tick-volume-like integers (as the app)
const idx = [];
for (let i = 0; i < bars.length; i++) if (bars.t[i] >= t0 && bars.t[i] <= t1) idx.push(i);
const b = Buffer.alloc(idx.length * 52);
let o = 0;
for (const i of idx) {
  b.writeBigInt64LE(BigInt(Math.round(bars.t[i] / 1000)), o); o += 8;
  b.writeDoubleLE(bars.o[i], o); o += 8; b.writeDoubleLE(bars.h[i], o); o += 8;
  b.writeDoubleLE(bars.l[i], o); o += 8; b.writeDoubleLE(bars.c[i], o); o += 8;
  b.writeBigInt64LE(BigInt(Math.max(1, Math.round((bars.v ? bars.v[i] : 0) * scale))), o); o += 8;
  b.writeInt32LE(bars.sp ? bars.sp[i] : sp, o); o += 4;
}
fs.writeFileSync(out, b);
console.log(`${idx.length} bars -> ${out} (${(b.length / 1e6).toFixed(1)} MB)`);
