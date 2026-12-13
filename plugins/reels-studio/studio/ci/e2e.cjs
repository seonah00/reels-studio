'use strict';
// 처음부터 끝까지 한 바퀴: 원본 준비 → v1 만들기 → 렌더 → 스튜디오 API로 고치기 저장 → 반영 → v2 렌더 → 확인.
// Windows·macOS 자동 시험(GitHub Actions)과 내 컴퓨터 시험에 같이 쓴다.
// 실행: node ci/e2e.cjs [--out ci-out] [--words] [--sample <영상 파일>]
//   --words   실제 받아쓰기까지(faster-whisper 필요). 없으면 받아쓰기 결과를 미리 만든 것으로 대신한다.
//   --sample  직접 찍은 시험 영상. 없으면 ffmpeg로 색 막대 + 소리 영상을 만든다.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const C = require('../lib/common.cjs');
const { prepare } = require('../prepare.cjs');
const { init } = require('../init.cjs');
const { render } = require('../render.cjs');
const { apply } = require('../apply.cjs');
const { markEdits } = require('../done.cjs');
const { narrate } = require('../narrate.cjs');
const { ensureFonts } = require('../fonts.cjs');
const { createStudioServer } = require('../server.cjs');

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const OUT = path.resolve(arg('--out') || 'ci-out');
const ROOT = path.join(OUT, '작업 폴더');
const DATE = '0101 시험';
const log = (m) => console.log(`· ${m}`);

const FAKE_WORDS = [
  { w: '안녕하세요', s: 0.3, e: 0.9 }, { w: '오늘은', s: 1.0, e: 1.4 }, { w: '선크림을', s: 1.5, e: 2.1 },
  { w: '음', s: 2.6, e: 2.8 }, { w: '보여드릴게요', s: 3.0, e: 3.8 },
];

function makeSamples(datePath) {
  const ffmpeg = C.requireExe('ffmpeg');
  const sample = arg('--sample');
  if (sample) {
    fs.copyFileSync(sample, path.join(datePath, `IMG 0001${path.extname(sample)}`));
  } else {
    C.run(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30:duration=5',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=5', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(datePath, 'IMG 0001.mp4')]);
  }
  C.run(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'smptebars=size=1280x720:rate=30:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(datePath, '화면 0002.mov')]);
}

function checkVideo(file, { minDur }) {
  const info = C.probe(file);
  assert.equal(info.width, 1080, '가로 1080');
  assert.equal(info.height, 1920, '세로 1920');
  assert.ok(info.hasAudio, '소리 트랙');
  assert.ok(info.duration >= minDur, `길이 ${info.duration} >= ${minDur}`);
  return info;
}

async function serverRoundTrip(videoId) {
  const server = createStudioServer({ root: ROOT });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const list = await (await fetch(`${base}/api/videos`)).json();
    assert.ok(list.data.videos.some((v) => v.id === videoId && v.latest), '목록에 v1');
    const bundle = (await (await fetch(`${base}/api/project?video=${encodeURIComponent(videoId)}`)).json()).data;
    const cap = bundle.project.subs.items[0];
    const filler = bundle.words.a.find((w) => w.w === '음');
    const edits = {
      removeWords: filler ? [{ clip: 'a', s: filler.s, e: filler.e, text: filler.w }] : [],
      removeCuts: [{ cut: bundle.project.cuts[bundle.project.cuts.length - 1].name }],
      captions: [{ id: cap.id, clip: cap.clip, s: cap.s, e: cap.e, text: `${cap.text}!`, pos: 'top' }],
      hook: { text: '선크림 3개 써 봤어요', ko: '선크림 3개 써 봤어요', until: 1.5 },
      style: 'soft-talk',
      request: { at: new Date().toISOString(), done: false, doneIn: null },
    };
    const res = await fetch(`${base}/api/edits?video=${encodeURIComponent(videoId)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(edits),
    });
    assert.equal(res.status, 200, `고치기 저장 ${res.status}`);
    const memo = await fetch(`${base}/api/feedback?video=${encodeURIComponent(videoId)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ time: 1, text: '더 밝게' }),
    });
    assert.ok(memo.ok, `메모 저장 ${memo.status}`);
    const proxy = await fetch(`${base}/proxy?video=${encodeURIComponent(videoId)}&clip=a`, { headers: { Range: 'bytes=0-9' } });
    assert.equal(proxy.status, 206, '미리보기 영상');
    const page = await (await fetch(`${base}/`)).text();
    assert.match(page, /<script src="\/?app.js"/, "페이지");
  } finally {
    server.close();
  }
}

async function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  const datePath = path.join(ROOT, DATE);
  fs.mkdirSync(datePath, { recursive: true });
  const t0 = Date.now();

  log('글꼴 받기');
  assert.ok(await ensureFonts(ROOT, log), '글꼴');
  log('시험 영상 만들기');
  makeSamples(datePath);

  const useWords = process.argv.includes('--words');
  log(`원본 준비 (받아쓰기 ${useWords ? '실제' : '미리 만든 것'})`);
  const clips = prepare(ROOT, DATE, { words: useWords, model: 'tiny', log });
  assert.deepEqual(Object.keys(clips), ['a', 'b']);
  assert.equal(clips.b.hasAudio, false);
  // 만든 시험 영상은 삐 소리라 받아쓰면 낱말이 0개다. 받아쓰기가 돌았는지만 보고, 뒤 단계는 미리 만든 낱말로 한다.
  const wordsFile = path.join(datePath, 'work', 'words', 'a.json');
  if (useWords) assert.ok(Array.isArray(C.readJson(wordsFile)), '받아쓰기 결과 파일');
  if (!useWords || C.readJson(wordsFile).length === 0) {
    if (useWords) log('받아쓴 낱말이 없어 미리 만든 낱말로 이어 가요');
    C.writeJsonAtomic(wordsFile, FAKE_WORDS);
  }

  log('v1 만들기 (샤오홍슈·틱톡)');
  const made = init(ROOT, DATE, ['xhs', 'tiktok']);
  assert.equal(made.length, 2);
  // Claude가 하는 번역을 대신한다.
  const xhsFile = path.join(datePath, 'work', 'xhs_v1.json');
  const xhs = C.readJson(xhsFile);
  C.writeJsonAtomic(xhsFile, { ...xhs, needsTranslation: false,
    subs: { ...xhs.subs, items: xhs.subs.items.map((c) => ({ ...c, text: `中文${c.id}`, needsTranslation: undefined })) },
    hook: { text: '试了3款防晒', ko: '선크림 3개 써 봤어요', until: 2 } });

  log('v1 렌더');
  const r1 = render(ROOT, xhsFile, { log });
  const v1 = checkVideo(r1.video, { minDur: 3 });
  log(`v1 ${v1.duration.toFixed(2)}초`);

  log('스튜디오 API로 고치기 저장');
  await serverRoundTrip(`${DATE}/편집/xhs_v1.mp4`);

  log('반영 → v2');
  const editsFile = path.join(datePath, '편집', 'xhs_v1.edits.json');
  const ap = apply(ROOT, editsFile);
  assert.equal(ap.name, 'xhs_v2');
  const r2 = render(ROOT, ap.project, { log });
  const v2 = checkVideo(r2.video, { minDur: 1 });
  assert.ok(v2.duration < v1.duration, 'v2가 더 짧음(컷 뺌)');
  markEdits(editsFile, 'xhs_v2.mp4');
  assert.equal(C.readJson(editsFile).request.done, true);

  log('같은 이름 덮어쓰기 막기');
  assert.throws(() => render(ROOT, ap.project), /이미 있어요|덮어/);

  log('목소리 넣기 → v3 (스튜디오에서 고친 것 없이)');
  const voice = path.join(OUT, 'voice.wav');
  C.run(C.requireExe('ffmpeg'), ['-hide_banner', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.8', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=0.8',
    '-filter_complex', '[1:a]atrim=duration=0.7[gap];[0:a][gap][2:a]concat=n=3:v=0:a=1', voice]);
  const v2Rel = path.relative(ROOT, r2.video);
  const nr = narrate(ROOT, v2Rel, { lines: [{ file: voice, at: 0.2, split: true, text: '시험 목소리' }], orig: 0.3 });
  assert.equal(nr.added.length, 2, '쉬는 곳에서 두 줄로 나뉨');
  const v2Edits = path.join(path.dirname(r2.video), 'xhs_v2.edits.json');
  const ap3 = apply(ROOT, v2Edits);
  assert.ok(ap3.report.includes('내레이션 2줄 넣음'), ap3.report.join(' / '));
  const r3 = render(ROOT, ap3.project, { log });
  checkVideo(r3.video, { minDur: 1 });
  assert.ok(Math.abs(r3.lufs - -14) < 1, `v3 소리 크기 ${r3.lufs}`);
  assert.equal(C.readJson(path.join(path.dirname(r3.video), 'xhs_v3.project.json')).narration.items.length, 2);
  markEdits(v2Edits, 'xhs_v3.mp4');

  const summary = { ok: true, os: process.platform, seconds: Math.round((Date.now() - t0) / 1000), v1: v1.duration, v2: v2.duration, v3lufs: r3.lufs, report: ap.report, report3: ap3.report };
  C.writeJsonAtomic(path.join(OUT, 'summary.json'), summary);
  console.log(JSON.stringify(summary, null, 1));
}

main().catch((err) => {
  console.error(err instanceof C.StudioError ? err.message : err);
  process.exit(1);
});
