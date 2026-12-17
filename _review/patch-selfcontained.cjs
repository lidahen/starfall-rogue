// 一次性维护脚本：让 starfall-rogue.html 重新自包含，并修掉首页立绘不显示的缺陷
// 幂等：重复执行不会二次改动
//   1) art-pack 里加入 hangar（首页/结算背景图 data URI）
//   2) CSS url(assets/hangar-bg.jpg) -> var(--hangar,none)，由 JS 在读图完成后写入变量
//   3) 删除 #squad img{opacity:0} 与 #squad button::before{var(--hero)} 规则（立绘被隐藏的根因）
//   4) 删除 heroSrc / --hero 赋值（指向外部 hero-pilot*.webp，规则已删）
const fs = require('fs');
const ROOT = 'C:/Users/lixin/Documents/deepseek-harness/default-workspace/星际大战/';
const FILE = ROOT + 'starfall-rogue.html';
let s = fs.readFileSync(FILE, 'utf8');
const notes = [];
const must = (cond, msg) => { if (!cond) throw Error('patch-selfcontained: ' + msg); };

// ---- 1) art-pack 加 hangar ----
const pa = s.indexOf('id="art-pack"');
must(pa > 0, 'art-pack not found');
const pb = s.indexOf('>', pa) + 1;
const pc = s.indexOf('</script>', pb);
const pack = JSON.parse(s.slice(pb, pc));
if (!pack.hangar) {
  const jpg = fs.readFileSync(ROOT + 'assets/hangar-bg.jpg');
  pack.hangar = 'data:image/jpeg;base64,' + jpg.toString('base64');
  s = s.slice(0, pb) + JSON.stringify(pack) + s.slice(pc);
  notes.push('art-pack += hangar (' + jpg.length + 'B)');
}

// ---- 2) CSS 背景改用变量 ----
const bgOld = 'background:url(assets/hangar-bg.jpg) center/cover no-repeat';
const bgNew = 'background:var(--hangar,none) center/cover no-repeat';
let n = s.split(bgOld).length - 1;
must(n === 2, 'expected 2 hangar url() occurrences, got ' + n);
s = s.split(bgOld).join(bgNew);
notes.push('css hangar url -> var(--hangar,none) x2');

// ---- 3) 删掉隐藏立绘的两条规则 ----
const opa = '#squad img{opacity:0}';
if (s.indexOf(opa) >= 0) {
  s = s.replace('\r\n' + opa, '').replace('\n' + opa, '');
  must(s.indexOf(opa) < 0, 'opacity rule still present');
  notes.push('removed #squad img{opacity:0}');
}
const heroRule = "#squad button::before{content:'';position:absolute;inset:0 0 11cqw 0;background-image:var(--hero,none);background-size:contain;background-repeat:no-repeat;background-position:center bottom;z-index:1;pointer-events:none;filter:drop-shadow(0 .8cqw 1.6cqw #000a) var(--tint,none)}";
if (s.indexOf(heroRule) >= 0) {
  s = s.replace(heroRule + '\r\n', '').replace(heroRule, '');
  must(s.indexOf(heroRule) < 0, 'hero rule still present');
  notes.push('removed #squad button::before{var(--hero)}');
}

// ---- 4) 删掉 heroSrc / --hero 赋值 ----
const srcRe = /const heroSrc=\['assets\/hero-pilot0\.webp'[^\]]*\];\r?\n/;
if (srcRe.test(s)) { s = s.replace(srcRe, ''); notes.push('removed heroSrc'); }
const setOld = "img.src=art['pilot'+i].src;img.style.setProperty('--hero','url('+heroSrc[i]+')')";
if (s.indexOf(setOld) >= 0) {
  s = s.replace(setOld, "img.src=art['pilot'+i].src");
  notes.push('removed --hero setter');
}

// ---- 5) 读图完成后写入 --hangar ----
if (s.indexOf("setProperty('--hangar'") < 0) {
  const anchor = "img.src=art['pilot'+i].src}});ready=true;";
  must(s.indexOf(anchor) >= 0, 'art-load anchor not found');
  s = s.replace(anchor, "img.src=art['pilot'+i].src}});document.documentElement.style.setProperty('--hangar','url(\"'+art.hangar.src+'\")');ready=true;");
  notes.push('set --hangar after art load');
}

fs.writeFileSync(FILE, s, 'utf8');

// ---- 校验：不应再有外部 assets/ 引用 ----
const left = [...new Set(s.match(/assets\/[A-Za-z0-9_.-]+/g) || [])];
console.log('changed:', notes.length ? notes.join(' | ') : '(nothing to do)');
console.log('remaining external refs:', left.length ? left.join(', ') : '(none)');
console.log('html chars:', s.length);
