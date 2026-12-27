// 순위 탭 「마일리지 순위」(이번 주·이번 달 총 개수, 서버 mileage_board) — game.js 순수 함수와 index.html 화면.
// 경험치 순위(drawBoard·boardRows·boardGap)가 메인이고 그대로다. 마일리지 순위는 따로 받고 따로 실패한다(사용자 2026-12-25)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PU = require('../game.js');
const RC = require('../supabase/functions/rescore/compute.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cut = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return html.slice(a, b); };
const R = (uid, total, o = {}) => ({ uid, nickname: '별' + uid, rank_label: '일병', hobong: 2, total, is_me: false, ...o });

/* 순수 함수 */
test('mileBoardRows: 동점은 같은 번호(1,2,2,4)·공동 표시, total은 숫자, 서버 순서를 바꾸지 않는다', () => {
  const rows = [R('a', '43'), R('b', 30, { is_me: true }), R('c', '30'), R('d', 10)];
  const out = PU.mileBoardRows(rows);
  assert.deepEqual(out.map(r => [r.uid, r.rank, r.tie, r.total]), [['a', 1, false, 43], ['b', 2, true, 30], ['c', 2, true, 30], ['d', 4, false, 10]]);
  assert.equal(rows[0].total, '43'); assert.ok(!('rank' in rows[0])); // 입력은 그대로
  assert.deepEqual(PU.mileBoardRows([]), []);
});

test('mileBoardRows: 10명 넘으면 경험치 순위와 같은 방식(위 3명 + 나 앞뒤 2명 + ⋯)으로 줄인다', () => {
  const rows = Array.from({ length: 14 }, (_, i) => R('u' + i, 100 - i * 5, { is_me: i === 8 }));
  const shape = list => list.map(r => (r.gap ? '…' : r.uid + ':' + r.rank));
  const same = PU.boardRows(rows.map(r => ({ ...r, xp: r.total })));
  assert.deepEqual(shape(PU.mileBoardRows(rows)), shape(same));
  assert.deepEqual(shape(PU.mileBoardRows(rows)), ['u0:1', 'u1:2', 'u2:3', '…', 'u6:7', 'u7:8', 'u8:9', 'u9:10', 'u10:11', '…']);
  assert.equal(PU.mileBoardRows(rows.slice(0, 10)).length, 10); // 10명까지는 모두
});

test('mileBoardGap: 한 칸 위까지 n개 · 1위와 2위 차이 · 공동 1위 · 혼자면 비교 없음 · 0개는 첫 세트 안내', () => {
  const me = (t, o) => R('me', t, { is_me: true, ...o });
  assert.equal(PU.mileBoardGap([R('a', 43), R('b', 43), me(30), R('c', 10)], 'week'), '한 칸 위까지 13개');
  assert.equal(PU.mileBoardGap([R('a', 43), me(40), R('b', 40)], 'month'), '한 칸 위까지 3개'); // 같은 개수는 건너뛰고 더 많은 사람과
  assert.equal(PU.mileBoardGap([me('52'), R('a', '43')], 'week'), '1위예요 · 2위와 9개 차이');
  assert.equal(PU.mileBoardGap([me(43), R('a', 43)], 'week'), '공동 1위예요');
  assert.equal(PU.mileBoardGap([me(12)], 'week'), '');
  assert.equal(PU.mileBoardGap([R('a', 43), me(0)], 'week'), '이번 주 첫 세트를 기다려요');
  assert.equal(PU.mileBoardGap([me(0)], 'month'), '이번 달 첫 세트를 기다려요');
  assert.equal(PU.mileBoardGap([R('a', 43)], 'week'), ''); // 내 줄이 없으면 말하지 않는다
  assert.equal(PU.mileBoardGap([], 'week'), '');
});

test('마일리지 순위 함수는 서버 지문에 들지 않고(비열거), 경험치 순위 함수는 그대로 열거된다', () => {
  const server = ['compute.js', 'index.ts'].map(f => fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'rescore', f), 'utf8')).join('\n');
  for (const k of ['mileBoardRows', 'mileBoardGap']) {
    assert.equal(typeof PU[k], 'function', k);
    assert.ok(!Object.keys(PU).includes(k), k);
    assert.doesNotMatch(server, new RegExp(`\\b${k}\\b`), k);
  }
  for (const k of ['boardRows', 'boardGap']) assert.ok(Object.keys(PU).includes(k), k);
  assert.equal(RC.fingerprint(PU), RC.fingerprint(Object.fromEntries(Object.keys(PU).map(k => [k, PU[k]])))); // 지문은 열거 속성만 본다
});

/* 화면: 가짜 $·PUSync로 index.html의 순위 블록(경험치 순위 + 마일리지 순위)을 실행한다 */
const defer = () => { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; };
const tick = () => new Promise(r => setImmediate(r));
function board({ user = { id: 'u-me' }, prof = { nickname: '나' }, loaded = true, lb, mb } = {}) {
  const els = {};
  const el = () => {
    const cls = new Set(), attrs = {};
    return { textContent: '', innerHTML: '', style: {}, attrs, cls, value: '', setAttribute: (k, v) => { attrs[k] = String(v); },
      classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); } } };
  };
  const $ = id => els[id] || (els[id] = el());
  $('mileBox').cls.add('hidden'); // index.html의 처음 상태
  $('mbUnits').children = ['week', 'month'].map(u => Object.assign(el(), { dataset: { u } }));
  const pend = [];
  const PUSync = { user, leaderboard: lb || (async () => []),
    mileageBoard: mb === undefined ? (unit => { const d = defer(); pend.push({ unit, ...d }); return d.p; }) : mb };
  const escLine = cut('const esc = ', '\n');
  const code = `${escLine}\nlet tab = 'Board', profile = P.prof, profLoaded = P.loaded, boardSeq = 0;\n` + cut('const fmtMD', "$('login').onclick") +
    '\nreturn { drawBoard, drawMileBoard, set(o) { if ("tab" in o) tab = o.tab; if ("profile" in o) profile = o.profile; if ("profLoaded" in o) profLoaded = o.profLoaded; } };';
  const api = new Function('PU', '$', 'PUSync', 'plateSvg', 'emblemSvg', 'P', code)(PU, $, PUSync, () => '', () => '', { prof, loaded });
  const click = u => { const b = $('mbUnits').children.find(x => x.dataset.u === u); $('mbUnits').onclick({ target: { closest: () => b } }); };
  const pressed = () => $('mbUnits').children.map(b => b.attrs['aria-pressed']);
  const shown = () => !$('mileBox').cls.has('hidden');
  return { $, PUSync, pend, click, pressed, shown, ...api };
}
const rowsOf = list => list.map(([uid, total, me]) => R(uid, total, { is_me: !!me, nickname: uid }));

test('화면: 처음에는 숨겨 두고 응답이 오면 보인다 — 기본 이번 주, 줄 = 순위·별명·계급·「n개」, 내 줄 강조', async () => {
  const s = board();
  s.drawBoard();
  assert.equal(s.shown(), false); // 응답 전에는 펼치지 않는다(함수가 없는 서버에서 깜빡이지 않게)
  assert.deepEqual(s.pend.map(x => x.unit), ['week']);
  assert.deepEqual(s.pressed(), ['true', 'false']);
  s.pend[0].res(rowsOf([['가', 43], ['나', 30, true], ['다', 30], ['라', 10]]));
  await tick();
  assert.equal(s.shown(), true);
  const h = s.$('mileBoard').innerHTML;
  assert.deepEqual([...h.matchAll(/<span class="rk"><b>(\d+)<\/b>/g)].map(m => Number(m[1])), [1, 2, 2, 4]);
  assert.equal((h.match(/<small>공동<\/small>/g) || []).length, 2);
  assert.match(h, /<li class="me">[^]*?<bdi>나<\/bdi> \(나\)[^]*?<bdi>일병<\/bdi>[^]*?<b>30<\/b>개<\/span><\/li>/);
  assert.match(h, /<b>43<\/b>개/);
  assert.equal(s.$('mileGap').textContent, '한 칸 위까지 13개');
});

test('화면: 이번 달 전환 — aria-pressed와 요청 기간, 0개면 「이번 달 첫 세트를 기다려요」', async () => {
  const s = board();
  s.drawBoard(); s.pend[0].res(rowsOf([['가', 43], ['나', 0, true]])); await tick();
  assert.equal(s.$('mileGap').textContent, '이번 주 첫 세트를 기다려요');
  assert.match(s.$('mileBoard').innerHTML, /<b>0<\/b>개/);
  s.click('month');
  assert.deepEqual(s.pressed(), ['false', 'true']);
  assert.equal(s.pend[1].unit, 'month');
  assert.match(s.$('mileBoard').innerHTML, /불러오는 중/); // 이미 보이던 구역은 바로 바뀐 기간을 알린다(지난 기간 목록을 남기지 않음)
  s.pend[1].res(rowsOf([['나', 0, true]])); await tick();
  assert.equal(s.$('mileGap').textContent, '이번 달 첫 세트를 기다려요');
});

test('화면 경합: 전환을 빠르게 누르면 마지막 선택의 응답만 그린다(늦게 온 응답은 버림)', async () => {
  const s = board();
  s.drawBoard(); s.click('month'); s.click('week');
  assert.deepEqual(s.pend.map(x => x.unit), ['week', 'month', 'week']);
  assert.deepEqual(s.pressed(), ['true', 'false']);
  s.pend[2].res(rowsOf([['주', 7, true]])); await tick();
  s.pend[1].res(rowsOf([['달', 99, true]])); await tick();   // 늦게 온 이번 달
  s.pend[0].res(rowsOf([['옛주', 1, true]])); await tick();   // 늦게 온 첫 요청
  assert.match(s.$('mileBoard').innerHTML, /<bdi>주<\/bdi>/);
  assert.doesNotMatch(s.$('mileBoard').innerHTML, /달|옛주/);
  assert.deepEqual(s.pressed(), ['true', 'false']);
});

test('화면 경합: 늦게 온 오류도 최신 목록을 덮지 않는다', async () => {
  const s = board();
  s.drawBoard(); s.click('month');
  s.pend[1].res(rowsOf([['달', 9, true]])); await tick();
  s.pend[0].rej(Object.assign(new Error('x'), { code: 'PGRST202' })); await tick();
  assert.equal(s.shown(), true);
  assert.match(s.$('mileBoard').innerHTML, /<bdi>달<\/bdi>/);
});

test('화면: 서버에 함수가 없으면(PGRST202) 구역을 숨기고 경험치 순위는 그대로 그린다', async () => {
  const s = board({ lb: async () => [{ uid: 'x', nickname: '경험', rank_label: '상병', hobong: 3, badge: '-', xp: 40, reached_at: null, is_me: true, pb_week: false }],
    mb: async () => { throw Object.assign(new Error('Could not find the function public.mileage_board(unit)'), { code: 'PGRST202' }); } });
  await s.drawBoard(); await tick();
  assert.equal(s.shown(), false);
  assert.equal(s.$('mileBoard').innerHTML, '');
  assert.match(s.$('board').innerHTML, /<bdi>경험<\/bdi>/);
  assert.equal(s.$('boardGap').textContent, '1위예요');
});

test('화면: 그 밖의 오류·오프라인은 짧은 안내(구역은 보임), 함수가 동기로 던져도 경험치 순위는 멀쩡', async () => {
  for (const err of [Object.assign(new Error('boom'), { code: '42501' }), new TypeError('Failed to fetch')]) {
    const s = board({ lb: async () => [{ uid: 'x', nickname: '경험', rank_label: '', hobong: 1, badge: '-', xp: 5, reached_at: null, is_me: true }], mb: async () => { throw err; } });
    await s.drawBoard(); await tick();
    assert.equal(s.shown(), true);
    assert.equal(s.$('mileBoard').innerHTML, '<li class="empty">연결되면 보여 드려요.</li>');
    assert.equal(s.$('mileGap').textContent, '');
    assert.match(s.$('board').innerHTML, /<bdi>경험<\/bdi>/);
  }
  const sync = board({ lb: async () => [{ uid: 'x', nickname: '경험', xp: 5, is_me: true }], mb: () => { throw new Error('sync'); } });
  await sync.drawBoard(); await tick();
  assert.match(sync.$('board').innerHTML, /<bdi>경험<\/bdi>/);
  const old = board({ lb: async () => [{ uid: 'x', nickname: '경험', xp: 5, is_me: true }], mb: null }); // 옛 sync.js(함수 없음)
  delete old.PUSync.mileageBoard;
  await old.drawBoard(); await tick();
  assert.equal(old.shown(), false);
  assert.match(old.$('board').innerHTML, /<bdi>경험<\/bdi>/);
});

test('화면: 로그인 전·별명 전·프로필 불러오는 중에는 구역 전체를 숨기고 서버를 부르지 않는다', async () => {
  for (const o of [{ user: null }, { prof: null }, { loaded: false, prof: null }]) {
    const s = board(o);
    await s.drawBoard(); await tick();
    assert.equal(s.shown(), false, JSON.stringify(o));
    assert.equal(s.pend.length, 0, JSON.stringify(o));
  }
});

test('화면: 로그아웃하면 목록을 지우고 숨기며, 그 뒤에 온 예전 계정의 응답은 버린다', async () => {
  const s = board();
  s.drawBoard(); s.pend[0].res(rowsOf([['남', 50], ['나', 10, true]])); await tick();
  assert.equal(s.shown(), true);
  s.click('month');                       // 요청이 떠 있는 동안
  s.PUSync.user = null; s.set({ profile: null, profLoaded: false });
  s.drawBoard();                          // drawAuth → drawBoard
  assert.equal(s.shown(), false);
  assert.equal(s.$('mileBoard').innerHTML, ''); assert.equal(s.$('mileGap').textContent, '');
  s.pend[1].res(rowsOf([['남', 70], ['나', 10, true]])); await tick();
  assert.equal(s.shown(), false);
  assert.equal(s.$('mileBoard').innerHTML, '');
});

test('화면: 다시 그리기 전에 계정이 바뀌어도 예전 계정의 응답은 그리지 않는다', async () => {
  const s = board();
  s.drawBoard();
  s.PUSync.user = { id: 'u-other' };     // 다시 그리기 전에 응답이 먼저 오는 경우
  s.pend[0].res(rowsOf([['남', 50], ['나', 10, true]])); await tick();
  assert.equal(s.shown(), false);
  assert.equal(s.$('mileBoard').innerHTML, '');
});

test('화면: 순위 탭이 아니면 마일리지도 부르지 않는다(경험치 순위와 같은 정책)', async () => {
  const s = board();
  s.set({ tab: 'Me' });
  await s.drawBoard();
  assert.equal(s.pend.length, 0);
});

test('화면: 별명·계급은 esc로 — 태그가 그대로 글자로 나온다', async () => {
  const s = board();
  s.drawBoard();
  s.pend[0].res([R('x', 5, { nickname: '<img src=x onerror=alert(1)>', rank_label: '"><script>1</script>', is_me: true })]); await tick();
  const h = s.$('mileBoard').innerHTML;
  assert.doesNotMatch(h, /<img|<script/);
  assert.match(h, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(h, /&quot;&gt;&lt;script&gt;1&lt;\/script&gt;/);
});

test('화면: 10명 넘으면 줄임표 줄', async () => {
  const s = board();
  s.drawBoard();
  s.pend[0].res(Array.from({ length: 13 }, (_, i) => R('u' + i, 100 - i, { is_me: i === 9 }))); await tick();
  assert.equal((s.$('mileBoard').innerHTML.match(/<li class="gap" aria-hidden="true">⋯<\/li>/g) || []).length, 2);
});

/* 정적 구조·도움말 */
test('순위 탭 구조: 경험치 순위가 맨 위(그대로), 마일리지 순위는 boardNote 뒤 — 제목·?·이번 주/이번 달(기본 주)·목록·아래 줄', () => {
  const b = cut('id="pBoard"', 'id="pUnit"');
  const note = b.indexOf('id="boardNote"'), box = b.indexOf('id="mileBox"');
  assert.ok(b.indexOf('이번 주 경험치 순위') < b.indexOf('id="board"') && note > 0 && box > note);
  const m = b.slice(box);
  assert.match(m, /^id="mileBox" class="hidden">/);
  assert.match(m, /<h2>마일리지 순위 <button class="q" data-q="mileboard" aria-label="마일리지 순위 설명">\?<\/button><\/h2>/);
  assert.match(m, /class="modes" id="mbUnits" role="group" aria-label="마일리지 순위 기간"/);
  assert.deepEqual([...m.matchAll(/data-u="(\w+)" aria-pressed="(\w+)">([^<]+)</g)].map(x => [x[1], x[2], x[3]]), [['week', 'true', '이번 주'], ['month', 'false', '이번 달']]);
  for (const id of ['mileBoard', 'mileGap']) assert.ok(m.includes(`id="${id}"`), id);
  assert.match(cut('async function drawBoard()', '/* 마일리지 순위'), /^async function drawBoard\(\) \{\r?\n  drawMileBoard\(\);/); // 경험치 순위와 따로 받는다(기다리지 않음)
});

test('도움말 mileboard: 무엇을 세는지·경험치와 무관·상한 없음·합계로 그날 개수를 짐작할 수 있음(정직하게)·메인 순위는 경험치', () => {
  const helpHtml = new Function('PU', 'plateSvg', cut('function helpHtml(key)', "document.addEventListener('click'") + '\nreturn helpHtml;')(PU, () => '');
  const { title, html: h } = helpHtml('mileboard');
  assert.equal(title, '마일리지 순위');
  for (const t of ['측정·훈련·도전', '총 개수', '경험치·계급과 상관없', '상한이 없', '무리하지', '메인 순위는 경험치', '월요일', '1일']) assert.ok(h.includes(t), t);
  // 검토 2026-12-25: 「개인 기록을 지키려고 뺐어요」는 월요일·1일·한 세트뿐인 주에는 사실이 아니었다
  assert.ok(h.includes('동료에게는 이번 주·이번 달 합계가 보여요. 월요일이나 1일처럼 기록이 적을 때는 그날 한 개수를 짐작할 수 있어요'));
  assert.doesNotMatch(h, /지키려고|보호/);
  assert.equal(PU.helpText('mileboard'), ''); // helpText(지문에 듦)는 건드리지 않는다
});

// 검토 2026-12-25: 새 index.html이 옛 game.js·sync.js(마일리지 순위 함수 없음)와 섞여도 한 번 다시 불러오게
test('판 섞임 가드: 마일리지 순위 함수(PU.mileBoardRows·mileBoardGap, PUSync.mileageBoard)·「내 위치」 함수(norwayLine·marineGoal·peerLine)가 없으면 한 번만 다시 불러온다', () => {
  const guard = cut('// 그래도 판이 섞였으면', '</script>');
  const run = (PUo, Syncv, stale) => {
    const ss = { m: stale ? { 'pu.stale': '1' } : {}, getItem(k) { return this.m[k] || null; }, setItem(k, v) { this.m[k] = v; }, removeItem(k) { delete this.m[k]; } };
    let reloads = 0;
    const w = { PU: PUo, PUSync: Syncv };
    new Function('window', 'PU', 'PUSync', 'sessionStorage', 'location', guard)(w, PUo, Syncv, ss, { reload: () => reloads++ });
    return { reloads, stale: ss.m['pu.stale'] || null };
  };
  const full = { RULE_V2: {}, mileBoardRows() {}, mileBoardGap() {}, norwayLine() {}, marineGoal() {}, peerLine() {} }, sync = { pullProfile() {}, mileageBoard() {}, recheck() {}, eraseSet() {} };
  assert.deepEqual(run(full, sync, false), { reloads: 0, stale: null });
  assert.deepEqual(run(full, sync, true), { reloads: 0, stale: null }); // 맞으면 표시를 지운다
  for (const [p, q, name] of [...['mileBoardRows', 'mileBoardGap', 'norwayLine', 'marineGoal', 'peerLine'].map(k => [{ ...full, [k]: undefined }, sync, k]), [full, { pullProfile() {}, recheck() {}, eraseSet() {} }, 'mileageBoard'], [full, { pullProfile() {}, mileageBoard() {}, eraseSet() {} }, 'recheck'], [full, { pullProfile() {}, mileageBoard() {}, recheck() {} }, 'eraseSet']]) {
    assert.deepEqual(run(p, q, false), { reloads: 1, stale: '1' }, name);
    assert.deepEqual(run(p, q, true), { reloads: 0, stale: '1' }, name + ' 두 번째는 다시 부르지 않음');
  }
  for (const k of ['norwayLine', 'marineGoal']) assert.equal(typeof PU[k], 'function', k);
  const real = require('../sync.js');
  assert.equal(typeof PU.mileBoardRows, 'function'); assert.equal(typeof PU.mileBoardGap, 'function'); assert.equal(typeof real.mileageBoard, 'function'); assert.equal(typeof real.eraseSet, 'function'); // 실제 파일은 통과
});
