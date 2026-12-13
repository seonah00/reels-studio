'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { placeAt, placeNarration, sourceAt } = require('../lib/narration.cjs');
const { applyEdits } = require('../apply.cjs');
const { validateEdits } = require('../lib/edits.cjs');
const { buildFfmpegArgs } = require('../render.cjs');
const { splitBySilence } = require('../narrate.cjs');

const CUTS = [{ name: 'a1', clip: 'a', start: 0, dur: 4 }, { name: 'b1', clip: 'b', start: 10, dur: 3 }, { name: 'a2', clip: 'a', start: 8, dur: 2 }];
const BASE = {
  format: 'reels-studio/1', name: 'xhs_v1', date: '0101', platform: 'xhs', lang: 'ko', style: 'basic',
  sources: { a: 'A.mp4', b: 'B.mp4' }, cuts: CUTS, subs: { position: 'bottom', items: [] }, hook: { text: '', until: 2 },
};
const line = (id, clip, at, extra = {}) => ({ id, file: `work/narration/${id}.m4a`, from: 0, dur: 1.5, clip, at, text: '', vol: 1, ...extra });

test('narration: source point maps to edit time and follows cut order', () => {
  assert.equal(placeAt(CUTS, 'b', 11), 5);
  assert.equal(placeAt(CUTS, 'a', 9), 8);
  // 순서를 바꾸면 같은 원본 자리를 따라간다
  assert.equal(placeAt([CUTS[1], CUTS[0], CUTS[2]], 'b', 11), 1);
  // 시작 자리가 잘려 나갔으면 2초 안의 다음 컷 첫머리로, 더 멀면 안 들림
  assert.equal(placeAt(CUTS, 'a', 6.5), 7);
  assert.equal(placeAt(CUTS, 'a', 5), null);
  assert.deepEqual(sourceAt(CUTS, 5), { clip: 'b', at: 11 });
  assert.deepEqual(placeNarration(CUTS, [line('n1', 'b', 10)]).map((x) => x.t0), [4]);
});

test('narration: apply merges new lines, studio moves and removals', () => {
  const pending = { orig: 0.3, items: [line('n1', 'a', 1), line('n2', 'b', 10.5), line('n3', 'a', 8.2)] };
  const edits = validateEdits({
    removeCuts: [{ cut: 'a2' }],
    narration: [{ id: 'n1', clip: 'a', at: 2, vol: 0.8 }, { id: 'n2', clip: 'b', at: 10.5, vol: 1, gone: true }],
  });
  const { project, report } = applyEdits(BASE, edits, { name: 'xhs_v2', pending });
  assert.deepEqual(project.narration.items.map((x) => x.id), ['n1', 'n3']);
  assert.equal(project.narration.items[0].at, 2);
  assert.equal(project.narration.items[0].vol, 0.8);
  assert.equal(project.narration.orig, 0.3);
  assert.ok(report.includes('내레이션 3줄 넣음'));
  assert.ok(report.includes('내레이션 1줄 뺌'));
  assert.ok(report.some((r) => r.includes('안 들리게 된 내레이션 1줄')));
  // 다음 버전(새 narration.json은 비어 있음): 들어간 줄은 그대로 이어진다. 같은 id가 또 와도 두 번 넣지 않는다.
  const again = applyEdits({ ...BASE, ...project }, validateEdits({ narrationOrig: 0.5 }), { name: 'xhs_v3', pending: { orig: null, items: [line('n1', 'a', 1)] } });
  assert.equal(again.project.narration.items.length, 2);
  assert.equal(again.project.narration.orig, 0.5);
});

test('narration: render mixes each line at its place, even without clip audio', () => {
  const project = { ...BASE, narration: { orig: 0.4, items: [line('n1', 'b', 11), line('n2', 'a', 5)] } };
  const args = buildFfmpegArgs({ project, datePath: '/d', assName: 'x.ass', fontsRel: 'fonts', audioOf: { a: false, b: false }, outFile: 'o.mp4' });
  const fc = args[args.indexOf('-filter_complex') + 1];
  assert.ok(args.includes(path.join('/d', 'work/narration/n1.m4a')));
  assert.ok(!args.includes(path.join('/d', 'work/narration/n2.m4a')), '잘려 나간 자리의 줄은 넣지 않음');
  assert.match(fc, /adelay=5000\|5000/);
  assert.match(fc, /\[ac\]volume=0\.4\[base\]/);
  assert.match(fc, /amix=inputs=2:duration=first/);
  assert.ok(args.includes('[ao]'));
});

test('narration: recording splits at pauses into phrases', () => {
  assert.deepEqual(splitBySilence(6, [[2, 3], [4.1, 4.2]]), [[0, 2.08], [2.92, 4.18], [4.12, 6]]);
  assert.deepEqual(splitBySilence(3, []), [[0, 3]]);
  assert.throws(() => validateEdits({ narration: [{ id: 'n1', clip: 'a', at: 1, vol: 3 }] }));
});
