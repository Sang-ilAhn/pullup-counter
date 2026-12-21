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
