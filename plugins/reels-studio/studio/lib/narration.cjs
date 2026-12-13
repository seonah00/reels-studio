'use strict';
// 내레이션(TTS·따로 녹음한 목소리) 계산. 서버·렌더·스튜디오 화면이 같이 쓴다(순수 함수).
// 한 줄 = { id, file, from, dur, clip, at, text, vol }
//   file·from·dur: 소리 파일(<날짜>/work/narration/…)과 그 안의 구간(초)
//   clip·at: 이 줄이 시작하는 원본 자리(자막처럼 원본 기준) → 컷이 빠지거나 순서가 바뀌어도 그 장면을 따라간다.
// 소리 크기 vol·orig는 0~1(1 = 그대로). 마지막에 전체를 -14 LUFS로 맞추므로 둘의 비율이 중요하다.

const SNAP = 2; // 시작 자리가 잘려 나갔으면, 같은 원본에서 이 초 안에 다시 시작하는 컷 첫머리로 옮긴다.
const VOL_MAX = 1;
const round = (x) => Math.round(x * 1000) / 1000;

// 원본 자리 (clip, at) → 편집본 시간. 없으면 null.
function placeAt(cuts, clip, at) {
  let off = 0;
  let snap = null;
  for (const c of cuts) {
    if (c.clip === clip) {
      if (at >= c.start - 0.001 && at < c.start + c.dur) return round(off + Math.max(0, at - c.start));
      if (c.start > at && c.start - at <= SNAP && (!snap || c.start < snap.start)) snap = { start: c.start, t: off };
    }
    off += c.dur;
  }
  return snap ? round(snap.t) : null;
}

// 줄마다 편집본 시작 시간 t0(못 찾으면 null)을 붙인다. cuts = [{ clip, start, dur }]
function placeNarration(cuts, items) {
  return (items || []).map((it) => ({ ...it, t0: placeAt(cuts, it.clip, it.at) }));
}

// 편집본 t초 → 원본 자리 { clip, at } (스튜디오에서 줄을 옮길 때)
function sourceAt(cuts, t) {
  let off = 0;
  for (const c of cuts) {
    if (t < off + c.dur || c === cuts[cuts.length - 1]) return { clip: c.clip, at: round(c.start + Math.min(Math.max(t - off, 0), c.dur - 0.001)) };
    off += c.dur;
  }
  return null;
}

const clampVol = (v, dflt = 1) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(VOL_MAX, Math.max(0, round(v))) : dflt);

module.exports = { SNAP, VOL_MAX, placeAt, placeNarration, sourceAt, clampVol };
