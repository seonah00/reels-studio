'use strict';
// 1단계 준비: 날짜 폴더의 원본을 a, b, c…로 정리하고, 미리보기 파일(540×960 H.264)과 받아쓰기를 만든다.
// 원본은 읽기만 한다. 결과는 <날짜>/work/ 아래에만 쓴다.
// 실행: node prepare.cjs <작업 폴더> <날짜 폴더> [--model small] [--no-words] [--no-proxy]
const fs = require('node:fs');
const path = require('node:path');
const C = require('./lib/common.cjs');

const PROXY_ARGS = ['-vf', 'scale=540:960:force_original_aspect_ratio=increase,crop=540:960,fps=30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-g', '15', '-keyint_min', '15', '-sc_threshold', '0', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart'];

// 0.5초마다 키프레임: 스튜디오가 컷마다 원본 시간을 옮겨도 바로 그린다.
// 이 표시가 없는 폴더의 미리보기는 예전 방식(8초마다)이라 다시 만든다.
const PROXY_MARK = '.keyframes-0.5s';

function makeProxy(src, out, force = false) {
  if (fs.existsSync(out) && !force) return false;
  const tmp = `${out}.tmp.mp4`;
  C.run(C.requireExe('ffmpeg'), ['-v', 'error', '-y', '-i', src, ...PROXY_ARGS, tmp]);
  fs.renameSync(tmp, out);
  return true;
}

function transcribe(root, src, out, model) {
  if (fs.existsSync(out)) return { skipped: true };
  const py = C.findPython(root);
  if (!py) throw new C.StudioError('Python을 찾지 못했어요. /studio-doctor 로 점검해 주세요.');
  const res = C.run(py, [path.join(__dirname, 'words.py'), src, out, '--model', model]);
  return JSON.parse(res.stdout.trim().split(/\r?\n/).pop());
}

function prepare(root, date, { model = 'small', words = true, proxy = true, log = () => {} } = {}) {
  const datePath = C.dateDirPath(root, date);
  const work = path.join(datePath, C.WORK_DIR);
  fs.mkdirSync(path.join(work, 'words'), { recursive: true });
  fs.mkdirSync(path.join(work, 'proxy'), { recursive: true });
  const files = C.listSourceFiles(datePath);
  if (!files.length) throw new C.StudioError(`${date} 폴더에 원본 영상이 없어요(.mp4·.mov).`);

  const mark = path.join(work, 'proxy', PROXY_MARK);
  const rebuild = proxy && !fs.existsSync(mark);
  const clips = {};
  files.forEach((file, i) => {
    const id = C.clipId(i);
    const src = path.join(datePath, file);
    const info = C.probe(src);
    clips[id] = { file: C.nfc(file), ...info };
    if (proxy && makeProxy(src, path.join(work, 'proxy', `${id}.mp4`), rebuild)) log(`미리보기 ${id} ← ${file}`);
    if (words && info.hasAudio) {
      const r = transcribe(root, src, path.join(work, 'words', `${id}.json`), model);
      log(r.skipped ? `받아쓰기 ${id}: 이미 있음` : `받아쓰기 ${id}: 낱말 ${r.words}개 (${r.engine})`);
    }
  });
  C.writeJsonAtomic(path.join(work, 'sources.json'), { date: C.nfc(date), clips });
  if (rebuild) fs.writeFileSync(mark, '');
  return clips;
}

if (require.main === module) {
  const [root, date] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const flag = (n) => process.argv.includes(n);
  const mi = process.argv.indexOf('--model');
  try {
    if (!root || !date) throw new C.StudioError('사용법: node prepare.cjs <작업 폴더> <날짜 폴더>');
    const clips = prepare(path.resolve(root), date, {
      model: mi > 0 ? process.argv[mi + 1] : 'small', words: !flag('--no-words'), proxy: !flag('--no-proxy'), log: (m) => console.log(m),
    });
    console.log(JSON.stringify({ ok: true, clips: Object.keys(clips).length }));
  } catch (err) {
    console.error(err instanceof C.StudioError ? err.message : err);
    process.exit(1);
  }
}

module.exports = { prepare };
