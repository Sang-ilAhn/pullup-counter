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

test('KST 날짜: 기기 시간대와 무관하게 같은 날', () => {
  const ts = Date.parse('2026-12-23T15:30:00Z'); // KST 12-24 00:30
  assert.equal(PU.dayKey(ts), '2026-12-24');
  assert.equal(PU.weekStart(ts), '2026-12-21');
  assert.equal(PU.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(PU.isWeekend('2026-12-26'), true);
  assert.equal(PU.isWeekend('2026-12-28'), false);
});

test('KST 날짜: 자정 경계와 보조 함수', () => {
  assert.equal(PU.dayKey(Date.parse('2026-12-21T23:59:00+09:00')), '2026-12-21');
  assert.equal(PU.dayKey(Date.parse('2026-12-22T00:00:00+09:00')), '2026-12-22');
  assert.equal(PU.kts('2026-12-21', 9, 5), Date.parse('2026-12-21T09:05:00+09:00'));
  assert.equal(PU.ddiff('2026-12-21', '2027-01-01'), 11);
  assert.equal(PU.weekStart(Date.parse('2026-12-27T23:59:00+09:00')), '2026-12-21'); // 일요일 밤
  assert.equal(PU.weekStart(Date.parse('2026-12-28T00:00:00+09:00')), '2026-12-28'); // 월요일 0시
});

test('statsOf: 최고 기록은 측정 모드만', () => {
  const at = PU.kts('2026-12-21', 9, 0);
  const st = PU.statsOf([{ at, n: 20, mode: 'train' }, { at, n: 12, mode: 'test' }], at);
  assert.equal(st.best, 12);
  assert.equal(st.total, 32);
  assert.equal(st.streak, 1);
});

test('statsOf: 연속일은 KST 날짜로 센다(기기 시간대 무관)', () => {
  const at = d => PU.kts(d, 23, 50);
  const st = PU.statsOf([{ at: at('2026-12-19'), n: 5 }, { at: at('2026-12-20'), n: 5 }, { at: at('2026-12-21'), n: 5 }], PU.kts('2026-12-22', 7, 0));
  assert.equal(st.streak, 3); // 오늘(12-22) 아직 안 했으면 어제부터 센다
});

test('새벽 훈련 배지: KST 오전 6시 전', () => {
  const ids = at => PU.newBadges({ st: { sets: 1, streak: 1, days: 1, total: 5 }, at, n: 5, test: false }, {});
  assert.ok(ids(PU.kts('2026-12-21', 5, 59)).includes('dawn'));
  assert.ok(!ids(PU.kts('2026-12-21', 6, 0)).includes('dawn'));
});

test('weekStart: 월요일 시작', () => {
  const ts = (y, m, d) => PU.kts(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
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

test('beatStatus: 박자로 신분 판정, 잠긴 신분과 장교는 제외', () => {
  const s = (up, down, hold) => ({ up, down, hold, mode: 'test' });
  assert.equal(PU.beatStatus(s(1.5, 1.5), 1), 0);
  assert.equal(PU.beatStatus(s(1.5, 3), 1), 0);    // 부사관 잠김 → 병
  assert.equal(PU.beatStatus(s(1.5, 3), 2), 1);    // 부사관
  assert.equal(PU.beatStatus(s(2, 2), 2), 0);      // 영국 해병대 박자 → 병
  assert.equal(PU.beatStatus(s(1, 1), 2), -1);     // 병보다 빠름
  assert.equal(PU.beatStatus(s(1.5, 3, 1), 3), 1); // 장교는 열려 있지 않음 → 부사관
});

const T = (d, h, extra) => Object.assign({ at: PU.kts('2026-12-' + String(d).padStart(2, '0'), h, 0), up: 1.5, down: 1.5, mode: 'test' }, extra);

// RULE_V2 시험용: 2027년 날짜 키로 세트를 만든다(같은 날 안에서는 만든 순서가 시간순). 보급 값은 서버가 주므로 시험이 고정 함수로 넣는다
let vseq = 0;
const V = (day, n, mode = 'train', o = {}) => {
  const { hh = 12, mm = 0, ...rest } = o; vseq++;
  return Object.assign({ id: 'v' + String(vseq).padStart(5, '0'), at: PU.kts(day, hh, mm) + vseq * 1000, n, up: 1.5, down: 1.5, mode }, rest);
};
const SUP10 = { supplyOf: () => 10 };

test('RULE_V2 상수: 설계 값', () => {
  const R = PU.RULE_V2;
  assert.equal(R.dailySets, 3); assert.equal(R.weekDays, 5); assert.equal(R.setRepsMax, 5); assert.equal(R.supplyNeed, 6);
  assert.equal(R.measureWeekCap, 30); assert.equal(R.payWithin, 2); assert.equal(R.hobongXp, 300);
  assert.equal(PU.XP_CAP, 60); assert.equal(PU.DAILY_CAP, 3); assert.equal(PU.HOBONG_XP, 300);
});

/* 참조 시험(docs/research/2026-12-23-xp-economy/tests.js)의 사례 */
test('박자 도전: 서버가 박자와 목표를 다시 판정한다(자기 신고 무시)', () => {
  const base = V('2027-01-04', 12, 'test');
  const chx = c => PU.scoreHistory([base, c], SUP10).rows[1].chx;
  assert.equal(chx(V('2027-01-05', 1, 'test', { challenge: true, target: 1, up: 0.5, down: 0.5 })), 0); // 빠른 박자
  assert.equal(chx(V('2027-01-05', 12, 'test', { challenge: true, target: 12, up: 1.5, down: 2 })), 10);  // 상병 문턱 12개, 1.5/2.0초(내려오기만 +0.5초)
  assert.equal(chx(V('2027-01-05', 12, 'test', { challenge: true, target: 12, up: 2, down: 2 })), 10);    // 올라가기를 더 늦춰도 됨
  assert.equal(chx(V('2027-01-05', 12, 'test', { challenge: true, target: 12, up: 1.5, down: 1.5 })), 0); // 병 박자 그대로
  assert.equal(chx(V('2027-01-05', 12, 'test', { challenge: true, target: 12, up: 2, down: 1.5 })), 0);   // 내려오기를 안 늦춤
  assert.equal(chx(V('2027-01-05', 11, 'test', { challenge: true, target: 3, up: 1.5, down: 2 })), 0);    // 저장 목표 3은 무시, 문턱 12개
});

test('박자 도전: 주 1회만 보너스, 최고 기록에는 안 들어감', () => {
  const c = d => V(d, 12, 'test', { challenge: true, up: 1.5, down: 2 });
  const rows = PU.scoreHistory([V('2027-01-04', 12, 'test'), c('2027-01-05'), c('2027-01-06'), c('2027-01-11')], SUP10).rows;
  assert.deepEqual(rows.slice(1).map(r => r.chx), [10, 0, 10]); // 같은 주 둘째는 0, 다음 주는 다시
  assert.equal(PU.scoreHistory([c('2027-01-05')], SUP10).best[0], 0);
});

test('측정 보너스 지급은 사람 단위 한 주 30까지(부사관 5→10 + 병 15→16)', () => {
  // 신분마다 첫 측정은 기준선(적립 0)이라 앞 주에 병 15·부사관 5를 먼저 깔고, 다음 주에 두 신분 모두 경신한다
  const sc = PU.scoreHistory([V('2027-01-04', 15, 'test'), V('2027-01-05', 5, 'test', { down: 3 }), V('2027-01-11', 10, 'test', { down: 3 }), V('2027-01-12', 16, 'test')], SUP10);
  assert.deepEqual(sc.rows.slice(0, 2).map(r => r.gain), [0, 0]); // 기준선
  assert.deepEqual(sc.rows.slice(2).map(r => r.gain), [50, 10]);
  assert.deepEqual(sc.rows.filter(r => r.wk === '2027-01-11').map(r => r.pbx), [30, 0]); // 부사관이 30을 다 받아 병은 0
  assert.equal(sc.pending, 30); // 적립 60 − 지급 30
});

test('4번째 세트는 0 XP지만 최고 기록은 적립되고 다음 날 지급된다', () => {
  // 앞 주(01-01)에 기준선 측정 8개를 깔아 둔다 — 첫 측정은 적립이 없으므로 4번째 세트의 경신(8→12)이 적립 40
  const sc = PU.scoreHistory([V('2027-01-01', 8, 'test'), V('2027-01-04', 5), V('2027-01-04', 5), V('2027-01-04', 5), V('2027-01-04', 12, 'test'), V('2027-01-05', 10, 'test')], SUP10);
  assert.equal(sc.rows[0].gain, 0);
  assert.equal(sc.rows[4].xp, 0);
  assert.equal(sc.rows[4].capped, true);
  assert.equal(sc.rows[4].gain, 40);
  assert.equal(sc.rows[5].pbx, 30); // 최고(12) − 2 = 10 이상이라 지급(적립 40 중 주 한도 30)
  assert.equal(sc.pending, 10);
});

test('한 주 7일 운동: 6·7번째 날은 0 XP', () => {
  const hist = []; let d = '2027-01-04';
  for (let i = 0; i < 7; i++, d = PU.addDays(d, 1)) hist.push(V(d, 8));
  const sc = PU.scoreHistory(hist, SUP10);
  assert.deepEqual(sc.rows.map(r => r.xp), [15, 15, 15, 15, 15, 0, 0]);
  assert.equal(sc.rows[5].capped, true);
});

test('보급 문턱: 최고 1 → 1개, 최고 10 → 5개 한 세트는 못 넘고, 2·2·2는 셋째 세트에', () => {
  const z = PU.scoreHistory([V('2027-01-04', 1, 'test'), V('2027-01-05', 1)], SUP10).rows[1];
  assert.equal(z.lotx, 10);
  const t5 = PU.scoreHistory([V('2027-01-04', 10, 'test'), V('2027-01-05', 5)], SUP10).rows[1];
  assert.equal(t5.lotx, 0);
  const t222 = PU.scoreHistory([V('2027-01-04', 10, 'test'), V('2027-01-05', 2), V('2027-01-05', 2), V('2027-01-05', 2)], SUP10).rows;
  assert.deepEqual(t222.slice(1).map(r => r.lotx), [0, 0, 10]);
});

/* 세트 XP·적립·지급 */
test('세트 XP: 훈련 12개도 5 XP(보급은 서버 값이 오기 전까지 보류)', () => {
  const r = PU.scoreHistory([T(21, 9, { n: 12, mode: 'train' })]).rows[0];
  assert.equal(r.base, 5);
  assert.equal(r.xp, 5);
  assert.equal(r.lotx, 0);
  assert.equal(r.supplyPending, true);
});

test('세트 XP: 보급 값이 오면 그 값이 붙고, 문턱 아래 세트에는 안 붙는다', () => {
  const sc = PU.scoreHistory([T(21, 9, { n: 12, mode: 'train' }), T(22, 9, { n: 4, mode: 'train' })], { supplyOf: d => (d === '2026-12-21' ? 25 : 10) });
  assert.deepEqual(sc.rows.map(r => [r.lotx, r.xp, !!r.supplyPending]), [[25, 30, false], [0, 4, false]]);
});

test('측정 3개 = 3 XP, 경신 적립 30은 주 30까지만 지급', () => {
  const sc = PU.scoreHistory([T(14, 9, { n: 3 }), T(21, 9, { n: 6 }), T(22, 9, { n: 7 })]); // 첫 측정 3개는 기준선
  assert.equal(sc.rows[0].base, 3);
  assert.equal(sc.rows[0].gain, 0);
  assert.equal(sc.rows[1].gain, 30);
  assert.equal(sc.rows[1].pbx, 30);
  assert.equal(sc.rows[2].pbx, 0); // 같은 주 지급 한도 소진
  assert.equal(sc.pending, 10);    // 둘째 적립 10은 다음 주에
});

test('경신 적립은 경로와 무관: 10→13 한 번에, 10→11→12→13 세 주에 나눠도 총 30(첫 측정 10은 기준선)', () => {
  const total = sc => sc.rows.reduce((a, r) => a + r.gain, 0);
  const paid = sc => sc.rows.reduce((a, r) => a + r.pbx, 0) + sc.pending;
  const once = PU.scoreHistory([V('2027-01-04', 10, 'test'), V('2027-01-11', 13, 'test')]);
  const split = PU.scoreHistory([V('2027-01-04', 10, 'test'), V('2027-01-11', 11, 'test'), V('2027-01-18', 12, 'test'), V('2027-01-25', 13, 'test')]);
  assert.equal(once.rows[0].gain, 0); assert.equal(split.rows[0].gain, 0);
  assert.equal(total(once), 30); assert.equal(total(split), 30);
  assert.equal(paid(once), 30); assert.equal(paid(split), 30);
});

test('인정 상한: 병 측정 20개도 적립은 18개까지(기준선 3 → 20이면 (18−3)×10 = 150)', () => {
  assert.equal(PU.scoreHistory([V('2027-01-04', 3, 'test'), V('2027-01-11', 20, 'test')]).rows[1].gain, 150);
  assert.equal(PU.scoreHistory([V('2027-01-04', 18, 'test'), V('2027-01-11', 20, 'test')]).rows[1].gain, 0); // 18 위로는 적립 없음
});

test('4주 최고 경신: 평생 15·최근 28일 12·오늘 13 → 30 적립, 28일 안에 다시 하면 0', () => {
  const sc = PU.scoreHistory([V('2026-11-30', 15, 'test'), V('2026-12-28', 12, 'test'), V('2027-01-04', 13, 'test'), V('2027-01-11', 14, 'test')]);
  assert.deepEqual(sc.rows.map(r => r.recent), [false, false, true, false]);
  assert.deepEqual(sc.rows.map(r => r.gain), [0, 0, 0, 0]); // 첫 측정(15)은 기준선, 나머지는 평생 최고 아래
  assert.equal(sc.best[0], 15); // 평생 최고는 그대로
  // 적립은 4주 최고 경신 30 한 번뿐(01-04), 그 주에 바로 지급 30. 01-11(14)은 28일 안이라 적립 0
  assert.deepEqual(sc.rows.map(r => r.pbx), [0, 0, 30, 0]);
  assert.equal(sc.pending, 0);
});

test('확인 권장: 28일 전 기준보다 5개 이상 오른 경신, 첫 측정이 마지막 계급 문턱 이상', () => {
  const f = hist => PU.scoreHistory(hist).rows.map(r => r.flag);
  assert.deepEqual(f([V('2027-01-04', 10, 'test'), V('2027-02-08', 15, 'test')]), [false, true]);
  assert.deepEqual(f([V('2027-01-04', 10, 'test'), V('2027-02-08', 14, 'test')]), [false, false]);
  assert.deepEqual(f([V('2027-01-04', 15, 'test')]), [true]);
  assert.equal(PU.scoreHistory([V('2027-01-04', 15, 'test')]).flags, 1);
});

test('복귀 보급: 평일 3일 이상 쉬고 온 날 최소 +15(공휴일은 쉰 날로 안 센다)', () => {
  const hist = [V('2027-01-04', 8), V('2027-01-08', 8)];
  assert.equal(PU.scoreHistory(hist, SUP10).rows[1].lotx, 15);
  assert.equal(PU.scoreHistory(hist, { supplyOf: () => 25 }).rows[1].lotx, 25);
  assert.equal(PU.scoreHistory(hist, { supplyOf: () => 10, holidays: new Set(['2027-01-05']) }).rows[1].lotx, 10);
});

test('보급: 주말은 +10 고정이라 서버 값을 묻지 않는다', () => {
  const asked = [];
  const sc = PU.scoreHistory([V('2027-01-09', 8)], { supplyOf: d => { asked.push(d); return 25; } });
  assert.equal(sc.rows[0].lotx, 10);
  assert.deepEqual(asked, []);
});

test('collectSupplyDays: 보급 문턱을 넘은 평일 목록을 모은다(서버에 물을 날짜)', () => {
  const sc = PU.scoreHistory([V('2027-01-04', 8), V('2027-01-05', 3), V('2027-01-06', 3), V('2027-01-06', 3), V('2027-01-09', 8)], { collectSupplyDays: true });
  assert.deepEqual(sc.supplyDays, ['2027-01-04', '2027-01-06']); // 주말(01-09)은 제외
  assert.equal(PU.scoreHistory([V('2027-01-04', 8)]).supplyDays, undefined);
});

test('부상 휴가: 기간의 세트는 XP 0, 기록·최고에는 들어간다', () => {
  // 휴가 전날 기준선 5개를 깔아 둔다(첫 측정은 적립 없음) → 휴가 중 10개 경신이 적립 50
  const sc = PU.scoreHistory([V('2027-01-04', 5, 'test'), V('2027-01-05', 10, 'test'), V('2027-03-01', 10, 'test')], Object.assign({ sick: [{ start: '2027-01-05', end: null }] }, SUP10));
  assert.equal(sc.rows[0].sick, false);
  assert.equal(sc.rows[1].sick, true);
  assert.equal(sc.rows[1].xp, 0);
  assert.equal(sc.best[0], 10);
  assert.equal(sc.rows[1].gain, 50); // 적립은 쌓인다
  assert.equal(sc.rows[2].sick, false);
  assert.equal(sc.rows[2].pbx, 30);   // 휴가가 끝난 뒤 첫 측정에서 지급(적립 50 중 주 한도 30)
});

test('sickDays: 평일 30일(공휴일 제외)까지, 끝나는 날이 있으면 그날까지', () => {
  const d = PU.sickDays([{ start: '2027-01-04', end: null }]);
  assert.equal(d.has('2027-01-04'), true);
  assert.equal(d.has('2027-01-09'), true);   // 중간의 주말은 포함
  assert.equal(d.has('2027-02-12'), true);   // 30번째 평일
  assert.equal(d.has('2027-02-15'), false);  // 31번째부터는 다시 센다
  assert.equal(PU.sickDays([{ start: '2027-01-04', end: '2027-01-06' }]).size, 3);
  assert.equal(PU.sickDays([{ start: '2027-01-06', end: '2027-01-04' }]).size, 0);
  assert.equal(PU.sickDays([{ start: '2027-01-04', end: null }], new Set(['2027-01-05'])).has('2027-02-15'), true); // 공휴일은 30일에 안 센다
});

test('scoreHistory: 하루 3세트까지만 경험치, 훈련도 개수만큼(5개까지)', () => {
  const sc = PU.scoreHistory([1, 2, 3, 4].map(h => T(21, h, { n: 10, mode: 'train' })), SUP10);
  assert.deepEqual(sc.rows.map(r => r.xp), [15, 5, 5, 0]); // 첫 세트에 보급 10
  assert.equal(sc.rows[3].capped, true);
});

test('scoreHistory: 병장 뒤 부사관 박자는 계수 없이 같은 XP, 새 신분 첫 측정은 기준선·그 뒤 경신부터 적립', () => {
  const sc = PU.scoreHistory([T(21, 9, { n: 15 }), T(28, 9, { n: 5, down: 3 }), T(29, 9, { n: 8, down: 3 })], SUP10);
  assert.equal(sc.rows[1].si, 1);
  assert.equal(sc.rows[1].base, 5);
  assert.equal(sc.rows[1].gain, 0); // 부사관 첫 측정 = 기준선
  assert.equal(sc.rows[1].xp, 5);
  assert.equal(sc.rows[2].si, 1);
  assert.equal(sc.rows[2].base, 5);  // 8개여도 세트 XP는 5까지(계수 없음)
  assert.equal(sc.rows[2].gain, 30); // 5 → 8
  assert.equal(sc.rows[2].xp, 5 + 30 + 10);
  assert.equal(sc.unlocked, 2);
});

test('scoreHistory: 해금 전 부사관 박자는 병으로', () => {
  const sc = PU.scoreHistory([T(14, 9, { n: 3, down: 3 }), T(21, 9, { n: 9, down: 3 })]);
  assert.deepEqual(sc.rows.map(r => r.si), [0, 0]);
  assert.equal(sc.rows[0].gain, 0); // 병으로 센 첫 측정 = 기준선
  assert.equal(sc.rows[1].xp, 5 + 30); // 3 → 9 = 적립 60, 지급 30
  assert.equal(sc.best[1], 0);
});

test('scoreHistory: 빠른 박자는 계급 없음·적립 없음', () => {
  const sc = PU.scoreHistory([T(21, 9, { n: 8, up: 1, down: 1 })]);
  assert.equal(sc.rows[0].si, -1);
  assert.equal(sc.rows[0].gain, 0);
  assert.equal(sc.rows[0].xp, 5);
});

test('scoreHistory: 박자 도전 성공 +10, 최고 기록에는 안 들어감', () => {
  const sc = PU.scoreHistory([T(21, 9, { n: 9, down: 2, challenge: true, target: 9, challengeOk: true })]);
  assert.equal(sc.rows[0].chx, 10);
  assert.equal(sc.rows[0].xp, 5 + 10);
  assert.equal(sc.best[0], 0);
});

test('scoreHistory: 한 세트 최대 60 XP = 개수 5 + 지급 30 + 보급 25', () => {
  const sc = PU.scoreHistory([T(14, 9, { n: 5 }), T(21, 9, { n: 20 })], { supplyOf: () => 25 }); // 5 → 20 = 적립 130(인정 상한 18), 지급 30
  assert.equal(sc.rows[1].xp, PU.XP_CAP);
});

/* 첫 측정은 기준선(2026-12-23 시범 중 변경): 그 신분에서 처음 1개 이상 잰 측정은 적립이 없다 */
test('첫 측정 12개 = 세트 5(+보급)만, 적립·지급 0', () => {
  const sc = PU.scoreHistory([V('2027-01-04', 12, 'test')], SUP10);
  const r = sc.rows[0];
  assert.equal(r.gain, 0); assert.equal(r.pbx, 0);
  assert.equal(r.base, 5); assert.equal(r.lotx, 10);
  assert.equal(r.xp, 15);
  assert.equal(sc.pending, 0);
  assert.equal(sc.best[0], 12); // 최고 기록·계급은 그대로 오른다
  assert.equal(PU.statusOf(sc).label, '상병');
});

test('다음 날 13개 = 적립 10, 그 주에 바로 지급 10', () => {
  const sc = PU.scoreHistory([V('2027-01-04', 12, 'test'), V('2027-01-05', 13, 'test')], SUP10);
  assert.equal(sc.rows[1].gain, 10);
  assert.equal(sc.rows[1].pbx, 10);
  assert.equal(sc.rows[1].xp, 5 + 10 + 10); // 세트 5 + 지급 10 + 보급 10
  assert.equal(sc.pending, 0);
});

test('0개 측정 뒤 12개도 기준선(적립 0) — 0개는 측정으로 치지 않는다', () => {
  const sc = PU.scoreHistory([V('2027-01-04', 0, 'test'), V('2027-01-05', 12, 'test')], SUP10);
  assert.equal(sc.rows[0].gain, 0);
  assert.equal(sc.rows[1].gain, 0); assert.equal(sc.rows[1].pbx, 0);
  assert.equal(sc.pending, 0);
  assert.equal(sc.best[0], 12);
});

test('새 신분(부사관)의 첫 측정도 기준선, 병 기록은 영향이 없다', () => {
  const sc = PU.scoreHistory([V('2027-01-04', 15, 'test'), V('2027-01-05', 6, 'test', { down: 3 })], SUP10);
  assert.deepEqual(sc.rows.map(r => r.si), [0, 1]);
  assert.deepEqual(sc.rows.map(r => r.gain), [0, 0]);
});

test('statusOf: 가장 높은 계급을 단 신분', () => {
  assert.equal(PU.statusOf({ best: [0, 0, 0, 0], unlocked: 1 }).label, '입소 대기');
  assert.equal(PU.statusOf({ best: [12, 0, 0, 0], unlocked: 1 }).label, '상병');
  assert.equal(PU.statusOf({ best: [15, 8, 0, 0], unlocked: 2 }).label, '중사');
});

test('challengeGoal: 현재 계급 기준 개수, 없으면 3', () => {
  assert.equal(PU.challengeGoal({ best: [12, 0, 0, 0], unlocked: 1 }), 12);
  assert.equal(PU.challengeGoal({ best: [0, 0, 0, 0], unlocked: 1 }), 3);
});

const noon = (y, m, d) => PU.kts(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
const one = PU.scoreHistory([T(21, 9, { n: 12 })]); // 12-21(월) 한 세트, 22XP

test('hobongOf: 평일 10일 쉬면 1호봉 감소하고 다시 센다', () => {
  const hb = PU.hobongOf(one, [], noon(2027, 1, 6));
  assert.equal(hb.penalties, 1);
  assert.equal(hb.missed, 1);
  assert.equal(hb.hobong, 1);
});

test('hobongOf: 7일째부터 경고', () => {
  const hb = PU.hobongOf(one, [], noon(2026, 12, 31));
  assert.equal(hb.missed, 7);
  assert.equal(hb.warn, true);
});

test('hobongOf: 휴가권 1장 = 평일 5일', () => {
  const hb = PU.hobongOf(one, ['2026-12-28'], noon(2027, 1, 6));
  assert.equal(hb.penalties, 0);
  assert.equal(hb.missed, 6);
});

test('hobongOf: 300 XP = 2호봉, 299 = 1호봉', () => {
  assert.equal(PU.hobongOf({ rows: one.rows, xpTotal: 300 }, [], noon(2026, 12, 22)).hobong, 2);
  assert.equal(PU.hobongOf({ rows: one.rows, xpTotal: 299 }, [], noon(2026, 12, 22)).hobong, 1);
  assert.equal(PU.hobongOf({ rows: [], xpTotal: 900 }, [], noon(2026, 12, 22)).hobong, 4);
});

// 12-21(월) 뒤 평일 10일(12-22~1-4)에 n개 세트를 하는 기록. now = 1-5 정오라 1-4까지 센다
const dailySets = (n, days) => days.map((d, i) => ({ id: 'd' + i, at: PU.kts(d, 9, 0), n, up: 1.5, down: 1.5, mode: 'train' }));
const WD = ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-04'];

test('hobongOf: 0개 세트만 있는 날은 운동한 날이 아니다(평일 10일이면 감봉 1)', () => {
  const first = { id: 'f', at: PU.kts('2026-12-21', 9, 0), n: 5, up: 1.5, down: 1.5, mode: 'train' };
  const now = noon(2027, 1, 5);
  const zero = PU.hobongOf(PU.scoreHistory([first].concat(dailySets(0, WD))), [], now);
  assert.equal(zero.penalties, 1);
  assert.equal(zero.missed, 0); // 10번째 날에 감봉하고 다시 센다
  const one1 = PU.hobongOf(PU.scoreHistory([first].concat(dailySets(1, WD))), [], now);
  assert.equal(one1.penalties, 0);
  assert.equal(one1.missed, 0);
});

test('hobongOf: 공휴일은 쉰 날로 세지 않는다', () => {
  const first = PU.scoreHistory([{ id: 'f', at: PU.kts('2026-12-21', 9, 0), n: 5, up: 1.5, down: 1.5, mode: 'train' }]);
  const now = noon(2027, 1, 5);
  assert.equal(PU.hobongOf(first, [], now).penalties, 1);
  const hb = PU.hobongOf(first, [], now, { holidays: new Set(['2026-12-25']) });
  assert.equal(hb.penalties, 0);
  assert.equal(hb.missed, 9);
});

test('hobongOf: 휴가권 5일에도 공휴일은 안 세어 다음 평일까지 쉬는 날이 된다', () => {
  const off = PU.leaveDays(['2026-12-28'], new Set(['2026-12-30']));
  assert.deepEqual(Array.from(off).sort(), ['2026-12-28', '2026-12-29', '2026-12-31', '2027-01-01', '2027-01-04']);
});

test('hobongOf: 부상 휴가는 감봉 계산에서 빼고 31일째부터 다시 센다', () => {
  const first = PU.scoreHistory([{ id: 'f', at: PU.kts('2026-12-21', 9, 0), n: 5, up: 1.5, down: 1.5, mode: 'train' }]);
  const sick = [{ start: '2026-12-22', end: null }]; // 평일 30일 = 2027-02-01(월)까지
  const a = PU.hobongOf(first, [], noon(2027, 1, 20), { sick });
  assert.deepEqual([a.penalties, a.missed, a.warn], [0, 0, false]);
  const b = PU.hobongOf(first, [], noon(2027, 2, 12), { sick }); // 2-2~2-11 평일 8일
  assert.deepEqual([b.penalties, b.missed, b.warn], [0, 8, true]);
  const c = PU.hobongOf(first, [], noon(2027, 2, 17), { sick }); // 2-2~2-16 평일 11일 → 10일째에 감봉
  assert.deepEqual([c.penalties, c.missed], [1, 1]);
  assert.equal(PU.hobongOf(first, [], noon(2027, 2, 17)).penalties, 4); // 부상 휴가가 없었다면 평일 41일 → 감봉 4
});

test('hobongOf: 근속 줄(5호봉마다)과 별(25호봉마다, 별이 생기면 줄은 0부터)', () => {
  const at = hb => PU.hobongOf({ rows: [], xpTotal: (hb - 1) * 300 }, [], noon(2027, 1, 5));
  assert.deepEqual([at(1), at(4), at(5), at(24)].map(x => [x.stripes, x.stars]), [[0, 0], [0, 0], [1, 0], [4, 0]]);
  assert.deepEqual([at(25), at(29), at(30), at(50)].map(x => [x.stripes, x.stars]), [[0, 1], [0, 1], [1, 1], [0, 2]]);
});

/* 28일 휘장: 최근 28일 평일 중 휴가·공휴일·부상 휴가를 뺀 날이 분모 */
const attend = k => { const days = []; for (let d = '2027-01-04'; days.length < k; d = PU.addDays(d, 1)) if (!PU.isWeekend(d)) days.push(d); return PU.scoreHistory(dailySets(1, days)); };
const NOW_B = noon(2027, 1, 30); // 토요일 — 최근 28일(1-3~1-30) 평일 20일, 오늘은 분모와 무관

test('badgeOf: 40·60·80·100%는 동·은·금·개근, 40% 미만은 -', () => {
  const lab = k => PU.badgeOf(attend(k), [], NOW_B);
  assert.deepEqual([lab(7), lab(8), lab(12), lab(16), lab(20)].map(b => [b.att, b.den, b.label]),
    [[7, 20, '-'], [8, 20, '동'], [12, 20, '은'], [16, 20, '금'], [20, 20, '개근']]);
});

test('badgeOf: 휴가권·공휴일·부상 휴가는 분모에서 뺀다, 분모가 8일 미만이면 휴가', () => {
  const sc = attend(0);
  assert.deepEqual(PU.badgeOf(sc, ['2027-01-11'], NOW_B), { att: 0, den: 15, label: '-' });                        // 휴가권 1장 = 평일 5일
  assert.equal(PU.badgeOf(sc, [], NOW_B, { holidays: new Set(['2027-01-04', '2027-01-05']) }).den, 18);
  assert.deepEqual(PU.badgeOf(attend(5), [], NOW_B, { sick: [{ start: '2027-01-11', end: null }] }), { att: 5, den: 5, label: '휴가' }); // 부상 휴가 30일이 창을 덮음
  const late = PU.badgeOf(attend(5), [], NOW_B, { sick: [{ start: '2026-12-07', end: null }] }); // 1-15까지 부상 휴가, 31일째부터 다시 센다
  assert.deepEqual(late, { att: 0, den: 10, label: '-' });
});

test('leavesLeft: 한 달 2장, 다음 달로 안 넘어감', () => {
  assert.equal(PU.leavesLeft(['2026-12-28'], noon(2026, 12, 29)), 1);
  assert.equal(PU.leavesLeft(['2026-12-28'], noon(2027, 1, 4)), 2);
});

const last = hist => { const sc = PU.scoreHistory(hist); return PU.nearMiss(sc, sc.rows[sc.rows.length - 1]); };

test('nearMiss: 목표 미달', () => {
  assert.equal(last([T(21, 9, { n: 10 }), T(22, 9, { n: 9 })]), '목표(최고 +1 = 11개)에 2개 모자람');
});
test('nearMiss: 목표 달성 → 다음 계급까지', () => {
  assert.equal(last([T(21, 9, { n: 10 })]), '다음 계급(상병)까지 2개');
});
test('nearMiss: 병장 달성 → 부사관 박자 열림', () => {
  assert.equal(last([T(21, 9, { n: 15 })]), '부사관 박자(1.5/3초)가 열렸어요');
});
test('nearMiss: 도전 실패(문턱 개수 모자람)', () => {
  assert.equal(last([T(21, 9, { n: 12 }), T(22, 9, { n: 9, down: 2, challenge: true, target: 9, challengeOk: false })]), '9개째에서 놓침, 3개 차이');
});
test('nearMiss: 도전 박자 부족, 도전 성공', () => {
  assert.equal(last([T(21, 9, { n: 12, up: 2, challenge: true })]), '박자 도전은 내려오기를 0.5초 늦춰야 해요');
  assert.equal(last([T(21, 9, { n: 5, down: 2, challenge: true })]), '박자 도전 성공 (목표 3개)');
});
test('nearMiss: 하루 한도', () => {
  assert.equal(last([1, 2, 3, 4].map(h => T(21, h, { n: 5, mode: 'train' }))), '오늘 경험치는 3세트까지예요. 내일 다시');
});

test('부사관 진급 배지: 부사관 박자 측정만', () => {
  const ids = c => PU.newBadges(Object.assign({ st: { sets: 1, streak: 1, days: 1, total: 5 }, at: new Date(2026, 11, 21, 9).getTime(), test: true, challenge: false }, c), {});
  assert.ok(ids({ n: 5, si: 1 }).includes('k5'));
  assert.ok(!ids({ n: 5, si: 0 }).includes('k5'));
});

test('mergeHist: id나 같은 분·개수·모드면 하나로', () => {
  const a = [{ id: 'x', at: new Date(2026, 11, 16, 12, 10, 33).getTime(), n: 12, mode: 'test' }];
  const b = [{ at: new Date(2026, 11, 16, 12, 10).getTime(), n: 12, mode: 'test' }, { id: 'x', at: 1, n: 1 }, { id: 'y', at: 2, n: 3, mode: 'train' }];
  const m = PU.mergeHist(a, b);
  assert.equal(m.length, 2);
  assert.equal(m[0].id, 'x'); // 최근 것이 앞
});

test('ensureIds: id 없는 기록에만 붙인다', () => {
  const h = [{ at: 1, n: 1 }, { id: 'a', at: 2, n: 2 }];
  assert.equal(PU.ensureIds(h), 1);
  assert.match(h[0].id, /^[0-9a-f-]{36}$/);
  assert.equal(h[1].id, 'a');
});

test('nearMiss: 이미 열린 박자는 다시 열렸다고 하지 않는다', () => {
  assert.equal(last([T(21, 9, { n: 15 }), T(22, 9, { n: 16 })]), '병 최고 계급이에요');
});

test('도전 판정: target이 없어도 서버 판정식으로 판정하고 문구에 NaN 없음', () => {
  const sc = PU.scoreHistory([T(21, 9, { n: 9, down: 2, challenge: true })]);
  assert.equal(sc.rows[0].xp, 5 + 10);
  const msg = PU.nearMiss(sc, sc.rows[0]);
  assert.equal(msg, '박자 도전 성공 (목표 3개)');
  assert.ok(!msg.includes('NaN'));
});

test('도전 판정: 저장된 target·challengeOk는 무시하고 그 시각 계급 문턱으로 판정', () => {
  const sc = PU.scoreHistory([T(21, 9, { n: 12 }), T(22, 9, { n: 7, down: 2, challenge: true, target: 3, challengeOk: true })]);
  assert.equal(sc.rows[1].chx, 0);
  assert.equal(sc.rows[1].xp, 5);
  assert.equal(PU.nearMiss(sc, sc.rows[1]), '7개째에서 놓침, 5개 차이');
});

test('scoreHistory: 같은 시각이면 id 순으로 정렬(입력 순서와 무관)', () => {
  const at = new Date(2026, 11, 21, 9).getTime();
  const sc = PU.scoreHistory([{ id: 'b', at, n: 12, up: 1.5, down: 1.5, mode: 'test' }, { id: 'a', at, n: 10, up: 1.5, down: 1.5, mode: 'test' }]);
  assert.deepEqual(sc.rows.map(r => r.h.id), ['a', 'b']);
});

test('scoreHistory: 0개 세트는 하루 한도에 세지 않는다', () => {
  const sc = PU.scoreHistory([0, 0, 0, 10, 10, 10, 10].map((n, i) => T(21, i + 1, { n, mode: 'train' })));
  assert.deepEqual(sc.rows.map(r => r.capped), [false, false, false, false, false, false, true]);
  assert.deepEqual(sc.rows.map(r => r.xp), [0, 0, 0, 5, 5, 5, 0]);
});

test('mergeHist: id가 서로 다르면 같은 분·개수·모드여도 둘 다 둔다', () => {
  const at = new Date(2026, 11, 16, 12, 10).getTime();
  const m = PU.mergeHist([{ id: 'p', at, n: 10, mode: 'test' }], [{ id: 'q', at: at + 5000, n: 10, mode: 'test' }]);
  assert.equal(m.length, 2);
});

test('leavesLeft: 음수가 되지 않는다', () => {
  assert.equal(PU.leavesLeft(['2026-12-01', '2026-12-08', '2026-12-15'], noon(2026, 12, 29)), 0);
});

test('leaveDays: 토요일에 시작하면 다음 월요일부터 평일 5일', () => {
  const off = PU.leaveDays(['2026-12-26']);
  assert.deepEqual(Array.from(off).sort(), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']);
});

test('병 진급·박자 배지: 도전 세트와 병 박자 아닌 세트(si≠0)는 건너뜀', () => {
  const ids = c => PU.newBadges(Object.assign({ st: { sets: 1, streak: 1, days: 1, total: 5 }, at: new Date(2026, 11, 21, 9).getTime(), test: true, challenge: false, up: 1.5, down: 1.5 }, c), {});
  assert.ok(ids({ n: 12, si: 0 }).includes('r12'));
  assert.ok(!PU.BADGES.some(x => x.id === 'tempo')); // 「UDT 박자」는 상병 진급과 같아서 뺐다(2026-12-24)
  const ch = ids({ n: 12, si: 0, challenge: true });
  assert.ok(!ch.includes('r12') && !ch.includes('r10') && !ch.includes('tempo'));
  assert.ok(!ids({ n: 15, si: -1, up: 1, down: 1 }).includes('r15')); // 1/1초는 계급 없음
  assert.ok(!ids({ n: 9, si: 1 }).includes('r9')); // 부사관 박자 세트는 병 진급 배지가 아님
});

test('backfillRanks: 도전 기록·빠른 박자 기록은 건너뜀', () => {
  const have = {};
  const hist = [T(21, 9, { n: 15, challenge: true, target: 12 }), T(22, 9, { n: 15, up: 1, down: 1 }), T(23, 9, { n: 6 })];
  const added = PU.backfillRanks(hist, have);
  assert.ok(added.includes('r6') && added.includes('r3'));
  assert.ok(!added.includes('r9') && !added.includes('r15'));
  assert.equal(have.r6, hist[2].at);
});

test('nearMiss: 한도를 채운 측정 세트는 한도 문구 대신 계급 정보', () => {
  const hist = [1, 2, 3].map(h => T(21, h, { n: 5, mode: 'train' })).concat([T(21, 4, { n: 10 })]);
  const sc = PU.scoreHistory(hist);
  assert.equal(sc.rows[3].capped, true);
  assert.equal(PU.nearMiss(sc, sc.rows[3]), '다음 계급(상병)까지 2개');
});

test('backfillRanks: 병장 뒤 부사관 박자 세트는 병 진급 배지로 채우지 않음(실시간 판정과 같음)', () => {
  const have = {};
  const hist = [T(21, 9, { n: 15 }), T(22, 9, { n: 18, down: 3 })];
  const added = PU.backfillRanks(hist, have);
  assert.ok(added.includes('r15'));
  assert.ok(!added.includes('r18'));
  assert.equal(have.r15, hist[0].at);
});

/* 로그인·동기화 판단 */
const U1 = 'u-1', U2 = 'u-2';
const S = (d, h, extra) => Object.assign(T(d, h, { n: 5 }), { id: `id-${d}-${h}` }, extra);

test('validSet: DB 제약과 같은 기준(개수 0~100 정수, 모드, 문자열 id)', () => {
  assert.equal(PU.validSet(S(21, 9)), true);
  assert.equal(PU.validSet(S(21, 9, { n: 101 })), false);
  assert.equal(PU.validSet(S(21, 9, { n: 100 })), true);
  assert.equal(PU.validSet(S(21, 9, { n: -1 })), false);
  assert.equal(PU.validSet(S(21, 9, { n: 5.5 })), false);
  assert.equal(PU.validSet(S(21, 9, { mode: 'x' })), false);
  assert.equal(PU.validSet(S(21, 9, { mode: undefined })), true);
  assert.equal(PU.validSet(S(21, 9, { id: undefined })), false);
  assert.equal(PU.validSet(S(21, 9, { at: NaN })), false);
});

test('mine: owner가 없거나 내 것인 기록만', () => {
  const hist = [S(21, 9), S(22, 9, { owner: U1 }), S(23, 9, { owner: U2 })];
  assert.deepEqual(PU.mine(hist, U1).map(h => h.id), ['id-21-9', 'id-22-9']);
});

// 동기화 시험의 「지금」: 2026-12-21 주가 아직 열려 있는 때(그 주는 12-29 00:00 KST에 닫힌다). 시험이 실행 날짜에 따라 달라지지 않게 고정한다
const OPEN_NOW = Date.parse('2026-12-24T12:00:00+09:00');

test('planPush: 서버에 없는 내 기록만 고른다 — xp는 비교하지 않는다(서버가 계산), 남의 기록은 제외', () => {
  const hist = [S(21, 9), S(22, 9, { owner: U1 }), S(23, 9, { owner: U2 }), S(24, 9)];
  // 서버의 xp가 화면 계산과 달라도(22일 999) 다시 올리지 않는다 — 클라이언트는 xp를 쓸 수 없다
  const server = [{ id: 'id-21-9', xp: 0 }, { id: 'id-22-9', xp: 999 }];
  const plan = PU.planPush(hist, server, U1, { now: OPEN_NOW });
  assert.deepEqual(plan.push.map(h => h.id), ['id-24-9']); // 21·22일은 서버에 있음, 23일은 남의 기록
  assert.deepEqual(plan.closed, []);
  assert.ok(!('xp' in plan.push[0]), '올릴 기록에 xp를 붙이지 않는다');
});

test('planPush: 올릴 순서는 시각순(같은 시각이면 id 순)이고 기록 객체를 그대로 준다', () => {
  const a = S(23, 9), b = S(21, 9), c = S(22, 9);
  const plan = PU.planPush([a, b, c], [], U1, { now: OPEN_NOW });
  assert.deepEqual(plan.push.map(h => h.id), ['id-21-9', 'id-22-9', 'id-23-9']);
  assert.equal(plan.push[0], b);
});

test('planPush: 닫힌 주의 기록은 올리지 않고 closed로 따로 센다(서버가 거부해 묶음 전체가 막히므로)', () => {
  const hist = [S(21, 9), S(28, 9), S(29, 9)];
  const now = Date.parse('2026-12-29T09:00:00+09:00'); // 12-21 주는 닫힘, 12-28 주는 열림
  const plan = PU.planPush(hist, [], U1, { now, createdAt: '2026-12-01T00:00:00+09:00' });
  assert.deepEqual(plan.push.map(h => h.id), ['id-28-9', 'id-29-9']);
  assert.deepEqual(plan.closed.map(h => h.id), ['id-21-9']);
});

test('planPush: 첫 로그인 가져오기 — 프로필 생성 전 기록은 가입 7일 안이면 닫힌 주라도 올린다', () => {
  const hist = [S(21, 9)];
  const createdAt = '2026-12-30T10:00:00+09:00';
  const in6 = Date.parse('2027-01-05T10:00:00+09:00'), in7 = Date.parse('2027-01-06T10:00:00+09:00');
  assert.deepEqual(PU.planPush(hist, [], U1, { now: in6, createdAt }).push.map(h => h.id), ['id-21-9']);
  assert.deepEqual(PU.planPush(hist, [], U1, { now: in7, createdAt }).closed.map(h => h.id), ['id-21-9']);
});

test('planPush: 올릴 수 없는 기록은 목록에서 빼고 invalidSets가 센다', () => {
  const hist = [S(21, 9), S(22, 9, { n: 150 }), S(23, 9, { id: undefined })];
  assert.deepEqual(PU.planPush(hist, [], U1, { now: OPEN_NOW }).push.map(h => h.id), ['id-21-9']);
  assert.equal(PU.invalidSets(hist, U1).length, 2);
  assert.equal(PU.invalidSets([S(22, 9, { n: 150, owner: U1 })], U1).length, 0); // 이미 서버에 있는 것은 세지 않음
});

test('weekClosed: 세트의 KST 주 월요일 + 8일(다음 주 화 00:00 KST)부터 닫힌다 — 기기 시간대와 무관', () => {
  const monStart = Date.parse('2026-12-21T00:00:00+09:00');      // 12-21 주의 첫 순간
  const sunEnd = Date.parse('2026-12-27T23:59:59.999+09:00');    // 12-21 주의 마지막 순간
  const nextMon = Date.parse('2026-12-28T00:00:00+09:00');       // 다음 주의 첫 순간
  const closes = Date.parse('2026-12-29T00:00:00+09:00');        // 12-21 주가 닫히는 때(화 00:00 KST)
  assert.equal(PU.weekClosed(monStart, closes - 1), false);
  assert.equal(PU.weekClosed(monStart, closes), true);
  assert.equal(PU.weekClosed(sunEnd, closes - 1), false);
  assert.equal(PU.weekClosed(sunEnd, closes), true);
  // 월 00:00 KST의 세트는 새 주 — 다음 주 화요일(01-05)까지 열려 있다
  assert.equal(PU.weekClosed(nextMon, closes), false);
  assert.equal(PU.weekClosed(nextMon, Date.parse('2027-01-05T00:00:00+09:00') - 1), false);
  assert.equal(PU.weekClosed(nextMon, Date.parse('2027-01-05T00:00:00+09:00')), true);
  // UTC로는 일요일 15:00이지만 KST로는 월요일 00:00 — KST 주로 판단한다
  assert.equal(PU.weekClosed(Date.parse('2026-12-27T15:00:00Z'), closes), false);
});

test('uploadable: 열린 주는 올림, 닫힌 주는 프로필 생성 전 기록이면서 가입 7일 안일 때만(서버 sets_guard와 같음)', () => {
  const h = { at: Date.parse('2026-12-22T09:00:00+09:00') };    // 12-21 주(12-29 00:00 KST에 닫힘)
  const pc = '2026-12-30T10:00:00+09:00', pcMs = Date.parse(pc);
  assert.equal(PU.uploadable(h, null, Date.parse('2026-12-28T23:00:00+09:00')), true);  // 아직 열림
  assert.equal(PU.uploadable(h, pc, pcMs + 6 * 864e5), true);                            // 가입 6일째
  assert.equal(PU.uploadable(h, pc, pcMs + 7 * 864e5 - 1), true);                        // 7일 직전
  assert.equal(PU.uploadable(h, pc, pcMs + 7 * 864e5), false);                           // 7일이 지남
  assert.equal(PU.uploadable(h, pcMs, pcMs + 864e5), true);                              // 생성 시각이 숫자여도 같음
  assert.equal(PU.uploadable(h, null, Date.parse('2026-12-29T00:00:00+09:00')), false);  // 생성 시각 모름 = 예외 없음
  assert.equal(PU.uploadable(h, 'not-a-date', Date.parse('2026-12-29T00:00:00+09:00')), false);
  // 프로필을 만든 뒤의 기록은 닫힌 주면 예외가 없다
  const late = { at: Date.parse('2026-12-24T09:00:00+09:00') };
  assert.equal(PU.uploadable(late, '2026-12-23T00:00:00+09:00', Date.parse('2026-12-29T00:00:00+09:00')), false);
});

test('setServerXp: 서버 행의 xp를 같은 id 기록의 sxp로 둔다(화면 계산 xp는 건드리지 않음)', () => {
  const hist = [S(21, 9), S(22, 9), S(23, 9, { sxp: 3 })];
  const n = PU.setServerXp(hist, [{ id: 'id-21-9', xp: 7 }, { id: 'id-23-9', xp: '12' }, { id: 'id-99', xp: 5 }, { id: 'id-22-9', xp: null }]);
  assert.equal(n, 2);
  assert.equal(hist[0].sxp, 7); assert.equal(hist[2].sxp, 12);
  assert.ok(!('sxp' in hist[1]), 'xp가 없는 행은 sxp를 만들지 않는다');
});

test('markOwned: 서버에 있는 id에만 owner를 붙인다', () => {
  const hist = [S(21, 9), S(22, 9), S(23, 9, { owner: U2 })];
  assert.equal(PU.markOwned(hist, ['id-21-9', 'id-23-9'], U1), 1);
  assert.equal(hist[0].owner, U1); assert.equal(hist[1].owner, undefined); assert.equal(hist[2].owner, U2);
});

test('forget: 로그아웃하면 그 계정 소유 기록만 지우고 owner 없는 기록은 남긴다', () => {
  const hist = [S(21, 9), S(22, 9, { owner: U1 }), S(23, 9, { owner: U2 })];
  assert.deepEqual(PU.forget(hist, U1).map(h => h.id), ['id-21-9', 'id-23-9']);
  assert.equal(hist.length, 3); // 원본은 건드리지 않는다
});

test('syncErrorKind: 연결 오류와 서버 거부를 나눈다', () => {
  assert.equal(PU.syncErrorKind(new TypeError('Failed to fetch')), 'network');
  assert.equal(PU.syncErrorKind({ name: 'AuthRetryableFetchError' }), 'network');
  assert.equal(PU.syncErrorKind({ code: '23514', message: 'check' }), 'server');
  assert.equal(PU.syncErrorKind(new Error('x')), 'other');
  assert.equal(PU.syncErrorKind(null), 'other');
});

test('cut12: 12자는 글자(코드 포인트) 단위로 자른다', () => {
  assert.equal(PU.cut12('가'.repeat(15)), '가'.repeat(12));
  assert.equal(PU.cut12('😀'.repeat(13)), '😀'.repeat(12));
  assert.equal(PU.cut12('짧음'), '짧음');
});

test('loginStep: 별명 → 올릴지 묻기 → 바로 동기화 순서', () => {
  assert.equal(PU.loginStep({ hasProfile: false, localCount: 5, linked: null, uid: U1 }), 'nick'); // 별명을 정하기 전에는 아무것도 안 올린다
  assert.equal(PU.loginStep({ hasProfile: false, localCount: 0, linked: U1, uid: U1 }), 'nick');
  assert.equal(PU.loginStep({ hasProfile: true, localCount: 5, linked: null, uid: U1 }), 'link');
  assert.equal(PU.loginStep({ hasProfile: true, localCount: 5, linked: U2, uid: U1 }), 'link'); // 다른 계정으로 연결돼 있었음
  assert.equal(PU.loginStep({ hasProfile: true, localCount: 0, linked: null, uid: U1 }), 'sync'); // 기록이 없으면 묻지 않고 연결
  assert.equal(PU.loginStep({ hasProfile: true, localCount: 5, linked: U1, uid: U1 }), 'sync');
});

test('dropOthers: 다른 계정 소유 기록만 지운다(내 것·owner 없는 것은 남김)', () => {
  const hist = [S(21, 9), S(22, 9, { owner: U1 }), S(23, 9, { owner: U2 })];
  assert.deepEqual(PU.dropOthers(hist, U1).map(h => h.id), ['id-21-9', 'id-22-9']);
  assert.equal(hist.length, 3);
});

test('staleLink: 연결 표시가 지금 로그인한 계정(또는 로그아웃 상태)과 다르면 정리 대상', () => {
  assert.equal(PU.staleLink(null, U1), 'keep');
  assert.equal(PU.staleLink(null, null), 'keep');
  assert.equal(PU.staleLink(U1, U1), 'keep');
  assert.equal(PU.staleLink(U1, U2), 'drop');
  assert.equal(PU.staleLink(U1, null), 'drop'); // 세션이 복구되지 않은 채 연결 표시만 남음
});

/* 리뷰 반영 시험(2단계 검토) */
test('부상 휴가 날은 경험치 날(주 5일)을 소모하지 않는다', () => {
  const days = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10'];
  const sc = PU.scoreHistory(days.map(d => V(d, 8)), Object.assign({ sick: [{ start: '2027-01-04', end: '2027-01-05' }] }, SUP10));
  assert.deepEqual(sc.rows.map(r => r.sick), [true, true, false, false, false, false, false]);
  assert.deepEqual(sc.rows.map(r => r.weekFull), [false, false, false, false, false, false, false]); // 휴가 뒤 5일(수~일)이 모두 경험치 날
  assert.deepEqual(sc.rows.map(r => r.xp), [0, 0, 15, 15, 15, 15, 15]);
});

test('보급 값을 모르는 복귀일: lotx 0, 그래도 복귀 보급 1회는 쓴 것으로 센다', () => {
  const hist = [V('2027-01-04', 8), V('2027-01-08', 8), V('2027-01-15', 8)];
  const sc = PU.scoreHistory(hist, { supplyOf: d => (d === '2027-01-08' ? undefined : 10) });
  assert.deepEqual(sc.rows.map(r => [r.lotx, !!r.supplyPending]), [[10, false], [0, true], [10, false]]); // 1-15는 28일 안이라 복귀 +15 없음
  assert.equal(sc.rows[1].xp, 5);
});

test('4주 최고 경신 창 경계: 27일 전 기준은 창 안, 28일 전은 창 밖', () => {
  const run = last => PU.scoreHistory([V('2026-11-30', 15, 'test'), V('2026-12-28', 12, 'test'), V(last, 13, 'test')]).rows[2].recent;
  assert.equal(run('2027-01-24'), true);  // 12-28 + 27일 → 12가 창 안, 13 > 12
  assert.equal(run('2027-01-25'), false); // 12-28 + 28일 → 창이 비어 해당 없음
});

test('휘장 분모 8일 경계: 8일이면 등급, 7일이면 휴가', () => {
  const sc = attend(20), weekdays = [];
  for (let d = '2027-01-04'; d <= '2027-01-29'; d = PU.addDays(d, 1)) if (!PU.isWeekend(d)) weekdays.push(d);
  assert.deepEqual(PU.badgeOf(sc, [], NOW_B, { holidays: new Set(weekdays.slice(0, 12)) }), { att: 8, den: 8, label: '개근' });
  assert.deepEqual(PU.badgeOf(sc, [], NOW_B, { holidays: new Set(weekdays.slice(0, 13)) }), { att: 7, den: 7, label: '휴가' });
});

test('휘장: 오늘은 오늘 운동했을 때만 분모에 넣는다', () => {
  const FRI = noon(2027, 1, 29); // 금요일, 창 평일 20일(오늘 포함)
  assert.deepEqual(PU.badgeOf(attend(19), [], FRI), { att: 19, den: 19, label: '개근' }); // 오늘 전까지 다 했고 아직 안 한 날: 95%가 아니라 개근
  assert.deepEqual(PU.badgeOf(attend(20), [], FRI), { att: 20, den: 20, label: '개근' }); // 오늘 한 뒤: 분모에 들어옴
  assert.deepEqual(PU.badgeOf(attend(18), [], FRI), { att: 18, den: 19, label: '금' });   // 어제를 빠뜨림 + 오늘 아직: 18/19
});

test('장교 해금: 원사(부사관 14) AND 20호봉이어야 하고, 한 번 열리면 영구', () => {
  const hist = [V('2027-01-04', 15, 'test'), V('2027-01-11', 14, 'test', { down: 3 }), V('2027-01-18', 5, 'test'), V('2027-01-25', 5)]; // 측정 세트에서만 해금을 판정한다
  assert.equal(PU.scoreHistory(hist).unlocked, 2); // 원사까지 가도 근속 1호봉
  assert.equal(PU.scoreHistory(hist, { hobongAt: () => 19 }).unlocked, 2);
  assert.equal(PU.scoreHistory(hist, { hobongAt: () => 20 }).unlocked, 3);
  assert.equal(PU.scoreHistory(hist, { hobongAt: day => (day === '2027-01-18' ? 20 : 1) }).unlocked, 3); // 한 번 열린 뒤 호봉이 내려가도 유지
  const noNco = [V('2027-01-04', 15, 'test'), V('2027-01-11', 13, 'test', { down: 3 })];
  assert.equal(PU.scoreHistory(noNco, { hobongAt: () => 20 }).unlocked, 2); // 원사 미달
});

test('nearMiss 도전: 같은 주 둘째 도전은 이미 받았다고, 박자 실패는 실제 원인을 말한다', () => {
  const c = (d, o) => T(d, 9, Object.assign({ n: 5, challenge: true, down: 2 }, o));
  const msgs = hist => { const sc = PU.scoreHistory(hist); return sc.rows.map(r => PU.nearMiss(sc, r)); };
  assert.deepEqual(msgs([c(21), c(22)]), ['박자 도전 성공 (목표 3개)', '이번 주 도전 보너스는 이미 받았어요']);
  assert.equal(msgs([c(21, { up: 1 })])[0], '올라가기를 신분 박자로 지켜야 해요');
  assert.equal(msgs([c(21, { down: 1.5 })])[0], '박자 도전은 내려오기를 0.5초 늦춰야 해요');
  assert.equal(msgs([c(21, { up: 1, down: 1.5 })])[0], '올라가기는 신분 박자로 지키고 내려오기는 0.5초 늦춰야 해요');
  // 하루 한도에 걸린 도전 세트(조건은 맞음)
  const full = [1, 2, 3].map(h => T(21, h, { n: 5, mode: 'train' })).concat([T(21, 4, { n: 5, challenge: true, down: 2 })]);
  assert.equal(msgs(full)[3], '이번 주 도전 보너스는 이미 받았어요');
});

test('같은 시각이면 id 코드 순으로 정렬(기기 언어와 무관, 대소문자 구분)', () => {
  const at = PU.kts('2027-01-04', 9, 0), mk = id => ({ id, at, n: 3, up: 1.5, down: 1.5, mode: 'train' });
  assert.deepEqual(PU.scoreHistory([mk('b'), mk('B'), mk('a'), mk('A')]).rows.map(r => r.h.id), ['A', 'B', 'a', 'b']);
});

test('supplyOf가 "15"처럼 문자열을 줘도 숫자로 받고, 빈 문자열·null은 모르는 값으로 본다', () => {
  const lot = v => PU.scoreHistory([V('2027-01-04', 8)], { supplyOf: () => v }).rows[0];
  assert.equal(lot('15').lotx, 15);
  assert.equal(lot('15').xp, 20);
  assert.equal(lot(15).lotx, 15);
  for (const bad of ['', null, undefined, 'abc', NaN]) { const r = lot(bad); assert.deepEqual([r.lotx, r.supplyPending], [0, true]); }
});

test('opts.sick가 잘못돼도 그 항목만 무시하고 계속 계산한다', () => {
  const bad = [null, {}, { end: '2027-01-06' }, { start: 'abc' }, { start: '2027-13-40' }, { start: '2027-1-5' }, { start: 20270105 },
    { start: '2027-01-05', end: 'xx' }, { start: '2027-01-11', end: '2027-01-11' }];
  assert.deepEqual(Array.from(PU.sickDays(bad)), ['2027-01-11']);
  assert.equal(PU.sickDays('x').size, 0);
  assert.equal(PU.sickDays(undefined).size, 0);
  const sc = PU.scoreHistory([V('2027-01-11', 8), V('2027-01-12', 8)], Object.assign({ sick: bad }, SUP10));
  assert.deepEqual(sc.rows.map(r => r.sick), [true, false]);
  assert.equal(PU.hobongOf(sc, [], noon(2027, 1, 13), { sick: bad }).hobong, 1);
  assert.deepEqual(PU.badgeOf(sc, [], noon(2027, 1, 13), { sick: bad }), { att: 1, den: 18, label: '-' }); // 1-11만 부상 휴가, 오늘(1-13)은 아직 안 함
});
