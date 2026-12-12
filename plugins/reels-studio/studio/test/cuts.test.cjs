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

test('added cut goes after the last piece of a split cut', () => {
  const split = removeRanges(CUTS, [{ clip: 'a', s: 2.5, e: 3.0 }]);
  const out = insertCuts(split, [{ clip: 'b', start: 5, dur: 1, after: 'talk' }]);
  assert.deepEqual(out.map((c) => c.name), ['talk', 'talk-2', 'add-1', 'prod']);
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
