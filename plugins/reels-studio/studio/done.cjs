'use strict';
// 렌더가 끝난 뒤 고친 내용(edits.json)의 항목을 반영됨으로 표시한다. 메모는 Claude가 반영한 것만 따로 표시한다.
// 실행: node done.cjs <작업 폴더> <날짜>/편집/xhs_v1.edits.json xhs_v2.mp4
//       node done.cjs <작업 폴더> <날짜>/편집/xhs_v1.feedback.json xhs_v2.mp4 <메모id> [<메모id> …]
const path = require('node:path');
const C = require('./lib/common.cjs');

const LISTS = ['removeWords', 'removeCuts', 'addCuts', 'captions', 'trimCuts', 'narration'];

function markEdits(file, doneIn) {
  // 목소리만 넣고 스튜디오에서 고친 게 없으면 edits 파일이 없다 → 반영됨 표시만 남긴다.
  const edits = C.readJsonIf(file, {});
  const next = { ...edits };
  for (const k of LISTS) next[k] = (edits[k] || []).map((x) => ({ ...x, done: true, doneIn }));
  if (edits.hook) next.hook = { ...edits.hook, done: true, doneIn };
  next.request = { ...(edits.request || { at: null }), done: true, doneIn };
  C.writeJsonAtomic(file, next);
  return LISTS.reduce((n, k) => n + next[k].length, 0);
}

function markMemos(file, doneIn, ids) {
  const fb = C.readJson(file);
  const want = new Set(ids);
  let n = 0;
  const items = (fb.items || []).map((it) => {
    if (!want.has(it.id)) return it;
    n += 1;
    return { ...it, done: true, doneIn };
  });
  C.writeJsonAtomic(file, { ...fb, items });
  return n;
}

if (require.main === module) {
  const [root, file, doneIn, ...ids] = process.argv.slice(2);
  try {
    if (!root || !file || !doneIn) throw new C.StudioError('사용법: node done.cjs <작업 폴더> <edits.json|feedback.json> <새 영상 이름> [메모id…]');
    const abs = path.resolve(root, file);
    const n = abs.endsWith('.feedback.json') ? markMemos(abs, doneIn, ids) : markEdits(abs, doneIn);
    console.log(JSON.stringify({ ok: true, marked: n }));
  } catch (err) {
    console.error(err instanceof C.StudioError ? err.message : err);
    process.exit(1);
  }
}

module.exports = { markEdits, markMemos };
