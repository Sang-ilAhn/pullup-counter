// 기록 지우기 DB 통합 시험(2026-12-27): PGlite(진짜 Postgres)에 schema.sql → rule-v2.sql → rescore-hooks.sql을 적용하고,
// sync.js eraseSet이 보내는 것과 같은 SQL(PostgREST update … eq id · eq user_id … returning)을 authenticated 역할·JWT sub로 실행해 본다.
// 서버 변경은 없다 — 이미 있는 열 권한 update(n, mode, up, down, challenge, challenge_ok, target)·sets_guard(닫힌 주)·RLS(own_sets)가
// 「훈련 0개로 고치기」를 받아들이는지, 닫힌 주·다른 사람 행은 막는지, 재계산 트리거가 도는지, 다시 올리기(ignoreDuplicates)가 지운 행을 되살리지 않는지 본다.
// 개발 의존(PGlite)이 없으면 건너뛴다 — `npm ci` 뒤 `node --test`(인자 없이)로 함께 돈다
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let PGlite = null;
try { PGlite = (await import('@electric-sql/pglite')).PGlite; } catch (_) { PGlite = null; }
const skip = PGlite ? false : '개발 의존이 없음 — `npm ci` 뒤 다시 실행';
const sqlFile = f => fs.readFileSync(path.join(ROOT, 'supabase', f), 'utf8');
const hooksSql = () => sqlFile('migrations/2026-12-23-rescore-hooks.sql').replace(/^create extension if not exists (pg_net|pg_cron);$/gm, '-- (시험) $&');
const STUBS = `
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
create schema vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
create schema net;
create table net.calls (id bigserial primary key, url text, body jsonb, headers jsonb, timeout_ms int);
create function net.http_post(url text, body jsonb default '{}'::jsonb, params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb, timeout_milliseconds int default 5000) returns bigint
  language sql as 'insert into net.calls (url, body, headers, timeout_ms) values ($1, $2, $4, $5) returning id';
create schema cron;
create table cron.job (jobid bigserial primary key, jobname text, schedule text, command text);
create function cron.schedule(job_name text, schedule text, command text) returns bigint
  language sql as 'insert into cron.job (jobname, schedule, command) values ($1, $2, $3) returning jobid';
create function cron.unschedule(job_id bigint) returns boolean
  language sql as 'delete from cron.job where jobid = $1 returning true';
`;
const ME = '11111111-1111-4111-8111-111111111111', YOU = '22222222-2222-4222-8222-222222222222';
const S = { open: 'aaaaaaaa-0000-4000-8000-000000000001', chal: 'aaaaaaaa-0000-4000-8000-000000000002', closed: 'aaaaaaaa-0000-4000-8000-000000000003', yours: 'aaaaaaaa-0000-4000-8000-000000000004' };
// sync.js eraseSet과 같은 값·같은 조건
const ERASE = `update public.sets set n = 0, mode = 'train', challenge = false, challenge_ok = false, target = null where id = $1 and user_id = $2 returning id, n, mode`;

describe('기록 지우기 — sets_guard·열 권한·RLS(PGlite)', { skip }, () => {
  let db;
  const q = async (text, params) => (await db.query(text, params)).rows;
  const as = async (uid, fn) => {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid]);
    await db.exec('set role authenticated');
    try { return await fn(); } finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claim.sub', '', false)`); }
  };
  const get = async id => (await q('select n, mode, challenge, challenge_ok, target, up::float as up, down::float as down from public.sets where id = $1', [id]))[0];
  const calls = async () => Number((await q('select count(*)::int as c from net.calls'))[0].c);

  before(async () => {
    db = await PGlite.create();
    await db.exec(STUBS);
    await db.exec(sqlFile('schema.sql'));
    await db.exec(sqlFile('migrations/2026-12-23-rule-v2.sql'));
    await db.exec(hooksSql());
    await db.exec(`insert into vault.decrypted_secrets values ('rescore_url', 'http://local/rescore'), ('rescore_secret', 's')`);
    await db.exec(`insert into auth.users values ('${ME}'), ('${YOU}'); insert into public.profiles (id, nickname) values ('${ME}', '나'), ('${YOU}', '너')`);
    // 운영자 역할로 넣는다(트리거의 클라이언트 검사를 받지 않음): 열린 주 측정 2개(하나는 박자 도전)·닫힌 주 1개·다른 사람 1개
    await db.query(`insert into public.sets (id, user_id, at, mode, n, up, down, challenge, challenge_ok, target, xp) values
      ($1, $5, now() - interval '1 hour', 'test', 12, 1.5, 1.5, false, false, null, 9),
      ($2, $5, now() - interval '2 hours', 'test', 9, 1.5, 2, true, true, 9, 15),
      ($3, $5, now() - interval '15 days', 'test', 10, 1.5, 1.5, false, false, null, 5),
      ($4, $6, now() - interval '1 hour', 'test', 7, 1.5, 1.5, false, false, null, 5)`, [S.open, S.chal, S.closed, S.yours, ME, YOU]);
  });
  after(async () => { if (db) await db.close(); });

  test('열린 주 내 기록: 훈련 0개로 고쳐지고 고친 행 1개를 돌려주며, 박자는 그대로 · 재계산 트리거가 한 번 돈다', async () => {
    const c0 = await calls();
    const rows = await as(ME, () => q(ERASE, [S.open, ME]));
    assert.deepEqual(rows, [{ id: S.open, n: 0, mode: 'train' }]);
    assert.deepEqual(await get(S.open), { n: 0, mode: 'train', challenge: false, challenge_ok: false, target: null, up: 1.5, down: 1.5 });
    assert.equal(await calls(), c0 + 1, '고치기는 rescore를 부른다(xp만 바뀐 것이 아니므로)');
    assert.deepEqual(await as(ME, () => q(ERASE, [S.chal, ME])), [{ id: S.chal, n: 0, mode: 'train' }]); // 도전 표시도 함께 지운다(열 권한 안)
    assert.deepEqual(await get(S.chal), { n: 0, mode: 'train', challenge: false, challenge_ok: false, target: null, up: 1.5, down: 2 });
  });

  test('닫힌 주 기록은 서버가 거부한다(42501) — 값은 그대로', async () => {
    await assert.rejects(as(ME, () => q(ERASE, [S.closed, ME])), e => e.code === '42501' && /닫힌 주의 기록은 고칠 수 없습니다/.test(e.message));
    assert.equal((await get(S.closed)).n, 10);
  });

  test('다른 사람 행은 0행(RLS·user_id 조건) — eraseSet은 이것을 실패로 본다', async () => {
    assert.deepEqual(await as(ME, () => q(ERASE, [S.yours, ME])), []);
    assert.deepEqual(await as(ME, () => q(`update public.sets set n = 0, mode = 'train' where id = $1 returning id`, [S.yours])), [], 'user_id 조건이 없어도 RLS가 막는다');
    assert.equal((await get(S.yours)).n, 7);
    assert.deepEqual(await as(ME, () => q(ERASE, ['aaaaaaaa-0000-4000-8000-0000000000ff', ME])), [], '없는 id');
  });

  test('클라이언트는 xp를 고칠 수 없고 행을 지우지 않는다(지움 표시는 update뿐)', async () => {
    await assert.rejects(as(ME, () => q(`update public.sets set xp = 0 where id = $1`, [S.open])), /permission denied/);
    assert.equal(Number((await q('select count(*)::int as c from public.sets'))[0].c), 4);
  });

  test('지우기 전 기록을 가진 휴대폰이 다시 올려도(upsert ignoreDuplicates = on conflict do nothing) 지운 행은 되살아나지 않는다', async () => {
    await as(ME, () => q(`insert into public.sets (id, user_id, at, mode, n, up, down, challenge, challenge_ok, target)
      select id, user_id, at, 'test', 12, up, down, false, false, null from public.sets where id = $1 on conflict (id) do nothing`, [S.open]));
    assert.deepEqual([(await get(S.open)).n, (await get(S.open)).mode], [0, 'train']);
  });
});
