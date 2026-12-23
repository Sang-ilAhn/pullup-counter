// index.html 골격 점검(브라우저 없이): 이름·패널·탭·지운 것 — UI 설계 1-1·2·8절
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8'));
const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));

test('이름은 철봉부대, 옛 이름은 남지 않는다', () => {
  assert.match(html, /<title>철봉부대<\/title>/);
  assert.match(html, /name="apple-mobile-web-app-title" content="철봉부대"/);
  assert.equal(manifest.name, '철봉부대');
  assert.equal(manifest.short_name, '철봉부대');
  assert.match(readme, /^# 철봉부대/);
  assert.match(html, /철봉부대 · 박자에 맞춰 한 개 더/);
  assert.doesNotMatch(html, /턱걸이 박자 카운터/);
  assert.doesNotMatch(readme, /턱걸이 박자 카운터/);
});

test('패널 4개와 하단 탭 막대, 주소 해시는 쓰지 않는다', () => {
  for (const id of ['pWork', 'pBoard', 'pUnit', 'pMe', 'tabs', 'chip', 'hLogin', 'trial', 'warn']) assert.ok(ids.has(id), id);
  assert.match(html, /safe-area-inset-bottom/);
  assert.doesNotMatch(html, /location\.hash|hashchange|history\.(push|replace)State/);
});

test('지운 것: 기록 복사·붙여 넣기·박자 조절기·기본값으로', () => {
  for (const id of ['exp', 'expBox', 'impBox', 'imp', 'impWrap', 'reset', 'o_up', 'o_down']) assert.ok(!ids.has(id), id);
  assert.doesNotMatch(html, /exportText|parseExport|data-d=|class="step"/);
});

test('옮긴 것은 남아 있다: 앞으로 추가될 것·무음 안내·홈 화면 추가', () => {
  assert.match(html, /앞으로 추가될 것/);
  assert.match(html, /무음 모드에서는 소리가 작거나/);
  assert.match(html, /홈 화면에 추가하는 법/);
});

test('나 탭: 신분증·요약·차트·시트 세 종류의 뼈대', () => {
  for (const id of ['idCard', 'kpi', 'chart', 'chartNote', 'ladders', 'leave', 'sickBtn', 'badges', 'hist', 'histMore', 'openSet', 'openHow', 'sSet', 'sHow', 'sQ', 'sQtext']) assert.ok(ids.has(id), id);
  for (const id of ['sSet', 'sHow', 'sQ']) assert.match(html, new RegExp(`id="${id}"[^>]*role="dialog"[^>]*aria-modal="true"`), id);
  assert.match(html, /data-q="rank"/); assert.match(html, /data-q="hobong"/); assert.match(html, /data-q="xp"/);
  assert.match(html, /data-q="leave"/); assert.match(html, /data-q="sick"/);
});

test('나 탭: 잠금 문구·빈 차트 문구·도움말 문구', () => {
  assert.match(html, /기록이 쌓이면 여기에 그려져요/);
  assert.match(html, /달성 시 열림/);
  assert.match(html, /🔒 \$\{s\.id === 'gen' \? '★' : '◇'\} \?\?\?/); // 장교·장성 한 줄(이름·박자·계급 숨김)
  assert.match(html, /이 되면 열려요/);
  assert.match(html, /홈 화면 앱으로 쓰면 로그인이 가장 오래 유지돼요/);
  assert.match(html, /로그인하면 쓸 수 있어요/);
});

test('설정 시트로 옮긴 것: 별명·로그아웃·기록 모두 지우기, 순위 탭에는 남기지 않는다', () => {
  const set = html.slice(html.indexOf('id="sSet"'), html.indexOf('id="sHow"'));
  for (const id of ['voice', 'awake', 'boardNick', 'logout', 'clear']) assert.ok(set.includes(`id="${id}"`), id);
  const board = html.slice(html.indexOf('id="pBoard"'), html.indexOf('id="pUnit"'));
  for (const id of ['boardNick', 'logout']) assert.ok(!board.includes(`id="${id}"`), id);
});

test('옛 요약(연속 칸)·details 설정·도움말은 없다', () => {
  assert.ok(!ids.has('sStreak')); assert.ok(!ids.has('setBox')); assert.ok(!ids.has('help'));
});
