'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { applyEdits } = require('../apply.cjs');
const { validateEdits } = require('../lib/edits.cjs');
const { speechCuts, captionGroups } = require('../init.cjs');
const { wrapText, assColor, buildAss } = require('../lib/ass.cjs');

const BASE = {
  format: 'reels-studio/1', name: 'xhs_v1', date: '0101', platform: 'xhs', lang: 'zh', style: 'basic',
  sources: { a: 'IMG_1.mp4', b: 'IMG_2.mov' },
  cuts: [{ name: 'a1', clip: 'a', start: 0, dur: 5 }, { name: 'b1', clip: 'b', start: 0, dur: 3 }],
  subs: { position: 'bottom', items: [
    { id: 's1', clip: 'a', s: 0.2, e: 1.5, text: '大家好', ko: '안녕하세요', pos: null },
    { id: 's2', clip: 'a', s: 2, e: 4, text: '今天', ko: '오늘은', pos: null },
  ] },
  hook: { text: '旧', ko: '옛', until: 2 },
};
const WORDS = { a: [{ w: '안녕하세요', s: 0.2, e: 1.5 }, { w: '오늘은', s: 2, e: 4 }, { w: '하나', s: 6, e: 6.5 }, { w: '더', s: 6.6, e: 7 }] };

test('apply: word removal + caption edit + hook + style', () => {
  const edits = validateEdits({
    removeWords: [{ clip: 'a', s: 2, e: 2.5 }],
    removeCuts: [{ cut: 'b1' }],
    captions: [{ id: 's2', clip: 'a', s: 2, e: 4, text: '今天我', pos: 'top' }],
    hook: { text: '新', ko: '새', until: 1.5 },
    style: 'soft-talk',
  });
  const { project, report } = applyEdits(BASE, edits, { name: 'xhs_v2', wordsOf: (c) => WORDS[c] });
  assert.equal(project.name, 'xhs_v2');
  assert.deepEqual(project.cuts.map((c) => c.name), ['a1', 'a1-2']);
  assert.equal(project.subs.items.find((i) => i.id === 's2').text, '今天我');
  assert.equal(project.subs.items.find((i) => i.id === 's2').pos, 'top');
  assert.equal(project.subs.items.find((i) => i.id === 's2').ko, '오늘은');
  assert.deepEqual(project.hook, { text: '新', ko: '새', until: 1.5 });
  assert.equal(project.style, 'soft-talk');
  assert.equal(project.rendered, undefined);
  assert.ok(report.length >= 4);
});

test('apply: added cut gets new captions from words, flagged for translation', () => {
  const edits = validateEdits({ addCuts: [{ clip: 'a', start: 5.9, dur: 1.2, after: 'a1' }] });
  const { project } = applyEdits(BASE, edits, { name: 'xhs_v2', wordsOf: (c) => WORDS[c] });
  assert.deepEqual(project.cuts.map((c) => c.name), ['a1', 'add-1', 'b1']);
  const added = project.subs.items.filter((i) => i.needsTranslation);
  assert.equal(added.length, 1);
  assert.equal(added[0].ko, '하나 더');
  assert.equal(project.needsTranslation, true);
});

test('apply: merged caption (gone) is removed', () => {
  const edits = validateEdits({ captions: [{ id: 's1', clip: 'a', s: 0.2, e: 4, text: '大家好 今天' }, { id: 's2', clip: 'a', s: 2, e: 4, text: null, gone: true }] });
  const { project } = applyEdits(BASE, edits, { name: 'xhs_v2' });
  assert.deepEqual(project.subs.items.map((i) => i.id), ['s1']);
});

test('apply: removing everything is refused', () => {
  const edits = validateEdits({ removeCuts: [{ cut: 'a1' }, { cut: 'b1' }] });
  assert.throws(() => applyEdits(BASE, edits, { name: 'xhs_v2' }), /남는 컷이 없어요/);
});

test('edits validation rejects bad shapes', () => {
  assert.throws(() => validateEdits([]), /객체가 아니에요/);
  assert.throws(() => validateEdits({ removeWords: [{ clip: 'a', s: 2, e: 1 }] }), /끝이 시작보다/);
  assert.throws(() => validateEdits({ captions: [{ id: '../x', clip: 'a', s: 0, e: 1, text: 'x' }] }), /id/);
  assert.throws(() => validateEdits({ subsPosition: 'left' }), /top·middle·bottom/);
  assert.throws(() => validateEdits({ hook: { text: 'x', until: 30 } }), /10초/);
});

test('init: long pauses split cuts, captions break on gaps', () => {
  const words = [{ w: '하나', s: 0.5, e: 0.9 }, { w: '둘', s: 1.0, e: 1.3 }, { w: '셋', s: 3.0, e: 3.4 }];
  const cuts = speechCuts('a', words, 10);
  assert.equal(cuts.length, 2);
  assert.equal(cuts[0].start, 0.35);
  const caps = captionGroups('a', words);
  assert.deepEqual(caps.map((c) => c.text), ['하나 둘', '셋']);
});

test('ass: wrap, colors, hook and caption lines', () => {
  assert.deepEqual(wrapText('今天给你们看我最近每天用的防晒', 8), ['今天给你们看我最', '近每天用的防晒']);
  assert.deepEqual(wrapText('I tried three sunscreens today', 12), ['I tried', 'three', 'sunscreens today']);
  assert.equal(assColor('#FFE14D'), '&H004DE1FF');
  const ass = buildAss({ project: BASE, style: { subs: { size: 60, color: '#ffffff' }, title: { size: 100 } }, platform: { font: 'Noto Sans SC', maxChars: 14, safe: { top: 220, bottom: 400 } } });
  assert.match(ass, /Style: Sub,Noto Sans SC,60/);
  assert.match(ass, /Dialogue: 1,0:00:00.00,0:00:02.00,Hook/);
  assert.match(ass, /\\an2\\pos\(540,1490\)\}大家好/);
});

test('ass: a caption waits for the hook when they would sit on the same line', () => {
  const plat = { font: 'Noto Sans SC', maxChars: 14, safe: { top: 220, bottom: 400 } };
  const low = buildAss({ project: BASE, style: { subs: {}, title: { y: 0.72 } }, platform: plat });
  assert.doesNotMatch(low, /Sub,.*大家好/, 'caption entirely under the hook is not drawn');
  assert.match(low, /Dialogue: 0,0:00:02.00,0:00:04.00,Sub,.*今天/, 'next caption starts after the hook');
  const high = buildAss({ project: BASE, style: { subs: {}, title: { y: 0.36 } }, platform: plat });
  assert.match(high, /Dialogue: 0,0:00:00.20,0:00:01.50,Sub,.*大家好/, 'hook far away → caption unchanged');
});

test('hook keeps line breaks written by Claude and wraps each line', () => {
  const { wrapText } = require('../lib/ass.cjs');
  assert.deepEqual(wrapText('콘텐츠 기획\n4주치를 한 번에', 20), ['콘텐츠 기획', '4주치를 한 번에']);
  assert.deepEqual(wrapText('아주 긴 첫 줄은 다시 나눠요\n둘째', 8), ['아주 긴 첫', '줄은 다시', '나눠요', '둘째']);
});

test('look edits are carried into the next project and reported', () => {
  const edits = validateEdits({ look: { subs: { font: 'jua', color: '#FFCC00' } } });
  const { project, report } = applyEdits(BASE, edits, { name: 'xhs_v2' });
  assert.deepEqual(project.look, { subs: { font: 'jua', color: '#FFCC00' } });
  assert.ok(report.some((r) => r.includes('글자 모양')));
  const same = applyEdits({ ...BASE, look: project.look }, validateEdits({ look: project.look }), { name: 'xhs_v3' });
  assert.ok(!same.report.some((r) => r.includes('글자 모양')));
});

test('trimmed cuts keep their name and get the new start and length', () => {
  const name = BASE.cuts[0].name;
  const edits = validateEdits({ trimCuts: [{ cut: name, start: BASE.cuts[0].start + 0.3, dur: 1.2 }] });
  const { project, report } = applyEdits(BASE, edits, { name: 'xhs_v2' });
  const c = project.cuts.find((x) => x.name === name || x.name.startsWith(`${name}-`));
  assert.equal(c.dur <= 1.2, true);
  assert.equal(c.start >= BASE.cuts[0].start + 0.3 - 1e-9, true);
  assert.ok(report.some((r) => r.includes('컷 길이')));
  assert.throws(() => validateEdits({ trimCuts: [{ cut: name, start: 0, dur: 0.1 }] }), /너무 짧아요/);
});
