const {run}=require('./sim');
const n=40, maxSec=450;
const align=process.argv.includes('--align');
console.log(align?'旗舰战横移瞄准':'优先躲弹');
const runs=Array.from({length:n},(_,i)=>run({seed:i+1,maxSec,policy:{align}}));
const lost=runs.filter(r=>r.endMode==='lost');
console.log(`样本 ${n} 局，每局上限 ${maxSec} 秒，死亡 ${lost.length}，到时仍存活 ${n-lost.length}`);
console.log('死亡轮次',lost.reduce((acc,r)=>{acc[r.cycle]=(acc[r.cycle]||0)+1;return acc},{}));
const median=nums=>{
  const values=nums.slice().sort((a,b)=>a-b),n=values.length;
  return n?+((values[Math.floor((n-1)/2)]+values[Math.floor(n/2)])/2).toFixed(2):null;
};
const waves=runs.flatMap(r=>r.waveLog);
console.table([1,2,3,4,5,8,10].map(cycle=>{
  const cleared=waves.filter(w=>w.cycle===cycle&&w.wave===4);
  return {轮次:cycle,击破数:cleared.length,旗舰战中位秒:median(cleared.map(w=>w.bossSec)),入战改装最少:cleared.length?Math.min(...cleared.map(w=>w.bossMods)):null};
}));
const paired=runs.filter(r=>r.cycle>2);
console.log('连续过两轮',paired.length,'局，同组首轮/次轮中位秒',...[1,2].map(c=>median(paired.map(r=>r.waveLog.find(w=>w.cycle===c&&w.wave===4).bossSec))));
console.log('直接受击',runs.reduce((n,r)=>n+r.hits.direct,0),'突破受击',runs.reduce((n,r)=>n+r.hits.leak,0));
