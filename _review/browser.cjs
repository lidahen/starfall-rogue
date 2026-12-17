// Node 22+, Windows Edge. Isolate the game from the user's browser data.
const {spawn}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'starfall-edge-'));
const file=pathToFileURL(path.resolve(__dirname,'../starfall-rogue.html')).href;
const edge=spawn(process.env.EDGE_PATH||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',[
 '--headless=new','--no-first-run','--disable-extensions','--no-default-browser-check','--disable-background-networking','--remote-debugging-port=0','--user-data-dir='+tmp,'about:blank'
],{stdio:'ignore'});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let n=0;n<100;n++){const v=await fn();if(v)return v;await pause(100)}throw Error('timeout: '+fn)}
let ws,send;
async function check(){
 const info=path.join(tmp,'DevToolsActivePort');
 const port=await until(()=>fs.existsSync(info)&&parseInt(fs.readFileSync(info,'utf8')));
 const pages=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
 ws=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
 await new Promise((ok,no)=>{ws.onopen=ok;ws.onerror=no});
 let n=0;const calls=new Map(),errors=[];
 ws.onmessage=({data})=>{const m=JSON.parse(data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description);if(m.id){const f=calls.get(m.id);calls.delete(m.id);if(f)f(m)}};
 send=(method,params={})=>new Promise((ok,no)=>{const id=++n;calls.set(id,m=>m.error?no(Error(m.error.message)):ok(m.result));ws.send(JSON.stringify({method,params,id}))});
 const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,userGesture:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description);return r.result.value};
 await send('Runtime.enable');await send('Page.enable');
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,mobile:true,deviceScaleFactor:1});
 await send('Page.navigate',{url:file});
 await until(()=>ev('typeof ready !== "undefined" && ready'));
assert.equal(await ev('Object.values(art).filter(img=>img.naturalWidth).length'),16); // 15 张原画 + hangar 首页背景
 await until(()=>ev(`Array.from(document.querySelectorAll('#squad img')).filter(img=>img.naturalWidth).length===6`));
 assert.ok(await ev(`pilots.every((_,i)=>{
  selectPilot(i);renderBay();const img=art['pilot'+i],[x,y,w,h]=faceFrames[i];
  if(squad.children[i].firstChild.src!==img.src||$('#portrait').src!==img.src||x<0||y<0||x+w>img.naturalWidth||y+h>img.naturalHeight)return false;
  const sample=document.createElement('canvas');sample.width=116;sample.height=110;
  const ctx=sample.getContext('2d');ctx.scale(2,2);ctx.imageSmoothingQuality=c.imageSmoothingQuality;
  ctx.drawImage(img,x,y,w,h,0,0,58,55);
  wingHUD({pilot:i,sync:0,linkTime:0,radioTime:2.4,line:pilots[i].hello});
  const expected=ctx.getImageData(4,4,108,102).data,actual=c.getImageData(8,1412,108,102).data;
  return expected.reduce((sum,v,j)=>sum+Math.abs(v-actual[j]),0)/expected.length<4;
 })`),'六位搭档的机库、整备与战斗头像一致');
 await ev('selectPilot(0)');
 for(const [width,height] of [[320,568],[390,844]]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,mobile:true,deviceScaleFactor:1});
  assert.ok(await ev(`$('#teamB').click();[3,4,5].every(i=>{squad.children[i].click();return selected===i && squad.children[i].offsetWidth>0 && $('#brief').getBoundingClientRect().bottom<$('p').getBoundingClientRect().top})`));
  await ev(`$('#teamA').click();squad.children[0].click()`);
 }
 async function screenshot(name){
  if(!process.argv.includes('--preview'))return;
  const clip=await ev(`(()=>{const {x,y,width,height}=$('main').getBoundingClientRect();return {x,y,width,height,scale:1}})()`);
  const shot=await send('Page.captureScreenshot',{format:'png',clip});
  fs.writeFileSync(path.resolve(__dirname,'../'+name+'.png'),Buffer.from(shot.data,'base64'));
 }
 await ev('draw()');await screenshot('wing-preview');
 assert.equal(await ev(`squad.children[1].click();selected`),1);
 assert.equal(await ev(`squad.children[2].click();selected`),2);
 assert.ok(await ev(`$('#brief').getBoundingClientRect().bottom<$('p').getBoundingClientRect().top`));
 assert.equal(await ev('go.click(); mode'), 'play');
 assert.equal(await ev('!!track && track.loop'),true);
 assert.ok(await ev(`chargeLink(100);assist.click();player.pilot===2&&player.linkTime>0&&player.sync===0`));
 assert.equal(await ev('score=700;step(.01);mode'),'pick');
 assert.equal(await ev(`$('#cards').children.length`),3);
 assert.ok(await ev(`$('#cards').getBoundingClientRect().bottom < $('main').getBoundingClientRect().bottom`));
 assert.equal(await ev(`$('#cards').children[0].click();upgradeCount`),1);
 const touch=(type,x=195,y=580)=>send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
 await send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
 await touch('touchStart');await touch('touchMove',210,570);await until(()=>ev('!!drag'));
 assert.ok(await ev('player.y>=drag.ty && drag.ty<550'));
 await touch('touchEnd');await until(()=>ev('!drag'));
 assert.equal(await ev('pause.click();mode'),'pause');
 assert.equal(await ev(`$('#music').click();$('#sound').click();!sound&&!music&&!track`),true);
 assert.ok(await ev(`window.confirm=()=>false;$('#restart').click();mode==='pause'&&score===700`));
 assert.ok(await ev(`window.confirm=()=>true;$('#restart').click();mode==='play'&&score===0&&upgradeCount===0`));
 assert.ok(await ev(`for(let i=0;i<6;i++){score=100+i;stop('lost');if(i<5)go.click()}ranking.length===5&&ranking[0].score===105`));
 assert.equal(await ev(`$('#switchPilot').click();mode`),'menu');
 await ev(`go.click();score=1400;step(.01);$('#cards').children[0].click()`);
 assert.ok(await ev(`choices[0][0]===player.pair && !!$('#cards [data-ready]')`));
 assert.equal(await ev(`$('#cards').children[0].click();$('#cards').children.length`),2);
 assert.ok(await ev(`$('#cards').children[0].click();mode==='play'&&!!player.route`));
 assert.ok(await ev(`pause.click();$('#routeSwitch').click();player.route===null`));
 assert.ok(await ev(`$('#routeSwitch').click();!!player.route`));
 await ev(`stop('lost');$('#switchPilot').click()`);
 await ev(`squad.children[0].click();go.click();player.mods=Object.fromEntries(pool.map(([id])=>[id,12]));pause.click()`);
 for(const [width,height] of [[390,844],[320,568],[1366,768]]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,mobile:width<500,deviceScaleFactor:1});
  const box=await ev(`['p','#routeSwitch','#ranking','#go'].map(s=>{const e=$(s),r=e.getBoundingClientRect();return [r.top,r.bottom]})`);
  assert.ok(box[2][1]<box[3][0]);
  console.log(width,box);
  assert.ok(box[0][1]<box[1][0]&&box[1][1]<box[2][0]);
 }
 await send('Emulation.setDeviceMetricsOverride',{width:480,height:760,mobile:true,deviceScaleFactor:1});
 assert.ok(await ev(`go.click();player.mods={};player.x=240;player.y=500;spawned=3;enemies=[];
 for(let i=0;i<3;i++){spawn();let e=enemies.at(-1);e.x=e.base=110+i*130;e.y=190+i*80;e.hp=12;e.maxHp=12;}
 orbs=Array.from({length:32},(_,i)=>({x:36+58*(i%8),y:195+96*Math.floor(i/8)+24*Math.cos(i),vx:0,vy:90}));
 pulse.click();ring.age=.16;shake=0;mode='pause';draw();ring.cleared>0&&ring.hits>0`));
 await screenshot('pulse-preview');
 await ev(`mode='play';player.mods={};cycle=2;wave=3;makeWavePlan();eventPick('lane')`);
 assert.ok(await ev(`$('#cards').children.length===2 && $('#pick h2').textContent==='选择航线'`));
 assert.ok(await ev(`$('#cards').children[1].click();!!player.mission && mode==='play'`));
 assert.ok(await ev(`eventPick('awake');$('#cards').children[1].click();player.awake==='mirror'`));
 await ev(`player.rerolls=1;offer()`);
 assert.ok(await ev(`!$('#reroll').hidden && $('#reroll').getBoundingClientRect().bottom<$('main').getBoundingClientRect().bottom`));
 assert.ok(await ev(`$('#reroll').click();player.rerolls===0&&$('#reroll').hidden`));
 const before=await ev('archive.dust');
 await ev(`cycle=2;wave=1;stop('lost')`);
 assert.equal(await ev('archive.dust'),before+31,'首次击破旗舰和白凛觉醒');
 assert.ok(await ev(`archive.logs[0].branches.includes(1)&&$('#ranking').getBoundingClientRect().bottom<go.getBoundingClientRect().top`),'结算奖励和重试按钮');
 await ev(`$('#switchPilot').click();squad.children[0].click();voice.click();voice.click()`);
 assert.equal(await ev('archive.dust'),before+16);
 assert.ok(await ev(`archive.voices.length===1&&$('#quote').textContent.includes(greetings[0])`));
 await ev(`archive.dust=220;$('#outfit').click()`);
 for(const [width,height] of [[320,568],[390,844],[1366,768]]){
  await send('Emulation.setDeviceMetricsOverride',{width,height,mobile:width<500,deviceScaleFactor:1});
  assert.ok(await ev(`bay.open&&bay.scrollWidth<=bay.clientWidth+1&&$('#badges').children.length===3`),'整备面板不能横向溢出');
 }
 for(let i=0;i<6;i++){
  assert.equal(await ev('selected'),i);
  await ev(`$('#skin').click();$('#skin').click();$('#skin').click();$('#kit'+(1+selected%2)).click()`);
  assert.ok(await ev(`archive.logs[selected].painted&&archive.logs[selected].kit===1+selected%2&&getComputedStyle(squad.children[selected].firstChild).filter!=='none'`),'涂装和配置');
  await ev(`$('#nextPilot').click()`);
 }
 assert.equal(await ev('archive.dust'),0,'每个涂装独立扣费，配置只扣一次');
 assert.ok(await ev(`$('#greeting').click();archive.logs[0].original`));
 await ev(`$('#greeting').click();$('#back').click()`);
 await send('Page.navigate',{url:'about:blank'});
 await until(()=>ev(`location.href==='about:blank'`));
 await send('Page.navigate',{url:file});
 await until(()=>ev('typeof ready !== "undefined" && ready'));
 assert.ok(await ev(`archive.dust===0&&ranking.length===5&&!voice.disabled&&archive.logs.every((l,i)=>l.painted&&l.kit===1+i%2)`));
 assert.ok(await ev(`squad.children[0].click();go.click();draw();player.painted&&player.kit===1&&player.line===greetings[0]`));
 assert.ok(await ev(`stop('lost');$('#switchPilot').click();squad.children[1].click();$('#outfit').click();$('#greeting').disabled`));
 assert.ok(await ev(`$('#kit0').click();$('#skin').click();$('#back').click();go.click();!player.painted&&!player.kit&&player.line===pilots[1].hello`));
 assert.ok(await ev(`(()=>{
  const near=[100,140,180].map((x,i)=>({x,y:740+i*20}));
  const groups=breachWarnings([...near,{type:'cargo',x:300,y:790},{x:360,y:100}]);
  return groups.length===2&&groups[0].x===180&&groups[0].count===2&&groups[1].x===100;
 })()`),'预警按越界时间聚合，运输舰和远处目标不参与');
 assert.ok(await ev(`(()=>{
  stop('lost');$('#switchPilot').click();selectPilot(3);go.click();chargeLink(100);draw();assist.click();
  if(!assist.getAttribute('aria-label').includes('机体完好')||player.sync!==100)return false;
  player.hp--;draw();if(!assist.getAttribute('aria-label').includes('已就绪'))return false;
  assist.click();if(player.hp!==5||player.sync!==0)return false;
  stop('lost');$('#switchPilot').click();selectPilot(0);go.click();grantShield(4);chargeLink(100);draw();assist.click();
  if(!assist.getAttribute('aria-label').includes('护盾已满')||player.sync!==100)return false;
  hurt();draw();return assist.getAttribute('aria-label').includes('已就绪');
 })()`),'白凛、青禾满同步保留和恢复可用');
 assert.ok(await ev(`(()=>{
  const boss={x:240,y:124,hp:50,maxHp:100,boss:true,round:0};
  for(const move of ['gate','gate','eclipse','eclipse']){
   boss.nextMove=move;const label=volleyLabel(boss),right=label.includes('偏右');
   if(!right&&!label.includes('偏左'))return false;
   orbs=[];enemyVolley(boss);
   const gap=(right?1:-1)*(move==='gate'?.19:.39);
   const clearance=a=>Math.min(...orbs.map(o=>Math.abs(Math.atan2(o.vx,o.vy)-a)));
   if(clearance(gap)<.18||clearance(-gap)>.15)return false;
  }
  return true;
 })()`),'缺口预告和实际空隙方向一致');
 assert.ok(await ev(`(()=>{
  shake=0;spawned=1;orbs=[{x:200,y:450}];sparks=[{x:199,y:449,color:'#00ff00',life:1}];
  const saved=c.save,restored=c.restore;let depth=0,balanced=true;
  c.save=function(){depth++;saved.call(c)};c.restore=function(){if(--depth<0)balanced=false;restored.call(c)};
  try{draw();const [r,g,b]=c.getImageData(400,900,1,1).data;
   if(r<240||g<220||b<190)return false;
   const state=mode;mode='menu';draw();mode=state;return balanced&&depth===0;
  }finally{c.save=saved;c.restore=restored}
 })()`),'敌弹置于粒子上方，战斗和菜单的画布状态平衡');
 await send('Emulation.setDeviceMetricsOverride',{width:320,height:568,mobile:true,deviceScaleFactor:1});
 await ev(`play();wave=4;score=760;offer()`);
 const tapFirstCard=async()=>{
  const [x,y]=await ev(`(()=>{const r=$('#cards button').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
  await touch('touchStart',x,y);await touch('touchEnd');
 };
 assert.ok(await ev(`$('#mark').textContent.includes('1/2')`));
 await tapFirstCard();await until(()=>ev(`$('#mark').textContent.includes('2/2')&&choices[0][0]===player.pair`));
 await tapFirstCard();await until(()=>ev('!!player.pending'));
 await tapFirstCard();await until(()=>ev(`mode==='play'&&!!player.route&&next===2100&&score===760`));
 const tapUI=async selector=>{
  const [x,y,visible]=await ev(`(()=>{const b=$(${JSON.stringify(selector)});b.scrollIntoView({block:'center'});const r=b.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return [x,y,b.contains(document.elementFromPoint(x,y))]})()`);
  assert.ok(visible,selector);await touch('touchStart',x,y);await touch('touchEnd');
 };
 await ev(`stop('lost');$('#switchPilot').click()`);
 const originalScores=await ev('localStorage.starfallScores');
 assert.ok(await ev(`$('#outfit').getBoundingClientRect().right<$('#mission').getBoundingClientRect().left&&$('#mission').getBoundingClientRect().right<$('nav').getBoundingClientRect().left`),'机库航线入口不遮挡整备和音效');
 await tapUI('#mission');await until(()=>ev('dispatch.open'));
 await tapUI('#dispatchList button:nth-child(2)');await until(()=>ev(`mission==='voyage'&&!dispatch.open`));
 await tapUI('#go');await until(()=>ev(`mode==='play'`));
 await ev(`player.credits=26;toggle()`);
 assert.ok(await ev(`$('b').getBoundingClientRect().bottom<$('#store').getBoundingClientRect().top&&$('#store').getBoundingClientRect().bottom<$('p').getBoundingClientRect().top`),'商店与得分和说明不重叠');
 await tapUI('#store');await until(()=>ev('dispatch.open'));
 await tapUI('#dispatchList button:nth-child(5)');await until(()=>ev('player.credits===0&&player.relics.length===1'));
 await tapUI('#dismiss');await until(()=>ev('!dispatch.open'));
 assert.ok(await ev(`go.click();cycle=5;wave=4;makeWavePlan();finishWave();mode==='win'&&archive.cleared&&board.length===1&&!$('#switchPilot').hidden`));
 assert.equal(await ev('localStorage.starfallScores'),originalScores);
 await send('Page.navigate',{url:'about:blank'});await until(()=>ev(`location.href==='about:blank'`));
 await send('Page.navigate',{url:file});await until(()=>ev('typeof ready !== "undefined" && ready'));
 assert.ok(await ev(`archive.cleared&&archive.voyageBoard[0].win`));
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'m',code:'KeyM'});await until(()=>ev('dispatch.open'));
 await tapUI('#dispatchList button:nth-child(5)');await until(()=>ev(`mission==='secret'`));
 assert.ok(await ev(`go.click();delay=0;step(.01);draw();wave===4&&flagship==='零界幽灵'`));
 assert.ok(await ev(`stop('lost');$('#switchPilot').click();$('#mission').click();$('#dispatchList').children[3].click();$('#dispatchList').children[2].click();go.click();delay=0;step(.01);draw();mission==='practice'&&enemies.length===2`));
 assert.ok(await ev(`stop('lost');$('#switchPilot').click();$('#mission').click();$('#dispatchList').children[2].click();go.click();mission==='daily'&&day===today()`));
 assert.deepEqual(errors,[]);console.log('PASS Edge: portraits, support, pulse, audio, cards, touch, pause, restart, ranking, gear and persistence');
}
check().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 if(send&&ws.readyState===1)await Promise.race([send('Browser.close'),pause(500)]);
 ws?.close();if(edge.exitCode===null)edge.kill();
 if(path.dirname(tmp)===os.tmpdir()&&path.basename(tmp).startsWith('starfall-edge-')){
  try{fs.rmSync(tmp,{recursive:true,force:true,maxRetries:6})}catch{console.warn('Temporary profile still in use',tmp)}
 }
});
