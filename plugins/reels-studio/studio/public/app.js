'use strict';
// 편집 스튜디오 페이지: 불러오기·저장·재생·타임라인·위쪽 막대·창. 탭 화면은 tabs.js, 컷 계산 일부는 cuts.js(서버와 같은 코드).

const $ = (id) => document.getElementById(id);
const clone = (v) => JSON.parse(JSON.stringify(v));
const MARGIN = Cuts.MARGIN;
const MIN_PIECE = Cuts.MIN_PIECE;
const POS_Y = { top: 0.22, middle: 0.5 };
const FILLER_RE = /^(음+|어+|아+|그+|저기|um+|uh+|嗯+|呃+)[.,?!…]*$/i;
const PAUSE_SEC = 0.6;
const SAVE_DELAY = 400;
const POLL_MS = 4000;
const SAY = { apply: '스튜디오 반영해줘', hooks: '후킹 문구 다른 안 3개 더 줘', style: '이 레퍼런스로 스타일 만들어줘' };

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  Object.entries(attrs).forEach(([k, v]) => {
    if (v == null || v === false) return;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.entries(v).forEach(([sk, sv]) => (sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv)));
    else el.setAttribute(k, v === true ? '' : v);
  });
  kids.flat().forEach((c) => c != null && c !== false && el.append(c.nodeType ? c : String(c)));
  return el;
}

function fmt(sec, tenth = true) {
  const s = Math.max(0, sec || 0);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${(tenth ? r.toFixed(1) : Math.floor(r).toString()).padStart(tenth ? 4 : 2, '0')}`;
}

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let json;
  try {
    json = await res.json();
  } catch {
    throw new Error(`서버 응답을 읽지 못했어요 (${res.status}).`);
  }
  if (!json.ok) throw new Error(json.error || `요청 실패 (${res.status})`);
  return json.data;
}

// ---------- 상태 ----------

const S = {
  list: [], platforms: {}, B: null, words: {}, wordIndex: new Map(),
  base: null, edits: null, memos: [], styles: [], fonts: [], hooks: null, lookPart: 'subs', lookLive: false,
  mode: 'orig', t: 0, playing: false, undo: [], redo: [], sel: [], tab: 'cuts', filter: 'all',
  delMode: 'dbl', capPreview: true, addSeq: 0, seenVersions: new Set(),
  src: { clip: null, in: null, out: null, after: null },
  saving: false, dirty: false,
};

const V = () => S.B.video;
const E = () => S.edits;
const P = () => S.platforms[V().platform] || { label: '?', langLabel: '', lang: 'ko', safe: { top: 220, bottom: 380 } };
const isReadonly = () => !S.base || !V().latest;
const allWords = () => Object.values(S.words).flat();
const wordById = (id) => S.wordIndex.get(id);
const styleById = (id) => S.styles.find((s) => s.id === id) || S.styles[0] || { id, name: id, subs: {}, title: {} };
// 지금 스타일 + 고친 글자 모양(렌더와 같은 계산: look.cjs).
const effStyle = (id, withLook = true) => Look.applyLook(styleById(id), withLook ? E()?.look : null);
const fontInfo = (fid) => S.fonts.find((f) => f.id === fid) || null;
// 미리보기 글꼴: 고른 글꼴이 이 언어를 못 쓰면 렌더처럼 플랫폼 기본 글꼴.
// sample: 견본은 이 영상 언어와 상관없이 그 글꼴 그대로 보여 준다.
function fontCss(fid, sample = false) {
  const f = fontInfo(fid);
  const family = f && (sample || f.langs.includes(P().lang)) ? f.family : P().font || 'Noto Sans KR';
  return `"${family}", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
}
// 작업 폴더에 있는 글꼴을 페이지에서도 쓰게 한다.
function loadFontFaces() {
  const css = S.fonts.filter((f) => f.have).map((f) => `@font-face{font-family:"${f.family}";src:url("/fonts/${encodeURIComponent(f.file)}");font-display:swap}`).join('\n');
  let el = document.getElementById('font-faces');
  if (!el) { el = document.createElement('style'); el.id = 'font-faces'; document.head.append(el); }
  el.textContent = css;
}
const clipIds = () => Object.keys(S.B.sources || {});

// 받아쓴 낱말에 id를 붙이고, 0.6초 넘는 쉼은 "(쉼)" 낱말로 끼워 넣는다(뺄 수 있게).
function buildWords(raw) {
  const out = {};
  S.wordIndex = new Map();
  for (const [clip, list] of Object.entries(raw || {})) {
    const words = [];
    list.forEach((w, i) => {
      const prev = list[i - 1];
      if (prev && w.s - prev.e > PAUSE_SEC) words.push({ id: `${clip}p${i}`, clip, w: '(쉼)', s: prev.e, e: w.s, pause: true });
      words.push({ id: `${clip}${i}`, clip, w: w.w, s: w.s, e: w.e, filler: FILLER_RE.test(w.w) });
    });
    words.forEach((w) => S.wordIndex.set(w.id, w));
    out[clip] = words;
  }
  return out;
}

function captionsFromProject(p) {
  return (p.subs?.items || []).map((c) => ({ id: c.id, clip: c.clip, s: c.s, e: c.e, text: c.text, ko: c.ko ?? c.text, pos: c.pos ?? null }));
}

// 저장된 edits.json을 화면 상태로(아직 반영 안 된 것만).
function editsFromSaved(saved, base) {
  const e = {
    removeWords: [], removeCuts: [], addCuts: [], order: null, trims: {}, subsPosition: base.subsPosition, style: base.style, look: clone(base.look),
    hook: clone(base.hook), captions: clone(base.captions), narr: clone(base.narr), narrOrig: base.narrOrig,
  };
  if (!saved || saved.request?.done) return e;
  for (const r of saved.removeWords || []) {
    const w = (S.words[r.clip] || []).find((x) => Math.abs(x.s - r.s) < 0.02 && Math.abs(x.e - r.e) < 0.02);
    if (w) e.removeWords.push(w.id);
  }
  e.removeCuts = (saved.removeCuts || []).map((r) => r.cut).filter((n) => base.cuts.some((c) => c.name === n));
  (saved.trimCuts || []).forEach((x) => { if (base.cuts.some((c) => c.name === x.cut)) e.trims[x.cut] = { start: x.start, dur: x.dur }; });
  e.addCuts = (saved.addCuts || []).map((a, i) => ({ name: a.id || `add-${i + 1}`, clip: a.clip, start: a.start, dur: a.dur, after: a.after }));
  S.addSeq = e.addCuts.length;
  for (const c of saved.captions || []) {
    const idx = e.captions.findIndex((x) => x.id === c.id);
    const item = { id: c.id, clip: c.clip, s: c.s, e: c.e, text: c.text ?? '', ko: c.ko ?? e.captions[idx]?.ko ?? '', pos: c.pos ?? null, gone: !!c.gone };
    if (idx >= 0) e.captions[idx] = item;
    else e.captions.push(item);
  }
  if (Array.isArray(saved.order) && saved.order.length) e.order = saved.order;
  if (saved.subsPosition) e.subsPosition = saved.subsPosition;
  if (saved.style) e.style = saved.style;
  if ('look' in saved) e.look = saved.look || null;
  if (saved.hook) e.hook = { text: saved.hook.text, ko: saved.hook.ko || '', until: saved.hook.until };
  for (const x of saved.narration || []) {
    const n = e.narr.find((y) => y.id === x.id);
    if (n) Object.assign(n, { clip: x.clip, at: x.at, vol: x.vol, gone: !!x.gone });
  }
  if (typeof saved.narrationOrig === 'number') e.narrOrig = saved.narrationOrig;
  return e;
}

// ---------- 컷 계산 ----------

// 컷 목록(뺀 컷 포함). 바꾼 순서가 있으면 그 순서로 — 반영(apply.cjs)과 같은 계산(Cuts.applyOrder).
function cutsWithAdded() {
  return Cuts.applyOrder(cutsDefaultOrder(), E().order);
}

const orderChanged = () => {
  const now = cutsWithAdded().map((c) => c.name).join(',');
  return now !== cutsDefaultOrder().map((c) => c.name).join(',');
};

// 한 칸 위(-1)·아래(+1)로. 뺀 컷도 자리는 지킨다.
function moveCut(name, dir) {
  const names = cutsWithAdded().map((c) => c.name);
  const i = names.indexOf(name);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= names.length) return;
  [names[i], names[j]] = [names[j], names[i]];
  commit((e) => { e.order = names.join(',') === cutsDefaultOrder().map((c) => c.name).join(',') ? null : names; });
}

function cutsDefaultOrder() {
  const out = [];
  const placed = new Set();
  S.base.cuts.forEach((c) => {
    const tr = E().trims?.[c.name];
    out.push({ ...c, ...(tr || {}), added: false, trimmed: !!tr });
    E().addCuts.filter((a) => a.after === c.name).forEach((a) => { out.push({ ...a, added: true }); placed.add(a.name); });
  });
  E().addCuts.filter((a) => !placed.has(a.name)).forEach((a) => out.push({ ...a, added: true }));
  return out;
}

function removedIntervals(clip, s0, s1) {
  const ivs = E().removeWords.map(wordById).filter((w) => w && w.clip === clip)
    .map((w) => [Math.max(s0, w.s - MARGIN), Math.min(s1, w.e + MARGIN)]).filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  return ivs.reduce((acc, iv) => {
    const last = acc[acc.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else acc.push([...iv]);
    return acc;
  }, []);
}

function keepPieces(c) {
  const s1 = c.start + c.dur;
  const pieces = [];
  let cur = c.start;
  removedIntervals(c.clip, c.start, s1).forEach(([a, b]) => {
    if (a - cur >= MIN_PIECE) pieces.push([cur, a]);
    cur = b;
  });
  if (s1 - cur >= MIN_PIECE) pieces.push([cur, s1]);
  return pieces;
}

function segments(mode = S.mode) {
  let t = 0;
  const segs = [];
  const push = (name, c, s0, s1, added) => {
    segs.push({ name, base: c.name, clip: c.clip, s0, s1, t0: t, t1: t + (s1 - s0), added });
    t += s1 - s0;
  };
  if (!S.base) return segs;
  if (mode === 'orig') {
    S.base.cuts.forEach((c) => push(c.name, c, c.start, c.start + c.dur, false));
    return segs;
  }
  cutsWithAdded().filter((c) => !E().removeCuts.includes(c.name)).forEach((c) => {
    keepPieces(c).forEach(([a, b], i) => push(i ? `${c.name}-${i + 1}` : c.name, c, a, b, c.added));
  });
  return segs;
}

const total = (segs = segments()) => (segs.length ? segs[segs.length - 1].t1 : 0);
const segAt = (t, segs = segments()) => segs.find((g) => t >= g.t0 && t < g.t1) || segs[segs.length - 1];
function timeOf(clip, srcT, segs = segments()) {
  const g = segs.find((x) => x.clip === clip && srcT >= x.s0 - 0.001 && srcT < x.s1);
  return g ? g.t0 + (srcT - g.s0) : null;
}
const srcAt = (t, g = segAt(t)) => (g ? g.s0 + (t - g.t0) : 0);
function capStart(c, segs = segments()) {
  const g = segs.find((x) => x.clip === c.clip && x.s1 > c.s + 0.05 && x.s0 < c.e - 0.05);
  return g ? g.t0 + Math.max(0, c.s - g.s0) : null;
}

function removedRangesOrig() {
  const ranges = [];
  segments('orig').forEach((g) => {
    if (E().removeCuts.includes(g.name)) { ranges.push([g.t0, g.t1]); return; }
    removedIntervals(g.clip, g.s0, g.s1).forEach(([a, b]) => ranges.push([g.t0 + a - g.s0, g.t0 + b - g.s0]));
  });
  return ranges;
}

const captionsAt = (clip, src) => E().captions.filter((c) => !c.gone && c.clip === clip && src >= c.s && src < c.e);
const captionAt = (clip, src) => captionsAt(clip, src)[0] || null;

function changedCaptions() {
  return E().captions.filter((c) => {
    const b = S.base.captions.find((x) => x.id === c.id);
    return !b || c.gone || b.text !== c.text || (b.pos ?? null) !== (c.pos ?? null);
  });
}
const hookChanged = () => E().hook.text !== S.base.hook.text || E().hook.until !== S.base.hook.until;
const lookChanged = () => JSON.stringify(E().look || null) !== JSON.stringify(S.base.look || null);
function lookSummary() {
  const lk = E().look || {};
  const part = (x, label) => {
    if (!x) return null;
    const bits = [x.font && fontInfo(x.font)?.label.split(' · ')[0], x.size && `${x.size}px`, x.color, x.box && '상자'].filter(Boolean);
    return bits.length ? `${label} ${bits.join(' ')}` : `${label} 바꿈`;
  };
  return [part(lk.subs, '자막'), part(lk.title, '후킹')].filter(Boolean).join(' · ') || '스타일대로';
}

function changeCount() {
  if (!S.base) return 0;
  const e = E();
  return e.removeWords.length + e.removeCuts.length + e.addCuts.length + changedCaptions().length + (orderChanged() ? 1 : 0)
    + changedNarr().length + S.base.narr.filter((n) => n.isNew).length + (e.narrOrig !== S.base.narrOrigRendered ? 1 : 0)
    + Object.keys(e.trims || {}).length + (hookChanged() ? 1 : 0) + (e.style !== S.base.style ? 1 : 0) + (e.subsPosition !== S.base.subsPosition ? 1 : 0) + (lookChanged() ? 1 : 0);
}

// ---------- 내레이션(목소리) ----------
// 원본 자리(clip, at)에 붙어 있어서 컷을 고치면 따라 움직인다. 계산은 렌더와 같은 Narr(lib/narration.cjs).

const narrBase = (id) => S.base.narr.find((x) => x.id === id);
function changedNarr() {
  return E().narr.filter((n) => {
    const b = narrBase(n.id);
    return !b || n.gone || b.clip !== n.clip || Math.abs(b.at - n.at) > 0.0005 || b.vol !== n.vol;
  });
}
const segCuts = (segs = segments()) => segs.map((g) => ({ clip: g.clip, start: g.s0, dur: g.s1 - g.s0 }));
function narrPlaced(segs = segments(), list = E().narr.filter((n) => !n.gone)) {
  return Narr.placeNarration(segCuts(segs), list);
}
const narrPool = () => (S.narrPool ||= {});
function narrEl(id) {
  let el = narrPool()[id];
  if (!el) {
    el = new Audio();
    el.preload = 'auto';
    el.src = `/narration?video=${encodeURIComponent(V().id)}&id=${encodeURIComponent(id)}`;
    narrPool()[id] = el;
  }
  return el;
}
function resetNarr() {
  Object.values(narrPool()).forEach((x) => { x.pause(); x.removeAttribute('src'); x.load(); });
  S.narrPool = {};
}
// 고친 대로 보기에서 재생 중일 때만, 지금 시간에 걸린 줄을 그 자리에서 튼다.
function syncNarr() {
  const live = new Set();
  if (S.base && S.mode === 'edit' && S.playing) {
    narrPlaced().forEach((n) => {
      const rel = S.t - n.t0;
      if (n.t0 == null || rel < 0 || rel >= n.dur) return;
      live.add(n.id);
      const el = narrEl(n.id);
      el.volume = n.vol;
      const want = n.from + rel;
      if (!el.seeking && Math.abs(el.currentTime - want) > 0.25) el.currentTime = want;
      if (el.paused) el.play().catch(() => {});
    });
  }
  Object.entries(narrPool()).forEach(([id, el]) => { if (!live.has(id) && !el.paused) el.pause(); });
}
// 줄을 편집본 t초로 옮긴다(원본 자리로 바꿔 저장).
function moveNarrTo(id, t) {
  const segs = segments();
  const loc = Narr.sourceAt(segCuts(segs), Math.max(0, Math.min(t, total(segs) - 0.05)));
  if (!loc) return;
  commit((e) => { Object.assign(e.narr.find((x) => x.id === id), loc); });
}

// ---------- 저장 ----------

function editsJson(withRequest = false) {
  const e = E();
  return {
    removeWords: e.removeWords.map(wordById).filter(Boolean).map((w) => ({ id: w.id, clip: w.clip, s: w.s, e: w.e, text: w.w, done: false })),
    removeCuts: e.removeCuts.map((cut, i) => ({ id: `c${i + 1}`, cut, done: false })),
    addCuts: e.addCuts.map((a) => ({ id: a.name, clip: a.clip, start: a.start, dur: a.dur, after: a.after, done: false })),
    order: orderChanged() ? cutsWithAdded().map((c) => c.name) : null,
    trimCuts: Object.entries(e.trims || {}).map(([cut, x]) => ({ cut, start: x.start, dur: x.dur, done: false })),
    captions: changedCaptions().map((c) => ({
      id: c.id, clip: c.clip, s: c.s, e: c.e, from: S.base.captions.find((x) => x.id === c.id)?.text ?? null,
      text: c.gone ? null : c.text, ko: c.ko || '', pos: c.pos ?? null, gone: !!c.gone, done: false,
    })),
    narration: changedNarr().map((n) => ({ id: n.id, clip: n.clip, at: n.at, vol: n.vol, gone: !!n.gone, done: false })),
    narrationOrig: e.narrOrig !== S.base.narrOrig ? e.narrOrig : null,
    subsPosition: e.subsPosition,
    style: e.style,
    look: e.look || null,
    hook: { text: e.hook.text, ko: e.hook.ko || '', until: e.hook.until, from: S.base.hook.text, done: false },
    request: withRequest ? { at: new Date().toISOString(), done: false, doneIn: null } : null,
  };
}

let saveTimer = 0;
function scheduleSave() {
  S.dirty = true;
  $('saved').textContent = '저장 중…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveNow().catch(() => {}), SAVE_DELAY);
}

async function saveNow(withRequest = false) {
  clearTimeout(saveTimer);
  try {
    await api(`/api/edits?video=${encodeURIComponent(V().id)}`, editsJson(withRequest));
    S.dirty = false;
    $('saved').textContent = '저장됨';
  } catch (err) {
    $('saved').textContent = '저장 안 됨';
    toast(`저장하지 못했어요: ${err.message}`);
    throw err;
  }
}

// ---------- 고치기 · 되돌리기 ----------

function commit(fn) {
  if (isReadonly()) { toast(S.base ? '이전 버전은 고칠 수 없어요. 최신 버전을 열어 주세요.' : '이 영상은 스튜디오로 만든 게 아니라 고칠 수 없어요.'); return false; }
  S.undo.push(JSON.stringify(E()));
  S.redo = [];
  fn(E());
  afterChange();
  return true;
}

function undo() {
  const snap = S.undo.pop();
  if (!snap) { toast('되돌릴 게 없어요.'); return; }
  S.redo.push(JSON.stringify(E()));
  S.edits = JSON.parse(snap);
  afterChange();
  toast('되돌렸어요.');
}

function redo() {
  const snap = S.redo.pop();
  if (!snap) { toast('다시 할 게 없어요.'); return; }
  S.undo.push(JSON.stringify(E()));
  S.edits = JSON.parse(snap);
  afterChange();
  toast('다시 했어요.');
}

function afterChange() {
  scheduleSave();
  S.t = Math.min(S.t, Math.max(0, total() - 0.01));
  renderAll();
}

// ---------- 영상 ----------

const vid = () => $('vid');
// 원본마다 미리보기 <video>를 하나씩 두고 미리 불러 둔다. 컷이 다른 원본으로 넘어가도 파일을 다시 열지 않고 보이는 것만 바꾼다.
const pool = () => (S.pvPool ||= {});
const pv = () => S.pvCur || $('pv');
function pvFor(clip) {
  let el = pool()[clip];
  if (!el) {
    el = document.createElement('video');
    el.playsInline = true;
    el.preload = 'auto';
    el.muted = true;
    el.hidden = true;
    el.src = proxyUrl(clip);
    $('pv').before(el);
    pool()[clip] = el;
  }
  return el;
}
function showPv(el) {
  Object.values(pool()).forEach((x) => {
    if (x === el) return;
    x.hidden = true;
    x.muted = true;
    if (!x.paused) x.pause();
  });
  if (el) el.hidden = false;
  S.pvCur = el;
}
function resetPool() {
  Object.values(pool()).forEach((x) => { x.pause(); x.removeAttribute('src'); x.load(); x.remove(); });
  S.pvPool = {};
  S.pvCur = null;
}
// 미리보기가 그 자리를 그릴 준비가 됐나(옮기는 중이면 시계를 멈춰 기다린다).
const pvReady = (el) => !el.seeking && el.readyState >= 3;
const proxyUrl = (clip) => `/proxy?video=${encodeURIComponent(V().id)}&clip=${clip}`;

// 끌어 옮긴 높이(0~1)를 렌더(ass.cjs clampY)와 같은 안전 영역 안으로.
function clampY(y) {
  const safe = P().safe || { top: 220, bottom: 380 };
  return Math.min((1920 - safe.bottom - 60) / 1920, Math.max((safe.top + 60) / 1920, y));
}

function capStyle(el, styleId, pos, scale = 1, withLook = true, followY = false) {
  const st = effStyle(styleId, withLook).subs || {};
  const plat = P();
  const bottomY = (1920 - (plat.safe?.bottom || 380) - 30) / 1920;
  if (followY && st.y != null) pos = 'custom';
  const y = pos === 'custom' ? clampY(st.y) : pos === 'top' || pos === 'middle' ? POS_Y[pos] : bottomY;
  const px = (n) => `${((n || 0) / 1080) * 100 * scale}cqw`;
  Object.assign(el.style, {
    top: `${y * 100}%`, transform: pos === 'middle' || pos === 'custom' ? 'translateY(-50%)' : pos === 'top' ? 'none' : 'translateY(-100%)',
    color: st.color || '#fff', fontWeight: st.weight || 800, fontSize: px(st.size || 62), lineHeight: 1.25, fontFamily: fontCss(st.font),
  });
  paintText(el, st, px);
}

// 외곽선·그림자 또는 자막 상자(렌더의 BorderStyle 3과 같은 모양).
function paintText(el, st, px) {
  el.classList.toggle('boxed', !!st.box);
  el.style.setProperty('--box', st.boxColor || '#000');
  el.style.WebkitTextStroke = !st.box && st.stroke?.width ? `${px(st.stroke.width * 2)} ${st.stroke.color}` : '0';
  el.style.paintOrder = 'stroke fill';
  el.style.textShadow = !st.box && st.shadow ? `0 ${px(st.shadow)} ${px(st.shadow * 3)} rgba(0,0,0,.6)` : 'none';
}

// 글자를 상자용 span에 담는다. maxChars를 주면 렌더(text.cjs)와 같은 자리에서 줄을 나눈다.
function setCapText(el, text, maxChars = 0, accent = null) {
  const lines = maxChars ? Text.wrapText(text, maxChars) : [text];
  let on = false;
  const kids = lines.flatMap((l, i) => {
    const res = Look.splitMarks(l, on);
    on = res.on;
    const parts = res.parts.map((p) => (p.hl ? h('em', { class: 'hl', style: { color: accent || '#FFE600' } }, p.text) : p.text));
    return i ? [h('br'), ...parts] : parts;
  });
  el.replaceChildren(h('span', {}, ...kids));
}

const LINE_H = 120;
const HOOK_CLEAR = 300;
function hookClash(pos, followY = false) {
  const safe = P().safe || { top: 220, bottom: 380 };
  const st = effStyle(E().style);
  const capY = followY && st.subs.y != null ? 1920 * clampY(st.subs.y)
    : pos === 'top' ? Math.max(422, safe.top + 40) + LINE_H / 2 : pos === 'middle' ? 960 : 1920 - safe.bottom - 30 - LINE_H / 2;
  const hookY = 1920 * clampY(st.title.y || 0.2);
  return Math.abs(capY - hookY) < HOOK_CLEAR;
}

function hookStyle(el, styleId) {
  const st = effStyle(styleId).title || {};
  const px = (n) => `${((n || 0) / 1080) * 100}cqw`;
  Object.assign(el.style, {
    top: `${clampY(st.y || 0.2) * 100}%`, color: st.color || '#fff', fontWeight: st.weight || 900, fontSize: px(st.size || 104), fontFamily: fontCss(st.font),
  });
  paintText(el, st, px);
}

// "고친 대로": 미리보기 파일을 컷마다 갈아 끼우며 재생한다.
function syncProxy(force = false) {
  const segs = segments();
  const g = segAt(S.t, segs);
  if (!g) return;
  const has = S.B.sources[g.clip]?.proxy;
  $('noproxy').hidden = !!has;
  if (!has) { showPv(null); return; }
  const el = pvFor(g.clip);
  const want = srcAt(S.t, g);
  if (S.pvCur !== el) { showPv(el); force = true; }
  if (force || (!el.seeking && Math.abs(el.currentTime - want) > 0.3)) el.currentTime = want;
  el.muted = false;
  el.volume = E().narrOrig;
  if (S.playing && el.paused) el.play().catch(() => {});
  if (!S.playing && !el.paused) el.pause();
  // 다음 컷이 다른 원본이면 1초 전에 그 시작 자리로 미리 옮겨 둔다.
  const nx = segs[segs.indexOf(g) + 1];
  if (S.playing && nx && nx.clip !== g.clip && g.t1 - S.t < 1 && S.B.sources[nx.clip]?.proxy) {
    const ne = pvFor(nx.clip);
    if (ne.paused && !ne.seeking && Math.abs(ne.currentTime - nx.s0) > 0.05) ne.currentTime = nx.s0;
  }
}

function renderPlayer() {
  if (!S.B) return;
  const isEdit = S.mode === 'edit' && S.base;
  vid().hidden = isEdit;
  $('mode-note').hidden = !isEdit;
  if (!isEdit) {
    showPv(null);
    $('noproxy').hidden = true;
  }
  const segs = segments();
  const g = segAt(S.t, segs);
  const capEl = $('cap');
  const hookEl = $('hook');
  capEl.hidden = true;
  hookEl.hidden = true;
  if (!isEdit) $('cap-more').replaceChildren();
  if (isEdit && g) {
    const hookOn = S.capPreview && E().hook.text && S.t < E().hook.until;
    // 렌더(ass.cjs)와 같은 규칙: 후킹 문구와 같은 높이의 자막은 후킹이 끝난 뒤에.
    const shown = (S.capPreview ? captionsAt(g.clip, srcAt(S.t, g)) : [])
      .filter((c) => !(hookOn && hookClash(c.pos || E().subsPosition, !c.pos)));
    // 한 화면에 자막이 여럿이면 첫째는 끌어 옮길 수 있는 #cap, 나머지는 #cap-more에.
    const [c, ...more] = shown;
    if (c) {
      setCapText(capEl, c.text, P().maxChars || 14, effStyle(E().style).subs.accent);
      capStyle(capEl, E().style, c.pos || E().subsPosition, 1, true, !c.pos);
      capEl.dataset.capId = c.id;
      capEl.hidden = false;
    }
    $('cap-more').replaceChildren(...more.map((m) => {
      const el = h('div', { class: 'cap' });
      setCapText(el, m.text, P().maxChars || 14, effStyle(E().style).subs.accent);
      capStyle(el, E().style, m.pos || E().subsPosition, 1, true, !m.pos);
      return el;
    }));
    if (hookOn) {
      setCapText(hookEl, E().hook.text, Text.hookChars(P().maxChars || 14), effStyle(E().style).title.accent);
      hookStyle(hookEl, E().style);
      hookEl.hidden = false;
    }
  }
  const canDrag = !!S.base && !isReadonly() && S.mode === 'edit';
  capEl.classList.toggle('drag', canDrag);
  hookEl.classList.toggle('drag', canDrag);
  const inRemoved = S.base && S.mode === 'orig' && removedRangesOrig().some(([a, b]) => S.t >= a && S.t < b);
  $('removed-flag').hidden = !inRemoved;
  $('time').textContent = `${fmt(S.t)} / ${fmt(S.base ? total(segs) : vid().duration)}`;
  $('play').textContent = S.playing ? '❚❚ 멈춤' : '▶ 재생';
}

// ---------- 이번 버전에서 바뀐 것 ----------

// 컷 이름으로 두 버전의 시간을 잇는다(같은 이름 컷 안의 같은 자리). 못 찾으면 그대로.
function mapTime(fromCuts, toCuts, t) {
  let off = 0;
  for (const c of fromCuts) {
    if (t < off + c.dur || c === fromCuts[fromCuts.length - 1]) {
      const inCut = Math.max(0, t - off);
      const base = (n) => n.replace(/-\d+$/, '');
      let acc = 0;
      for (const d of toCuts) {
        if (d.name === c.name || base(d.name) === base(c.name)) return acc + Math.min(inCut, Math.max(0, d.dur - 0.05));
        acc += d.dur;
      }
      return null;
    }
    off += c.dur;
  }
  return null;
}

function cutStartIn(cuts, name) {
  let acc = 0;
  for (const c of cuts) { if (c.name === name) return acc; acc += c.dur; }
  return null;
}

function goSameScene() {
  const ch = S.changes;
  const here = S.base ? S.base.cuts : [];
  const t = (here.length && mapTime(here, ch.prevCuts, S.t)) ?? S.t;
  location.hash = `v=${encodeURIComponent(ch.from)}&t=${t.toFixed(2)}&back=${encodeURIComponent(S.B.video.id)}&bt=${S.t.toFixed(2)}`;
}

const isNarrow = () => window.matchMedia('(max-width: 900px)').matches;

// 세로로 긴 창: 영상과 탭 사이 막대를 끌어 영상 높이를 바꾼다(창 높이의 22~70%, 기억함).
const PV_H_KEY = 'studio-pv-h2';
const PV_H_MIN = 22;
const PV_H_MAX = 82;
const PV_H_BIG = 76;
function setPvHeight(vh) {
  const v = Math.round(Math.min(PV_H_MAX, Math.max(PV_H_MIN, vh)));
  document.documentElement.style.setProperty('--pv-h', `${v}vh`);
  return v;
}
function bindPvResize() {
  const bar = $('pv-resize');
  const saved = Number(localStorage.getItem(PV_H_KEY));
  if (saved) setPvHeight(saved);
  bar.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    bar.setPointerCapture(ev.pointerId);
    const startY = ev.clientY;
    const startH = $('player').parentElement.getBoundingClientRect().height;
    const move = (e) => {
      const v = setPvHeight(((startH + e.clientY - startY) / window.innerHeight) * 100);
      localStorage.setItem(PV_H_KEY, String(v));
    };
    const up = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
  });
  bar.addEventListener('dblclick', () => { localStorage.removeItem(PV_H_KEY); document.documentElement.style.removeProperty('--pv-h'); syncBigBtn(); });
  // [⤢ 크게]: 영상을 화면 대부분으로 키웠다가 다시 누르면 전 크기로.
  $('pv-big').addEventListener('click', () => {
    const big = $('pv-big').dataset.prev != null;
    if (big) {
      const prev = $('pv-big').dataset.prev;
      delete $('pv-big').dataset.prev;
      if (prev) setPvHeight(Number(prev)); else document.documentElement.style.removeProperty('--pv-h');
    } else {
      $('pv-big').dataset.prev = localStorage.getItem(PV_H_KEY) || '';
      setPvHeight(PV_H_BIG);
    }
    syncBigBtn();
  });
  syncBigBtn();
}
function syncBigBtn() {
  const big = $('pv-big').dataset.prev != null;
  $('pv-big').textContent = big ? '⤡ 원래 크기' : '⤢ 크게';
}

function renderChanges() {
  const el = $('verchanges');
  const ch = S.changes;
  if (S.nextVersion && S.nextVersion.id !== S.B.video.id) {
    const nv = S.nextVersion;
    el.hidden = false;
    el.className = 'verchg ready';
    el.replaceChildren(h('b', {}, `${versionLabel({ ...nv, latest: false })}가 나왔어요`), h('span', {}, ' 고친 곳과 메모가 반영됐는지 바로 확인해 보세요.'), h('span', { class: 'grow' }),
      h('button', { class: 'dark small', onclick: () => { S.nextVersion = null; location.hash = `v=${encodeURIComponent(nv.id)}${S.mode === 'edit' ? `&t=${S.t.toFixed(2)}` : ''}`; } }, S.mode === 'edit' ? '새 버전 열기 (같은 자리)' : '새 버전 열기'));
    return;
  }
  if (S.backTo) {
    el.hidden = false;
    el.className = 'verchg back';
    el.replaceChildren(h('span', {}, `이전 버전을 보는 중이에요 (${versionLabel({ ...S.B.video, latest: false })}).`), h('span', { class: 'grow' }),
      h('button', { class: 'dark small', onclick: () => { location.hash = `v=${encodeURIComponent(S.backTo.id)}&t=${S.backTo.t}`; } }, '← 새 버전 같은 자리로'));
    return;
  }
  if (!ch || (!ch.report.length && !ch.memosDone.length && !ch.notes.length && !ch.memosLeft.length)) { el.hidden = true; return; }
  const key = `changes-open:${S.B.video.id}`;
  const pref = localStorage.getItem(key);
  const open = pref ? pref !== '0' : !isNarrow();
  const go = (t) => { if (t == null) { toast('이 버전에서 그 장면을 찾지 못했어요.'); return; } setMode('orig'); seek(t); };
  const here = S.base ? S.base.cuts : [];
  const memoTimeHere = (m) => (m.cut ? cutStartIn(here, m.cut) : null) ?? (here.length ? mapTime(ch.prevCuts, here, m.time) : null);
  const n = (ch.details || []).length + ch.report.filter((r) => !(ch.details || []).length || !/^(컷 길이|새 자막|자막 \d+곳|컷 \d+개 (뺌|넣음))/.test(r)).length + ch.notes.length + ch.memosDone.length;
  el.hidden = false;
  el.className = `verchg ${open ? 'open' : ''}`;
  el.replaceChildren(
    h('div', { class: 'verchg-head' },
      h('b', {}, `${ch.fromName.replace(/_v/, ' v')} → 이번 버전에서 바뀐 것 ${n}개`),
      ch.memosLeft.length ? h('span', { class: 'pill warn' }, `안 고친 메모 ${ch.memosLeft.length}`) : null,
      h('span', { class: 'grow' }),
      h('button', { class: 'ghost small', onclick: goSameScene, title: '지금 장면을 이전 버전에서 보기' }, '⇄ 이전 버전'),
      h('button', { class: 'ghost small', onclick: () => { localStorage.setItem(key, open ? '0' : '1'); renderChanges(); } }, open ? '접기' : '펼치기')),
    open ? h('ul', { class: 'verchg-list' },
      ...(ch.details || []).map((d) => h('li', {}, '✓ ', h('span', { class: 'grow' }, d.text),
        d.kind === 'remove' ? null : h('button', { class: 'ghost tiny', onclick: () => go(d.cut ? cutStartIn(here, d.cut) : timeOf(d.clip, d.s + 0.05)) }, '보기'))),
      ...ch.report.filter((r) => !(ch.details || []).length || !/^(컷 길이|새 자막|자막 \d+곳|컷 \d+개 (뺌|넣음))/.test(r)).map((r) => h('li', {}, '✓ ', r)),
      ...ch.notes.map((r) => h('li', {}, '✓ ', typeof r === 'string' ? r : r.text,
        typeof r === 'object' && r.cut ? h('button', { class: 'ghost tiny', onclick: () => go(cutStartIn(here, r.cut)) }, '보기') : null)),
      ...ch.memosDone.map((m) => h('li', {}, '✓ 메모 ', h('q', {}, m.text), h('button', { class: 'ghost tiny', onclick: () => go(memoTimeHere(m)) }, '보기'))),
      ...ch.memosLeft.map((m) => h('li', { class: 'left' }, '○ 아직 안 고친 메모 ', h('q', {}, m.text))),
      ...ch.hidden.map((t) => h('li', { class: 'left' }, '컷을 빼서 안 보이게 된 자막: ', h('q', {}, t)))) : '',
  );
}

// ---------- 타임라인 ----------

function block(cls, text, t0, t1, tot, title) {
  return h('div', { class: `tl-block ${cls}`, title: title || text, style: { left: `${(t0 / tot) * 100}%`, width: `${((t1 - t0) / tot) * 100}%` } }, text);
}

function renderTimeline() {
  if (!S.base) {
    const tot = vid().duration || 1;
    $('tl-cuts').replaceChildren();
    $('tl-caps').replaceChildren();
    $('tl-narr-row').hidden = true;
    $('tl-memos').replaceChildren(...S.memos.map((m) => h('div', { class: `tl-memo ${m.done ? 'done' : ''}`, title: m.text, style: { left: `${(m.time / tot) * 100}%` } }, '●')));
    $('playhead').style.left = `${(S.t / tot) * 100}%`;
    return;
  }
  const segs = segments();
  const tot = total(segs) || 1;
  const cur = segAt(S.t, segs);
  $('tl-cuts').replaceChildren(...segs.map((g, i) => block(`${i % 2 ? 'alt' : ''} ${g.added ? 'added' : ''} ${g === cur ? 'cur' : ''}`, g.name, g.t0, g.t1, tot, `${g.name} · ${(g.t1 - g.t0).toFixed(1)}초`)));
  if (S.mode === 'orig') {
    removedRangesOrig().forEach(([a, b]) => $('tl-cuts').append(h('div', { class: 'tl-hatch', style: { left: `${(a / tot) * 100}%`, width: `${((b - a) / tot) * 100}%` } })));
    E().addCuts.forEach((a) => {
      const g = [...segs].reverse().find((x) => x.name === a.after || x.name.startsWith(`${a.after}-`));
      if (g) $('tl-cuts').append(h('div', { class: 'tl-ins', title: `여기에 ${a.name} 추가`, style: { left: `${(g.t1 / tot) * 100}%` } }));
    });
  }
  const caps = [];
  E().captions.filter((c) => !c.gone).forEach((c) => segs.forEach((g) => {
    if (g.clip !== c.clip) return;
    const a = Math.max(c.s, g.s0);
    const b = Math.min(c.e, g.s1);
    if (b - a > 0.05) caps.push(block('cap', Look.stripMarks(c.text), g.t0 + a - g.s0, g.t0 + b - g.s0, tot));
  }));
  if (E().hook.text) caps.unshift(block('hook', `훅: ${Look.stripMarks(E().hook.text)}`, 0, Math.min(E().hook.until, tot), tot));
  $('tl-caps').replaceChildren(...caps);
  // 목소리: 고친 대로 보기에서는 지금 고친 대로, 원래대로 보기에서는 이 영상에 들어간 줄만.
  const narrList = S.mode === 'edit' ? E().narr.filter((n) => !n.gone) : S.base.narr.filter((n) => !n.isNew);
  $('tl-narr-row').hidden = !E().narr.length;
  $('tl-narr').replaceChildren(...narrPlaced(segs, narrList).filter((n) => n.t0 != null).map((n) =>
    block(`narr ${n.isNew ? 'new' : ''}`, n.text || '목소리', n.t0, Math.min(n.t0 + n.dur, tot), tot, `${n.text || '목소리'} · ${n.dur.toFixed(1)}초`)));
  // 메모 시간은 렌더된 영상(원래대로) 기준이라 원래대로 보기에서만 점을 찍는다.
  $('tl-memos').replaceChildren(...(S.mode === 'orig' ? S.memos : []).filter((m) => m.time <= tot).map((m) =>
    h('div', { class: `tl-memo ${m.done ? 'done' : ''}`, title: m.text, style: { left: `${(m.time / tot) * 100}%` } }, '●')));
  $('playhead').style.left = `${(S.t / tot) * 100}%`;
}

function seek(t) {
  const max = S.base ? total() : vid().duration || 0;
  S.t = Math.max(0, Math.min(t, Math.max(0, max - 0.01)));
  if (S.mode === 'orig' || !S.base) vid().currentTime = S.t;
  else syncProxy(true);
  renderPlayer();
  renderTimeline();
  onTickTabs();
}

function seekToWord(w) {
  const t = timeOf(w.clip, w.s);
  if (t == null) { toast(S.mode === 'edit' ? '고친 대로 보기에서는 빠진 낱말이에요.' : '지금 영상에 안 쓰인 부분이에요.'); return; }
  seek(t);
}

function setPlaying(on) {
  S.playing = on;
  if (S.mode === 'orig' || !S.base) {
    if (on) vid().play().catch(() => { S.playing = false; });
    else vid().pause();
  } else syncProxy();
  renderPlayer();
}

// ---------- 위쪽 막대 · 알림 ----------

function versionLabel(v) {
  const p = S.platforms[v.platform];
  return v.platform ? `${p ? p.label : v.platform} v${v.n}${v.latest ? ' (최신)' : ''}` : v.name;
}

function renderTopbar() {
  const n = changeCount();
  $('changes').textContent = S.base ? `고친 곳 ${n}개` : '';
  $('render-btn').disabled = isReadonly() || n === 0;
  $('undo-btn').disabled = !S.undo.length;
  $('redo-btn').disabled = !S.redo.length;
  $('undo-btn').hidden = $('redo-btn').hidden = isReadonly();
  $('render-btn').hidden = !S.base;
  $('plat-btn').hidden = !S.base;
  $('plat-btn-2').hidden = !S.base;
  $('readonly-tag').hidden = !S.base || !isReadonly();
  $('readonly-tag').textContent = S.base ? '이전 버전 · 읽기만' : '';
  $('mode-orig').classList.toggle('on', S.mode === 'orig');
  $('mode-edit').classList.toggle('on', S.mode === 'edit');
  $('mode-edit').disabled = !S.base;
  const groups = {};
  for (const v of S.B.siblings) (groups[v.platform || '-'] ||= []).push(v);
  $('version').replaceChildren(...Object.entries(groups).map(([pid, list]) => h('optgroup', { label: S.platforms[pid] ? `${S.platforms[pid].label} · ${S.platforms[pid].langLabel}` : '스튜디오 밖에서 만든 영상' },
    ...list.sort((a, b) => (a.n || 0) - (b.n || 0)).map((v) => h('option', { value: v.id, selected: v.id === V().id }, versionLabel(v))))));
  const pb = $('plat-badge');
  pb.hidden = !V().platform;
  pb.textContent = V().platform ? `${P().label} · ${P().langLabel} 자막` : '';
  $('safe').style.setProperty('--safe-top', P().safe?.top ?? 220);
  $('safe').style.setProperty('--safe-bottom', P().safe?.bottom ?? 380);
  $('video-title').textContent = V().date;
}

let toastTimer = 0;
function toast(msg, action) {
  const el = $('toast');
  el.replaceChildren(h('span', {}, msg), ...(action ? [h('button', { class: 'ghost small', onclick: () => { el.hidden = true; action.fn(); } }, action.label)] : []));
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, action ? 12000 : 2800);
}

// ---------- 창 ----------

function openModal(...kids) {
  $('modal').replaceChildren(...kids.filter((k) => k != null && k !== false));
  $('modal-bg').hidden = false;
  $('modal').querySelector('button')?.focus();
}
const closeModal = () => { $('modal-bg').hidden = true; };
$('modal-bg').addEventListener('click', (ev) => { if (ev.target === $('modal-bg')) closeModal(); });

async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = '복사됨';
  } catch {
    btn.textContent = '직접 복사해 주세요';
  }
}

function sayBox(phrase) {
  const copyBtn = h('button', { class: 'ghost small' }, '복사');
  copyBtn.addEventListener('click', () => copyText(phrase, copyBtn));
  return h('div', { class: 'say' }, h('span', { class: 'grow' }, phrase), copyBtn);
}

function summaryList() {
  const e = E();
  const open = S.memos.filter((m) => !m.done).length;
  const items = [
    e.removeCuts.length && `컷 빼기 ${e.removeCuts.length}개 (${e.removeCuts.join(', ')})`,
    e.removeWords.length && `낱말 빼기 ${e.removeWords.length}개`,
    e.addCuts.length && `컷 추가 ${e.addCuts.length}개`,
    Object.keys(e.trims || {}).length && `컷 길이 바꿈 ${Object.keys(e.trims).join(', ')}`,
    orderChanged() && `컷 순서: ${cutsWithAdded().filter((c) => !e.removeCuts.includes(c.name)).map((c) => c.name).join(' → ')}`,
    changedCaptions().length && `자막 고침 ${changedCaptions().length}곳`,
    S.base.narr.some((n) => n.isNew) && `목소리 새로 넣음 ${S.base.narr.filter((n) => n.isNew && !e.narr.find((x) => x.id === n.id)?.gone).length}줄`,
    changedNarr().filter((n) => !narrBase(n.id)?.isNew || n.gone).length && `목소리 옮김·크기·빼기 ${changedNarr().length}곳`,
    e.narrOrig !== S.base.narrOrigRendered && `원래 소리 크기 ${Math.round(e.narrOrig * 100)}%`,
    e.subsPosition !== S.base.subsPosition && `자막 기본 위치: ${{ top: '위', middle: '가운데', bottom: '아래' }[e.subsPosition]}`,
    hookChanged() && `후킹 문구: "${e.hook.text}" (${e.hook.until}초)`,
    e.style !== S.base.style && `스타일: ${styleById(e.style).name}`,
    lookChanged() && `글자 모양: ${lookSummary()}`,
    open && `반영 안 된 메모 ${open}개(Claude가 함께 반영)${S.memos.some((m) => !m.done && m.cut) ? ' · 컷 이름이 붙은 메모는 그 컷을 고쳐요' : ''}`,
  ].filter(Boolean);
  return h('ul', {}, items.map((x) => h('li', {}, x)));
}

function openRenderModal() {
  const pre = h('pre', { class: 'json', hidden: true }, JSON.stringify(editsJson(true), null, 2));
  openModal(
    h('h2', {}, '다시 렌더'),
    h('p', { class: 'hint' }, `${V().name}에서 고친 것을 모아 요청을 남겨요. 실제 렌더는 Claude가 해요.`),
    summaryList(),
    h('button', { class: 'ghost small', onclick: () => { pre.hidden = !pre.hidden; } }, '저장될 파일(edits.json) 보기'),
    pre,
    h('div', { class: 'foot' },
      h('button', { class: 'ghost', onclick: closeModal }, '닫기'),
      h('button', { class: 'primary', onclick: async () => {
        try {
          await saveNow(true);
          openRequested();
        } catch { /* 알림은 saveNow가 띄움 */ }
      } }, '요청 남기기')),
  );
}

function openRequested() {
  openModal(
    h('h2', {}, '요청을 남겼어요'),
    h('p', {}, 'Claude Code 창에 아래 문장을 보내 주세요. 렌더가 끝나면 여기에 새 버전 알림이 떠요.'),
    sayBox(SAY.apply),
    h('p', { class: 'hint' }, `저장된 파일: ${V().date}/편집/${V().name}.edits.json`),
    h('div', { class: 'foot' }, h('button', { class: 'ghost', onclick: closeModal }, '닫기')),
  );
}

function openPlatformModal() {
  const have = new Set(S.B.siblings.map((v) => v.platform).filter(Boolean));
  const ids = Object.keys(S.platforms);
  let pick = ids.find((p) => !have.has(p)) || ids[0];
  const phraseEl = h('span', { class: 'grow' });
  const phrase = () => `${V().date} ${V().name}로 ${S.platforms[pick].label}판 만들어줘`;
  const copyBtn = h('button', { class: 'ghost small' }, '복사');
  copyBtn.addEventListener('click', () => copyText(phrase(), copyBtn));
  const seg = h('div', { class: 'seg' });
  const draw = () => {
    phraseEl.textContent = phrase();
    seg.replaceChildren(...ids.map((p) => h('button', { class: p === pick ? 'on' : '', onclick: () => { pick = p; draw(); } },
      `${S.platforms[p].label} · ${S.platforms[p].langLabel}${have.has(p) ? ' (있음)' : ''}`)));
  };
  draw();
  openModal(
    h('h2', {}, '다른 플랫폼판 만들기'),
    h('p', {}, '플랫폼마다 첫 장면·장면 순서·설명량·마무리가 달라서, 다시 짜는 건 Claude가 해요. 고르고 아래 문장을 Claude에게 보내 주세요.'),
    seg,
    h('div', { class: 'say' }, phraseEl, copyBtn),
    h('p', { class: 'hint' }, '자막 언어·안전 영역·후킹 문구 예시도 그 플랫폼에 맞춰 새로 만들어요.'),
    h('div', { class: 'foot' }, h('button', { class: 'ghost', onclick: closeModal }, '닫기')),
  );
}

// ---------- 재생 루프 · 단축키 ----------

let lastTs = 0;
function loop(ts) {
  const dt = lastTs ? Math.min((ts - lastTs) / 1000, 0.25) : 0;
  lastTs = ts;
  if (S.B && !$('editor').hidden) {
    if (S.mode === 'orig' || !S.base) {
      S.t = vid().currentTime || 0;
      S.playing = !vid().paused && !vid().ended;
    } else if (S.playing) {
      // 미리보기 영상을 시계로 쓴다: 옮기는 중이면 기다리고, 재생 중이면 영상 시간을 따른다.
      const segs = segments();
      const g = segAt(S.t, segs);
      const el = g && S.B.sources[g.clip]?.proxy ? S.pvCur : null;
      if (!el) S.t += dt;
      else if (el === pool()[g.clip] && pvReady(el) && !el.paused) S.t = Math.max(S.t, g.t0 + (el.currentTime - g.s0));
      if (S.t >= total()) { S.t = Math.max(0, total() - 0.01); S.playing = false; }
      const after = segAt(S.t, segs);
      syncProxy(!g || !after || after.t0 !== g.t0);
    }
    syncNarr();
    if (S.playing || S.lastDrawnT !== S.t) {
      S.lastDrawnT = S.t;
      renderPlayer();
      renderTimeline();
      onTickTabs();
    }
  }
  requestAnimationFrame(loop);
}

function setMode(mode) {
  if (!S.base) return;
  const g = segAt(S.t);
  const src = srcAt(S.t, g);
  const clip = g?.clip;
  setPlaying(false);
  S.mode = mode;
  const t = timeOf(clip, src);
  renderAll();
  seek(t == null ? 0 : t);
}

function trackSeek(ev) {
  const r = ev.currentTarget.getBoundingClientRect();
  const tot = S.base ? total() : vid().duration || 0;
  seek(((ev.clientX - r.left) / r.width) * tot);
}

// ---------- 영상 위에서 자막·후킹 문구 끌어 옮기기 ----------

function startDrag(ev, part) {
  if (isReadonly() || !S.base || S.mode !== 'edit') return;
  ev.preventDefault();
  setPlaying(false);
  const el = ev.currentTarget;
  const box = el.parentElement.getBoundingClientRect();
  const capId = el.dataset.capId;
  const startY = ev.clientY;
  let moved = false;
  let y = null;
  S.undo.push(JSON.stringify(E()));
  S.redo = [];
  S.lookLive = true;
  $('safe').hidden = false;
  el.setPointerCapture(ev.pointerId);
  el.classList.add('dragging');
  const move = (e) => {
    if (!moved && Math.abs(e.clientY - startY) < 3) return;
    if (!moved && part === 'subs' && capId) {
      // 따로 위치를 정한 자막을 끌면, 그 자막도 기본 높이를 따르게 한다.
      const c = E().captions.find((x) => x.id === capId);
      if (c && c.pos) c.pos = null;
    }
    moved = true;
    y = +clampY((e.clientY - box.top) / box.height).toFixed(3);
    setLook(part, { y }, true);
  };
  const up = () => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.classList.remove('dragging');
    $('safe').hidden = !$('safe-toggle').checked;
    if (!moved) { S.undo.pop(); S.lookLive = false; return; }
    setLook(part, { y }, false);
    toast(part === 'subs' ? '자막 높이를 옮겼어요. 따로 위치를 정하지 않은 자막이 모두 이 높이로 나와요.' : '후킹 문구 높이를 옮겼어요.');
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

function bindEditor() {
  $('cap').addEventListener('pointerdown', (ev) => startDrag(ev, 'subs'));
  $('hook').addEventListener('pointerdown', (ev) => startDrag(ev, 'title'));
  $('back').onclick = () => { setPlaying(false); location.hash = ''; };
  $('undo-btn').onclick = () => undo();
  $('redo-btn').onclick = () => redo();
  ['nav-new', 'pill-new'].forEach((id) => { $(id).onclick = openNewVideoModal; });
  ['nav-style', 'pill-style'].forEach((id) => { $(id).onclick = openRefModal; });
  $('pill-apply').onclick = openApplyHelp;
  $('nav-help').onclick = openHelp;
  $('play').onclick = () => setPlaying(!S.playing);
  $('mode-orig').onclick = () => setMode('orig');
  $('mode-edit').onclick = () => setMode('edit');
  $('safe-toggle').onchange = (ev) => { $('safe').hidden = !ev.target.checked; };
  ['tl-cuts', 'tl-caps', 'tl-memos'].forEach((id) => { $(id).onclick = trackSeek; });
  $('render-btn').onclick = openRenderModal;
  $('version').onchange = (ev) => { location.hash = `v=${encodeURIComponent(ev.target.value)}`; };
  $('plat-btn').onclick = openPlatformModal;
  $('plat-btn-2').onclick = () => { $('settings').hidden = true; openPlatformModal(); };
  $('settings-btn').onclick = () => { $('settings').hidden = !$('settings').hidden; };
  document.querySelectorAll('input[name=delmode]').forEach((r) => { r.onchange = () => { S.delMode = r.value; S.sel = []; renderTabs(); }; });
  $('opt-preview').onchange = (ev) => { S.capPreview = ev.target.checked; renderPlayer(); };
  vid().addEventListener('loadedmetadata', () => { renderPlayer(); renderTimeline(); });
  document.addEventListener('keydown', onKey);
  window.addEventListener('beforeunload', (ev) => { if (S.dirty) { saveNow().catch(() => {}); ev.preventDefault(); } });
}

function onKey(ev) {
  if (ev.key === 'Escape') { closeModal(); $('settings').hidden = true; return; }
  if ($('editor').hidden) return;
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z' && !typing) { ev.preventDefault(); if (ev.shiftKey) redo(); else undo(); return; }
  if (ev.ctrlKey && !ev.metaKey && ev.key.toLowerCase() === 'y' && !typing) { ev.preventDefault(); redo(); return; }
  if (typing || !$('modal-bg').hidden) return;
  if (ev.key === ' ') { ev.preventDefault(); setPlaying(!S.playing); }
  else if (ev.key === 'ArrowLeft') seek(S.t - 1);
  else if (ev.key === 'ArrowRight') seek(S.t + 1);
  else if ((ev.key === 'Delete' || ev.key === 'Backspace') && S.sel.length) { ev.preventDefault(); removeSelected(); }
}

// ---------- 화면 전환 ----------

function renderAll() {
  renderTopbar();
  renderPlayer();
  renderTimeline();
  renderTabs();
}

async function showHome() {
  $('editor').hidden = true;
  $('home').hidden = false;
  if (S.B) { vid().pause(); pv().pause(); }
  await refreshHome();
}

// 상태 배지: Claude 기다리는 중 > 고치는 중 > 렌더됨
function statusBadges(v) {
  const out = [];
  if (!v.studio) out.push(h('span', { class: 'badge' }, '보기·메모만'));
  else if (v.requested) out.push(h('span', { class: 'badge add' }, 'Claude 기다리는 중'));
  else if (v.editing) out.push(h('span', { class: 'badge warn' }, `고치는 중 ${v.editing}곳`));
  else out.push(h('span', { class: 'badge ok' }, '렌더됨'));
  if (v.memos) out.push(h('span', { class: 'badge warn' }, `메모 ${v.memos}`));
  return out;
}

function homeCard(v) {
  const p = S.platforms[v.platform];
  return h('button', { class: 'card', onclick: () => { location.hash = `v=${encodeURIComponent(v.id)}`; } },
    h('div', { class: 'thumb', style: { background: `linear-gradient(170deg, ${p?.color || '#8aa3b8'}, #3b3a36)` } },
      h('video', { src: `/video?path=${encodeURIComponent(v.id)}#t=0.5`, preload: 'metadata', muted: true, playsinline: true }),
      h('span', { class: 'open-tag' }, '스튜디오에서 열기')),
    h('b', {}, v.date),
    h('span', { class: 'meta-line' }, v.platform ? `${p?.label || v.platform} v${v.n} · ${p?.langLabel || ''} 자막` : v.name),
    h('div', { class: 'badges' }, statusBadges(v)));
}

function renderHomeNav() {
  const counts = { all: 0 };
  const latest = S.list.filter((v) => v.latest || !v.platform);
  latest.forEach((v) => { counts.all += 1; if (v.platform) counts[v.platform] = (counts[v.platform] || 0) + 1; });
  const item = (id, label, color) => h('button', { class: `nav-item ${S.filter === id ? 'on' : ''}`, onclick: () => { S.filter = id; renderHome(); } },
    color ? h('span', { class: 'dot', style: { background: color } }) : null, label, h('span', { class: 'n' }, String(counts[id] || 0)));
  $('home-filter').replaceChildren(item('all', '전체 영상'),
    ...Object.values(S.platforms).map((p) => item(p.id, `${p.label}`, p.color)));
}

function renderHome() {
  renderHomeNav();
  const latest = S.list.filter((v) => (v.latest || !v.platform) && (S.filter === 'all' || v.platform === S.filter))
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  $('home-title').textContent = S.filter === 'all' ? '최근 영상' : `${S.platforms[S.filter]?.label || ''} 영상`;
  const newCard = h('button', { class: 'card new', onclick: openNewVideoModal },
    h('div', { class: 'thumb' }, '+', h('small', {}, '새 영상')), h('b', {}, '새 영상'), h('span', { class: 'meta-line' }, 'Claude에게 1차 편집 부탁하기'));
  $('home-cards').replaceChildren(newCard, ...latest.map(homeCard));
  if (!S.list.length) $('home-cards').append(h('p', { class: 'empty' }, '아직 영상이 없어요. 왼쪽 "+ 새 영상"을 눌러 순서를 보세요.'));
}

async function refreshHome() {
  try {
    const data = await api('/api/videos');
    const changed = JSON.stringify(data.videos) !== JSON.stringify(S.list);
    S.list = data.videos;
    S.platforms = data.platforms;
    if (changed || !$('home-cards').children.length) renderHome();
  } catch (err) {
    $('home-cards').replaceChildren(h('p', { class: 'empty' }, `목록을 읽지 못했어요: ${err.message}`));
  }
}

function openNewVideoModal() {
  const ids = Object.keys(S.platforms);
  let pick = ids.includes('reels') ? 'reels' : ids[0];
  const folder = h('input', { type: 'text', value: `${String(new Date().getMonth() + 1).padStart(2, '0')}${String(new Date().getDate()).padStart(2, '0')} 선크림`, 'aria-label': '날짜 폴더 이름' });
  const phraseEl = h('span', { class: 'grow' });
  const phrase = () => `${folder.value.trim() || '0101 선크림'}으로 ${S.platforms[pick]?.label || ''}판 만들어줘`;
  const copyBtn = h('button', { class: 'ghost small' }, '복사');
  copyBtn.addEventListener('click', () => copyText(phrase(), copyBtn));
  const seg = h('div', { class: 'seg' });
  const draw = () => {
    phraseEl.textContent = phrase();
    seg.replaceChildren(...ids.map((p) => h('button', { class: p === pick ? 'on' : '', onclick: () => { pick = p; draw(); } }, `${S.platforms[p].label} · ${S.platforms[p].langLabel}`)));
  };
  folder.addEventListener('input', draw);
  draw();
  openModal(
    h('h2', {}, '새 영상 만들기'),
    h('ol', {},
      h('li', {}, '작업 폴더 안에 날짜 폴더를 만들고 휴대폰 원본을 넣어요. 이름 예: ', h('code', {}, '1213 선크림')),
      h('li', {}, '폴더 이름과 플랫폼을 고르고, 아래 문장을 Claude Code 창에 보내요'),
      h('li', {}, '1~5분 뒤 이 화면에 카드가 생겨요(자동으로 확인해요)')),
    h('div', { class: 'src-row' }, h('span', { class: 'hint' }, '날짜 폴더'), folder),
    seg,
    h('div', { class: 'say' }, phraseEl, copyBtn),
    h('p', { class: 'hint' }, '효능을 말하는 제품이면 제품 페이지 주소도 같이 보내 주세요. Claude는 준 자료에 있는 효능만 자막에 써요.'),
    h('div', { class: 'foot' }, h('button', { class: 'ghost', onclick: closeModal }, '닫기')),
  );
}

function openApplyHelp() {
  openModal(
    h('h2', {}, '고친 것 반영하기'),
    h('p', {}, '스튜디오에서 [다시 렌더] → [요청 남기기]를 누른 뒤, Claude Code 창에 이 문장을 보내요.'),
    sayBox(SAY.apply),
    h('p', { class: 'hint' }, '"Claude 기다리는 중" 카드가 반영할 영상이에요. 끝나면 새 버전 카드가 생겨요.'),
    h('div', { class: 'foot' }, h('button', { class: 'ghost', onclick: closeModal }, '닫기')),
  );
}

function openHelp() {
  openModal(
    h('h2', {}, '사용법'),
    h('ol', {},
      h('li', {}, h('b', {}, '새 영상'), ' — 날짜 폴더에 원본을 넣고 Claude에게 "○○판 만들어줘"'),
      h('li', {}, h('b', {}, '고치기'), ' — 카드를 열고 왼쪽 컷 줄(순서·빼기·메모), 오른쪽 탭(대본·원본·자막·훅·스타일·메모)에서 고쳐요'),
      h('li', {}, h('b', {}, '다시 렌더'), ' — [다시 렌더] → [요청 남기기] → Claude에게 "스튜디오 반영해줘"')),
    h('p', { class: 'hint' }, '단축키: Space 재생·멈춤 · ← → 1초 · ⌘/Ctrl+Z 되돌리기 · ⌘/Ctrl+Shift+Z 다시 하기'),
    h('div', { class: 'foot' }, h('button', { class: 'ghost', onclick: closeModal }, '닫기')),
  );
}

// 이 버전에 들어간 목소리 + Claude가 새로 넣은 목소리(아직 렌더 전, isNew).
function narrFromBundle(p, fresh) {
  const had = (p.narration?.items || []).map((x) => ({ ...x, isNew: false }));
  const known = new Set(had.map((x) => x.id));
  const added = (fresh?.items || []).filter((x) => !known.has(x.id)).map((x) => ({ ...x, isNew: true }));
  const rendered = p.narration?.orig ?? 1;
  return { narr: [...had, ...added], narrOrigRendered: rendered, narrOrig: fresh?.orig ?? rendered };
}

async function openVideo(id) {
  let B;
  try {
    B = await api(`/api/project?video=${encodeURIComponent(id)}`);
  } catch (err) {
    toast(`열지 못했어요: ${err.message}`);
    location.hash = '';
    return;
  }
  S.B = B;
  S.platforms = B.platforms;
  S.styles = B.styles;
  S.fonts = B.fonts || [];
  loadFontFaces();
  S.hooks = B.hooks;
  S.memos = B.feedback.items || [];
  S.words = buildWords(B.words);
  S.undo = [];
  S.redo = [];
  S.sel = [];
  S.mode = 'orig';
  S.t = 0;
  S.playing = false;
  S.seenVersions = new Set(B.siblings.map((v) => v.id));
  if (B.project) {
    const p = B.project;
    S.base = { cuts: p.cuts, captions: captionsFromProject(p), style: p.style || 'basic', subsPosition: p.subs?.position || 'bottom', hook: { text: p.hook?.text || '', ko: p.hook?.ko || '', until: p.hook?.until ?? 2 }, look: p.look || null, ...narrFromBundle(p, B.narrationNew) };
    S.edits = editsFromSaved(B.edits, S.base);
    S.src = { clip: clipIds()[0], in: null, out: null, after: S.base.cuts[S.base.cuts.length - 1]?.name };
  } else {
    S.base = null;
    S.edits = null;
    S.tab = 'memo';
  }
  $('saved').textContent = B.edits && !B.edits.request?.done ? '저장됨' : '';
  resetPool();
  resetNarr();
  if (S.base) S.base.narr.forEach((n) => narrEl(n.id));
  vid().src = `/video?path=${encodeURIComponent(id)}`;
  // 이 영상에 쓰인 원본의 미리보기를 미리 불러 둔다(첫 재생부터 끊기지 않게).
  if (S.base) [...new Set(S.base.cuts.map((c) => c.clip))].forEach((clip) => { if (B.sources?.[clip]?.proxy) pvFor(clip); });
  if (S.jump != null) {
    const to = S.jump;
    vid().addEventListener('loadedmetadata', () => seek(to), { once: true });
  }
  S.changes = B.changes || null;
  S.nextVersion = null;
  renderChanges();
  $('home').hidden = true;
  $('editor').hidden = false;
  document.querySelectorAll('#tabs button').forEach((b) => {
    const needsProject = b.dataset.tab !== 'memo';
    b.disabled = needsProject && !S.base;
    b.classList.toggle('on', b.dataset.tab === S.tab);
  });
  Object.keys(TABS).forEach((k) => { $(`tab-${k}`).hidden = k !== S.tab; });
  renderAll();
  if (B.project?.needsTranslation) toast('아직 번역 전 자막이 있어요. Claude에게 "자막 번역해줘"라고 해 주세요.');
}

// 새 버전이 생기면 알려 준다(Claude가 렌더를 끝냈을 때).
async function poll() {
  if (!$('home').hidden) { refreshHome(); return; }
  if (!S.B || $('editor').hidden) return;
  try {
    const data = await api('/api/videos');
    const fresh = data.videos.filter((v) => v.date === V().date && !S.seenVersions.has(v.id));
    fresh.forEach((v) => S.seenVersions.add(v.id));
    const next = fresh.find((v) => v.platform === V().platform && v.n > V().n);
    if (next) {
      // 금방 사라지는 알림 대신, 열 때까지 영상 위에 남는 띠. 버전 목록도 새로.
      S.nextVersion = next;
      S.B.siblings = data.videos.filter((v) => v.date === V().date);
      S.B.video = { ...S.B.video, latest: false };
      renderChanges();
      renderTopbar();
      toast(`${versionLabel({ ...next, latest: false })}가 나왔어요`);
    }
    if (S.base && !isReadonly()) await pollNarration();
    const fb = await api(`/api/feedback?video=${encodeURIComponent(V().id)}`);
    if (JSON.stringify(fb.items) !== JSON.stringify(S.memos)) {
      S.memos = fb.items;
      renderTimeline();
      if (S.tab === 'memo') renderTabs();
    }
  } catch { /* 다음에 다시 */ }
}

// Claude가 목소리를 넣으면(narrate.cjs) 열린 화면에 바로 더한다.
async function pollNarration() {
  const nn = await api(`/api/narration?video=${encodeURIComponent(V().id)}`);
  const known = new Set(S.base.narr.map((x) => x.id));
  const fresh = (nn.items || []).filter((x) => !known.has(x.id));
  const orig = nn.orig ?? S.base.narrOrigRendered;
  if (!fresh.length && orig === S.base.narrOrig) return;
  fresh.forEach((x) => {
    S.base.narr.push({ ...x, isNew: true });
    E().narr.push({ ...x, isNew: true });
    narrEl(x.id);
  });
  if (E().narrOrig === S.base.narrOrig) E().narrOrig = orig;
  S.base.narrOrig = orig;
  renderAll();
  if (fresh.length) toast(`목소리 ${fresh.length}줄이 들어왔어요. "고친 대로"에서 재생해 보세요.`);
}

function route() {
  const m = /^#v=([^&]+)(?:&t=([\d.]+))?(?:&back=([^&]+))?(?:&bt=([\d.]+))?$/.exec(location.hash);
  S.jump = m && m[2] ? +m[2] : null;
  S.backTo = m && m[3] ? { id: decodeURIComponent(m[3]), t: +(m[4] || 0) } : null;
  if (m) openVideo(decodeURIComponent(m[1]));
  else showHome();
}

window.addEventListener('DOMContentLoaded', () => {
  bindEditor();
  bindPvResize();
  window.addEventListener('hashchange', route);
  route();
  setInterval(poll, POLL_MS);
  requestAnimationFrame(loop);
});
