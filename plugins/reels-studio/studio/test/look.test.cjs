'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validateLook, applyLook, familyFor, fontsFor } = require('../lib/look.cjs');
const { validateEdits } = require('../lib/edits.cjs');
const { buildAss } = require('../lib/ass.cjs');
const { lookFonts } = require('../render.cjs');

const fail = (m) => { throw new Error(m); };
const KO = { font: 'Noto Sans KR', lang: 'ko', maxChars: 14, safe: { top: 220, bottom: 380 } };
const ZH = { font: 'Noto Sans SC', lang: 'zh', maxChars: 14, safe: { top: 220, bottom: 400 } };
const STYLE = { subs: { size: 62, color: '#FFFFFF', stroke: { color: '#000000', width: 6 }, weight: 800 }, title: { size: 104, color: '#FFFFFF', y: 0.2 } };

test('look keeps known fields, uppercases colours and rejects bad values', () => {
  const lk = validateLook({ subs: { font: 'jua', size: 70.4, color: '#ffcc00', box: true, junk: 1 }, title: {} }, fail);
  assert.deepEqual(lk, { subs: { font: 'jua', size: 70, color: '#FFCC00', box: true } });
  assert.equal(validateLook({ subs: {} }, fail), null);
  assert.throws(() => validateLook({ subs: { size: 500 } }, fail), /32~140/);
  assert.throws(() => validateLook({ subs: { color: 'red' } }, fail), /#RRGGBB/);
  assert.throws(() => validateLook({ title: { font: '../x' } }, fail), /모르는 글꼴/);
  assert.equal(validateEdits({ look: { subs: { size: 80 } } }).look.subs.size, 80);
});

test('look goes over the style; fonts fall back when the language has no glyphs', () => {
  const st = applyLook(STYLE, { subs: { color: '#FF0000', strokeWidth: 0 }, title: { size: 150 } });
  assert.equal(st.subs.color, '#FF0000');
  assert.equal(st.subs.stroke.width, 0);
  assert.equal(st.subs.size, 62);
  assert.equal(st.title.size, 150);
  assert.equal(familyFor('jua', KO), 'Jua');
  assert.equal(familyFor('jua', ZH), 'Noto Sans SC');
  assert.ok(fontsFor('zh').every((f) => f.langs.includes('zh')));
});

test('captions use the chosen font, size and box in the subtitle file', () => {
  const project = { cuts: [{ name: 'a1', clip: 'a', start: 0, dur: 3 }], subs: { items: [{ id: 's1', clip: 'a', s: 0, e: 1, text: '안녕' }] },
    hook: { text: '훅', until: 1 }, look: { subs: { font: 'black-han-sans', size: 80, box: true, boxColor: '#FFE600' }, title: { font: 'nanum-pen' } } };
  const ass = buildAss({ project, style: STYLE, platform: KO });
  const sub = ass.split('\n').find((l) => l.startsWith('Style: Sub,'));
  const hook = ass.split('\n').find((l) => l.startsWith('Style: Hook,'));
  assert.match(sub, /^Style: Sub,Black Han Sans,80,/);
  assert.match(sub, /&H0000E6FF/); // 상자 색 #FFE600
  assert.equal(sub.split(',')[15], '3'); // 상자(BorderStyle 3)
  assert.match(hook, /^Style: Hook,Nanum Pen,104,/);
  assert.deepEqual(lookFonts(project).map((f) => f.id), ['black-han-sans', 'nanum-pen']);
});
