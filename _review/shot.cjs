// 渲染战斗画面截图并打印 GL 状态，用于美术验收 before/after 对照。
// 用法: node _review/shot.cjs <outName> [battle|menu]
const { spawn } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { pathToFileURL } = require('node:url');
const outName = process.argv[2] || 'shot';
const scene = process.argv[3] || 'battle';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-shot-'));
const file = pathToFileURL(process.env.GAME_FILE || path.resolve(__dirname, '../starfall-rogue.html')).href;
const edge = spawn(process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  '--headless=new', '--no-first-run', '--disable-extensions', '--no-default-browser-check',
  '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl',
  '--disable-background-networking', '--remote-debugging-port=0', '--user-data-dir=' + tmp, 'about:blank'
], { stdio: 'ignore' });
const pause = ms => new Promise(r => setTimeout(r, ms));
async function until(fn) { for (let n = 0; n < 150; n++) { const v = await fn(); if (v) return v; await pause(100); } throw Error('timeout: ' + fn); }
let ws, send;
async function run() {
  const info = path.join(tmp, 'DevToolsActivePort');
  const port = await until(() => fs.existsSync(info) && parseInt(fs.readFileSync(info, 'utf8')));
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0; const calls = new Map(), errors = [];
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description); if (m.id) { const f = calls.get(m.id); calls.delete(m.id); if (f) f(m); } };
  send = (method, params = {}) => new Promise((ok, no) => { const id = ++n; calls.set(id, m => m.error ? no(Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ method, params, id })); });
  const ev = async expression => { const r = await send('Runtime.evaluate', { expression, userGesture: true, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description); return r.result.value; };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 480, height: 760, mobile: true, deviceScaleFactor: 1 });
  await send('Page.navigate', { url: file });
  await until(() => ev('typeof ready!=="undefined"&&ready'));
  const glinfo = await ev(`({hasGL:typeof gl3!=="undefined"&&!!gl3, ready:!!(glx&&glx.ready), stats: glx?glx.stats():null})`);
  if (scene === 'battle') {
    await ev(`go.click(); player.mods={}; player.x=240; player.y=520; spawned=3; enemies=[]; cycle=2; wave=3;
      for(let i=0;i<3;i++){spawn();let e=enemies.at(-1);e.x=e.base=110+i*130;e.y=190+i*80;e.hp=12;e.maxHp=12;}
      orbs=Array.from({length:28},(_,i)=>({x:40+58*(i%8),y:200+92*Math.floor(i/7)+18*Math.cos(i),vx:0,vy:90}));`);
    await pause(800);
  } else { await pause(500); }
  const glinfo2 = await ev(`({stats: glx?glx.stats():null})`);
  const clip = await ev(`(()=>{const r=$('main').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,scale:1}})()`);
  const shot = await send('Page.captureScreenshot', { format: 'png', clip });
  const outPath = path.resolve(__dirname, '../' + outName + '.png');
  fs.writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
  console.log('GL', JSON.stringify(glinfo), JSON.stringify(glinfo2));
  console.log('pageErrors', JSON.stringify(errors));
  console.log('saved', outPath, fs.statSync(outPath).size, 'bytes', '| clip', JSON.stringify(clip));
}
run().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => { try { send && ws && ws.readyState === 1 && await Promise.race([send('Browser.close'), pause(400)]); } catch { } ws && ws.close(); if (edge.exitCode === null) edge.kill(); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 6 }); } catch { } });
