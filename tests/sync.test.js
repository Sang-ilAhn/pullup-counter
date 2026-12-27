// sync.js를 가짜 supabase 클라이언트로 시험한다(네트워크 없음). 서버 열 권한·트리거(migrations/2026-12-23-rule-v2.sql)와 맞는 요청을 보내는지 본다
const test = require('node:test');
const assert = require('node:assert/strict');
const PUSync = require('../sync.js');

const UID = 'u-1';
// 가짜 클라이언트: from(표)의 체인 호출과 rpc 호출을 기록하고, handler(요청)가 돌려준 {data, error}로 끝낸다
function fake(handler = () => ({ data: [], error: null })) {
  const calls = [];
  const from = table => {
    const q = { table, ops: [] };
    const b = {};
    for (const m of ['select', 'eq', 'neq', 'order', 'range', 'maybeSingle', 'single', 'upsert', 'insert', 'update', 'delete', 'or', 'lte', 'gte', 'in', 'is'])
      b[m] = (...args) => { q.ops.push([m, ...args]); return b; };
    b.then = (ok, bad) => { calls.push(q); return Promise.resolve(handler(q)).then(ok, bad); };
    return b;
  };
  const rpc = (fn, args, opts) => { const q = { rpc: fn, args, opts }; calls.push(q); return Promise.resolve(handler(q)); };
  return { client: { from, rpc }, calls };
}
const op = (q, name) => q.ops.find(o => o[0] === name);
const use = handler => { const f = fake(handler); PUSync._testSetClient(f.client, { id: UID }); return f; };
const H = (id, extra) => Object.assign({ id, at: Date.parse('2026-12-24T09:00:00+09:00'), n: 7, up: 1.5, down: 1.5, mode: 'test' }, extra);

test('pushSets: 보내는 행에 xp가 없고 upsert는 ignoreDuplicates(merge upsert는 열 권한 때문에 거부됨)', async () => {
  const f = use(() => ({ data: null, error: null }));
  const r = await PUSync.pushSets([H('a', { sxp: 9 }), H('b', { challenge: true, challengeOk: true, target: 12 })]);
  assert.deepEqual(r, { ok: ['a', 'b'], failed: [] });
  assert.equal(f.calls.length, 1);
  const [, rows, opts] = op(f.calls[0], 'upsert');
  assert.equal(f.calls[0].table, 'sets');
  assert.deepEqual(opts, { onConflict: 'id', ignoreDuplicates: true });
  rows.forEach(row => assert.ok(!('xp' in row) && !('sxp' in row), '행에 xp를 넣지 않는다'));
  // 열 권한(grant insert)에 있는 열만 보낸다
  const allowed = ['id', 'user_id', 'at', 'mode', 'n', 'up', 'down', 'challenge', 'challenge_ok', 'target'];
  rows.forEach(row => Object.keys(row).forEach(k => assert.ok(allowed.includes(k), k)));
  assert.equal(rows[0].user_id, UID);
  assert.equal(rows[0].at, '2026-12-24T00:00:00.000Z');
  assert.deepEqual([rows[1].challenge, rows[1].challenge_ok, rows[1].target], [true, true, 12]);
});

test('pushSets: 빈 목록이면 요청하지 않는다', async () => {
  const f = use();
  assert.deepEqual(await PUSync.pushSets([]), { ok: [], failed: [] });
  assert.equal(f.calls.length, 0);
});

test('pushSets: 묶음이 서버에 거부되면 한 줄씩 다시 보내 되는 것만 올린다', async () => {
  const f = use(q => {
    const rows = op(q, 'upsert')[1];
    if (rows.length > 1 || rows[0].id === 'closed') return { data: null, error: { code: '42501', message: '닫힌 주의 기록은 넣을 수 없습니다' } };
    return { data: null, error: null };
  });
  const r = await PUSync.pushSets([H('a'), H('closed'), H('c')]);
  assert.deepEqual(r.ok, ['a', 'c']);
  assert.deepEqual(r.failed.map(x => x.id), ['closed']);
  assert.equal(r.failed[0].error.code, '42501');
  assert.equal(f.calls.length, 4); // 묶음 1 + 한 줄씩 3
  f.calls.slice(1).forEach(q => assert.deepEqual(op(q, 'upsert')[2], { onConflict: 'id', ignoreDuplicates: true }));
});

test('pushSets: 한 줄짜리 묶음이 거부되면 다시 보내지 않고 failed로 돌려준다', async () => {
  const f = use(() => ({ data: null, error: { code: '42501', message: 'x' } }));
  const r = await PUSync.pushSets([H('a')]);
  assert.deepEqual(r.ok, []); assert.deepEqual(r.failed.map(x => x.id), ['a']);
  assert.equal(f.calls.length, 1);
});

test('pushSets: 연결 오류(코드 없음)면 한 줄씩 보내지 않고 오류를 던진다 — 동기화 대기로 남긴다', async () => {
  const f = use(() => ({ data: null, error: { code: '', message: 'TypeError: Failed to fetch' } }));
  await assert.rejects(PUSync.pushSets([H('a'), H('b')]), e => e.message === 'TypeError: Failed to fetch');
  assert.equal(f.calls.length, 1);
});

test('pushSets: 로그인 만료(PGRST3xx)는 거부가 아니라 오류로 던진다', async () => {
  use(() => ({ data: null, error: { code: 'PGRST301', message: 'JWT expired' } }));
  await assert.rejects(PUSync.pushSets([H('a'), H('b')]), e => e.code === 'PGRST301');
});

test('pushSets: 한 줄씩 보내다 연결이 끊기면 오류를 던진다', async () => {
  let k = 0;
  use(() => (++k === 1 ? { data: null, error: { code: '42501', message: 'x' } } : k === 2 ? { data: null, error: null } : { data: null, error: { code: '', message: 'Failed to fetch' } }));
  await assert.rejects(PUSync.pushSets([H('a'), H('b'), H('c')]));
});

test('fromRow: 서버 xp를 sxp(숫자)로 받고 도전 필드를 옮긴다', () => {
  const r = { id: 'a', user_id: UID, at: '2026-12-24T00:00:00Z', n: 7, up: '1.5', down: '3.0', mode: 'test', challenge: true, challenge_ok: null, target: 12, xp: 15 };
  assert.deepEqual(PUSync.fromRow(r), { id: 'a', at: Date.parse('2026-12-24T00:00:00Z'), n: 7, up: 1.5, down: 3, mode: 'test', owner: UID, sxp: 15, challenge: true, challengeOk: false, target: 12 });
  const plain = PUSync.fromRow(Object.assign({}, r, { challenge: false, xp: null }));
  assert.ok(!('sxp' in plain) && !('challenge' in plain));
});

test('pullSets: xp 열을 받고 1000개씩 끝까지 받는다', async () => {
  const page = n => Array.from({ length: n }, (_, i) => ({ id: 'r' + i }));
  let k = 0;
  const f = use(() => ({ data: ++k === 1 ? page(1000) : page(3), error: null }));
  const rows = await PUSync.pullSets();
  assert.equal(rows.length, 1003);
  assert.equal(f.calls.length, 2);
  const cols = op(f.calls[0], 'select')[1];
  assert.ok(/\bxp\b/.test(cols), cols);
  assert.deepEqual(op(f.calls[1], 'range').slice(1), [1000, 1999]);
});

test('saveProfile: 별명만 보낸다(rank_label 등은 서버가 계산)', async () => {
  const f = use(() => ({ data: null, error: null }));
  await PUSync.saveProfile({ nickname: '철수', rank_label: '병장 3호봉', hobong: 9 });
  assert.deepEqual(op(f.calls[0], 'update')[1], { nickname: '철수' });
  assert.deepEqual(op(f.calls[0], 'eq').slice(1), ['id', UID]);
  const n = f.calls.length;
  await PUSync.saveProfile({ rank_label: 'x' }); // 보낼 것이 없으면 요청하지 않는다
  assert.equal(f.calls.length, n);
});

test('pullProfile·ensureProfile: 서버가 쓰는 열과 생성 시각까지 받는다', async () => {
  const p = { nickname: 'a', created_at: '2026-12-23T00:00:00Z', hobong: 2, badge: '동', rank_label: '상병', unlocked: 1 };
  const f = use(() => ({ data: p, error: null }));
  assert.deepEqual(await PUSync.pullProfile(), p);
  assert.deepEqual(await PUSync.ensureProfile(), p);
  f.calls.forEach(q => {
    const cols = op(q, 'select')[1].split(',').map(s => s.trim());
    for (const c of ['nickname', 'created_at', 'hobong', 'badge', 'rank_label', 'unlocked']) assert.ok(cols.includes(c), c);
    assert.ok(op(q, 'maybeSingle'));
  });
});

test('supplyDays: rpc supply_days(from_day)를 POST로 부르고 {날짜: 숫자}로 돌려준다', async () => {
  const f = use(() => ({ data: [{ day: '2026-12-21', value: 10 }, { day: '2026-12-22', value: '25' }], error: null }));
  assert.deepEqual(await PUSync.supplyDays('2026-11-25'), { '2026-12-21': 10, '2026-12-22': 25 });
  assert.equal(f.calls[0].rpc, 'supply_days');
  assert.deepEqual(f.calls[0].args, { from_day: '2026-11-25' });
  assert.ok(!(f.calls[0].opts && f.calls[0].opts.get), 'get:true를 쓰지 않는다(supply_of는 쓰기 함수)');
});

test('drawSupply: rpc supply_of(d)를 POST로 부르고 숫자로 돌려준다', async () => {
  const f = use(() => ({ data: '15', error: null }));
  assert.equal(await PUSync.drawSupply('2026-12-24'), 15);
  assert.equal(f.calls[0].rpc, 'supply_of');
  assert.deepEqual(f.calls[0].args, { d: '2026-12-24' });
  assert.ok(!(f.calls[0].opts && f.calls[0].opts.get));
  use(() => ({ data: null, error: { code: '22023', message: '아직 오지 않은 날' } }));
  await assert.rejects(PUSync.drawSupply('2026-12-31'), e => e.code === '22023');
});

test('pullHolidays·pullSick·appConfig: 서버 행을 화면 형식으로', async () => {
  use(q => ({ data: q.table === 'holidays' ? [{ day: '2027-01-01' }, { day: '2027-02-07' }]
    : q.table === 'sick_leaves' ? [{ start_day: '2026-12-22', end_day: null }, { start_day: '2025-03-02', end_day: '2025-03-10' }]
    : [{ key: 'rule_version', value: 'RULE_V2' }, { key: 'trial', value: 'false' }, { key: 'supply_from', value: '2026-12-21' }], error: null }));
  assert.deepEqual(await PUSync.pullHolidays(), ['2027-01-01', '2027-02-07']);
  assert.deepEqual(await PUSync.pullSick(), [{ start: '2026-12-22', end: null }, { start: '2025-03-02', end: '2025-03-10' }]);
  assert.deepEqual(await PUSync.appConfig(), { rule_version: 'RULE_V2', trial: false, supply_from: '2026-12-21' });
  use(() => ({ data: [], error: null }));
  assert.deepEqual(await PUSync.appConfig(), { rule_version: null, trial: true, supply_from: null }); // 값이 없으면 시범 띠는 켠다
});

test('startSick: insert(오늘 시작)만 한다', async () => {
  const f = use(() => ({ data: null, error: null }));
  await PUSync.startSick('2026-12-24');
  assert.equal(f.calls[0].table, 'sick_leaves');
  assert.deepEqual(op(f.calls[0], 'insert')[1], { user_id: UID, start_day: '2026-12-24' });
  assert.ok(!op(f.calls[0], 'upsert'));
});

test('endSick: update({end_day})로 끝낸다 — merge upsert 금지(열 권한은 end_day update뿐)', async () => {
  const f = use(() => ({ data: [{ start_day: '2026-12-22' }], error: null }));
  await PUSync.endSick('2026-12-24', '2026-12-22');
  const q = f.calls[0];
  assert.equal(q.table, 'sick_leaves');
  assert.deepEqual(op(q, 'update')[1], { end_day: '2026-12-24' });
  assert.ok(!op(q, 'upsert') && !op(q, 'insert'));
  const eqs = q.ops.filter(o => o[0] === 'eq').map(o => o.slice(1));
  assert.deepEqual(eqs, [['user_id', UID], ['start_day', '2026-12-22']]);
});

test('endSick: 시작일을 안 주면 그날 진행 중인 것(시작 ≤ 그날, 끝 없음 또는 그날 이후)만 고친다', async () => {
  const f = use(() => ({ data: [{ start_day: '2026-12-22' }], error: null }));
  await PUSync.endSick('2026-12-24');
  const q = f.calls[0];
  assert.deepEqual(op(q, 'lte').slice(1), ['start_day', '2026-12-24']);
  assert.deepEqual(op(q, 'or').slice(1), ['end_day.is.null,end_day.gte.2026-12-24']);
});

test('endSick: 고친 행이 없으면 오류를 던진다(끝낸 것으로 화면에 남기지 않게)', async () => {
  use(() => ({ data: [], error: null }));
  await assert.rejects(PUSync.endSick('2026-12-24', '2026-12-22'));
});

test('pushLeave: 서버가 거부하면(지난 날짜·한 달 2장) false, 연결 오류는 던짐, 성공은 true', async () => {
  let f = use(() => ({ data: null, error: null }));
  assert.equal(await PUSync.pushLeave('2026-12-24'), true);
  assert.deepEqual(op(f.calls[0], 'upsert').slice(1), [{ user_id: UID, start_day: '2026-12-24' }, { onConflict: 'user_id,start_day', ignoreDuplicates: true }]);
  use(() => ({ data: null, error: { code: '22023', message: '휴가권은 오늘만 쓸 수 있습니다' } }));
  assert.equal(await PUSync.pushLeave('2026-12-20'), false);
  use(() => ({ data: null, error: { code: '', message: 'Failed to fetch' } }));
  await assert.rejects(PUSync.pushLeave('2026-12-24'));
});

test('leaderboard: rpc를 POST로 부르고 새 반환형을 그대로 돌려준다', async () => {
  const row = { uid: 'x', nickname: 'a', rank_label: '상병', hobong: 3, badge: '은', xp: 40, reached_at: null, is_me: true };
  const f = use(() => ({ data: [row], error: null }));
  assert.deepEqual(await PUSync.leaderboard('2026-12-21'), [row]);
  assert.deepEqual(f.calls[0].args, { week_start: '2026-12-21' });
  assert.ok(!(f.calls[0].opts && f.calls[0].opts.get));
});

test('mileageBoard: rpc mileage_board를 POST로 {unit}만 보내 부르고 행을 그대로 돌려준다, 오류(함수 없음 PGRST202 포함)는 던진다', async () => {
  const row = { uid: 'x', nickname: 'a', rank_label: '상병', hobong: 3, total: 43, is_me: true };
  const f = use(() => ({ data: [row], error: null }));
  assert.deepEqual(await PUSync.mileageBoard('week'), [row]);
  assert.equal(f.calls[0].rpc, 'mileage_board');
  assert.deepEqual(f.calls[0].args, { unit: 'week' });
  assert.ok(!(f.calls[0].opts && f.calls[0].opts.get));
  use(() => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }));
  await assert.rejects(PUSync.mileageBoard('month'), e => e.code === 'PGRST202');
});

/* 기록 지우기(2026-12-27): 행을 지우지 않고 「훈련 0개」로 고친다 */
test('eraseSet: 지우기(delete)가 아니라 update로 열 권한 안의 열만 0개 훈련으로 고치고, 내 행(id·user_id)만 집어 되받는다', async () => {
  const f = use(() => ({ data: [{ id: 'a', n: 0, mode: 'train' }], error: null }));
  assert.equal(await PUSync.eraseSet('a'), true);
  const q = f.calls[0];
  assert.equal(q.table, 'sets'); assert.ok(!op(q, 'delete'), '행을 지우지 않는다(다른 휴대폰이 되살린다)');
  assert.deepEqual(op(q, 'update')[1], { n: 0, mode: 'train', challenge: false, challenge_ok: false, target: null });
  const allowed = ['n', 'mode', 'up', 'down', 'challenge', 'challenge_ok', 'target']; // 열 권한 update(...)
  Object.keys(op(q, 'update')[1]).forEach(k => assert.ok(allowed.includes(k), k));
  assert.deepEqual(q.ops.filter(o => o[0] === 'eq').map(o => o.slice(1)), [['id', 'a'], ['user_id', UID]]);
  assert.ok(op(q, 'select'), '고쳐진 행을 되받는다');
});

test('eraseSet: 고쳐진 행이 0개(없는 id·다른 사람 행)이거나 값이 다르면 false, 서버 거부(닫힌 주)는 false, 연결 오류·로그인 만료는 던진다', async () => {
  use(() => ({ data: [], error: null })); assert.equal(await PUSync.eraseSet('a'), false);
  use(() => ({ data: null, error: null })); assert.equal(await PUSync.eraseSet('a'), false);
  use(() => ({ data: [{ id: 'a', n: 7, mode: 'test' }], error: null })); assert.equal(await PUSync.eraseSet('a'), false);
  use(() => ({ data: [{ id: 'a', n: 0, mode: 'train' }, { id: 'b', n: 0, mode: 'train' }], error: null })); assert.equal(await PUSync.eraseSet('a'), false);
  use(() => ({ data: null, error: { code: '42501', message: '닫힌 주의 기록은 고칠 수 없습니다' } })); assert.equal(await PUSync.eraseSet('a'), false);
  use(() => ({ data: null, error: { code: '', message: 'Failed to fetch' } })); await assert.rejects(PUSync.eraseSet('a'));
  use(() => ({ data: null, error: { code: 'PGRST301', message: 'JWT expired' } })); await assert.rejects(PUSync.eraseSet('a'));
  PUSync._testSetClient(fake().client, null); await assert.rejects(PUSync.eraseSet('a'), '로그인 전에는 보내지 않는다');
});

test('eraseSet: 응답이 오지 않으면 12초 뒤 포기한다 — 그동안 새 기록 올리기가 끝없이 막히지 않게(검토 P2-4)', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  use(() => new Promise(() => {}));
  const p = assert.rejects(PUSync.eraseSet('a'), /응답 없음/);
  await Promise.resolve(); t.mock.timers.tick(12000); await p;
});
