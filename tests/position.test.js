// 나 탭 「내 위치」: 최댓값은 외부 집단(노르웨이 징병검사 청년, 그 아래 상위 목표로 미 해병대) 대비, 마일리지는 내 과거·단계 목표 대비 — game.js 순수 함수와 index.html 화면
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PU = require('../game.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cut = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return html.slice(a, b); };
let seq = 0;
const S = (day, n, mode = 'train', o = {}) => {
  const { hh = 12, mm = 0, ...rest } = o; seq++;
  return Object.assign({ id: 'p' + String(seq).padStart(5, '0'), at: PU.kts(day, hh, mm), n, up: 1.5, down: 1.5, mode }, rest);
};
const at = (day, hh = 15, mm = 0) => PU.kts(day, hh, mm);

/* 상위 목표의 바탕: 미 해병대 추정(marineTop) */
test('MARINE: 상수 그대로, marineTop 기대값(12→90, 13→86, 15→76, 18→54)과 경계 7·8·22·23·30', () => {
  assert.deepEqual(PU.MARINE, { n: 19678, mean: 18, sd: 5, from: 8, cap: 23 });
  assert.ok(Object.isFrozen(PU.MARINE));
  assert.deepEqual([12, 13, 15, 18].map(n => PU.marineTop(n).top), [90, 86, 76, 54]);
  assert.equal(PU.marineTop(7), null);
  assert.deepEqual(PU.marineTop(8), { top: 98, beat: 2, capped: false });
  assert.deepEqual(PU.marineTop(22), { top: 24, beat: 76, capped: false });
  assert.deepEqual(PU.marineTop(23), { top: 18, beat: 82, capped: true });
  assert.deepEqual(PU.marineTop(30), { top: 18, beat: 82, capped: true });
  for (const x of [NaN, Infinity, -Infinity, undefined, null, '12']) assert.equal(PU.marineTop(x), null, String(x));
});

/* 최댓값: 노르웨이 징병검사 청년(첫 비교) — Aandstad 2021 그림 2h를 화소로 읽은 값 */
test('NORWAY: 상수 그대로(얼림), beat[0]은 쓰지 않는 0, 1~20개 21칸, cap 20', () => {
  assert.deepEqual(PU.NORWAY, { n: 18847, beat: [0, 12, 18, 24, 30, 36, 43, 50, 57, 63, 69, 80, 85, 89, 92, 94, 96, 97, 98, 99, 99], cap: 20 });
  assert.ok(Object.isFrozen(PU.NORWAY)); assert.ok(Object.isFrozen(PU.NORWAY.beat));
  assert.equal(PU.NORWAY.beat.length, PU.NORWAY.cap + 1);
});

test('norwayTop: 경계 1·5·8·11·12·13·16·17·18·19·20·25개, 20개 넘으면 20개로, top + beat = 100', () => {
  const want = { 1: 12, 5: 36, 8: 57, 11: 80, 12: 85, 13: 89, 16: 96, 17: 97, 18: 98, 19: 99, 20: 99, 25: 99 };
  for (const [n, beat] of Object.entries(want)) assert.deepEqual(PU.norwayTop(Number(n)), { top: 100 - beat, beat }, n);
  assert.deepEqual(PU.norwayTop(1000), PU.norwayTop(20));
  for (const x of [0, -1, 0.5, NaN, Infinity, -Infinity, undefined, null, '12']) assert.equal(PU.norwayTop(x), null, String(x));
});

test('norwayTop: 1~30개에서 추월 인원은 줄지 않는다(단조 증가), 100을 넘지 않는다', () => {
  let prev = 0;
  for (let n = 1; n <= 30; n++) { const { beat } = PU.norwayTop(n); assert.ok(beat >= prev && beat <= 100, String(n)); prev = beat; }
});

test('norwayLine: 측정 전(0·NaN·음수)은 시작 안내만, 큰 글·막대 없음', () => {
  const none = { big: '', sub: '측정 모드로 첫 세트를 재면 비교가 시작돼요', next: '', beat: null, fill: null };
  for (const x of [0, -3, NaN, undefined, -Infinity]) assert.deepEqual(PU.norwayLine(x), none, String(x));
});

test('norwayLine: 큰 글은 「노르웨이 청년 남성 100명 중 n명 추월」, 작은 글은 징병검사 17~21세 기준 상위 %, 막대 = 추월 인원', () => {
  assert.deepEqual(PU.norwayLine(1), { big: '노르웨이 청년 남성 100명 중 12명 추월', sub: '징병검사를 받은 17~21세 기준 · 상위 88%', next: '1개 더 하면 18명 추월', beat: 12, fill: 12 });
  assert.deepEqual(PU.norwayLine(12), { big: '노르웨이 청년 남성 100명 중 85명 추월', sub: '징병검사를 받은 17~21세 기준 · 상위 15%', next: '1개 더 하면 89명 추월', beat: 85, fill: 85 });
  assert.equal(PU.norwayLine(5).next, '1개 더 하면 43명 추월');
  assert.equal(PU.norwayLine(16).next, '1개 더 하면 97명 추월');
  assert.equal(PU.norwayLine(17).next, '1개 더 하면 98명 추월');
  assert.equal(PU.norwayLine(18).next, '1개 더 하면 99명 추월');
});

// 반올림해 같은 19→20과 그림이 한 칸으로 묶은 20개 이상은 1개 더 해도 추월 인원이 그대로라 다음 목표를 비운다(「1개 더 하면 99명」은 거짓 약속)
test('norwayLine: 1개 더 해도 추월 인원이 그대로면(19·20·25개) 다음 목표는 빈 글', () => {
  for (const n of [19, 20, 25]) assert.equal(PU.norwayLine(n).next, '', String(n));
  assert.deepEqual(PU.norwayLine(25), { big: '노르웨이 청년 남성 100명 중 99명 추월', sub: '징병검사를 받은 17~21세 기준 · 상위 1%', next: '', beat: 99, fill: 99 });
});

/* 상위 목표: 미 해병대 — 「내 위치」 카드 아래 한 줄 */
test('marineGoal: 측정 전은 빈 글, 8개 미만은 남은 개수', () => {
  for (const x of [0, -1, NaN, undefined, -Infinity]) assert.equal(PU.marineGoal(x), '', String(x));
  assert.equal(PU.marineGoal(1), '상위 목표 · 미 해병대 비교는 8개부터예요(7개 남음)');
  assert.equal(PU.marineGoal(5), '상위 목표 · 미 해병대 비교는 8개부터예요(3개 남음)');
  assert.equal(PU.marineGoal(7), '상위 목표 · 미 해병대 비교는 8개부터예요(1개 남음)');
});

test('marineGoal: 8~21개는 추월 인원과 1개 더 했을 때, 22개는 「1개 더 하면 만점」 — 숫자는 marineTop에서', () => {
  assert.equal(PU.marineGoal(8), '상위 목표 · 미 해병대 남성 100명 중 2명 추월, 1개 더 하면 3명');
  assert.equal(PU.marineGoal(12), '상위 목표 · 미 해병대 남성 100명 중 10명 추월, 1개 더 하면 14명');
  assert.equal(PU.marineGoal(21), '상위 목표 · 미 해병대 남성 100명 중 69명 추월, 1개 더 하면 76명');
  assert.equal(PU.marineGoal(22), '상위 목표 · 미 해병대 남성 100명 중 76명 추월, 1개 더 하면 만점');
  for (let n = 8; n <= 21; n++) assert.equal(PU.marineGoal(n), `상위 목표 · 미 해병대 남성 100명 중 ${PU.marineTop(n).beat}명 추월, 1개 더 하면 ${PU.marineTop(n + 1).beat}명`, String(n));
});

// 검토 2026-12-25: 만점에 기록이 몰려 그 위 순위는 자료가 말해 주지 않는다 — 「82명 넘게 추월」·「상위 18% 안」은 근거를 넘었다
test('marineGoal: 23개(MARINE.cap) 이상은 추월 숫자·%를 내지 않고 「만점 23개 달성」만', () => {
  for (const n of [23, 30, 100]) {
    const text = PU.marineGoal(n);
    assert.equal(text, '상위 목표 · 미 해병대 체력시험 만점 23개 달성', String(n));
    assert.doesNotMatch(text, /%|추월|넘게|명/, String(n));
    assert.deepEqual(text.match(/\d+/g), ['23'], String(n)); // 만점 개수 말고는 숫자가 없다
  }
});

/* 내 또래: 미 해안경비대 연령별 백분위(순위) + 1983년 부산 시민 평균(한국) */
test('PEER: 상수 그대로, 나이대 키 넷, 백분위 10·25·50·75·90·95 여섯 칸(50대는 순위 없음), 깊게 얼림', () => {
  const cg = (a, b, c, d, e) => [[10, 0], [25, a], [50, b], [75, c], [90, d], [95, e]];
  assert.deepEqual(PU.PEER, {
    20: { name: '20대', cg: cg(2, 5.5, 9.25, 13, 15), krAge: '21~30세', kr: 5.7 },
    30: { name: '30대', cg: cg(1, 4, 8, 11, 13), krAge: '31~40세', kr: 4.5 },
    40: { name: '40대', cg: cg(0, 2, 5, 11, 13), krAge: '41~50세', kr: 2.7 },
    50: { name: '50대 이상', cg: null, krAge: '51세 이상', kr: 2.2 }
  });
  assert.deepEqual(Object.keys(PU.PEER), ['20', '30', '40', '50']);
  assert.ok(Object.isFrozen(PU.PEER));
  for (const [k, p] of Object.entries(PU.PEER)) {
    assert.ok(Object.isFrozen(p), k);
    if (p.cg) { assert.ok(Object.isFrozen(p.cg), k); p.cg.forEach(r => assert.ok(Object.isFrozen(r), k)); }
    assert.ok(!Number.isInteger(p.kr), k); // 한국 평균이 정수가 아니라서 정수 개수와의 차이가 0이 되지 않는다(「같아요」 문구가 없는 이유)
  }
  assert.deepEqual(PU.PEER_SRC, { cg: { n: 900, year: 2013 }, kr: { n: 265, year: 1983 } });
  assert.ok(Object.isFrozen(PU.PEER_SRC) && Object.isFrozen(PU.PEER_SRC.cg) && Object.isFrozen(PU.PEER_SRC.kr));
});

// 백분위 p의 값 v = 「v개 이하인 사람이 p%」라서, v를 넘어야(같으면 아님) p명 이상을 앞선다
test('peerLine: 추월 인원 = best가 값을 넘은 가장 큰 백분위(같으면 넘은 것이 아님) — 30대·40대·20대 기대값', () => {
  const want = {
    30: { 12: 90, 11: 75, 13: 90, 14: 95, 9: 75, 8: 50, 1: 10, 2: 25 },
    40: { 1: 25, 3: 50, 6: 75, 12: 90 },
    20: { 12: 75, 14: 90, 16: 95, 5: 25, 6: 50 }
  };
  for (const [age, m] of Object.entries(want)) for (const [n, p] of Object.entries(m)) assert.equal(PU.peerLine(Number(n), age).big, `100명 중 ${p}명 이상 추월`, `${age}/${n}`);
  // 같으면 넘은 것이 아니다: 40대 50백분위 값 2 → 2개는 아직 25, 3개부터 50. 30대 90백분위 값 11 → 11개는 75
  assert.equal(PU.peerLine(2, '40').big, '100명 중 25명 이상 추월');
  assert.equal(PU.peerLine(11, '30').big, '100명 중 75명 이상 추월');
  // 1개 이상이면 10백분위(값 0)는 늘 넘는다 — 가장 작은 칸은 10
  for (const age of ['20', '30', '40']) assert.equal(PU.peerLine(1, age).big, age === '40' ? '100명 중 25명 이상 추월' : '100명 중 10명 이상 추월', age);
});

test('peerLine: 작은 글은 해안경비대 나이 구간(20대는 「30세 미만」), 다음 목표는 다음 칸 값을 넘는 최소 정수까지', () => {
  assert.deepEqual(PU.peerLine(12, '30'), { big: '100명 중 90명 이상 추월', sub: '미 해안경비대 30대 남성 기준', next: '2개 더 하면 95명 이상 추월', kr: '1983년 부산 시민 31~40세 남성 평균 4.5개보다 7.5개 많아요' });
  assert.equal(PU.peerLine(12, '20').sub, '미 해안경비대 30세 미만 남성 기준');
  assert.equal(PU.peerLine(12, '40').sub, '미 해안경비대 40대 남성 기준');
  assert.equal(PU.peerLine(1, '30').next, '1개 더 하면 25명 이상 추월'); // 25백분위 1 → 2개
  assert.equal(PU.peerLine(5, '20').next, '1개 더 하면 50명 이상 추월'); // 50백분위 5.5 → 6개
  assert.equal(PU.peerLine(6, '20').next, '4개 더 하면 75명 이상 추월'); // 75백분위 9.25 → 10개
  assert.equal(PU.peerLine(1, '40').next, '2개 더 하면 50명 이상 추월'); // 40대 50백분위 2 → 3개
  for (const [age, n] of [['30', 14], ['30', 40], ['20', 16], ['40', 14]]) assert.equal(PU.peerLine(n, age).next, '', `${age}/${n} 95명 이상이면 다음 목표 없음`);
  // 1~40개 모든 나이대에서: 다음 목표의 개수를 채우면 정말 그 칸에 들어간다(거짓 약속 없음), 하나 모자라면 아직 아니다
  for (const age of ['20', '30', '40']) for (let n = 1; n <= 40; n++) {
    const l = PU.peerLine(n, age), m = l.next.match(/^(\d+)개 더 하면 (\d+)명 이상 추월$/);
    if (!m) { assert.equal(l.next, '', `${age}/${n}`); assert.match(l.big, /95명/, `${age}/${n}`); continue; }
    const k = Number(m[1]);
    assert.ok(k >= 1, `${age}/${n}`);
    assert.equal(PU.peerLine(n + k, age).big, `100명 중 ${m[2]}명 이상 추월`, `${age}/${n} 채우면 바로 다음 칸`);
    assert.equal(PU.peerLine(n + k - 1, age).big, l.big, `${age}/${n} 하나 모자라면 그대로`);
  }
});

test('peerLine: 50대 이상은 순위 없이 한국 평균만', () => {
  assert.deepEqual(PU.peerLine(3, '50'), { big: '', sub: '50대 순위는 자료가 적어 한국 평균만 보여요', next: '', kr: '1983년 부산 시민 51세 이상 남성 평균 2.2개보다 0.8개 많아요' });
  assert.equal(PU.peerLine(2, '50').kr, '1983년 부산 시민 51세 이상 남성 평균 2.2개까지 0.2개 남았어요');
  assert.equal(PU.peerLine(20, '50').kr, '1983년 부산 시민 51세 이상 남성 평균 2.2개보다 17.8개 많아요');
});

test('peerLine: 측정 전(0·음수·비유한)은 시작 안내와 그 나이대 한국 평균만, 50대도 같다', () => {
  for (const x of [0, 0.5, -3, NaN, Infinity, -Infinity, undefined, null, '12']) {
    assert.deepEqual(PU.peerLine(x, '30'), { big: '', sub: '측정 모드로 첫 세트를 재면 비교가 시작돼요', next: '', kr: '1983년 부산 시민 31~40세 남성 평균 4.5개' }, String(x));
  }
  assert.equal(PU.peerLine(0, '20').kr, '1983년 부산 시민 21~30세 남성 평균 5.7개');
  assert.equal(PU.peerLine(-Infinity, '50').sub, '측정 모드로 첫 세트를 재면 비교가 시작돼요'); // -Infinity = 측정 기록이 없을 때 Math.max()
  assert.equal(PU.peerLine(-Infinity, '50').kr, '1983년 부산 시민 51세 이상 남성 평균 2.2개');
});

test('peerLine: 한국 평균과의 차이는 소수 한 자리(부동소수 오차 없음, 정수면 .0 없이) — 1~40개 모든 나이대', () => {
  assert.equal(PU.peerLine(6, '20').kr, '1983년 부산 시민 21~30세 남성 평균 5.7개보다 0.3개 많아요'); // 6 − 5.7 = 0.2999… 이 아니라 0.3
  assert.equal(PU.peerLine(5, '20').kr, '1983년 부산 시민 21~30세 남성 평균 5.7개까지 0.7개 남았어요');
  assert.equal(PU.peerLine(4, '30').kr, '1983년 부산 시민 31~40세 남성 평균 4.5개까지 0.5개 남았어요');
  assert.equal(PU.peerLine(3, '40').kr, '1983년 부산 시민 41~50세 남성 평균 2.7개보다 0.3개 많아요');
  assert.equal(PU.peerLine(1, '40').kr, '1983년 부산 시민 41~50세 남성 평균 2.7개까지 1.7개 남았어요');
  for (const age of Object.keys(PU.PEER)) for (let n = 1; n <= 40; n++) {
    const m = PU.peerLine(n, age).kr.match(/평균 ([\d.]+)개(보다|까지) (\d+(?:\.\d)?)개 (많아요|남았어요)$/);
    assert.ok(m, `${age}/${n}`);
    const d10 = n * 10 - Math.round(PU.PEER[age].kr * 10);
    assert.equal(m[1], String(PU.PEER[age].kr));
    assert.equal(m[2] + m[4], d10 > 0 ? '보다많아요' : '까지남았어요', `${age}/${n}`);
    assert.equal(Math.round(Number(m[3]) * 10), Math.abs(d10), `${age}/${n}`);
    assert.doesNotMatch(m[3], /\.0$/, `${age}/${n}`);
  }
});

test('peerLine: 개수는 정수라 소수는 내린다(12.9개 = 12개)', () => {
  for (const age of Object.keys(PU.PEER)) assert.deepEqual(PU.peerLine(12.9, age), PU.peerLine(12, age), age);
});

test('peerLine: 나이대가 PEER의 제 키가 아니면 null — 상속 속성(__proto__·constructor 등)·숫자·배열·빈 글도', () => {
  for (const a of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', '60', '10', '', ' 30', '30 ', undefined, null, 30, 20, ['30'], { toString: () => '30' }]) {
    assert.equal(PU.peerLine(12, a), null, String(a));
    assert.equal(PU.peerLine(0, a), null, String(a));
  }
});

/* 마일리지 */
test('MILE_STEPS와 빈 기록', () => {
  assert.deepEqual(PU.MILE_STEPS, { day: [10, 20, 40, 60], week: [30, 60, 120, 200], month: [120, 240, 480, 800] });
  assert.ok(Object.isFrozen(PU.MILE_STEPS));
  assert.deepEqual(PU.mileage([], at('2027-01-13'), 'week'), { total: 0, best: null, prevSame: 0, past: [], rank: null, of: 1, step: 0, next: 30, toNext: 30 });
});

test('mileage: 측정·훈련·도전을 모두 더하고, 최고는 도전이 아닌 측정만, 0개는 뺀다', () => {
  const day = '2027-01-13';
  const hist = [S(day, 12, 'test', { hh: 9 }), S(day, 20, 'train', { hh: 10 }), S(day, 15, 'test', { hh: 11, challenge: true }), S(day, 0, 'test', { hh: 12 })];
  const m = PU.mileage(hist, at(day), 'day');
  assert.deepEqual([m.total, m.best], [47, 12]);
  assert.equal(PU.mileage([S(day, 20)], at(day), 'day').best, null);
  assert.equal(PU.mileage([S(day, 15, 'test', { challenge: true })], at(day), 'day').best, null);
});

test('mileage: KST 자정·월요일 시작·달력 월 경계', () => {
  const night = [S('2027-01-12', 5, 'train', { hh: 23, mm: 59 }), S('2027-01-13', 3, 'train', { hh: 0, mm: 0 })];
  assert.equal(PU.mileage(night, at('2027-01-13', 0, 30), 'day').total, 3);
  const mon = [S('2027-01-10', 5, 'train', { hh: 23, mm: 59 }), S('2027-01-11', 3, 'train', { hh: 0, mm: 0 })]; // 일 → 월
  const w = PU.mileage(mon, at('2027-01-11'), 'week');
  assert.deepEqual([w.total, w.past], [3, [5]]);
  assert.equal(PU.mileage(mon, at('2027-01-10', 23, 59), 'week').total, 5);
  const month = [S('2027-01-31', 5, 'train', { hh: 23, mm: 59 }), S('2027-02-01', 3, 'train', { hh: 0, mm: 0 })];
  const mm = PU.mileage(month, at('2027-02-01'), 'month');
  assert.deepEqual([mm.total, mm.past], [3, [5]]);
});

test('mileage prevSame: 어제·지난주의 같은 시각까지(그 시각 포함)', () => {
  const day = [S('2027-01-12', 4, 'train', { hh: 15, mm: 0 }), S('2027-01-12', 9, 'train', { hh: 15, mm: 1 })];
  assert.equal(PU.mileage(day, at('2027-01-13', 15, 0), 'day').prevSame, 4);
  const week = [S('2027-01-04', 7), S('2027-01-06', 4, 'train', { hh: 15, mm: 0 }), S('2027-01-06', 9, 'train', { hh: 15, mm: 1 }), S('2027-01-09', 9), S('2026-12-30', 50)];
  assert.equal(PU.mileage(week, at('2027-01-13', 15, 0), 'week').prevSame, 11);
});

test('mileage prevSame: 달은 같은 일·시각까지, 직전 달이 짧으면 말일로 자른다(3월 말 → 2월), 1월 → 지난해 12월', () => {
  const feb = [S('2027-02-01', 1), S('2027-02-27', 2, 'train', { hh: 23 }), S('2027-02-28', 4, 'train', { hh: 15, mm: 0 }), S('2027-02-28', 8, 'train', { hh: 15, mm: 1 })];
  for (const d of ['2027-03-28', '2027-03-29', '2027-03-31']) assert.equal(PU.mileage(feb, at(d, 15, 0), 'month').prevSame, 7, d);
  assert.equal(PU.mileage(feb, at('2027-03-27', 15, 0), 'month').prevSame, 1); // 2월 27일 15:00까지(23시 세트 제외)
  assert.equal(PU.mileage(feb, at('2027-03-27', 23, 30), 'month').prevSame, 3);
  const mar = [S('2027-03-30', 2), S('2027-03-31', 4)];
  assert.equal(PU.mileage(mar, at('2027-04-30', 15, 0), 'month').prevSame, 2); // 직전 달이 더 길면 같은 일까지
  assert.equal(PU.mileage([S('2026-12-05', 6), S('2026-12-20', 9)], at('2027-01-10'), 'month').prevSame, 6);
});

test('mileage rank: 지난 기간 3개면 없고 4개부터, 동점은 더 큰 것만 센다', () => {
  const past = [['2026-12-14', 30], ['2026-12-21', 20], ['2026-12-28', 10], ['2027-01-04', 20]].map(([d, n]) => S(d, n));
  const cur = S('2027-01-12', 20), now = at('2027-01-13');
  const three = PU.mileage(past.slice(1).concat(cur), now, 'week');
  assert.deepEqual([three.past, three.rank, three.of], [[20, 10, 20], null, 4]);
  const four = PU.mileage(past.concat(cur), now, 'week');
  assert.deepEqual([four.past, four.rank, four.of], [[30, 20, 10, 20], 2, 5]); // 20과 같은 주는 앞서지 않는다
  assert.equal(PU.mileage(past.concat(S('2027-01-12', 30)), now, 'week').rank, 1);
});

test('mileage: 지난 기간은 기록이 있는 것만, 개수 제한 없이 전부(오래된 것부터)', () => {
  const hist = Array.from({ length: 60 }, (_, i) => S(PU.addDays('2026-11-01', i), i + 1)).concat([S('2027-01-12', 0)]);
  const m = PU.mileage(hist, at('2027-01-13'), 'day'); // 01-12는 0개 세트뿐이라 지난 기록이 아니다
  assert.equal(m.past.length, 60);
  assert.deepEqual([m.past[0], m.past[59], m.of], [1, 60, 61]);
});

// 검토 2026-12-25: 최근 52개로 자르면 53번째 전의 더 많은 날을 빼고 「지금까지 가장 많은 날」이라고 말했다
test('mileage rank: 아주 오래전(53기간 넘게 전)의 더 많은 기록도 겨룬다 — 「지금까지 가장 많은」이 거짓이 되지 않게', () => {
  const old = S('2026-01-05', 99); // 1년 전 하루 99개
  const recent = Array.from({ length: 60 }, (_, i) => S(PU.addDays('2026-11-01', i), 10));
  const now = at('2027-01-13'), hist = [old, ...recent, S('2027-01-13', 50, 'train', { hh: 9 })];
  const m = PU.mileage(hist, now, 'day');
  assert.deepEqual([m.rank, m.of], [2, 62]);
  assert.equal(PU.mileLine(m, 'day').rank, '기록한 62일 중 2번째로 많아요');
  assert.equal(PU.mileage([...hist, S('2027-01-13', 60, 'train', { hh: 10 })], now, 'day').rank, 1); // 110개면 그때 1위
  const wk = PU.mileage([S('2025-06-02', 500), ...Array.from({ length: 55 }, (_, i) => S(PU.addDays('2025-12-01', i * 7), 20)), S('2027-01-12', 100)], now, 'week');
  assert.equal(wk.rank, 2); // 주도 같다(1년 반 전 500개 주)
});

test('mileage: 미래 시각 세트는 빼고, hist 순서와 무관하다', () => {
  const now = at('2027-01-13', 15, 0);
  const hist = [S('2027-01-13', 5, 'test', { hh: 15, mm: 0 }), S('2027-01-13', 50, 'test', { hh: 15, mm: 1 }), S('2027-01-20', 70, 'test'),
    S('2027-01-05', 9), S('2026-12-22', 3), S('2027-01-06', 8, 'train', { hh: 9 })];
  const m = PU.mileage(hist, now, 'week');
  assert.deepEqual([m.total, m.best, m.past, m.prevSame], [5, 5, [3, 17], 17]);
  assert.deepEqual(PU.mileage(hist.slice().reverse(), now, 'week'), m);
});

test('mileage 단계: 문턱에 닿으면 도달, 마지막 단계 뒤에는 next 없음', () => {
  const day = '2027-01-13', m = n => PU.mileage([S(day, n)], at(day), 'day'), pick = x => [x.step, x.next, x.toNext];
  assert.deepEqual(pick(m(9)), [0, 10, 1]);
  assert.deepEqual(pick(m(10)), [1, 20, 10]);
  assert.deepEqual(pick(m(59)), [3, 60, 1]);
  assert.deepEqual(pick(m(60)), [4, null, null]);
});

test('mileLine: 0개는 비난 없는 문구', () => {
  const zero = { total: 0, best: null, prevSame: 20, past: [1, 2, 3, 4], rank: 5, of: 5, step: 0, next: 30, toNext: 30 };
  assert.deepEqual(PU.mileLine(zero, 'week'), { rank: '이번 주 첫 세트를 기다려요', prev: '', next: '1단계까지 30개' });
  assert.equal(PU.mileLine(zero, 'day').rank, '오늘 첫 세트를 기다려요');
  assert.equal(PU.mileLine(zero, 'month').rank, '이번 달 첫 세트를 기다려요');
});

test('mileLine: 순위·직전 기간 비교·다음 단계', () => {
  const base = { total: 46, best: null, prevSame: 34, past: [], rank: null, of: 1, step: 1, next: 60, toNext: 14 };
  assert.deepEqual(PU.mileLine(base, 'week'), { rank: '지난 기록이 4주 쌓이면 순위가 나와요', prev: '지난주 이맘때보다 +12개', next: '2단계까지 14개' });
  assert.equal(PU.mileLine(base, 'day').rank, '지난 기록이 4일 쌓이면 순위가 나와요');
  assert.equal(PU.mileLine(base, 'month').rank, '지난 기록이 4달 쌓이면 순위가 나와요');
  assert.equal(PU.mileLine({ ...base, prevSame: 51 }, 'day').prev, '어제 이맘때보다 −5개');
  assert.equal(PU.mileLine({ ...base, prevSame: 46 }, 'month').prev, '지난달 이맘때와 같아요');
  assert.equal(PU.mileLine({ ...base, prevSame: 0 }, 'week').prev, '');
  assert.equal(PU.mileLine({ ...base, rank: 3, of: 8 }, 'week').rank, '기록한 8주 중 3번째로 많아요');
  assert.equal(PU.mileLine({ ...base, rank: 3, of: 8 }, 'day').rank, '기록한 8일 중 3번째로 많아요');
  assert.equal(PU.mileLine({ ...base, rank: 3, of: 8 }, 'month').rank, '기록한 8달 중 3번째로 많아요');
  assert.equal(PU.mileLine({ ...base, rank: 1, of: 5 }, 'week').rank, '지금까지 가장 많은 주예요!');
  assert.equal(PU.mileLine({ ...base, rank: 1, of: 5 }, 'day').rank, '지금까지 가장 많은 날이에요!');
  assert.equal(PU.mileLine({ ...base, rank: 1, of: 5 }, 'month').rank, '지금까지 가장 많은 달이에요!');
  assert.equal(PU.mileLine({ ...base, step: 4, next: null, toNext: null }, 'week').next, '최고 단계예요');
});

test('화면 전용 함수는 서버 지문에 들지 않는다(서버 재계산이 쓰지 않는 것만)', () => {
  const server = ['compute.js', 'index.ts'].map(f => fs.readFileSync(path.join(__dirname, '..', 'supabase', 'functions', 'rescore', f), 'utf8')).join('\n');
  for (const k of ['NORWAY', 'norwayTop', 'norwayLine', 'MARINE', 'marineTop', 'marineGoal', 'PEER', 'PEER_SRC', 'peerLine', 'MILE_STEPS', 'mileage', 'mileLine']) {
    assert.ok(k in PU, k);
    assert.ok(!Object.keys(PU).includes(k), k);
    assert.doesNotMatch(server, new RegExp(`\\b${k}\\b`), k);
  }
});

/* 화면: 가짜 $로 index.html의 「내 위치」 블록을 실행한다 */
// saved = 이 휴대폰에 저장돼 있던 'pu.age' 값(생략하면 저장된 값 없음). 저장은 s.saved()·s.writes로 들여다본다
function screen(hist, saved) {
  const els = {};
  const el = () => {
    const cls = new Set(), attrs = {};
    return { textContent: '', innerHTML: '', style: {}, attrs, cls, setAttribute: (k, v) => { attrs[k] = String(v); },
      classList: { toggle: (c, on) => { if (on) cls.add(c); else cls.delete(c); }, contains: c => cls.has(c) } };
  };
  const $ = id => els[id] || (els[id] = el());
  $('mileUnits').children = ['day', 'week', 'month'].map(u => Object.assign(el(), { dataset: { u } }));
  $('ageUnits').children = ['20', '30', '40', '50'].map(a => Object.assign(el(), { dataset: { a } }));
  const kept = saved === undefined ? {} : { 'pu.age': saved }, writes = [];
  const store = { get: (k, d) => (Object.hasOwn(kept, k) ? kept[k] : d), set: (k, v) => { writes.push([k, v]); kept[k] = v; } };
  const api = new Function('PU', '$', 'hist', 'store', cut('/* 내 위치 — 화면', '/* 내 위치 — 화면 끝 */') + '\nreturn { drawPos, drawPeer, drawMile, drawPosResult };')(PU, $, hist, store);
  const click = u => { const b = $('mileUnits').children.find(x => x.dataset.u === u); $('mileUnits').onclick({ target: { closest: () => b } }); };
  const pick = a => { const b = $('ageUnits').children.find(x => x.dataset.a === a); $('ageUnits').onclick({ target: { closest: () => b } }); };
  return { $, click, pick, writes, saved: () => kept['pu.age'], ...api };
}

test('화면: 「내 위치」 카드는 요약(kpi) 바로 뒤, 「최근 4주」 앞 — 전환 버튼은 기본 주', () => {
  const me = cut('id="pMe"', '<h2>최근 4주</h2>');
  assert.ok(me.indexOf('<h2>내 위치 <button class="q" data-q="pos"') > me.indexOf('id="sXp"'));
  for (const id of ['posTop', 'posBar', 'posFill', 'posSub', 'posNext', 'posGoal', 'mileUnits', 'mileLabel', 'mileTotal', 'mileBest', 'mileSteps', 'mileNext', 'mileRank', 'milePrev']) assert.ok(me.includes(`id="${id}"`), id);
  // 순서: 다음 목표 → 「내 또래」 구역 → 상위 목표 줄 → 마일리지(2026-12-25 「내 또래」가 다음 목표와 상위 목표 사이에 들어갔다)
  assert.match(me, /<p class="note" id="posNext"><\/p>\r?\n\s*<div class="peer">[^]*?<\/div>\r?\n\s*<p class="posgoal hidden" id="posGoal"><\/p>\r?\n\s*<div class="mile">/);
  assert.match(html, /\.posgoal\{margin:12px 0 0;padding-top:10px;border-top:1px solid var\(--line\);color:var\(--ink\);font-size:15px;font-weight:700\}/); // 얇은 윗선·여백, 본문색 굵은 글씨
  assert.match(me, /class="modes" id="mileUnits" role="group"/);
  assert.deepEqual([...me.matchAll(/data-u="(\w+)" aria-pressed="(\w+)"/g)].map(m => [m[1], m[2]]), [['day', 'false'], ['week', 'true'], ['month', 'false']]);
  assert.match(html, /#mileUnits\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(cut('function drawGame()', 'function drawToday'), /const posBest = Math\.max\(\.\.\.sc\.best\); drawPos\(posBest\); drawPeer\(posBest\); drawMile\(now\);/); // 「내 또래」는 「내 위치」와 같은 전체 최고
});

test('화면: 「내 또래」 구역 — 작은 제목, 나이대 4칸(data-a·aria-pressed, 50대+는 읽어 줄 이름), 결과 줄 4개', () => {
  const peer = cut('<div class="peer">', '<p class="posgoal hidden" id="posGoal">');
  assert.match(peer, /^<div class="peer">\r?\n\s*<small class="note">내 또래<\/small>\r?\n\s*<div class="modes" id="ageUnits" role="group" aria-label="내 나이대">/);
  assert.deepEqual([...peer.matchAll(/<button data-a="(\d+)" aria-pressed="(\w+)"( aria-label="([^"]+)")?>([^<]+)<\/button>/g)].map(m => [m[1], m[2], m[4] || null, m[5]]),
    [['20', 'false', null, '20대'], ['30', 'false', null, '30대'], ['40', 'false', null, '40대'], ['50', 'false', '50대 이상', '50대+']]);
  assert.deepEqual([...peer.matchAll(/data-a="(\d+)"/g)].map(m => m[1]), Object.keys(PU.PEER)); // 버튼 = PEER 키
  for (const id of ['peerTop', 'peerSub', 'peerNext', 'peerKr']) assert.ok(peer.includes(`id="${id}"`), id);
  assert.ok(peer.indexOf('id="peerTop"') > peer.indexOf('id="ageUnits"')); // 큰 글은 버튼 아래
  // 운동 탭의 document.querySelector('.modes')는 문서의 첫 .modes(측정·훈련 전환)를 뜻한다 — 새 버튼 묶음이 그 앞에 오면 안 된다
  assert.match(html.slice(html.indexOf('class="modes"') - 5, html.indexOf('class="modes"') + 80), /class="modes" role="group" aria-label="모드"><button id="mTrain">/);
  assert.ok(html.indexOf('id="ageUnits"') > html.indexOf('id="mTrain"'));
});

test('화면: 「내 또래」 모양 — 얇은 윗선, 큰 글은 posTop보다 작은 굵은 21px, 4칸은 320px 폭에서도 한 줄(✓ 여백·글자 줄임)', () => {
  assert.match(html, /\.peer\{margin:12px 0 0;padding-top:10px;border-top:1px solid var\(--line\)\}/);
  assert.match(html, /#ageUnits\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\);gap:4px;margin:8px 0 6px\}/);
  assert.match(html, /#ageUnits button\{padding:0;font-size:15px\}#ageUnits button\[aria-pressed=true\]::before\{margin-right:2px\}/);
  assert.match(html, /#peerTop\{margin:2px 0 0;font:800 21px\/1\.3 /);
});

const PEER_HINT = '나이대를 고르면 또래와 비교해요 · 이 휴대폰에만 저장돼요';
test('화면: 「내 또래」 처음에는 고른 나이대 없이 안내 한 줄만(결과 줄 숨김), 버튼은 모두 눌리지 않음', () => {
  const s = screen([]), hidden = id => s.$(id).cls.has('hidden'), pressed = () => s.$('ageUnits').children.map(b => b.attrs['aria-pressed']);
  for (const x of [12, 0, -Infinity]) {
    s.drawPeer(x);
    assert.deepEqual(pressed(), ['false', 'false', 'false', 'false']);
    assert.equal(s.$('peerSub').textContent, PEER_HINT); assert.ok(!hidden('peerSub'));
    for (const id of ['peerTop', 'peerNext', 'peerKr']) { assert.equal(s.$(id).textContent, '', id); assert.ok(hidden(id), id); }
  }
  assert.deepEqual(s.writes, []); // 그리기만으로는 저장하지 않는다
});

test('화면: 「내 또래」 고르면 저장하고 그 자리에서 그린다 — 다시 누르면 해제, 다른 칸을 누르면 바꿈', () => {
  const s = screen([]), hidden = id => s.$(id).cls.has('hidden'), pressed = () => s.$('ageUnits').children.map(b => b.attrs['aria-pressed']);
  s.drawPeer(12);
  s.pick('30');
  assert.deepEqual(s.writes, [['pu.age', '30']]); assert.equal(s.saved(), '30');
  assert.deepEqual(pressed(), ['false', 'true', 'false', 'false']);
  const want = PU.peerLine(12, '30');
  assert.equal(s.$('peerTop').textContent, '100명 중 90명 이상 추월'); assert.equal(s.$('peerTop').textContent, want.big);
  assert.equal(s.$('peerSub').textContent, '미 해안경비대 30대 남성 기준');
  assert.equal(s.$('peerNext').textContent, '2개 더 하면 95명 이상 추월');
  assert.equal(s.$('peerKr').textContent, '1983년 부산 시민 31~40세 남성 평균 4.5개보다 7.5개 많아요');
  for (const id of ['peerTop', 'peerSub', 'peerNext', 'peerKr']) assert.ok(!hidden(id), id);
  s.pick('50'); // 다른 칸 → 바꿈, 순위 줄·다음 목표는 숨김
  assert.equal(s.saved(), '50'); assert.deepEqual(pressed(), ['false', 'false', 'false', 'true']);
  assert.ok(hidden('peerTop')); assert.ok(hidden('peerNext'));
  assert.equal(s.$('peerSub').textContent, '50대 순위는 자료가 적어 한국 평균만 보여요');
  assert.equal(s.$('peerKr').textContent, '1983년 부산 시민 51세 이상 남성 평균 2.2개보다 9.8개 많아요');
  s.pick('50'); // 고른 칸을 다시 → 해제
  assert.equal(s.saved(), null); assert.deepEqual(s.writes.at(-1), ['pu.age', null]);
  assert.deepEqual(pressed(), ['false', 'false', 'false', 'false']);
  assert.equal(s.$('peerSub').textContent, PEER_HINT); assert.ok(hidden('peerTop')); assert.ok(hidden('peerKr'));
  s.$('ageUnits').onclick({ target: { closest: () => null } }); // 버튼 사이 틈을 누르면 아무 일 없음
  assert.equal(s.writes.length, 3);
});

test('화면: 「내 또래」 누름은 마지막으로 그린 최고로 다시 그린다(측정 전이면 시작 안내 + 한국 평균)', () => {
  const s = screen([]);
  s.drawPeer(-Infinity); s.pick('20');
  assert.ok(s.$('peerTop').cls.has('hidden')); assert.ok(s.$('peerNext').cls.has('hidden'));
  assert.equal(s.$('peerSub').textContent, '측정 모드로 첫 세트를 재면 비교가 시작돼요');
  assert.equal(s.$('peerKr').textContent, '1983년 부산 시민 21~30세 남성 평균 5.7개');
  s.drawPeer(14);
  assert.equal(s.$('peerTop').textContent, '100명 중 90명 이상 추월'); assert.equal(s.$('peerNext').textContent, '2개 더 하면 95명 이상 추월');
  s.drawPeer(16);
  assert.equal(s.$('peerTop').textContent, '100명 중 95명 이상 추월');
  assert.equal(s.$('peerNext').textContent, ''); assert.ok(s.$('peerNext').cls.has('hidden')); // 빈 줄은 숨김
});

test('화면: 「내 또래」 저장된 나이대로 시작, 이상한 저장값은 고르지 않은 것으로', () => {
  const s = screen([], '40'); s.drawPeer(6);
  assert.deepEqual(s.$('ageUnits').children.map(b => b.attrs['aria-pressed']), ['false', 'false', 'true', 'false']);
  assert.equal(s.$('peerTop').textContent, '100명 중 75명 이상 추월');
  for (const bad of ['__proto__', 'constructor', 'toString', '60', '', 30, 40, ['40'], { a: 1 }, true, null]) {
    const t = screen([], bad); t.drawPeer(6);
    assert.deepEqual(t.$('ageUnits').children.map(b => b.attrs['aria-pressed']), ['false', 'false', 'false', 'false'], String(bad));
    assert.equal(t.$('peerSub').textContent, PEER_HINT, String(bad));
    assert.deepEqual(t.writes, [], String(bad)); // 읽기만 하고 고쳐 쓰지 않는다
    t.pick('20'); assert.equal(t.saved(), '20', String(bad)); // 그다음 누르면 정상 선택
  }
});

test('화면: 「내 또래」 글은 textContent로만(innerHTML 없음), 나이대는 서버로 보내지 않는다', () => {
  const block = cut('function drawPeer(best)', 'function drawMile');
  assert.doesNotMatch(block, /innerHTML/);
  assert.doesNotMatch(cut('/* 내 위치 — 화면', '/* 내 위치 — 화면 끝 */'), /PUSync/);
  const sync = fs.readFileSync(path.join(__dirname, '..', 'sync.js'), 'utf8');
  assert.doesNotMatch(sync, /pu\.age|peer|PEER/);
  assert.equal([...html.matchAll(/store\.(get|set)\('pu\.age'/g)].length, 2); // store.get 하나·store.set 하나뿐
  const screenBlock = cut('/* 내 위치 — 화면', '/* 내 위치 — 화면 끝 */');
  const outside = html.replace(screenBlock, ''); // 나이 변수·기록의 나이 칸이 화면 블록 밖으로 나가지 않는다(검토 2026-12-25)
  assert.doesNotMatch(outside, /peerAge|\.age\b|\bage:/); assert.doesNotMatch(screenBlock, /fetch\(|XMLHttpRequest|sendBeacon/);
  assert.equal(html.split('pu.age').length, screenBlock.split('pu.age').length); // 그 밖(동기화·로그아웃 정리 등)에서는 다루지 않는다
});

const plain = h => h.replace(/<\/small>/g, ' ').replace(/<[^>]+>/g, '').trim(); // 앞말 줄(블록) 뒤만 띄어 읽는다
test('화면: 최댓값 — 측정 전에는 큰 글·막대·상위 목표 줄을 숨기고, 1개부터 노르웨이 추월 인원을 크게(숫자 강조·두 줄)', () => {
  const s = screen([]), hidden = id => s.$(id).cls.has('hidden');
  for (const x of [0, -Infinity]) { // -Infinity = 측정 기록이 없을 때 Math.max()
    s.drawPos(x);
    assert.ok(hidden('posTop')); assert.ok(hidden('posBar')); assert.ok(hidden('posGoal'));
    assert.equal(s.$('posTop').innerHTML, '');
    assert.equal(s.$('posSub').textContent, '측정 모드로 첫 세트를 재면 비교가 시작돼요');
    assert.equal(s.$('posGoal').textContent, '');
  }
  s.drawPos(5);
  assert.ok(!hidden('posTop')); assert.ok(!hidden('posBar')); assert.ok(!hidden('posGoal'));
  assert.equal(s.$('posTop').innerHTML, '<small>노르웨이 청년 남성 100명 중</small><span><b>36</b>명 추월</span>');
  assert.equal(s.$('posGoal').textContent, '상위 목표 · 미 해병대 비교는 8개부터예요(3개 남음)');
  s.drawPos(12);
  assert.equal(s.$('posTop').innerHTML, '<small>노르웨이 청년 남성 100명 중</small><span><b>85</b>명 추월</span>');
  assert.equal(plain(s.$('posTop').innerHTML), PU.norwayLine(12).big); // 읽어 주는 글 = game.js 문구
  assert.equal(s.$('posFill').style.width, '85%');
  assert.equal(s.$('posSub').textContent, '징병검사를 받은 17~21세 기준 · 상위 15%');
  assert.equal(s.$('posNext').textContent, '1개 더 하면 89명 추월');
  assert.equal(s.$('posGoal').textContent, '상위 목표 · 미 해병대 남성 100명 중 10명 추월, 1개 더 하면 14명');
  s.drawPos(22);
  assert.equal(s.$('posGoal').textContent, '상위 목표 · 미 해병대 남성 100명 중 76명 추월, 1개 더 하면 만점');
  for (const n of [23, 25]) {
    s.drawPos(n);
    assert.equal(s.$('posTop').innerHTML, '<small>노르웨이 청년 남성 100명 중</small><span><b>99</b>명 추월</span>');
    assert.equal(s.$('posFill').style.width, '99%');
    assert.equal(s.$('posNext').textContent, '');
    assert.equal(s.$('posGoal').textContent, '상위 목표 · 미 해병대 체력시험 만점 23개 달성');
  }
  assert.doesNotMatch(cut('function drawPos(best)', 'function drawMile'), /posGoal'\)\.innerHTML/); // 상위 목표는 글(textContent)로만
});

test('화면: 큰 글 모양 — 앞말은 작은 한 줄, 숫자만 크게(390px에서 한 줄에 들게 한글은 작게)', () => {
  assert.match(html, /#posTop\{font:800 26px\/1\.2 /);
  assert.match(html, /#posTop small\{display:block;/);
  assert.match(html, /#posTop b\{font:800 52px\/1 "Barlow Condensed"/);
});

test('화면: 일·주·월 전환 — aria-pressed, 총 개수, 측정 최고, 4칸 단계 막대', () => {
  const hist = [S('2027-01-13', 12, 'test', { hh: 9 }), S('2027-01-12', 25)], s = screen(hist), now = at('2027-01-13');
  const pressed = () => s.$('mileUnits').children.map(b => b.attrs['aria-pressed']);
  s.drawMile(now);
  assert.deepEqual(pressed(), ['false', 'true', 'false']);
  assert.equal(s.$('mileLabel').textContent, '이번 주 모두');
  assert.equal(s.$('mileTotal').textContent, 37);
  assert.equal(s.$('mileBest').textContent, '이번 주 측정 최고 12개');
  assert.equal((s.$('mileSteps').innerHTML.match(/<li /g) || []).length, 4);
  assert.equal((s.$('mileSteps').innerHTML.match(/class="cur"/g) || []).length, 1);
  assert.equal(s.$('mileSteps').attrs['aria-label'], '4단계 중 1단계');
  assert.equal(s.$('mileNext').textContent, '2단계까지 23개');
  const real = Date.now; Date.now = () => now; // 누름은 「지금」으로 다시 그린다
  try {
    s.click('day');
    assert.deepEqual(pressed(), ['true', 'false', 'false']);
    assert.deepEqual([s.$('mileLabel').textContent, s.$('mileTotal').textContent], ['오늘 모두', 12]);
    s.click('month');
    assert.deepEqual(pressed(), ['false', 'false', 'true']);
    assert.equal(s.$('mileLabel').textContent, '이번 달 모두');
  } finally { Date.now = real; }
  const empty = screen([]); empty.drawMile(now);
  assert.ok(empty.$('mileBest').cls.has('hidden')); assert.ok(empty.$('milePrev').cls.has('hidden'));
  assert.equal(empty.$('mileRank').textContent, '이번 주 첫 세트를 기다려요');
});

// 결과 화면 한 줄의 우선순위: (a) 미 해병대 만점에 처음 들어섬 > (b) 노르웨이 추월 인원이 늚 > (c) 노르웨이가 그대로면 미 해병대 추월 인원
test('결과 화면 줄 (b): 노르웨이 추월 인원이 늘면 「노르웨이 청년 남성 100명 중 a명 → b명 추월」, 이전 최고 0이면 화살표 없음', () => {
  const s = screen([]), line = () => [s.$('rPos').cls.has('hidden'), s.$('rPos').textContent];
  const row = (n, targetHit = true) => ({ targetHit, h: { n } });
  s.drawPosResult(row(12), 11); assert.deepEqual(line(), [false, '노르웨이 청년 남성 100명 중 80명 → 85명 추월']);
  assert.doesNotMatch(line()[1], /%/);
  s.drawPosResult(row(12), 0); assert.deepEqual(line(), [false, '노르웨이 청년 남성 100명 중 85명 추월']);   // 계정 첫 측정(이전 최고 0)
  s.drawPosResult(row(1), 0); assert.deepEqual(line(), [false, '노르웨이 청년 남성 100명 중 12명 추월']);
  s.drawPosResult(row(5), -Infinity); assert.deepEqual(line(), [false, '노르웨이 청년 남성 100명 중 36명 추월']); // 측정 기록 없음 = Math.max()
  s.drawPosResult(row(7), 6); assert.deepEqual(line(), [false, '노르웨이 청년 남성 100명 중 43명 → 50명 추월']); // 해병대 비교 전(8개 미만)이어도 나온다
  s.drawPosResult(row(18), 17); assert.deepEqual(line(), [false, '노르웨이 청년 남성 100명 중 97명 → 98명 추월']);
  s.drawPosResult(row(19), 18); assert.deepEqual(line(), [false, '노르웨이 청년 남성 100명 중 98명 → 99명 추월']);
  s.drawPosResult(row(22), 13); assert.deepEqual(line(), [false, '노르웨이 청년 남성 100명 중 89명 → 99명 추월']); // 해병대도 늘었지만 노르웨이가 먼저
});

test('결과 화면 줄 (c): 노르웨이가 그대로(19→20, 20개 넘음)면 「미 해병대 남성 100명 중 a명 → b명 추월」', () => {
  const s = screen([]), line = () => [s.$('rPos').cls.has('hidden'), s.$('rPos').textContent];
  const row = n => ({ targetHit: true, h: { n } });
  s.drawPosResult(row(20), 19); assert.deepEqual(line(), [false, '미 해병대 남성 100명 중 54명 → 62명 추월']);
  s.drawPosResult(row(22), 20); assert.deepEqual(line(), [false, '미 해병대 남성 100명 중 62명 → 76명 추월']);
  assert.doesNotMatch(line()[1], /%/);
});

test('결과 화면 줄 (a): 미 해병대 만점(23개)에 처음 들어서면 「미 해병대 만점 23개 달성」(노르웨이보다 먼저), 이미 만점이면 숨김', () => {
  const s = screen([]), line = () => [s.$('rPos').cls.has('hidden'), s.$('rPos').textContent];
  const row = (n, targetHit = true) => ({ targetHit, h: { n } });
  s.drawPosResult(row(23), 22); assert.deepEqual(line(), [false, '미 해병대 만점 23개 달성']); // 추월 숫자 없음
  s.drawPosResult(row(26), 5); assert.deepEqual(line(), [false, '미 해병대 만점 23개 달성']);  // 노르웨이도 36→99로 늘었지만 만점이 먼저
  s.drawPosResult(row(23), 0); assert.deepEqual(line(), [false, '미 해병대 만점 23개 달성']);
  s.drawPosResult(row(25), 23); assert.deepEqual(line(), [true, '']); // 이미 만점 — 「내 위치」가 그대로라 숨긴다
  s.drawPosResult(row(40), 30); assert.deepEqual(line(), [true, '']);
});

test('결과 화면 줄: 측정 최고가 오르지 않았으면 숨김, 마크업·호출부', () => {
  const s = screen([]), line = () => [s.$('rPos').cls.has('hidden'), s.$('rPos').textContent];
  const row = (n, targetHit = true) => ({ targetHit, h: { n } });
  s.drawPosResult(row(12), 11); assert.equal(line()[0], false);
  s.drawPosResult(row(13, false), 12); assert.deepEqual(line(), [true, '']); // 훈련·도전·최고 아님
  s.drawPosResult(row(9), 15); assert.deepEqual(line(), [true, '']);        // 다른 신분 최고만 오름(전체 최고는 그대로)
  s.drawPosResult(row(12), 12); assert.deepEqual(line(), [true, '']);       // 같은 개수
  s.drawPosResult(row(13), undefined); assert.deepEqual(line(), [true, '']);
  s.drawPosResult(row(NaN), 0); assert.deepEqual(line(), [true, '']);
  s.drawPosResult(row(0), -Infinity); assert.deepEqual(line(), [true, '']); // 0개 측정은 비교하지 않는다
  assert.match(html, /<p class="note hidden" id="rPos"><\/p>/);
  assert.match(cut('function finish(mode)', 'const CHEER'), /last\.topBefore = Math\.max\(\.\.\.before\.best\)/);
  assert.match(cut('function showResult()', '// 오늘 보급 열기'), /drawPosResult\(r, last\.topBefore\)/);
});

test('옛 이름(해병대 큰 글 함수·결과 줄 함수·결과 줄 id)이 화면에 남지 않는다 — 문자열을 쪼개 이 시험 파일도 grep에 걸리지 않게', () => {
  // 해병대 큰 글 함수는 20261225c 화면 호환용으로 한 판(20261225d) 더 내보냈고 20261225e에서 지웠다 — 20261225d 화면은 쓰지 않는다
  const game = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  assert.ok(!(('marine' + 'Line') in PU));
  assert.ok(!game.includes('marine' + 'Line'));
  const src = html;
  for (const k of ['marine' + 'Line', 'drawMarine' + 'Result', 'r' + 'Marine']) assert.ok(!src.includes(k), k);
});

test('도움말 pos: 노르웨이 기준(집단·출처·판독 오차·그립·박자·여성 없음), 내 또래, 상위 목표 미 해병대(추정·만점·표본·8개부터), 마일리지, 숫자는 상수에서, 링크 일곱', () => {
  const helpHtml = new Function('PU', 'plateSvg', cut('function helpHtml(key)', "document.addEventListener('click'") + '\nreturn helpHtml;')(PU, () => '');
  const { title, html: h } = helpHtml('pos');
  assert.equal(title, '내 위치');
  assert.ok(h.indexOf('<h4><b>한 세트 최고</b>노르웨이 청년 남성 기준</h4>') >= 0);
  // 순서는 카드와 같다: 한 세트 최고 → 내 또래 → 상위 목표 → 마일리지
  assert.ok(h.indexOf('<h4><b>내 또래</b>나이대별 남성 비교</h4>') > h.indexOf('<h4><b>한 세트 최고</b>'));
  assert.ok(h.indexOf('<h4><b>상위 목표</b>미 해병대 남성</h4>') > h.indexOf('<h4><b>내 또래</b>'));
  assert.ok(h.indexOf('<h4><b>마일리지</b>') > h.indexOf('<h4><b>상위 목표</b>'));
  const norway = h.slice(h.indexOf('<h4><b>한 세트 최고</b>'), h.indexOf('<h4><b>내 또래</b>'));
  for (const t of ['100명을 세우면', '추월', '상위 %', '노르웨이 징병검사', '17~21세', '18,847명', 'Aandstad, 2021', '그래프에서 읽은', '1명 안팎', '3분의 1', '일반인 전체 순위가 아니에요',
    '나무 보', '오버핸드', '손등이 내 쪽', '팔을 다 펴고', '반동 없이', '다른 그립', '박자', '덜 나올 수도 있어요(직접 비교한 연구는 찾지 못했어요)', '여성 비교는 아직 없어요', 'CC BY 4.0', 'European Journal of Applied Physiology']) assert.ok(norway.includes(t), t);
  const peer = h.slice(h.indexOf('<h4><b>내 또래</b>'), h.indexOf('<h4><b>상위 목표</b>'));
  for (const t of ['미 해안경비대 남성 자원자 900명(2013)', '나이대별', '자세 기준이 적혀 있지 않아', '대략으로 봐 주세요',
    '「90명 이상 추월」', '10·25·50·75·90·95% 여섯 칸만 써서', '적어도 90명',
    '1983년 부산 시민 21세 이상 남성 265명', '반동 없이', '건강한 사람', '한국인 대표치로 보기 어렵다', '40여 년 전', '지금의 한국인 평균은 아니에요', '한 살 어긋나요(30대는 31~40세)',
    '이 휴대폰에만 저장되고 동료에게 보이지 않아요', '여성은 아직 비교할 수 없어요']) assert.ok(peer.includes(t), t);
  assert.ok(!peer.includes('여성 비교는 아직 없어요')); // 노르웨이 구역의 같은 문장을 되풀이하지 않는다
  assert.equal((h.match(/여성 비교는 아직 없어요/g) || []).length, 1);
  // 숫자는 상수에서: 상수를 바꾼 사본으로 그리면 도움말 숫자도 따라 바뀐다
  const alt = new Function('PU', 'plateSvg', cut('function helpHtml(key)', "document.addEventListener('click'") + '\nreturn helpHtml;')(
    Object.create(PU, { PEER_SRC: { value: { cg: { n: 901, year: 2014 }, kr: { n: 266, year: 1984 } } }, PEER: { value: { ...PU.PEER, 30: { ...PU.PEER[30], cg: [[10, 0], [26, 1]], krAge: '31~41세' } } } }), () => '')('pos').html;
  for (const t of ['자원자 901명(2014)', '1984년 부산 시민 21세 이상 남성 266명', '(30대는 31~41세)', '표에서 10·26% ', '한국 1984년 보고서 보기']) assert.ok(alt.includes(t), t);
  const marine = h.slice(h.indexOf('<h4><b>상위 목표</b>'), h.indexOf('<h4><b>마일리지</b>'));
  for (const t of [`${PU.MARINE.cap}개는 미 해병대 체력시험 턱걸이 만점`, '21~35세', '17~20세·41~45세는 20개', '36~40세는 21개', 'Looney 외, 2024', '「만점 달성」', '19,678명', '평균 18개', '표준편차 5개', 'Keefer·DeBeliso, 2020', '정규분포', '추정', '8개부터', '22세', '훨씬 강해요']) assert.ok(marine.includes(t), t);
  for (const t of ['세계 통계가 없', '10·20·40·60개', '30·60·120·200개', '120·240·480·800개', '경험치·계급과 상관없', '무리해서 채우지']) assert.ok(h.includes(t), t);
  assert.deepEqual([...h.matchAll(/<a href="([^"]+)" target="_blank" rel="noopener">([^<]+)<\/a>/g)].map(m => [m[1], m[2]]), [
    ['https://pmc.ncbi.nlm.nih.gov/articles/PMC8505311/', '노르웨이 논문 보기'],['https://creativecommons.org/licenses/by/4.0/', '노르웨이 자료 이용 조건(CC BY 4.0) 보기'],
    ['https://www.dcms.uscg.mil/Portals/10/CG-1/cg111/docs/HPM/Phase-I-Fitness-Study.pdf', '해안경비대 보고서 보기'],
    ['https://www.sports.re.kr/pyxis-api/1/digital-files/9cef6f14-26bf-48c1-be40-f7c18eff1bd8', '한국 1983년 보고서 보기'],
    ['https://pmc.ncbi.nlm.nih.gov/articles/PMC7745917', '미 해병대 논문 보기'],
    ['https://doi.org/10.3389/fphys.2024.1406749', '만점 기준 논문 보기'],
    ['https://strengthlevel.com/strength-standards/pull-ups/kg', '일반 헬스 이용자와 비교해 보기']]);
});

test('판 표시: 2026-12-26 첫 판(명언·훈련 먼저)', () => { assert.match(html, /const PU_BUILD = '20261229a';/); });

// 검토 2026-12-25: 켜 둔 채 자정·월요일·1일을 넘기면 「나」 탭 마일리지와 오늘 카드가 어제 기준으로 남아 있었다
test('탭 전환: 나·운동 탭을 열면 drawGame으로 지금 날짜 기준 다시 그리기, 순위 탭은 drawBoard, 부대 탭은 drawUnit(이야기)', () => {
  const calls = [], els = {};
  const $ = id => els[id] || (els[id] = { classList: { toggle() {} }, setAttribute() {}, removeAttribute() {} });
  const setTab = new Function('$', 'drawBoard', 'drawGame', 'drawUnit', `let tab = 'Work';\n${cut('function setTab(t)', "document.querySelectorAll('#tabs button')")}\nreturn setTab;`)(
    $, () => calls.push('board'), () => calls.push('game'), () => calls.push('unit'));
  for (const t of ['Me', 'Work', 'Board', 'Unit']) { calls.length = 0; setTab(t); assert.deepEqual(calls, { Me: ['game'], Work: ['game'], Board: ['board'], Unit: ['unit'] }[t], t); }
  assert.match(cut('function drawGame()', 'function drawToday'), /const now = Date\.now\(\)[^]*drawMile\(now\)[^]*drawToday\(now, sc\)/); // drawGame은 부를 때마다 지금 시각을 읽는다
});
