'use strict';
// edits.json 형식 검사(서버 저장 전·apply 읽을 때 같은 규칙). 모르는 칸은 버리고 아는 칸만 돌려준다.
const { StudioError } = require('./common.cjs');
const { validateLook } = require('./look.cjs');

const MAX_ITEMS = 2000;
const MAX_TEXT = 300;
const MAX_SEC = 24 * 3600;
const POSITIONS = new Set(['top', 'middle', 'bottom']);
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const fail = (msg) => { throw new StudioError(`고친 내용 형식이 달라요: ${msg}`); };

function num(v, name) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > MAX_SEC) fail(`${name}는 0 이상의 초여야 해요.`);
  return Math.round(v * 1000) / 1000;
}
function str(v, name, { max = MAX_TEXT, allowEmpty = false, keepLines = false } = {}) {
  if (typeof v !== 'string') fail(`${name}는 글자여야 해요.`);
  const s = (keepLines ? v.replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ') : v.replace(/[\u0000-\u001f]/g, ' ')).trim();
  if (!allowEmpty && !s) fail(`${name}가 비어 있어요.`);
  if ([...s].length > max) fail(`${name}는 ${max}자까지예요.`);
  return s;
}
function id(v, name) {
  if (typeof v !== 'string' || !ID_RE.test(v)) fail(`${name}가 올바르지 않아요.`);
  return v;
}
function list(v, name, fn) {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > MAX_ITEMS) fail(`${name}는 ${MAX_ITEMS}개까지의 목록이어야 해요.`);
  return v.map((x, i) => {
    if (!x || typeof x !== 'object') fail(`${name}[${i}]가 올바르지 않아요.`);
    return fn(x, `${name}[${i}]`);
  });
}
const done = (x) => ({ done: x.done === true, ...(typeof x.doneIn === 'string' ? { doneIn: x.doneIn.slice(0, 64) } : {}) });
const vol = (v, name) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) fail(`${name}는 0~1이어야 해요.`);
  return Math.round(v * 100) / 100;
};
const pos = (v, name) => {
  if (v == null) return null;
  if (!POSITIONS.has(v)) fail(`${name}는 top·middle·bottom 중 하나여야 해요.`);
  return v;
};

function validateEdits(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('JSON 객체가 아니에요.');
  const out = {
    video: str(raw.video ?? '', 'video', { max: 400, allowEmpty: true }),
    platform: raw.platform == null ? null : id(raw.platform, 'platform'),
    base: str(raw.base ?? '', 'base', { max: 400, allowEmpty: true }),
    removeWords: list(raw.removeWords, 'removeWords', (x, n) => {
      const s = num(x.s, `${n}.s`);
      const e = num(x.e, `${n}.e`);
      if (e <= s) fail(`${n}의 끝이 시작보다 빨라요.`);
      return { ...(x.id ? { id: id(x.id, `${n}.id`) } : {}), clip: id(x.clip, `${n}.clip`), s, e, text: typeof x.text === 'string' ? x.text.slice(0, 80) : '', ...done(x) };
    }),
    // 컷 길이 바꾸기(원래 있던 컷). 넣은 컷은 addCuts의 start·dur를 바로 고친다.
    trimCuts: list(raw.trimCuts, 'trimCuts', (x, n) => {
      const dur = num(x.dur, `${n}.dur`);
      if (dur < 0.2) fail(`${n}가 너무 짧아요(0.2초 이상).`);
      return { cut: id(x.cut, `${n}.cut`), start: num(x.start, `${n}.start`), dur, ...done(x) };
    }),
    removeCuts: list(raw.removeCuts, 'removeCuts', (x, n) => ({ ...(x.id ? { id: id(x.id, `${n}.id`) } : {}), cut: id(x.cut, `${n}.cut`), ...done(x) })),
    addCuts: list(raw.addCuts, 'addCuts', (x, n) => {
      const dur = num(x.dur, `${n}.dur`);
      if (dur < 0.2) fail(`${n}가 너무 짧아요(0.2초 이상).`);
      return { ...(x.id ? { id: id(x.id, `${n}.id`) } : {}), clip: id(x.clip, `${n}.clip`), start: num(x.start, `${n}.start`), dur, after: x.after == null ? null : id(x.after, `${n}.after`), ...done(x) };
    }),
    captions: list(raw.captions, 'captions', (x, n) => {
      const s = num(x.s, `${n}.s`);
      const e = num(x.e, `${n}.e`);
      if (e <= s) fail(`${n}의 끝이 시작보다 빨라요.`);
      const gone = x.gone === true || x.text === null;
      return {
        id: id(x.id, `${n}.id`), clip: id(x.clip, `${n}.clip`), s, e,
        text: gone ? null : str(x.text, `${n}.text`),
        ...(typeof x.ko === 'string' ? { ko: x.ko.slice(0, MAX_TEXT) } : {}),
        ...(typeof x.from === 'string' ? { from: x.from.slice(0, MAX_TEXT) } : {}),
        pos: pos(x.pos, `${n}.pos`), gone, ...done(x),
      };
    }),
    // 컷 순서(컷 이름 목록). 없으면 원래 순서.
    order: raw.order == null ? null : (() => {
      if (!Array.isArray(raw.order) || raw.order.length > MAX_ITEMS) fail('order는 컷 이름 목록이어야 해요.');
      return raw.order.map((x, i) => id(x, `order[${i}]`));
    })(),
    // 내레이션 줄 옮기기·소리 크기·빼기(id로 찾음). 새 줄은 Claude가 <이름>.narration.json에 넣는다.
    narration: list(raw.narration, 'narration', (x, n) => ({
      id: id(x.id, `${n}.id`), clip: id(x.clip, `${n}.clip`), at: num(x.at, `${n}.at`),
      vol: vol(x.vol, `${n}.vol`), gone: x.gone === true, ...done(x),
    })),
    narrationOrig: raw.narrationOrig == null ? null : vol(raw.narrationOrig, 'narrationOrig'),
    subsPosition: pos(raw.subsPosition ?? 'bottom', 'subsPosition'),
    style: raw.style == null ? null : id(raw.style, 'style'),
    // 글자 모양(글꼴·크기·색·외곽선·상자). 스타일 위에 덮어쓴다.
    look: validateLook(raw.look, fail),
    hook: null,
    request: null,
  };
  if (raw.hook != null) {
    const h = raw.hook;
    if (typeof h !== 'object') fail('hook이 올바르지 않아요.');
    const until = num(h.until ?? 2, 'hook.until');
    if (until > 10) fail('hook.until은 10초까지예요.');
    out.hook = { text: str(h.text ?? '', 'hook.text', { allowEmpty: true, max: 80, keepLines: true }), ko: typeof h.ko === 'string' ? h.ko.slice(0, 160) : '', until, ...(typeof h.from === 'string' ? { from: h.from.slice(0, 160) } : {}), ...done(h) };
  }
  if (raw.request != null) {
    const r = raw.request;
    if (typeof r !== 'object') fail('request가 올바르지 않아요.');
    out.request = { at: typeof r.at === 'string' ? r.at.slice(0, 40) : new Date().toISOString(), done: r.done === true, doneIn: typeof r.doneIn === 'string' ? r.doneIn.slice(0, 64) : null };
  }
  return out;
}

module.exports = { validateEdits, POSITIONS };
