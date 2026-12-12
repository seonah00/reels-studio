'use strict';
// 작업 폴더 준비: 받아쓰기용 Python(.venv + faster-whisper)과 자막 글꼴(fonts/)을 만든다.
// 컴퓨터 전체에 까는 프로그램(Node·ffmpeg·uv)은 건드리지 않는다 → 없으면 설치 방법만 알려 준다.
// 실행: node setup.cjs <작업 폴더>
const fs = require('node:fs');
const path = require('node:path');
const C = require('./lib/common.cjs');
const { ensureFonts } = require('./fonts.cjs');
const { doctor, format } = require('./doctor.cjs');

const PY_VERSION = '3.12';
const PACKAGES = ['faster-whisper', 'numpy'];

const venvPython = (root) => (C.IS_WIN ? path.join(root, '.venv', 'Scripts', 'python.exe') : path.join(root, '.venv', 'bin', 'python'));

function hasWhisper(py) {
  return C.run(py, ['-c', 'import faster_whisper'], { allowFail: true }).status === 0;
}

// faster-whisper가 쓰는 부품(PyAV·ctranslate2)이 준비된 버전만. 너무 새 Python(3.14+)은 설치가 깨진다.
const SUPPORTED = [[3, 12], [3, 11], [3, 13], [3, 10]];
function findSupportedPython() {
  const candidates = C.IS_WIN
    ? [...SUPPORTED.map(([a, b]) => ({ cmd: 'py', args: [`-${a}.${b}`] })), { cmd: 'python', args: [] }]
    : [...SUPPORTED.map(([a, b]) => ({ cmd: `python${a}.${b}`, args: [] })), { cmd: 'python3', args: [] }];
  for (const c of candidates) {
    const exe = C.whichOnPath(c.cmd);
    if (!exe) continue;
    const res = C.run(exe, [...c.args, '-c', 'import sys;print(sys.version_info[0],sys.version_info[1])'], { allowFail: true });
    const [a, b] = (res.stdout || '').trim().split(' ').map(Number);
    if (res.status === 0 && SUPPORTED.some(([x, y]) => x === a && y === b)) return { cmd: exe, args: c.args };
  }
  return null;
}

// uv가 있으면 uv로(파이썬도 알아서 받음), 없으면 이 컴퓨터의 python으로 venv를 만든다.
function makeVenv(root, log) {
  const py = venvPython(root);
  if (fs.existsSync(py) && hasWhisper(py)) return { py, made: false };
  const uv = C.findExe('uv');
  if (uv) {
    if (!fs.existsSync(py)) C.run(uv, ['venv', '--python', PY_VERSION, path.join(root, '.venv')], { cwd: root });
    log(`받아쓰기 도구 설치 중(uv)… 처음엔 몇 분 걸려요`);
    C.run(uv, ['pip', 'install', '--python', py, ...PACKAGES], { cwd: root });
    return { py, made: true };
  }
  const sys = findSupportedPython();
  if (!sys) {
    throw new C.StudioError(`받아쓰기에 맞는 Python(3.10~3.13)이 없어요. uv를 설치하면 알아서 받아 줘요: ${C.IS_WIN ? 'winget install astral-sh.uv' : 'brew install uv'}`);
  }
  if (!fs.existsSync(py)) C.run(sys.cmd, [...sys.args, '-m', 'venv', path.join(root, '.venv')], { cwd: root });
  log('받아쓰기 도구 설치 중(pip)… 처음엔 몇 분 걸려요');
  C.run(py, ['-m', 'pip', 'install', '--disable-pip-version-check', '-q', ...PACKAGES], { cwd: root });
  return { py, made: true };
}

async function setup(root, log = () => {}) {
  fs.mkdirSync(root, { recursive: true });
  const v = makeVenv(root, log);
  if (!hasWhisper(v.py)) throw new C.StudioError('받아쓰기 도구(faster-whisper)를 설치하지 못했어요. 위 오류 문구를 그대로 알려 주세요.');
  log(v.made ? '받아쓰기 도구: 설치함' : '받아쓰기 도구: 이미 있음');
  await ensureFonts(root, log);
  log('자막 글꼴: 준비됨');
  return doctor(root);
}

if (require.main === module) {
  const root = path.resolve(process.argv[2] || '.');
  setup(root, (m) => console.log(`· ${m}`))
    .then((rep) => {
      console.log(`\n${format(rep)}`);
      if (!rep.ok) process.exit(1);
    })
    .catch((err) => {
      console.error(err instanceof C.StudioError ? err.message : err);
      process.exit(1);
    });
}

module.exports = { setup };
