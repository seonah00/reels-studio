'use strict';
// 글자 모양 고치기(스튜디오의 "글자 모양"): 글꼴·크기·색·외곽선·자막 상자.
// 스타일(style.json) 위에 덮어쓴다. 서버 저장·apply·렌더·페이지가 같은 규칙을 쓴다.

const GF = 'https://github.com/google/fonts/raw/main/ofl';
const NOTO = 'https://github.com/notofonts/noto-cjk/raw/main/Sans/SubsetOTF';

// 모두 SIL Open Font License 1.1 — 수강생 컴퓨터가 원래 받는 곳에서 직접 받는다(저장소에 넣지 않음).
// family는 글꼴 파일 안의 이름(자막 렌더러가 이 이름으로 찾는다). required는 처음 준비할 때 꼭 받는 것.
const FONT_LIST = [
  { id: 'noto-kr', family: 'Noto Sans KR', label: '본고딕 (기본)', file: 'NotoSansKR-Bold.otf', url: `${NOTO}/KR/NotoSansKR-Bold.otf`, langs: ['ko', 'en'], required: true, minBytes: 1_000_000 },
  { id: 'noto-sc', family: 'Noto Sans SC', label: '思源黑体 (기본)', file: 'NotoSansSC-Bold.otf', url: `${NOTO}/SC/NotoSansSC-Bold.otf`, langs: ['zh', 'en'], required: true, minBytes: 1_000_000 },
  { id: 'black-han-sans', family: 'Black Han Sans', label: '검은고딕 · 아주 굵게', file: 'BlackHanSans-Regular.ttf', url: `${GF}/blackhansans/BlackHanSans-Regular.ttf`, langs: ['ko', 'en'], minBytes: 300_000 },
  { id: 'do-hyeon', family: 'Do Hyeon', label: '도현 · 반듯하게', file: 'DoHyeon-Regular.ttf', url: `${GF}/dohyeon/DoHyeon-Regular.ttf`, langs: ['ko', 'en'], minBytes: 300_000 },
  { id: 'jua', family: 'Jua', label: '주아 · 둥글게', file: 'Jua-Regular.ttf', url: `${GF}/jua/Jua-Regular.ttf`, langs: ['ko', 'en'], minBytes: 300_000 },
  { id: 'nanum-pen', family: 'Nanum Pen', label: '나눔손글씨 펜 · 손글씨', file: 'NanumPenScript-Regular.ttf', url: `${GF}/nanumpenscript/NanumPenScript-Regular.ttf`, langs: ['ko', 'en'], minBytes: 300_000 },
  { id: 'nanum-myeongjo', family: 'NanumMyeongjo', label: '나눔명조 · 명조', file: 'NanumMyeongjo-ExtraBold.ttf', url: `${GF}/nanummyeongjo/NanumMyeongjo-ExtraBold.ttf`, langs: ['ko', 'en'], minBytes: 300_000 },
  { id: 'zcool-kuaile', family: 'ZCOOL KuaiLe', label: '站酷快乐体 · 귀엽게', file: 'ZCOOLKuaiLe-Regular.ttf', url: `${GF}/zcoolkuaile/ZCOOLKuaiLe-Regular.ttf`, langs: ['zh', 'en'], minBytes: 300_000 },
  { id: 'ma-shan-zheng', family: 'Ma Shan Zheng', label: '马善政 · 붓글씨', file: 'MaShanZheng-Regular.ttf', url: `${GF}/mashanzheng/MaShanZheng-Regular.ttf`, langs: ['zh', 'en'], minBytes: 300_000 },
];
const fontById = (id) => FONT_LIST.find((f) => f.id === id) || null;
const fontsFor = (lang) => FONT_LIST.filter((f) => f.langs.includes(lang));

// 칸마다 [최소, 최대]. 자막과 후킹 문구가 크기 범위만 다르다.
const LIMITS = {
  subs: { size: [32, 140] },
  title: { size: [48, 200] },
  strokeWidth: [0, 16],
  shadow: [0, 12],
};
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const PARTS = ['subs', 'title'];

// 모르는 칸은 버리고, 범위를 벗어나면 오류. 비어 있으면 null.
function validateLook(raw, fail) {
  if (raw == null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) fail('look이 올바르지 않아요.');
  const out = {};
  for (const part of PARTS) {
    const x = raw[part];
    if (x == null) continue;
    if (typeof x !== 'object' || Array.isArray(x)) fail(`look.${part}가 올바르지 않아요.`);
    const o = {};
    const intIn = (v, [lo, hi], name) => {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) fail(`look.${part}.${name}는 ${lo}~${hi} 사이 숫자여야 해요.`);
      return Math.round(v);
    };
    const hex = (v, name) => {
      if (typeof v !== 'string' || !HEX_RE.test(v)) fail(`look.${part}.${name}는 #RRGGBB 색이어야 해요.`);
      return v.toUpperCase();
    };
    if (x.font != null) {
      if (!fontById(x.font)) fail(`look.${part}.font를 모르는 글꼴이에요: ${String(x.font).slice(0, 40)}`);
      o.font = x.font;
    }
    if (x.size != null) o.size = intIn(x.size, LIMITS[part].size, 'size');
    if (x.color != null) o.color = hex(x.color, 'color');
    if (x.strokeColor != null) o.strokeColor = hex(x.strokeColor, 'strokeColor');
    if (x.strokeWidth != null) o.strokeWidth = intIn(x.strokeWidth, LIMITS.strokeWidth, 'strokeWidth');
    if (x.shadow != null) o.shadow = intIn(x.shadow, LIMITS.shadow, 'shadow');
    if (x.box != null) {
      if (typeof x.box !== 'boolean') fail(`look.${part}.box는 켜기/끄기여야 해요.`);
      o.box = x.box;
    }
    if (x.boxColor != null) o.boxColor = hex(x.boxColor, 'boxColor');
    if (Object.keys(o).length) out[part] = o;
  }
  return Object.keys(out).length ? out : null;
}

// 스타일 한 부분(subs 또는 title) + 고친 모양 → 렌더·미리보기가 쓰는 값.
function mergePart(st = {}, lk = {}) {
  const stroke = st.stroke || { color: '#000000', width: 0 };
  return {
    ...st,
    font: lk.font || st.font || null,
    size: lk.size ?? st.size,
    color: lk.color || st.color,
    stroke: { color: lk.strokeColor || stroke.color, width: lk.strokeWidth ?? stroke.width },
    shadow: lk.shadow ?? st.shadow,
    box: lk.box ?? st.box ?? false,
    boxColor: lk.boxColor || st.boxColor || '#000000',
  };
}

function applyLook(style, look) {
  const lk = look || {};
  return { ...style, subs: mergePart(style.subs, lk.subs), title: mergePart(style.title || style.subs, lk.title) };
}

// 글꼴 id → 이 플랫폼에서 쓸 글꼴 이름. 그 언어 글자가 없는 글꼴이면 플랫폼 기본 글꼴.
function familyFor(fontId, platform) {
  const f = fontById(fontId);
  if (f && f.langs.includes(platform.lang || 'ko')) return f.family;
  return platform.font || 'Noto Sans KR';
}

module.exports = { FONT_LIST, fontById, fontsFor, LIMITS, validateLook, applyLook, mergePart, familyFor };
