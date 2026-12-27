// 쉬는 날(부상 휴가·휴가권)과 훈련 입력의 처음 값 — 검토 motivation-1·motivation-3·workout-2(2)
// index.html의 순수 함수 블록과 오늘 카드(drawToday)를 꺼내 가짜 화면에서 실제로 실행한다
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PU = require('../game.js');
const Q = require('../quotes.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cut = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return html.slice(a, b); };
const PURE = cut('/* 오늘 카드 — 순수 함수', '/* 오늘 카드 — 순수 함수 끝 */');
const T = new Function('PU', PURE + '\nreturn { restOf, trainStart };')(PU), T2 = new Function('PU', PURE + '\nreturn { todaySuggest };')(PU);

const at = (day, h = 12) => PU.kts(day, h, 0);
let seq = 0;
const S = (day, n, mode = 'test', h = 12) => ({ id: 'q' + String(++seq).padStart(4, '0'), at: at(day, h), n, up: 1.5, down: 1.5, mode });
const NOHOL = new Set();

/* 쉬는 날 판정(restOf) */
test('부상 휴가 중이면 끝나는 날(평일 30일째)까지 「부상 휴가 중 · 10월 27일까지」', () => {
  const r = T.restOf('2026-09-30', [{ start: '2026-09-16', end: null }], [], NOHOL);
  assert.equal(r.kind, 'sick'); assert.equal(r.end, '2026-10-27');
  assert.equal(r.text, '부상 휴가 중 · 10월 27일까지');
  assert.equal(r.sub, '감봉 계산이 멈췄어요 · 무리하지 마세요');
  assert.equal(r.end, [...PU.sickDays([{ start: '2026-09-16', end: null }], NOHOL)].sort().pop()); // 끝 날은 game.js 판정과 같다
});

test('부상 휴가를 끝낸 당일도 쉬는 날이고(「오늘까지」), 다음 날에는 쉬는 날이 아니다', () => {
  const sick = [{ start: '2026-09-16', end: '2026-09-30' }];
  assert.equal(T.restOf('2026-09-30', sick, [], NOHOL).text, '부상 휴가 중 · 오늘까지');
  assert.equal(T.restOf('2026-10-01', sick, [], NOHOL), null);
});

test('휴가권은 쓴 날부터 평일 5일째까지 「오늘은 휴가 · 9월 11일까지」, 다음 평일에는 끝난다', () => {
  const lv = ['2026-09-07']; // 월요일에 씀 → 금요일까지
  assert.deepEqual([T.restOf('2026-09-07', [], lv, NOHOL).text, T.restOf('2026-09-11', [], lv, NOHOL).text], ['오늘은 휴가 · 9월 11일까지', '오늘은 휴가 · 오늘까지']);
  assert.equal(T.restOf('2026-09-08', [], lv, NOHOL).sub, '감봉 계산이 멈췄어요 · 쉬어도 괜찮아요');
  assert.equal(T.restOf('2026-09-12', [], lv, NOHOL), null); // 끝난 다음 날(토)
  assert.equal(T.restOf('2026-09-14', [], lv, NOHOL), null);
  assert.equal(T.restOf('2026-09-06', [], lv, NOHOL), null); // 쓰기 전날
});

test('휴가권 기간은 사이의 주말을 포함하고, 공휴일만큼 끝나는 날이 늦어진다(game.js leaveDays와 같은 계산)', () => {
  const lv = ['2026-09-10']; // 목요일 → 목·금·월·화·수
  assert.equal(T.restOf('2026-09-12', [], lv, NOHOL).text, '오늘은 휴가 · 9월 16일까지'); // 토요일도 휴가 기간
  assert.equal(T.restOf('2026-09-12', [], lv, new Set(['2026-09-14'])).end, '2026-09-17'); // 월요일이 공휴일이면 하루 늦게
});

test('부상 휴가와 휴가권이 겹치면 부상 휴가로 보이고, 깨진 항목은 무시한다', () => {
  assert.equal(T.restOf('2026-09-08', [{ start: '2026-09-08', end: null }], ['2026-09-07'], NOHOL).kind, 'sick');
  for (const bad of [null, undefined, 'x', {}]) { assert.equal(T.restOf('2026-09-08', bad, bad, NOHOL), null); }
  assert.equal(T.restOf('2026-09-08', [null, { start: 'nope' }], [null, 3, {}], NOHOL), null);
});

/* 훈련 입력의 처음 값(trainStart) */
test('오늘 훈련 세트가 있으면 처음 값은 그날 마지막(가장 늦은) 훈련 개수, 권장 개수는 문구용으로 따로 남는다', () => {
  const hist = [S('2027-01-11', 6, 'train', 10), S('2027-01-11', 4, 'train', 9), S('2027-01-11', 12, 'test', 11)]; // 배열 순서가 아니라 시각 순
  assert.deepEqual(T.trainStart(hist, '2027-01-11', 10, null), { n: 6, last: true, sg: 10, rest: null });
});

test('훈련 세트가 없으면(측정만·다른 날·0개) 처음 값은 권장 개수', () => {
  const hist = [S('2027-01-11', 12, 'test'), S('2027-01-10', 7, 'train'), S('2027-01-11', 0, 'train')];
  assert.deepEqual(T.trainStart(hist, '2027-01-11', 10, null), { n: 10, last: false, sg: 10, rest: null });
  assert.deepEqual(T.trainStart(null, '2027-01-11', 0, null), { n: 0, last: false, sg: 0, rest: null });
});

test('쉬는 날에는 권장 개수가 0이라 처음 값도 0, 오늘 직접 한 훈련이 있으면 그 개수', () => {
  const rest = T.restOf('2026-09-08', [], ['2026-09-07'], NOHOL);
  assert.deepEqual(T.trainStart([], '2026-09-08', 10, rest), { n: 0, last: false, sg: 0, rest });
  assert.equal(T.trainStart([S('2026-09-08', 3, 'train')], '2026-09-08', 10, rest).n, 3);
});

/* 오늘 카드(drawToday)를 가짜 화면에서 실행 */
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
const BEST12 = () => [S('2026-09-04', 12)];

test('휴가권 날 오늘 카드: 재촉·측정 권유·「지금 N개」·숨 쉬는 칸 없이 「오늘은 휴가 · ○일까지」만, 칸은 눌러서 기록하러 갈 수 있다', () => {
  const e = today({ hist: BEST12(), leaves: ['2026-09-07'], now: at('2026-09-08') });
  assert.equal(e.tPush.textContent, '오늘은 휴가 · 9월 11일까지');
  assert.equal(e.tPlan.textContent, '감봉 계산이 멈췄어요 · 쉬어도 괜찮아요'); assert.ok(!e.tPlan.cls.has('hidden'));
  assert.doesNotMatch(e.tBoxes.innerHTML, /class="ck next"|지금|측정하기/);
  assert.equal((e.tBoxes.innerHTML.match(/<button/g) || []).length, 3); assert.match(e.tBoxes.innerHTML, /1세트<\/button>/);
  assert.doesNotMatch(e.tPro.innerHTML, /lead/);
});

test('측정 모드로 둔 휴가권 날에도 측정을 권하지 않는다', () => {
  const e = today({ hist: BEST12(), leaves: ['2026-09-07'], now: at('2026-09-08'), mode: 'test' });
  assert.equal(e.tPush.textContent, '오늘은 휴가 · 9월 11일까지'); assert.doesNotMatch(e.tBoxes.innerHTML, /측정하기|next/);
});

test('휴가권 날 세 칸을 다 채워도 단백질 칸이 숨 쉬지 않는다(평소에는 숨 쉰다)', () => {
  const three = d => [...BEST12(), S(d, 5, 'train', 8), S(d, 5, 'train', 9), S(d, 5, 'train', 10)];
  assert.doesNotMatch(today({ hist: three('2026-09-08'), leaves: ['2026-09-07'], now: at('2026-09-08', 15) }).tPro.innerHTML, /lead/);
  assert.match(today({ hist: three('2026-09-15'), leaves: ['2026-09-07'], now: at('2026-09-15', 15) }).tPro.innerHTML, /next lead/);
});

test('휴가가 끝난 다음 평일에는 원래대로 재촉 문구와 「지금 10개」 칸이 돌아온다', () => {
  const e = today({ hist: BEST12(), leaves: ['2026-09-07'], now: at('2026-09-14') });
  assert.doesNotMatch(e.tPush.textContent, /휴가/);
  assert.match(e.tBoxes.innerHTML, /class="ck next"[^>]*>.*지금 10개<\/button>/);
});

test('부상 휴가 날 오늘 카드: 「부상 휴가 중 · 10월 27일까지」, 칸은 원래처럼 숨긴다', () => {
  const e = today({ hist: BEST12(), sick: [{ start: '2026-09-16', end: null }], now: at('2026-09-30') });
  assert.equal(e.tPush.textContent, '부상 휴가 중 · 10월 27일까지');
  assert.equal(e.tPlan.textContent, '감봉 계산이 멈췄어요 · 무리하지 마세요');
  assert.ok(e.tBoxes.cls.has('hidden'));
});

test('오늘 훈련을 이미 했으면 「지금 N개」 칸은 입력칸과 같은 지난 훈련 개수를 말한다', () => {
  const e = today({ hist: [S('2027-01-05', 12), S('2027-01-11', 6, 'train', 10)], now: at('2027-01-11') });
  assert.match(e.tBoxes.innerHTML, /지금 6개<\/button>/); assert.doesNotMatch(e.tBoxes.innerHTML, /지금 10개/);
  assert.doesNotMatch(e.tPush.textContent, /10개/); // 재촉 문구에 숫자가 들어가도 같은 6개
});

/* 감봉 경고: game.js는 휴가 중에도 경고를 계속 낸다 — 화면이 끈다(game.js는 서버와 같은 파일이라 고치지 않는다) */
test('감봉 경고 띠: 쉬는 날에는 끄고, 휴가가 끝난 다음 날 game.js 경고가 그대로 다시 보인다', () => {
  const hist = BEST12(), sick = [{ start: '2026-09-16', end: '2026-09-30' }], o = { sick, holidays: NOHOL };
  const hb = d => PU.hobongOf(PU.scoreHistory(hist, o), [], at(d), o);
  assert.equal(hb('2026-09-30').warn, true); assert.equal(hb('2026-10-01').warn, true); // 계산은 경고를 낸다(검토에서 재현한 상태)
  assert.notEqual(T.restOf('2026-09-30', sick, [], NOHOL), null); assert.equal(T.restOf('2026-10-01', sick, [], NOHOL), null);
  const g = cut('function drawGame()', 'function drawToday');
  assert.match(g, /const rest = restNow\(now\), warn = hb\.warn && !rest;/);
  assert.match(g, /\$\('warn'\)\.classList\.toggle\('hidden', !warn\)/);
  assert.doesNotMatch(g, /toggle\('hidden', !hb\.warn\)/);
});

test('훈련 입력·결과 화면: 쉬는 날에는 권장 개수를 말하지 않고, 입력칸 처음 값은 trainStart 한 곳에서 정한다', () => {
  // 권장 개수는 todaySuggest 한 곳(쉬는 날 0 · 복귀 첫 주 · 평소 — 2026-12-27 복귀 첫 주와 함께 모음). 쉬는 날 0은 comeback.test.js가 실행해 본다
  // 2026-12-27 나의 훈련 계획: 같은 todaySuggest가 계획(pl = planAt — plan.js가 없으면 null)을 마지막 인자로 받는다. 한 곳이라는 약속은 그대로
  assert.match(html, /const suggestToday = \(now, pl = planAt\(now\)\) => todaySuggest\(hist, PU\.scoreHistory\(hist, ropts\(\)\), dayKey\(now\), restNow\(now\), pl\);/);
  assert.match(html, /const suggestNow = \(\) => \{ const now = Date\.now\(\), pl = planAt\(now\), ts = suggestToday\(now, pl\); return Object\.assign\(trainStart\(hist, dayKey\(now\), ts\.sg, restNow\(now\) \|\| \(ts\.pain \? \{ kind: 'pain' \} : null\), ts\.plan \? pl : null\), \{ plan: !!ts\.plan \}\); \};/);
  assert.deepEqual(T2.todaySuggest([S('2026-09-04', 12)], PU.scoreHistory([S('2026-09-04', 12)], {}), '2026-09-08', T.restOf('2026-09-08', [], ['2026-09-07'], NOHOL)), { sg: 0, back: null });
  assert.match(html, /count = suggestNow\(\)\.n; show\('idle'\)/); // 다시 시작
  assert.match(html, /count = m === 'train' \? suggestNow\(\)\.n : 0/); // 모드 바꾸기
  assert.match(cut('function show(v)', 'function fmtDate'), /tr\.rest \? '쉬는 날이에요 · 했으면 개수를 넣어 주세요' : tr\.last \? `지난 세트 \$\{tr\.n\}개로 채웠어요/);
  assert.match(cut('function showResult()', '// 오늘 보급 열기'), /const pl = planAt\(Date\.now\(\)\), sg = todaySuggest\(hist, sc, r\.day, restOf\(r\.day, sick, leaves, HOL\), pl\)\.sg;/);
  assert.match(cut('function drawToday(now, sc)', '/* 내 위치 — 화면'), /pl = planAt\(now\), ts = todaySuggest\(hist, sc, day, rest, pl\), st = trainStart\(hist, day, ts\.sg, rest, ts\.plan \? pl : null\)/); // 오늘 카드도 같은 숫자
  assert.doesNotMatch(html, /count = suggestNow\(\);/); // 옛 호출(권장 개수로 되돌림)은 남지 않는다
});
