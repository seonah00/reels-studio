'use strict';
// 설치 점검: 스튜디오에 필요한 것들이 있는지 한 줄씩 보여 준다.
// 실행: node doctor.cjs <작업 폴더> [--report] [--ci]
//   --report  남에게 보여 줄 보고서(집 폴더·사용자 이름·키·메일 주소를 지움)를 화면과 작업 폴더의 studio-report.txt에. 자동으로 보내지 않는다.
//   --ci      하나라도 빠지면 실패 코드로 끝낸다.
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const C = require('./lib/common.cjs');
const { missingFonts } = require('./fonts.cjs');

const MIN_NODE = 18;
const PORT = 4190;

const INSTALL = C.IS_WIN
  ? { ffmpeg: 'winget install Gyan.FFmpeg', python: 'winget install Python.Python.3.12' }
  : { ffmpeg: 'brew install ffmpeg-full', python: 'brew install python@3.12' };

function checkNode() {
  const major = Number(process.versions.node.split('.')[0]);
  return { name: 'Node.js', ok: major >= MIN_NODE, detail: `v${process.versions.node}`, fix: major >= MIN_NODE ? null : `Node ${MIN_NODE} 이상을 설치해 주세요.` };
}

function checkFfmpeg() {
  const ffmpeg = C.findExe('ffmpeg');
  const ffprobe = C.findExe('ffprobe');
  if (!ffmpeg || !ffprobe) return { name: 'ffmpeg', ok: false, detail: '없음', fix: INSTALL.ffmpeg };
  const ver = (C.run(ffmpeg, ['-hide_banner', '-version'], { allowFail: true }).stdout || '').split(/\r?\n/)[0];
  const ass = C.hasFilter(ffmpeg, 'ass');
  return { name: 'ffmpeg (+자막 libass)', ok: ass, detail: `${ver.replace(/ Copyright.*/, '')}${ass ? '' : ' · ass 필터 없음'}`, fix: ass ? null : INSTALL.ffmpeg, path: ffmpeg };
}

function checkPython(root) {
  const py = C.findPython(root);
  if (!py) return [{ name: 'Python', ok: false, detail: '없음', fix: INSTALL.python }];
  const ver = C.run(py, ['--version'], { allowFail: true });
  const out = [{ name: 'Python', ok: ver.status === 0, detail: (ver.stdout || ver.stderr || '').trim(), path: py }];
  const fw = C.run(py, ['-c', 'import faster_whisper,sys;print(faster_whisper.__version__)'], { allowFail: true });
  out.push({ name: '받아쓰기 (faster-whisper)', ok: fw.status === 0, detail: fw.status === 0 ? fw.stdout.trim() : '없음',
    fix: fw.status === 0 ? null : `${path.basename(py)} -m pip install faster-whisper numpy (작업 폴더의 .venv에)` });
  if (process.platform === 'darwin' && process.arch === 'arm64') {
    const mlx = C.run(py, ['-c', 'import mlx_whisper'], { allowFail: true });
    out.push({ name: '받아쓰기 빠르게 (mlx-whisper, 선택)', ok: true, optional: true, detail: mlx.status === 0 ? '있음' : '없음(없어도 돼요)' });
  }
  return out;
}

function checkFonts(root) {
  const miss = missingFonts(root);
  return { name: '자막 글꼴 (Noto Sans KR·SC)', ok: miss.length === 0, detail: miss.length ? `없음: ${miss.map((f) => f.file).join(', ')}` : '있음', fix: miss.length ? `node fonts.cjs "<작업 폴더>"` : null };
}

function checkPort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve({ name: `포트 ${PORT}`, ok: true, optional: true, detail: '사용 중(스튜디오가 이미 켜져 있을 수 있어요)' }));
    srv.listen(PORT, '127.0.0.1', () => srv.close(() => resolve({ name: `포트 ${PORT}`, ok: true, detail: '비어 있음' })));
  });
}

// 보고서에서 개인 정보를 지운다.
function scrub(text, root) {
  const home = os.homedir();
  const user = os.userInfo().username;
  let t = root ? text.split(root).join('<작업 폴더>') : text;
  t = t.split(home).join('~');
  if (user && user.length > 2) t = t.split(user).join('<사용자>');
  return t
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<메일>')
    .replace(/\b(sk|pk|key|token|api)[-_][A-Za-z0-9_-]{8,}/gi, '<키>')
    .replace(/\b[A-Za-z0-9]{32,}\b/g, '<키>');
}

async function doctor(root) {
  const checks = [checkNode(), checkFfmpeg(), ...checkPython(root), checkFonts(root), await checkPort()];
  return {
    os: `${process.platform} ${os.release()} ${process.arch}`,
    root: fs.existsSync(root) ? '있음' : '없음',
    checks,
    ok: checks.every((c) => c.ok || c.optional),
  };
}

function format(rep, { report = false, root = null } = {}) {
  const lines = [`편집 스튜디오 점검 · ${rep.os}`, `작업 폴더: ${rep.root}`, ''];
  for (const c of rep.checks) {
    lines.push(`${c.ok ? '✓' : '✗'} ${c.name}: ${c.detail}${report && c.path ? ` (${c.path})` : ''}`);
    if (!c.ok && c.fix) lines.push(`    → ${c.fix}`);
  }
  lines.push('', rep.ok ? '모두 준비됐어요.' : '✗ 표시를 고친 뒤 다시 점검해 주세요.');
  const text = lines.join('\n');
  return report ? `${scrub(text, root)}\n\n(이 보고서는 자동으로 보내지 않아요. 필요하면 직접 복사해 보내 주세요.)` : text;
}

if (require.main === module) {
  const root = path.resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) || '.');
  doctor(root).then((rep) => {
    const isReport = process.argv.includes('--report');
    const text = format(rep, { report: isReport, root });
    console.log(text);
    if (isReport && fs.existsSync(root)) {
      const out = path.join(root, 'studio-report.txt');
      fs.writeFileSync(out, `${text}\n`, 'utf8');
      console.log(`\n보고서 파일: ${path.basename(out)} (작업 폴더 안). 보내기 전에 한 번 열어 읽어 보세요.`);
    }
    if (process.argv.includes('--ci') && !rep.ok) process.exit(1);
  });
}

module.exports = { doctor, format, scrub };
