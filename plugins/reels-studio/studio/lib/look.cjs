'use strict';
// 글자 모양 고치기(스튜디오의 "글자 모양"): 글꼴·크기·색·외곽선·자막 상자·높이(y)·강조색.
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
  { id: 'zcool-qingke', family: 'ZCOOL QingKe HuangYou', label: '站酷庆科黄油体 · 굵고 둥글게', file: 'ZCOOLQingKeHuangYou-Regular.ttf', url: `${GF}/zcoolqingkehuangyou/ZCOOLQingKeHuangYou-Regular.ttf`, langs: ['zh', 'en'], minBytes: 300_000 },
  { id: 'long-cang', family: 'Long Cang', label: '龙藏体 · 흘림 손글씨', file: 'LongCang-Regular.ttf', url: `${GF}/longcang/LongCang-Regular.ttf`, langs: ['zh', 'en'], minBytes: 300_000 },
  // 영어 전용(한글·한자 없음): 영어판(틱톡 등)에서만 고를 수 있다.
  { id: 'anton', family: 'Anton', label: 'Anton · 좁고 굵게', file: 'Anton-Regular.ttf', url: `${GF}/anton/Anton-Regular.ttf`, langs: ['en'], minBytes: 50_000 },
  { id: 'bebas-neue', family: 'Bebas Neue', label: 'Bebas Neue · 대문자 느낌', file: 'BebasNeue-Regular.ttf', url: `${GF}/bebasneue/BebasNeue-Regular.ttf`, langs: ['en'], minBytes: 30_000 },
  { id: 'archivo-black', family: 'Archivo Black', label: 'Archivo Black · 아주 굵게', file: 'ArchivoBlack-Regular.ttf', url: `${GF}/archivoblack/ArchivoBlack-Regular.ttf`, langs: ['en'], minBytes: 50_000 },
  { id: 'poppins', family: 'Poppins', label: 'Poppins · 둥근 고딕', file: 'Poppins-Bold.ttf', url: `${GF}/poppins/Poppins-Bold.ttf`, langs: ['en'], minBytes: 50_000 },
  { id: 'pacifico', family: 'Pacifico', label: 'Pacifico · 손글씨', file: 'Pacifico-Regular.ttf', url: `${GF}/pacifico/Pacifico-Regular.ttf`, langs: ['en'], minBytes: 50_000 },
];
// 사용자가 넣은 글꼴(작업 폴더 fonts/my-fonts.json)의 id 모양.
const MY_FONT_RE = /^my-[a-z0-9-]{1,40}$/;
const fontById = (id, extra = []) => [...FONT_LIST, ...extra].find((f) => f.id === id) || null;
const fontsFor = (lang, extra = []) => [...FONT_LIST, ...extra].filter((f) => f.langs.includes(lang));

// 칸마다 [최소, 최대]. 자막과 후킹 문구가 크기 범위만 다르다.
const LIMITS = {
  subs: { size: [32, 140] },
  title: { size: [48, 200] },
  strokeWidth: [0, 16],
  shadow: [0, 12],
  y: [0.05, 0.95],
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
      if (!fontById(x.font) && !(typeof x.font === 'string' && MY_FONT_RE.test(x.font))) fail(`look.${part}.font를 모르는 글꼴이에요: ${String(x.font).slice(0, 40)}`);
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
    if (x.accent != null) o.accent = hex(x.accent, 'accent');
    if (x.y != null) {
      const [lo, hi] = LIMITS.y;
      if (typeof x.y !== 'number' || !Number.isFinite(x.y) || x.y < lo || x.y > hi) fail(`look.${part}.y는 ${lo}~${hi} 사이여야 해요.`);
      o.y = Math.round(x.y * 1000) / 1000;
    }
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
    accent: lk.accent || st.accent || '#FFE600',
    y: lk.y ?? st.y ?? null,
  };
}

function applyLook(style, look) {
  const lk = look || {};
  return { ...style, subs: mergePart(style.subs, lk.subs), title: mergePart(style.title || style.subs, lk.title) };
}

// 글꼴 id → 이 플랫폼에서 쓸 글꼴 이름. 그 언어 글자가 없는 글꼴이면 플랫폼 기본 글꼴.
function familyFor(fontId, platform, extra = []) {
  const f = fontById(fontId, extra);
  if (f && f.langs.includes(platform.lang || 'ko')) return f.family;
  return platform.font || 'Noto Sans KR';
}

// 강조 표시: *낱말* 을 [{ text, hl }] 조각으로. 짝이 안 맞는 * 는 그 줄 끝까지 강조.
function splitMarks(line, startOn = false) {
  const parts = [];
  let on = startOn;
  String(line).split('*').forEach((s, i) => {
    if (i > 0) on = !on;
    if (s) parts.push({ text: s, hl: on });
  });
  return { parts, on };
}
const stripMarks = (s) => String(s).replace(/\*/g, '');

module.exports = { FONT_LIST, MY_FONT_RE, fontById, fontsFor, LIMITS, validateLook, applyLook, mergePart, familyFor, splitMarks, stripMarks };
