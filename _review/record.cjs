// 宣传片录屏：Edge(CDP) Page.startScreencast 抓真实页面帧 → frames/%06d.jpg，同时把页面音频（AudioContext 分支）写成 wav。
// 用法: node record.cjs <场景>   scene ∈ menu | pick | boss
// 输出到 %PI_SCRATCH_DIR%/rec/<scene>/frames 与 audio.wav
const { spawn } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { pathToFileURL } = require('node:url');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(process.env.PI_SCRATCH_DIR, 'rec', process.argv[2] || 'battle');
const scene = process.argv[2] || 'battle';
const FRAMES = path.join(OUT, 'frames');
fs.rmSync(FRAMES, { recursive: true, force: true });
fs.mkdirSync(FRAMES, { recursive: true });
const W = 720, H = 1280, DUR = +(process.argv[3] || 8); // 录制时长（秒）
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-rec-'));
const edge = spawn(process.env.EDGE_PATH || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  '--headless=new', '--no-first-run', '--disable-extensions', '--no-default-browser-check',
  '--autoplay-policy=no-user-gesture-required', '--mute-audio',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows',
  '--remote-debugging-port=0', '--user-data-dir=' + tmp, 'about:blank'
], { stdio: 'ignore' });
const pause = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, n = 200) { for (let i = 0; i < n; i++) { const v = await fn(); if (v) return v; await pause(50); } throw Error('timeout: ' + fn); }
let ws, send;
async function run() {
  const info = path.join(tmp, 'DevToolsActivePort');
  const port = await until(() => fs.existsSync(info) && parseInt(fs.readFileSync(info, 'utf8')));
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let n = 0; const calls = new Map(), errors = [];
  let frames = 0, lastT = 0; const times = [];
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description);
    if (m.method === 'Page.screencastFrame') {
      const f = path.join(FRAMES, String(frames).padStart(6, '0') + '.jpg');
      fs.writeFileSync(f, Buffer.from(m.params.data, 'base64'));
      times.push([m.params.metadata.timestamp, frames]); frames++;
      ws.send(JSON.stringify({ id: ++n, method: 'Page.screencastFrameAck', params: { sessionId: m.params.sessionId } }));
      return;
    }
    if (m.id) { const f = calls.get(m.id); calls.delete(m.id); if (f) f(m); }
  };
  send = (method, params = {}) => new Promise((ok, no) => { const id = ++n; calls.set(id, m => m.error ? no(Error(m.error.message)) : ok(m.result)); ws.send(JSON.stringify({ method, params, id })); });
  const ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, userGesture: true, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description); return r.result.value; };
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, mobile: true, deviceScaleFactor: 1 });
  // 音频：游戏用 new AudioContext()。document-start 接管 window.AudioContext，实例化后把 destination 换成分流器 GainNode(1)：
  // 分流器接真实输出 + createMediaStreamDestination()，用 MediaRecorder 录成 webm（ScriptProcessor 在无音频设备时不会触发回调）。
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(function(){
    var dest=window.__recDest={blobs:[],mime:''};
    var Orig=window.AudioContext||window.webkitAudioContext; if(!Orig)return;
    function Patched(){
      var ctx=new Orig();
      try{
        var msd=ctx.createMediaStreamDestination();
        var tap=ctx.createGain(); tap.gain.value=1;
        tap.connect(ctx.destination);
        tap.connect(msd);
        Object.defineProperty(ctx,'destination',{value:tap,configurable:true});
        var mr=new MediaRecorder(msd.stream,{mimeType:'audio/webm;codecs=opus'});
        dest.mime=mr.mimeType;
        mr.ondataavailable=function(e){ if(e.data&&e.data.size) dest.blobs.push(e.data); };
        mr.start(250);
        window.__recMr=mr;
      }catch(e){ dest.err=String(e); }
      return ctx;
    }
    Patched.prototype=Orig.prototype;
    try{Object.defineProperty(window,'AudioContext',{get:function(){return Patched},configurable:true});}catch(e){}
    try{Object.defineProperty(window,'webkitAudioContext',{get:function(){return Patched},configurable:true});}catch(e){}
  })();` });
  await send('Page.navigate', { url: pathToFileURL(path.join(ROOT, 'starfall-rogue.html')).href });
  await until(() => ev('typeof ready!=="undefined"&&ready&&glx&&glx.ready'), 300);
  await pause(600);
  // ---------- 场景准备 ----------
  if (scene === 'menu') {
    await ev(`selectPilot(2);squad.children[2].click();document.querySelector('main').classList.remove('boot')`);
    await pause(700);
  } else if (scene === 'pick') {
    await ev(`squad.children[2].click();go.click()`);
    await pause(300);
    await ev(`score=700;step(.01)`);          // 触发改装选卡
    await pause(1200);
  } else if (scene === 'boss') {
    await ev(`squad.children[2].click();go.click()`);
    await pause(500);
    await ev(`cycle=3;wave=4;makeWavePlan();enemies=[];spawned=0;shots=[];orbs=[];sparks=[];spawn();`);
    await pause(300);
  } else {
    // battle：开局由下方的“先起录再进战斗”负责
  }
  // ---------- 自动驾驶（真实按键/指针输入） ----------
  const key = (type, code, k) => send('Input.dispatchKeyEvent', { type, code, key: k, windowsVirtualKeyCode: code === 'Space' ? 32 : 0 });
  let driving = true;
  const drive = (async () => {
    let dir = 0;
    // 不躲弹：只做“横移到敌机/弹幕最密的一列”，让脉冲每次都能清掉一大片，画面更炸
    while (driving) {
      const st = await ev(`(()=>{if(mode!=='play')return null;const p=player;let best=p.x,bestN=-1;for(const x of [60,130,200,270,340,410]){const n=orbs.filter(o=>Math.abs(o.x-x)<60&&o.y>p.y-430&&o.y<p.y+30).length;if(n>bestN){bestN=n;best=x}}let ex=null;for(const e of enemies)if(e.hp>0&&(!ex||e.y>ex.y))ex=e;return {x:p.x,y:p.y,sync:p.sync,cool:p.cool,hp:p.hp,tx:best,n:bestN,ex:ex?{x:ex.x,y:ex.y}:null,orbs:orbs.length}})()`);
      if (!st) { await pause(60); continue; }
      const tx = Math.max(40, Math.min(440, st.tx));
      const want = tx > st.x + 14 ? 1 : tx < st.x - 14 ? -1 : 0;
      if (want !== dir) {
        if (dir === 1) await key('keyUp', 'KeyD', 'd'); if (dir === -1) await key('keyUp', 'KeyA', 'a');
        if (want === 1) await key('keyDown', 'KeyD', 'd'); if (want === -1) await key('keyDown', 'KeyA', 'a');
        dir = want;
      }
      if (st.sync >= 100) { await key('keyDown', 'KeyE', 'e'); await key('keyUp', 'KeyE', 'e'); }
      if (st.cool <= 0 && st.orbs >= 6) { await key('keyDown', 'Space', ' '); await key('keyUp', 'Space', ' '); }
      await pause(45);
    }
    if (dir === 1) await key('keyUp', 'KeyD', 'd'); if (dir === -1) await key('keyUp', 'KeyA', 'a');
  })();
  // ---------- 录屏（先起录，再进战斗：把开局 800ms 的缩放+光扫演出也录进来） ----------
  await send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await pause(120);
  if (scene === 'battle') { await ev(`squad.children[2].click();go.click()`); }
  await pause(DUR * 1000);
  driving = false; await drive;
  await send('Page.stopScreencast');
  // 音频：停止 MediaRecorder，取回全部 webm 分片
  const audio = await ev(`(async()=>{const d=window.__recDest;if(!d)return null;const mr=window.__recMr;if(mr&&mr.state!=='inactive'){await new Promise(ok=>{mr.onstop=ok;mr.stop()})}await new Promise(r=>setTimeout(r,300));const parts=d.blobs||[];if(!parts.length)return null;const buf=new Uint8Array(await new Blob(parts,{type:'audio/webm'}).arrayBuffer());let s='';const CH=0x8000;for(let i=0;i<buf.length;i+=CH)s+=String.fromCharCode.apply(null,buf.subarray(i,i+CH));return {b64:btoa(s),mime:d.mime,err:d.err||''}})()`);
  if (audio) {
    fs.writeFileSync(path.join(OUT, 'audio.webm'), Buffer.from(audio.b64, 'base64'));
  }
  fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({ frames, times, audio: audio ? audio.mime : null, audioErr: audio ? audio.err : 'no audio', errors, scene }, null, 1));
  console.log('scene', scene, '| frames', frames, '| audio', audio ? audio.mime : 'none', '| errors', JSON.stringify(errors));
  if (times.length > 1) { const dts = []; for (let i = 1; i < times.length; i++) dts.push((times[i][0] - times[i - 1][0]) * 1000); dts.sort((a, b) => a - b); console.log('frame dt ms: median', dts[Math.floor(dts.length / 2)].toFixed(1), 'p95', dts[Math.floor(dts.length * 0.95)].toFixed(1), 'max', dts[dts.length - 1].toFixed(1)); }
}
run().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => { try { send && ws && ws.readyState === 1 && await Promise.race([send('Browser.close'), pause(400)]); } catch { } ws && ws.close(); if (edge.exitCode === null) edge.kill(); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 6 }); } catch { } });
