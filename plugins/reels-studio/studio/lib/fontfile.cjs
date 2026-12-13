'use strict';
// 사용자가 준 글꼴 파일(.ttf/.otf): 글꼴 이름과 어떤 글자(한글·한자·영문)가 있는지 읽고,
// 작업 폴더 fonts/에 복사해 fonts/my-fonts.json 목록에 더한다. 글꼴은 작업 폴더 밖으로 나가지 않는다.
const fs = require('node:fs');
const path = require('node:path');
const { StudioError } = require('./common.cjs');

const REGISTRY = 'my-fonts.json';
const MAX_FONT_BYTES = 60 * 1024 * 1024;
const MAX_MY_FONTS = 40;
const PROBE = { ko: 0xac00, zh: 0x4e2d, en: 0x0061 };

function tables(buf) {
  const tag = buf.toString('latin1', 0, 4);
  const ok = tag === 'OTTO' || tag === 'true' || buf.readUInt32BE(0) === 0x00010000;
  if (!ok) throw new StudioError(tag === 'ttcf' ? '여러 글꼴이 묶인 .ttc 파일은 못 써요. 한 글꼴짜리 .ttf/.otf를 주세요.' : '글꼴 파일(.ttf/.otf)이 아니에요.');
  const n = buf.readUInt16BE(4);
  const out = {};
  for (let i = 0; i < n; i += 1) {
    const at = 12 + i * 16;
    out[buf.toString('latin1', at, at + 4)] = { offset: buf.readUInt32BE(at + 8), length: buf.readUInt32BE(at + 12) };
  }
  return out;
}

// name 표에서 글꼴 이름(1번, 윈도 영어 이름 우선).
function familyName(buf, t) {
  if (!t.name) return null;
  const base = t.name.offset;
  const count = buf.readUInt16BE(base + 2);
  const strings = base + buf.readUInt16BE(base + 4);
  const found = [];
  for (let i = 0; i < count; i += 1) {
    const r = base + 6 + i * 12;
    const [platform, , lang, nameId, len, off] = [0, 2, 4, 6, 8, 10].map((k) => buf.readUInt16BE(r + k));
    if (nameId !== 1) continue;
    const raw = buf.subarray(strings + off, strings + off + len);
    let text;
    if (platform === 3 || platform === 0) {
      const sw = Buffer.from(raw);
      sw.swap16();
      text = sw.toString('utf16le');
    } else text = raw.toString('latin1');
    found.push({ text: text.trim(), score: (platform === 3 ? 2 : 0) + (lang === 0x409 ? 1 : 0) });
  }
  found.sort((a, b) => b.score - a.score);
  return found[0]?.text || null;
}

// cmap(형식 4·12)에 그 글자가 있는지.
function hasChar(buf, t, code) {
  if (!t.cmap) return false;
  const base = t.cmap.offset;
  const n = buf.readUInt16BE(base + 2);
  for (let i = 0; i < n; i += 1) {
    const sub = base + buf.readUInt32BE(base + 4 + i * 8 + 4);
    const format = buf.readUInt16BE(sub);
    if (format === 12) {
      const groups = buf.readUInt32BE(sub + 12);
      for (let g = 0; g < groups; g += 1) {
        const at = sub + 16 + g * 12;
        if (code >= buf.readUInt32BE(at) && code <= buf.readUInt32BE(at + 4)) return true;
      }
    } else if (format === 4 && code <= 0xffff) {
      const segX2 = buf.readUInt16BE(sub + 6);
      for (let s = 0; s < segX2; s += 2) {
        const end = buf.readUInt16BE(sub + 14 + s);
        const start = buf.readUInt16BE(sub + 16 + segX2 + s);
        if (code >= start && code <= end && end !== 0xffff) return true;
      }
    }
  }
  return false;
}

function readFontInfo(file) {
  const buf = fs.readFileSync(file);
  if (buf.length > MAX_FONT_BYTES) throw new StudioError('글꼴 파일이 너무 커요(60MB까지).');
  const t = tables(buf);
  const family = familyName(buf, t);
  if (!family) throw new StudioError('글꼴 이름을 읽지 못했어요.');
  const langs = Object.entries(PROBE).filter(([, code]) => hasChar(buf, t, code)).map(([lang]) => lang);
  return { family, langs };
}

function readCustomFonts(root) {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(root, 'fonts', REGISTRY), 'utf8'));
    return Array.isArray(list) ? list.filter((f) => f && /^my-[a-z0-9-]{1,40}$/.test(f.id) && typeof f.file === 'string' && !/[\\/]/.test(f.file)) : [];
  } catch {
    return [];
  }
}

const slug = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);

// 글꼴 파일을 작업 폴더 fonts/에 복사하고 목록에 더한다(원본은 그대로).
function addCustomFont(root, src) {
  const abs = path.resolve(src);
  if (!/\.(ttf|otf)$/i.test(abs)) throw new StudioError('.ttf 또는 .otf 글꼴 파일만 넣을 수 있어요.');
  if (!fs.existsSync(abs)) throw new StudioError(`파일이 없어요: ${src}`);
  const info = readFontInfo(abs);
  if (!info.langs.length) throw new StudioError('한글·한자·영문 글자가 하나도 없는 글꼴이에요.');
  const dir = path.join(root, 'fonts');
  fs.mkdirSync(dir, { recursive: true });
  const list = readCustomFonts(root);
  const same = list.find((f) => f.family === info.family);
  if (!same && list.length >= MAX_MY_FONTS) throw new StudioError(`내 글꼴은 ${MAX_MY_FONTS}개까지예요.`);
  const base = slug(info.family) || 'font';
  let id = same ? same.id : `my-${base}`;
  for (let n = 2; !same && list.some((f) => f.id === id); n += 1) id = `my-${base}-${n}`;
  const file = `${id}${path.extname(abs).toLowerCase()}`;
  fs.copyFileSync(abs, path.join(dir, file));
  const entry = { id, family: info.family, label: `${info.family} · 내 글꼴`, file, langs: info.langs, custom: true };
  const next = [...list.filter((f) => f.id !== id), entry];
  fs.writeFileSync(path.join(dir, REGISTRY), `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return entry;
}

module.exports = { readFontInfo, readCustomFonts, addCustomFont, REGISTRY };
