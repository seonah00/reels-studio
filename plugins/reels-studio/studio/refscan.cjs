'use strict';
// 레퍼런스 영상 훑어보기: 장면이 바뀌는 곳(컷), 평균 컷 길이, 0.5초마다 작은 그림.
// 결과는 작업 폴더 styles/_ref/<이름>/ 안에만 남는다(원본 영상은 그대로, 저장소로 나가지 않음).
// 실행: node refscan.cjs <작업 폴더> <레퍼런스 영상> [--every 0.5] [--threshold 0.3]
const fs = require('node:fs');
const path = require('node:path');
const C = require('./lib/common.cjs');

const DEFAULT_EVERY = 0.5;
const DEFAULT_THRESHOLD = 0.3;
const MAX_FRAMES = 240;
const MIN_GAP = 0.25;

// ffmpeg showinfo 출력에서 장면이 바뀐 시각(초)을 뽑는다. 너무 붙은 것(0.25초 안)은 하나로.
function parseSceneTimes(stderr) {
  const times = [];
  for (const m of String(stderr).matchAll(/pts_time:([\d.]+)/g)) {
    const t = Number(m[1]);
    if (Number.isFinite(t) && (!times.length || t - times[times.length - 1] >= MIN_GAP)) times.push(t);
  }
  return times;
}

// 컷 시각 → 컷 길이 통계.
function cutStats(times, duration) {
  const edges = [0, ...times.filter((t) => t > MIN_GAP && t < duration - MIN_GAP), duration];
  const lens = edges.slice(1).map((t, i) => +(t - edges[i]).toFixed(2)).filter((d) => d > 0);
  const sorted = [...lens].sort((a, b) => a - b);
  const avg = lens.length ? lens.reduce((s, d) => s + d, 0) / lens.length : duration;
  return {
    cuts: lens.length,
    avg: +avg.toFixed(2),
    median: sorted.length ? sorted[Math.floor(sorted.length / 2)] : duration,
    shortest: sorted[0] ?? duration,
    longest: sorted[sorted.length - 1] ?? duration,
    lengths: lens,
    starts: edges.slice(0, -1).map((t) => +t.toFixed(2)),
  };
}

function scan(root, src, { every = DEFAULT_EVERY, threshold = DEFAULT_THRESHOLD } = {}) {
  const abs = path.resolve(src);
  if (!fs.existsSync(abs)) throw new C.StudioError(`레퍼런스 영상이 없어요: ${src}`);
  const info = C.probe(abs);
  if (!info.duration) throw new C.StudioError('영상 길이를 읽지 못했어요.');
  const name = path.basename(abs, path.extname(abs)).replace(/[^\w가-힣-]+/g, '_').slice(0, 40) || 'ref';
  const out = path.join(root, 'styles', '_ref', name);
  fs.mkdirSync(path.join(out, 'frames'), { recursive: true });
  const ffmpeg = C.requireExe('ffmpeg');
  const sc = C.run(ffmpeg, ['-hide_banner', '-i', abs, '-vf', `select='gt(scene,${threshold})',showinfo`, '-an', '-f', 'null', '-'], { allowFail: true });
  const stats = cutStats(parseSceneTimes(sc.stderr), info.duration);
  const step = Math.max(every, info.duration / MAX_FRAMES);
  C.run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', abs, '-vf', `fps=1/${step},scale=270:-2`, path.join(out, 'frames', 'f%04d.jpg')]);
  const frames = fs.readdirSync(path.join(out, 'frames')).filter((f) => f.endsWith('.jpg')).sort()
    .map((f, i) => ({ file: path.join('frames', f), time: +(i * step).toFixed(2) }));
  const result = {
    source: abs, duration: +info.duration.toFixed(2), width: info.width, height: info.height, hasAudio: info.hasAudio,
    frameEvery: +step.toFixed(2), ...stats, frames,
  };
  C.writeJsonAtomic(path.join(out, 'scan.json'), result);
  return { dir: out, ...result, frames: frames.length };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args[i + 1]) : d; };
  const pos = args.filter((a, i) => !a.startsWith('--') && !['--every', '--threshold'].includes(args[i - 1]));
  try {
    if (pos.length < 2) throw new C.StudioError('사용법: node refscan.cjs <작업 폴더> <레퍼런스 영상> [--every 0.5]');
    const res = scan(path.resolve(pos[0]), pos[1], { every: opt('--every', DEFAULT_EVERY), threshold: opt('--threshold', DEFAULT_THRESHOLD) });
    const { lengths, starts, ...short } = res;
    console.log(JSON.stringify({ ok: true, ...short }, null, 1));
  } catch (err) {
    console.error(err instanceof C.StudioError ? err.message : err);
    process.exit(1);
  }
}

module.exports = { scan, parseSceneTimes, cutStats };
