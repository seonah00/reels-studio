'use strict';
// 공통 도우미: 프로그램 찾기, 셸 없이 실행, JSON 읽기·쓰기, 경로 안전 검사.
// Mac·Windows 공통으로 돌아야 해서 경로는 path 모듈로만 잇고, 셸을 거치지 않는다.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const IS_WIN = process.platform === 'win32';
const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv']);
const EDIT_DIR = '편집';
const WORK_DIR = 'work';
const PLUGIN_ROOT = path.resolve(__dirname, '..', '..');

class StudioError extends Error {}

const nfc = (s) => String(s).normalize('NFC');

// PATH에서 실행 파일 찾기. Windows는 .exe 등을 붙여 본다.
function whichOnPath(name) {
  const exts = IS_WIN ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';') : [''];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const full = path.join(dir, name + ext.toLowerCase());
      const fullUpper = path.join(dir, name + ext);
      for (const p of [full, fullUpper]) {
        try {
          if (fs.statSync(p).isFile()) return p;
        } catch { /* 없음 */ }
      }
    }
  }
  return null;
}

// ffmpeg·ffprobe: ① 환경 변수 REELS_FFMPEG / REELS_FFPROBE ② PATH.
function findExe(name) {
  const envKey = `REELS_${name.toUpperCase()}`;
  if (process.env[envKey]) return process.env[envKey];
  // macOS: 기본 brew ffmpeg에는 자막(libass)이 없어 ffmpeg-full을 먼저 찾는다.
  if ((name === 'ffmpeg' || name === 'ffprobe') && process.platform === 'darwin') {
    const full = ['/opt/homebrew/opt/ffmpeg-full/bin', '/usr/local/opt/ffmpeg-full/bin'].map((d) => path.join(d, name)).find((f) => fs.existsSync(f));
    if (full) return full;
  }
  return whichOnPath(name);
}

function requireExe(name) {
  const exe = findExe(name);
  if (exe) return exe;
  const hint = IS_WIN ? 'winget install Gyan.FFmpeg' : 'brew install ffmpeg';
  throw new StudioError(`${name}를 찾지 못했어요. 설치: ${hint} (설치 뒤 Claude Code를 다시 켜 주세요)`);
}

// 작업 폴더의 .venv 파이썬 → REELS_PYTHON → PATH의 python3/python.
function findPython(root) {
  if (process.env.REELS_PYTHON) return process.env.REELS_PYTHON;
  const venv = IS_WIN ? path.join(root, '.venv', 'Scripts', 'python.exe') : path.join(root, '.venv', 'bin', 'python');
  if (fs.existsSync(venv)) return venv;
  return whichOnPath(IS_WIN ? 'python' : 'python3') || whichOnPath('python');
}

// 셸 없이 인자 목록으로 실행. 실패하면 오류 끝부분을 담아 던진다.
function run(cmd, args, { cwd, allowFail = false, input } = {}) {
  const res = spawnSync(cmd, args, { cwd, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  if (res.error) throw new StudioError(`${path.basename(cmd)} 실행 실패: ${res.error.message}`);
  if (res.status !== 0 && !allowFail) {
    const tail = ((res.stderr || '').trim() || (res.stdout || '').trim()).split(/\r?\n/).slice(-15).join('\n');
    throw new StudioError(`${path.basename(cmd)}가 오류로 끝났어요 (코드 ${res.status}).\n${tail}`);
  }
  return res;
}

function readJson(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    throw new StudioError(`파일을 읽지 못했어요: ${file} (${err.code})`);
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new StudioError(`JSON이 깨져 있어요: ${file}`);
  }
}

function readJsonIf(file, fallback = null) {
  return fs.existsSync(file) ? readJson(file) : fallback;
}

// 임시 파일에 다 쓴 뒤 이름만 바꾼다(쓰다가 멈춰도 기존 파일이 안 깨짐).
function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomUUID().slice(0, 8)}.tmp`;
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw new StudioError(`파일에 쓰지 못했어요: ${file} (${err.code})`);
  }
}

// root 밖으로 나가는 경로를 막는다. rel은 '/'로 이은 작업 폴더 기준 경로.
function safeJoin(root, rel) {
  if (typeof rel !== 'string' || !rel || rel.includes('\0')) throw new StudioError('경로가 올바르지 않아요.');
  const parts = nfc(rel).split(/[\\/]+/).filter(Boolean);
  if (parts.some((p) => p === '..' || p === '.')) throw new StudioError('작업 폴더 밖은 열 수 없어요.');
  const full = path.resolve(root, ...parts);
  const rootAbs = path.resolve(root);
  if (full !== rootAbs && !full.startsWith(rootAbs + path.sep)) throw new StudioError('작업 폴더 밖은 열 수 없어요.');
  return full;
}

// 실제 폴더 이름(맥은 NFD로 저장할 수 있음)을 NFC 이름으로 찾아 준다.
function findEntry(dir, nameNfc) {
  try {
    return fs.readdirSync(dir).find((n) => nfc(n) === nfc(nameNfc)) || null;
  } catch {
    return null;
  }
}

function dateDirPath(root, date) {
  const real = findEntry(root, date);
  if (!real) throw new StudioError(`날짜 폴더를 찾지 못했어요: ${date}`);
  const full = path.join(root, real);
  if (!fs.statSync(full).isDirectory()) throw new StudioError(`폴더가 아니에요: ${date}`);
  return full;
}

function editDirPath(datePath) {
  const real = findEntry(datePath, EDIT_DIR);
  return path.join(datePath, real || EDIT_DIR);
}

// 날짜 폴더 바로 아래의 원본 영상(편집·work 폴더 제외), 이름순. 링크는 따라가지 않는다.
function listSourceFiles(datePath) {
  return fs.readdirSync(datePath, { withFileTypes: true })
    .filter((e) => e.isFile() && !e.name.startsWith('.') && VIDEO_EXTS.has(path.extname(e.name).toLowerCase()))
    .map((e) => e.name)
    .sort((a, b) => nfc(a).localeCompare(nfc(b)));
}

// 원본 순서대로 a, b, c … z, aa, ab …
function clipId(i) {
  let s = '';
  let n = i;
  do {
    s = String.fromCharCode(97 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

// 이 ffmpeg에 자막 그리기(ass) 필터가 있는지. libass 없이 빌드된 ffmpeg가 흔하다.
const filterCache = new Map();
function hasFilter(ffmpeg, name) {
  const key = `${ffmpeg}|${name}`;
  if (!filterCache.has(key)) {
    const res = run(ffmpeg, ['-hide_banner', '-filters'], { allowFail: true });
    filterCache.set(key, new RegExp(`^\\s*\\S+\\s+${name}\\s`, 'm').test(res.stdout || ''));
  }
  return filterCache.get(key);
}

function requireAssFfmpeg() {
  const ffmpeg = requireExe('ffmpeg');
  if (hasFilter(ffmpeg, 'ass')) return ffmpeg;
  const hint = IS_WIN ? 'winget install Gyan.FFmpeg' : 'brew install ffmpeg-full 후 REELS_FFMPEG에 그 경로';
  throw new StudioError(`이 ffmpeg에는 자막 그리기(ass, libass)가 없어요: ${ffmpeg}\n설치: ${hint}`);
}

function probe(file) {
  const ffprobe = requireExe('ffprobe');
  const res = run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,r_frame_rate,avg_frame_rate', '-of', 'json', file]);
  const info = JSON.parse(res.stdout);
  const v = (info.streams || []).find((s) => s.codec_type === 'video');
  return {
    duration: Number(info.format?.duration) || 0,
    hasAudio: (info.streams || []).some((s) => s.codec_type === 'audio'),
    width: v?.width || 0,
    height: v?.height || 0,
  };
}

// 플러그인 기본값 + 작업 폴더 styles/ 덮어쓰기.
function loadStyle(root, id) {
  const own = path.join(root, 'styles', id, 'style.json');
  const def = path.join(PLUGIN_ROOT, 'defaults', 'styles', id, 'style.json');
  const file = fs.existsSync(own) ? own : def;
  if (!fs.existsSync(file)) throw new StudioError(`스타일을 찾지 못했어요: ${id}`);
  return readJson(file);
}

function listStyles(root) {
  const ids = new Set();
  for (const dir of [path.join(PLUGIN_ROOT, 'defaults', 'styles'), path.join(root, 'styles')]) {
    try {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory() && !e.name.startsWith('_') && !e.name.startsWith('.')) ids.add(e.name);
      }
    } catch { /* 폴더 없음 */ }
  }
  return [...ids].sort().map((id) => {
    try {
      const st = loadStyle(root, id);
      return { id, name: st.name || id, desc: st.desc || '', subs: st.subs, title: st.title };
    } catch (err) {
      return { id, name: id, desc: `읽지 못함: ${err.message}`, broken: true };
    }
  });
}

function loadPlatform(id) {
  const file = path.join(PLUGIN_ROOT, 'defaults', 'platforms', `${id}.json`);
  if (!/^[a-z]+$/.test(id) || !fs.existsSync(file)) throw new StudioError(`모르는 플랫폼이에요: ${id} (xhs·tiktok·douyin·reels)`);
  return { id, ...readJson(file) };
}

function listPlatforms() {
  const dir = path.join(PLUGIN_ROOT, 'defaults', 'platforms');
  return fs.readdirSync(dir).filter((n) => n.endsWith('.json')).map((n) => loadPlatform(path.basename(n, '.json')));
}

// "xhs_v3" → { platform: 'xhs', n: 3 }
function parseVersionName(name) {
  const m = /^([a-z]+)_v(\d+)$/.exec(name);
  return m ? { platform: m[1], n: Number(m[2]) } : null;
}

module.exports = {
  IS_WIN, EDIT_DIR, WORK_DIR, PLUGIN_ROOT, StudioError, nfc, whichOnPath,
  findExe, requireExe, requireAssFfmpeg, hasFilter, findPython, run, readJson, readJsonIf, writeJsonAtomic,
  safeJoin, findEntry, dateDirPath, editDirPath, listSourceFiles, clipId, probe,
  loadStyle, listStyles, loadPlatform, listPlatforms, parseVersionName,
};
