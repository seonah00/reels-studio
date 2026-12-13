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

test('marked words get the highlight colour and dragged heights stay inside the safe area', () => {
  const project = { cuts: [{ name: 'a1', clip: 'a', start: 0, dur: 3 }], subs: { items: [{ id: 's1', clip: 'a', s: 0, e: 1, text: '이건 *진짜 좋아요*' }, { id: 's2', clip: 'a', s: 1, e: 2, text: '위', pos: 'top' }] },
    hook: { text: '', until: 0 }, look: { subs: { y: 0.99 <= 0.95 ? 0.99 : 0.95, accent: '#FF0000' } } };
  const ass = buildAss({ project, style: STYLE, platform: KO });
  const ev = ass.split('\n').filter((l) => l.startsWith('Dialogue'));
  assert.match(ev[0], /\{\\1c&H0000FF&\}진짜 좋아요\{\\1c&HFFFFFF&\}/);
  const y = +/\\pos\(540,(\d+)\)/.exec(ev[0])[1];
  assert.equal(y, 1920 - 380 - 60); // 안전 영역 아래 끝에서 멈춤
  assert.doesNotMatch(ev[1], /pos\(540,1480\)/); // 따로 위치를 정한 자막은 그대로
  assert.equal(validateLook({ subs: { y: 0.5, accent: '#00ff00' } }, fail).subs.accent, '#00FF00');
  assert.throws(() => validateLook({ subs: { y: 2 } }, fail), /0.05~0.95/);
  assert.ok(validateLook({ subs: { font: 'my-dear-font' } }, fail));
});

test('loudness numbers are read from the ffmpeg loudnorm report', () => {
  const { parseLoudnorm } = require('../render.cjs');
  const err = '[Parsed_loudnorm_0 @ 0x1]\n{\n\t"input_i" : "-13.02",\n\t"input_tp" : "-1.00",\n\t"input_lra" : "5.10",\n\t"input_thresh" : "-23.4",\n\t"target_offset" : "0.2"\n}\n';
  assert.equal(parseLoudnorm(err).input_i, '-13.02');
  assert.equal(parseLoudnorm('nothing'), null);
});
