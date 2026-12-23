// 근속 각인판 단계(UI 설계 16절): 1~9 구리, 10~24 은, 25~49 금, 50 이상 빨강
const test = require('node:test');
const assert = require('node:assert/strict');
const PU = require('../game.js');

test('hobongTier: 경계 호봉', () => {
  const t = PU.hobongTier;
  assert.deepEqual([1, 9].map(t), ['copper', 'copper']);
  assert.deepEqual([10, 24].map(t), ['silver', 'silver']);
  assert.deepEqual([25, 49].map(t), ['gold', 'gold']);
  assert.deepEqual([50, 120].map(t), ['red', 'red']);
  assert.equal(t(0), 'copper'); // 방어: 호봉은 1 이상이지만 0이 와도 구리
});
