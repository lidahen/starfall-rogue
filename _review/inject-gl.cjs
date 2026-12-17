// 把 _review/gl-layer.js 重新注入到 starfall-rogue.html（改完 GL 层后执行）
// three 包保持内联不变；只替换 gl-layer 脚本块
const fs = require('fs');
const ROOT = 'C:/Users/lixin/Documents/deepseek-harness/default-workspace/星际大战/';
const file = ROOT + 'starfall-rogue.html';
const layer = ROOT + '_review/gl-layer.js';
let s = fs.readFileSync(file, 'utf8');
const before = s.length;
const a = s.indexOf('<script>/* gl-layer */');
const b = s.indexOf('</script>', a);
if (a < 0 || b < 0) throw Error('gl-layer span missing');
s = s.slice(0, a) + '<script>/* gl-layer */' + fs.readFileSync(layer, 'utf8') + s.slice(b);
fs.writeFileSync(file, s, 'utf8');
console.log('injected gl-layer | bytes', before, '->', s.length);
