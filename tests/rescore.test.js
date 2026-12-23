// 서버 재계산(supabase/functions/rescore/compute.js) 시험.
// compute.js는 DB 없이 game.js만으로 계산하는 순수 모듈이다. index.ts(Deno)는 DB를 읽고 쓰기만 하고 계산은 여기에 맡긴다.
// 벡터는 tests/vectors/*.json(화면 시험 vectors.test.js와 같은 파일) — 서버와 화면이 같은 결과를 내는지 확인한다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PU = require('../game.js');
const RC = require('../supabase/functions/rescore/compute.js');

// 벡터의 hist(화면 기록 형식)를 DB sets 행 형식으로 바꾼다(sync.js toRow와 같은 열, xp 없음)
const toDbRow = h => ({ id: h.id, at: new Date(h.at).toISOString(), mode: h.mode || 'test', n: h.n,
  up: h.up == null ? null : String(h.up), down: h.down == null ? null : String(h.down), // numeric 열은 드라이버가 문자열로 줄 수 있다
  challenge: !!h.challenge, challenge_ok: !!h.challengeOk, target: h.target || null });
const toDbSick = s => ({ start_day: s.start, end_day: s.end == null ? null : s.end });

const dir = path.join(__dirname, 'vectors');
for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  const vectors = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  vectors.forEach((v, i) => test(`rescore 벡터 ${file}#${i + 1}: ${v.name} — 보급 날짜를 먼저 묻고, 값을 받으면 화면과 같은 xp·호봉`, () => {
    const supply = v.supply || {};
    const base = { sets: v.hist.map(toDbRow), leaves: v.leaves || [], sick: (v.sick || []).map(toDbSick), holidays: v.holidays || [], now: v.now };

    // 1단계: 보급 값을 모를 때 — 필요한 평일 날짜를 알려 준다
    const s1 = RC.compute(PU, Object.assign({}, base, { supply: {} }));
    const holSet = new Set(v.holidays || []), opts = { supplyOf: d => supply[d], holidays: holSet, sick: v.sick || [] };
    const collected = PU.scoreHistory(v.hist, Object.assign({}, opts, { collectSupplyDays: true })).supplyDays;
    assert.deepEqual(s1.needSupplyDays, collected);
    // 벡터 supply 표의 평일 키는 모두 1단계가 물은 날이다(서버가 쓸데없는 날의 보급을 뽑지 않음)
    Object.keys(supply).filter(d => !PU.isWeekend(d)).forEach(d => assert.ok(s1.needSupplyDays.includes(d), `1단계가 ${d}를 묻지 않음`));
    if (v.expect.supplyDays !== undefined) assert.deepEqual(s1.needSupplyDays, v.expect.supplyDays);
    assert.equal(s1.complete, s1.needSupplyDays.length === 0);

    // 2단계: 벡터가 아는 값을 넣으면, 남는 것은 벡터에도 값이 없는 날뿐(보급 대기 벡터) — 결과는 벡터 기대값과 같다
    const s2 = RC.compute(PU, Object.assign({}, base, { supply }));
    const still = s1.needSupplyDays.filter(d => !(d in supply));
    assert.deepEqual(s2.needSupplyDays, still);
    assert.equal(s2.complete, still.length === 0);
    assert.deepEqual(s2.xpById, v.expect.xpBySet);
    assert.equal(s2.xpTotal, v.expect.xpTotal);
    if (v.expect.hobong !== undefined) assert.equal(s2.hobong, v.expect.hobong);
    if (v.expect.badge !== undefined) assert.equal(s2.badge, v.expect.badge);
    if ('pbAt' in v.expect) assert.equal(s2.pbAt, v.expect.pbAt); // 마지막 PB 세트 시각(기준선 제외, 없으면 null)
    Object.values(s2.xpById).forEach(x => assert.ok(Number.isInteger(x) && x >= 0 && x <= PU.XP_CAP));

    // 화면 계산(같은 game.js, 같은 인자)과 프로필 값이 같다
    const sc = PU.scoreHistory(v.hist, opts);
    assert.equal(s2.rankLabel, PU.statusOf(sc).label);
    assert.equal(s2.unlocked, sc.unlocked);
    assert.equal(s2.hobong, PU.hobongOf(sc, v.leaves || [], v.now, opts).hobong);
    assert.equal(s2.badge, PU.badgeOf(sc, v.leaves || [], v.now, opts).label);
  }));
}

test('rescore: 보급 값이 문자열("15")이어도 숫자로 받는다', () => {
  const v = JSON.parse(fs.readFileSync(path.join(dir, 'basic.json'), 'utf8'))[0];
  const asText = Object.fromEntries(Object.entries(v.supply).map(([d, x]) => [d, String(x)]));
  const r = RC.compute(PU, { sets: v.hist.map(toDbRow), leaves: [], sick: [], holidays: [], supply: asText, now: v.now });
  assert.deepEqual(r.xpById, v.expect.xpBySet);
});

test('rescore: 시각은 ISO 문자열·숫자(ms)·Date 어느 것이든 같은 결과', () => {
  const v = JSON.parse(fs.readFileSync(path.join(dir, 'basic.json'), 'utf8'))[0];
  const mk = f => RC.compute(PU, { sets: v.hist.map(h => Object.assign(toDbRow(h), { at: f(h.at) })), leaves: [], sick: [], holidays: [], supply: v.supply, now: v.now });
  const a = mk(t => new Date(t).toISOString()), b = mk(t => t), c = mk(t => new Date(t));
  assert.deepEqual(a.xpById, b.xpById); assert.deepEqual(a.xpById, c.xpById); assert.deepEqual(a.xpById, v.expect.xpBySet);
});

test('rescore: 보급 값을 일부만 알면 그 날만 다시 묻고, 모르는 날 세트는 보급 0(지어내지 않음)', () => {
  const v = JSON.parse(fs.readFileSync(path.join(dir, 'basic.json'), 'utf8'))[0];
  const days = Object.keys(v.supply).sort(), part = { [days[0]]: v.supply[days[0]] };
  const r = RC.compute(PU, { sets: v.hist.map(toDbRow), leaves: [], sick: [], holidays: [], supply: part, now: v.now });
  assert.deepEqual(r.needSupplyDays, days.slice(1));
  assert.equal(r.complete, false);
  assert.ok(r.xpTotal < v.expect.xpTotal);
});

test('rescore: 기록이 없는 사람은 1호봉·입소 대기·휘장 「-」(평일 분모 8일 이상, 출석 0), xp 없음', () => {
  const r = RC.compute(PU, { sets: [], leaves: [], sick: [], holidays: [], supply: {}, now: Date.parse('2027-01-06T03:00:00Z') });
  assert.deepEqual(r.needSupplyDays, []);
  assert.deepEqual(r.xpById, {});
  assert.equal(r.xpTotal, 0);
  assert.equal(r.hobong, 1);
  assert.equal(r.rankLabel, '입소 대기');
  assert.equal(r.badge, '-');
  assert.equal(r.unlocked, 1);
});

test('rescore: DB 행을 화면 기록과 같은 모양으로 바꾼다(sync.js fromRow와 같은 규칙)', () => {
  const h = RC.toHist({ id: 'a', at: '2027-01-04T03:00:00.000Z', mode: 'test', n: 12, up: '1.5', down: '3', challenge: true, challenge_ok: false, target: 11, xp: 7 });
  assert.deepEqual(h, { id: 'a', at: Date.parse('2027-01-04T03:00:00.000Z'), n: 12, up: 1.5, down: 3, mode: 'test', challenge: true, challengeOk: false, target: 11 });
  const p = RC.toHist({ id: 'b', at: '2027-01-04T03:00:00.000Z', mode: 'train', n: 5, up: 1.5, down: 1.5, challenge: false, challenge_ok: false, target: null });
  assert.deepEqual(p, { id: 'b', at: Date.parse('2027-01-04T03:00:00.000Z'), n: 5, up: 1.5, down: 1.5, mode: 'train' });
  assert.throws(() => RC.toHist({ id: 'c', at: 'not a date', mode: 'test', n: 1, up: 1.5, down: 1.5 }), /시각/);
});

test('rescore: 부상 휴가 행(start_day·end_day)을 game.js 형식({start,end})으로 바꾼다', () => {
  assert.deepEqual(RC.toSick({ start_day: '2027-01-04', end_day: null }), { start: '2027-01-04', end: null });
  assert.deepEqual(RC.toSick({ start_day: '2027-01-04', end_day: '2027-01-08' }), { start: '2027-01-04', end: '2027-01-08' });
});

/* ── PB 표식(profiles.pb_at): 기준선을 뺀 PB 세트 중 마지막 ── */
test('rescore: pbAt은 기준선(첫 측정)을 뺀 PB 세트 중 마지막 시각, 신분마다 첫 측정은 기준선', () => {
  const day = d => Date.parse(d + 'T03:00:00Z'); // KST 12:00
  const set = (id, d, n, extra) => Object.assign({ id, at: new Date(day(d)).toISOString(), mode: 'test', n, up: '1.5', down: '1.5', challenge: false, challenge_ok: false, target: null }, extra);
  const run = sets => RC.compute(PU, { sets, leaves: [], sick: [], holidays: [], supply: { '2027-01-04': 10, '2027-01-05': 10, '2027-01-06': 10, '2027-01-07': 10 }, now: day('2027-01-08') });
  assert.equal(run([set('a', '2027-01-04', 12)]).pbAt, null);                                              // 첫 측정만 = 기준선
  assert.equal(run([set('a', '2027-01-04', 12), set('b', '2027-01-05', 12)]).pbAt, null);                  // 같은 개수는 PB가 아님
  assert.equal(run([set('a', '2027-01-04', 12), set('b', '2027-01-05', 13)]).pbAt, day('2027-01-05'));
  assert.equal(run([set('a', '2027-01-04', 12), set('b', '2027-01-05', 13), set('c', '2027-01-06', 11)]).pbAt, day('2027-01-05')); // 낮은 세트는 영향 없음
  assert.equal(run([set('a', '2027-01-04', 12), set('b', '2027-01-05', 13), set('c', '2027-01-07', 14)]).pbAt, day('2027-01-07')); // 마지막 PB
  assert.equal(run([set('a', '2027-01-04', 0), set('b', '2027-01-05', 12)]).pbAt, null);                   // 0개 뒤 첫 12개도 기준선
  assert.equal(run([set('a', '2027-01-04', 12, { mode: 'train' }), set('b', '2027-01-05', 13, { mode: 'train' })]).pbAt, null); // 훈련은 PB가 아님
  assert.equal(run([]).pbAt, null);
});
test('쓰기 계획: pb_at은 시각으로 비교하고 ISO로 쓴다(같으면 쓰지 않음, 없어지면 null)', () => {
  const res = { xpById: {}, hobong: 1, badge: '-', rankLabel: '상병', unlocked: 1, pbAt: Date.parse('2027-01-05T03:00:00Z') };
  const same = { hobong: 1, badge: '-', rank_label: '상병', unlocked: 1 };
  assert.deepEqual(RC.writePlan(res, [], same).profile, { pb_at: '2027-01-05T03:00:00.000Z' });
  for (const cur of [new Date('2027-01-05T03:00:00Z'), '2027-01-05T03:00:00+00:00', res.pbAt]) assert.equal(RC.writePlan(res, [], Object.assign({}, same, { pb_at: cur })).profile, null);
  assert.deepEqual(RC.writePlan(Object.assign({}, res, { pbAt: null }), [], Object.assign({}, same, { pb_at: res.pbAt })).profile, { pb_at: null });
});

/* ── 웹훅 반복 방지(필수): 같은 입력으로 두 번 계산하면 두 번째는 쓸 것이 없다 ── */
// rescore가 xp를 고치면 sets UPDATE 웹훅이 다시 rescore를 부른다. 두 번째 호출이 아무것도 쓰지 않아야 연쇄가 멈춘다.
function applyPlan(dbSets, profile, plan) {
  plan.sets.forEach(({ id, xp }) => { dbSets.find(s => s.id === id).xp = xp; });
  if (plan.profile) Object.assign(profile, plan.profile);
}
for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  const vectors = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  vectors.forEach((v, i) => test(`웹훅 반복 방지 ${file}#${i + 1}: 첫 계산이 쓴 뒤 같은 입력으로 다시 계산하면 바뀐 세트 0·프로필 쓰기 없음`, () => {
    // 옛 규칙 xp(0 또는 아무 값)와 옛 프로필 값이 들어 있는 DB
    const dbSets = v.hist.map((h, k) => Object.assign(toDbRow(h), { xp: k % 2 ? 0 : 50 }));
    const profile = { hobong: 7, badge: null, rank_label: '상병 7호봉', unlocked: null };
    const input = () => ({ sets: dbSets.map(s => Object.assign({}, s)), leaves: v.leaves || [], sick: (v.sick || []).map(toDbSick),
      holidays: v.holidays || [], supply: v.supply || {}, now: v.now });
    const p1 = RC.writePlan(RC.compute(PU, input()), dbSets, profile);
    assert.ok(p1.profile, '첫 계산은 프로필을 쓴다'); // 옛 값과 다르므로
    applyPlan(dbSets, profile, p1);
    const p2 = RC.writePlan(RC.compute(PU, input()), dbSets, profile);
    assert.deepEqual(p2, { sets: [], profile: null });
  }));
}

/* ── 자정 직전 「내일」 세트(필수): 오늘(KST) 뒤의 날은 supply_of를 부르지 않고 보급 미정으로 계산 ── */
test('미래 날짜 보급: 오늘(KST) 뒤의 날은 supply_of 대상에서 빼고, 그 세트는 보급 0(미정)·incomplete — 다음 날 다시 계산하면 채워진다', () => {
  const d1 = '2027-01-05', d2 = '2027-01-06';
  assert.equal(PU.isWeekend(d1) || PU.isWeekend(d2), false); // 둘 다 평일(주말이면 보급 10 고정이라 시험이 안 된다)
  // 훈련 6개씩(측정 전 보급 문턱 6): d1 낮, d2 00:05(KST) — 서버 시각 d1 23:55에 올라온 「10분 앞」 세트
  const sets = [
    { id: 'f1', at: new Date(PU.kts(d1, 12, 30)).toISOString(), mode: 'train', n: 6, up: 1.5, down: 1.5, challenge: false, challenge_ok: false, target: null },
    { id: 'f2', at: new Date(PU.kts(d2, 0, 5)).toISOString(), mode: 'train', n: 6, up: 1.5, down: 1.5, challenge: false, challenge_ok: false, target: null }
  ];
  const base = { sets, leaves: [], sick: [], holidays: [], now: PU.kts(d1, 23, 55) };
  const s1 = RC.compute(PU, Object.assign({}, base, { supply: {} }));
  assert.deepEqual(s1.needSupplyDays, [d1, d2]);
  assert.deepEqual(RC.supplyDaysToFetch(s1.needSupplyDays, d1), [d1]); // d2는 부르지 않는다(부르면 예외로 트랜잭션 전체 실패)
  const s2 = RC.compute(PU, Object.assign({}, base, { supply: { [d1]: 15 } }));
  assert.deepEqual(s2.needSupplyDays, [d2]);
  assert.equal(s2.complete, false);
  assert.deepEqual(s2.xpById, { f1: 5 + 15, f2: 5 }); // f2는 세트 XP만, 보급은 미정(지어내지 않음)
  // 다음 웹훅(다음 날)에서는 d2도 부를 수 있고, 값을 받으면 채워진다
  assert.deepEqual(RC.supplyDaysToFetch(s1.needSupplyDays, d2), [d1, d2]);
  const s3 = RC.compute(PU, Object.assign({}, base, { supply: { [d1]: 15, [d2]: 10 }, now: PU.kts(d2, 9, 0) }));
  assert.equal(s3.complete, true);
  assert.deepEqual(s3.xpById, { f1: 20, f2: 15 });
});
test('미래 날짜 보급: 하한(2020-01-01) 전도 부르지 않고, 오늘 날짜를 못 읽으면 오류', () => {
  assert.deepEqual(RC.supplyDaysToFetch(['2019-12-31', '2020-01-01', '2027-01-05'], '2027-01-05'), ['2020-01-01', '2027-01-05']);
  assert.deepEqual(RC.supplyDaysToFetch([], '2027-01-05'), []);
  assert.throws(() => RC.supplyDaysToFetch(['2027-01-05'], undefined), /오늘/);
  assert.throws(() => RC.supplyDaysToFetch(['2027-01-05'], '2027/01/05'), /오늘/);
});

/* ── 요청 해석(index.ts가 쓰는 순수 함수) ── */
const U1 = '11111111-1111-4111-8111-111111111111', U2 = '22222222-2222-4222-8222-222222222222';
const setRow = (o = {}) => Object.assign({ id: 'aaaaaaaa-0000-4000-8000-000000000001', user_id: U1, at: '2027-01-04T03:00:00+00:00', mode: 'test', n: 12,
  up: 1.5, down: 1.5, challenge: false, challenge_ok: false, target: null, xp: 0, created_at: '2027-01-04T03:00:01+00:00' }, o);

test('요청 해석: 웹훅 INSERT는 record의 user_id', () => {
  assert.deepEqual(RC.parseRequest({ type: 'INSERT', table: 'sets', schema: 'public', record: setRow(), old_record: null }), { userIds: [U1] });
});
test('요청 해석: 웹훅 DELETE는 old_record의 user_id(record는 null)', () => {
  assert.deepEqual(RC.parseRequest({ type: 'DELETE', table: 'sets', schema: 'public', record: null, old_record: setRow() }), { userIds: [U1] });
});
test('요청 해석: 웹훅 UPDATE에서 record·old_record의 user_id가 다르면 둘 다(중복 없이)', () => {
  assert.deepEqual(RC.parseRequest({ type: 'UPDATE', table: 'sets', record: setRow({ user_id: U2, n: 13 }), old_record: setRow() }), { userIds: [U2, U1] });
  assert.deepEqual(RC.parseRequest({ type: 'UPDATE', table: 'sets', record: setRow({ n: 13 }), old_record: setRow() }), { userIds: [U1] });
});
test('요청 해석: rescore가 xp만 바꾼 sets UPDATE 웹훅은 건너뛴다(무한 반복 방지)', () => {
  assert.deepEqual(RC.parseRequest({ type: 'UPDATE', table: 'sets', record: setRow({ xp: 45 }), old_record: setRow({ xp: 0 }) }), { skip: 'xp만 바뀐 sets 갱신(rescore가 쓴 것)' });
  // xp와 함께 다른 열도 바뀌면 다시 계산한다
  assert.deepEqual(RC.parseRequest({ type: 'UPDATE', table: 'sets', record: setRow({ xp: 45, n: 13 }), old_record: setRow({ xp: 0 }) }), { userIds: [U1] });
  // 다른 표(sick_leaves)의 UPDATE는 건너뛰지 않는다
  const sk = { user_id: U1, start_day: '2027-01-04', end_day: null, created_at: 'x' };
  assert.deepEqual(RC.parseRequest({ type: 'UPDATE', table: 'sick_leaves', record: Object.assign({}, sk, { end_day: '2027-01-06' }), old_record: sk }), { userIds: [U1] });
});
test('요청 해석: 값이 하나도 안 바뀐 UPDATE 웹훅도 건너뛴다', () => {
  const sk = { user_id: U1, start_day: '2027-01-04', end_day: null, created_at: 'x' };
  assert.deepEqual(RC.parseRequest({ type: 'UPDATE', table: 'sick_leaves', record: sk, old_record: Object.assign({}, sk) }), { skip: '바뀐 값이 없는 갱신' });
});
test('요청 해석: {user_id} 직접 호출, {all:true} 전원 재계산', () => {
  assert.deepEqual(RC.parseRequest({ user_id: U1 }), { userIds: [U1] });
  assert.deepEqual(RC.parseRequest({ user_id: U1.toUpperCase() }), { userIds: [U1] });
  assert.deepEqual(RC.parseRequest({ all: true }), { all: true });
});
test('요청 해석: 잘못된 본문은 오류(400) — uuid가 아니거나 user_id가 없거나 all이 true가 아님', () => {
  for (const b of [null, 'x', 5, [], {}, { user_id: 'abc' }, { user_id: 7 }, { all: 'true' }, { all: 1 },
    { type: 'INSERT', table: 'sets', record: { n: 1 } }, { type: 'DELETE', table: 'sets', record: null, old_record: null },
    { type: 'INSERT', table: 'sets', record: setRow({ user_id: "1'; drop table sets; --" }) }]) {
    assert.throws(() => RC.parseRequest(b), e => e instanceof RC.BadRequest, JSON.stringify(b));
  }
});

/* ── 비밀값 확인·오류 문구(비밀이 새지 않게) ── */
test('비밀 헤더: 같을 때만 통과, 설정이 비어 있으면 무엇이든 거부', () => {
  assert.equal(RC.secretOk('abc123', 'abc123'), true);
  assert.equal(RC.secretOk('abc124', 'abc123'), false);
  assert.equal(RC.secretOk('abc12', 'abc123'), false);
  assert.equal(RC.secretOk(null, 'abc123'), false);
  assert.equal(RC.secretOk('', ''), false);
  assert.equal(RC.secretOk(undefined, undefined), false);
  assert.equal(RC.secretOk('abc1234', 'abc123'), false); // 앞부분이 같고 더 긴 값
  assert.equal(RC.secretOk('', 'abc123'), false);
  assert.equal(RC.secretOk(['abc123'], 'abc123'), false);
});
test('비밀 헤더: 상수 시간 — 길이로 일찍 끝나는 분기 없이 언제나 설정값 길이만큼 돈다(원문 확인)', () => {
  const body = String(RC.secretOk).split('\n').slice(1).join('\n'); // 첫 줄(설정값이 비었는지)은 비밀과 무관
  assert.doesNotMatch(body, /given\.length\s*!==|g\.length\s*!==/);
  assert.match(body, /for \(let i = 0; i < expected\.length; i\+\+\)/);
});
test('game.js 지문: 같은 game.js면 같은 값, 함수 원문이 한 글자라도 다르면 다른 값, CRLF/LF 차이는 같은 값', () => {
  const a = RC.fingerprint(PU);
  assert.match(a, /^[0-9a-f]{8}$/);
  assert.equal(RC.fingerprint(require('../game.js')), a);
  assert.notEqual(RC.fingerprint(Object.assign({}, PU, { hobongOf: function (sc) { return sc; } })), a);
  const lf = new Function('return function f(a) {\n  return a;\n}')(), crlf = new Function('return function f(a) {\r\n  return a;\r\n}')();
  assert.equal(RC.fingerprint(Object.assign({}, PU, { koNum: crlf })), RC.fingerprint(Object.assign({}, PU, { koNum: lf })));
});
test('오류 문구: DB 주소·비밀값·접속 문자열을 지운다', () => {
  const url = 'postgresql://postgres.abcd:pa55word@aws-0-ap.pooler.supabase.com:6543/postgres';
  const e = new Error(`connect failed ${url} secret=s3cr3t-value and pa55word again`);
  const m = RC.safeMessage(e, [url, 's3cr3t-value', 'pa55word']);
  assert.ok(!m.includes('pa55word') && !m.includes('s3cr3t-value') && !m.includes('postgresql://'), m);
  assert.match(RC.safeMessage(new Error('x postgres://u:p@h/db y'), []), /^x \[숨김\] y$/);
  assert.equal(RC.safeMessage('plain', []), 'plain');
});
test('오류 문구: 접속 문자열에서 비밀번호(인코딩된 것·푼 것)를 뽑아 함께 가린다', () => {
  const url = 'postgresql://postgres.abcd:p%40ss%21word@aws-0-ap.pooler.supabase.com:6543/postgres';
  const s = RC.urlSecrets(url);
  assert.ok(s.includes(url) && s.includes('p%40ss%21word') && s.includes('p@ss!word'));
  assert.equal(RC.safeMessage(new Error('password authentication failed: p@ss!word'), s), 'password authentication failed: [숨김]');
  assert.deepEqual(RC.urlSecrets(''), []);
  assert.deepEqual(RC.urlSecrets(undefined), []);
});

/* ── 바뀐 것만 쓰기(웹훅 반복 방지의 다른 반쪽) ── */
test('쓰기 계획: 서버 xp와 다른 세트만, 프로필은 다른 열만 고른다 — 다 같으면 아무것도 쓰지 않는다', () => {
  const result = { xpById: { a: 5, b: 15, c: 0 }, hobong: 2, badge: '금', rankLabel: '상병', unlocked: 1 };
  const sets = [{ id: 'a', xp: 5 }, { id: 'b', xp: 10 }, { id: 'c', xp: null }];
  const p = RC.writePlan(result, sets, { hobong: 2, badge: '은', rank_label: '상병', unlocked: 1 });
  assert.deepEqual(p.sets, [{ id: 'b', xp: 15 }, { id: 'c', xp: 0 }]);
  assert.deepEqual(p.profile, { badge: '금' });
  const none = RC.writePlan(result, [{ id: 'a', xp: 5 }, { id: 'b', xp: 15 }, { id: 'c', xp: 0 }], { hobong: 2, badge: '금', rank_label: '상병', unlocked: 1 });
  assert.deepEqual(none, { sets: [], profile: null });
  // 프로필이 없으면(아직 별명을 안 정함) 프로필은 쓰지 않는다
  assert.equal(RC.writePlan(result, [], null).profile, null);
});
