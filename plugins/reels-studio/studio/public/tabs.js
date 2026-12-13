'use strict';
// 오른쪽 탭: 컷 · 대본 · 원본 · 자막·훅 · 목소리 · 스타일 · 메모

const TABS = { cuts: renderCutsTab, words: renderWordsTab, source: renderSourceTab, caps: renderCapsTab, narr: renderNarrTab, style: renderStyleTab, memo: renderMemoTab };
const CLIP_COLORS = ['#35546f', '#6b5236', '#3f5f4b', '#5b3f6b', '#6b3f45', '#3f5d6b'];
const clipColor = (clip) => CLIP_COLORS[(clip.charCodeAt(0) - 97) % CLIP_COLORS.length];

// 넓은 화면(1180px~)에서는 컷이 왼쪽 줄에 늘 보이고, 오른쪽 탭에서는 빠진다.
const WIDE = window.matchMedia('(min-width: 1180px)');
const isWide = () => WIDE.matches;

function setTab(tab) {
  S.tab = tab;
  document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x.dataset.tab === tab));
  Object.keys(TABS).forEach((k) => { $(`tab-${k}`).hidden = k !== tab; });
  renderTabs();
}

document.querySelectorAll('#tabs button').forEach((b) => {
  b.onclick = () => { if (!b.disabled) setTab(b.dataset.tab); };
});
WIDE.addEventListener('change', () => { if (S.B && !$('editor').hidden) renderTabs(); });

function renderCutStrip() {
  const strip = $('cutstrip');
  if (!isWide()) { strip.replaceChildren(); return; }
  if (!S.base) { strip.replaceChildren(h('p', { class: 'hint' }, '이 영상은 스튜디오로 만든 게 아니라 컷이 없어요.')); return; }
  const keep = strip.scrollTop;
  renderCutsTab(strip);
  strip.scrollTop = keep;
}

function renderTabs() {
  if (!S.B) return;
  if (isWide() && S.tab === 'cuts') { setTab(S.base ? 'words' : 'memo'); return; }
  renderCutStrip();
  const el = $(`tab-${S.tab}`);
  if (el.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  const keep = el.scrollTop;
  if (!S.base && S.tab !== 'memo') {
    el.replaceChildren(h('p', { class: 'hint' }, '이 영상은 스튜디오로 만든 게 아니라 메모만 남길 수 있어요.'));
    return;
  }
  TABS[S.tab](el);
  el.scrollTop = keep;
}

function onTickTabs() {
  if (!S.base) {
    if (S.tab === 'memo') { const b = $('memo-at'); if (b) b.textContent = `${fmt(S.t, false)}에 메모`; }
    return;
  }
  const g = segAt(S.t);
  document.querySelectorAll('.cut-item').forEach((el) => el.classList.toggle('cur', !!g && el.dataset.name === g.base));
  if (S.tab === 'words' && g) {
    const src = srcAt(S.t, g);
    document.querySelectorAll('.w').forEach((el) => {
      const w = wordById(el.dataset.id);
      el.classList.toggle('now', !!w && w.clip === g.clip && src >= w.s && src < w.e);
    });
  }
  if (S.tab === 'caps' && g) {
    const c = captionAt(g.clip, srcAt(S.t, g));
    document.querySelectorAll('.cap-item').forEach((el) => el.classList.toggle('cur', !!c && el.dataset.id === c.id));
  }
  if (S.tab === 'narr' && S.mode === 'edit') {
    const on = new Set(narrPlaced().filter((n) => n.t0 != null && S.t >= n.t0 && S.t < n.t0 + n.dur).map((n) => n.id));
    document.querySelectorAll('.narr-item').forEach((el) => el.classList.toggle('cur', on.has(el.dataset.id)));
  }
  if (S.tab === 'memo') { const b = $('memo-at'); if (b) b.textContent = `${fmt(memoTime(), false)}에 메모`; }
}

// ---------- 컷 ----------

function renderCutsTab(el) {
  const before = total(segments('orig'));
  const after = total(segments('edit'));
  const list = cutsWithAdded();
  let shown = 0;
  el.replaceChildren(
    h('div', { class: 'tab-head' }, h('h2', {}, '컷'), h('span', { class: 'hint' }, `${list.length}개 · ${before.toFixed(1)}초 → ${after.toFixed(1)}초`),
      orderChanged() ? h('button', { class: 'ghost small', onclick: () => commit((e) => { e.order = null; }) }, '순서 원래대로') : null),
    h('p', { class: 'hint' }, '눌러서 그 컷으로 이동 · ↑↓ 순서 · ✂ 길이 · ✎ 메모. 빠진 장면은 대본·원본 탭에서 넣어요.'),
    ...list.map((c, i) => {
      const removed = E().removeCuts.includes(c.name);
      if (!removed) shown += 1;
      const cutWords = removedIntervals(c.clip, c.start, c.start + c.dur).length;
      const memos = S.memos.filter((m) => m.cut === c.name);
      const stop = (fn) => (ev) => { ev.stopPropagation(); fn(); };
      return h('div', { class: `cut-item ${removed ? 'removed' : ''}`, 'data-name': c.name, onclick: () => {
        const t = timeOf(c.clip, c.start + 0.01);
        if (t == null) toast('지금 보기에서는 빠진 컷이에요. 보기를 바꿔 보세요.'); else seek(t);
      } },
      h('span', { class: 'num' }, removed ? '–' : String(shown)),
      h('video', { class: 'sw', src: `${proxyUrl(c.clip)}#t=${(c.start + Math.min(c.dur / 2, 1)).toFixed(2)}`, preload: 'metadata', muted: true, playsinline: true,
        style: { background: clipColor(c.clip), borderLeft: `3px solid ${clipColor(c.clip)}` } }),
      h('div', { class: 'meta' }, h('b', {}, c.name), c.added ? h('span', { class: 'badge add' }, '추가') : null,
        h('small', {}, `원본 ${c.clip} ${c.start.toFixed(1)}~${(c.start + c.dur).toFixed(1)}초 · ${c.dur.toFixed(1)}초${cutWords ? ` · 낱말 빼기 ${cutWords}곳` : ''}`),
        memos.length ? h('ul', { class: 'cut-memos' }, memos.map((m) => h('li', { class: m.done ? 'done' : '', title: m.text }, m.text))) : null),
      h('div', { class: 'acts' },
        h('button', { class: 'ghost tiny', title: '위로', 'aria-label': `${c.name} 위로`, disabled: i === 0 || isReadonly(), onclick: stop(() => moveCut(c.name, -1)) }, '↑'),
        h('button', { class: 'ghost tiny', title: '아래로', 'aria-label': `${c.name} 아래로`, disabled: i === list.length - 1 || isReadonly(), onclick: stop(() => moveCut(c.name, 1)) }, '↓'),
        h('button', { class: `ghost tiny wide2 ${c.trimmed ? 'on-trim' : ''}`, title: '컷 시작·끝 늘이고 줄이기', disabled: isReadonly(), onclick: stop(() => openTrim(c)) }, c.trimmed ? '✂ 바꿈' : '✂ 길이'),
        h('button', { class: 'ghost tiny wide2', title: '이 컷에 메모', onclick: stop(() => openCutMemo(c)) }, memos.some((m) => !m.done) ? `✎ ${memos.filter((m) => !m.done).length}` : '✎ 메모'),
        c.added
          ? h('button', { class: 'ghost tiny wide2 danger', onclick: stop(() => commit((e) => { e.addCuts = e.addCuts.filter((a) => a.name !== c.name); e.order = e.order && e.order.filter((n) => n !== c.name); })) }, '추가 취소')
          : h('button', { class: `ghost tiny wide2 ${removed ? '' : 'danger'}`, onclick: stop(() => commit((e) => {
            e.removeCuts = removed ? e.removeCuts.filter((n) => n !== c.name) : [...e.removeCuts, c.name];
          })) }, removed ? '되살리기' : '빼기')));
    }),
  );
  onTickTabs();
}

// ---------- 컷 길이: 시작·끝을 0.1초·0.5초씩 ----------

const TRIM_MIN = 0.2;
function openTrim(c) {
  const base = c.added ? null : S.base.cuts.find((x) => x.name === c.name);
  const srcDur = S.B.sources?.[c.clip]?.duration || c.start + c.dur + 5;
  let s = c.start;
  let e = c.start + c.dur;
  const v = h('video', { src: proxyUrl(c.clip), muted: true, playsinline: true, preload: 'auto' });
  const info = h('p', { class: 'trim-info' });
  const clamp = () => {
    s = Math.max(0, Math.min(s, e - TRIM_MIN));
    e = Math.min(srcDur, Math.max(e, s + TRIM_MIN));
  };
  const draw = (which) => {
    clamp();
    info.textContent = `원본 ${c.clip} ${s.toFixed(1)}~${e.toFixed(1)}초 · 길이 ${(e - s).toFixed(1)}초 (처음 ${c.dur.toFixed(1)}초)`;
    try { v.currentTime = which === 'end' ? Math.max(s, e - 0.05) : s; } catch { /* 아직 안 열림 */ }
  };
  v.addEventListener('timeupdate', () => { if (!v.paused && v.currentTime >= e) { v.pause(); v.currentTime = s; } });
  v.addEventListener('loadedmetadata', () => draw('start'), { once: true });
  const step = (which, d) => h('button', { class: 'ghost small', onclick: () => { if (which === 'start') s += d; else e += d; draw(which); } },
    `${d > 0 ? '+' : '−'}${Math.abs(d)}`);
  const row = (label, which) => h('div', { class: 'trim-row' }, h('b', {}, label),
    step(which, -0.5), step(which, -0.1), h('span', { class: 'grow' }), step(which, 0.1), step(which, 0.5));
  const save = () => {
    clamp();
    const start = +s.toFixed(2);
    const dur = +(e - s).toFixed(2);
    closeModal();
    commit((ed) => {
      if (c.added) {
        const a = ed.addCuts.find((x) => x.name === c.name);
        if (a) { a.start = start; a.dur = dur; }
        return;
      }
      const same = base && Math.abs(base.start - start) < 0.005 && Math.abs(base.dur - dur) < 0.005;
      ed.trims = { ...(ed.trims || {}) };
      if (same) delete ed.trims[c.name]; else ed.trims[c.name] = { start, dur };
    });
    toast(`${c.name} 길이를 ${dur.toFixed(1)}초로 바꿨어요`);
  };
  openModal(
    h('h2', {}, `${c.name} 컷 길이`),
    h('p', { class: 'hint' }, '시작을 −로 당기면 앞을 더 보여 주고, +로 밀면 앞을 잘라요. 끝도 같아요. 자막은 원본 시간에 붙어 있어서 그대로 따라가요.'),
    h('div', { class: 'trim-player' }, v),
    info,
    row('시작', 'start'),
    row('끝', 'end'),
    h('div', { class: 'foot' },
      base ? h('button', { class: 'ghost', onclick: () => { s = base.start; e = base.start + base.dur; draw('start'); } }, '처음 길이로') : null,
      h('span', { class: 'grow' }),
      h('button', { class: 'ghost', onclick: () => { v.currentTime = s; v.play().catch(() => {}); } }, '▶ 이 구간 보기'),
      h('button', { class: 'ghost', onclick: closeModal }, '닫기'),
      h('button', { class: 'dark', onclick: save }, '적용')),
  );
  draw('start');
}

// 컷 메모의 시간: 렌더된 영상(원래대로)에서 그 컷이 시작하는 곳. 새로 넣은 컷이면 앞 컷이 끝나는 곳.
function cutMemoTime(c) {
  const orig = segments('orig');
  const own = orig.find((g) => g.base === c.name);
  if (own) return own.t0;
  const prev = orig.filter((g) => g.base === c.after || (c.after && g.base.startsWith(`${c.after}-`))).pop();
  return prev ? prev.t1 : memoTime();
}

function openCutMemo(c) {
  const memos = S.memos.filter((m) => m.cut === c.name);
  const ta = h('textarea', { rows: 3, placeholder: '예: 이 컷 조금 더 길게 / 여기 더 밝게 / 이 컷을 맨 앞으로' });
  async function save() {
    const text = ta.value.trim();
    if (!text) { ta.focus(); return; }
    try {
      const fb = await api(`/api/feedback?video=${encodeURIComponent(V().id)}`, { time: +cutMemoTime(c).toFixed(2), text, cut: c.name });
      S.memos = fb.items;
      closeModal();
      renderTabs();
      renderTimeline();
      toast(`${c.name}에 메모를 남겼어요`);
    } catch (err) {
      toast(`메모를 저장하지 못했어요: ${err.message}`);
    }
  }
  ta.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); save(); } });
  openModal(
    h('h2', {}, `${c.name} 컷에 메모`),
    h('p', { class: 'hint' }, `원본 ${c.clip} ${c.start.toFixed(1)}~${(c.start + c.dur).toFixed(1)}초. 메모에 컷 이름이 함께 저장돼서, 다른 컷을 빼거나 옮겨도 Claude가 이 컷을 찾아 고쳐요.`),
    h('div', { class: 'memo-note' }, h('b', {}, '메모는 Claude에게 보내는 부탁이에요. '), '바로 바뀌지 않고, [다시 렌더 → 요청 남기기] 뒤 "스튜디오 반영해줘"라고 하면 새 버전에 반영돼요. ',
      '길이·순서·빼기·자막처럼 직접 할 수 있는 건 ', h('button', { class: 'ghost tiny', onclick: () => { closeModal(); openTrim(c); } }, '✂ 길이'), ' ↑↓ 처럼 바로 고치면 [고친 대로]에서 바로 보여요.'),
    memos.length ? h('ul', { class: 'cut-memos' }, memos.map((m) => h('li', { class: m.done ? 'done' : '' }, m.text, h('small', {}, m.done ? ` · ${m.doneIn || '새 버전'}에 반영됨` : ' · 아직 반영 전')))) : null,
    ta,
    h('div', { class: 'foot' }, h('button', { class: 'ghost', onclick: closeModal }, '닫기'), h('button', { class: 'dark', onclick: save }, '메모 남기기')),
  );
  setTimeout(() => ta.focus(), 0);
}

// ---------- 대본 ----------

// 낱말 길이의 절반 넘게 컷 안에 있으면 '쓰임'으로 본다(앞뒤 여유 때문에 시작이 살짝 잘려도).
const overlapsHalf = (w, start, dur) => Math.min(w.e, start + dur) - Math.max(w.s, start) >= (w.e - w.s) / 2;
const usedIn = (w) => S.base.cuts.some((c) => c.clip === w.clip && overlapsHalf(w, c.start, c.dur));
const addedIn = (w) => E().addCuts.some((a) => a.clip === w.clip && overlapsHalf(w, a.start, a.dur));
let dragAnchor = null;

function selectRange(a, b) {
  if (a.clip !== b.clip) return;
  const words = S.words[a.clip];
  const i = words.indexOf(a);
  const j = words.indexOf(b);
  S.sel = words.slice(Math.min(i, j), Math.max(i, j) + 1).map((w) => w.id);
}

function removeSelected() {
  const used = S.sel.map(wordById).filter((w) => w && (usedIn(w) || addedIn(w)));
  if (!used.length) { toast('지금 영상에 쓰인 낱말을 골라 주세요.'); return; }
  const allDel = used.every((w) => E().removeWords.includes(w.id));
  commit((e) => {
    const ids = used.map((w) => w.id);
    e.removeWords = allDel ? e.removeWords.filter((id) => !ids.includes(id)) : [...new Set([...e.removeWords, ...ids])];
  });
  S.sel = [];
  renderTabs();
}

function nearestCutBefore(clip, srcT) {
  const cuts = S.base.cuts;
  const same = cuts.filter((c) => c.clip === clip && c.start <= srcT).sort((x, y) => y.start - x.start)[0];
  return (same || cuts[cuts.length - 1]).name;
}

function nextAddName() {
  const used = new Set([...S.base.cuts, ...E().addCuts].map((c) => c.name));
  do { S.addSeq += 1; } while (used.has(`add-${S.addSeq}`));
  return `add-${S.addSeq}`;
}

function addSelected(after) {
  const words = S.sel.map(wordById).filter(Boolean);
  const clip = words[0].clip;
  const dur = S.B.sources[clip]?.duration || Infinity;
  const ws = words[0].s;
  const we = words[words.length - 1].e;
  // 앞뒤 여유는 이미 쓰인 컷과 겹치지 않는 데까지만(겹치면 그 소리가 두 번 나온다).
  const used = [...S.base.cuts, ...E().addCuts].filter((c) => c.clip === clip);
  const lo = Math.max(0, ...used.map((c) => c.start + c.dur).filter((e) => e <= ws + 0.001));
  const hi = Math.min(dur, ...used.map((c) => c.start).filter((s) => s >= we - 0.001));
  const start = +Math.max(lo, ws - 0.1).toFixed(2);
  const end = +Math.min(hi, we + 0.15).toFixed(2);
  commit((e) => { e.addCuts = [...e.addCuts, { name: nextAddName(), clip: words[0].clip, start, dur: +(end - start).toFixed(2), after }]; });
  S.sel = [];
  toast(`컷을 넣었어요 → ${after} 뒤. "고친 대로"로 보면 들어간 모습이 보여요.`);
}

function selectionBar() {
  if (!S.sel.length) return null;
  const words = S.sel.map(wordById).filter(Boolean);
  if (!words.length) return null;
  const allUnused = words.every((w) => !usedIn(w) && !addedIn(w));
  const allDel = words.every((w) => E().removeWords.includes(w.id));
  const text = words.map((w) => w.w).join(' ');
  if (allUnused) {
    const def = nearestCutBefore(words[0].clip, words[0].s);
    const sel = h('select', {}, S.base.cuts.map((c) => h('option', { value: c.name, selected: c.name === def }, `${c.name} 뒤`)));
    return h('div', { class: 'sel-bar' }, h('span', { class: 'grow' }, `"${text.slice(0, 18)}${text.length > 18 ? '…' : ''}"`), sel,
      h('button', { class: 'primary', onclick: () => addSelected(sel.value) }, '다시 넣기'),
      h('button', { class: 'ghost small', onclick: () => { S.sel = []; renderTabs(); } }, '✕'));
  }
  return h('div', { class: 'sel-bar' }, h('span', { class: 'grow' }, `낱말 ${words.length}개 골랐어요`),
    h('button', { class: allDel ? 'ghost' : 'primary', onclick: removeSelected }, allDel ? '되살리기' : '빼기 (Delete)'),
    h('button', { class: 'ghost small', onclick: () => { S.sel = []; renderTabs(); } }, '✕'));
}

function updateSelection() {
  document.querySelectorAll('.w').forEach((el) => el.classList.toggle('sel', S.sel.includes(el.dataset.id)));
  const slot = $('sel-slot');
  if (slot) slot.replaceChildren(...[selectionBar()].filter(Boolean));
}

function wordEl(w) {
  const del = E().removeWords.includes(w.id);
  const used = usedIn(w);
  const added = addedIn(w);
  const cls = ['w', !used && !added && 'unused', added && 'added', w.filler && 'filler', w.pause && 'pause', del && 'del', S.sel.includes(w.id) && 'sel'].filter(Boolean).join(' ');
  return h('span', { class: cls, 'data-id': w.id,
    onmousedown: (ev) => { ev.preventDefault(); dragAnchor = w; S.sel = [w.id]; updateSelection(); },
    onmouseenter: () => { if (dragAnchor) { selectRange(dragAnchor, w); updateSelection(); } },
    onclick: () => { if (S.sel.length <= 1 && (used || added)) seekToWord(w); },
    ondblclick: () => { if (S.delMode === 'dbl' && (used || added)) { S.sel = [w.id]; removeSelected(); } },
  }, w.w);
}
document.addEventListener('mouseup', () => { dragAnchor = null; });

function openFillerModal() {
  const list = allWords().filter((w) => (w.filler || w.pause) && (usedIn(w) || addedIn(w)) && !E().removeWords.includes(w.id));
  if (!list.length) { toast('지울 말버릇·쉼이 없어요.'); return; }
  openModal(
    h('h2', {}, `말버릇·긴 쉼 ${list.length}곳`),
    h('p', { class: 'hint' }, '아래를 모두 빼요. 하나씩 보고 싶으면 대본에서 직접 고르세요.'),
    h('ul', {}, list.map((w) => h('li', {}, `원본 ${w.clip} ${w.s.toFixed(1)}초 · "${w.w}"`))),
    h('div', { class: 'foot' },
      h('button', { class: 'ghost', onclick: closeModal }, '취소'),
      h('button', { class: 'primary', onclick: () => { closeModal(); commit((e) => { e.removeWords = [...new Set([...e.removeWords, ...list.map((w) => w.id)])]; }); } }, '모두 빼기')),
  );
}

function renderWordsTab(el) {
  el.replaceChildren(
    h('div', { class: 'tab-head' }, h('h2', {}, '대본'), h('span', { class: 'grow' }),
      h('button', { class: 'ghost small', onclick: openFillerModal }, '말버릇·쉼 모두 빼기')),
    h('div', { class: 'legend' },
      h('span', {}, '진한 글자 = 영상에 쓰임'), h('span', { class: 'w unused' }, '흐린 글자 = 안 쓰임'),
      h('span', { class: 'w filler' }, '말버릇'), h('span', { class: 'w del' }, '뺄 낱말'), h('span', { class: 'w added' }, '다시 넣은 곳')),
    h('p', { class: 'hint' }, S.delMode === 'dbl'
      ? '한 번 누르면 이동 · 두 번 누르면 빼기 · 끌어서 여러 낱말 고르기 · 흐린 글자를 고르면 다시 넣기'
      : '눌러서 고르기(끌면 여러 개) → 위에 뜨는 버튼으로 빼기·다시 넣기'),
    h('div', { id: 'sel-slot' }, selectionBar()),
    ...clipIds().map((clip) => {
      const words = S.words[clip] || [];
      const info = S.B.sources[clip];
      return h('div', { class: 'src-block' }, h('h3', {}, `원본 ${clip} · ${info.file}`),
        words.length ? h('div', { class: 'words' }, words.map(wordEl))
          : h('p', { class: 'hint' }, info.hasAudio ? '받아쓴 말이 없어요.' : '말소리가 없어요. 원본 탭에서 구간을 골라 넣어요.'));
    }),
  );
  onTickTabs();
}

// ---------- 원본 ----------

function renderSourceTab(el) {
  const s = S.src;
  if (!s.clip || !S.B.sources[s.clip]) s.clip = clipIds()[0];
  const info = S.B.sources[s.clip];
  const dur = info.duration || 1;
  if (!s.after) s.after = S.base.cuts[S.base.cuts.length - 1].name;
  const video = info.proxy ? h('video', { id: 'src-vid', src: proxyUrl(s.clip), playsinline: true, preload: 'auto' }) : h('div', { class: 'noproxy' }, '미리보기 파일이 없어요');
  const range = h('input', { type: 'range', class: 'range', id: 'src-range', min: 0, max: dur, step: 0.1, value: 0,
    oninput: (ev) => { if (video.tagName === 'VIDEO') video.currentTime = +ev.target.value; } });
  const timeEl = h('span', { class: 'time' }, `0:00.0 / ${fmt(dur)}`);
  const playBtn = h('button', { class: 'ghost', onclick: () => { if (video.tagName !== 'VIDEO') return; if (video.paused) video.play().catch(() => {}); else video.pause(); } }, '▶');
  if (video.tagName === 'VIDEO') {
    video.addEventListener('timeupdate', () => {
      if (document.activeElement !== range) range.value = video.currentTime;
      timeEl.textContent = `${fmt(video.currentTime)} / ${fmt(dur)}`;
    });
    video.addEventListener('play', () => { playBtn.textContent = '❚❚'; });
    video.addEventListener('pause', () => { playBtn.textContent = '▶'; });
  }
  const now = () => (video.tagName === 'VIDEO' ? +video.currentTime.toFixed(1) : +range.value);
  const used = S.base.cuts.filter((c) => c.clip === s.clip);
  const ok = s.in != null && s.out != null && s.out - s.in >= MIN_PIECE;
  el.replaceChildren(
    h('div', { class: 'tab-head' }, h('h2', {}, '원본'),
      h('select', { onchange: (ev) => { S.src = { ...s, clip: ev.target.value, in: null, out: null }; renderTabs(); } },
        clipIds().map((c) => h('option', { value: c, selected: c === s.clip }, `${c} · ${S.B.sources[c].file}`)))),
    h('p', { class: 'hint' }, '빠진 장면을 찾아 [시작]·[끝]을 찍고 넣을 자리를 고르세요.'),
    h('div', { class: 'src-player' }, video),
    h('div', { class: 'src-row' }, playBtn, timeEl),
    range,
    h('div', { class: 'hint' }, '아래 막대: 파랑 = 지금 영상에 쓰인 곳, 하늘색 = 고른 구간'),
    h('div', { class: 'tl-track', style: { height: '10px', margin: '2px 0 6px' } },
      used.map((c) => h('div', { class: 'tl-block', style: { left: `${(c.start / dur) * 100}%`, width: `${(c.dur / dur) * 100}%`, lineHeight: '10px' } })),
      ok ? h('div', { class: 'tl-block added', style: { left: `${(s.in / dur) * 100}%`, width: `${((s.out - s.in) / dur) * 100}%` } }) : null),
    h('div', { class: 'src-row' },
      h('button', { class: 'ghost', onclick: () => { s.in = now(); if (s.out != null && s.out <= s.in) s.out = null; renderTabs(); } }, '[ 시작'),
      h('button', { class: 'ghost', onclick: () => { s.out = now(); if (s.in != null && s.out <= s.in) s.in = null; renderTabs(); } }, '끝 ]'),
      h('span', { class: 'mark-range' }, s.in != null || s.out != null ? `${s.in ?? '?'}초 ~ ${s.out ?? '?'}초` : '구간을 찍어 주세요')),
    h('div', { class: 'src-row' },
      h('select', { onchange: (ev) => { s.after = ev.target.value; } }, S.base.cuts.map((c) => h('option', { value: c.name, selected: c.name === s.after }, `${c.name} 뒤에`))),
      h('button', { class: 'primary', disabled: !ok, onclick: () => {
        commit((e) => { e.addCuts = [...e.addCuts, { name: nextAddName(), clip: s.clip, start: s.in, dur: +(s.out - s.in).toFixed(2), after: s.after }]; });
        toast(`${s.after} 뒤에 넣었어요. "고친 대로"로 확인해 보세요.`);
        S.src = { ...s, in: null, out: null };
        renderTabs();
      } }, '이 구간 넣기')),
  );
}

// ---------- 자막·훅 ----------

function posSeg(value, onPick, withDefault) {
  const opts = [...(withDefault ? [['', '기본']] : []), ['top', '위'], ['middle', '가운데'], ['bottom', '아래']];
  return h('div', { class: `seg ${withDefault ? 'mini' : ''}` }, opts.map(([v, label]) =>
    h('button', { class: (value || '') === v ? 'on' : '', 'data-v': v, onclick: (ev) => { ev.stopPropagation(); onPick(v || null); } }, label)));
}

function capTime(c) {
  const t = capStart(c);
  return t == null ? '빠짐' : fmt(t);
}

const hookOptions = () => (S.hooks && Array.isArray(S.hooks.suggestions) ? S.hooks.suggestions.filter((o) => o && typeof o.text === 'string') : []);

const sameText = (a, b) => String(a).replace(/\s+/g, ' ').trim() === String(b).replace(/\s+/g, ' ').trim();

function setHook(patch) {
  const cur = E().hook;
  const next = { ...cur, ...patch };
  if (next.text === cur.text && next.until === cur.until) return;
  commit((e) => { e.hook = next; });
  if (S.mode !== 'edit') setMode('edit');
  seek(0);
}

function openMoreHooks() {
  openModal(
    h('h2', {}, '후킹 문구 다른 안 받기'),
    h('p', {}, 'Claude에게 아래 문장을 보내면, 영상 내용을 보고 다른 방식의 예시 3개를 만들어 이 칸에 넣어 줘요.'),
    sayBox(SAY.hooks),
    h('p', { class: 'hint' }, '원하는 느낌을 덧붙여도 돼요. 예: "더 짧게", "질문으로", "숫자 넣어서". 새 예시는 이 영상을 다시 열면 보여요.'),
    h('div', { class: 'foot' }, h('button', { class: 'ghost', onclick: closeModal }, '닫기')),
  );
}

function hookSection() {
  const hk = E().hook;
  const opts = hookOptions();
  // 두 줄까지 쓰는 칸. 줄바꿈(Enter)은 화면에서도 그대로 줄이 나뉜다.
  const input = h('textarea', { rows: 2, class: 'hook-input', placeholder: '첫 화면에 크게 보일 문구 (Enter로 줄 나누기)',
    onchange: (ev) => {
      const v = ev.target.value.split('\n').map((s) => s.trim()).filter(Boolean).join('\n');
      if (sameText(v, hk.text)) return;
      setHook({ text: v, ko: opts.find((o) => o.text === v)?.ko ?? (P().lang === 'ko' ? v.replace(/\n/g, ' ') : '') });
    } }, hk.text);
  const until = h('select', { onchange: (ev) => setHook({ until: +ev.target.value }) },
    [1, 1.5, 2, 2.5, 3, 4].map((s) => h('option', { value: s, selected: s === hk.until }, `${s}초`)));
  return h('div', { class: 'hook-box' },
    h('div', { class: 'tab-head' }, h('h3', {}, '후킹 문구 (첫 화면)'), h('span', { class: 'grow' }),
      h('button', { class: 'ghost small', onclick: openMoreHooks }, '다른 안 더 받기')),
    h('p', { class: 'hint' }, opts.length ? 'Claude가 만든 예시예요. 누르면 "고친 대로" 첫 화면에 보여요.' : '아직 예시가 없어요. "다른 안 더 받기"로 Claude에게 받아 보세요.'),
    ...opts.map((o) => h('button', { class: `hook-opt ${hk.text === o.text ? 'on' : ''}`, onclick: () => setHook({ text: o.text, ko: o.ko || '' }) },
      (() => { const b = h('b'); setCapText(b, o.text.replace(/\n/g, ' '), 0, effStyle(E().style).title.accent); return b; })(), P().lang !== 'ko' && o.ko ? h('span', { class: 'ko' }, o.ko) : null, o.why ? h('small', {}, o.why) : null)),
    h('div', { class: 'src-row' }, h('span', { class: 'hint' }, '직접 고치기'), input,
      markButton(input, (v) => setHook({ text: v, ko: P().lang === 'ko' ? v.replace(/\n/g, ' ') : hk.ko }))),
    P().lang !== 'ko' && hk.ko ? h('span', { class: 'ko' }, hk.ko) : null,
    h('div', { class: 'src-row' }, h('span', { class: 'hint' }, '보이는 시간'), until,
      hookChanged() ? h('button', { class: 'ghost small', onclick: () => setHook(clone(S.base.hook)) }, '원래대로') : null),
  );
}

// ---------- 자막 추가: 지금 보는 시간에 새 자막 ----------

const ADD_CAP_LENGTHS = [1, 1.5, 2, 3, 4];
function openAddCaption() {
  const segs = segments('edit');
  const g = segAt(S.t, segs);
  if (!g) { toast('먼저 영상을 열어 주세요.'); return; }
  const src = srcAt(S.t, g);
  const clipEnd = g.s0 + (g.t1 - g.t0);
  const busy = captionsAt(g.clip, src);
  const usedPos = new Set(busy.map((c) => c.pos || E().subsPosition));
  let pos = ['bottom', 'top', 'middle'].find((p) => !usedPos.has(p)) || 'top';
  let dur = 1.5;
  const input = h('input', { type: 'text', placeholder: P().lang === 'ko' ? '넣을 자막' : `넣을 자막 (한국어로 쓰면 Claude가 ${P().langLabel}로 바꿔요)`, maxlength: 120 });
  const lenSel = h('select', { onchange: (ev) => { dur = +ev.target.value; } },
    ADD_CAP_LENGTHS.map((s) => h('option', { value: s, selected: s === dur }, `${s}초`)));
  const posRow = posSeg(pos, (v) => { pos = v || 'bottom'; posRow.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === pos)); }, false);
  const save = () => {
    const text = input.value.trim();
    if (!text) { toast('자막 글자를 써 주세요.'); input.focus(); return; }
    const s = +src.toFixed(3);
    const e = +Math.min(src + dur, Math.max(clipEnd, src + 0.5)).toFixed(3);
    closeModal();
    commit((ed) => {
      ed.captions.push({ id: `u-${Date.now().toString(36)}`, clip: g.clip, s, e, text, ko: P().lang === 'ko' ? text : '', pos: pos === E().subsPosition && !busy.length ? null : pos, gone: false });
    });
    toast(busy.length ? '자막을 하나 더 얹었어요. [고친 대로]에서 같이 보여요.' : '자막을 넣었어요.');
  };
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') save(); });
  openModal(
    h('h2', {}, `${fmt(S.t)}에 자막 추가`),
    h('p', { class: 'hint' }, busy.length ? `이 시간에 자막이 이미 ${busy.length}개 있어요. 겹치지 않게 다른 위치를 골라 두었어요.` : '이 장면 원본 시간에 붙어요. 컷을 옮겨도 장면을 따라가요.'),
    input,
    h('div', { class: 'src-row' }, h('span', { class: 'hint' }, '보이는 시간'), lenSel, h('span', { class: 'hint' }, '위치'), posRow),
    h('div', { class: 'foot' }, h('span', { class: 'grow' }), h('button', { class: 'ghost', onclick: closeModal }, '닫기'), h('button', { class: 'dark', onclick: save }, '넣기')),
  );
  setTimeout(() => input.focus(), 50);
}

function renderCapsTab(el) {
  const base = S.base.captions;
  const segs = segments();
  const order = (c) => capStart(c, segs) ?? Infinity;
  const caps = [...E().captions].sort((x, y) => order(x) - order(y));
  el.replaceChildren(
    hookSection(),
    h('div', { class: 'tab-head' }, h('h2', {}, '말자막'), h('span', { class: 'grow' }), h('span', { class: 'hint' }, '기본 위치'),
      posSeg(E().subsPosition, (v) => commit((e) => {
        e.subsPosition = v || 'bottom';
        // 위·가운데·아래를 다시 고르면 끌어 옮긴 높이는 지운다.
        if (e.look?.subs?.y != null) {
          delete e.look.subs.y;
          if (!Object.keys(e.look.subs).length) delete e.look.subs;
          if (!Object.keys(e.look).length) e.look = null;
        }
      }), false)),
    h('p', { class: 'hint' }, '고친 글자는 "고친 대로" 보기에서 영상 위에 보여요. 낱말을 끌어서 고르고 [강조]를 누르면 강조색(스타일 탭에서 바꿈)으로 나와요. 높이는 영상 위 자막을 끌어서 옮겨요.'),
    h('div', { class: 'src-row' }, h('button', { class: 'dark small', disabled: isReadonly(), onclick: openAddCaption }, '+ 지금 시간에 자막 추가'),
      h('span', { class: 'hint' }, '말이 없는 장면이나, 한 화면에 자막을 하나 더 얹을 때')),
    ...(caps.length ? [] : [h('p', { class: 'hint' }, '말자막이 없어요. [+ 자막 추가]로 직접 넣을 수 있어요.')]),
    ...caps.map((c, i) => {
      const b = base.find((x) => x.id === c.id);
      const changed = !b || c.gone || b.text !== c.text || (b.pos ?? null) !== (c.pos ?? null);
      const input = h('input', { type: 'text', value: c.text, disabled: c.gone,
        onfocus: () => { const t = capStart(c); if (t != null) seek(t + 0.05); },
        onchange: (ev) => { const v = ev.target.value.trim(); if (v && v !== c.text) commit((e) => { e.captions.find((x) => x.id === c.id).text = v; }); },
        onkeydown: (ev) => { if (ev.key === 'Enter') ev.target.blur(); } });
      const next = caps.slice(i + 1).find((x) => !x.gone);
      return h('div', { class: `cap-item ${changed ? 'changed' : ''} ${c.gone ? 'gone' : ''}`, 'data-id': c.id },
        h('div', { class: 'row' }, h('span', { class: 'time' }, capTime(c)), input),
        P().lang !== 'ko' && c.ko && c.ko !== c.text ? h('span', { class: 'ko' }, c.ko) : null,
        c.gone ? h('div', { class: 'tools' }, h('span', { class: 'hint' }, '앞 자막과 합쳐졌어요')) :
        h('div', { class: 'tools' },
          posSeg(c.pos, (v) => commit((e) => { e.captions.find((x) => x.id === c.id).pos = v; }), true),
          markButton(input, (v) => { if (v.replace(/\*/g, '').trim()) commit((e) => { e.captions.find((x) => x.id === c.id).text = v; }); }),
          h('span', { class: 'grow' }),
          h('button', { class: 'ghost small', disabled: !next || next.clip !== c.clip, title: next && next.clip !== c.clip ? '다른 원본 자막과는 못 합쳐요' : '',
            onclick: () => commit((e) => {
              const a = e.captions.find((x) => x.id === c.id);
              const n = e.captions.find((x) => x.id === next.id);
              a.text = `${a.text} ${n.text}`; a.e = n.e; n.gone = true;
              if (a.ko && n.ko) a.ko = `${a.ko} ${n.ko}`;
            }) }, '다음과 합치기'),
          h('button', { class: 'ghost small', onclick: () => {
            const at = input.selectionStart;
            if (!at || at >= c.text.length) { toast('나눌 곳에 커서를 두고 눌러 주세요.'); return; }
            commit((e) => {
              const idx = e.captions.findIndex((x) => x.id === c.id);
              const a = e.captions[idx];
              const mid = +(a.s + (a.e - a.s) * (at / a.text.length)).toFixed(3);
              const tail = { ...a, id: `${a.id}b${Date.now().toString(36).slice(-4)}`, s: mid, text: a.text.slice(at).trim(), ko: a.ko ? '(나눈 뒷부분)' : a.ko };
              a.text = a.text.slice(0, at).trim(); a.e = mid;
              e.captions.splice(idx + 1, 0, tail);
            });
          } }, '나누기'),
          changed && b ? h('button', { class: 'ghost small', onclick: () => commit((e) => {
            const x = e.captions.find((y) => y.id === c.id); x.text = b.text; x.pos = b.pos ?? null; x.gone = false;
          }) }, '원래대로') : null));
    }),
  );
  onTickTabs();
}

// ---------- 목소리(내레이션) ----------

const pct = (v) => `${Math.round(v * 100)}%`;
function volSlider(label, value, onDone) {
  const out = h('b', {}, pct(value));
  const input = h('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(value * 100), 'aria-label': label, disabled: isReadonly(),
    oninput: (ev) => { out.textContent = `${ev.target.value}%`; },
    onchange: (ev) => onDone(+ev.target.value / 100) });
  return [h('span', { class: 'hint' }, label), input, out];
}

function renderNarrTab(el) {
  const segs = segments();
  const placed = new Map(narrPlaced(segs).map((n) => [n.id, n.t0]));
  const lines = [...E().narr].sort((a, b) => (placed.get(a.id) ?? Infinity) - (placed.get(b.id) ?? Infinity));
  const head = [
    h('div', { class: 'tab-head' }, h('h2', {}, '목소리'), h('span', { class: 'grow' }), h('span', { class: 'hint' }, `${E().narr.filter((n) => !n.gone).length}줄`)),
    h('p', { class: 'hint' }, 'TTS나 따로 녹음한 목소리예요. 줄마다 그 장면에 붙어 있어서, 컷을 빼거나 순서를 바꾸면 같이 움직여요. "고친 대로"에서 재생하면 들려요.'),
  ];
  if (!E().narr.length) {
    el.replaceChildren(...head,
      h('p', { class: 'hint' }, '아직 목소리가 없어요. 녹음 파일을 날짜 폴더에 넣고 Claude에게 이렇게 말해 보세요.'),
      sayBox('이 녹음 파일 목소리로 넣어줘'), sayBox('이 대본으로 TTS 만들어서 넣어줘'));
    return;
  }
  el.replaceChildren(...head,
    h('div', { class: 'narr-orig' }, ...volSlider('원래 영상 소리', E().narrOrig, (v) => commit((e) => { e.narrOrig = v; }))),
    ...lines.map((n) => {
      const t0 = placed.get(n.id);
      const b = narrBase(n.id);
      const changed = !b || n.gone || b.clip !== n.clip || Math.abs(b.at - n.at) > 0.0005 || b.vol !== n.vol;
      const silent = !n.gone && t0 == null;
      const nudge = (d, label) => h('button', { class: 'ghost small', disabled: isReadonly() || n.gone || silent, onclick: () => moveNarrTo(n.id, t0 + d) }, label);
      return h('div', { class: `narr-item ${changed ? 'changed' : ''} ${n.gone ? 'gone' : ''} ${silent ? 'silent' : ''}`, 'data-id': n.id },
        h('div', { class: 'row' },
          h('span', { class: 'time' }, n.gone ? '뺌' : silent ? '빠짐' : fmt(t0)),
          h('span', { class: 'txt', title: n.text || '' }, n.text || '목소리'),
          b?.isNew ? h('span', { class: 'badge' }, '새로') : null,
          h('span', { class: 'hint' }, `${n.dur.toFixed(1)}초`)),
        silent ? h('p', { class: 'hint' }, '이 줄이 붙어 있던 장면을 빼서 안 들려요. 넣을 자리로 영상을 옮기고 [지금 위치로]를 누르세요.') : null,
        h('div', { class: 'tools' },
          h('button', { class: 'ghost small', disabled: n.gone || silent, onclick: () => { seek(t0); setPlaying(true); } }, '▶ 듣기'),
          nudge(-0.5, '−0.5'), nudge(-0.1, '−0.1'), nudge(0.1, '+0.1'), nudge(0.5, '+0.5'),
          h('button', { class: 'ghost small', disabled: isReadonly() || n.gone, title: '지금 재생 위치에서 시작', onclick: () => {
            if (S.mode !== 'edit') { toast('"고친 대로" 보기에서 자리를 골라 주세요.'); return; }
            moveNarrTo(n.id, S.t);
          } }, '지금 위치로'),
          h('span', { class: 'grow' }),
          ...volSlider('크기', n.vol, (v) => commit((e) => { e.narr.find((x) => x.id === n.id).vol = v; })),
          h('button', { class: 'ghost small', disabled: isReadonly(), onclick: () => commit((e) => { const x = e.narr.find((y) => y.id === n.id); x.gone = !x.gone; }) }, n.gone ? '되살리기' : '빼기'),
          changed && b && !n.gone ? h('button', { class: 'ghost small', onclick: () => commit((e) => { Object.assign(e.narr.find((x) => x.id === n.id), { clip: b.clip, at: b.at, vol: b.vol, gone: false }); }) }, '원래대로') : null));
    }));
  onTickTabs();
}

// ---------- 스타일 ----------

function stylePreview(st) {
  const cap = h('div', { class: 'cap' });
  setCapText(cap, P().lang === 'zh' ? '今天选的防晒' : P().lang === 'en' ? 'My pick today' : '오늘 고른 선크림');
  capStyle(cap, st.id, 'bottom', 1.6, false);
  return h('div', { class: 'pv' }, cap);
}

function renderStyleTab(el) {
  el.replaceChildren(
    h('div', { class: 'tab-head' }, h('h2', {}, '스타일'), h('span', { class: 'hint' }, `지금: ${styleById(E().style).name}`)),
    h('p', { class: 'hint' }, '고르면 다음 렌더에 적용돼요. 자막 글자·위치 고친 것은 그대로 남아요.'),
    h('div', { class: 'style-grid' },
      ...S.styles.filter((st) => !st.broken).map((st) => h('button', { class: `style-card ${E().style === st.id ? 'on' : ''}`,
        onclick: () => { if (E().style !== st.id) commit((e) => { e.style = st.id; }); } },
        stylePreview(st), h('b', {}, st.name), h('small', {}, st.desc))),
      h('button', { class: 'style-card new-style', onclick: openRefModal }, '+ 레퍼런스로 새 스타일')),
    lookPanel(),
  );
}

// 고른 글자를 *…* 로 감싸 강조(이미 감싼 것을 고르면 풀기). 바뀐 글자를 돌려준다.
function toggleMark(field) {
  const { value, selectionStart: a, selectionEnd: b } = field;
  if (a == null || a === b) { toast('강조할 낱말을 끌어서 고른 다음 눌러 주세요.'); return null; }
  const sel = value.slice(a, b);
  const wrapped = value[a - 1] === '*' && value[b] === '*';
  if (wrapped) return value.slice(0, a - 1) + sel + value.slice(b + 1);
  if (/^\*.*\*$/.test(sel)) return value.slice(0, a) + sel.slice(1, -1) + value.slice(b);
  return `${value.slice(0, a)}*${sel.replace(/\*/g, '')}*${value.slice(b)}`;
}

const markButton = (field, onText) => h('button', { class: 'ghost small mark-btn', title: '고른 낱말을 강조색으로 (*낱말*)',
  onmousedown: (ev) => ev.preventDefault(),
  onclick: () => { const v = toggleMark(field); if (v != null) onText(v); } }, h('em', { class: 'hl-dot' }, '강'), '조');

// ---------- 글자 모양: 글꼴·크기·색·외곽선·상자 ----------

const SWATCHES = ['#FFFFFF', '#000000', '#FFE600', '#FFF4A3', '#FF5A5F', '#FF8FB1', '#7CC8FF', '#3DDC84'];
const LOOK_PARTS = { subs: '자막', title: '후킹 문구' };

// 슬라이더를 끄는 동안은 되돌리기 한 번으로 묶는다(끄기 시작할 때 한 번만 저장).
function setLook(part, patch, live = false) {
  if (isReadonly()) { commit(() => {}); return; }
  if (!S.lookLive) S.undo.push(JSON.stringify(E()));
  S.lookLive = live;
  S.redo = [];
  const lk = clone(E().look || {});
  const next = { ...(lk[part] || {}), ...patch };
  Object.keys(next).forEach((k) => { if (next[k] == null) delete next[k]; });
  lk[part] = next;
  if (!Object.keys(lk[part]).length) delete lk[part];
  E().look = Object.keys(lk).length ? lk : null;
  scheduleSave();
  renderPlayer();
  renderTopbar();
  if (!live) {
    document.activeElement?.blur?.();
    renderTabs();
  }
}

function swatchRow(current, onPick) {
  const picker = h('input', { type: 'color', value: current || '#ffffff', title: '다른 색', 'aria-label': '다른 색 고르기', onchange: (ev) => onPick(ev.target.value.toUpperCase()) });
  return h('div', { class: 'swatches' },
    ...SWATCHES.map((c) => h('button', { class: `sw-dot ${current === c ? 'on' : ''}`, title: c, 'aria-label': c, style: { background: c }, onclick: () => onPick(c) })),
    picker);
}

function lookSlider(label, value, [lo, hi], onLive) {
  const out = h('b', {}, String(value));
  const input = h('input', { type: 'range', min: lo, max: hi, step: 1, value, 'aria-label': label,
    oninput: (ev) => { out.textContent = ev.target.value; onLive(+ev.target.value, true); },
    onchange: (ev) => { onLive(+ev.target.value, false); } });
  return h('label', { class: 'look-row' }, h('span', {}, label), input, out);
}

const FONT_VIEWS = { ko: '한국어', en: 'English', zh: '中文' };
const FONT_SAMPLE = { ko: '오늘 고른 Aa', en: 'My pick today', zh: '今天选的防晒' };
const LANG_ONLY = (f) => `${f.langs.filter((l) => l !== 'en').map((l) => FONT_VIEWS[l]).join('·') || 'English'} 전용`;

async function fetchFonts() {
  S.fetchingFonts = true;
  renderTabs();
  try {
    const res = await fetch('/api/fonts/fetch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok) throw new Error(body.error || '글꼴을 받지 못했어요.');
    S.fonts = body.data.fonts;
    loadFontFaces();
    const left = S.fonts.filter((f) => !f.have && !f.custom).length;
    toast(left ? `${left}개는 못 받았어요. 인터넷 연결을 확인해 주세요.` : '글꼴을 모두 받았어요.');
  } catch (err) {
    toast(err.message);
  } finally {
    S.fetchingFonts = false;
    renderTabs();
  }
}

async function uploadFont(file, part) {
  if (!file) return;
  if (!/\.(ttf|otf)$/i.test(file.name)) { toast('.ttf 또는 .otf 파일만 넣을 수 있어요.'); return; }
  toast('글꼴을 넣는 중…');
  try {
    const res = await fetch(`/api/fonts?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok) throw new Error(body.error || '글꼴을 넣지 못했어요.');
    S.fonts = body.data.fonts;
    loadFontFaces();
    const f = body.data.font;
    if (f.langs.includes(P().lang)) { setLook(part, { font: f.id }); toast(`${f.family} 글꼴을 넣고 골랐어요.`); } else {
      S.fontView = f.langs.find((l) => l !== 'en') || 'en';
      renderTabs();
      toast(`${f.family}를 넣었어요. ${P().langLabel} 글자가 없어서 이 영상엔 못 써요.`);
    }
  } catch (err) {
    toast(err.message);
  }
}

function lookPanel() {
  const part = S.lookPart;
  const st = effStyle(E().style)[part];
  const lang = P().lang;
  const view = S.fontView || lang;
  const fonts = S.fonts.filter((f) => f.langs.includes(view));
  const lim = Look.LIMITS;
  const changed = !!E().look;
  return h('section', { class: 'look-panel' },
    h('div', { class: 'tab-head' }, h('h2', {}, '글자 모양'),
      h('div', { class: 'seg mini' }, ...Object.entries(LOOK_PARTS).map(([k, label]) =>
        h('button', { class: part === k ? 'on' : '', onclick: () => { S.lookPart = k; renderTabs(); } }, label)))),
    h('p', { class: 'hint' }, `고른 스타일 위에 덮어써요. [고친 대로]에서 바로 보이고, 다시 렌더하면 영상에 들어가요.${part === 'title' ? ' 후킹 문구는 첫 화면에 보일 때만 미리보기에 나와요.' : ''}`),
    h('div', { class: 'tab-head' }, h('h3', { class: 'look-h' }, '글꼴'), h('span', { class: 'grow' }),
      h('div', { class: 'seg mini' }, ...Object.entries(FONT_VIEWS).map(([k, label]) =>
        h('button', { class: view === k ? 'on' : '', onclick: () => { S.fontView = k; renderTabs(); } }, label)))),
    view !== lang ? h('p', { class: 'hint' }, `${FONT_VIEWS[view]} 글꼴 구경 중이에요. 이 영상(${P().langLabel} 자막)에 없는 글자는 기본 글꼴로 나와서, ${P().langLabel} 글자가 있는 글꼴만 고를 수 있어요.`) : null,
    h('div', { class: 'font-list' }, ...fonts.map((f) => {
      const usable = f.langs.includes(lang);
      return h('button', { class: `font-opt ${st.font === f.id || (!st.font && f.family === P().font) ? 'on' : ''} ${usable ? '' : 'off'}`, disabled: !usable,
        title: usable ? '' : `${P().langLabel} 글자가 없는 글꼴이에요`,
        onclick: () => setLook(part, { font: f.family === P().font ? null : f.id }) },
        h('span', { class: `font-sample ${f.have ? '' : 'pending'}`, style: { fontFamily: fontCss(f.id, true) } }, FONT_SAMPLE[view]),
        h('small', {}, f.label, f.have ? '' : ' · 렌더할 때 받아요', usable ? '' : ` · ${LANG_ONLY(f)}`));
    }),
      h('label', { class: 'font-opt add-font', title: '.ttf 또는 .otf 파일' }, h('span', { class: 'font-sample' }, '+'), h('small', {}, '내 글꼴 넣기 (.ttf·.otf)'),
        h('input', { type: 'file', accept: '.ttf,.otf', hidden: true, onchange: (ev) => uploadFont(ev.target.files[0], part) }))),
    S.fonts.some((f) => !f.have && !f.custom) ? h('div', { class: 'src-row' },
      h('span', { class: 'hint grow' }, '흐린 견본은 아직 안 받은 글꼴이에요(렌더할 때 자동으로 받아요).'),
      h('button', { class: 'ghost small', disabled: !!S.fetchingFonts, onclick: fetchFonts }, S.fetchingFonts ? '받는 중…' : '글꼴 미리 받기')) : null,
    h('p', { class: 'hint' }, '내 글꼴은 이 컴퓨터의 작업 폴더에만 복사돼요. 글꼴마다 사용 허락이 달라요: 영상에 써도 되는(상업용 가능) 글꼴인지 확인해 주세요.'),
    lookSlider('크기', st.size || 60, lim[part].size, (v, live) => setLook(part, { size: v }, live)),
    h('h3', { class: 'look-h' }, '글자 색'),
    swatchRow(st.color, (c) => setLook(part, { color: c })),
    h('h3', { class: 'look-h' }, '강조색 ', h('span', { class: 'hint' }, '— 자막·훅 탭에서 [강조]한 낱말')),
    swatchRow(st.accent, (c) => setLook(part, { accent: c })),
    h('h3', { class: 'look-h' }, '높이'),
    h('div', { class: 'src-row' }, h('span', { class: 'hint grow' }, st.y != null ? `화면 위에서 ${Math.round(clampY(st.y) * 100)}% — [고친 대로]에서 영상 위 글자를 끌어 옮겨요` : '[고친 대로]에서 영상 위 글자를 위아래로 끌어 옮겨요'),
      st.y != null && E().look?.[part]?.y != null ? h('button', { class: 'ghost small', onclick: () => setLook(part, { y: null }) }, '원래 높이') : null),
    h('h3', { class: 'look-h' }, '자막 상자'),
    h('div', { class: 'src-row' },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!st.box, onchange: (ev) => setLook(part, { box: ev.target.checked }) }), ' 글자 뒤에 색 상자'),
      h('span', { class: 'hint' }, '켜면 외곽선 대신 상자가 생겨요')),
    st.box ? swatchRow(st.boxColor, (c) => setLook(part, { boxColor: c })) : null,
    st.box ? null : h('h3', { class: 'look-h' }, '외곽선'),
    st.box ? null : lookSlider('굵기', st.stroke?.width ?? 0, lim.strokeWidth, (v, live) => setLook(part, { strokeWidth: v }, live)),
    st.box ? null : swatchRow(st.stroke?.color, (c) => setLook(part, { strokeColor: c })),
    st.box ? null : lookSlider('그림자', st.shadow ?? 0, lim.shadow, (v, live) => setLook(part, { shadow: v }, live)),
    h('div', { class: 'src-row look-foot' },
      h('button', { class: 'ghost small', disabled: !changed, onclick: () => commit((e) => { e.look = null; }) }, '스타일대로 되돌리기'),
      h('span', { class: 'grow' }),
      h('button', { class: 'dark', disabled: !changed, onclick: openSaveStyleModal }, '내 스타일로 저장')),
  );
}

function openSaveStyleModal() {
  const input = h('input', { type: 'text', maxlength: 30, placeholder: '예: 노랑 상자 자막', 'aria-label': '스타일 이름' });
  async function save() {
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    try {
      const res = await api('/api/styles', { name, base: E().style, look: E().look });
      S.styles = res.styles;
      closeModal();
      commit((e) => { e.style = res.id; e.look = null; });
      toast(`"${name}" 스타일로 저장했어요. 다른 영상에서도 고를 수 있어요.`);
    } catch (err) {
      toast(`저장하지 못했어요: ${err.message}`);
    }
  }
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); save(); } });
  openModal(
    h('h2', {}, '내 스타일로 저장'),
    h('p', { class: 'hint' }, `지금 스타일(${styleById(E().style).name})에 고친 글자 모양을 더해 새 스타일로 저장해요. 작업 폴더 styles 폴더에 들어가고, 다음 영상부터 스타일 목록에서 바로 고를 수 있어요.`),
    input,
    h('div', { class: 'foot' }, h('button', { class: 'ghost', onclick: closeModal }, '닫기'), h('button', { class: 'dark', onclick: save }, '저장')),
  );
  setTimeout(() => input.focus(), 0);
}

function openRefModal() {
  openModal(
    h('h2', {}, '레퍼런스로 새 스타일 만들기'),
    h('ol', {},
      h('li', {}, 'Claude Code 창에 레퍼런스 영상 파일을 끌어다 놓아요(캡처 사진을 붙여 넣어도 돼요)'),
      h('li', {}, '같은 메시지에 아래 문장을 같이 보내요. 파일은 Claude가 작업 폴더에 복사해 둬요'),
      h('li', {}, 'Claude가 자막·제목·컷 리듬을 표로 보여 주면 확인해요'),
      h('li', {}, '내 영상으로 만든 미리보기를 보고 이름을 붙여 저장해요. 저장하면 여기 목록에 떠요')),
    sayBox(SAY.style),
    h('p', { class: 'hint' }, '인스타·틱톡 링크만으로는 안 돼요. 영상을 저장하거나 화면 녹화한 파일을 넣어 주세요. 글꼴·크기·색만 바꾸고 싶으면 아래 "글자 모양"에서 바로 고쳐도 돼요.'),
    h('p', { class: 'hint' }, '레퍼런스는 구조와 모양만 본떠요. 레퍼런스 영상·캡처·문구는 스타일에 들어가지 않고 내 컴퓨터에만 남아요.'),
    h('div', { class: 'foot' }, h('button', { class: 'ghost', onclick: closeModal }, '닫기')),
  );
}

// ---------- 메모 ----------

// 메모 시간은 렌더된 영상(원래대로) 기준으로 남긴다.
function memoTime() {
  if (!S.base || S.mode === 'orig') return S.t;
  const g = segAt(S.t);
  const t = g ? timeOf(g.clip, srcAt(S.t, g), segments('orig')) : null;
  return t == null ? S.t : t;
}

function renderMemoTab(el) {
  const ta = h('textarea', { rows: 3, placeholder: '고칠 곳을 적어 주세요. 쓰기 시작하면 영상이 멈춰요. (Enter 저장)',
    oninput: () => { if (S.playing) setPlaying(false); },
    onkeydown: (ev) => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); save(); } } });
  async function save() {
    const text = ta.value.trim();
    if (!text) return;
    try {
      const fb = await api(`/api/feedback?video=${encodeURIComponent(V().id)}`, { time: +memoTime().toFixed(2), text });
      S.memos = fb.items;
      ta.value = '';
      ta.blur();
      renderTabs();
      renderTimeline();
    } catch (err) {
      toast(`메모를 저장하지 못했어요: ${err.message}`);
    }
  }
  const memos = [...S.memos].sort((a, b) => a.time - b.time);
  el.replaceChildren(
    h('div', { class: 'tab-head' }, h('h2', {}, '메모'), h('span', { class: 'hint' }, `안 끝난 메모 ${memos.filter((m) => !m.done).length}개`)),
    h('div', { class: 'memo-form' }, ta,
      h('div', { class: 'src-row' }, h('span', { class: 'hint grow' }, '말로 설명할 고침("더 밝게", "더 길게")은 메모로. 다시 렌더할 때 Claude가 함께 반영해요.'),
        h('button', { class: 'primary', id: 'memo-at', onclick: save }, `${fmt(memoTime(), false)}에 메모`))),
    ...memos.map((m) => h('div', { class: `memo-item ${m.done ? 'done' : ''}`, onclick: () => { if (S.mode !== 'orig' && S.base) setMode('orig'); seek(m.time); } },
      h('span', { class: 'mk' }, m.done ? '✓' : ''), h('span', { class: 'time' }, fmt(m.time, false)),
      h('span', { class: 'tx' }, m.cut ? h('span', { class: 'badge cutname' }, m.cut) : null, m.text),
      m.done ? h('small', {}, `${m.doneIn || '새 버전'}에 반영됨`) : null)),
    ...(memos.length ? [] : [h('p', { class: 'hint' }, '아직 메모가 없어요.')]),
  );
}
