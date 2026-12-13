'use strict';
// project → ASS 자막 파일(1080×1920). 말자막 + 첫 화면 후킹 문구.
const { placeCaptions } = require('./cuts.cjs');
const { applyLook, familyFor } = require('./look.cjs');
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
function capCenterY(pos, safe) {
  if (pos === 'top') return Math.max(TOP_Y, safe.top + 40) + LINE_H / 2;
  if (pos === 'middle') return H / 2;
  return H - safe.bottom - 30 - LINE_H / 2;
}

function buildAss({ project, style: baseStyle, platform }) {
  const style = applyLook(baseStyle, project.look);
  const maxChars = platform.maxChars || 14;
  const head = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    styleLine('Sub', familyFor(style.subs.font, platform), style.subs),
    styleLine('Hook', familyFor(style.title.font, platform), style.title),
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const events = [];
  const hook = project.hook || {};
  const hookOn = !!hook.text && hook.until > 0;
  const hookY = Math.round(H * ((style.title && style.title.y) || 0.2));
  if (hookOn) {
    const y = hookY;
    const lines = wrapText(hook.text, hookChars(maxChars)).map(escapeText).join('\\N');
    events.push(`Dialogue: 1,${assTime(0)},${assTime(hook.until)},Hook,,0,0,0,,{\\an5\\pos(${W / 2},${y})}${lines}`);
  }
  const defaultPos = project.subs?.position || 'bottom';
  for (const c of placeCaptions(project.cuts, project.subs?.items || [])) {
    if (!c.text) continue;
    const pos = c.pos || defaultPos;
    // 후킹 문구와 같은 높이면 자막은 후킹이 끝난 뒤에 나온다(겹쳐 읽히지 않게).
    const t0 = hookOn && Math.abs(capCenterY(pos, platform.safe) - hookY) < HOOK_CLEAR ? Math.max(c.t0, hook.until) : c.t0;
    if (c.t1 - t0 < 0.05) continue;
    const lines = wrapText(c.text, maxChars).map(escapeText).join('\\N');
    events.push(`Dialogue: 0,${assTime(t0)},${assTime(c.t1)},Sub,,0,0,0,,${posTag(pos, platform.safe)}${lines}`);
  }
  return `${[...head, ...events].join('\n')}\n`;
}

module.exports = { buildAss, capCenterY, HOOK_CLEAR, wrapText, assColor, assTime, escapeText };
