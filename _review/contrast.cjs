// A6 可读性验收：弹幕区危险色（敌弹红）相对典型背景的对比度与饱和度
const fs = require('fs'), zlib = require('zlib'), path = require('path');
function readPNG(file) {
  const b = fs.readFileSync(file); let p = 8, w = 0, h = 0, bitDepth = 0, colorType = 0; const idat = [];
  while (p < b.length) { const len = b.readUInt32BE(p); const type = b.toString('ascii', p + 4, p + 8); const data = b.slice(p + 8, p + 8 + len); if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; } else if (type === 'IDAT') idat.push(data); else if (type === 'IEND') break; p += 12 + len; }
  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 0; if (!bpp) throw Error('ct ' + colorType);
  const raw = zlib.inflateSync(Buffer.concat(idat)); const stride = w * bpp; const out = Buffer.alloc(w * h * 4); const prev = Buffer.alloc(stride), cur = Buffer.alloc(stride); let pos = 0;
  for (let y = 0; y < h; y++) { const filter = raw[pos++]; raw.copy(cur, 0, pos, pos + stride); pos += stride; for (let x = 0; x < stride; x++) { const a = x >= bpp ? cur[x - bpp] : 0, bb = prev[x], cc = x >= bpp ? prev[x - bpp] : 0; let v = cur[x]; if (filter === 1) v = (v + a) & 255; else if (filter === 2) v = (v + bb) & 255; else if (filter === 3) v = (v + ((a + bb) >> 1)) & 255; else if (filter === 4) { const pa = Math.abs(bb - cc), pb = Math.abs(a - cc), pc = Math.abs(a + bb - 2 * cc); const pr = (pa <= pb && pa <= pc) ? a : (pb <= pc ? bb : cc); v = (v + pr) & 255; } cur[x] = v; } for (let x = 0; x < w; x++) { const s = x * bpp, d = (y * w + x) * 4; out[d] = cur[s]; out[d + 1] = cur[s + 1]; out[d + 2] = cur[s + 2]; out[d + 3] = bpp === 4 ? cur[s + 3] : 255; } cur.copy(prev); }
  return { w, h, data: out };
}
const lin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const L = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const f = process.argv[2] || 'shot-a6.png';
const file = path.isAbsolute(f) ? f : path.resolve(__dirname, '../' + f);
const { w, h, data } = readPNG(file);
const y0 = Math.round(h * 0.2), y1 = Math.round(h * 0.7);
let bg = [], fgN = 0, fgL = 0, sat = 0, meanBg = 0, meanN = 0;
for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) {
  const i = (y * w + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
  const isRed = r > 150 && r > g * 1.6 && r > b * 1.15;
  if (isRed) { fgN++; fgL += L(r, g, b); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); sat += mx ? (mx - mn) / mx : 0; }
  else { const l = L(r, g, b); bg.push(l); meanBg += l; meanN++; }
}
bg.sort((a, b) => a - b);
const median = bg[Math.floor(bg.length / 2)], mean = meanBg / Math.max(1, meanN);
const fg = fgL / Math.max(1, fgN);
const spec = L(0xff, 0x52, 0x7e); // 美术规范：危险红 #ff527e
const cr = (a, b) => +((a + 0.05) / (b + 0.05)).toFixed(2);
console.log(JSON.stringify({
  file: path.basename(file), orbBand: [y0, y1], redPixels: fgN,
  medianBg: +median.toFixed(4), meanBg: +mean.toFixed(4),
  contrast_specColor_vs_medianBg: cr(spec, median),
  contrast_specColor_vs_meanBg: cr(spec, mean),
  contrast_measuredRed_vs_medianBg: cr(fg, median),
  avgSaturation: +(fgN ? sat / fgN : 0).toFixed(2)
}));
