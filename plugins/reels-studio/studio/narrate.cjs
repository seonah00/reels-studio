'use strict';
// 내레이션 넣기(TTS 파일·따로 녹음한 목소리). 소리를 work/narration/에 m4a로 복사하고(원본 파일은 그대로),
// 편집/<이름>.narration.json에 줄을 더한다. 스튜디오에 바로 보이고, [다시 렌더] 때 다음 버전에 섞인다.
// 실행:
//   node narrate.cjs <작업 폴더> <날짜>/편집/xhs_v2.mp4 --file 녹음.m4a --at 3.2 [--split] [--text "…"] [--vol 1]
//   node narrate.cjs <작업 폴더> <영상> --file tts1.wav --cut a3 [--offset 0.2]
//   node narrate.cjs <작업 폴더> <영상> --list lines.json     ([{ file, at | cut, offset, text, vol, split }])
//   node narrate.cjs <작업 폴더> <영상> --orig 0.3            (원래 영상 소리 크기 0~1)
//   node narrate.cjs <작업 폴더> <영상> --show
// --at은 그 버전 영상(편집/<이름>.mp4)의 초. 시작 자리는 원본 기준으로 저장돼서 컷을 고쳐도 그 장면을 따라간다.
const fs = require('node:fs');
const path = require('node:path');
const C = require('./lib/common.cjs');
const { totalDuration } = require('./lib/cuts.cjs');
const { sourceAt, clampVol } = require('./lib/narration.cjs');

const NARR_DIR = 'narration';
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const SILENCE = { noise: '-35dB', d: 0.45 };
const PAD = 0.08;
const MIN_PHRASE = 0.25;
const MAX_ITEMS = 500;
const round = (x) => Math.round(x * 1000) / 1000;

const narrationPath = (editDir, name) => path.join(editDir, `${name}.narration.json`);

// narration.json 읽기(서버·apply도 씀). 모르는 칸은 버리고, 이상한 줄은 건너뛴다.
function readPending(file) {
  const raw = C.readJsonIf(file, null);
  if (!raw || typeof raw !== 'object') return { orig: null, items: [] };
  const items = (Array.isArray(raw.items) ? raw.items : []).slice(0, MAX_ITEMS).filter((x) => x && ID_RE.test(x.id || '')
    && /^[a-z]{1,3}$/.test(x.clip || '') && typeof x.file === 'string' && /^work[\\/]narration[\\/][A-Za-z0-9_.-]+\.m4a$/.test(x.file)
    && [x.from, x.dur, x.at].every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0) && x.dur > 0)
    .map((x) => ({ id: x.id, file: x.file.replace(/\\/g, '/'), from: round(x.from), dur: round(x.dur), clip: x.clip, at: round(x.at), text: typeof x.text === 'string' ? x.text.slice(0, 300) : '', vol: clampVol(x.vol) }));
  return { orig: raw.orig == null ? null : clampVol(raw.orig), items };
}

// 소리 크기가 일정 이하로 0.45초 넘게 조용한 곳을 기준으로 문장(구간) 나누기.
function phrasesOf(ffmpeg, file, dur) {
  const res = C.run(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-af', `silencedetect=noise=${SILENCE.noise}:d=${SILENCE.d}`, '-f', 'null', '-'], { allowFail: true });
  const silences = [];
  let start = null;
  for (const line of String(res.stderr).split(/\r?\n/)) {
    const s = /silence_start: (-?[\d.]+)/.exec(line);
    const e = /silence_end: ([\d.]+)/.exec(line);
    if (s) start = Math.max(0, +s[1]);
    if (e && start != null) { silences.push([start, +e[1]]); start = null; }
  }
  if (start != null) silences.push([start, dur]);
  return splitBySilence(dur, silences);
}

function splitBySilence(dur, silences) {
  const out = [];
  let cur = 0;
  for (const [a, b] of silences) {
    if (a - cur >= MIN_PHRASE) out.push([Math.max(0, cur - PAD), Math.min(dur, a + PAD)]);
    cur = b;
  }
  if (dur - cur >= MIN_PHRASE) out.push([Math.max(0, cur - PAD), dur]);
  return (out.length ? out : [[0, dur]]).map(([a, b]) => [round(a), round(b)]);
}

function versionOf(root, videoRel) {
  const videoAbs = C.safeJoin(root, videoRel);
  const name = path.basename(videoAbs).replace(/\.[^.]+$/, '');
  if (!C.parseVersionName(name)) throw new C.StudioError(`스튜디오 영상 이름이 아니에요: ${path.basename(videoAbs)} (예: xhs_v2.mp4)`);
  const editDir = path.dirname(videoAbs);
  const project = C.readJsonIf(path.join(editDir, `${name}.project.json`), null);
  if (!project) throw new C.StudioError(`${name}.project.json이 없어요. 스튜디오로 만든 영상에만 넣을 수 있어요.`);
  const datePath = path.dirname(editDir);
  return { name, editDir, project, datePath, file: narrationPath(editDir, name) };
}

// 한 줄(또는 --split이면 여러 줄) 만들기.
function addLine(root, ver, line, seq) {
  const ffmpeg = C.requireExe('ffmpeg');
  const src = path.resolve(root, String(line.file || ''));
  if (!line.file || !fs.existsSync(src)) throw new C.StudioError(`소리 파일을 찾지 못했어요: ${line.file}`);
  const info = C.probe(src);
  if (!info.hasAudio || !(info.duration > 0)) throw new C.StudioError(`소리가 없는 파일이에요: ${line.file}`);
  const total = totalDuration(ver.project.cuts);
  let t = Number(line.at);
  if (line.cut != null) {
    let off = 0;
    const cut = ver.project.cuts.find((c) => { if (c.name === line.cut) return true; off += c.dur; return false; });
    if (!cut) throw new C.StudioError(`컷 ${line.cut}이 ${ver.name}에 없어요. (있는 컷: ${ver.project.cuts.map((c) => c.name).join(', ')})`);
    t = off + (Number(line.offset) || 0);
  }
  if (!Number.isFinite(t) || t < 0) throw new C.StudioError('--at(영상의 초) 또는 --cut(컷 이름)을 주세요.');
  if (t >= total) throw new C.StudioError(`${t}초는 영상(${total}초)보다 뒤예요.`);

  const base = `n${Date.now().toString(36)}${seq}`;
  const narrDir = path.join(ver.datePath, C.WORK_DIR, NARR_DIR);
  fs.mkdirSync(narrDir, { recursive: true });
  const out = path.join(narrDir, `${base}.m4a`);
  C.run(ffmpeg, ['-hide_banner', '-y', '-i', src, '-vn', '-ac', '2', '-ar', '48000', '-c:a', 'aac', '-b:a', '160k', out]);
  const dur = round(C.probe(out).duration || info.duration);
  const pieces = line.split ? phrasesOf(ffmpeg, out, dur) : [[0, dur]];
  const warn = [];
  const items = pieces.map(([a, b], i) => {
    const loc = sourceAt(ver.project.cuts, t + a);
    if (t + a >= total) warn.push(`${base} ${i + 1}번째 구간은 영상이 끝난 뒤라 마지막 컷에 붙였어요.`);
    return { id: pieces.length > 1 ? `${base}-${i + 1}` : base, file: `${C.WORK_DIR}/${NARR_DIR}/${base}.m4a`, from: a, dur: round(b - a), clip: loc.clip, at: loc.at, text: i === 0 && typeof line.text === 'string' ? line.text : '', vol: clampVol(line.vol) };
  });
  const end = t + dur;
  if (end > total + 0.05) warn.push(`목소리가 영상보다 ${round(end - total)}초 길어요. 넘친 부분은 잘려요.`);
  return { items, warn };
}

function narrate(root, videoRel, { lines = [], orig, show = false } = {}) {
  const ver = versionOf(root, videoRel);
  const pending = readPending(ver.file);
  if (show) return { file: path.relative(root, ver.file), ...pending, inProject: ver.project.narration || null };
  const added = [];
  const warn = [];
  lines.forEach((line, i) => {
    const r = addLine(root, ver, line, i + 1);
    added.push(...r.items);
    warn.push(...r.warn);
  });
  const next = { orig: orig == null ? pending.orig : clampVol(orig), items: [...pending.items, ...added] };
  if (next.items.length > MAX_ITEMS) throw new C.StudioError(`내레이션은 ${MAX_ITEMS}줄까지예요.`);
  C.writeJsonAtomic(ver.file, { video: `${path.relative(root, ver.editDir).split(path.sep).join('/')}/${ver.name}.mp4`, ...next });
  return { file: path.relative(root, ver.file), added: added.map((x) => ({ id: x.id, clip: x.clip, at: x.at, dur: x.dur })), total: next.items.length, orig: next.orig, warn };
}

function argValue(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  try {
    const [root, video] = args;
    if (!root || !video || root.startsWith('--')) throw new C.StudioError('사용법: node narrate.cjs <작업 폴더> <날짜>/편집/<이름>.mp4 --file <소리> --at <초> [--split]');
    const rootAbs = path.resolve(root);
    let lines = [];
    const list = argValue(args, '--list');
    if (list) {
      lines = C.readJson(path.resolve(list));
      if (!Array.isArray(lines)) throw new C.StudioError('--list 파일은 [{ file, at, text }] 목록이어야 해요.');
      lines = lines.map((l) => ({ ...l, file: l.file && path.resolve(path.dirname(path.resolve(list)), l.file) }));
    } else if (argValue(args, '--file')) {
      lines = [{ file: path.resolve(argValue(args, '--file')), at: argValue(args, '--at'), cut: argValue(args, '--cut'), offset: argValue(args, '--offset'), text: argValue(args, '--text'), vol: argValue(args, '--vol') == null ? undefined : Number(argValue(args, '--vol')), split: args.includes('--split') }];
    }
    const origArg = argValue(args, '--orig');
    const res = narrate(rootAbs, video, { lines, orig: origArg == null ? undefined : Number(origArg), show: args.includes('--show') });
    console.log(JSON.stringify({ ok: true, ...res }, null, 1));
  } catch (err) {
    console.error(err instanceof C.StudioError ? err.message : err);
    process.exit(1);
  }
}

module.exports = { narrate, readPending, splitBySilence, narrationPath };
