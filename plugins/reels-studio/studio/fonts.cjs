'use strict';
// 자막 글꼴 받기(모두 SIL Open Font License 1.1). 작업 폴더 fonts/에 넣는다.
// 두 운영체제가 같은 글꼴로 자막을 그리게 하려고 시스템 글꼴 대신 이 파일을 쓴다.
// 기본 글꼴(Noto Sans KR·SC)은 꼭 받고, 스튜디오 "글자 모양"에서 고르는 글꼴은 받을 수 있는 만큼 받는다.
// 실행: node fonts.cjs <작업 폴더> [--check]
//       node fonts.cjs <작업 폴더> --add <글꼴 파일.ttf|otf>   (내 글꼴 넣기: 복사해서 fonts/my-fonts.json에 더함)
const fs = require('node:fs');
const path = require('node:path');

const { FONT_LIST } = require('./lib/look.cjs');
const { addCustomFont } = require('./lib/fontfile.cjs');

const FONTS = FONT_LIST.filter((f) => f.required);
const EXTRA = FONT_LIST.filter((f) => !f.required);
const LICENSES = [
  { file: 'OFL-Noto-CJK.txt', url: 'https://github.com/notofonts/noto-cjk/raw/main/Sans/LICENSE' },
  { file: 'OFL-Google-Fonts.txt', url: 'https://github.com/google/fonts/raw/main/ofl/jua/OFL.txt' },
];

const hasFont = (root, f) => {
  try {
    return fs.statSync(path.join(root, 'fonts', f.file)).size >= (f.minBytes || 1);
  } catch {
    return false;
  }
};

function missingFonts(root, list = FONTS) {
  const dir = path.join(root, 'fonts');
  return list.filter((f) => {
    try {
      return fs.statSync(path.join(dir, f.file)).size < f.minBytes;
    } catch {
      return true;
    }
  });
}

async function download(url, dest) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`받기 실패 ${res.status}: ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const tmp = `${dest}.part`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, dest);
  return buf.length;
}

// 기본 글꼴은 못 받으면 오류. 고를 수 있는 글꼴은 못 받아도 넘어가고 알려만 준다(only를 주면 그 글꼴만).
async function ensureFonts(root, log = () => {}, { extra = true, only = null } = {}) {
  const dir = path.join(root, 'fonts');
  fs.mkdirSync(dir, { recursive: true });
  const want = only ? FONT_LIST.filter((f) => only.includes(f.id) || f.required) : extra ? FONT_LIST : FONTS;
  for (const f of missingFonts(root, want)) {
    try {
      const n = await download(f.url, path.join(dir, f.file));
      log(`받음 ${f.file} (${(n / 1e6).toFixed(1)}MB)`);
    } catch (err) {
      if (f.required) throw err;
      log(`못 받음 ${f.file}: ${err.message} (나중에 다시 받아요)`);
    }
  }
  for (const l of LICENSES) {
    if (!fs.existsSync(path.join(dir, l.file))) await download(l.url, path.join(dir, l.file)).catch(() => {});
  }
  return missingFonts(root).length === 0;
}

if (require.main === module) {
  const root = path.resolve(process.argv[2] || '.');
  const addAt = process.argv.indexOf('--add');
  if (addAt > 0) {
    try {
      const f = addCustomFont(root, process.argv[addAt + 1] || '');
      console.log(JSON.stringify({ ok: true, font: f }));
    } catch (err) {
      console.error(err.message);
      process.exit(1);
    }
    return;
  }
  if (process.argv.includes('--check')) {
    const miss = missingFonts(root);
    console.log(JSON.stringify({ ok: miss.length === 0, missing: miss.map((f) => f.file) }));
    process.exit(miss.length ? 1 : 0);
  }
  ensureFonts(root, (m) => console.log(m))
    .then((ok) => console.log(JSON.stringify({ ok })))
    .catch((err) => {
      console.error(`글꼴을 받지 못했어요: ${err.message}\n인터넷 연결을 확인하거나, 위 파일을 직접 받아 fonts 폴더에 넣어 주세요.`);
      process.exit(1);
    });
}

module.exports = { FONTS, EXTRA, hasFont, missingFonts, ensureFonts };
