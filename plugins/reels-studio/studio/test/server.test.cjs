'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStudioServer } = require('../server.cjs');
const C = require('../lib/common.cjs');

// 한글·공백이 들어간 작업 폴더에 가짜 영상·project를 만든다(영상 내용은 재생하지 않으므로 아무 바이트).
function makeWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), '작업 폴더 '));
  const edit = path.join(root, '0101 선크림', '편집');
  fs.mkdirSync(edit, { recursive: true });
  fs.mkdirSync(path.join(root, '0101 선크림', 'work', 'words'), { recursive: true });
  const project = {
    format: 'reels-studio/1', name: 'xhs_v1', date: '0101 선크림', platform: 'xhs', lang: 'zh', style: 'basic',
    sources: { a: 'IMG 1.mp4' }, cuts: [{ name: 'a1', clip: 'a', start: 0, dur: 3 }],
    subs: { position: 'bottom', items: [{ id: 's1', clip: 'a', s: 0, e: 1, text: '你好', ko: '안녕', pos: null }] },
    hook: { text: '', ko: '', until: 2 },
  };
  for (const n of ['xhs_v1', 'xhs_v2']) {
    fs.writeFileSync(path.join(edit, `${n}.mp4`), Buffer.alloc(2048, 1));
    fs.writeFileSync(path.join(edit, `${n}.project.json`), JSON.stringify({ ...project, name: n }));
  }
  fs.writeFileSync(path.join(root, '0101 선크림', 'work', 'words', 'a.json'), JSON.stringify([{ w: '안녕', s: 0, e: 0.5 }]));
  return root;
}

async function withServer(fn) {
  const root = makeWorkspace();
  const server = createStudioServer({ root });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn({ root, base });
  } finally {
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const V2 = encodeURIComponent('0101 선크림/편집/xhs_v2.mp4');
const V1 = encodeURIComponent('0101 선크림/편집/xhs_v1.mp4');
const post = (base, url, body, headers = {}) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base, ...headers }, body: JSON.stringify(body) });

test('lists videos with platform, version and latest flag', () => withServer(async ({ base }) => {
  const res = await fetch(`${base}/api/videos`);
  assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
  const { data } = await res.json();
  const v2 = data.videos.find((v) => v.name === 'xhs_v2');
  const v1 = data.videos.find((v) => v.name === 'xhs_v1');
  assert.equal(v2.platform, 'xhs');
  assert.equal(v2.latest, true);
  assert.equal(v1.latest, false);
}));

test('project bundle has words, styles and platforms', () => withServer(async ({ base }) => {
  const { data } = await (await fetch(`${base}/api/project?video=${V2}`)).json();
  assert.equal(data.project.name, 'xhs_v2');
  assert.equal(data.words.a[0].w, '안녕');
  assert.ok(data.styles.some((s) => s.id === 'basic'));
  assert.equal(data.platforms.xhs.lang, 'zh');
}));

test('saves edits on the latest version only', () => withServer(async ({ root, base }) => {
  const ok = await post(base, `/api/edits?video=${V2}`, { removeWords: [{ clip: 'a', s: 0, e: 0.5 }], style: 'soft-talk' });
  assert.equal(ok.status, 200);
  const saved = JSON.parse(fs.readFileSync(path.join(root, '0101 선크림', '편집', 'xhs_v2.edits.json'), 'utf8'));
  assert.equal(saved.style, 'soft-talk');
  assert.equal(saved.platform, 'xhs');
  const old = await post(base, `/api/edits?video=${V1}`, { style: 'basic' });
  assert.equal(old.status, 409);
}));

test('rejects bad edits, cross-site and missing origin', () => withServer(async ({ base }) => {
  assert.equal((await post(base, `/api/edits?video=${V2}`, { subsPosition: 'left' })).status, 400);
  assert.equal((await post(base, `/api/edits?video=${V2}`, {}, { Origin: 'http://evil.example' })).status, 403);
  const noOrigin = await fetch(`${base}/api/edits?video=${V2}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(noOrigin.status, 403);
}));

test('memo is saved with the cut name', () => withServer(async ({ base }) => {
  const res = await post(base, `/api/feedback?video=${V2}`, { time: 1.2, text: '더 밝게' });
  const { data } = await res.json();
  assert.equal(data.items[0].cut, 'a1');
  assert.equal(data.items[0].done, false);
}));

test('memo written from a cut row keeps that cut name; bad names fall back to time', () => withServer(async ({ base }) => {
  const a = await (await post(base, `/api/feedback?video=${V2}`, { time: 0.1, text: '이 컷 더 길게', cut: 'add-2' })).json();
  assert.equal(a.data.items.at(-1).cut, 'add-2');
  const b = await (await post(base, `/api/feedback?video=${V2}`, { time: 1.2, text: '이상한 이름', cut: '../x' })).json();
  assert.equal(b.data.items.at(-1).cut, 'a1');
}));

test('video list counts edits still waiting', () => withServer(async ({ base }) => {
  await post(base, `/api/edits?video=${V2}`, { removeCuts: [{ cut: 'a1' }], order: ['b1', 'a1'] });
  const { data } = await (await fetch(`${base}/api/videos`)).json();
  assert.equal(data.videos.find((v) => v.id === decodeURIComponent(V2)).editing, 2);
}));

test('saves the current look as a new own style without touching others', () => withServer(async ({ root, base }) => {
  const res = await post(base, '/api/styles', { name: '노랑 상자', base: 'basic', look: { subs: { box: true, boxColor: '#FFE600', color: '#000000' } } });
  assert.equal(res.status, 201);
  const { data } = await res.json();
  assert.equal(data.id, 'my-1');
  const saved = JSON.parse(fs.readFileSync(path.join(root, 'styles', 'my-1', 'style.json'), 'utf8'));
  assert.equal(saved.subs.box, true);
  assert.equal(saved.name, '노랑 상자');
  assert.ok(data.styles.some((s) => s.id === 'my-1'));
  assert.equal((await post(base, '/api/styles', { name: '', base: 'basic' })).status, 400);
  assert.equal((await post(base, '/api/styles', { name: 'x', base: 'basic', look: { subs: { size: 999 } } })).status, 400);
}));

test('project bundle lists fonts and only serves listed, present font files', () => withServer(async ({ root, base }) => {
  const { data } = await (await fetch(`${base}/api/project?video=${V2}`)).json();
  assert.ok(data.fonts.some((f) => f.id === 'jua' && f.have === false));
  assert.equal((await fetch(`${base}/fonts/Jua-Regular.ttf`)).status, 404);
  fs.mkdirSync(path.join(root, 'fonts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'fonts', 'Jua-Regular.ttf'), Buffer.alloc(400_000, 1));
  const ok = await fetch(`${base}/fonts/Jua-Regular.ttf`);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'font/ttf');
  assert.equal((await fetch(`${base}/fonts/${encodeURIComponent('../secret.ttf')}`)).status, 404);
}));

test('video supports range requests and unknown paths 404', () => withServer(async ({ base }) => {
  const res = await fetch(`${base}/video?path=${V2}`, { headers: { Range: 'bytes=0-99' } });
  assert.equal(res.status, 206);
  assert.equal((await res.arrayBuffer()).byteLength, 100);
  assert.equal((await fetch(`${base}/video?path=${encodeURIComponent('../../etc/passwd')}`)).status, 404);
  assert.equal((await fetch(`${base}/proxy?video=${V2}&clip=..`)).status, 400);
}));

test('safeJoin keeps paths inside the workspace', () => {
  const root = path.join(os.tmpdir(), '작업 폴더');
  assert.equal(C.safeJoin(root, '0101/편집/a.mp4'), path.join(root, '0101', '편집', 'a.mp4'));
  assert.equal(C.safeJoin(root, '0101\\편집\\a.mp4'), path.join(root, '0101', '편집', 'a.mp4'));
  assert.throws(() => C.safeJoin(root, '../x'));
  assert.throws(() => C.safeJoin(root, '0101/../../x'));
  assert.equal(C.clipId(0), 'a');
  assert.equal(C.clipId(26), 'aa');
  assert.deepEqual(C.parseVersionName('tiktok_v12'), { platform: 'tiktok', n: 12 });
  assert.equal(C.parseVersionName('v1'), null);
});

test('doctor report hides home folder, user name, emails and keys', () => {
  const { scrub } = require('../doctor.cjs');
  const home = os.homedir();
  const user = os.userInfo().username;
  const out = scrub(`${home}/x a@b.com sk-abcdefghijklmn ${user} ${'A1'.repeat(20)}`);
  assert.ok(!out.includes(home));
  if (user.length > 2) assert.ok(!out.includes(user));
  assert.match(out, /<메일>/);
  assert.equal((out.match(/<키>/g) || []).length, 2);
  assert.equal(scrub('D:\\홍길동 작업\\.venv', 'D:\\홍길동 작업'), '<작업 폴더>\\.venv');
});
