// Deterministic regression cases run against the embedded game script.
const assert = require('node:assert/strict');
const {build} = require('./sim');
let passed = 0;
const frames = (g,n) => {for(let i=0;i<n;i++)g.step(1/60)};
function test(name, fn) {
  const g=build(7);g.play();fn(g,g.get().player);passed++;console.log('PASS',name);
}
function enemy(x,y,hp=4){return {x,y,base:x,hp,maxHp:hp,r:17,phase:1,fire:99,age:0}}
test('开局阈值及多次升级',(g,p)=>{
  assert.deepEqual([0,1,2,3,4].map(g.upgradeThreshold),[700,1400,2100,3100,4100]);
  g.setScore(2100);frames(g,1);
  for(let i=0;i<3;i++){assert.equal(g.get().mode,'pick');g.choose(0)}
  assert.equal(g.get().next,3100);assert.equal(g.get().upgradeCount,3);
});
test('首轮第三波末同时达标和补给，连续显示进度并保留配对',(g,p)=>{
  g.setWave(3);g.get().wavePlan[3]=1;g.setDelay(0);frames(g,1);
  g.setScore(660);g.get().enemies[0].hp=0;frames(g,1);
  const mark=()=>g.document.querySelector('#mark').textContent,points=g.get().score;
  assert.ok(points>=700&&points<1400);assert.match(mark(),/1\/2/);
  g.choose(0);assert.match(mark(),/2\/2/);assert.ok(p.pair);assert.equal(g.get().choices[0][0],p.pair);
  g.choose(0);assert.equal(g.get().score,points);assert.equal(g.get().next,2100);
});
test('首轮极低分保底，不凭空发分',(g,p)=>{
  g.setWave(3);g.get().wavePlan[3]=1;g.setDelay(0);frames(g,1);g.get().enemies[0].hp=0;frames(g,1);
  const points=g.get().score;assert.ok(points<700);assert.equal(g.get().wave,4);
  g.choose(0);assert.equal(g.get().mode,'pick');g.choose(0);assert.equal(g.get().mode,'play');
  assert.equal(g.get().score,points);assert.equal(g.get().upgradeCount,2);assert.equal(g.get().next,2100);
});
test('伤害软上限与旗舰成长',(g,p)=>{
  assert.equal(g.shotDamage(1),1.12);assert.equal(g.shotDamage(9)-g.shotDamage(8),.5);
  assert.deepEqual([1,2,3,4,5].map(g.bossHealth),[120,279,432,670,1039]);
  assert.equal(g.bossHealth(8)-g.bossHealth(7),950);
  p.mods.power=9;frames(g,1);assert.equal(g.get().shots[0].damage,g.shotDamage(9));
});
test('卡牌不重复且候选不足时可用',(g,p)=>{
  assert.equal(g.pool.length,19);
  for(let i=0;i<60;i++){
    const valid=g.pool.filter(([id,,cap])=>(p.mods[id]||0)<cap&&!(id==='armor'&&p.mods.armor>=4&&p.hp===9));
    g.offer();const ids=g.get().choices.map(c=>c[0]);assert.equal(ids.length,Math.min(3,valid.length));
    assert.equal(new Set(ids).size,ids.length);assert.ok(ids.every(id=>valid.some(c=>c[0]===id)));g.choose(i%ids.length);
  }
  p.hp=4;
  g.pool.splice(0,g.pool.length,...g.pool.filter(c=>['armor','power'].includes(c[0])));
  g.offer();assert.equal(g.get().choices.length,2);g.choose(1);g.pool.length=0;g.offer();assert.equal(g.get().mode,'play');
  p.mods.unknown=1;g.stop('pause');assert.equal(g.get().mode,'pause');
});
test('护盾分批过期、受击消耗与再生',(g,p)=>{
  g.grantShield(2);g.updateShield(6);g.grantShield(1);g.hurt();assert.equal(p.hp,5);assert.equal(p.shield,2);
  g.updateShield(6);assert.equal(p.shield,1);g.updateShield(6);assert.equal(p.shield,0);
  p.mods.recovery=2;g.updateShield(16);assert.equal(p.shield,1);g.grantShield(10);assert.equal(p.shield,4);
});
test('受击、无伤和额外生命上限',(g,p)=>{
  g.hurt();g.finishWave();assert.equal(p.hp,4);assert.equal(g.get().score,0);
  g.finishWave();assert.equal(p.hp,5);assert.equal(g.get().score,60);
  p.mods.armor=4;p.hp=7;g.finishWave();assert.equal(p.hp,7);
});
test('无敌撞机无击杀或得分',(g,p)=>{
  p.inv=1.5;p.fire=1;g.get().enemies.push(enemy(p.x,p.y));frames(g,1);
  assert.equal(g.get().enemies.length,1);assert.equal(p.hp,5);assert.equal(g.get().score,0);
});
test('脉冲清弹边界、伤害和冷却',(g,p)=>{
  p.mods.slow=1;const s=g.get();
  for(const d of [10,260,261,311])s.orbs.push({x:p.x,y:p.y-d,vx:0,vy:0});
  s.enemies.push(enemy(p.x,p.y-110),enemy(p.x,p.y-300));g.blast();g.blast();
  assert.equal(g.get().orbs.length,2);assert.equal(g.get().orbs[0].slow,1.5);assert.ok(!g.get().orbs[1].slow);
  assert.equal(s.enemies[0].hp,2);assert.equal(s.enemies[1].hp,4);assert.equal(p.cool,12);
});
test('跨选卡持续移动与松键',(g,p)=>{
  const e={code:'KeyW',preventDefault(){}};g.win.onkeydown(e);frames(g,20);const y=p.y;
  g.offer();g.choose(0);frames(g,20);assert.ok(p.y<y);
  g.offer();g.win.onkeyup(e);g.choose(0);const y2=p.y;frames(g,10);assert.equal(y2,p.y);
});
test('触屏偏移、限速、跨选卡和后台暂停',(g,p)=>{
  const ev={pointerId:3,pointerType:'touch',clientX:240,clientY:625};g.canvas.onpointerdown(ev);
  frames(g,1);assert.ok(p.y>610);frames(g,10);assert.equal(p.y,535);g.offer();g.choose(0);
  g.canvas.onpointermove({...ev,clientX:300});frames(g,10);assert.equal(p.x,300);
  g.canvas.onpointercancel(ev);g.document.hidden=true;g.document.onvisibilitychange();assert.equal(g.get().mode,'pause');g.document.hidden=false;
});
test('随机编队、穿梭与环形敌人',(g,p)=>{
  const first=JSON.stringify(g.get().formations),types=new Set();
  for(let i=1;i<=8;i++){g.setCycle(i);for(const e of g.get().formations.flat())types.add(e.type)}
  assert.notEqual(JSON.stringify(g.get().formations),first);assert.ok(types.has('weaver')&&types.has('ring'));
  g.enemyVolley({...enemy(100,100),type:'ring'});assert.equal(g.get().orbs.length,8);
});
test('旗舰蓝盾期同时抵挡脉冲与齐射',(g,p)=>{
  const boss={...enemy(240,60,120),boss:true,r:51};g.get().enemies.push(boss);p.y=180;
  g.blast();g.advance({x:240,y:120,a:0,speed:600,hit:new Set(),damage:2,pierce:0},1/60);
  assert.equal(boss.hp,120);boss.y=100;p.cool=0;g.blast();assert.equal(boss.hp,112);
});
test('旗舰核心可命中，两种弹幕，轮次记录',(g,p)=>{
  g.setWave(4);g.setDelay(0);frames(g,1);const boss=g.get().enemies[0];assert.equal(boss.maxHp,120);
  boss.y=124;g.advance({x:boss.x,y:184,a:0,speed:600,hit:new Set(),damage:2,pierce:0},1/60);assert.equal(boss.hp,117);
  g.enemyVolley(boss);assert.equal(g.get().orbs.length,5);assert.equal(boss.lastMove,'fan');
  g.enemyVolley(boss);assert.notEqual(boss.lastMove,'fan');
  g.draw();boss.hp=0;frames(g,1);assert.equal(g.get().bestCycle,2);assert.equal(g.get().wave,1);
});
test('普通波和旗舰战均为固定弹道，旧改装无效',(g,p)=>{
  assert.ok(!g.pool.some(card=>card[0]==='seek'));
  p.mods.seek=2;
  for(const wave of [1,4]){
    g.setWave(wave);p.fire=0;g.get().shots.length=0;
    g.get().enemies.push({...enemy(340,130,999),boss:wave===4});frames(g,12);
    assert.ok(g.get().shots.length>=2);
    for(const s of g.get().shots){assert.equal(s.a,0);assert.equal(Math.abs(s.x-p.x),9)}
    g.get().enemies.length=0;
  }
});
test('重拍齐射按等级触发双倍伤害',(g,p)=>{
  for(const level of [1,2]){
    p.mods.salvo=level;
    for(let i=1;i<=6-level;i++){
      p.fire=0;frames(g,1);assert.equal(g.get().shots.at(-1).damage,i===6-level?2:1);
    }
  }
});
test('击毁充能、护盾上限、暂停和再次出击',(g,p)=>{
  for(let i=0;i<10;i++)g.get().enemies.push(enemy(120,200,0));frames(g,1);
  assert.equal(p.sync,100);g.grantShield(4);g.support();assert.equal(p.sync,100);
  g.updateShield(12);g.toggle();g.support();assert.equal(p.casts,0);g.toggle();g.support();g.support();
  assert.equal(p.shield,1);assert.equal(p.casts,1);assert.equal(p.sync,0);
  g.stop('lost');g.play();assert.equal(g.get().player.casts,0);
});
test('绯焰加速和夜璃减速持续四秒',()=>{
  for(const i of [1,2]){
    const g=build(10);g.selectPilot(i);g.play();g.setDelay(90);
    const p=g.get().player;assert.equal(p.pilot,i);g.chargeLink(100);g.support();
    const o={x:50,y:100,vx:0,vy:100};g.get().orbs.push(o);g.step(.01);
    assert.ok(Math.abs(p.fire-(.145*(i===1?.7:1)-.01))<1e-8);
    assert.ok(Math.abs(o.y-(i===2?100.45:101))<1e-8);
    frames(g,240);assert.equal(p.linkTime,0);const y=o.y;g.step(.01);assert.equal(o.y-y,1);
  }
});
test('脉冲反馈统计只计算实际清除和震伤的目标',(g,p)=>{
  g.get().enemies.push(enemy(240,500),enemy(240,100));
  for(const y of [300,500,550])g.get().orbs.push({x:240,y,vx:0,vy:0});
  g.blast();assert.equal(g.pulseState().cleared,2);assert.equal(g.pulseState().hits,1);
  assert.equal(p.inv,.45);g.draw();frames(g,85);assert.equal(g.pulseState(),null);
});
test('首轮配对可拒绝，暂停切换不重置资源',(g,p)=>{
  const key=code=>g.win.onkeydown({code,preventDefault(){}});
  g.setScore(1400);frames(g,1);key('Digit1');
  assert.ok(p.pair);assert.equal(g.get().choices[0][0],p.pair);
  key('Digit1');assert.ok(p.pending);key('Digit2');assert.equal(p.route,null);
  p.cool=6;g.toggle();key('KeyF');assert.ok(p.route);assert.equal(p.cool,6);
  g.toggle();g.finishWave();assert.ok(p.route);g.stop('lost');g.play();assert.equal(g.get().player.route,null);
});
test('星云风暴仅第三次外侧弹分裂，碎片不递归',(g,p)=>{
  p.mods={multi:3,nova:2};p.route='storm';p.volleys=2;frames(g,1);
  const shots=g.get().shots;assert.equal(shots.filter(s=>s.split).length,2);
  const b=shots[0];g.get().enemies.push(enemy(b.x,b.y-8,99));frames(g,1);
  assert.ok(g.get().shots.some(s=>s.a===.85&&!s.split));assert.equal(p.fragments.length,0);
});
test('红莲狂潮重拍收束，同次多弹只计一次核心命中',(g,p)=>{
  p.mods={rate:3,salvo:2};p.route='rush';p.salvos=3;frames(g,1);
  assert.equal(g.get().shots[0].x,p.x-2.5);
  g.get().enemies.push({...enemy(240,124,100),boss:true,r:51,open:true});
  const hit=beat=>g.advance({x:240,y:180,a:0,speed:680,damage:1,hit:new Set(),pierce:0,beat},1/60);
  hit(1);hit(1);assert.ok(!p.early);hit(2);assert.ok(p.early);
  hit(2);assert.ok(p.coreUsed);
  p.salvos=2;p.fire=0;frames(g,1);assert.equal(p.early,false);assert.ok(g.get().shots.at(-1).heavy);
});
test('绝对领域耗盾扩圈，受击破盾单独清弹',(g,p)=>{
  p.mods={shield:2,recovery:2};p.route='field';g.grantShield(2);
  const orb=y=>({x:p.x,y:p.y-y,vx:0,vy:0});g.get().orbs.push(orb(300));g.blast();
  assert.equal(g.pulseState().cleared,1);assert.equal(p.shield,1);assert.ok(!p.counter);
  p.inv=0;g.get().orbs.push(orb(0),orb(92),orb(114));frames(g,1);
  assert.equal(p.blocked,1);assert.equal(p.loss.direct,0);assert.equal(g.get().orbs.length,1);
});
test('33 毫秒内穿过外圈与拆帧一致，擦边只计一次',(g,p)=>{
  for(const steps of [1,2]){
    p.inv=0;p.graze=0;
    for(const offset of [23.9,24,24.1])g.get().orbs.push({x:p.x+offset,y:p.y-4,vx:0,vy:8/.033});
    for(let i=0;i<steps;i++)g.step(.033/steps);
    assert.equal(p.graze,2);g.step(.033);assert.equal(p.graze,2);
    g.get().orbs.length=0;
  }
});
test('战机横移时按相对轨迹判定，穿过内圈优先受击',(g,p)=>{
  p.inv=0;g.key('KeyD',true);
  g.get().orbs.push({x:p.x+5.4,y:p.y+13.5,vx:0,vy:0});
  g.step(.033);assert.equal(p.loss.direct,1);assert.equal(p.bestGraze,0);
  p.inv=0;g.get().orbs.push({x:p.x+5.4,y:p.y+14,vx:0,vy:0});
  g.step(.033);assert.equal(p.loss.direct,1);assert.equal(p.graze,0);
  g.step(.033);g.step(.033);assert.equal(p.graze,1);
});
test('擦弹离圈计数，重复接近、无敌、命中和清屏不计',(g,p)=>{
  const add=()=>{const o={x:p.x+20,y:p.y,vx:0,vy:0};g.get().orbs.push(o);return o};
  let o=add();g.step(.033);assert.equal(p.graze,0);o.x+=6;g.step(.033);assert.equal(p.graze,1);
  o.x-=6;frames(g,1);o.x+=6;frames(g,1);assert.equal(p.graze,1);
  o=add();frames(g,1);o.x=p.x;frames(g,1);assert.equal(p.graze,0);assert.equal(p.loss.direct,1);
  o=add();frames(g,1);p.inv=0;o.x+=6;frames(g,1);assert.equal(p.graze,0);
  add();frames(g,1);g.blast();frames(g,1);assert.equal(p.graze,0);assert.equal(p.bestGraze,1);
  assert.equal(p.sync,0);assert.equal(g.get().score,0);
});
test('突破跨波清零，第三轮两架触发，连漏受无敌保护',(g,p)=>{
  const leak=n=>{for(let i=0;i<n;i++)g.get().enemies.push(enemy(60,796));frames(g,1)};
  g.setCycle(2);leak(2);assert.equal(p.hp,5);g.finishWave();leak(1);assert.equal(p.hp,5);
  leak(2);assert.equal(p.hp,4);g.finishWave();p.inv=0;g.setCycle(3);leak(4);
  assert.equal(p.loss.leak,2);assert.equal(p.hp,3);assert.match(p.alert,/抵消/);
});
test('碰撞摧毁不计分、不充能，复盘区分实际掉血',(g,p)=>{
  g.get().enemies.push({...enemy(p.x,p.y,100),elite:true});frames(g,1);
  assert.equal(p.loss.ram,1);assert.equal(p.rammed,1);assert.equal(p.sync,0);
  for(const k of ['score','kills','combo'])assert.equal(g.get()[k],0);
  g.stop('lost');assert.match(g.document.querySelector('p').textContent,/最后掉血 · 碰撞/);
});
function eventAfter(g,wave){
  g.setCycle(2);g.setWave(wave);g.get().wavePlan[wave]=1;g.setDelay(0);frames(g,1);
  g.get().enemies[0].hp=0;frames(g,1);assert.equal(g.get().mode,'pick');
}
test('航线选择优先于同帧改装，金色运输舰离场不算突破',(g,p)=>{
  g.setScore(660);eventAfter(g,2);assert.equal(p.event,'lane');g.pickAction(0);
  assert.equal(g.get().mode,'pick');assert.equal(g.get().upgradeCount,0);g.choose(0);
  assert.equal(g.get().formations[3].filter(e=>e.type==='cargo').length,1);
  const cargo={...enemy(p.x,p.y),type:'cargo',fire:0};g.get().enemies.push(cargo);p.fire=9;
  frames(g,1);assert.equal(p.hp,5);cargo.y=796;frames(g,1);assert.equal(p.leaks,0);
  g.get().enemies.push({...enemy(80,240,0),type:'cargo'});const n=g.get().drops.length;
  frames(g,1);assert.equal(g.get().drops.length,n+1);
});
test('精英编队与刷新券，换卡保留分数和改装次数',(g,p)=>{
  eventAfter(g,2);g.pickAction(1);
  for(const type of ['guard','elite'])assert.equal(g.get().formations[3].filter(e=>e.type===type).length,2);
  for(let i=0;i<2;i++)g.get().enemies.push({...enemy(60,90,0),type:p.mission.type});
  frames(g,1);assert.equal(p.rerolls,1);g.offer();const old=g.get();g.reroll();
  assert.equal(p.rerolls,0);assert.equal(g.get().score,old.score);assert.equal(g.get().upgradeCount,old.upgradeCount);
  assert.ok(g.get().choices.some(c=>!old.choices.includes(c)));const cards=g.get().choices;g.reroll();assert.equal(g.get().choices,cards);
});
test('护盾舰范围减伤不叠加，失去保护后恢复',(g,p)=>{
  p.mission={type:'guard',count:0};const a=enemy(200,180,10);const b={...enemy(110,180),type:'guard'};
  g.get().enemies.push(a,b,{...b});g.draw();
  const hit=()=>g.advance({x:200,y:200,a:0,speed:600,damage:4,pierce:0,hit:new Set()},1/60);
  hit();assert.equal(a.hp,8);b.hp=0;g.get().enemies[2].x=450;hit();assert.equal(a.hp,4);
});
function awaken(g,p,pilot,index){
  p.pilot=pilot;eventAfter(g,4);assert.equal(p.event,'awake');g.pickAction(index);
  assert.equal(g.get().cycle,3);assert.equal(g.get().mode,'play');p.inv=0;g.chargeLink(100);g.support();
}
test('白凛长明镜仅延长支援盾，短盾先到期',(g,p)=>{
  awaken(g,p,0,1);g.grantShield();g.updateShield(13);assert.equal(p.shield,1);assert.equal(p.shieldTimes[0],7);
  g.stop('lost');g.play();assert.equal(g.get().player.awake,null);
});
test('白凛霜环仅减速附近敌弹',(g,p)=>{
  awaken(g,p,0,0);const orb=d=>({x:p.x+d,y:p.y,vx:0,vy:20});const a=orb(75),b=orb(165);
  g.get().orbs.push(a,b);g.hurt();assert.equal(a.frost,1.5);assert.ok(!b.frost);
});
test('绯焰余焰单次延长最多 2 秒',(g,p)=>{
  awaken(g,p,1,0);g.get().enemies.push({...enemy(240,124,999),boss:true,r:51});
  for(let i=0;i<40;i++)g.advance({x:240,y:182,a:0,speed:600,damage:1,pierce:0,hit:new Set()},1/60);
  assert.equal(p.extension,2);assert.ok(Math.abs(p.linkTime-6)<1e-6);
});
test('绯焰流火展开后方向固定',(g,p)=>{
  awaken(g,p,1,1);p.fire=0;frames(g,1);const s=g.get().shots[0];assert.equal(s.a,-.07);
  p.linkTime=0;g.get().enemies.push(enemy(80,90));frames(g,15);assert.equal(s.a,-.07);
});
test('夜璃回响同一秒多次擦弹只充能一次',(g,p)=>{
  awaken(g,p,2,0);for(let i=0;i<3;i++)g.get().orbs.push({x:p.x+22,y:p.y,vx:120,vy:0});
  frames(g,4);assert.equal(p.sync,5);assert.equal(p.graze,3);
});
test('夜璃暮光逐渐恢复速度，弹道方向不变',(g,p)=>{
  awaken(g,p,2,1);p.linkTime=.01;const o={x:50,y:100,vx:0,vy:60};g.get().orbs.push(o);
  frames(g,1);assert.ok(Math.abs(o.y-100.45)<1e-6);frames(g,121);assert.equal(p.tail,0);assert.equal(o.x,50);
});
test('第二轮起半血预告，环形与扇形缺口不追踪',(g,p)=>{
  for(const cycle of [2,3]){
    g.setCycle(cycle);g.setWave(4);const boss={...enemy(240,124,50),maxHp:100,boss:true,r:51,round:1,fire:0};
    g.get().enemies.splice(0,99,boss);g.get().orbs.length=0;frames(g,1);assert.ok(boss.phaseNotice>0&&boss.fire>1);g.draw();
    const expected={twins:6,fan:7,cross:6,rain:7,gate:8,eclipse:13,spiral:12,ring:14};
    const seen=new Set();let gap=0;
    for(let i=0;i<18;i++){
      boss.fire=.7;frames(g,1);const plan=boss.nextMove;assert.ok(plan);assert.notEqual(plan,boss.lastMove);
      g.get().orbs.length=0;g.enemyVolley(boss);assert.equal(boss.lastMove,plan);
      assert.equal(g.get().orbs.length,expected[plan]);seen.add(plan);
      if(plan==='eclipse'||plan==='gate'){assert.notEqual(boss.gapSide,gap);gap=boss.gapSide}
      const b=g.get().orbs[0],v=[b.vx,b.vy];p.x=30;frames(g,5);assert.deepEqual([b.vx,b.vy],v);
      if(i%6===5){assert.equal(seen.size,6);seen.clear()}
    }
  }
});
test('青禾满血保留同步，急救和复位分别生效',(g,p)=>{
  awaken(g,p,3,0);assert.equal(p.sync,100);p.hp=2;g.support();assert.equal(p.hp,4);
  p.awake='reboot';p.cool=8;g.chargeLink(100);g.support();assert.equal(p.cool,4);assert.equal(p.hp,5);
});
test('曦羽的僚机使用固定直射与独立穿透',(g,p)=>{
  awaken(g,p,4,0);p.fire=0;frames(g,1);g.draw();
  const wings=g.get().shots.slice(-2);assert.equal(wings[1].x-wings[0].x,60);assert.ok(wings.every(s=>s.a===0));
  p.awake='line';p.fire=0;frames(g,1);assert.ok(g.get().shots.slice(-2).every(s=>s.pierce===1&&s.a===0));
});
test('星绫跃迁移速、虚步无敌与逐星减冷却上限',(g,p)=>{
  awaken(g,p,5,0);assert.equal(p.inv,1.1);const x=p.x;g.key('KeyD',true);frames(g,1);
  assert.ok(Math.abs(p.x-x-7.7)<.001);g.clearKeys();p.inv=0;p.awake='drift';p.cool=9;
  for(let i=0;i<9;i++)g.get().orbs.push({x:p.x+20,y:p.y,vx:180,vy:0});
  frames(g,3);assert.equal(p.extension,3);assert.ok(Math.abs(p.cool-5.95)<.001);
});
test('星尘只计已完成波次，暂停不发放，同局不重复，首胜仅一次',()=>{
  const storage={},g=build(3,storage),balance=()=>JSON.parse(storage.starfallHangar).dust;
  g.play();g.finishWave();g.toggle();assert.equal(storage.starfallHangar,undefined);
  g.toggle();g.stop('lost');g.stop('lost');assert.equal(balance(),2);
  for(const expected of [28,44]){
    g.play();for(let i=0;i<4;i++)g.finishWave();g.stop('lost');assert.equal(balance(),expected);
  }
});
test('机库存档不可写时提示并允许重试',()=>{
  const g=build(7,Object.freeze({}));g.play();g.finishWave();g.stop('lost');
  assert.match(g.document.querySelector('#ranking').textContent,/进度未保存/);
  g.play();assert.equal(g.get().mode,'play');
});
test('六位搭档独立记录首次支援和双觉醒，重复达成不再发奖',()=>{
  const storage={};
  for(let i=0;i<6;i++){
    const g=build(11,storage);g.selectPilot(i);
    for(const branch of [0,1,1]){
      g.play();const p=g.get().player;p.hp=3;g.chargeLink(100);g.support();
      g.eventPick('awake');g.pickAction(branch);g.stop('lost');
    }
    const data=JSON.parse(storage.starfallHangar),log=data.logs[i];
    assert.deepEqual(log.branches,[0,1]);assert.equal(log.casts,3);assert.equal(log.runs,3);
    assert.equal(data.dust,(i+1)*15);
  }
});
test('旧机库存档升级保留余额、对白、首胜与排行榜',()=>{
  const storage={starfallHangar:JSON.stringify({version:1,dust:53,voices:[2],firstBoss:true,lastRun:'old'}),starfallScores:'[{"score":700,"cycle":2}]'};
  const g=build(9,storage);g.selectPilot(2);g.play();assert.match(g.get().player.line,/日出/);
  g.setWave(4);g.finishWave();g.stop('lost');const data=JSON.parse(storage.starfallHangar);
  assert.equal(data.version,2);assert.equal(data.dust,69);assert.deepEqual(data.voices,[2]);
  assert.equal(JSON.parse(storage.starfallScores)[0].score,700);
});
test('未知版本不被覆盖，临时进度仍能结算',()=>{
  const storage={starfallHangar:'{"version":9}'};const g=build(9,storage);
  g.play();g.stop('lost');assert.equal(storage.starfallHangar,'{"version":9}');
  assert.match(g.document.querySelector('#ranking').textContent,/进度未保存/);
});
test('标准、疾行、强袭同时影响键盘、拖动与射速，暂停恢复不叠加',()=>{
  const storage={};const seed=build(9,storage);seed.play();seed.stop('lost');
  const data=JSON.parse(storage.starfallHangar);data.kits=[0,1,2];
  for(const [id,speed,rate] of [[0,1,1],[1,1.1,.9],[2,.9,1.1]]){
    data.logs[0].kit=id;storage.starfallHangar=JSON.stringify(data);
    const g=build(9,storage);g.play();g.toggle();g.toggle();const p=g.get().player;
    g.key('KeyD',true);g.step(.01);g.clearKeys();
    assert.ok(Math.abs(p.x-240-3.3*speed)<1e-6);assert.ok(Math.abs(p.fire+.01-.145/rate)<1e-6);
    const x=p.x;g.canvas.onpointerdown({pointerType:'touch',pointerId:1,clientX:440,clientY:715});g.step(.01);
    assert.ok(Math.abs(p.x-x-6.5*speed)<1e-6);
  }
});
test('波间反馈按实际修复和生命上限展示，重开清空',(g,p)=>{
  p.hp=4;g.finishWave();assert.equal(p.hp,5);assert.match(p.waveReport,/60 分.*生命 \+1/);
  g.finishWave();assert.match(p.waveReport,/生命已满/);
  p.mods.armor=1;g.finishWave();assert.equal(p.hp,5);assert.match(p.waveReport,/修复上限 5/);
  assert.equal(g.get().score,180);g.stop('lost');g.play();assert.ok(!g.get().player.waveReport);
});
test('挡伤和实际掉血分别提示，下一波恢复完美判定',(g,p)=>{
  g.grantShield();g.hurt();g.finishWave();assert.match(p.waveReport,/护盾受击/);
  p.inv=0;g.hurt();g.finishWave();assert.match(p.waveReport,/受损/);assert.equal(g.get().score,0);
  g.finishWave();assert.equal(p.wavePerfect,true);assert.equal(p.hp,5);
});
test('无敌抵消突破仍失去完美奖励，不误报掉血',(g,p)=>{
  p.inv=1;for(let i=0;i<3;i++)g.get().enemies.push(enemy(65+i*90,797));
  frames(g,1);g.finishWave();assert.match(p.waveReport,/突破 3 架 · 未获完美奖励/);
  assert.equal(p.hp,5);assert.equal(g.get().score,0);
});
test('护盾挡伤和掉血反馈独立，无敌期间不刷新，暂停冻结',(g,p)=>{
  g.grantShield();g.hurt();assert.equal(p.impact.shield,true);assert.equal(p.hp,5);
  frames(g,4);const left=p.impact.left;g.hurt();assert.equal(p.impact.left,left);
  g.toggle();g.draw();assert.equal(p.impact.left,left);g.toggle();frames(g,18);assert.equal(p.impact,null);
  p.inv=0;g.hurt();assert.equal(p.impact.shield,false);assert.equal(p.hp,4);
});
test('核心命中标记使用当次移动或停驻倍率，连续命中不重复启动音效冷却',(g,p)=>{
  const boss={...enemy(240,124,100),boss:true,r:51,open:false};g.get().enemies.push(boss);p.mods.focus=1;
  const shoot=()=>g.advance({x:240,y:175,a:0,speed:300,damage:1,pierce:0,hit:new Set()},.01);
  shoot();assert.equal(boss.hitMultiplier,1.7);assert.ok(boss.coreHit>0);
  boss.coreChime=.09;boss.open=true;shoot();assert.equal(boss.hitMultiplier,2.2);assert.equal(boss.coreChime,.09);
  assert.ok(Math.abs(boss.hp-96.1)<1e-6);
});
test('受击震屏的绘制次数不改变后续编队',()=>{
  const plan=draws=>{
    const game=build(718);game.play();game.hurt();for(let i=0;i<draws;i++)game.draw();
    game.setWave(4);game.finishWave();return JSON.stringify(game.get().formations);
  };
  assert.equal(plan(0),plan(12));
});
test('远征胜负按 20/19 波结算，旧榜不变，存档可恢复',(g,p)=>{
  for(const won of [true,false]){
    const storage={starfallEndlessBest:'91',starfallEndlessBestCycle:'9',starfallScores:'[{"score":91,"cycle":9}]'};
    const f=build(71,storage);f.archive.firstBoss=true;f.selectMission('voyage');f.play();f.setCycle(5);f.setWave(4);
    f.setDelay(0);f.step(.01);f.setScore(2100);
    if(won)f.get().enemies[0].hp=0;else f.get().player.hp=0;
    f.step(.01);assert.equal(f.get().mode,won?'win':'lost');f.stop('lost');
    assert.equal(f.archive.dust,won?80:70);assert.equal(f.archive.logs[0].bond,won?20:19);
    assert.equal(f.flight().board.length,1);assert.equal(storage.starfallEndlessBestCycle,'9');assert.equal(storage.starfallEndlessBest,'91');
    assert.equal(storage.starfallScores,'[{"score":91,"cycle":9}]');
    const reload=build(8,storage);reload.selectMission('voyage');assert.equal(reload.flight().board[0].win,won);
    assert.equal(reload.archive.cleared,won);assert.equal(reload.archive.logs[0].bond,won?20:19);
    f.play();assert.equal(f.get().cycle,1);assert.equal(f.flight().mission,'voyage');
  }
  g.setCycle(5);g.setWave(4);g.finishWave();assert.equal(g.get().cycle,6);assert.equal(g.get().mode,'play');
});
test('每日挑战同日复现编队与卡牌，日期隔离，不能解锁幽灵',()=>{
  const plan=seed=>{
    const f=build(seed);f.archive.dailyBoard=[{score:45,cycle:1,day:19991231}];f.selectMission('daily');assert.equal(f.flight().board.length,0);
    f.play();f.offer();const result=JSON.stringify([f.get().formations,f.get().choices]);f.choose(0);
    f.setCycle(5);f.setWave(4);f.finishWave();assert.equal(f.get().mode,'win');assert.ok(!f.archive.cleared);return result;
  };assert.equal(plan(9),plan(83));
});
test('训练场双子星交替核心，两艘击破只计一次且不发奖励',()=>{
  for(const simultaneous of [true,false]){
    const f=build();f.selectMission('practice',3);f.play();f.setDelay(0);frames(f,1);
    const [a,b]=f.get().enemies;assert.equal(a.closed,false);assert.equal(b.closed,true);
    a.age=b.age=3.1;frames(f,1);assert.ok(a.closed&&!b.closed);
    if(!simultaneous){a.hp=0;frames(f,1);assert.equal(f.get().mode,'play');assert.equal(f.get().kills,0)}
    a.hp=b.hp=0;frames(f,1);assert.equal(f.get().kills,1);assert.equal(f.get().mode,'win');
    assert.equal(f.archive.logs[0].runs,0);assert.equal(f.archive.dust,0);assert.equal(f.flight().board.length,0);
  }
});
test('吞噬者预告后封锁，女王三阶段，幽灵跃迁与首次奖励',()=>{
  for(const i of [4,5,6]){
    const f=build();f.selectMission('secret');assert.equal(f.flight().mission,'endless');f.archive.cleared=true;
    f.selectMission(i===6?'secret':'practice',i);f.play();f.setDelay(0);f.step(.01);
    const e=f.get().enemies[0],p=f.get().player;e.y=124;e.fire=1;
    if(i===4){p.x=450;e.age=3;f.step(.01);assert.ok(e.zone&&!e.live);assert.equal(p.hp,5);e.age=4.1;f.step(.01);assert.equal(p.hp,4)}
    if(i===5){for(const stage of [2,3]){e.hp=e.maxHp*(stage===2?.6:.3);f.step(.01);assert.equal(e.stage,stage);assert.ok(e.fire>1);e.fire=1;f.step(.01);assert.ok(e.nextMove)}}
    if(i===6){e.age=2;f.step(.01);const to=e.warp;assert.ok(to);e.age=2.8;f.step(.01);assert.equal(e.x,to)}
    f.draw();e.hp=0;f.step(.01);assert.equal(f.get().mode,'win');
    if(i===6){assert.equal(f.archive.dust,30);f.play();f.finishWave();assert.equal(f.archive.dust,30)}
  }
});
test('商店限暂停购买，遗物效果与重开清空',(g,p)=>{
  p.credits=100;assert.ok(!g.buy(1));g.toggle();assert.ok(!g.buy(0));p.hp=4;assert.ok(g.buy(0));assert.equal(p.hp,5);
  for(const i of [1,2,3,4])assert.ok(g.buy(i));assert.ok(!g.buy(2));assert.equal(p.credits,16);assert.equal(p.rerolls,1);
  g.toggle();g.blast();assert.equal(p.cool,10);g.get().enemies.push(enemy(60,90,0));frames(g,1);assert.equal(p.sync,15);
  g.finishWave();assert.equal(p.shield,1);g.stop('lost');g.play();assert.equal(g.get().player.relics.length,0);assert.equal(g.get().player.credits,0);
});
test('连锁不重复命中、冰霜冻结与进化僚机固定弹道',(g,p)=>{
  const a=enemy(70,150,20),b=enemy(260,150,20),d=enemy(425,150,20);g.get().enemies.push(a,b,d);
  p.mods={arc:2,pierce:2};p.route='chain';g.fleetEffects(a);assert.deepEqual([a.hp,b.hp,d.hp],[20,16,16]);assert.equal(p.arcs.length,2);
  p.mods={ice:2,slow:2};p.route='frost';const orb={x:100,y:152,vx:0,vy:100};g.get().orbs.push(orb);g.fleetEffects(a);assert.ok(orb.frost>0&&a.freeze>0);
  p.mods={drone:2,speed:3};p.route='swarm';frames(g,1);assert.equal(a.y,150);assert.ok(orb.y<153);
  const drones=g.get().shots.filter(s=>s.pierce===1);assert.equal(drones.length,2);assert.ok(drones.every(s=>s.a===0&&s.speed>680));g.draw();
});
console.log(`PASS ${passed} regression groups`);
