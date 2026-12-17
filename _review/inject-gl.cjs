// 把 _review/gl-layer.js 重新注入到 starfall-rogue.html（改完 GL 层后执行）
// three 包保持内联不变；只替换 gl-layer 脚本块
// 同时把 4 张高度图 assets/*-height.png 以 data URI 内联，保证 HTML 单文件自包含
const fs = require('fs');
const ROOT = 'C:/Users/lixin/Documents/deepseek-harness/default-workspace/星际大战/';
const file = ROOT + 'starfall-rogue.html';
const layer = ROOT + '_review/gl-layer.js';
let s = fs.readFileSync(file, 'utf8');
const before = s.length;
const a = s.indexOf('<script>/* gl-layer */');
const b = s.indexOf('</script>', a);
if (a < 0 || b < 0) throw Error('gl-layer span missing');

let src = fs.readFileSync(layer, 'utf8');
const HEIGHTS = ['player', 'flagship', 'elite', 'interceptor'];
let inlined = 0;
for (const k of HEIGHTS) {
  const rel = `'assets/${k}-height.png'`;
  if (src.indexOf(rel) < 0) throw Error('height ref missing in gl-layer.js: ' + rel);
  const png = fs.readFileSync(ROOT + `assets/${k}-height.png`);
  src = src.split(rel).join(`'data:image/png;base64,${png.toString('base64')}'`);
  inlined++;
}
s = s.slice(0, a) + '<script>/* gl-layer */' + src + s.slice(b);
fs.writeFileSync(file, s, 'utf8');
const external = [...new Set(s.match(/assets\/[A-Za-z0-9_.-]+/g) || [])];
console.log('injected gl-layer | heights inlined', inlined, '| bytes', before, '->', s.length);
console.log('external refs in html:', external.length ? external.join(', ') : '(none)');
