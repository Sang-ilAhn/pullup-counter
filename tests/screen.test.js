// 화면용 판단 함수(오늘 카드·다음 목표·보급 줄·순위 줄·차트·도움말) 시험 — UI 설계 3·4·5·6·9·15절
const test = require('node:test');
const assert = require('node:assert/strict');
const PU = require('../game.js');

let seq = 0;
const S = (day, n, mode = 'train', o = {}) => {
  const { hh = 12, mm = 0, ...rest } = o; seq++;
  return Object.assign({ id: 'z' + String(seq).padStart(5, '0'), at: PU.kts(day, hh, mm), n, up: 1.5, down: 1.5, mode }, rest);
};
const NOW = d => PU.kts(d, 15, 0);
const SUP = { supplyOf: () => 10 };

test('parseExport는 없다(기록 붙여 넣기 제거), mergeHist는 남는다', () => {
  assert.equal(PU.parseExport, undefined);
  assert.equal(typeof PU.mergeHist, 'function');
});

/* 오늘 세트·이번 주 경험치 날 */
test('todaySets: 1개 이상 세트만, 최대 3', () => {
  const day = '2027-01-05';
  assert.equal(PU.todaySets([S(day, 0), S(day, 5), S(day, 5)], NOW(day)), 2);                  // 0개 세트는 안 센다
  assert.equal(PU.todaySets([1, 2, 3, 4].map(h => S(day, 5, 'train', { hh: h })), NOW(day)), 3); // 4번째는 경험치 없음
  assert.equal(PU.todaySets([], NOW(day)), 0);
});

test('todaySets: KST 날짜 경계(전날 23:59는 오늘이 아님)', () => {
  const hist = [S('2027-01-04', 5, 'train', { hh: 23, mm: 59 }), S('2027-01-05', 5, 'train', { hh: 0, mm: 0 })];
  assert.equal(PU.todaySets(hist, PU.kts('2027-01-05', 0, 30)), 1);
  assert.equal(PU.todaySets(hist, PU.kts('2027-01-04', 23, 59)), 1);
});

test('todaySets: 부상 휴가 날과 주 5일이 찬 6번째 날은 경험치가 없으므로 0', () => {
  const sick = [{ start: '2027-01-05', end: '2027-01-05' }];
  assert.equal(PU.todaySets([S('2027-01-05', 5)], NOW('2027-01-05'), { sick }), 0);
  const six = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09'].map(d => S(d, 5));
  assert.equal(PU.todaySets(six, NOW('2027-01-09')), 0);
  assert.equal(PU.todaySets(six, NOW('2027-01-08')), 1);
});

test('weekDaysUsed: 이번 주 경험치를 받은 날 수, 최대 5', () => {
  const week = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10'];
  assert.equal(PU.weekDaysUsed(week.map(d => S(d, 5)), NOW('2027-01-10')), 5);   // 6·7번째 날은 안 센다
  assert.equal(PU.weekDaysUsed(week.slice(0, 3).map(d => S(d, 5)), NOW('2027-01-06')), 3);
  assert.equal(PU.weekDaysUsed([S('2027-01-04', 0), S('2027-01-05', 5), S('2027-01-05', 5)], NOW('2027-01-06')), 1); // 0개 세트, 같은 날 여러 세트
  assert.equal(PU.weekDaysUsed([S('2026-12-31', 5), S('2027-01-04', 5)], NOW('2027-01-05')), 1); // 지난 주는 안 센다
  assert.equal(PU.weekDaysUsed([S('2027-01-05', 5)], NOW('2027-01-06'), { sick: [{ start: '2027-01-05', end: '2027-01-05' }] }), 0);
  assert.equal(PU.weekDaysUsed([], NOW('2027-01-06')), 0);
});

/* 훈련 권장 개수·오늘 할 일 */
test('trainSuggest: 현재 신분 최고 − 2(최소 1), 측정 기록이 없으면 0', () => {
  assert.equal(PU.trainSuggest({ best: [0, 0, 0, 0], unlocked: 1 }), 0);
  assert.equal(PU.trainSuggest({ best: [2, 0, 0, 0], unlocked: 1 }), 1);   // 계급 전이라도 측정 기록이 있으면 최소 1
  assert.equal(PU.trainSuggest({ best: [3, 0, 0, 0], unlocked: 1 }), 1);
  assert.equal(PU.trainSuggest({ best: [12, 0, 0, 0], unlocked: 1 }), 10);
  assert.equal(PU.trainSuggest({ best: [15, 8, 0, 0], unlocked: 2 }), 6);  // 현재 신분 = 부사관(중사)
  assert.equal(PU.trainSuggest({ best: [15, 3, 0, 0], unlocked: 2 }), 13); // 부사관 5개 미만이면 아직 병
});

test('todayPlan: 측정 없음 → first, 마지막 측정 7일 이상 → test, 그 밖 → train', () => {
  const now = NOW('2027-01-12');
  assert.deepEqual(PU.todayPlan([], now), { kind: 'first', text: '측정 모드로 첫 세트를 해 보세요 · 계급이 매겨져요', done: false, sets: 0, dots: '○○○' });
  const t = d => S(d, 12, 'test');
  assert.deepEqual(PU.todayPlan([t('2027-01-05')], now), { kind: 'test', text: '이번 주 측정해 보세요', done: false, sets: 0, dots: '○○○' }); // 7일 전
  const six = PU.todayPlan([t('2027-01-06')], now);                                                                                               // 6일 전
  assert.deepEqual([six.kind, six.text], ['train', '훈련 10개 × 3세트']);
  assert.equal(PU.todayPlan([S('2027-01-06', 12, 'train'), t('2026-12-01')], now).kind, 'test'); // 훈련은 측정이 아니다
});

test('todayPlan: 오늘 세트 수 ●○○, 3세트를 채우면 done', () => {
  const day = '2027-01-12', now = NOW(day), base = S('2027-01-10', 12, 'test');
  const p1 = PU.todayPlan([base, S(day, 10)], now);
  assert.deepEqual([p1.kind, p1.text, p1.done, p1.sets, p1.dots], ['train', '훈련 10개 × 3세트', false, 1, '●○○']);
  const p3 = PU.todayPlan([base, S(day, 10, 'train', { hh: 8 }), S(day, 10, 'train', { hh: 9 }), S(day, 10, 'train', { hh: 10 })], now);
  assert.deepEqual([p3.kind, p3.text, p3.done, p3.sets, p3.dots], ['train', '오늘 경험치 다 채웠어요', true, 3, '●●●']);
});

test('todayPlan: 부상 휴가 중에는 측정을 권하지 않는다', () => {
  const sick = [{ start: '2027-01-12', end: null }];
  assert.equal(PU.todayPlan([], NOW('2027-01-12'), { sick }).text, '부상 휴가 중에는 측정을 권하지 않아요');
  assert.equal(PU.todayPlan([S('2026-12-01', 12, 'test')], NOW('2027-01-12'), { sick }).kind, 'sick');
  const train = PU.todayPlan([S('2027-01-10', 12, 'test')], NOW('2027-01-12'), { sick }); // 이미 측정이 있어 훈련 권유였을 날도 휴가
  assert.deepEqual([train.kind, train.text, train.done], ['sick', '부상 휴가 중이에요 · 무리하지 마세요', true]);
  assert.equal(PU.todayPlan([S('2027-01-10', 12, 'test')], NOW('2027-01-12'), { sick: [{ start: '2027-01-13', end: null }] }).kind, 'train'); // 내일부터면 오늘은 평소대로
});

test('todayPlan: 주 5일이 찼고 오늘이 그 안에 없으면 weekFull(오늘이 5일 중 하루면 평소대로)', () => {
  const days = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'];
  const full = days.map(d => S(d, 5)).concat([S('2027-01-04', 12, 'test')]); // 마지막 측정이 최근이라 훈련 권유 상태
  const p = PU.todayPlan(full, NOW('2027-01-09'));
  assert.deepEqual([p.kind, p.text, p.done, p.sets], ['weekFull', '이번 주 경험치는 다 찼어요', true, 0]);
  assert.equal(PU.todayPlan(full, NOW('2027-01-08')).kind, 'train');     // 5번째 날 당일(세트 1개)은 아직 그 안
  assert.notEqual(PU.todayPlan(full, NOW('2027-01-11')).kind, 'weekFull'); // 다음 주 월요일
  const sixth = PU.todayPlan(full.concat([S('2027-01-09', 5)]), NOW('2027-01-09')); // 6번째 날에 세트를 해도 그대로 가득
  assert.deepEqual([sixth.kind, sixth.sets], ['weekFull', 0]);
});

test('todayPlan: 측정 판정은 한 기준(도전·0개·계급 없는 박자 제외, 부상 휴가 날 측정 포함)', () => {
  const now = NOW('2027-01-12');
  assert.equal(PU.todayPlan([S('2027-01-10', 12, 'test', { challenge: true, down: 2 })], now).kind, 'first');   // 도전은 측정이 아니다
  assert.equal(PU.todayPlan([S('2027-01-10', 0, 'test')], now).kind, 'first');                                  // 0개
  assert.equal(PU.todayPlan([S('2027-01-10', 12, 'test', { up: 1, down: 1 })], now).kind, 'first');             // 병 박자보다 빠르면 계급이 안 매겨짐
  assert.equal(PU.todayPlan([S('2027-01-10', 12, 'test')], now).kind, 'train');
  // 마지막 측정도 같은 기준: 7일 전 계급 측정 + 어제 도전·빠른 박자는 마지막 측정이 아님
  const hist = [S('2027-01-05', 12, 'test'), S('2027-01-11', 12, 'test', { challenge: true, down: 2 }), S('2027-01-11', 12, 'test', { up: 1, down: 1 })];
  assert.equal(PU.todayPlan(hist, now).kind, 'test');
  const sick = [{ start: '2027-01-11', end: '2027-01-11' }];                                                  // 부상 휴가 날 측정은 포함
  assert.equal(PU.todayPlan([S('2027-01-11', 12, 'test')], now, { sick }).kind, 'train');
});

/* 보급 줄 */
test('supplyLine: 문턱 안내·받음·보급의 날·연결 전', () => {
  const day = '2027-01-12';
  const line = (hist, opts, known) => PU.supplyLine(PU.scoreHistory(hist, opts), day, known);
  assert.equal(line([], SUP, true), '오늘의 보급: 6개 채우면 열려요');
  assert.equal(line([S('2027-01-05', 3, 'test')], SUP, true), '오늘의 보급: 3개 채우면 열려요'); // 병 박자 최고가 6 미만이면 그 값
  assert.equal(line([S(day, 4)], SUP, true), '오늘의 보급: 6개 채우면 열려요');
  assert.equal(line([S(day, 8)], { supplyOf: () => 15 }, true), '오늘의 보급 +15 받음');
  assert.equal(line([S(day, 8)], { supplyOf: () => 25 }, true), '오늘은 보급의 날! +25');
  assert.equal(line([S(day, 8)], {}, false), '보급 상자는 연결되면 열려요');                        // 서버 값을 아직 모름
  assert.equal(line([S(day, 8)], { supplyOf: () => 15 }, false), '보급 상자는 연결되면 열려요');   // 오프라인이면 받은 값도 확정 전
});

test('supplyLine: supplyKnown을 생략하면 아는 것으로 본다', () => {
  const day = '2027-01-12';
  assert.equal(PU.supplyLine(PU.scoreHistory([S(day, 8)], { supplyOf: () => 15 }), day), '오늘의 보급 +15 받음');
  assert.equal(PU.supplyLine(PU.scoreHistory([S(day, 8)], {}), day), '보급 상자는 연결되면 열려요');
});

test('supplyLine: 오늘 보급을 받을 수 없는 날은 이유와 함께 알린다', () => {
  const line = (hist, day, opts = SUP) => PU.supplyLine(PU.scoreHistory(hist, opts), day, true);
  assert.equal(line([], '2027-01-12', { sick: [{ start: '2027-01-12', end: null } ] }), '오늘은 보급이 없어요 · 부상 휴가 중');
  assert.equal(line([S('2027-01-12', 8)], '2027-01-12', { sick: [{ start: '2027-01-12', end: null }], supplyOf: () => 15 }), '오늘은 보급이 없어요 · 부상 휴가 중'); // 세트를 해도 휴가 날
  const days = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'];
  const full = days.map(d => S(d, 8));
  assert.equal(line(full, '2027-01-09'), '오늘은 보급이 없어요 · 이번 주 경험치는 다 찼어요');
  assert.equal(line(full.concat([S('2027-01-09', 8)]), '2027-01-09'), '오늘은 보급이 없어요 · 이번 주 경험치는 다 찼어요');
  assert.equal(line(full, '2027-01-08'), '오늘의 보급 +10 받음');            // 5번째 날 당일은 보급을 받았다
  assert.equal(line(full, '2027-01-11'), '오늘의 보급: 6개 채우면 열려요');   // 다음 주는 새로
  const used = [1, 2, 3].map(h => S('2027-01-12', 1, 'train', { hh: h }));   // 세트 3개를 1개씩 써서 문턱(6) 미달
  assert.equal(line(used, '2027-01-12'), '오늘은 보급이 없어요 · 오늘 경험치 세트를 다 썼어요');
  assert.equal(line([1, 2, 3].map(h => S('2027-01-12', 4, 'train', { hh: h })), '2027-01-12'), '오늘의 보급 +10 받음'); // 3세트를 써도 받았으면 받음이 먼저
});

test('supplyLine: 로그인 전이면 「로그인하면 열려요」, 오프라인이면 「연결되면 열려요」', () => {
  const day = '2027-01-05'; // 화요일
  const sc = PU.scoreHistory([S(day, 8)], {});
  assert.equal(PU.supplyLine(sc, day, 'login'), '보급 상자는 로그인하면 열려요');
  assert.equal(PU.supplyLine(sc, day, false), '보급 상자는 연결되면 열려요');
  assert.equal(PU.supplyLine(sc, day), '보급 상자는 연결되면 열려요');
  assert.equal(PU.supplyLine(PU.scoreHistory([S('2027-01-09', 8)], {}), '2027-01-09', 'login'), '오늘의 보급 +10 받음'); // 주말은 서버 없이 확정
});

test('supplyLine: 주말 보급은 +10 고정이라 연결과 무관', () => {
  const day = '2027-01-09';
  assert.equal(PU.supplyLine(PU.scoreHistory([S(day, 8)], {}), day, false), '오늘의 보급 +10 받음');
});

/* 다음 목표 */
test('nextGoal: 계급 없음 → 훈련병까지', () => {
  assert.deepEqual(PU.nextGoal({ best: [0, 0, 0, 0], unlocked: 1 }), { text: '훈련병까지 3개', pct: 0 });
  assert.deepEqual(PU.nextGoal({ best: [1, 0, 0, 0], unlocked: 1 }), { text: '훈련병까지 2개', pct: 33 });
});

test('nextGoal: 신분 안 다음 계급, 다음이 신분 마지막이면 다음 신분 박자 안내', () => {
  assert.deepEqual(PU.nextGoal({ best: [9, 0, 0, 0], unlocked: 1 }), { text: '상병까지 3개', pct: 0 });
  assert.deepEqual(PU.nextGoal({ best: [10, 0, 0, 0], unlocked: 1 }), { text: '상병까지 2개', pct: 33 });
  assert.deepEqual(PU.nextGoal({ best: [12, 0, 0, 0], unlocked: 1 }), { text: '병장까지 3개 · 15개면 부사관 박자가 열려요', pct: 0 });
  assert.deepEqual(PU.nextGoal({ best: [14, 0, 0, 0], unlocked: 1 }), { text: '병장까지 1개 · 15개면 부사관 박자가 열려요', pct: 67 });
  assert.deepEqual(PU.nextGoal({ best: [15, 5, 0, 0], unlocked: 2 }), { text: '중사까지 3개', pct: 0 });
});

test('nextGoal: 신분 끝이고 다음 신분이 열림 → 그 신분 첫 계급', () => {
  assert.deepEqual(PU.nextGoal({ best: [15, 0, 0, 0], unlocked: 2 }), { text: '하사까지 5개 · 부사관 박자', pct: 0 });
  assert.deepEqual(PU.nextGoal({ best: [16, 3, 0, 0], unlocked: 2 }), { text: '하사까지 2개 · 부사관 박자', pct: 60 });
});

test('nextGoal: 열 수 있는 마지막(원사)은 다음 신분이 잠겨 있다', () => {
  assert.deepEqual(PU.nextGoal({ best: [15, 11, 0, 0], unlocked: 2 }), { text: '원사까지 3개', pct: 0 }); // 장교 박자는 아직 안내하지 않는다
  assert.deepEqual(PU.nextGoal({ best: [15, 14, 0, 0], unlocked: 2 }), { text: '원사 달성 · 다음은 🔒 ???', pct: 100 });
});

/* 최근 성취 */
test('recentAchievement: 최근 7일 안 가장 새 배지, 오늘·어제·n일 전', () => {
  const now = NOW('2027-01-12'), at = (d, hh = 9) => PU.kts(d, hh, 0);
  assert.deepEqual(PU.recentAchievement({ r12: at('2027-01-12') }, now), { id: 'r12', name: '상병 진급', when: '오늘' });
  assert.deepEqual(PU.recentAchievement({ r12: at('2027-01-11', 23) }, now), { id: 'r12', name: '상병 진급', when: '어제' });
  assert.deepEqual(PU.recentAchievement({ r12: at('2027-01-09'), pb: at('2027-01-10') }, now), { id: 'pb', name: '최고 기록 경신', when: '2일 전' });
  assert.equal(PU.recentAchievement({}, now), null);
  assert.equal(PU.recentAchievement({ nope: at('2027-01-12') }, now), null); // 알 수 없는 배지 id는 무시
});

test('recentAchievement: 7일 전은 포함, 8일 전은 제외(KST 날짜 기준)', () => {
  const now = PU.kts('2027-01-12', 0, 10); // KST 자정 직후
  assert.equal(PU.recentAchievement({ r6: PU.kts('2027-01-05', 23, 59) }, now).when, '7일 전');
  assert.equal(PU.recentAchievement({ r6: PU.kts('2027-01-04', 23, 59) }, now), null);
});

test('recentAchievement: 같은 시각이면 우선순위(원사 > 병장 > … > 입대)', () => {
  const t = PU.kts('2027-01-12', 9, 0), now = NOW('2027-01-12');
  assert.equal(PU.recentAchievement({ first: t, pb: t, r15: t, k14: t }, now).id, 'k14');
  assert.equal(PU.recentAchievement({ first: t, pb: t, r15: t }, now).id, 'r15');
  assert.equal(PU.recentAchievement({ first: t, dawn: t }, now).id, 'dawn');
  assert.equal(PU.recentAchievement({ first: t, r3: t - 1000 }, now).id, 'first'); // 시각이 더 새로우면 우선순위보다 앞
});

/* 순위표 */
const board = (n, me, xpOf = i => 1000 - i * 10) => Array.from({ length: n }, (_, i) => ({ uid: 'u' + i, nickname: '이름' + i, xp: xpOf(i), is_me: i === me }));
const shape = out => out.map(r => (r.gap ? '…' : r.rank + (r.is_me ? '*' : '')));

test('boardRows: 10명 이하는 모두, 같은 경험치는 같은 순위 번호(1, 2, 2, 4)', () => {
  const out = PU.boardRows(board(10, 4));
  assert.equal(out.length, 10);
  assert.deepEqual(shape(out), ['1', '2', '3', '4', '5*', '6', '7', '8', '9', '10']);
  const tied = PU.boardRows([{ xp: 50 }, { xp: 40 }, { xp: 40 }, { xp: 30 }]);
  assert.deepEqual(tied.map(r => r.rank), [1, 2, 2, 4]);
  assert.deepEqual(tied.map(r => r.tie), [false, true, true, false]);
  assert.deepEqual(PU.boardRows([]), []);
});

test('boardRows: 서버 순서를 그대로 두고 원래 필드를 지킨다', () => {
  const rows = [{ nickname: 'b', xp: 5 }, { nickname: 'a', xp: 5 }, { nickname: 'c', xp: 9 }]; // 일부러 xp 순서가 아닌 입력
  assert.deepEqual(PU.boardRows(rows).map(r => r.nickname), ['b', 'a', 'c']);
  assert.equal(PU.boardRows(rows)[0].xp, 5);
});

test('boardRows: 11명부터 1~3위 + 내 위아래 2명, 겹치면 합치고 끝에 …', () => {
  assert.deepEqual(shape(PU.boardRows(board(11, 5))), ['1', '2', '3', '4', '5', '6*', '7', '8', '…']);  // 위아래 2명(4~8위)이 1~3위와 이어짐
  assert.deepEqual(shape(PU.boardRows(board(11, 0))), ['1*', '2', '3', '…']);
  assert.deepEqual(shape(PU.boardRows(board(11, 10))), ['1', '2', '3', '…', '9', '10', '11*']);        // 끝에서 잘림
});

test('boardRows: 114명 중 114위·중간 순위', () => {
  assert.deepEqual(shape(PU.boardRows(board(114, 113))), ['1', '2', '3', '…', '112', '113', '114*']);
  assert.deepEqual(shape(PU.boardRows(board(114, 49))), ['1', '2', '3', '…', '48', '49', '50*', '51', '52', '…']);
});

test('boardRows: 내가 목록에 없으면 1~3위만(…으로 이어짐)', () => {
  assert.deepEqual(shape(PU.boardRows(board(15, -1))), ['1', '2', '3', '…']);
  assert.equal(PU.boardRows(board(15, -1)).some(r => r.is_me), false);
});

test('boardRows: 공동 순위가 있어도 번호는 경험치로 정한다(114명 중 같은 경험치)', () => {
  const out = PU.boardRows(board(114, 113, i => (i >= 112 ? 5 : 1000 - i)));
  assert.deepEqual(out.slice(-3).map(r => [r.rank, r.tie]), [[112, false], [113, true], [113, true]]); // 마지막 두 명이 같은 xp면 둘 다 113위
});

test('boardGap: 1위·공동 1위·한 칸 위(같은 경험치는 건너뜀)', () => {
  const g = rows => PU.boardGap(rows);
  assert.equal(g([{ xp: 40, is_me: true }, { xp: 30 }]), '1위예요 · 2위와 10 XP 차이');
  assert.equal(g([{ xp: 40, is_me: true }]), '1위예요');
  assert.equal(g([{ xp: 40, is_me: true }, { xp: 40 }, { xp: 30 }]), '공동 1위예요');
  assert.equal(g([{ xp: 40 }, { xp: 40, is_me: true }, { xp: 30 }]), '공동 1위예요');
  assert.equal(g([{ xp: 50 }, { xp: 37, is_me: true }]), '한 칸 위까지 13 XP');
  assert.equal(g([{ xp: 50 }, { xp: 40 }, { xp: 40, is_me: true }]), '한 칸 위까지 10 XP'); // 같은 40은 건너뛰고 50과 비교
  assert.equal(g([{ xp: 50 }, { xp: 40, is_me: false }]), ''); // 내가 목록에 없음
  assert.equal(g([]), '');
});

test('boardGap: 114명 중 114위도 바로 위(다른 경험치)와 비교', () => {
  const rows = board(114, 113);
  assert.equal(PU.boardGap(rows), '한 칸 위까지 10 XP');
});

/* 차트 자료 */
test('chartDays: 오늘 포함 28일(오래된 날부터), 날마다 개수 합과 측정 최고', () => {
  const now = NOW('2027-01-28');
  const hist = [S('2027-01-28', 10, 'train'), S('2027-01-28', 5, 'test'), S('2027-01-28', 9, 'test', { challenge: true }), S('2027-01-01', 7, 'test')];
  const out = PU.chartDays(hist, now);
  assert.equal(out.length, 28);
  assert.equal(out[0].day, '2027-01-01');
  assert.equal(out[27].day, '2027-01-28');
  assert.deepEqual(out[27], { day: '2027-01-28', total: 24, best: 5 });  // 합은 훈련·측정·도전 모두, 최고는 도전을 뺀 측정
  assert.deepEqual(out[0], { day: '2027-01-01', total: 7, best: 7 });
  assert.deepEqual(out[1], { day: '2027-01-02', total: 0, best: null });
});

test('chartDays: 28일 범위 밖과 0개 세트는 제외', () => {
  const now = NOW('2027-01-28');
  const out = PU.chartDays([S('2026-12-31', 9, 'test'), S('2027-01-10', 0, 'test'), S('2027-01-29', 4)], now);
  assert.equal(out[0].day, '2027-01-01');
  assert.deepEqual(out.filter(d => d.total > 0), []);                       // 12-31(범위 밖), 0개, 미래(1-29)는 없음
  assert.equal(out.find(d => d.day === '2027-01-10').best, null);
  assert.equal(PU.chartDays([], now, 7).length, 7);
});

test('chartDays: KST 날짜로 센다(자정 직후 세트는 다음 날)', () => {
  const out = PU.chartDays([S('2027-01-27', 3, 'train', { hh: 23, mm: 59 }), S('2027-01-28', 4, 'train', { hh: 0, mm: 0 })], NOW('2027-01-28'));
  assert.deepEqual(out.slice(-2).map(d => d.total), [3, 4]);
});

/* 도움말 */
test('helpText: 계급', () => {
  assert.equal(PU.helpText('rank'), '측정 모드로 잰 한 세트 최고 개수로 정해져요. 병 박자(올라가기 1.5초·내려오기 1.5초)로 3개 훈련병, 6개 이병, 9개 일병, 12개 상병, 15개 병장. 병장이 되면 부사관 박자(내려오기 3초)가 열려요. 훈련 모드 세트는 계급에 들어가지 않아요. 한 번 오른 계급은 내려가지 않아요.');
});
test('helpText: 호봉·휴가권·부상 휴가·순위', () => {
  assert.equal(PU.helpText('hobong'), '300 XP마다 1호봉 올라요. 평일 열흘 꽉 채우면 약 1호봉, 평일 10일을 쉬면 1호봉 감봉이에요(평일 7일을 쉬면 미리 알려 드려요). 쉬어야 할 때는 휴가권을 쓰세요. 근속 각인판 빛이 10호봉 은빛, 25호봉 금빛, 50호봉 붉은 빛으로 바뀌어요.');
  assert.equal(PU.helpText('leave'), '한 달에 2장. 1장을 쓰면 그날부터 평일 5일은 호봉이 깎이는 날로 세지 않아요.');
  assert.equal(PU.helpText('sick'), '부상 휴가는 1년에 한 번, 평일 최대 30일까지 쓸 수 있어요. 쉬는 동안 호봉이 깎이지 않고 출석 엠블럼 계산에서도 빠져요. 세트 경험치·보급은 없어요(측정 최고와 적립은 남아요). 부상 휴가 중에는 측정을 권하지 않아요. 끝내기를 누르면 오늘까지 쉬고 내일부터 다시 경험치를 받아요.');
  assert.equal(PU.helpText('board'), '이번 주(월~일) 경험치 순서예요. 하루 3세트, 한 주 5일까지 들어가요. 이번 주 기록이 있는 사람만 보여요. 경험치가 같으면 같은 순위이고, 그 주에 먼저 도달한 사람이 위에 보여요.');
});
test('helpText: 오늘의 보급·경험치(RULE_V2 설계 2-4)', () => {
  const supply = '오늘의 보급: 그날 한 개수가 6개(내 최고가 6개보다 적으면 내 최고)에 닿으면 +10, +15, +25 중 하나. 그날 처음 연 사람이 상자를 열고, 그날 운동한 사람은 모두 같은 보급을 받아요. +25 없이 평일 20일이 지나면 다음 평일은 꼭 +25예요. 평일 3일 이상 쉬고 돌아온 날은 최소 +15(4주에 1번).';
  assert.equal(PU.helpText('supply'), supply);
  assert.equal(PU.helpText('xp'), [
    '경험치는 이렇게 쌓여요',
    '1. 세트 하나 = 개수만큼 경험치, 5개까지. 측정이든 훈련이든 같아요. 하루 3세트, 한 주 5일까지 쳐요.',
    '2. ' + supply,
    '3. 처음 잰 측정은 기준선이에요. 그 뒤 측정으로 최고 기록이 오르면 1개마다 10 XP가 적립돼요. 최고가 안 올라도 최근 4주 최고를 넘으면 30 XP가 적립돼요(4주에 1번). 적립은 최고−2개 이상 한 측정에서 한 주 30까지 받아요.',
    '4. 박자 도전(내려오기 +0.5초로 지금 계급 개수)에 성공하면 주 1회 +10.',
    '5. 300 XP마다 1호봉. 평일 열흘 꽉 채우면 약 1호봉, 평일 10일을 쉬면 1호봉 감봉이에요(평일 7일을 쉬면 미리 알려 드려요).',
    '',
    '계급은 실력, 근속은 꾸준함이에요. 둘은 따로 셉니다.'
  ].join('\n'));
  assert.equal(PU.helpText('없는 키'), '');
});

test('도움말 「열흘 꽉 채우면 약 1호봉」의 근거: 하루 세트 경험치 + 평균 보급으로 열흘을 채우면 호봉 경험치와 15% 안', () => {
  const R = PU.RULE_V2, avgSupply = R.supply.reduce((a, [p, v]) => a + p * v, 0), perDay = R.dailySets * R.setRepsMax + avgSupply;
  assert.ok(Math.abs(PU.FULL_DAYS_PER_HOBONG * perDay - PU.HOBONG_XP) / PU.HOBONG_XP < 0.15, `열흘 ${PU.FULL_DAYS_PER_HOBONG * perDay} XP vs ${PU.HOBONG_XP}`);
});

test('recentAchievement: 미래 시각(기기 시계 어긋남)은 오늘로 본다', () => {
  assert.deepEqual(PU.recentAchievement({ r6: PU.kts('2027-01-13', 9, 0) }, NOW('2027-01-12')), { id: 'r6', name: '이병 진급', when: '오늘' });
});

test('boardRows·boardGap: 경험치가 문자열("40")로 와도 숫자로 비교', () => {
  const rows = [{ xp: '100' }, { xp: '9', is_me: true }, { xp: '9' }, { xp: '10' }];
  assert.deepEqual(PU.boardRows(rows).map(r => [r.xp, r.rank, r.tie]), [[100, 1, false], [9, 3, true], [9, 3, true], [10, 2, false]]);
  assert.equal(PU.boardGap(rows), '한 칸 위까지 1 XP'); // 문자열 비교였다면 '9' > '10'
  assert.equal(PU.boardGap([{ xp: '40', is_me: true }, { xp: '9' }]), '1위예요 · 2위와 31 XP 차이');
});
