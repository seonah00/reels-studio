'use strict';
// 자막 줄 나누기. 렌더(ass.cjs)와 스튜디오 미리보기가 같은 코드를 쓴다.
const MAX_LINES = 3;
const hookChars = (maxChars) => Math.max(8, Math.round(maxChars * 0.8));

// 줄 나누기: 띄어쓰기가 있으면 낱말 단위, 없으면(중국어) 글자 단위.
// 사람이 넣은 줄바꿈(\n)은 지키고, 각 줄이 길면 그 안에서 다시 나눈다.
function wrapText(text, maxChars) {
  const parts = String(text).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1) return parts.flatMap((p) => wrapLine(p, maxChars));
  return wrapLine(String(text), maxChars);
}

function wrapLine(text, maxChars) {
  const clean = String(text).trim();
  // 강조 표시 * 는 글자 수에 넣지 않는다.
  const len = (s) => [...s.replace(/\*/g, '')].length;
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

module.exports = { wrapText, wrapLine, hookChars, MAX_LINES };
