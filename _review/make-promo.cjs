// 15s 抖音竖屏快剪：menu / battle / pick / boss 四段真实录屏 → 1080x1920 60fps + 标题字幕 + 片尾引导
// 用法: node _review/make-promo.cjs   （先在 _review/record.cjs 录好 4 个场景到 %PI_SCRATCH_DIR%/rec）
const { execFileSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const REC = path.join(process.env.PI_SCRATCH_DIR, 'rec');
const TMP = path.join(process.env.PI_SCRATCH_DIR, 'promo');
fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
const OUT = path.join(ROOT, '星际大战-抖音15秒.mp4');
const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a], { stdio: ['ignore', 'inherit', 'inherit'] });
const FPS = 60;
// 每段：场景、起点帧（30fps 源帧号）、时长（秒）、标题/副标题
const SEG = [
  { sc: 'menu',   from: 20,  dur: 2.0,  label: '六位机娘搭档' },
  { sc: 'battle', from: 30,  dur: 5.0,  label: '满屏弹幕 一键清场' },
  { sc: 'pick',   from: 90,  dur: 2.5,  label: '每次出击 改装都不一样' },
  { sc: 'boss',   from: 30,  dur: 4.5,  label: '五轮远征 击破旗舰' },
];
const introDur = 0.8, outroDur = 0.8;
const labelY = 1500;
const segFiles = [];
SEG.forEach((s, i) => {
  const dir = path.join(REC, s.sc, 'frames');
  const n = fs.readdirSync(dir).filter(f => f.endsWith('.jpg')).length;
  const start = Math.min(s.from, Math.max(0, n - Math.round(s.dur * 30) - 2));
  // 源 30fps → 60fps：minterpolate 插帧会让弹幕拖影，改用 fps=60（重复帧）保证节奏正确，弹幕仍清晰
  const out = path.join(TMP, `seg${i}.mp4`);
  const fadeIn = i === 0 ? 'fade=t=in:st=0:d=0.25,' : '';
  const vf = `${fadeIn}scale=1080:1920:flags=lanczos,fps=${FPS},trim=duration=${s.dur},setpts=PTS-STARTPTS,format=yuv420p`;
  const hasAudio = fs.existsSync(path.join(REC, s.sc, 'audio.webm'));
  const aIn = hasAudio ? ['-i', path.join(REC, s.sc, 'audio.webm')] : ['-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${s.dur}`];
  // MediaRecorder 的 webm 没有 duration/seek 索引：用 atempo 跳到起点（保持音调），再取 s.dur 秒，淡入淡出，补齐/截断到 s.dur
  // MediaRecorder 的 webm 没有 duration/seek 索引：用 asetpts+atempo 链跳到起点（保持音调），再取 s.dur 秒，淡入淡出，补齐/截断到 s.dur
  const speed = Math.max(0.25, 1 / (start / 30));
  // MediaRecorder 的 webm 没有 duration/seek 索引：先 asetpts 把时间轴缩到 start 之后（PTS 归零），
  // 再按原速 atempo 拉回 s.dur 秒，淡入淡出，补齐/截断到 s.dur。atempo 参数必须在 [0.5,100]。
  const lead = start / 30;
  const af = `aresample=48000,asetpts=PTS-${lead.toFixed(3)}/TB,atempo=${(s.dur / Math.max(0.5, s.dur - lead)).toFixed(4)},atrim=duration=${s.dur},asetpts=PTS-STARTPTS,afade=t=in:st=0:d=0.12,afade=t=out:st=${(s.dur - 0.12).toFixed(2)}:d=0.12,apad=whole_dur=${s.dur},atrim=duration=${s.dur}`;
  const aSrc = hasAudio ? `[1:a]${af}[a]` : `[1:a]anull[a]`;
  ff('-start_number', String(start), '-framerate', '30', '-i', path.join(dir, '%06d.jpg'),
    ...aIn,
    '-filter_complex', `[0:v]${vf}[v];${aSrc}`,
    '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-r', String(FPS),
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-t', String(s.dur), out);
  segFiles.push(out);
});
// 片头/片尾：深空底 + 金色衬线标题
const titleFont = "C\\:/Windows/Fonts/NotoSerifSC-VF.ttf";
const sansFont = "C\\:/Windows/Fonts/msyhbd.ttc";
const mk = (name, dur, draw) => {
  const out = path.join(TMP, name + '.mp4');
  ff('-f', 'lavfi', '-i', `color=c=0x030a1a:s=1080x1920:r=${FPS}:d=${dur}`,
    '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${dur}`,
    '-vf', `drawbox=x=0:y=0:w=1080:h=1920:color=0x071a32@0.55:t=fill,${draw},format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-c:a', 'aac', '-b:a', '192k', '-t', String(dur), out);
  return out;
};
const intro = mk('intro', introDur,
  `drawtext=fontfile='${titleFont}':text='星际大战':fontsize=190:fontcolor=0xfff6e4:borderw=0:shadowcolor=0x2f6ea8:shadowx=0:shadowy=12:x=(w-text_w)/2:y=780:alpha='if(lt(t,0.12),t/0.12,1)',` +
  `drawtext=fontfile='${sansFont}':text='无 尽 航 线':fontsize=64:fontcolor=0xffd9a0:x=(w-text_w)/2:y=1010:alpha='if(lt(t,0.25),0,min(1,(t-0.25)/0.25))'`);
const outro = mk('outro', outroDur,
  `drawtext=fontfile='${titleFont}':text='星际大战':fontsize=150:fontcolor=0xfff6e4:shadowcolor=0x2f6ea8:shadowy=10:x=(w-text_w)/2:y=700,` +
  `drawtext=fontfile='${sansFont}':text='浏览器打开 game.mengyao.icu/xingji':fontsize=54:fontcolor=0xffd9a0:x=(w-text_w)/2:y=920,` +
  `drawtext=fontfile='${sansFont}':text='（手机自带浏览器输入即可玩）':fontsize=36:fontcolor=0x9fe6ff:x=(w-text_w)/2:y=1000,` +
  `drawtext=fontfile='${sansFont}':text='弹幕肉鸽 · 五轮远征 · 六位机娘搭档':fontsize=38:fontcolor=0x9fe6ff:x=(w-text_w)/2:y=1060`);
// 拼接 + 每段字幕（底部金色描边字，避开抖音底部 UI 与右侧按钮）
const list = [intro, ...segFiles, outro];
const inputs = list.flatMap(f => ['-i', f]);
const labels = SEG.map((s, i) => `[vpre${i}]drawtext=fontfile='${sansFont}':text='${s.label}':fontsize=72:fontcolor=0xfff6e4:borderw=6:bordercolor=0x0a1c33:x=(w-text_w)/2:y=${labelY}:alpha='if(lt(t,0.15),t/0.15,if(gt(t,${(s.dur - 0.15).toFixed(2)}),(t-${(s.dur - 0.15).toFixed(2)})/0.15,1))',format=yuv420p[vseg${i}]`).join(';');
const last = list.length - 1;
const prep = [`[0:v]format=yuv420p[vintro]`, ...SEG.map((_, i) => `[${i + 1}:v]format=yuv420p[vpre${i}]`), `[${last}:v]format=yuv420p[voutro]`].join(';');
const concatIn = [0, ...SEG.map((_, i) => i + 1), last].map((idx, k) => `[v${k === 0 ? 'intro' : k === SEG.length + 1 ? 'outro' : 'seg' + (k - 1)}]`).join('');
const fc = `${prep};${labels};${concatIn}concat=n=${list.length}:v=1:a=0,format=yuv420p[v]`;
const audioIn = [0, ...SEG.map((_, i) => i + 1), last].map(i => `[${i}:a]`).join('');
const fcFull = `${fc};${audioIn}concat=n=${list.length}:v=0:a=1,aresample=48000,alimiter=limit=0.95,loudnorm=I=-16:TP=-1.5:LRA=11[a]`;
// 响度：整体提到 -16 LUFS 左右，峰值限制 0.95
ff(...inputs, '-filter_complex', fcFull, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', '-t', '15', OUT);
console.log('saved', OUT, fs.statSync(OUT).size, 'bytes');
