// 복귀 첫 주 권장 낮추기(2026-12-27, 화면만 — 경험치 규칙은 그대로): 마지막 운동에서 KST 날짜로 14일 이상 지났으면 복귀,
// 복귀한 날부터 7일(첫날 포함) 권장 개수 = max(1, 최고의 절반 반올림)이되 평소 권장보다 크지 않게.
// index.html의 「오늘 카드 — 순수 함수」 블록과 오늘 카드(drawToday)를 꺼내 실행한다
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PU = require('../game.js');
const Q = require('../quotes.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cut = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return html.slice(a, b); };
const PURE = cut('/* 오늘 카드 — 순수 함수', '/* 오늘 카드 — 순수 함수 끝 */');
const T = new Function('PU', PURE + '\nreturn { backStart, todaySuggest, backCard, restOf, trainStart };')(PU);

const at = (day, h = 12) => PU.kts(day, h, 0);
let seq = 0;
const S = (day, n, mode = 'test', h = 12) => ({ id: 'c' + String(++seq).padStart(4, '0'), at: at(day, h), n, up: 1.5, down: 1.5, mode });
const sc = hist => PU.scoreHistory(hist, {});
const BEST12 = '2026-12-01'; // 이날 측정 12개(평소 권장 10, 복귀 권장 6)

test('복귀 판정 경계: 마지막 운동에서 13일이면 아니고 14일이면 복귀(아직 안 돌아온 오늘을 첫날로)', () => {
  const h = [S(BEST12, 12)];
  assert.equal(T.backStart(h, '2026-12-14'), null, '13일');
  assert.equal(T.backStart(h, '2026-12-15'), '2026-12-15', '14일');
  assert.deepEqual(T.todaySuggest(h, sc(h), '2026-12-14', null), { sg: 10, back: null });
  assert.deepEqual(T.todaySuggest(h, sc(h), '2026-12-15', null), { sg: 6, back: '2026-12-15' });
});

test('복귀 첫 주는 돌아온 날부터 7일(첫날 포함): 7일째까지 낮춘 권장, 8일째부터 평소', () => {
  const h = [S(BEST12, 12), S('2026-12-15', 6, 'train')]; // 14일 빈 뒤 12-15에 돌아옴
  assert.equal(T.backStart(h, '2026-12-15'), '2026-12-15');
  assert.equal(T.todaySuggest(h, sc(h), '2026-12-21', null).sg, 6, '7일째');
  assert.deepEqual(T.todaySuggest(h, sc(h), '2026-12-22', null), { sg: 10, back: null }, '8일째');
  const h2 = [...h, S('2026-12-17', 6, 'train'), S('2026-12-20', 7, 'train')]; // 복귀 주 안에서 더 해도 첫날은 그대로
  assert.equal(T.backStart(h2, '2026-12-21'), '2026-12-15'); assert.equal(T.backStart(h2, '2026-12-22'), null);
});

test('지운 기록(훈련 0개)·0개 측정은 마지막 운동이 아니다 — 쉰 날을 줄이지 않는다', () => {
  const h = [S(BEST12, 12), S('2026-12-10', 0, 'train'), S('2026-12-12', 0, 'test')];
  assert.equal(T.backStart(h, '2026-12-15'), '2026-12-15');
});

test('복귀 권장 = max(1, 최고의 절반 반올림), 평소 권장(최고 − 2)보다 크지 않게', () => {
  for (const [best, want] of [[12, 6], [13, 7], [3, 1], [2, 1], [1, 1], [5, 3]]) {
    const h = [S(BEST12, best)];
    assert.equal(T.todaySuggest(h, sc(h), '2026-12-20', null).sg, Math.min(PU.trainSuggest(sc(h)), want), String(best));
    assert.ok(T.todaySuggest(h, sc(h), '2026-12-20', null).sg <= PU.trainSuggest(sc(h)));
    assert.ok(T.todaySuggest(h, sc(h), '2026-12-20', null).sg >= 1);
  }
});

test('측정 기록이 없는 사람(첫 측정 전)에게는 복귀를 쓰지 않는다 · 쉬는 날은 권장 0이 이긴다 · 처음 쓰는 사람은 복귀가 아니다', () => {
  const tr = [S(BEST12, 8, 'train')];
  assert.deepEqual(T.todaySuggest(tr, sc(tr), '2026-12-20', null), { sg: 0, back: null });
  const h = [S(BEST12, 12)], rest = T.restOf('2026-12-21', [], ['2026-12-21'], new Set());
  assert.deepEqual(T.todaySuggest(h, sc(h), '2026-12-21', rest), { sg: 0, back: null });
  assert.equal(T.backStart([S('2026-12-20', 5)], '2026-12-20'), null);
  assert.equal(T.backStart([], '2026-12-20'), null);
});

test('복귀 문구: 채운 칸에 따라 자연스럽게, 측정 모드는 몸 풀기, 다 채우면 평소 완수 문구(null)', () => {
  const P = o => T.backCard({ sets: 0, slots: 3, n: 6, sg: 6, test: false, ...o });
  assert.deepEqual(P(), { push: '다시 왔다. 오늘은 6개면 충분하다.', sub: '복귀 첫 주 · 훈련 6개 × 3세트' });
  assert.notEqual(P({ sets: 1 }).push, P().push); assert.notEqual(P({ sets: 2 }).push, P({ sets: 1 }).push);
  for (const s of [0, 1, 2]) { assert.match(P({ sets: s }).push, /6개/); assert.doesNotMatch(P({ sets: s }).push, /도전|최고/); }
  assert.equal(P({ test: true }).push, '이번 주는 몸 풀기다. 측정은 다음 주에.');
  assert.equal(P({ sets: 3 }), null);
});

/* 오늘 카드(drawToday)를 가짜 화면에서 실행 — rest-day.test.js와 같은 방식 */
function today({ hist, sick = [], leaves = [], now, mode = 'train' }) {
  const els = {};
  const $ = id => els[id] || (els[id] = { textContent: '', innerHTML: '', style: {}, cls: new Set(), classList: { toggle(c, on) { if (on) this.o.cls.add(c); else this.o.cls.delete(c); } } });
  const src = PURE + cut('const htmlSeen = {};', "$('tPro').onclick") + cut('const measuredToday', '\n') + cut('function drawToday(now, sc)', '/* 내 위치 — 화면');
  const HOL = new Set(), ropts = () => ({ sick, holidays: HOL, supplyOf: () => undefined });
  const store = { get: (k, d) => d }, cfg = { mode, pro: true };
  const drawToday = new Function('PU', '$', 'hist', 'sick', 'leaves', 'HOL', 'cfg', 'store', 'dayKey', 'ropts', 'have', 'window', 'drawSupplyRow', 'pbMarkSvg', 'PUQuotes',
    src + '\nreturn drawToday;')(PU, $, hist, sick, leaves, HOL, cfg, store, PU.dayKey, ropts, {}, { PUQuotes: Q }, () => {}, () => '', Q);
  for (const id of ['tPush', 'tPlan', 'tBoxes', 'tPro', 'tAchRow', 'tAch', 'tGoal', 'tBar', 'tSupply', 'tCount']) $(id).classList.o = $(id);
  drawToday(now, PU.scoreHistory(hist, ropts()));
  return els;
}

test('복귀 첫날 오늘 카드: 「다시 왔다. 오늘은 6개면 충분하다.」 · 「복귀 첫 주 · 훈련 6개 × 3세트」 · 「지금 6개」 칸, 「이번 주 측정해 보세요」는 숨긴다', () => {
  const e = today({ hist: [S(BEST12, 12)], now: at('2026-12-15') });
  assert.equal(e.tPush.textContent, '다시 왔다. 오늘은 6개면 충분하다.');
  assert.equal(e.tPlan.textContent, '복귀 첫 주 · 훈련 6개 × 3세트'); assert.ok(!e.tPlan.cls.has('hidden'));
  assert.match(e.tBoxes.innerHTML, /지금 6개<\/button>/); assert.doesNotMatch(e.tBoxes.innerHTML, /지금 10개/);
  assert.doesNotMatch(e.tPush.textContent + e.tPlan.textContent, /측정해 보세요/);
});

test('복귀 주 측정 모드: 최고 + 1 도전 대신 몸 풀기, 다음 칸은 훈련(「측정하기」가 아니라 「지금 6개」)', () => {
  const e = today({ hist: [S(BEST12, 12)], now: at('2026-12-15'), mode: 'test' });
  assert.equal(e.tPush.textContent, '이번 주는 몸 풀기다. 측정은 다음 주에.');
  assert.equal(e.tPlan.textContent, '복귀 첫 주 · 훈련 6개 × 3세트');
  assert.doesNotMatch(e.tBoxes.innerHTML, /측정하기/); assert.match(e.tBoxes.innerHTML, /지금 6개/);
});

test('복귀 주에 이미 훈련했으면 입력 처음 값·칸은 지금처럼 마지막 훈련 개수, 8일째에는 평소 문구로 돌아온다', () => {
  const h = [S(BEST12, 12), S('2026-12-15', 8, 'train', 9)];
  const e = today({ hist: h, now: at('2026-12-15', 13) });
  assert.match(e.tBoxes.innerHTML, /지금 8개<\/button>/); assert.match(e.tPush.textContent, /8개/); assert.equal(e.tPlan.textContent, '복귀 첫 주 · 훈련 6개 × 3세트');
  assert.equal(T.trainStart(h, '2026-12-15', T.todaySuggest(h, sc(h), '2026-12-15', null).sg, null).n, 8);
  const later = today({ hist: h, now: at('2026-12-22') });
  assert.doesNotMatch(later.tPush.textContent + later.tPlan.textContent, /복귀|다시 왔다|몸 풀기/);
});

test('우선순위: 쉬는 날 > 밤 > 복귀 — 휴가 날·밤에는 복귀 문구를 쓰지 않는다', () => {
  const h = [S(BEST12, 12)];
  const rest = today({ hist: h, leaves: ['2026-12-15'], now: at('2026-12-15') });
  assert.equal(rest.tPush.textContent, '오늘은 휴가 · 12월 21일까지'); assert.doesNotMatch(rest.tBoxes.innerHTML, /지금/);
  const night = today({ hist: h, now: at('2026-12-15', 23) });
  assert.doesNotMatch(night.tPush.textContent, /다시 왔다|몸 풀기/); assert.ok(night.tPlan.cls.has('hidden'));
  assert.doesNotMatch(night.tPush.textContent + night.tPlan.textContent, /측정해 보세요/);
});

test('첫 측정 전 사람은 복귀 문구가 없다(첫 측정 안내 그대로)', () => {
  const e = today({ hist: [S(BEST12, 8, 'train')], now: at('2026-12-20') });
  assert.match(e.tPush.textContent, /측정 모드로 첫 세트/);
});
test('4차 2 복귀 첫 주 개수는 기존 값과 (최근 측정 − 1) 중 작은 쪽(최소 1) — 최고 12였는데 돌아와 5개를 쟀으면 4', () => {
  const h = [S(BEST12, 12), S('2026-12-15', 5, 'test', 9)];
  assert.equal(T.backStart(h, '2026-12-15'), '2026-12-15');
  assert.deepEqual(T.todaySuggest(h, sc(h), '2026-12-15', null), { sg: 6, back: '2026-12-15' }, '계획이 없으면 예전 그대로');
  assert.equal(T.todaySuggest(h, sc(h), '2026-12-15', null, { mode: 'back', R: 5, count: 0 }).sg, 4, '최근 측정 5 − 1');
  assert.equal(T.todaySuggest(h, sc(h), '2026-12-15', null, { mode: 'back', R: 1, count: 0 }).sg, 1, '최소 1');
  assert.equal(T.todaySuggest(h, sc(h), '2026-12-15', null, { mode: 'back', R: 12, count: 0 }).sg, 6, '최근 측정이 높으면 기존 값');
});
