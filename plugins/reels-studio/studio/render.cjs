'use strict';
// 렌더 최소판: 컷 이어 붙이기 + 말자막·후킹 문구(ASS, 작업 폴더 fonts/ 글꼴) + 원본 소리(-14 LUFS).
// 결과: <날짜>/편집/<이름>.mp4 와 <이름>.project.json(고칠 때 기준이 되는 사본). 기존 영상은 덮어쓰지 않는다.
// 실행: node render.cjs <작업 폴더> <날짜>/work/xhs_v1.json
const fs = require('node:fs');
const path = require('node:path');
const C = require('./lib/common.cjs');
const { totalDuration } = require('./lib/cuts.cjs');
const { buildAss } = require('./lib/ass.cjs');
const { fontById } = require('./lib/look.cjs');
const { hasFont, ensureFonts } = require('./fonts.cjs');
const { readCustomFonts } = require('./lib/fontfile.cjs');
const { placeNarration } = require('./lib/narration.cjs');

const VIDEO_CHAIN = 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30,format=yuv420p';
const LOUD = { I: -14, TP: -1, LRA: 11 };
const LOUDNORM = `loudnorm=I=${LOUD.I}:TP=${LOUD.TP}:LRA=${LOUD.LRA}`;
const LOUD_TOLERANCE = 0.5;

// loudnorm 측정 결과(JSON)를 ffmpeg 출력에서 꺼낸다.
function parseLoudnorm(stderr) {
  const m = String(stderr).match(/\{[^{}]*"input_i"[^{}]*\}/);
  if (!m) return null;
  try { return JSON.parse(m[0]); } catch { return null; }
}

// 한 번에 맞춘 소리 크기는 짧은 영상에서 1 LU쯤 어긋난다 → 재 보고, 어긋나면 소리만 한 번 더 맞춘다(화면은 그대로 복사).
function fixLoudness(ffmpeg, file, cwd) {
  const probe = C.run(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-af', `${LOUDNORM}:print_format=json`, '-f', 'null', '-'], { cwd, allowFail: true });
  const m = parseLoudnorm(probe.stderr);
  if (!m || !Number.isFinite(+m.input_i) || +m.input_i < -70) return null;
  if (Math.abs(+m.input_i - LOUD.I) <= LOUD_TOLERANCE && +m.input_tp <= LOUD.TP + 0.1) return +m.input_i;
  const tmp = `${file}.loud.mp4`;
  const af = `${LOUDNORM}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true,aresample=48000`;
  const res = C.run(ffmpeg, ['-hide_banner', '-y', '-i', file, '-map', '0:v', '-map', '0:a', '-c:v', 'copy', '-af', af, '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', tmp], { cwd, allowFail: true });
  if (res.status !== 0) { fs.rmSync(tmp, { force: true }); return +m.input_i; }
  fs.renameSync(tmp, file);
  const again = parseLoudnorm(C.run(ffmpeg, ['-hide_banner', '-nostats', '-i', file, '-af', `${LOUDNORM}:print_format=json`, '-f', 'null', '-'], { cwd, allowFail: true }).stderr);
  return again ? +again.input_i : null;
}

function validateProject(p) {
  if (!p || p.format !== 'reels-studio/1') throw new C.StudioError('스튜디오 project 파일이 아니에요(format이 달라요).');
  if (!C.parseVersionName(p.name || '')) throw new C.StudioError(`project 이름이 올바르지 않아요: ${p.name} (예: xhs_v1)`);
  if (!Array.isArray(p.cuts) || !p.cuts.length) throw new C.StudioError('컷이 하나도 없어요.');
  for (const c of p.cuts) {
    if (!p.sources[c.clip]) throw new C.StudioError(`컷 ${c.name}의 원본 ${c.clip}이 sources에 없어요.`);
    if (!(c.dur > 0) || !(c.start >= 0)) throw new C.StudioError(`컷 ${c.name}의 시간이 올바르지 않아요.`);
  }
}

// 편집본에서 들리는 내레이션 줄(시작 시간 t0가 있는 것만).
function narrationLines(project) {
  return placeNarration(project.cuts, project.narration?.items || []).filter((x) => x.t0 != null && x.vol > 0);
}

function buildFfmpegArgs({ project, datePath, assName, fontsRel, audioOf, outFile }) {
  const args = ['-hide_banner', '-y'];
  const filters = [];
  const lines = narrationLines(project);
  const anyAudio = project.cuts.some((c) => audioOf[c.clip]) || lines.length > 0;
  let input = 0;
  const pairs = [];
  for (const c of project.cuts) {
    const src = path.join(datePath, project.sources[c.clip]);
    args.push('-ss', String(c.start), '-t', String(c.dur), '-i', src);
    const vi = input;
    input += 1;
    filters.push(`[${vi}:v]${VIDEO_CHAIN},tpad=stop_mode=clone:stop_duration=1,trim=duration=${c.dur},setpts=PTS-STARTPTS[v${vi}]`);
    let aLabel = null;
    if (anyAudio) {
      if (audioOf[c.clip]) {
        filters.push(`[${vi}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration=${c.dur},asetpts=PTS-STARTPTS[a${vi}]`);
        aLabel = `a${vi}`;
      } else {
        args.push('-f', 'lavfi', '-t', String(c.dur), '-i', 'anullsrc=r=48000:cl=stereo');
        const ai = input;
        input += 1;
        filters.push(`[${ai}:a]aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS[a${vi}]`);
        aLabel = `a${vi}`;
      }
    }
    pairs.push(`[v${vi}]${aLabel ? `[${aLabel}]` : ''}`);
  }
  const n = project.cuts.length;
  filters.push(`${pairs.join('')}concat=n=${n}:v=1:a=${anyAudio ? 1 : 0}[vc]${anyAudio ? '[ac]' : ''}`);
  filters.push(`[vc]ass=filename=${assName}:fontsdir=${fontsRel}[vo]`);
  if (lines.length) {
    // 원래 소리 크기를 맞추고, 줄마다 제자리(t0)에 늦춰 깐 다음 섞는다. 길이는 영상 길이(첫 입력) 그대로.
    const orig = project.narration?.orig ?? 1;
    filters.push(`[ac]volume=${orig}[base]`);
    const mix = ['[base]'];
    lines.forEach((ln, i) => {
      args.push('-ss', String(ln.from), '-t', String(ln.dur), '-i', path.join(datePath, ln.file));
      const ni = input;
      input += 1;
      const ms = Math.round(ln.t0 * 1000);
      filters.push(`[${ni}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${ln.vol},adelay=${ms}|${ms},asetpts=PTS-STARTPTS[n${i}]`);
      mix.push(`[n${i}]`);
    });
    filters.push(`${mix.join('')}amix=inputs=${mix.length}:duration=first:dropout_transition=0:normalize=0[am]`);
    filters.push(`[am]${LOUDNORM},aresample=48000[ao]`);
  } else if (anyAudio) filters.push(`[ac]${LOUDNORM},aresample=48000[ao]`);
  args.push('-filter_complex', filters.join(';'), '-map', '[vo]');
  if (anyAudio) args.push('-map', '[ao]', '-c:a', 'aac', '-b:a', '192k');
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-r', '30', '-movflags', '+faststart', outFile);
  return args;
}

function render(root, projectFile, { force = false, log = () => {} } = {}) {
  const project = C.readJson(projectFile);
  validateProject(project);
  const datePath = C.dateDirPath(root, project.date);
  const work = path.join(datePath, C.WORK_DIR);
  const editDir = C.editDirPath(datePath);
  fs.mkdirSync(editDir, { recursive: true });
  const outFile = path.join(editDir, `${project.name}.mp4`);
  if (fs.existsSync(outFile) && !force) throw new C.StudioError(`이미 있어요: ${project.name}.mp4 — 덮어쓰지 않고 새 버전(vN+1)으로 만들어 주세요.`);

  const fontsDir = path.join(root, 'fonts');
  if (!fs.existsSync(fontsDir) || !fs.readdirSync(fontsDir).some((f) => /\.(ttf|otf)$/i.test(f))) {
    throw new C.StudioError('작업 폴더 fonts/에 글꼴이 없어요. /studio-doctor 로 점검해 주세요.');
  }
  const platform = C.loadPlatform(project.platform);
  const style = C.loadStyle(root, project.style || 'basic');
  const custom = readCustomFonts(root);
  const unknown = ['subs', 'title'].map((k) => project.look?.[k]?.font).filter((id) => id && !lookFonts({ look: { subs: { font: id } } }, custom).length);
  if (unknown.length) throw new C.StudioError(`글꼴을 찾지 못했어요: ${unknown.join(', ')} — 내 글꼴이면 node fonts.cjs "<작업 폴더>" --add <파일> 로 다시 넣어 주세요.`);
  const missing = lookFonts(project, custom).filter((f) => !hasFont(root, f));
  if (missing.length) throw new C.StudioError(`고른 글꼴이 아직 없어요: ${missing.map((f) => f.family).join(', ')} — node fonts.cjs "<작업 폴더>" 로 받아 주세요.`);
  if (project.needsTranslation) log(`주의: ${project.name}은 아직 번역 전이에요(자막이 한국어로 나와요).`);

  for (const ln of project.narration?.items || []) {
    if (!/^work\/narration\/[A-Za-z0-9_.-]+\.m4a$/.test(ln.file || '') || !fs.existsSync(path.join(datePath, ln.file))) throw new C.StudioError(`내레이션 소리 파일이 없어요: ${ln.file} — node narrate.cjs로 다시 넣어 주세요.`);
  }
  const audioOf = {};
  for (const clip of new Set(project.cuts.map((c) => c.clip))) {
    audioOf[clip] = C.probe(path.join(datePath, project.sources[clip])).hasAudio;
  }
  const assName = `${project.name}.ass`;
  fs.writeFileSync(path.join(work, assName), buildAss({ project, style, platform, fonts: custom }), 'utf8');
  const fontsRel = path.relative(work, fontsDir).split(path.sep).join('/');
  const tmpOut = path.join(editDir, `${project.name}.rendering.mp4`);
  const args = buildFfmpegArgs({ project, datePath, assName, fontsRel, audioOf, outFile: tmpOut });

  const ffmpeg = C.requireAssFfmpeg();
  const res = C.run(ffmpeg, args, { cwd: work, allowFail: true });
  const logFile = path.join(work, `${project.name}.ffmpeg.txt`);
  fs.writeFileSync(logFile, `ffmpeg ${args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}\n\n${res.stderr || ''}`, 'utf8');
  if (res.status !== 0) {
    fs.rmSync(tmpOut, { force: true });
    const tail = (res.stderr || '').trim().split(/\r?\n/).slice(-12).join('\n');
    throw new C.StudioError(`렌더 실패 (기록: ${path.relative(root, logFile)})\n${tail}`);
  }
  const lufs = project.cuts.some((c) => audioOf[c.clip]) || narrationLines(project).length ? fixLoudness(ffmpeg, tmpOut, work) : null;
  fs.renameSync(tmpOut, outFile);
  const snapshot = { ...project, rendered: { at: new Date().toISOString(), duration: totalDuration(project.cuts), video: `${project.name}.mp4`, lufs } };
  C.writeJsonAtomic(path.join(editDir, `${project.name}.project.json`), snapshot);
  return { video: outFile, duration: snapshot.rendered.duration, lufs };
}

// 스튜디오에서 고른 글꼴(project.look) 목록.
function lookFonts(project, extra = []) {
  const ids = ['subs', 'title'].map((k) => project.look?.[k]?.font).filter(Boolean);
  return [...new Set(ids)].map((id) => fontById(id, extra)).filter(Boolean);
}

async function main() {
  const [root, file] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!root || !file) throw new C.StudioError('사용법: node render.cjs <작업 폴더> <project.json>');
  const rootAbs = path.resolve(root);
  const projectFile = path.resolve(root, file);
  // 고른 글꼴이 없으면 먼저 받는다(예전에 준비한 작업 폴더).
  const need = lookFonts(C.readJson(projectFile)).filter((f) => f.url && !hasFont(rootAbs, f));
  if (need.length) await ensureFonts(rootAbs, (m) => console.log(m), { only: need.map((f) => f.id) });
  const res = render(rootAbs, projectFile, { force: process.argv.includes('--force'), log: (m) => console.log(m) });
  console.log(JSON.stringify({ ok: true, ...res }));
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof C.StudioError ? err.message : err);
    process.exit(1);
  });
}

module.exports = { render, narrationLines, buildFfmpegArgs, validateProject, lookFonts, parseLoudnorm };
