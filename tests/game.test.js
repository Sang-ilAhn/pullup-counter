const test = require('node:test');
const assert = require('node:assert/strict');
const PU = require('../game.js');

test('koNum: 한국어 수 읽기', () => {
  assert.equal(PU.koNum(12), '열둘');
  assert.equal(PU.koNum(25), '스물다섯');
  assert.equal(PU.koNum(100), '100');
});

test('eventAt: 준비 10초 뒤 올라가기·내려오기', () => {
  const cfg = { up: 1.5, down: 1.5 };
  assert.deepEqual(PU.eventAt(4, cfg), { t: 10000, type: 'up', n: 0 });
  assert.deepEqual(PU.eventAt(5, cfg), { t: 11500, type: 'down', n: 1 });
});

test('dayKey: 휴대폰 시각 기준 날짜', () => {
  assert.equal(PU.dayKey(new Date(2026, 11, 21, 23, 59).getTime()), '2026-12-21');
});

test('statsOf: 최고 기록은 측정 모드만', () => {
  const at = new Date(2026, 11, 21, 9).getTime();
  const st = PU.statsOf([{ at, n: 20, mode: 'train' }, { at, n: 12, mode: 'test' }], at);
  assert.equal(st.best, 12);
  assert.equal(st.total, 32);
  assert.equal(st.streak, 1);
});

test('weekStart: 월요일 시작', () => {
  const ts = (y, m, d) => new Date(y, m - 1, d, 12).getTime();
  assert.equal(PU.weekStart(ts(2026, 12, 24)), '2026-12-21'); // 목
  assert.equal(PU.weekStart(ts(2026, 12, 27)), '2026-12-21'); // 일
  assert.equal(PU.weekStart(ts(2026, 12, 28)), '2026-12-28'); // 월
});

test('addDays·isWeekend', () => {
  assert.equal(PU.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(PU.isWeekend('2026-12-26'), true);  // 토
  assert.equal(PU.isWeekend('2026-12-28'), false); // 월
});

test('rankIdx: 신분별 계급', () => {
  assert.equal(PU.rankIdx(0, 2), -1);
  assert.equal(PU.rankIdx(0, 12), 3);  // 상병
  assert.equal(PU.rankIdx(1, 8), 1);   // 중사
});

test('unlockedCount: 병장 15 → 부사관, 원사 14 → 장교', () => {
  assert.equal(PU.unlockedCount([14, 0, 0, 0]), 1);
  assert.equal(PU.unlockedCount([15, 0, 0, 0]), 2);
  assert.equal(PU.unlockedCount([15, 14, 0, 0]), 3);
});

test('beatStatus: 박자로 신분 판정, 잠긴 신분과 장교는 제외', () => {
  const s = (up, down, hold) => ({ up, down, hold, mode: 'test' });
  assert.equal(PU.beatStatus(s(1.5, 1.5), 1), 0);
  assert.equal(PU.beatStatus(s(1.5, 3), 1), 0);    // 부사관 잠김 → 병
  assert.equal(PU.beatStatus(s(1.5, 3), 2), 1);    // 부사관
  assert.equal(PU.beatStatus(s(2, 2), 2), 0);      // 영국 해병대 박자 → 병
  assert.equal(PU.beatStatus(s(1, 1), 2), -1);     // 병보다 빠름
  assert.equal(PU.beatStatus(s(1.5, 3, 1), 3), 1); // 장교는 열려 있지 않음 → 부사관
});
