// 无头模拟器：把 starfall-rogue.html 的游戏脚本抽出来跑真实数值
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HTML = path.join(__dirname, '..', 'starfall-rogue.html');
const html = fs.readFileSync(HTML, 'utf8');
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const code = scripts[scripts.length - 1]; // 最后一个 script 是游戏主体

function makeEl() {
  const o = {
    hidden: false, textContent: '', innerHTML: '', disabled: false, children: [],
    style: { setProperty() {}, opacity: 1 },
    clientWidth: 480, clientHeight: 760,
    append(...c) { o.children.push(...c); },
    replaceChildren() { o.children = []; },
    addEventListener() {}, setAttribute() {},
    getBoundingClientRect() { return { left: 0, top: 0, width: 480, height: 760 }; },
    setPointerCapture() {},
    getContext() { return ctx; },
  };
  return o;
}
const ctxStub = new Proxy({}, {
  get(t, k) {
    if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => ({ addColorStop() {} });
    if (k === 'measureText') return () => ({ width: 10 });
    if (k === 'canvas') return { width: 960, height: 1520 };
    if (typeof k === 'string' && !(k in t)) return () => {};
    return t[k];
  },
  set(t, k, v) { t[k] = v; return true; },
});
const ctx = ctxStub;

const nodes = new Map();
const document = {
  addEventListener(type, fn) { this['on'+type] = fn; },
  querySelector(sel) {
    if (!nodes.has(sel)) { const e = makeEl(); if (sel === '#art-pack') e.textContent = '{}'; nodes.set(sel, e); }
    return nodes.get(sel);
  },
  createElement() { return makeEl(); },
};

// 可复现随机
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function build(seed = 1, storage = {}) {
  const sandbox = {
    document,
    window: {},
    localStorage: storage,
    Image: class { constructor() { this.src = ''; } decode() { return Promise.resolve(); } },
    requestAnimationFrame() {},
    confirm() { return true; },
    console,
    Math: Object.create(Math),
    Number, Object, JSON, String, Promise, Set, Map, Array, Error, isNaN, Infinity, NaN,
  };
  sandbox.Math.random = mulberry32(seed);
  sandbox.globalThis = sandbox;
  const exported = code + `
;globalThis.__G = {
  play, step, blast, offer, choose, toggle, stop, draw, canvas, document, hurt, grantShield, updateShield, finishWave, advance, enemyVolley, shotDamage, bossHealth, upgradeThreshold, cardFace, support, selectPilot, chargeLink, pulseState:()=>ring,
  pickAction, reroll, eventPick, selectMission, archive, routes, buy, fleetEffects,
  flight:()=>({mission,flagship,board,day}),
  get: () => ({ mode, player, enemies, shots, orbs, score, wave, cycle, next, spawned, kills, time, ready, choices, drops, best, bestCycle, combo, waveHit, wavePlan, formations, upgradeCount }),
  key: (k, v) => { keys[k] = v; },
  clearKeys: () => { keys = {}; },
  forceReady: () => { ready = true; },
  setWave: v => { wave = v; },
  setDelay: v => { delay = v; },
  setCycle: v => { cycle = v; makeWavePlan(); },
  setScore: v => { score = v; },
  setNext: v => { next = v; },
  win: window,
  pool,
};`;
  vm.createContext(sandbox);
  vm.runInContext(exported, sandbox, { filename: 'starfall-rogue.js' });
  const G = sandbox.__G;
  G.forceReady();
  return G;
}

// ---------------- 机器人：0.7s 前瞻，最大化"最近弹丸距离" ----------------
const SPEED = 330;
function botDir(st, policy, rng) {
  const { player: p, orbs, enemies } = st;
  const dirs = [];
  for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) dirs.push([dx, dy]);
  const HORIZON = 0.7, SAMPLES = 8, dtS = HORIZON / SAMPLES;
  let best = [0, 0], bestScore = -1e9;
  for (const [dx, dy] of dirs) {
    let nx = p.x, ny = p.y, worst = 1e9, acc = 0;
    const norm = Math.max(1, Math.hypot(dx, dy));
    for (let i = 1; i <= SAMPLES; i++) {
      const tt = i * dtS;
      nx = Math.max(22, Math.min(458, nx + dx * SPEED * dtS / norm));
      ny = Math.max(180, Math.min(693, ny + dy * SPEED * dtS / norm));
      let near = 1e9;
      for (const o of orbs) {
        const ox = o.x + o.vx * tt, oy = o.y + o.vy * tt;
        const d = Math.hypot(ox - nx, oy - ny) - 14; // 命中半径
        if (d < near) near = d;
      }
      for (const e of enemies) {
        if (policy.ram && p.inv > 0.4) continue;
        const ex = e.x + (e.boss ? 0 : 0), ey = e.y + (e.boss ? 0 : (65 + st.wave * 17) * tt);
        const d = Math.hypot(ex - nx, ey - ny) - (e.r + 9);
        if (d < near) near = d;
      }
      acc += Math.max(-200, Math.min(near, 200));
      if (near < worst) worst = near;
    }
    // 权重：最差时刻优先，其次平均
    let s = worst * 2.2 + acc / SAMPLES;
    if (policy.align && enemies[0]?.boss) {
      // Test pilot only: use ordinary movement keys to line up with the visible boss.
      s = Math.min(worst,38)*3 + Math.min(acc/SAMPLES,60)*.25 - Math.abs(nx-enemies[0].x)*.52;
      if(worst<0)s-=200;
    }
    s -= Math.abs(ny - 620) * 0.02;
    s += rng() * 0.6; // 打破对称，避免原地卡死
    if (s > bestScore) { bestScore = s; best = [dx, dy]; }
  }
  return best;
}

function pickCard(st, policy, rng) {
  const ch = st.choices;
  if (!ch) return 0;
  if (policy.pick === 'random') return Math.floor(rng() * ch.length);
  const prio = ['multi', 'rate', 'power', 'salvo', 'pierce', 'armor', 'recovery', 'shield', 'drone', 'salvage', 'nova', 'arc', 'speed', 'ice', 'pulse', 'agility', 'focus', 'slow', 'overdrive'];
  let bestI = 0, bestP = 1e9;
  ch.forEach((c, i) => { const p = c ? prio.indexOf(c[0]) : 1e8; if (p < bestP) { bestP = p; bestI = i; } });
  return bestI;
}

function run({ seed = 1, policy = {}, maxSec = 900, verbose = false } = {}) {
  const rng = mulberry32(seed * 7919);
  const G = build(seed);
  G.play();
  const dt = 1 / 60;
  let t = 0, frames = 0, peakOrbs = 0, deathCycle = 0, deathScore = 0, pickCount = 0;
  const cycleLog = [];
  const waveLog = [];
  let lastCycle = 1, cycleStart = 0, cycleScore = 0, upgrades = 0;
  let lastWave = 1, waveStart = 0, bossStart = null, bossMods = 0;
  while (t < maxSec) {
    const st = G.get();
    if (st.mode === 'pick' && st.player.event) {
      G.pickAction(st.player.event === 'lane' ? Number(!!policy.elite) : (policy.awakening === 1 ? 1 : 0));
      continue;
    }
    if (st.mode === 'pick') { G.choose(pickCard(st, policy, rng)); pickCount++; upgrades++; continue; }
    if (st.mode !== 'play') { deathCycle = st.cycle; deathScore = st.score; break; }
    // 脉冲
    if (policy.blast !== false && st.player.cool === 0) {
      let near = 0;
      for (const o of st.orbs) if (Math.hypot(o.x - st.player.x, o.y - st.player.y) < 110) near++;
      if (near >= 3 || (st.player.hp <= 2 && near >= 1)) G.blast();
    }
    if (policy.move !== false) {
      G.clearKeys();
      const [dx, dy] = botDir(st, policy, rng);
      if (dx < 0) G.key('KeyA', true); if (dx > 0) G.key('KeyD', true);
      if (dy < 0) G.key('KeyW', true); if (dy > 0) G.key('KeyS', true);
    }
    peakOrbs = Math.max(peakOrbs, st.orbs.length);
    G.step(dt);
    t += dt; frames++;
    const now = G.get();
    if (now.wave === 4 && now.spawned && bossStart === null) {
      bossStart = t; bossMods = now.upgradeCount;
    }
    if (now.wave !== lastWave) {
      waveLog.push({
        cycle: lastCycle, wave: lastWave, sec: +(t - waveStart).toFixed(1),
        score: now.score, hp: now.player.hp, orbs: now.orbs.length,
        bossSec: bossStart === null ? undefined : +(t - bossStart).toFixed(1),
        bossMods: bossStart === null ? undefined : bossMods,
      });
      lastWave = now.wave; waveStart = t; bossStart = null;
    }
    if (now.cycle !== lastCycle) {
      cycleLog.push({ cycle: lastCycle, sec: +(t - cycleStart).toFixed(1), score: now.score - cycleScore, hp: now.player.hp, upgrades });
      if (verbose) console.log(`  轮 ${now.cycle - 1} 用时 ${(t - cycleStart).toFixed(1)}s 生命 ${now.player.hp} 升级 ${upgrades}`);
      lastCycle = now.cycle; cycleStart = t; cycleScore = now.score;
    }
    if (now.mode !== 'play') { deathCycle = now.cycle; deathScore = now.score; }
  }
  const fin = G.get();
  return {
    seed, survivedSec: +t.toFixed(1), cycle: fin.cycle, wave: fin.wave, score: fin.score,
    kills: fin.kills, hp: fin.player.hp, upgrades: pickCount, peakOrbs,
    mods: { ...fin.player.mods }, shield: fin.player.shield, best: fin.best, hits:fin.player.hits, leaks:fin.player.leaks,
    endMode: fin.mode, cycleLog, waveLog,
  };
}

const policies = {
  '站桩不动': { move: false, blast: false },
  '只躲避': { blast: false },
  '躲避+脉冲': {},
  '躲避+脉冲+撞机': { ram: true },
  '随机选卡': { pick: 'random' },
};

if (require.main === module) {
  const rows = [];
  for (const [name, pol] of Object.entries(policies)) {
    for (const seed of [1, 2, 3]) {
      const r = run({ seed, policy: pol });
      rows.push({ 策略: name, seed, 存活秒: r.survivedSec, 到达轮次: r.cycle, 分数: r.score, 击毁: r.kills, 剩余血: r.hp, 升级数: r.upgrades, 峰值弹幕: r.peakOrbs, 状态: r.endMode });
    }
  }
  console.table(rows);
  console.log('\n--- 单局详情（躲避+脉冲 seed1）---');
  const d = run({ seed: 1, policy: {}, verbose: true });
  console.log(d.mods, '盾', d.shield, '分', d.score);
  console.log(d.cycleLog);
}
module.exports = { run, build, policies };
