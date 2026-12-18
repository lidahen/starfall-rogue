// 从 PNG 截图统计亮度结构，近似复现美术文档 A1/A2 验收（lum / band-stats）。
// 用法: node _review/lum.cjs <png路径或名字>
const fs = require('fs'), zlib = require('zlib'), path = require('path');

function readPNG(file) {
  const b = fs.readFileSync(file);
  let p = 8, w = 0, h = 0, bitDepth = 0, colorType = 0; const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p);
    const type = b.toString('ascii', p + 4, p + 8);
    const data = b.slice(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (bitDepth !== 8) throw Error('only 8-bit png supported, got ' + bitDepth);
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
  if (!bpp) throw Error('unsupported colorType ' + colorType);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp, out = Buffer.alloc(w * h * 4), prev = Buffer.alloc(stride), cur = Buffer.alloc(stride);
  let pos = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[pos++]; raw.copy(cur, 0, pos, pos + stride); pos += stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, bb = prev[x], cc = x >= bpp ? prev[x - bpp] : 0;
      let v = cur[x];
      if (filter === 1) v = (v + a) & 255; else if (filter === 2) v = (v + bb) & 255;
      else if (filter === 3) v = (v + ((a + bb) >> 1)) & 255;
      else if (filter === 4) { const pa = Math.abs(bb - cc), pb = Math.abs(a - cc), pc = Math.abs(a + bb - 2 * cc); const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? bb : cc); v = (v + pr) & 255; }
      cur[x] = v;
    }
    for (let x = 0; x < w; x++) { const s = x * bpp, d = (y * w + x) * 4; out[d] = cur[s]; out[d + 1] = cur[s + 1]; out[d + 2] = cur[s + 2]; out[d + 3] = bpp === 4 ? cur[s + 3] : 255; }
    cur.copy(prev);
  }
  return { w, h, data: out };
}

const arg = process.argv[2] || 'battle-preview.png';
const file = path.isAbsolute(arg) ? arg : path.resolve(__dirname, '../' + arg);
const { w, h, data } = readPNG(file);
const lum = new Float64Array(w * h);
let sum = 0, sum2 = 0;
for (let i = 0; i < w * h; i++) { const L = 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]; lum[i] = L; sum += L; sum2 += L * L; }
const mean = sum / (w * h), std = Math.sqrt(sum2 / (w * h) - mean * mean);
function band(y0, y1) { let s = 0, n = 0, c = 0, hi = 0, mid = 0; for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) { const L = lum[y * w + x]; s += L; if (L > 60) c++; if (L >= 90) hi++; if (L >= 55 && L < 85) mid++; n++; } return { mean: +(s / n).toFixed(1), over60: +(c / n * 100).toFixed(1) + '%', hi: +(hi / n * 100).toFixed(2) + '%', subj: +(mid / n * 100).toFixed(1) + '%' }; }
const buckets = { '0-12': 0, '12-25': 0, '25-45': 0, '45-55': 0, '55-85': 0, '85-90': 0, '>=90': 0 };
for (let i = 0; i < w * h; i++) { const L = lum[i]; if (L < 12) buckets['0-12']++; else if (L < 25) buckets['12-25']++; else if (L < 45) buckets['25-45']++; else if (L < 55) buckets['45-55']++; else if (L < 85) buckets['55-85']++; else if (L < 90) buckets['85-90']++; else buckets['>=90']++; }
const total = w * h;
const hist = Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, +(v / total * 100).toFixed(1) + '%']));
console.log(JSON.stringify({ file: path.basename(file), size: w + 'x' + h, mean: +mean.toFixed(1), std: +std.toFixed(1), hist,
  bands: { top: band(0, (h / 3) | 0), mid: band((h / 3) | 0, (2 * h / 3) | 0), bottom: band((2 * h / 3) | 0, h) },
  orbBand_20_70: band((h * 0.2) | 0, (h * 0.7) | 0) }, null, 2));
