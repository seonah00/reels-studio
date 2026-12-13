'use strict';
// 편집 스튜디오 서버. Node 내장 모듈만 쓴다. 이 컴퓨터(127.0.0.1)에서만 열린다.
// 쓰는 파일은 영상 옆 <이름>.edits.json · <이름>.feedback.json, 그리고 "내 스타일로 저장"한 styles/my-N/style.json뿐.
// 영상·원본·project는 읽기만.
// 실행: node server.cjs --root <작업 폴더> [--port 4190]
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { pipeline } = require('node:stream');
const C = require('./lib/common.cjs');
const { validateEdits } = require('./lib/edits.cjs');
const { locate } = require('./lib/cuts.cjs');
const { FONT_LIST, validateLook, applyLook } = require('./lib/look.cjs');
const { hasFont, ensureFonts } = require('./fonts.cjs');
const { readCustomFonts, addCustomFont } = require('./lib/fontfile.cjs');
const { readPending } = require('./narrate.cjs');
const os = require('node:os');

const DEFAULT_PORT = 4190;
const HOST = '127.0.0.1';
const MAX_BODY_BYTES = 512 * 1024;
const MAX_FONT_UPLOAD = 60 * 1024 * 1024;
const MAX_MEMO_CHARS = 2000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/studio.css': ['studio.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/tabs.js': ['tabs.js', 'text/javascript; charset=utf-8'],
};
const VIDEO_TYPES = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' };
const CSP = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "media-src 'self'", "img-src 'self' data:", "font-src 'self'",
  "connect-src 'self'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- 영상 찾기 ----------

const dirEntries = (dir) => {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith('.'));
  } catch {
    return [];
  }
};

// 링크는 isDirectory/isFile이 false라 자동으로 빠진다(작업 폴더 밖으로 나가는 길을 막음).
function scanVideos(root) {
  const videos = new Map();
  for (const d of dirEntries(root).filter((e) => e.isDirectory())) {
    const datePath = path.join(root, d.name);
    const editReal = C.findEntry(datePath, C.EDIT_DIR);
    if (!editReal) continue;
    const editPath = path.join(datePath, editReal);
    for (const f of dirEntries(editPath).filter((e) => e.isFile())) {
      const ext = path.extname(f.name).toLowerCase();
      if (!VIDEO_TYPES[ext] || /\.rendering\./.test(f.name)) continue;
      const date = C.nfc(d.name);
      const file = C.nfc(f.name);
      const base = path.basename(f.name, path.extname(f.name));
      const id = `${date}/${C.EDIT_DIR}/${file}`;
      videos.set(id, {
        id, date, file, name: C.nfc(base), datePath, editPath,
        filePath: path.join(editPath, f.name),
        contentType: VIDEO_TYPES[ext],
        projectPath: path.join(editPath, `${base}.project.json`),
        editsPath: path.join(editPath, `${base}.edits.json`),
        feedbackPath: path.join(editPath, `${base}.feedback.json`),
        hooksPath: path.join(editPath, `${base}.hooks.json`),
        narrationPath: path.join(editPath, `${base}.narration.json`),
        version: C.parseVersionName(C.nfc(base)),
      });
    }
  }
  return videos;
}

function findVideo(root, id) {
  const v = id ? scanVideos(root).get(C.nfc(id)) : null;
  if (!v) throw new HttpError(404, '이 영상을 찾지 못했어요.');
  return v;
}

function readJsonSafe(file, fallback) {
  try {
    return C.readJsonIf(file, fallback);
  } catch (err) {
    throw new HttpError(500, err.message);
  }
}

// 같은 날짜·같은 플랫폼에서 가장 큰 번호만 고칠 수 있다.
function latestOf(videos, v) {
  if (!v.version) return false;
  return ![...videos.values()].some((o) => o.date === v.date && o.version && o.version.platform === v.version.platform && o.version.n > v.version.n);
}

// 아직 반영 안 된 고친 곳 개수(홈 카드의 "고치는 중 N곳").
function pendingEditCount(edits) {
  const n = (k) => (Array.isArray(edits[k]) ? edits[k].length : 0);
  const hookChanged = edits.hook && typeof edits.hook.from === 'string' && edits.hook.from !== edits.hook.text;
  return n('removeWords') + n('removeCuts') + n('addCuts') + n('captions') + n('trimCuts') + n('narration') + (Array.isArray(edits.order) && edits.order.length ? 1 : 0) + (hookChanged ? 1 : 0);
}

function videoSummary(videos, v) {
  const fb = readJsonSafe(v.feedbackPath, { items: [] });
  const edits = fs.existsSync(v.editsPath) ? readJsonSafe(v.editsPath, null) : null;
  return {
    id: v.id, date: v.date, name: v.name,
    platform: v.version?.platform || null, n: v.version?.n || null,
    studio: fs.existsSync(v.projectPath),
    latest: latestOf(videos, v),
    memos: (fb.items || []).filter((i) => !i.done).length,
    requested: !!(edits && edits.request && !edits.request.done),
    editing: edits?.request?.done ? 0 : (edits ? pendingEditCount(edits) : 0) + readPending(v.narrationPath).items.length,
    mtimeMs: fs.statSync(v.filePath).mtimeMs,
  };
}

// ---------- 묶음 응답: 한 영상의 편집에 필요한 것 전부 ----------

function projectBundle(root, v) {
  const videos = scanVideos(root);
  const project = readJsonSafe(v.projectPath, null);
  const out = {
    video: videoSummary(videos, v),
    project,
    words: {},
    sources: {},
    hooks: readJsonSafe(v.hooksPath, null),
    edits: readJsonSafe(v.editsPath, null),
    narrationNew: readPending(v.narrationPath),
    feedback: readJsonSafe(v.feedbackPath, { video: v.id, items: [] }),
    styles: C.listStyles(root),
    fonts: fontList(root),
    platforms: Object.fromEntries(C.listPlatforms().map((p) => [p.id, p])),
    siblings: [...videos.values()].filter((o) => o.date === v.date).map((o) => videoSummary(videos, o)),
    changes: changesFor(videos, v, project),
  };
  if (!project) return out;
  const work = path.join(v.datePath, C.WORK_DIR);
  const srcInfo = readJsonSafe(path.join(work, 'sources.json'), { clips: {} });
  for (const [clip, file] of Object.entries(project.sources || {})) {
    if (!/^[a-z]{1,3}$/.test(clip)) continue;
    out.words[clip] = readJsonSafe(path.join(work, 'words', `${clip}.json`), []);
    const info = srcInfo.clips?.[clip] || {};
    out.sources[clip] = { file, duration: info.duration || 0, hasAudio: !!info.hasAudio, proxy: fs.existsSync(path.join(work, 'proxy', `${clip}.mp4`)) };
  }
  return out;
}

// ---------- 이번 버전에서 바뀐 것: 바로 앞 버전의 요청·메모 중 이 영상에 반영된 것 ----------

function changesFor(videos, v, project) {
  if (!v.version) return null;
  const prev = [...videos.values()]
    .filter((o) => o.date === v.date && o.version && o.version.platform === v.version.platform && o.version.n < v.version.n)
    .sort((a, b) => b.version.n - a.version.n)[0];
  if (!prev) return null;
  const fb = readJsonSafe(prev.feedbackPath, { items: [] });
  const edits = readJsonSafe(prev.editsPath, null);
  const prevProject = readJsonSafe(prev.projectPath, null);
  const here = (x) => x && x.done && x.doneIn === v.file;
  return {
    from: prev.id,
    fromName: prev.name,
    report: project?.changes?.report || [],
    notes: project?.changes?.notes || [],
    hidden: project?.changes?.hidden || [],
    requestDone: here(edits?.request),
    memosDone: (fb.items || []).filter(here).map((m) => ({ id: m.id, time: m.time, cut: m.cut || null, text: m.text })),
    memosLeft: (fb.items || []).filter((m) => !m.done).map((m) => ({ id: m.id, time: m.time, cut: m.cut || null, text: m.text })),
    prevCuts: (prevProject?.cuts || []).map((c) => ({ name: c.name, dur: c.dur })),
    // 어디가 바뀌었는지 짚어 볼 수 있게: 컷 이름·자막 위치.
    details: here(edits?.request) ? [
      ...(edits.trimCuts || []).map((x) => ({ kind: 'trim', cut: x.cut, text: `${x.cut} 컷 길이 ${Number(x.dur).toFixed(1)}초로` })),
      ...(edits.addCuts || []).map((x) => ({ kind: 'add', cut: x.id, text: `${x.id} 컷 넣음` })),
      ...(edits.removeCuts || []).map((x) => ({ kind: 'remove', text: `${x.cut} 컷 뺌` })),
      ...(edits.captions || []).filter((c) => !c.gone && String(c.id).startsWith('u-')).map((c) => ({ kind: 'caption', clip: c.clip, s: c.s, text: `새 자막 "${c.text}"` })),
      ...(edits.captions || []).filter((c) => !c.gone && !String(c.id).startsWith('u-') && c.text != null).map((c) => ({ kind: 'caption', clip: c.clip, s: c.s, text: `자막 고침 "${c.text}"` })),
    ] : [],
  };
}

// ---------- 메모 ----------

function addMemo(v, body) {
  const time = body?.time;
  if (typeof time !== 'number' || !Number.isFinite(time) || time < 0 || time > 86400) throw new HttpError(400, '영상 시간이 올바르지 않아요.');
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) throw new HttpError(400, '메모 내용을 적어 주세요.');
  if (text.length > MAX_MEMO_CHARS) throw new HttpError(400, `메모는 ${MAX_MEMO_CHARS}자까지예요.`);
  const current = readJsonSafe(v.feedbackPath, { video: v.id, items: [] });
  if (!Array.isArray(current.items)) throw new HttpError(500, '메모 파일 형식이 달라서 저장을 멈췄어요.');
  const project = readJsonSafe(v.projectPath, null);
  const whole = Math.floor(time);
  const item = {
    id: crypto.randomUUID().slice(0, 8),
    time: Math.round(time * 100) / 100,
    timecode: `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`,
    // 컷 줄에서 쓴 메모는 그 컷 이름을 그대로, 아니면 시간으로 찾은 컷.
    cut: typeof body.cut === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(body.cut)
      ? body.cut
      : project ? locate(project.cuts, time)?.cut ?? null : null,
    text,
    createdAt: new Date().toISOString(),
    done: false,
    doneIn: null,
  };
  const next = { ...current, video: v.id, items: [...current.items, item] };
  try {
    C.writeJsonAtomic(v.feedbackPath, next);
  } catch (err) {
    throw new HttpError(500, err.message);
  }
  return next;
}

// ---------- 고친 내용 ----------

function saveEdits(root, v, body) {
  const videos = scanVideos(root);
  if (!fs.existsSync(v.projectPath)) throw new HttpError(409, '이 영상은 스튜디오로 만든 게 아니라 고칠 수 없어요.');
  if (!latestOf(videos, v)) throw new HttpError(409, '이전 버전은 고칠 수 없어요. 최신 버전을 열어 주세요.');
  let edits;
  try {
    edits = validateEdits(body);
  } catch (err) {
    throw new HttpError(400, err.message);
  }
  const next = { ...edits, video: v.id, platform: v.version.platform, base: `${v.date}/${C.EDIT_DIR}/${v.name}.project.json`, savedAt: new Date().toISOString() };
  try {
    C.writeJsonAtomic(v.editsPath, next);
  } catch (err) {
    throw new HttpError(500, err.message);
  }
  return next;
}

// ---------- 내 스타일로 저장 ----------

const MAX_STYLE_NAME = 30;
const MAX_OWN_STYLES = 99;

// 지금 스타일 + 고친 글자 모양을 작업 폴더 styles/my-N/style.json으로. 기존 스타일은 건드리지 않는다.
function saveOwnStyle(root, body) {
  const name = typeof body.name === 'string' ? body.name.replace(/[\u0000-\u001f]/g, ' ').trim() : '';
  if (!name || [...name].length > MAX_STYLE_NAME) throw new HttpError(400, `스타일 이름은 1~${MAX_STYLE_NAME}자로 적어 주세요.`);
  if (typeof body.base !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(body.base)) throw new HttpError(400, '바탕 스타일이 올바르지 않아요.');
  let look;
  let base;
  try {
    look = validateLook(body.look, (msg) => { throw new C.StudioError(msg); });
    base = C.loadStyle(root, body.base);
  } catch (err) {
    throw new HttpError(400, err.message);
  }
  const merged = applyLook(base, look);
  const dir = path.join(root, 'styles');
  let n = 1;
  while (n <= MAX_OWN_STYLES && fs.existsSync(path.join(dir, `my-${n}`))) n += 1;
  if (n > MAX_OWN_STYLES) throw new HttpError(409, '내 스타일이 너무 많아요. styles 폴더에서 안 쓰는 것을 지워 주세요.');
  const id = `my-${n}`;
  const style = { id, name, desc: `${base.name || body.base}에서 글자 모양을 바꿈`, subs: merged.subs, title: merged.title };
  fs.mkdirSync(path.join(dir, id), { recursive: true });
  C.writeJsonAtomic(path.join(dir, id, 'style.json'), style);
  return { id, styles: C.listStyles(root) };
}

// 미리보기용 글꼴 파일(목록에 있는 것만, 작업 폴더 fonts/에서).
function sendFont(req, res, root, file) {
  const f = [...FONT_LIST, ...readCustomFonts(root)].find((x) => x.file === file);
  if (!f || !hasFont(root, f)) throw new HttpError(404, '글꼴이 없어요.');
  const type = file.endsWith('.otf') ? 'font/otf' : 'font/ttf';
  return sendFileRange(req, res, path.join(root, 'fonts', f.file), type);
}

// ---------- 응답 ----------

function sendJson(res, status, envelope) {
  const body = JSON.stringify(envelope);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
const sendData = (res, status, data) => sendJson(res, status, { ok: true, data, error: null });
const sendError = (res, status, error) => sendJson(res, status, { ok: false, data: null, error });

function sendStatic(req, res, pathname) {
  const [file, type] = STATIC[pathname];
  const buf = fs.readFileSync(path.join(PUBLIC_DIR, file));
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': buf.length });
  res.end(req.method === 'HEAD' ? undefined : buf);
}

// 컷 계산·글자 모양 코드를 페이지에서도 같이 쓰게 감싸서 보낸다(서버와 같은 규칙).
const PAGE_LIBS = { '/cuts.js': ['cuts.cjs', 'Cuts'], '/look.js': ['look.cjs', 'Look'], '/text.js': ['text.cjs', 'Text'], '/narration.js': ['narration.cjs', 'Narr'] };
function sendLib(req, res, pathname) {
  const [file, global] = PAGE_LIBS[pathname];
  const src = fs.readFileSync(path.join(__dirname, 'lib', file), 'utf8');
  const body = Buffer.from(`(function(){var module={exports:{}};\n${src}\nwindow.${global}=module.exports;})();\n`);
  res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Length': body.length });
  res.end(req.method === 'HEAD' ? undefined : body);
}

function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header || '');
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) {
    const suffix = Number(m[2]);
    return suffix > 0 && size > 0 ? { start: Math.max(size - suffix, 0), end: size - 1 } : { invalid: true };
  }
  const start = Number(m[1]);
  const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start >= size || start > end ? { invalid: true } : { start, end };
}

function sendFileRange(req, res, filePath, contentType) {
  let size;
  try {
    ({ size } = fs.statSync(filePath));
  } catch {
    throw new HttpError(404, '파일이 없어요.');
  }
  const range = parseRange(req.headers.range, size);
  if (range?.invalid) {
    res.writeHead(416, { 'Content-Range': `bytes */${size}` });
    res.end();
    return;
  }
  const start = range ? range.start : 0;
  const end = range ? range.end : size - 1;
  res.writeHead(range ? 206 : 200, {
    'Content-Type': contentType, 'Accept-Ranges': 'bytes', 'Content-Length': size === 0 ? 0 : end - start + 1,
    ...(range ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
  });
  if (req.method === 'HEAD' || size === 0) {
    res.end();
    return;
  }
  pipeline(fs.createReadStream(filePath, { start, end }), res, (err) => {
    if (err && err.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('영상 전송 오류:', err.message);
  });
}

// 내레이션 소리: 이 버전 project나 새로 넣은 목록에 있는 줄의 파일만(work/narration/*.m4a).
function narrationFile(v, id) {
  const items = [...(readJsonSafe(v.projectPath, null)?.narration?.items || []), ...readPending(v.narrationPath).items];
  const it = items.find((x) => x.id === id);
  if (!it || !/^work\/narration\/[A-Za-z0-9_.-]+\.m4a$/.test(it.file || '')) throw new HttpError(404, '내레이션 소리를 찾지 못했어요.');
  return path.join(v.datePath, it.file);
}

function proxyPath(v, clip) {
  if (!/^[a-z]{1,3}$/.test(clip || '')) throw new HttpError(400, '원본 이름이 올바르지 않아요.');
  return path.join(v.datePath, C.WORK_DIR, 'proxy', `${clip}.mp4`);
}

function readRawBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let received = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      received += chunk.length;
      if (received > limit) tooLarge = true;
      else chunks.push(chunk);
    });
    req.on('error', reject);
    req.on('end', () => (tooLarge ? reject(new HttpError(413, '파일이 너무 커요(60MB까지).')) : resolve(Buffer.concat(chunks))));
  });
}

const fontList = (root) => [...FONT_LIST, ...readCustomFonts(root)].map((f) => ({ id: f.id, family: f.family, label: f.label, file: f.file, langs: f.langs, custom: !!f.custom, have: hasFont(root, f) }));

// 목록 글꼴 중 아직 없는 것을 받아 둔다(글꼴 모양 미리 보기용). 공식 글꼴 주소에서만 받는다.
let fetchingFonts = null;
async function fetchListedFonts(root) {
  if (!fetchingFonts) {
    const log = [];
    fetchingFonts = ensureFonts(root, (m) => log.push(m), { extra: true })
      .then(() => log)
      .finally(() => { fetchingFonts = null; });
  }
  const log = await fetchingFonts;
  return { fonts: fontList(root), log };
}

// 페이지에서 고른 글꼴 파일을 받아 작업 폴더 fonts/에 넣는다(내 컴퓨터 안에서만 오간다).
async function uploadFont(root, req, rawName) {
  const name = path.basename(decodeURIComponent(rawName || '')).replace(/[^\w.\-가-힣 ]/g, '');
  if (!/\.(ttf|otf)$/i.test(name)) throw new HttpError(400, '.ttf 또는 .otf 글꼴 파일만 넣을 수 있어요.');
  const buf = await readRawBody(req, MAX_FONT_UPLOAD);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-font-'));
  const tmp = path.join(dir, name);
  try {
    fs.writeFileSync(tmp, buf);
    const font = addCustomFont(root, tmp);
    return { font: { ...font, have: true }, fonts: fontList(root) };
  } catch (err) {
    if (err instanceof C.StudioError) throw new HttpError(400, err.message);
    throw err;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let received = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      received += chunk.length;
      if (received > MAX_BODY_BYTES) tooLarge = true;
      else chunks.push(chunk);
    });
    req.on('error', reject);
    req.on('end', () => {
      if (tooLarge) return reject(new HttpError(413, '보낸 내용이 너무 커요.'));
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, '요청 내용을 읽지 못했어요.'));
      }
    });
  });
}

// 이 컴퓨터의 이 페이지에서 온 요청만 통과시킨다.
function assertTrusted(req, pathname, port) {
  const hosts = [`${HOST}:${port}`, `localhost:${port}`];
  if (!hosts.includes(req.headers.host)) throw new HttpError(403, '허용되지 않은 주소예요.');
  const { origin } = req.headers;
  if (origin && !hosts.some((h) => origin === `http://${h}`)) throw new HttpError(403, '다른 사이트의 요청은 받지 않아요.');
  const isRead = req.method === 'GET' || req.method === 'HEAD';
  if (!isRead && !origin) throw new HttpError(403, '이 페이지에서 보낸 요청만 받아요.');
  const site = req.headers['sec-fetch-site'];
  if (pathname !== '/' && site && !['same-origin', 'none'].includes(site)) throw new HttpError(403, '다른 사이트의 요청은 받지 않아요.');
  // 글꼴 올리기만 파일 그대로(octet-stream). 둘 다 다른 사이트에서는 사전 확인 없이 보낼 수 없는 형식이다.
  const type = req.headers['content-type'] || '';
  const okType = pathname === '/api/fonts' ? /^application\/octet-stream\b/i.test(type) : /^application\/json\b/i.test(type);
  if (!isRead && !okType) throw new HttpError(415, pathname === '/api/fonts' ? '글꼴 파일 그대로 보내 주세요.' : 'JSON 형식으로 보내 주세요.');
}

async function route(req, res, root, url) {
  const isRead = req.method === 'GET' || req.method === 'HEAD';
  const q = (k) => url.searchParams.get(k);
  const p = url.pathname;
  if (STATIC[p] && isRead) return sendStatic(req, res, p);
  if (PAGE_LIBS[p] && isRead) return sendLib(req, res, p);
  if (p === '/favicon.ico') {
    res.writeHead(204);
    return res.end();
  }
  if (p === '/api/videos' && isRead) {
    const videos = scanVideos(root);
    return sendData(res, 200, { videos: [...videos.values()].map((v) => videoSummary(videos, v)), platforms: Object.fromEntries(C.listPlatforms().map((x) => [x.id, x])) });
  }
  if (p === '/api/project' && isRead) return sendData(res, 200, projectBundle(root, findVideo(root, q('video'))));
  if (p === '/video' && isRead) {
    const v = findVideo(root, q('path'));
    return sendFileRange(req, res, v.filePath, v.contentType);
  }
  if (p === '/proxy' && isRead) {
    const v = findVideo(root, q('video'));
    return sendFileRange(req, res, proxyPath(v, q('clip')), 'video/mp4');
  }
  if (p === '/narration' && isRead) {
    const v = findVideo(root, q('video'));
    return sendFileRange(req, res, narrationFile(v, q('id')), 'audio/mp4');
  }
  if (p === '/api/narration' && isRead) return sendData(res, 200, readPending(findVideo(root, q('video')).narrationPath));
  if (p === '/api/edits') {
    const v = findVideo(root, q('video'));
    if (isRead) return sendData(res, 200, { edits: readJsonSafe(v.editsPath, null) });
    if (req.method === 'POST') return sendData(res, 200, { edits: saveEdits(root, v, await readJsonBody(req)) });
  }
  if (p.startsWith('/fonts/') && isRead) return sendFont(req, res, root, decodeURIComponent(p.slice('/fonts/'.length)));
  if (p === '/api/fonts/fetch' && req.method === 'POST') return sendData(res, 200, await fetchListedFonts(root));
  if (p === '/api/fonts' && req.method === 'POST') return sendData(res, 201, await uploadFont(root, req, url.searchParams.get('name')));
  if (p === '/api/styles' && req.method === 'POST') return sendData(res, 201, saveOwnStyle(root, await readJsonBody(req)));
  if (p === '/api/feedback') {
    const v = findVideo(root, q('video'));
    if (isRead) return sendData(res, 200, readJsonSafe(v.feedbackPath, { video: v.id, items: [] }));
    if (req.method === 'POST') return sendData(res, 201, addMemo(v, await readJsonBody(req)));
  }
  throw new HttpError(p.startsWith('/api/') || STATIC[p] ? 405 : 404, '없는 주소이거나 지원하지 않는 요청이에요.');
}

function createStudioServer({ root }) {
  const rootAbs = path.resolve(root);
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', CSP);
    try {
      const { port } = server.address();
      const url = new URL(req.url, `http://${HOST}:${port}`);
      assertTrusted(req, url.pathname, port);
      await route(req, res, rootAbs, url);
    } catch (err) {
      const known = err instanceof HttpError;
      if (!known) console.error('요청 처리 오류:', err);
      if (res.headersSent) res.destroy();
      else sendError(res, known ? err.status : 500, known ? err.message : '서버에서 문제가 생겼어요.');
    }
  });
  return server;
}

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : null;
}

if (require.main === module) {
  const root = path.resolve(argValue('--root') || process.cwd());
  const port = Number(argValue('--port') || process.env.PORT) || DEFAULT_PORT;
  if (!fs.existsSync(root)) {
    console.error(`작업 폴더가 없어요: ${root}`);
    process.exit(1);
  }
  const server = createStudioServer({ root });
  server.on('error', (err) => {
    console.error(`서버를 켜지 못했어요: ${err.code === 'EADDRINUSE' ? `포트 ${port}를 이미 쓰고 있어요. 스튜디오가 벌써 켜져 있는지 확인해 주세요.` : err.message}`);
    process.exit(1);
  });
  server.listen(port, HOST, () => console.log(`편집 스튜디오: http://${HOST}:${port}/  (작업 폴더: ${path.basename(root)})`));
}

module.exports = { createStudioServer, parseRange, scanVideos };
