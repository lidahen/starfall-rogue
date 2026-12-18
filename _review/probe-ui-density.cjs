// 机库 UI 密度探针（M5 验收）：统计 #squad 区域元素数、字数、最小字号、可交互数
const { spawn } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { pathToFileURL } = require('node:url');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-ui-'));
const file = pathToFileURL(path.resolve(__dirname, '../starfall-rogue.html')).href;
const edge = spawn(process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  '--headless=new', '--no-first-run', '--disable-extensions', '--no-default-browser-check',
  '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl',
  '--disable-background-networking', '--remote-debugging-port=0', '--user-data-dir=' + tmp, 'about:blank'
], { stdio: 'ignore' });
const pause = ms => new Promise(r => setTimeout(r, ms));
async function until(fn) { for (let n = 0; n < 150; n++) { const v = await fn(); if (v) return v; await pause(100); } throw Error('timeout'); }
let ws, send;
async function run() {
  const info = path.join(tmp, 'DevToolsActivePort');
  const port = await until(() => fs.existsSync(info) && parseInt(fs.readFileSync(info, 'utf8')));
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0; const calls = new Map();
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { const f = calls.get(m.id); calls.delete(m.id); if (f) f(m); } };
  send = (method, params = {}) => new Promise((ok, no) => { const id = ++n; calls.set(id, m => m.error ? no(Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ method, params, id })); });
  const ev = async expression => { const r = await send('Runtime.evaluate', { expression, userGesture: true, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description); return r.result.value; };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, mobile: true, deviceScaleFactor: 1 });
  await send('Page.navigate', { url: file });
  await until(() => ev('typeof ready!=="undefined"&&ready'));
  await pause(300);
  const r = await ev(`(()=>{
    const sec = document.querySelector('section.hangar');
    const vis = el => { const b = el.getBoundingClientRect(); return b.width>0 && b.height>0; };
    const all = [...sec.querySelectorAll('*')].filter(vis);
    const texts = all.map(e=>e.childElementCount===0 ? (e.textContent||'').trim() : '').filter(Boolean);
    const chars = texts.join('').length;
    let minFont = 99, fonts = [];
    for (const e of all) { const t = (e.textContent||'').trim(); if (!t) continue; const fs = parseFloat(getComputedStyle(e).fontSize); if (fs>0) { fonts.push(fs); if (fs<minFont) minFont = fs; } }
    fonts.sort((a,b)=>a-b);
    const interactive = all.filter(e=>/^(BUTTON|A|INPUT|SELECT)$/.test(e.tagName) || e.getAttribute('role')==='button').length;
    return { elements: all.length, chars, minFont: +minFont.toFixed(1), medianFont: +fonts[Math.floor(fonts.length/2)].toFixed(1), interactive, width: sec.getBoundingClientRect().width };
  })()`);
  console.log(JSON.stringify(r, null, 1));
}
run().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => { try { send && ws && ws.readyState === 1 && await Promise.race([send('Browser.close'), pause(400)]); } catch { } ws && ws.close(); if (edge.exitCode === null) edge.kill(); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 6 }); } catch { } });
