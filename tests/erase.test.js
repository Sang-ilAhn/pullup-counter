// 잘못 저장한 기록 지우기(2026-12-27) — index.html의 「기록 지우기 — 순수 함수」 블록을 꺼내 node에서 실행한다.
// 지움 표시는 행을 지우지 않고 「훈련 0개」로 바꾼 것이다(행을 지우면 다른 휴대폰의 planPush가 되살린다). 화면 동작은 record-safety.test.js가 본다
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PU = require('../game.js');
const PUSync = require('../sync.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cut = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return html.slice(a, b); };
const E = new Function('PU', cut('/* 기록 지우기 — 순수 함수', '/* 기록 지우기 — 순수 함수 끝 */') +
  '\nreturn { isErased, liveSets, erasedCopy, eraseWins, matchErased, erasable };')(PU);

const NOW = Date.parse('2026-12-23T12:00:00+09:00'); // 수요일
const S = (id, o = {}) => ({ id, at: NOW - 3600e3, n: 8, up: 1.5, down: 1.5, mode: 'test', ...o });
const row = (h, o = {}) => ({ id: h.id, user_id: 'u', at: new Date(h.at).toISOString(), mode: h.mode, n: h.n, up: h.up, down: h.down, challenge: false, challenge_ok: false, target: null, xp: 5, ...o });

test('지움 표시는 훈련 0개뿐이다(측정 0개·1개 이상은 지운 것이 아니다)', () => {
  assert.equal(E.isErased(S('a', { mode: 'train', n: 0 })), true);
  assert.equal(E.isErased(S('a', { mode: 'test', n: 0 })), false);
  assert.equal(E.isErased(S('a', { mode: 'train', n: 1 })), false);
  assert.equal(E.isErased(S('a', { mode: undefined, n: 0 })), false); // 옛 기록(mode 없음)은 측정
  assert.equal(E.isErased(null), false);
  assert.deepEqual(E.liveSets([S('a'), S('b', { mode: 'train', n: 0 }), S('c', { mode: 'test', n: 0 })]).map(h => h.id), ['a', 'c']);
  assert.deepEqual(E.liveSets(null), []);
});

test('지운 사본: 개수 0·훈련·서버 경험치 0, 도전 표시는 빼고 id·시각·박자·주인은 그대로(원본은 바꾸지 않는다)', () => {
  const h = S('a', { challenge: true, challengeOk: true, target: 12, owner: 'u', sxp: 15 }), c = E.erasedCopy(h);
  assert.deepEqual(c, { id: 'a', at: h.at, n: 0, up: 1.5, down: 1.5, mode: 'train', owner: 'u', sxp: 0 });
  assert.equal(h.n, 8); assert.equal(h.challenge, true);
});

test('지움 표시가 지우기 전 개수·점수를 모두 없앤다: 최고·계급이 내려가고, 경험치·보급은 0개를 세지 않는다', () => {
  const day = PU.dayKey(NOW), base = [S('old', { n: 6, at: NOW - 86400e3 * 2 }), S('a', { n: 12 })];
  const o = { supplyOf: () => 15 }, before = PU.scoreHistory(base, o), after = PU.scoreHistory([base[0], E.erasedCopy(base[1])], o);
  assert.equal(before.best[0], 12); assert.equal(PU.statusOf(before).label, '상병');
  assert.equal(after.best[0], 6); assert.equal(PU.statusOf(after).label, '이병');
  const r = after.rows.find(x => x.h.id === 'a');
  assert.deepEqual([r.xp, r.base, r.pbx, r.lotx, r.supplyPending], [0, 0, 0, 0, false]);
  assert.equal(PU.todaySets([base[0], E.erasedCopy(base[1])], NOW, o), 0);
  assert.equal(PU.mileage([base[0], E.erasedCopy(base[1])], NOW, 'day').total, 0);
  assert.equal(PU.chartDays([E.erasedCopy(base[1])], NOW, 1)[0].total, 0); assert.equal(day, PU.chartDays([], NOW, 1)[0].day);
});

test('같은 id면 지움 표시가 이긴다(다른 창의 옛 배열이 되살리지 않는다) — 어느 쪽에서 왔든', () => {
  const live = S('a'), gone = E.erasedCopy(live), other = S('b');
  assert.deepEqual(E.eraseWins([live, other], [gone]).map(h => [h.id, h.n]), [['a', 0], ['b', 8]]);
  assert.deepEqual(E.eraseWins([gone, other], [live]).map(h => [h.id, h.n]), [['a', 0], ['b', 8]]);
  assert.deepEqual(E.eraseWins([live], [S('a', { n: 9 })]).map(h => h.n), [8], '지움이 아닌 다른 개수는 건드리지 않는다');
});

test('서버와 맞추기: 다른 휴대폰에서 지운 행은 이 휴대폰도 지움, 이 휴대폰만 지웠으면 열린 주는 다시 보낼 id, 닫힌 주는 서버 값', () => {
  const a = S('a', { owner: 'u' }), b = E.erasedCopy(S('b', { owner: 'u' })), c = E.erasedCopy(S('c', { owner: 'u', at: Date.parse('2026-12-14T09:00:00+09:00') }));
  const rows = [row(a, { mode: 'train', n: 0 }), row(S('b')), row(S('c', { at: c.at }))];
  const m = E.matchErased([a, b, c, S('d')], rows, NOW, PUSync.fromRow);
  assert.deepEqual(m.list.map(h => [h.id, h.n, h.mode]), [['a', 0, 'train'], ['b', 0, 'train'], ['c', 8, 'test'], ['d', 8, 'test']]);
  assert.equal(m.list[0].sxp, 0);
  assert.deepEqual(m.again, ['b']);
  assert.equal(m.list[2].owner, 'u'); assert.equal(m.list[2].sxp, 5);
  const same = E.matchErased([a], [row(a)], NOW, PUSync.fromRow); assert.equal(same.list[0], a); assert.deepEqual(same.again, []);
  const entry = S('e', { mode: 'train', n: 0 }), en = E.matchErased([entry], [row(entry)], NOW, PUSync.fromRow); // 첫날 0개 입대 기록은 서버도 0개
  assert.equal(en.list[0], entry); assert.deepEqual(en.again, []);
});

test('지울 수 있는 기록: 열린 주(다음 주 월요일 끝까지)만, 이미 지운 것은 아니다', () => {
  const mon = Date.parse('2026-12-21T08:00:00+09:00');
  assert.equal(E.erasable(S('a', { at: mon }), Date.parse('2026-12-28T23:59:00+09:00')), true, '다음 주 월요일 밤까지');
  assert.equal(E.erasable(S('a', { at: mon }), Date.parse('2026-12-29T00:00:00+09:00')), false, '다음 주 화요일 0시부터 닫힘');
  assert.equal(E.erasable(E.erasedCopy(S('a', { at: mon })), mon + 1000), false);
  assert.equal(E.erasable(null, mon), false);
});
