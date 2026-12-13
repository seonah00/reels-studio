'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseSceneTimes, cutStats } = require('../refscan.cjs');

test('scene times are read from ffmpeg output and close ones are merged', () => {
  const err = 'n:0 pts:1 pts_time:1.2 x\nn:1 pts:2 pts_time:1.3 x\nn:2 pts:3 pts_time:3.0 x';
  assert.deepEqual(parseSceneTimes(err), [1.2, 3.0]);
});

test('cut lengths, average and starts come from the cut times', () => {
  const s = cutStats([1.2, 3.0], 5);
  assert.deepEqual(s.lengths, [1.2, 1.8, 2]);
  assert.equal(s.cuts, 3);
  assert.equal(s.avg, 1.67);
  assert.deepEqual(s.starts, [0, 1.2, 3]);
  assert.equal(cutStats([], 4).cuts, 1);
});
