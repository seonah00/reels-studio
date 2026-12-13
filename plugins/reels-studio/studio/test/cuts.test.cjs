'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { removeRanges, insertCuts, editPieces, placeCaptions, totalDuration, locate } = require('../lib/cuts.cjs');

const CUTS = [
  { name: 'talk', clip: 'a', start: 1, dur: 4 },
  { name: 'prod', clip: 'b', start: 0, dur: 2 },
];

test('removing a word in the middle splits the cut in two', () => {
  const out = removeRanges(CUTS, [{ clip: 'a', s: 2.5, e: 3.0 }]);
  assert.deepEqual(out.map((c) => c.name), ['talk', 'talk-2', 'prod']);
  assert.equal(out[0].start, 1);
  assert.equal(out[0].dur, 1.46);
  assert.equal(out[1].start, 3.04);
  assert.equal(totalDuration(out), 5.42);
});

test('pieces shorter than 0.3s are dropped', () => {
  const out = removeRanges(CUTS, [{ clip: 'a', s: 1.1, e: 4.8 }]);
  assert.deepEqual(out.map((c) => c.name), ['prod']);
});

test('removal on another clip leaves the cut alone', () => {
  const out = removeRanges(CUTS, [{ clip: 'c', s: 0, e: 10 }]);
  assert.deepEqual(out, CUTS);
});

test('added cut goes right after the named cut, even when later cuts share its prefix', () => {
  const v3 = [
    { name: 'a1', clip: 'a', start: 0, dur: 4.46 },
    { name: 'a1-2', clip: 'a', start: 4.74, dur: 1 },
    { name: 'a1-2-2', clip: 'a', start: 6.14, dur: 3.13 },
  ];
  const out = insertCuts(v3, [{ clip: 'b', start: 0.5, dur: 1.5, after: 'a1' }, { clip: 'a', start: 5.74, dur: 0.4, after: 'a1-2' }]);
  assert.deepEqual(out.map((c) => c.name), ['a1', 'add-1', 'a1-2', 'add-2', 'a1-2-2']);
});

test('split never renames an untouched cut whose name looks like a piece', () => {
  const v3 = [{ name: 'a1', clip: 'a', start: 0, dur: 4 }, { name: 'a1-2', clip: 'a', start: 5, dur: 2 }];
  const out = removeRanges(v3, [{ clip: 'a', s: 1.5, e: 2 }]);
  assert.deepEqual(out.map((c) => c.name), ['a1', 'a1-3', 'a1-2']);
});

test('added cut without a known anchor goes to the end', () => {
  const out = insertCuts(CUTS, [{ clip: 'b', start: 5, dur: 1, after: 'nope' }]);
  assert.equal(out[out.length - 1].name, 'add-1');
});

test('caption follows the cut into edited time and splits across pieces', () => {
  const split = removeRanges(CUTS, [{ clip: 'a', s: 2.5, e: 3.0 }]);
  assert.deepEqual(editPieces(split, 'a', 2, 3.5), [{ t0: 1, t1: 1.46 }, { t0: 1.46, t1: 1.92 }]);
  const placed = placeCaptions(split, [{ id: 's1', clip: 'a', s: 2, e: 3.5, text: 'x' }]);
  assert.equal(placed.length, 2);
});

test('caption on a removed cut is not shown', () => {
  const placed = placeCaptions([CUTS[1]], [{ id: 's1', clip: 'a', s: 2, e: 3, text: 'x' }]);
  assert.equal(placed.length, 0);
});

test('locate finds the cut under an edited time', () => {
  assert.deepEqual(locate(CUTS, 4.5), { cut: 'prod', clip: 'b', src: 0.5 });
  assert.equal(locate(CUTS, 0.5).cut, 'talk');
});

test('cut order: listed names follow the order, new cuts stay after their neighbour', () => {
  const { applyOrder } = require('../lib/cuts.cjs');
  const cuts = ['a1', 'add-1', 'b1', 'b2'].map((name) => ({ name }));
  assert.deepEqual(applyOrder(cuts, ['b2', 'a1', 'b1']).map((c) => c.name), ['b2', 'a1', 'add-1', 'b1']);
  assert.deepEqual(applyOrder(cuts, null).map((c) => c.name), ['a1', 'add-1', 'b1', 'b2']);
});

test('hook keeps its line break through edits validation', () => {
  const { validateEdits } = require('../lib/edits.cjs');
  assert.equal(validateEdits({ hook: { text: '첫 줄\n둘째 줄', until: 2 } }).hook.text, '첫 줄\n둘째 줄');
  assert.deepEqual(validateEdits({ order: ['b2', 'a1'] }).order, ['b2', 'a1']);
});
