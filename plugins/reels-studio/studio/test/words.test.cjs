'use strict';
// words.py의 시간 맞추기(fit_to_sound)·지어낸 말 빼기(drop_phantoms) — 실제 폰 영상에서 나온 모양 그대로.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PY = process.env.REELS_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const run = (code) => spawnSync(PY, ['-I', '-c', `import sys, json; sys.path.insert(0, ${JSON.stringify(path.join(__dirname, '..'))}); import words as W; ${code}`], { encoding: 'utf8' });
const hasPy = run('print(1)').status === 0;

test('a word stretched over a pause is trimmed to its sound; sound after a long gap goes to the next word', { skip: !hasPy && 'python 없음' }, () => {
  const r = run(`print(json.dumps(W.fit_to_sound(
    [{"w":"각","s":24.0,"e":26.24},{"w":"콘텐츠마다","s":26.24,"e":30.5},{"w":"구체적인","s":30.5,"e":31.38}],
    [(23.9,24.2),(26.1,27.85),(29.37,31.4)])))`);
  assert.equal(r.status, 0, r.stderr);
  const [a, b, c] = JSON.parse(r.stdout);
  assert.ok(a.e < 24.4, `각 ends ${a.e}`);
  assert.ok(b.s > 26 && b.e < 28, `콘텐츠마다 ${b.s}-${b.e}`);
  assert.ok(c.s < 29.4, `구체적인 starts ${c.s}`);
});

test('words crammed into a tiny span at the end (Whisper repeating itself) are dropped', { skip: !hasPy && 'python 없음' }, () => {
  const ws = [{ w: '정리해요.', s: 31.98, e: 32.96 }, ...['다시', '같은', '말을', '반복'].map((w) => ({ w, s: 34.86, e: 34.91 }))];
  const r = run(`print(json.dumps(W.drop_phantoms(${JSON.stringify(ws)}, [(31.9,33.2),(34.8,34.95)])))`);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).map((w) => w.w), ['정리해요.']);
});
