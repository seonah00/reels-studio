'use strict';
// project → ASS 자막 파일(1080×1920). 말자막 + 첫 화면 후킹 문구.
const { placeCaptions } = require('./cuts.cjs');
const { applyLook, familyFor, splitMarks } = require('./look.cjs');
const { wrapText, hookChars } = require('./text.cjs');

const W = 1080;
const H = 1920;
const TOP_Y = Math.round(H * 0.22);

// "#RRGGBB" → ASS "&H00BBGGRR"
function assColor(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const v = m ? m[1] : 'FFFFFF';
  return `&H00${v.slice(4, 6)}${v.slice(2, 4)}${v.slice(0, 2)}`.toUpperCase();
}

// 줄 안에서 색 바꾸기: &HBBGGRR&
const inlineColor = (hex) => `${assColor(hex).replace('&H00', '&H')}&`;

function assTime(t) {
  const cs = Math.max(0, Math.round(t * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}

// 글자 안의 ASS 특수 문자를 무해한 전각 문자로 바꾼다.
function escapeText(s) {
  return String(s).replace(/\\/g, '＼').replace(/\{/g, '｛').replace(/\}/g, '｝').replace(/\r?\n/g, ' ');
}

const BOX_PAD = 14;

function styleLine(name, font, st) {
  const bold = (st.weight || 700) >= 600 ? -1 : 0;
  const stroke = st.stroke || { color: '#000000', width: 0 };
  // 자막 상자: BorderStyle 3이면 외곽선 색이 상자 색, 외곽선 굵기가 상자 여백이 된다.
  const border = st.box ? 3 : 1;
  const outlineColor = st.box ? st.boxColor || '#000000' : stroke.color;
  const outline = st.box ? BOX_PAD : stroke.width || 0;
  // Format: Name, Fontname, Fontsize, Primary, Secondary, Outline, Back, Bold, Italic, Underline, StrikeOut,
  //         ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
  return `Style: ${name},${font},${st.size || 60},${assColor(st.color)},${assColor(st.color)},${assColor(outlineColor)},&H96000000,${bold},0,0,0,100,100,0,0,${border},${outline},${st.box ? 0 : st.shadow || 0},2,160,160,0,1`;
}

// 덩이 위치 → \an·\pos 태그
function posTag(pos, safe) {
  if (pos === 'top') return `{\\an8\\pos(${W / 2},${Math.max(TOP_Y, safe.top + 40)})}`;
  if (pos === 'middle') return `{\\an5\\pos(${W / 2},${H / 2})}`;
  return `{\\an2\\pos(${W / 2},${H - safe.bottom - 30})}`;
}

// 자막 줄의 대략 가운데 높이(px). 후킹 문구와 겹치는지 볼 때 쓴다.
const LINE_H = 120;
const HOOK_CLEAR = 300;
// 끌어서 옮긴 높이(0~1)를 안전 영역 안으로.
function clampY(y, safe) {
  const lo = (safe.top + 60) / H;
  const hi = (H - safe.bottom - 60) / H;
  return Math.min(hi, Math.max(lo, y));
}

// 줄들 → ASS 글자. *낱말* 은 강조색, 줄이 바뀌어도 강조가 이어진다.
function markupLines(lines, color, accent) {
  let on = false;
  return lines.map((line) => {
    const res = splitMarks(line, on);
    on = res.on;
    return res.parts.map((p) => (p.hl ? `{\\1c${inlineColor(accent)}}${escapeText(p.text)}{\\1c${inlineColor(color)}}` : escapeText(p.text))).join('');
  }).join('\\N');
}

function capCenterY(pos, safe, customY = null) {
  if (customY != null) return Math.round(H * clampY(customY, safe));
  if (pos === 'top') return Math.max(TOP_Y, safe.top + 40) + LINE_H / 2;
  if (pos === 'middle') return H / 2;
  return H - safe.bottom - 30 - LINE_H / 2;
}

function buildAss({ project, style: baseStyle, platform, fonts = [] }) {
  const style = applyLook(baseStyle, project.look);
  const maxChars = platform.maxChars || 14;
  const head = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    styleLine('Sub', familyFor(style.subs.font, platform, fonts), style.subs),
    styleLine('Hook', familyFor(style.title.font, platform, fonts), style.title),
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const events = [];
  const hook = project.hook || {};
  const hookOn = !!hook.text && hook.until > 0;
  const hookY = Math.round(H * clampY(style.title.y || 0.2, platform.safe));
  if (hookOn) {
    const y = hookY;
    const lines = markupLines(wrapText(hook.text, hookChars(maxChars)), style.title.color, style.title.accent);
    events.push(`Dialogue: 1,${assTime(0)},${assTime(hook.until)},Hook,,0,0,0,,{\\an5\\pos(${W / 2},${y})}${lines}`);
  }
  const defaultPos = project.subs?.position || 'bottom';
  // 스튜디오에서 끌어 옮긴 높이는 따로 위치를 정하지 않은 자막에만.
  const customY = style.subs.y;
  for (const c of placeCaptions(project.cuts, project.subs?.items || [])) {
    if (!c.text) continue;
    const pos = c.pos || defaultPos;
    const ownY = !c.pos && customY != null ? customY : null;
    // 후킹 문구와 같은 높이면 자막은 후킹이 끝난 뒤에 나온다(겹쳐 읽히지 않게).
    const t0 = hookOn && Math.abs(capCenterY(pos, platform.safe, ownY) - hookY) < HOOK_CLEAR ? Math.max(c.t0, hook.until) : c.t0;
    if (c.t1 - t0 < 0.05) continue;
    const lines = markupLines(wrapText(c.text, maxChars), style.subs.color, style.subs.accent);
    const tag = ownY != null ? `{\\an5\\pos(${W / 2},${capCenterY(pos, platform.safe, ownY)})}` : posTag(pos, platform.safe);
    events.push(`Dialogue: 0,${assTime(t0)},${assTime(c.t1)},Sub,,0,0,0,,${tag}${lines}`);
  }
  return `${[...head, ...events].join('\n')}\n`;
}

module.exports = { buildAss, capCenterY, clampY, HOOK_CLEAR, wrapText, assColor, assTime, escapeText };
