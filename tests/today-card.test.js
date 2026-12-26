// 오늘 카드: 세트 체크칸(네모 + 개수)·보급 상자 상태 — index.html의 순수 함수 블록을 꺼내 node에서 실행한다
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PU = require('../game.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cut = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return html.slice(a, b); };
const T = new Function('PU', cut('/* 오늘 카드 — 순수 함수', '/* 오늘 카드 — 순수 함수 끝 */') +
  '\nreturn { setBoxes, boxesHtml, testCard, proCount, proHtml, PRO_SLOTS, supplyBox, supplyOdds, crateSvg };')(PU);

// 2027-01-11(월) 평일, 2027-01-09(토) 주말. KST 정오 무렵 시각
const at = (day, h = 12, m = 0) => Date.parse(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+09:00`);
const S = (day, n, o = {}) => Object.assign({ id: `${day}-${n}-${o.h || 12}-${o.m || 0}`, at: at(day, o.h, o.m), n, up: 2, down: 2, mode: 'test' }, o);
const WD = '2027-01-11', WE = '2027-01-09';

test('체크칸: 오늘 한 세트는 시간순으로 그 개수, 나머지는 빈칸', () => {
  const sc = PU.scoreHistory([S(WD, 7, { h: 18 }), S(WD, 8, { h: 9 })], {});
  assert.deepEqual(T.setBoxes(sc, WD, 3), [8, 7, null]);
  assert.deepEqual(T.setBoxes(PU.scoreHistory([], {}), WD, 3), [null, null, null]);
});

test('체크칸: 0개 세트·다른 날 세트·하루 한도를 넘은 넷째 세트는 칸을 채우지 않는다', () => {
  const sc = PU.scoreHistory([S(WD, 0, { h: 8 }), S('2027-01-08', 9), S(WD, 5, { h: 9 }), S(WD, 5, { h: 10 }), S(WD, 5, { h: 11 }), S(WD, 5, { h: 13 })], {});
  assert.deepEqual(T.setBoxes(sc, WD, 3), [5, 5, 5]);
});

test('체크칸 마크업: 채운 칸에 개수, 다음 칸 하나만 강조, 빈칸은 단추, 화면 낭독용 요약', () => {
  const h = T.boxesHtml([8, null, null], { n: 10 });
  assert.equal((h.match(/class="ck on"/g) || []).length, 1); assert.equal((h.match(/class="ck next"/g) || []).length, 1); assert.equal((h.match(/class="ck"/g) || []).length, 1);
  assert.equal((h.match(/<button/g) || []).length, 2); assert.match(h, /<\/svg>8개<\/span>/); assert.match(h, /<\/svg>지금 10개<\/button>/); assert.match(h, /<\/svg>3세트<\/button>/);
  assert.match(h, /오늘 1\/3세트: 8개/);
  assert.doesNotMatch(h, /[●○]/); // 동그라미 표기는 쓰지 않는다
  assert.doesNotMatch(T.boxesHtml([8, null, null], { calm: true }), /next/); // 밤에는 숨 쉬지 않는다
  assert.doesNotMatch(T.boxesHtml([1, 2, 3]), /next|<button/);
  assert.equal((T.boxesHtml([1, 2, null], { fresh: 1 }).match(/fresh/g) || []).length, 1);
});

test('단백질 칸: 날이 바뀌거나 값이 깨지면 0, 두 칸까지, 다음 칸은 하나', () => {
  assert.equal(T.proCount({ day: WD, n: 1 }, WD), 1); assert.equal(T.proCount({ day: WE, n: 2 }, WD), 0); assert.equal(T.proCount({ day: WD, n: 99 }, WD), T.PRO_SLOTS);
  for (const bad of [null, undefined, 'x', {}, { day: WD, n: 'a' }, { day: WD, n: -3 }]) assert.equal(T.proCount(bad, WD), 0);
  const h = T.proHtml(1); assert.equal((h.match(/aria-pressed="true"/g) || []).length, 1); assert.equal((h.match(/ next/g) || []).length, 1); assert.doesNotMatch(h, /lead/);
  assert.match(T.proHtml(0, { lead: true }), /next lead/); assert.doesNotMatch(T.proHtml(2, { lead: true }), /next|lead/);
});

test('보급 상자: 문턱 전에는 진행(오늘 합/문턱)', () => {
  // 측정 전 훈련 3개: 문턱 6, 진행 3
  const b = T.supplyBox(PU.scoreHistory([S(WD, 3, { mode: 'train' })], { supplyOf: () => 15 }), WD, true, false);
  assert.equal(b.state, 'wait'); assert.equal(b.need, 6); assert.equal(b.have, 3);
  // 첫 측정 4개는 그 자체로 최고 4 → 문턱 4라 바로 상자가 온다
  assert.equal(T.supplyBox(PU.scoreHistory([S(WD, 4)], { supplyOf: () => 15 }), WD, true, false).state, 'ready');
  // 최고 10개인 사람이 오늘 훈련 2개 + 2개: 문턱 6, 진행 4
  const hist = [S('2027-01-04', 10), S(WD, 2, { h: 9, mode: 'train' }), S(WD, 2, { h: 10, mode: 'train' })];
  const w = T.supplyBox(PU.scoreHistory(hist, { supplyOf: () => 15 }), WD, true, false);
  assert.equal(w.state, 'wait'); assert.equal(w.need, 6); assert.equal(w.have, 4);
});

test('보급 상자: 값이 정해졌고 이 휴대폰에서 아직 안 열었으면 ready, 열었으면 got', () => {
  const sc = PU.scoreHistory([S(WD, 8)], { supplyOf: () => 25 });
  assert.deepEqual(T.supplyBox(sc, WD, true, false).state, 'ready');
  assert.equal(T.supplyBox(sc, WD, true, false).v, 25);
  assert.equal(T.supplyBox(sc, WD, true, true).state, 'got');
  assert.equal(T.supplyBox(sc, WD, undefined, false).state, 'ready'); // 생략 = 아는 것으로 본다(supplyLine과 같음)
});

test('보급 상자: 값을 아직 모르면(로그인 전·연결 전) closed — 열 수 없다', () => {
  assert.equal(T.supplyBox(PU.scoreHistory([S(WD, 8)], {}), WD, true, false).state, 'closed');
  const sc = PU.scoreHistory([S(WD, 8)], { supplyOf: () => 15 });
  assert.equal(T.supplyBox(sc, WD, 'login', false).state, 'closed');
  assert.equal(T.supplyBox(sc, WD, false, false).line, '보급 상자는 연결되면 열려요');
});

test('보급 상자: 주말은 +10 고정이라 로그인 전에도 열 수 있고, 후보는 +10 한 줄', () => {
  const b = T.supplyBox(PU.scoreHistory([S(WE, 8)], {}), WE, 'login', false);
  assert.equal(b.state, 'ready'); assert.equal(b.v, 10); assert.equal(b.weekend, true);
  assert.deepEqual(T.supplyOdds(true), [{ v: 10, note: '주말 보급' }]);
});

test('보급 상자: 평일 후보는 규칙의 값(+10·+15·+25) 그대로이고 확률 숫자는 내보내지 않는다', () => {
  const o = T.supplyOdds(false);
  assert.deepEqual(o.map(x => x.v), PU.RULE_V2.supply.map(([, v]) => v));
  assert.equal(o[o.length - 1].note, '보급의 날');
  assert.ok(o.every(x => !('p' in x)));
});

test('보급 상자: 받을 수 없는 날은 none(이유 문구 그대로)', () => {
  const b = T.supplyBox(PU.scoreHistory([S(WD, 8)], { supplyOf: () => 15, sick: [{ start: WD, end: null }] }), WD, true, false);
  assert.equal(b.state, 'none'); assert.equal(b.line, '오늘은 보급이 없어요 · 부상 휴가 중');
});

test('상자 그림: 닫힘·열림 모두 SVG, 열림에만 새는 빛', () => {
  assert.match(T.crateSvg(40), /^<span class="crate"><svg width="40"/);
  assert.doesNotMatch(T.crateSvg(40), /<ellipse/);
  assert.match(T.crateSvg(40, true), /<ellipse/);
});

test('측정 모드 카드: 최고 + 1에 도전, 박자 도전 목표, 첫 기록, 이미 잰 날은 훈련으로 안내', () => {
  assert.deepEqual(T.testCard({ best: 12, goal: 0, measured: false }), { push: '지금 최고는 12개. 13개에 도전하라.', sub: '측정한 개수도 오늘 훈련 1세트로 기록돼요' });
  assert.equal(T.testCard({ best: 12, goal: 9, measured: false }).push, '박자 도전. 목표는 9개다.');
  assert.equal(T.testCard({ best: 0, goal: 0, measured: false }).push, '이 박자의 첫 기록을 남겨라.');
  assert.doesNotMatch(T.testCard({ best: 12, goal: 9, measured: true }).push, /도전|목표/);
  const h = T.boxesHtml([8, null, null], { n: 10, label: '측정하기' }); assert.match(h, /<\/svg>측정하기<\/button>/); assert.doesNotMatch(h, /지금/);
  assert.doesNotMatch(T.boxesHtml([null, null, null], { label: '측정하기', calm: true }), /측정하기/); // 밤에는 권하지 않는다
});
