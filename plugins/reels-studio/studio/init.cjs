'use strict';
// 첫 project 만들기: 받아쓴 낱말에서 말이 있는 구간으로 컷을, 낱말 묶음으로 말자막을 만든다.
// 플랫폼마다 <날짜>/work/<플랫폼>_v1.json. 자막 text는 처음엔 한국어(ko)와 같고,
// 중국어·영어 플랫폼이면 needsTranslation: true — Claude가 text를 번역해 채운다.
// 실행: node init.cjs <작업 폴더> <날짜 폴더> --platform xhs [--platform tiktok] [--style basic]
const fs = require('node:fs');
const path = require('node:path');
const C = require('./lib/common.cjs');

const GAP_SPLIT = 0.6; // 이보다 긴 쉼에서 컷을 나눔
const PAD_BEFORE = 0.15;
const PAD_AFTER = 0.25;
const CAP_GAP = 0.4; // 이보다 긴 쉼에서 자막을 나눔
const CAP_MAX_CHARS = 16;
const SILENT_MAX = 8; // 말소리 없는 원본은 앞에서 이만큼만
const FORMAT = 'reels-studio/1';

const round = (x) => Math.round(x * 1000) / 1000;

// 말 덩이 → 컷 구간
function speechCuts(clip, words, duration) {
  const groups = [];
  for (const w of words) {
    const g = groups[groups.length - 1];
    if (g && w.s - g.e <= GAP_SPLIT) g.e = w.e;
    else groups.push({ s: w.s, e: w.e });
  }
  const padded = groups.map((g) => ({ s: Math.max(0, g.s - PAD_BEFORE), e: Math.min(duration || g.e + PAD_AFTER, g.e + PAD_AFTER) }));
  const merged = [];
  for (const g of padded) {
    const last = merged[merged.length - 1];
    if (last && g.s <= last.e) last.e = g.e;
    else merged.push({ ...g });
  }
  return merged.map((g, i) => ({ name: `${clip}${i + 1}`, clip, start: round(g.s), dur: round(g.e - g.s) }));
}

const endsSentence = (w) => /[.?!。？！~]$/.test(w);

const SHORT_CAP = 0.7; // 이보다 짧게 스치는 자막은
const SHORT_JOIN_GAP = 2.5; // 이만큼 안에 오는 다음 자막과 합친다(쉼은 컷에서 빠지므로 화면에선 붙어 보임)

function mergeShort(groups) {
  const out = [];
  for (const g of groups) {
    const last = out[out.length - 1];
    const fits = last && (last.text + g.text).replace(/\s/g, '').length <= CAP_MAX_CHARS;
    if (last && fits && last.e - last.s < SHORT_CAP && !endsSentence(last.text) && g.s - last.e < SHORT_JOIN_GAP) {
      out[out.length - 1] = { ...last, e: g.e, text: `${last.text} ${g.text}` };
    } else out.push(g);
  }
  return out;
}

// 낱말 → 말자막 덩이(원본 시간)
function captionGroups(clip, words, startSeq = 0) {
  const out = [];
  let cur = null;
  for (const w of words) {
    const tooLong = cur && (cur.text + w.w).replace(/\s/g, '').length > CAP_MAX_CHARS;
    if (!cur || w.s - cur.e > CAP_GAP || tooLong) {
      if (cur) out.push(cur);
      cur = { clip, s: w.s, e: w.e, text: w.w };
    } else {
      cur.e = w.e;
      cur.text = `${cur.text} ${w.w}`;
    }
    if (endsSentence(w.w)) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return mergeShort(out).map((c, i) => {
    const text = c.text.replace(/\s+/g, ' ').trim();
    return { id: `s${startSeq + i + 1}`, clip, s: round(c.s), e: round(c.e), text, ko: text, pos: null };
  });
}

function buildProject({ date, platform, style, sources, wordsByClip }) {
  const plat = C.loadPlatform(platform);
  const cuts = [];
  const items = [];
  for (const [clip, info] of Object.entries(sources)) {
    const words = wordsByClip[clip] || [];
    if (words.length) {
      cuts.push(...speechCuts(clip, words, info.duration));
      items.push(...captionGroups(clip, words, items.length));
    } else {
      cuts.push({ name: `${clip}1`, clip, start: 0, dur: round(Math.min(info.duration, SILENT_MAX)) });
    }
  }
  return {
    format: FORMAT,
    name: `${platform}_v1`,
    date,
    platform,
    lang: plat.lang,
    style,
    sources: Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, v.file])),
    cuts,
    subs: { position: 'bottom', items },
    hook: { text: '', ko: '', until: 2 },
    needsTranslation: plat.lang !== 'ko' && items.length > 0,
  };
}

function init(root, date, platforms, { style = 'basic', force = false } = {}) {
  const datePath = C.dateDirPath(root, date);
  const work = path.join(datePath, C.WORK_DIR);
  const src = C.readJsonIf(path.join(work, 'sources.json'));
  if (!src) throw new C.StudioError('먼저 prepare.cjs로 원본 정리·받아쓰기를 해 주세요.');
  C.loadStyle(root, style);
  const wordsByClip = {};
  for (const clip of Object.keys(src.clips)) {
    wordsByClip[clip] = C.readJsonIf(path.join(work, 'words', `${clip}.json`), []);
  }
  return platforms.map((platform) => {
    const project = buildProject({ date: C.nfc(date), platform, style, sources: src.clips, wordsByClip });
    const out = path.join(work, `${project.name}.json`);
    if (fs.existsSync(out) && !force) throw new C.StudioError(`이미 있어요: ${path.relative(root, out)} (덮어쓰려면 --force)`);
    C.writeJsonAtomic(out, project);
    return { file: out, cuts: project.cuts.length, captions: project.subs.items.length, needsTranslation: project.needsTranslation };
  });
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const pos = [];
  const platforms = [];
  let style = 'basic';
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--platform') platforms.push(args[++i]);
    else if (args[i] === '--style') style = args[++i];
    else if (!args[i].startsWith('--')) pos.push(args[i]);
  }
  try {
    if (pos.length < 2 || !platforms.length) throw new C.StudioError('사용법: node init.cjs <작업 폴더> <날짜 폴더> --platform xhs [--platform tiktok]');
    const res = init(path.resolve(pos[0]), pos[1], platforms, { style, force: args.includes('--force') });
    console.log(JSON.stringify({ ok: true, made: res }, null, 1));
  } catch (err) {
    console.error(err instanceof C.StudioError ? err.message : err);
    process.exit(1);
  }
}

module.exports = { init, buildProject, speechCuts, captionGroups, FORMAT };
