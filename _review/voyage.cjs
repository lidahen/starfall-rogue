// Automated run using ordinary controls, without modifying score, health or waves.
const assert=require('node:assert/strict');
const {build}=require('./sim');
function fly(seed){
 const g=build(seed);g.selectMission('voyage');g.selectPilot(3);g.play();
 const seen=new Set(),bosses=[];
 for(let i=0;i<60*800;i++){
  const s=g.get(),p=s.player;
  if(s.mode==='pick'){
   if(p.event||p.pending)g.pickAction(0);
   else{
    const order=['rate','multi','power','nova','salvo','focus','armor','drone','recovery','shield','pierce','speed','ice','arc','pulse'];
    const weights=s.choices.map(([id])=>order.indexOf(id)<0?99:order.indexOf(id));
    g.pickAction(weights.indexOf(Math.min(...weights)));
   }
   continue;
  }
  if(s.mode!=='play')break;
  if(s.wave===4&&!seen.has(s.cycle)){seen.add(s.cycle);bosses.push(g.flight().flagship)}
  if(p.sync===100&&p.hp<5)g.support();
  if(p.hp<=3&&p.credits>=10){g.toggle();g.buy(0);g.toggle()}
  if(!p.relics.length&&p.credits>=26){g.toggle();g.buy(4);g.toggle()}
  if(p.cool===0&&s.orbs.some(o=>Math.hypot(o.x-p.x,o.y-p.y)<64))g.blast();
  const target=s.enemies.filter(e=>!e.closed&&e.y<p.y-20).sort((a,b)=>b.y-a.y)[0];
  const x=target?.x??240;g.clearKeys();
  if(Math.abs(x-p.x)>3)g.key(x<p.x?'KeyA':'KeyD',true);
  g.step(1/60);
 }
 const s=g.get();console.log({seed,bosses,mode:s.mode,score:s.score,hp:s.player.hp,mods:s.upgradeCount});
 assert.deepEqual(bosses,['曙光','夜蚀','双子星','星海吞噬者','天穹女王']);assert.equal(s.mode,'win');
 assert.equal(s.wave,4);assert.equal(s.cycle,5);assert.ok(g.archive.cleared);assert.ok(s.player.awake);
}
fly(Number(process.argv[2]||7));
