'use strict';
// 컷 계산(순수 함수). 컷 = { name, clip, start, dur } — start·dur는 원본 기준 초.
// 자막·낱말도 원본 기준 시간(clip, s, e)으로 두기 때문에, 컷이 바뀌어도 시간을 따로 옮길 필요가 없다.

const MARGIN = 0.04; // 지운 낱말 앞뒤 여유
const MIN_PIECE = 0.3; // 이보다 짧은 조각은 버림
const MIN_SHOW = 0.2; // 자막이 이보다 짧게 걸리면 그 조각엔 안 보여 줌

const round = (x) => Math.round(x * 1000) / 1000;

function totalDuration(cuts) {
  return round(cuts.reduce((sum, c) => sum + c.dur, 0));
}

// 같은 원본의 겹치는 구간을 합친다.
function mergeIntervals(list) {
  const sorted = [...list].sort((a, b) => a.s - b.s);
  const out = [];
  for (const iv of sorted) {
    const last = out[out.length - 1];
    if (last && iv.s <= last.e) out[out.length - 1] = { s: last.s, e: Math.max(last.e, iv.e) };
    else out.push({ s: iv.s, e: iv.e });
  }
  return out;
}

// 이름이 겹치지 않게 name, name-2, name-3 …
function uniqueName(base, used) {
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

// 지운 구간(원본 기준)을 컷에서 빼고, 컷 가운데가 지워지면 둘로 쪼갠다.
function removeRanges(cuts, ranges) {
  const byClip = new Map();
  for (const r of ranges) {
    const list = byClip.get(r.clip) || [];
    list.push({ s: r.s - MARGIN, e: r.e + MARGIN });
    byClip.set(r.clip, list);
  }
  for (const [clip, list] of byClip) byClip.set(clip, mergeIntervals(list));

  // 쪼갠 조각 이름이 다른 기존 컷 이름(예: a1 쪼갠 조각 a1-2 vs 원래 있던 a1-2)과 겹치지 않게.
  const used = new Set();
  const out = [];
  for (const cut of cuts) {
    const taken = new Set([...used, ...cuts.filter((c) => c !== cut).map((c) => c.name)]);
    const holes = byClip.get(cut.clip) || [];
    let pieces = [{ s: cut.start, e: cut.start + cut.dur }];
    for (const hole of holes) {
      pieces = pieces.flatMap((p) => {
        if (hole.e <= p.s || hole.s >= p.e) return [p];
        return [{ s: p.s, e: hole.s }, { s: hole.e, e: p.e }].filter((q) => q.e - q.s > 0);
      });
    }
    for (const p of pieces.filter((q) => q.e - q.s >= MIN_PIECE)) {
      const name = uniqueName(cut.name, taken);
      taken.add(name);
      used.add(name);
      out.push({ ...cut, name, start: round(p.s), dur: round(p.e - p.s) });
    }
  }
  return out;
}

function removeCutsByName(cuts, names) {
  const drop = new Set(names);
  return cuts.filter((c) => !drop.has(c.name));
}

// 원래 이름 after(쪼개졌으면 after-2… 중 마지막) 뒤에 넣는다. after가 없으면 맨 뒤.
function insertCuts(cuts, adds) {
  let list = [...cuts];
  const used = new Set(list.map((c) => c.name));
  let seq = 0;
  for (const add of adds) {
    seq += 1;
    const name = uniqueName(add.name || `add-${seq}`, used);
    used.add(name);
    const cut = { name, clip: add.clip, start: round(add.start), dur: round(add.dur), addedAfter: add.after };
    // 이름이 같은 컷 바로 뒤. 같은 컷 뒤에 여러 개면 넣은 순서대로 이어 붙인다.
    let idx = list.findIndex((c) => c.name === add.after);
    while (idx >= 0 && list[idx + 1]?.addedAfter === add.after) idx += 1;
    list = idx < 0 ? [...list, cut] : [...list.slice(0, idx + 1), cut, ...list.slice(idx + 1)];
  }
  return list.map(({ addedAfter, ...c }) => c);
}

// 원본 구간 (clip, s, e)이 편집본에서 보이는 조각들 [{t0, t1}].
function editPieces(cuts, clip, s, e) {
  const out = [];
  let offset = 0;
  for (const c of cuts) {
    if (c.clip === clip) {
      const a = Math.max(s, c.start);
      const b = Math.min(e, c.start + c.dur);
      if (b - a > 0) out.push({ t0: round(offset + a - c.start), t1: round(offset + b - c.start) });
    }
    offset += c.dur;
  }
  return out;
}

// 자막을 편집본 시간으로: 걸린 조각마다 한 번씩(너무 짧은 조각은 뺌).
function placeCaptions(cuts, items) {
  const out = [];
  for (const item of items) {
    for (const p of editPieces(cuts, item.clip, item.s, item.e)) {
      if (p.t1 - p.t0 >= MIN_SHOW) out.push({ ...item, t0: p.t0, t1: p.t1 });
    }
  }
  return out.sort((a, b) => a.t0 - b.t0);
}

// 편집본 t초 → { cut, clip, src } (메모의 컷 이름 찾기용)
function locate(cuts, t) {
  let offset = 0;
  for (const c of cuts) {
    if (t < offset + c.dur || c === cuts[cuts.length - 1]) {
      return { cut: c.name, clip: c.clip, src: round(c.start + Math.min(Math.max(t - offset, 0), c.dur)) };
    }
    offset += c.dur;
  }
  return null;
}

// 컷 순서 바꾸기: order에 있는 이름은 그 순서로, 없는 이름(새로 넣은 컷 등)은 원래 앞 컷 바로 뒤에.
function applyOrder(items, order, nameOf = (c) => c.name) {
  if (!order || !order.length) return items;
  const rank = new Map(order.map((n, i) => [n, i]));
  const out = items.filter((c) => rank.has(nameOf(c))).sort((a, b) => rank.get(nameOf(a)) - rank.get(nameOf(b)));
  items.forEach((c, i) => {
    if (rank.has(nameOf(c))) return;
    const at = i ? out.indexOf(items[i - 1]) + 1 : 0;
    out.splice(at, 0, c);
  });
  return out;
}

module.exports = { applyOrder, MARGIN, MIN_PIECE, totalDuration, mergeIntervals, removeRanges, removeCutsByName, insertCuts, editPieces, placeCaptions, locate, uniqueName };
