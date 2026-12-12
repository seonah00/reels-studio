'use strict';
// 기본 글꼴 받기: Noto Sans KR·SC Bold(SIL Open Font License 1.1). 작업 폴더 fonts/에 넣는다.
// 두 운영체제가 같은 글꼴로 자막을 그리게 하려고 시스템 글꼴 대신 이 파일을 쓴다.
// 실행: node fonts.cjs <작업 폴더> [--check]
const fs = require('node:fs');
const path = require('node:path');

const BASE = 'https://github.com/notofonts/noto-cjk/raw/main/Sans/SubsetOTF';
const FONTS = [
  { file: 'NotoSansKR-Bold.otf', family: 'Noto Sans KR', url: `${BASE}/KR/NotoSansKR-Bold.otf`, minBytes: 1_000_000 },
  { file: 'NotoSansSC-Bold.otf', family: 'Noto Sans SC', url: `${BASE}/SC/NotoSansSC-Bold.otf`, minBytes: 1_000_000 },
];
const LICENSE = { file: 'OFL-Noto-CJK.txt', url: 'https://github.com/notofonts/noto-cjk/raw/main/Sans/LICENSE' };

function missingFonts(root) {
  const dir = path.join(root, 'fonts');
  return FONTS.filter((f) => {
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

async function ensureFonts(root, log = () => {}) {
  const dir = path.join(root, 'fonts');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of missingFonts(root)) {
    const n = await download(f.url, path.join(dir, f.file));
    log(`받음 ${f.file} (${(n / 1e6).toFixed(1)}MB)`);
  }
  if (!fs.existsSync(path.join(dir, LICENSE.file))) await download(LICENSE.url, path.join(dir, LICENSE.file));
  return missingFonts(root).length === 0;
}

if (require.main === module) {
  const root = path.resolve(process.argv[2] || '.');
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

module.exports = { FONTS, missingFonts, ensureFonts };
