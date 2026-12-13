'use strict';
// 고친 내용 반영(계산만, ffmpeg 안 부름): 편집/<이름>.project.json + 편집/<이름>.edits.json → work/<플랫폼>_v(N+1).json
// 그다음 render.cjs로 렌더한다. 메모(feedback.json)는 사람 말이라 여기서 다루지 않는다(Claude가 반영).
// 실행: node apply.cjs <작업 폴더> <날짜>/편집/xhs_v1.edits.json
const fs = require('node:fs');
const path = require('node:path');
const C = require('./lib/common.cjs');
const { validateEdits } = require('./lib/edits.cjs');
const { removeRanges, removeCutsByName, insertCuts, placeCaptions, applyOrder } = require('./lib/cuts.cjs');
const { captionGroups } = require('./init.cjs');
const { placeNarration } = require('./lib/narration.cjs');
const { readPending, narrationPath } = require('./narrate.cjs');

// 그 플랫폼의 다음 버전 번호(work·편집 둘 다 보고 가장 큰 것 + 1)
function nextVersionName(datePath, platform) {
  let max = 0;
  for (const dir of [path.join(datePath, C.WORK_DIR), C.editDirPath(datePath)]) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { /* 없음 */ }
    for (const n of names) {
      const v = C.parseVersionName(n.replace(/\..*$/, ''));
      if (v && v.platform === platform) max = Math.max(max, v.n);
    }
  }
  return `${platform}_v${max + 1}`;
}

// 넣은 컷 구간의 말을 새 자막으로(이미 자막이 걸린 낱말은 뺌).
function captionsForAdded(adds, items, wordsOf, lang) {
  const out = [];
  let seq = 0;
  for (const add of adds) {
    const covered = (w) => items.some((it) => it.clip === add.clip && w.s < it.e && w.e > it.s);
    const words = (wordsOf(add.clip) || []).filter((w) => w.s >= add.start - 0.05 && w.e <= add.start + add.dur + 0.05 && !covered(w));
    for (const g of captionGroups(add.clip, words)) {
      seq += 1;
      out.push({ ...g, id: `n${Date.now().toString(36)}${seq}`, needsTranslation: lang !== 'ko' });
    }
  }
  return out;
}

// 내레이션: 이 버전에 있던 줄 + Claude가 새로 넣은 줄(pending) → 스튜디오에서 옮기거나 뺀 것 반영.
function mergeNarration(base, edits, pending, cuts, report) {
  const had = base.narration?.items || [];
  const known = new Set(had.map((x) => x.id));
  const fresh = (pending?.items || []).filter((x) => !known.has(x.id));
  const changes = new Map(edits.narration.map((x) => [x.id, x]));
  let items = [...had, ...fresh].map((x) => (changes.has(x.id) ? { ...x, clip: changes.get(x.id).clip, at: changes.get(x.id).at, vol: changes.get(x.id).vol, gone: changes.get(x.id).gone } : x));
  const gone = items.filter((x) => x.gone).length;
  items = items.filter((x) => !x.gone).map(({ gone: _g, ...x }) => x);
  const orig = edits.narrationOrig ?? pending?.orig ?? base.narration?.orig ?? 1;
  if (fresh.length) report.push(`내레이션 ${fresh.length}줄 넣음`);
  const moved = edits.narration.filter((x) => !x.gone && (known.has(x.id) || fresh.some((f) => f.id === x.id))).length;
  if (moved) report.push(`내레이션 ${moved}줄 옮김·소리 크기 바꿈`);
  if (gone) report.push(`내레이션 ${gone}줄 뺌`);
  if (orig !== (base.narration?.orig ?? 1) && items.length) report.push(`원래 소리 크기 ${Math.round(orig * 100)}%`);
  const silent = placeNarration(cuts, items).filter((x) => x.t0 == null).length;
  if (silent) report.push(`컷을 빼서 안 들리게 된 내레이션 ${silent}줄`);
  return items.length ? { orig, items } : null;
}

function applyEdits(base, edits, { wordsOf = () => [], name, pending = null }) {
  const report = [];
  // 길이를 먼저 바꾸고(이름은 그대로) 그다음 빼기·넣기·순서.
  const trims = new Map(edits.trimCuts.map((t) => [t.cut, t]));
  const trimmed = base.cuts.map((c) => (trims.has(c.name) ? { ...c, start: trims.get(c.name).start, dur: trims.get(c.name).dur } : c));
  const nTrim = base.cuts.filter((c) => trims.has(c.name)).length;
  if (nTrim) report.push(`컷 길이 ${nTrim}개 바꿈`);
  let cuts = removeCutsByName(trimmed, edits.removeCuts.map((r) => r.cut));
  if (edits.removeCuts.length) report.push(`컷 ${edits.removeCuts.length}개 뺌`);
  // 넣기를 먼저(넣을 자리 이름이 그대로일 때), 낱말 빼기는 그 다음(넣은 컷 안의 낱말도 빠지게). 스튜디오 화면과 같은 순서.
  const known = new Set(Object.keys(base.sources));
  for (const a of edits.addCuts) if (!known.has(a.clip)) throw new C.StudioError(`넣을 컷의 원본 ${a.clip}을 모르겠어요.`);
  cuts = insertCuts(cuts, edits.addCuts.map((a) => ({ name: a.id, clip: a.clip, start: a.start, dur: a.dur, after: a.after })));
  if (edits.addCuts.length) report.push(`컷 ${edits.addCuts.length}개 넣음`);
  if (edits.order && edits.order.length) {
    const before = cuts.map((c) => c.name).join(',');
    cuts = applyOrder(cuts, edits.order);
    if (cuts.map((c) => c.name).join(',') !== before) report.push('컷 순서 바꿈');
  }
  cuts = removeRanges(cuts, edits.removeWords);
  if (edits.removeWords.length) report.push(`낱말 ${edits.removeWords.length}개 뺌`);
  if (!cuts.length) throw new C.StudioError('다 빼면 남는 컷이 없어요.');

  // 자막: 같은 id는 바꾸고, gone이면 지우고, 새 id(나누기)는 더한다.
  let items = [...(base.subs?.items || [])];
  for (const c of edits.captions) {
    const idx = items.findIndex((it) => it.id === c.id);
    if (c.gone) {
      if (idx >= 0) items = items.filter((_, i) => i !== idx);
      continue;
    }
    const prev = idx >= 0 ? items[idx] : {};
    const next = { ...prev, id: c.id, clip: c.clip, s: c.s, e: c.e, text: c.text, ko: c.ko ?? prev.ko ?? c.text, pos: c.pos };
    // 스튜디오에서 새로 쓴 자막: 영상 언어가 한국어가 아닌데 한글로 썼으면 번역이 필요하다.
    if (idx < 0 && base.lang !== 'ko' && /[\uac00-\ud7a3]/.test(c.text)) { next.ko = c.text; next.needsTranslation = true; }
    items = idx >= 0 ? items.map((it, i) => (i === idx ? next : it)) : [...items, next];
  }
  const added = captionsForAdded(edits.addCuts, items, wordsOf, base.lang);
  items = [...items, ...added].sort((a, b) => (a.clip === b.clip ? a.s - b.s : a.clip.localeCompare(b.clip)));
  // 스튜디오 [자막 추가]로 쓴 자막은 id가 u- 로 시작한다.
  const fresh = edits.captions.filter((c) => !c.gone && c.id.startsWith('u-')).length;
  const fixed = edits.captions.length - fresh;
  if (fixed) report.push(`자막 ${fixed}곳 고침`);
  if (fresh) report.push(`새 자막 ${fresh}개 추가`);
  if (added.length) report.push(`넣은 컷에 새 자막 ${added.length}개${base.lang !== 'ko' ? '(번역 필요)' : ''}`);

  const hidden = items.filter((it) => !placeCaptions(cuts, [it]).length).map((it) => it.text);
  if (hidden.length) report.push(`컷을 빼서 안 보이게 된 자막 ${hidden.length}개`);

  const hook = edits.hook ? { text: edits.hook.text, ko: edits.hook.ko || base.hook?.ko || '', until: edits.hook.until } : base.hook;
  if (edits.hook && (edits.hook.text !== base.hook?.text || edits.hook.until !== base.hook?.until)) report.push('후킹 문구 바꿈');
  const style = edits.style || base.style;
  if (style !== base.style) report.push(`스타일 ${base.style} → ${style}`);
  const look = edits.look === undefined ? base.look || null : edits.look;
  if (JSON.stringify(look || null) !== JSON.stringify(base.look || null)) report.push(look ? '글자 모양 바꿈(글꼴·크기·색 등)' : '글자 모양 스타일대로 되돌림');
  const position = edits.subsPosition || base.subs?.position || 'bottom';
  if (position !== (base.subs?.position || 'bottom')) report.push(`자막 기본 위치 ${position}`);

  const narration = mergeNarration(base, edits, pending, cuts, report);

  const { rendered, ...rest } = base;
  const project = {
    ...rest,
    narration,
    name,
    style,
    look,
    cuts,
    subs: { position, items },
    hook,
    needsTranslation: items.some((it) => it.needsTranslation),
    from: { version: base.name, at: new Date().toISOString() },
    // 스튜디오 "이번 버전에서 바뀐 것"에 보여 줄 목록. Claude가 메모로 더 고친 것은 render 전에 notes에 적는다.
    changes: { report, hidden, notes: [] },
  };
  return { project, report, hidden };
}

function apply(root, editsFile) {
  const editsAbs = path.resolve(root, editsFile);
  const baseName = path.basename(editsAbs).replace(/\.edits\.json$/, '');
  const ver = C.parseVersionName(baseName);
  if (!ver) throw new C.StudioError(`edits 파일 이름이 달라요: ${path.basename(editsAbs)} (예: xhs_v1.edits.json)`);
  const editDir = path.dirname(editsAbs);
  const base = C.readJson(path.join(editDir, `${baseName}.project.json`));
  // 스튜디오에서 고친 게 없어도(내레이션만 넣었을 때) 반영할 수 있게, edits 파일이 없으면 빈 것으로.
  const edits = validateEdits(C.readJsonIf(editsAbs, {}));
  const datePath = C.dateDirPath(root, base.date);
  const name = nextVersionName(datePath, ver.platform);
  const wordsDir = path.join(datePath, C.WORK_DIR, 'words');
  const wordsOf = (clip) => C.readJsonIf(path.join(wordsDir, `${clip}.json`), []);
  const pending = readPending(narrationPath(editDir, baseName));
  const { project, report, hidden } = applyEdits(base, edits, { wordsOf, name, pending });
  const out = path.join(datePath, C.WORK_DIR, `${name}.json`);
  C.writeJsonAtomic(out, project);
  return { project: out, name, report, hidden, needsTranslation: project.needsTranslation };
}

if (require.main === module) {
  const [root, file] = process.argv.slice(2);
  try {
    if (!root || !file) throw new C.StudioError('사용법: node apply.cjs <작업 폴더> <edits.json>');
    console.log(JSON.stringify({ ok: true, ...apply(path.resolve(root), file) }, null, 1));
  } catch (err) {
    console.error(err instanceof C.StudioError ? err.message : err);
    process.exit(1);
  }
}

module.exports = { apply, applyEdits, nextVersionName };
