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
