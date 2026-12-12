'use strict';
// project → ASS 자막 파일(1080×1920). 말자막 + 첫 화면 후킹 문구.
const { placeCaptions } = require('./cuts.cjs');

const W = 1080;
const H = 1920;
const TOP_Y = Math.round(H * 0.22);
const MAX_LINES = 3;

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

// 줄 나누기: 띄어쓰기가 있으면 낱말 단위, 없으면(중국어) 글자 단위.
// 사람이 넣은 줄바꿈(\n)은 지키고, 각 줄이 길면 그 안에서 다시 나눈다.
function wrapText(text, maxChars) {
  const parts = String(text).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1) return parts.flatMap((p) => wrapLine(p, maxChars));
  return wrapLine(String(text), maxChars);
}

function wrapLine(text, maxChars) {
  const clean = String(text).trim();
  const len = (s) => [...s].length;
  if (len(clean) <= maxChars) return [clean];
  const tokens = /\s/.test(clean) ? clean.split(/\s+/) : [...clean];
  const joiner = /\s/.test(clean) ? ' ' : '';
  const lines = [];
  let cur = '';
  for (const tok of tokens) {
    const next = cur ? `${cur}${joiner}${tok}` : tok;
    if (cur && len(next) > maxChars) {
      lines.push(cur);
      cur = tok;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  if (lines.length <= MAX_LINES) return lines;
  return [...lines.slice(0, MAX_LINES - 1), lines.slice(MAX_LINES - 1).join(joiner)];
}

function styleLine(name, font, st) {
  const bold = (st.weight || 700) >= 600 ? -1 : 0;
  const stroke = st.stroke || { color: '#000000', width: 0 };
  // Format: Name, Fontname, Fontsize, Primary, Secondary, Outline, Back, Bold, Italic, Underline, StrikeOut,
  //         ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
  return `Style: ${name},${font},${st.size || 60},${assColor(st.color)},${assColor(st.color)},${assColor(stroke.color)},&H96000000,${bold},0,0,0,100,100,0,0,1,${stroke.width || 0},${st.shadow || 0},2,160,160,0,1`;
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

function buildAss({ project, style, platform }) {
  const font = platform.font || 'Noto Sans KR';
  const maxChars = platform.maxChars || 14;
  const head = [
    '[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    styleLine('Sub', font, style.subs || {}),
    styleLine('Hook', font, style.title || style.subs || {}),
    '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const events = [];
  const hook = project.hook || {};
  const hookOn = !!hook.text && hook.until > 0;
  const hookY = Math.round(H * ((style.title && style.title.y) || 0.2));
  if (hookOn) {
    const y = hookY;
    const lines = wrapText(hook.text, Math.max(8, Math.round(maxChars * 0.8))).map(escapeText).join('\\N');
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
