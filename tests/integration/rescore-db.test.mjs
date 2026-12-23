// rescore DB 통합 시험: PGlite(진짜 Postgres)에 schema.sql·rule-v2.sql·rescore-hooks.sql을 적용하고,
// index.ts 처리기를 실제 드라이버(npm postgres)로 끝까지 돌린다. 문장 단위 호출 트리거가 부르는 횟수도 센다.
// 개발 의존(PGlite·postgres·typescript)이 없으면 건너뛴다 — `npm ci` 뒤 `node --test`(인자 없이)로 함께 돈다.
// pg_net·pg_cron·Vault는 PGlite에 없으므로 같은 이름·인자의 대역(net.http_post는 호출을 표에 적기만 함)을 둔다.
//
// 이 시험이 생긴 까닭(2026-12-23 검토 C1): 가짜 DB 하네스로는 드라이버가 jsonb 인자를 한 번 더 감싸는 것을 못 잡아,
// 첫 재계산이 모두 `cannot call jsonb_to_recordset on a non-array`로 실패하는 결함이 통과했다.
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FN = path.join(ROOT, 'supabase/functions/rescore');
const PU = require(path.join(ROOT, 'game.js'));
const RC = require(path.join(FN, 'compute.js'));

let deps = null;
try {
  deps = {
    PGlite: (await import('@electric-sql/pglite')).PGlite,
    Sock: (await import('@electric-sql/pglite-socket')).PGLiteSocketServer,
    ts: require('typescript'),
    postgresUrl: import.meta.resolve('postgres')
  };
} catch (_) { deps = null; }
const skip = deps ? false : '개발 의존이 없음 — `npm ci` 뒤 다시 실행';

const SECRET = 'rescore-test-secret-0123456789';
const U1 = '11111111-1111-4111-8111-111111111111', U2 = '22222222-2222-4222-8222-222222222222';
const U3 = '33333333-3333-4333-8333-333333333333', U4 = '44444444-4444-4444-8444-444444444444';
const sqlFile = f => fs.readFileSync(path.join(ROOT, 'supabase', f), 'utf8');
// PGlite에 없는 확장: create extension 줄만 빼고 같은 이름의 대역을 먼저 만든다
const hooksSql = () => sqlFile('migrations/2026-12-23-rescore-hooks.sql').replace(/^create extension if not exists (pg_net|pg_cron);$/gm, '-- (시험) $&');
const STUBS = `
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as 'select null::uuid';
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

// index.ts를 node에서 읽을 수 있게: 형 주석을 지우고(typescript), npm: 지정자를 설치된 postgres로 바꿔 임시 폴더에 둔다.
// type: 'module'이면 Deno처럼 game.js가 globalThis.PU를 만들고, 'commonjs'이면 default로 받는 길을 탄다.
function buildFunction(type) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rescore-fn-'));
  const src = fs.readFileSync(path.join(FN, 'index.ts'), 'utf8');
  if (!src.includes("'npm:postgres@3.4.5'")) throw new Error('index.ts의 postgres 지정자가 바뀜 — 시험도 고칠 것');
  const out = deps.ts.transpileModule(src, { compilerOptions: { module: deps.ts.ModuleKind.ESNext, target: deps.ts.ScriptTarget.ES2022 } }).outputText
    .replace("'npm:postgres@3.4.5'", JSON.stringify(deps.postgresUrl));
  fs.writeFileSync(path.join(dir, 'index.mjs'), out);
  fs.copyFileSync(path.join(FN, 'compute.js'), path.join(dir, 'compute.js'));
  fs.copyFileSync(path.join(ROOT, 'game.js'), path.join(dir, 'game.js')); // 배포와 같이 루트 game.js 그대로
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ type }));
  return dir;
}
async function loadHandler(dir, env) {
  delete globalThis.PU; delete globalThis.PURescore;
  let handler = null;
  globalThis.Deno = { env: { get: k => env[k] }, serve: h => { handler = h; } };
  await import(pathToFileURL(path.join(dir, 'index.mjs')).href);
  if (!handler) throw new Error('Deno.serve가 불리지 않음');
  return async (body, secret = SECRET) => {
    const headers = { 'content-type': 'application/json' };
    if (secret != null) headers['x-rescore-secret'] = secret;
    const res = await handler(new Request('http://local/rescore', { method: 'POST', headers, body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
}

// 오늘(KST) 전의 평일 두 날(보급 추첨 대상)
const today = PU.dayKey(Date.now());
const pastWeekdays = (() => { const out = []; let d = PU.addDays(today, -1); while (out.length < 2) { if (!PU.isWeekend(d)) out.unshift(d); d = PU.addDays(d, -1); } return out; })();
let seq = 0;
const sid = () => `aaaaaaaa-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
const iso = (d, hh, mm) => new Date(PU.kts(d, hh, mm)).toISOString();

describe('rescore DB 통합(PGlite)', { skip }, () => {
  let db, server, env, call, tmpDirs = [];
  const q = async (text, params) => (await db.query(text, params)).rows;
  const calls = async () => Number((await q('select count(*)::int as c from net.calls'))[0].c);
  const insertSets = async rows => {
    // 한 문장으로 여러 행(첫 로그인 일괄 업로드와 같은 모양)
    const vals = rows.map((r, i) => `($${i * 7 + 1}::uuid, $${i * 7 + 2}::uuid, $${i * 7 + 3}::timestamptz, $${i * 7 + 4}, $${i * 7 + 5}::int, $${i * 7 + 6}::numeric, $${i * 7 + 7}::numeric)`).join(', ');
    await db.query(`insert into public.sets (id, user_id, at, mode, n, up, down) values ${vals}`, rows.flat());
  };

  before(async () => {
    db = await deps.PGlite.create();
    await db.exec(STUBS);
    await db.exec(sqlFile('schema.sql'));
    await db.exec(sqlFile('migrations/2026-12-23-rule-v2.sql'));
    await db.exec(sqlFile('migrations/2026-12-23-pb-mark.sql')); // 순위표 PB 표식(profiles.pb_at·leaderboard.pb_week)
    await db.exec(hooksSql());
    await db.exec(hooksSql()); // 다시 실행해도 안전해야 한다(트리거·일정 중복 없음)
    await db.exec(`insert into auth.users values ('${U1}'), ('${U2}'); insert into public.profiles (id, nickname) values ('${U1}', '일번');`);
    server = new deps.Sock({ db, port: 0, host: '127.0.0.1' });
    await server.start();
    env = { RESCORE_SECRET: SECRET, SUPABASE_DB_URL: `postgres://postgres:p%40ss-word@${server.getServerConn()}/postgres` };
    const dir = buildFunction('module'); tmpDirs.push(dir);
    call = await loadHandler(dir, env);
  });
  after(async () => {
    if (server) await server.stop();
    if (db) await db.close();
    tmpDirs.forEach(d => fs.rmSync(d, { recursive: true, force: true }));
    delete globalThis.Deno;
  });

  test('호출 SQL을 두 번 실행해도 트리거 6개(모두 문장 단위)·매일 일정 1개(15:10 UTC = 00:10 KST)', async () => {
    const tr = await q(`select trigger_name, event_object_table as t, action_orientation as o from information_schema.triggers
      where trigger_name like 'rescore_%' order by 1`);
    assert.deepEqual(tr.map(r => r.trigger_name), ['rescore_leaves_ins', 'rescore_sets_del', 'rescore_sets_ins', 'rescore_sets_upd', 'rescore_sick_ins', 'rescore_sick_upd']);
    assert.ok(tr.every(r => r.o === 'STATEMENT'));
    const jobs = await q(`select schedule, command from cron.job where jobname = 'rescore-daily'`);
    assert.deepEqual(jobs, [{ schedule: '10 15 * * *', command: 'select public.rescore_daily()' }]);
  });

  test('Vault가 비어 있으면 기록 저장은 그대로 성공하고 호출은 0(경고만)', async () => {
    await insertSets([[sid(), U1, iso(pastWeekdays[0], 7, 0), 'test', 12, 1.5, 1.5]]);
    assert.equal(await calls(), 0);
    assert.equal((await q(`select count(*)::int as c from public.sets`))[0].c, 1);
  });

  test('한 문장에 여러 행·두 사람 → 사람마다 한 번, {user_id}·비밀 헤더·Vault 주소로', async () => {
    await db.exec(`insert into vault.decrypted_secrets values ('rescore_url', 'https://example.test/functions/v1/rescore'), ('rescore_secret', '${SECRET}')`);
    await insertSets([
      [sid(), U1, iso(pastWeekdays[0], 7, 30), 'train', 8, 1.5, 1.5],
      [sid(), U1, iso(pastWeekdays[1], 7, 0), 'test', 12, 1.5, 1.5],
      [sid(), U1, iso(pastWeekdays[1], 7, 30), 'train', 8, 1.5, 1.5],
      [sid(), U1, iso(today, 0, 1), 'test', 12, 1.5, 1.5],
      [sid(), U2, iso(pastWeekdays[1], 8, 0), 'test', 9, 1.5, 3]
    ]);
    const c = await q('select url, body, headers, timeout_ms from net.calls order by id');
    assert.equal(c.length, 2);
    assert.deepEqual(c.map(r => r.body.user_id).sort(), [U1, U2]);
    c.forEach(r => {
      assert.equal(r.url, 'https://example.test/functions/v1/rescore');
      assert.equal(r.headers['x-rescore-secret'], SECRET);
      assert.equal(r.timeout_ms, 5000);
    });
  });

  test('재계산: 첫 호출이 xp·프로필을 쓰고(game.js와 같은 값), rescore가 쓴 xp 갱신은 트리거가 다시 부르지 않는다', async () => {
    const before = await calls();
    const r = await call({ user_id: U1 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.updatedSets > 0);
    assert.equal(r.body.updatedProfiles, 1);
    assert.equal(r.body.rule, PU.RULE_V2.version);
    assert.equal(r.body.game, RC.fingerprint(PU));
    assert.match(r.body.build, /^\d{4}-\d{2}-\d{2}/);
    assert.equal(await calls(), before, 'xp만 바뀐 갱신으로 다시 부르면 무한 반복');

    // DB에 쓰인 값 = 같은 기록·같은 보급 값으로 game.js를 직접 돌린 값
    const rows = await q(`select id::text as id, extract(epoch from at) * 1000 as at, mode, n, up::float8 as up, down::float8 as down, xp
      from public.sets where user_id = $1`, [U1]);
    const supply = Object.fromEntries((await q('select day::text as day, value from public.supply_draw')).map(x => [x.day, x.value]));
    pastWeekdays.forEach(d => assert.ok(d in supply, `${d} 보급이 뽑혔어야 함`));
    const hist = rows.map(x => ({ id: x.id, at: Math.round(Number(x.at)), n: x.n, up: x.up, down: x.down, mode: x.mode }));
    const sc = PU.scoreHistory(hist, { supplyOf: d => supply[d], holidays: new Set(), sick: [] });
    assert.deepEqual(Object.fromEntries(rows.map(x => [x.id, x.xp])), Object.fromEntries(sc.rows.map(x => [x.h.id, x.xp])));
    const [p] = await q('select hobong, badge, rank_label, unlocked from public.profiles where id = $1', [U1]);
    assert.deepEqual(p, { hobong: PU.hobongOf(sc, [], Date.now(), {}).hobong, badge: PU.badgeOf(sc, [], Date.now(), {}).label, rank_label: PU.statusOf(sc).label, unlocked: sc.unlocked });
  });

  test('같은 입력으로 다시 부르면 쓰기 0(바뀐 것이 없으면 아무것도 쓰지 않는다)', async () => {
    const r = await call({ user_id: U1 });
    assert.equal(r.status, 200);
    assert.equal(r.body.updatedSets, 0);
    assert.equal(r.body.updatedProfiles, 0);
  });

  test('트리거: xp만 고치면 부르지 않고, 다른 열을 고치거나 지우면 그 사람만 한 번', async () => {
    const [{ id }] = await q('select id::text as id from public.sets where user_id = $1 order by at limit 1', [U1]);
    let c0 = await calls();
    await db.query('update public.sets set xp = case when xp is null or xp >= 60 then 0 else xp + 1 end where id = $1', [id]); // 범위(0~60)를 넘지 않게 — 보급 +25를 뽑은 세트는 xp가 60일 수 있다
    assert.equal(await calls(), c0, 'xp만 바뀐 갱신');
    await db.query('update public.sets set n = n where id = $1', [id]);
    assert.equal(await calls(), c0, '값이 그대로인 갱신');
    await db.query('update public.sets set n = n + 1 where user_id = $1', [U1]); // 여러 행이어도 한 번
    assert.equal(await calls(), c0 + 1);
    await db.query('update public.sets set n = n - 1 where user_id = $1', [U1]); // 되돌림(이것도 한 번 부른다)
    const [{ id: gone }] = await q('select id::text as id from public.sets where user_id = $1 order by at desc limit 1', [U1]);
    c0 = await calls();
    await db.query('delete from public.sets where id = $1', [gone]);
    assert.equal(await calls(), c0 + 1);
    const last = (await q('select body from net.calls order by id desc limit 1'))[0].body;
    assert.deepEqual(last, { user_id: U1 });
  });

  test('새 세트의 xp는 null(계산 전)이고 null을 허용한다 — 0 XP로 보이지 않게(검토 I2)', async () => {
    await db.exec('begin');
    try {
      await db.query(`insert into public.sets (id, user_id, at, mode, n, up, down) values ('bbbbbbbb-0000-4000-8000-0000000000aa', $1, now() - interval '1 minute', 'train', 5, 1.5, 1.5)`, [U1]);
      const [{ xp }] = await q(`select xp from public.sets where id = 'bbbbbbbb-0000-4000-8000-0000000000aa'`);
      assert.equal(xp, null);
      await db.query(`update public.sets set xp = null where id = 'bbbbbbbb-0000-4000-8000-0000000000aa'`); // null로 되돌려도 제약에 걸리지 않는다
      await assert.rejects(db.query(`update public.sets set xp = 61 where id = 'bbbbbbbb-0000-4000-8000-0000000000aa'`), /sets_xp_range/);
    } finally { await db.exec('rollback'); }
  });

  test('호출 경로가 실패해도 클라이언트의 기록 저장은 성공한다(경고만)', async () => {
    await db.exec(`create or replace function public.rescore_call_users(uids uuid[]) returns int language plpgsql
      security definer set search_path = '' as $$ begin raise exception 'boom'; end $$`);
    try {
      const id = sid();
      await insertSets([[id, U1, iso(pastWeekdays[1], 9, 0), 'train', 3, 1.5, 1.5]]);
      await db.query('update public.sets set n = 4 where id = $1', [id]);
      assert.equal((await q('select n from public.sets where id = $1', [id]))[0].n, 4);
      await db.query('delete from public.sets where id = $1', [id]);
    } finally {
      await db.exec(hooksSql()); // 원래 함수로 되돌림
    }
  });

  test('트리거: 휴가권 넣기, 부상 휴가 넣기·끝내기는 부르고, 값이 같은 부상 휴가 갱신은 부르지 않는다', async () => {
    let c0 = await calls();
    await db.query('insert into public.leaves (user_id, start_day) values ($1, $2)', [U1, today]);
    assert.equal(await calls(), c0 + 1);
    c0 = await calls();
    await db.query('insert into public.sick_leaves (user_id, start_day) values ($1, $2)', [U2, today]);
    assert.equal(await calls(), c0 + 1);
    c0 = await calls();
    await db.query('update public.sick_leaves set end_day = end_day where user_id = $1', [U2]);
    assert.equal(await calls(), c0);
    await db.query('update public.sick_leaves set end_day = $2 where user_id = $1', [U2, today]);
    assert.equal(await calls(), c0 + 1);
  });

  test('자정 직전 「내일」 세트: supply_of를 부르지 않고(오류 없음) 보급 미정 incomplete로 계산', async () => {
    const tomorrow = PU.addDays(today, 1);
    await insertSets([[sid(), U1, iso(tomorrow, 0, 5), 'train', 7, 1.5, 1.5]]);
    const r = await call({ user_id: U1 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    if (!PU.isWeekend(tomorrow)) assert.equal(r.body.incomplete, 1);
    assert.equal((await q('select count(*)::int as c from public.supply_draw where day > $1::date', [today]))[0].c, 0);
  });

  test('보급: 안 뽑힌 지난 평일은 따로 뽑은 뒤 다시 계산하고, 그래도 비면 오류(아무것도 쓰지 않음)', async () => {
    // supply_from(2026-12-21) 전 평일 — supply_of가 그날 하나만 뽑는 경로
    const old = '2026-12-14';
    assert.equal(PU.isWeekend(old), false);
    await insertSets([[sid(), U2, iso(old, 12, 0), 'train', 6, 1.5, 1.5]]);
    const def = (await q(`select pg_get_functiondef('public.supply_of(date)'::regprocedure) as d`))[0].d;
    await db.exec(`create or replace function public.supply_of(d date) returns int language sql volatile security definer set search_path = '' as 'select null::int'`);
    const xpBefore = await q('select id::text, xp from public.sets where user_id = $1 order by id', [U2]);
    const bad = await call({ user_id: U2 });
    assert.equal(bad.status, 500);
    assert.match(bad.body.errors[0].error, new RegExp(`보급 값을 정하지 못한 날: ${old}`));
    assert.deepEqual(await q('select id::text, xp from public.sets where user_id = $1 order by id', [U2]), xpBefore);
    await db.exec(def); // 원래 supply_of로 되돌림
    const ok = await call({ user_id: U2 });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal((await q('select count(*)::int as c from public.supply_draw where day = $1::date', [old]))[0].c, 1);
    assert.equal(ok.body.updatedProfiles, 0); // U2는 프로필이 없다 — 프로필은 쓰지 않는다
  });

  test('전원 재계산 {all:true}: 프로필 있는 사람 + 세트만 있는 사람, 매일 일정 함수는 {all:true}를 부른다', async () => {
    const r = await call({ all: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.users, 2);
    const c0 = await calls();
    await db.query('select public.rescore_daily()');
    const [last] = await q('select body, timeout_ms from net.calls order by id desc limit 1');
    assert.equal(await calls(), c0 + 1);
    assert.deepEqual(last, { body: { all: true }, timeout_ms: 120000 });
  });

  test('비밀 헤더가 틀리면 401, DB 접속이 틀려도 비밀번호·주소는 응답에 없다', async () => {
    assert.equal((await call({ user_id: U1 }, 'wrong')).status, 401);
    assert.equal((await call({ user_id: U1 }, null)).status, 401);
    const saved = env.SUPABASE_DB_URL;
    env.SUPABASE_DB_URL = 'postgres://postgres:Sup3r-S3cret@127.0.0.1:1/postgres';
    const r = await call({ user_id: U1 });
    env.SUPABASE_DB_URL = saved;
    assert.equal(r.status, 500);
    const text = JSON.stringify(r.body);
    assert.ok(!text.includes('Sup3r-S3cret') && !text.includes('postgres://') && !text.includes(SECRET), text);
  });

  test('pb-mark SQL: 다시 실행해도 안전하고, leaderboard 반환열 끝에 pb_week, 클라이언트는 pb_at을 쓸 수 없다', async () => {
    await db.exec(sqlFile('migrations/2026-12-23-pb-mark.sql')); // 두 번째 실행
    const cols = await q(`select column_name from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'pb_at'`);
    assert.equal(cols.length, 1);
    const res = await db.query('select * from public.leaderboard($1::date)', [PU.weekStart(Date.now())]);
    assert.equal(res.fields[res.fields.length - 1].name, 'pb_week');
    assert.deepEqual(res.fields.map(f => f.name), ['uid', 'nickname', 'rank_label', 'hobong', 'badge', 'xp', 'reached_at', 'is_me', 'pb_week']);
    await db.exec('set role authenticated');
    try {
      await assert.rejects(db.query('update public.profiles set pb_at = now() where id = $1', [U1]), /permission denied/);
      await assert.rejects(db.query(`insert into public.profiles (id, nickname, pb_at) values ($1, 'x', now())`, [U2]), /permission denied/);
    } finally { await db.exec('reset role'); }
  });

  test('PB 표식: rescore가 pb_at(기준선 제외 마지막 PB)을 쓰고 pb_week는 그 주 안일 때만 true, pb_at 쓰기는 웹훅을 다시 부르지 않는다', async () => {
    await db.exec(`insert into auth.users values ('${U3}'); insert into public.profiles (id, nickname) values ('${U3}', '삼번');`);
    const wk = PU.weekStart(Date.now());
    // 이번 주: 기준선 12 → 같은 날 PB 13 (postgres 연결이라 시각 검사는 건너뜀)
    const t0 = iso(today, 0, 1), t1 = iso(today, 0, 2);
    await insertSets([[sid(), U3, t0, 'test', 12, 1.5, 1.5], [sid(), U3, t1, 'test', 13, 1.5, 1.5]]);
    const before = await calls();
    const r = await call({ user_id: U3 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await calls(), before, 'xp·pb_at 쓰기가 웹훅을 다시 부르면 무한 반복');
    const [p] = await q('select extract(epoch from pb_at) * 1000 as ms from public.profiles where id = $1', [U3]);
    assert.equal(Math.round(Number(p.ms)), Date.parse(t1)); // 기준선(t0)이 아니라 PB 세트(t1)
    const lb = await q('select uid::text as uid, pb_week from public.leaderboard($1::date) order by uid', [wk]);
    assert.equal(lb.find(x => x.uid === U3).pb_week, true);
    assert.equal(lb.find(x => x.uid === U1).pb_week, false); // U1은 기준선 뒤 같은 개수뿐 → pb_at 없음
    // 같은 입력으로 다시 부르면 프로필 쓰기 0
    const again = await call({ user_id: U3 });
    assert.equal(again.body.updatedProfiles, 0); assert.equal(again.body.updatedSets, 0);
    // 지난 주를 보면(열린 주) 마지막 PB가 이번 주라 false
    const prev = await q('select pb_week from public.leaderboard($1::date) where uid = $2', [PU.addDays(wk, -7), U3]);
    assert.ok(prev.length === 0 || prev[0].pb_week === false);
    // 마지막 PB가 낡은 날짜가 되면(이번 주 밖) false
    await db.query(`update public.profiles set pb_at = now() - interval '30 days' where id = $1`, [U3]);
    const old = await q('select pb_week from public.leaderboard($1::date) where uid = $2', [wk, U3]);
    assert.equal(old[0].pb_week, false);
    await call({ user_id: U3 }); // rescore가 다시 제자리로(바뀐 것만 쓰기)
    const [back] = await q('select extract(epoch from pb_at) * 1000 as ms from public.profiles where id = $1', [U3]);
    assert.equal(Math.round(Number(back.ms)), Date.parse(t1));
  });

  test('닫힌 주 스냅샷은 pb_week를 false로 준다(과거 주의 PB 표식은 보이지 않음)', async () => {
    await db.exec(`insert into auth.users values ('${U4}'); insert into public.profiles (id, nickname) values ('${U4}', '사번');`);
    await insertSets([[sid(), U4, iso('2026-12-07', 12, 0), 'test', 12, 1.5, 1.5], [sid(), U4, iso('2026-12-08', 12, 0), 'test', 13, 1.5, 1.5]]);
    const r = await call({ user_id: U4 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const [p] = await q('select pb_at is not null as has from public.profiles where id = $1', [U4]);
    assert.equal(p.has, true);
    const lb = await q('select uid::text as uid, pb_week from public.leaderboard($1::date)', ['2026-12-07']);
    assert.ok(lb.some(x => x.uid === U4));
    assert.ok(lb.every(x => x.pb_week === false));
  });

  test('CommonJS로 읽혀도(game.js가 전역 대신 default) 같은 결과', async () => {
    const dir = buildFunction('commonjs'); tmpDirs.push(dir);
    const callCjs = await loadHandler(dir, env);
    const r = await callCjs({ user_id: U1 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.updatedSets, 0);
    assert.equal(r.body.game, RC.fingerprint(PU));
  });
});

test('형 검사: index.ts(strict, Deno·npm:postgres 선언 대역)에 오류가 없다', { skip }, () => {
  const ts = deps.ts, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rescore-tc-'));
  try {
    for (const f of ['index.ts', 'compute.js']) fs.copyFileSync(path.join(FN, f), path.join(dir, f));
    fs.copyFileSync(path.join(ROOT, 'game.js'), path.join(dir, 'game.js'));
    fs.writeFileSync(path.join(dir, 'deno.d.ts'), [
      'declare namespace Deno { const env: { get(k: string): string | undefined }; function serve(h: (req: Request) => Response | Promise<Response>): unknown; }',
      "declare module 'npm:postgres@3.4.5' { import p from 'postgres'; export default p; }"].join('\n'));
    const program = ts.createProgram([path.join(dir, 'deno.d.ts'), path.join(dir, 'index.ts')], {
      strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
      allowJs: true, checkJs: false, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'], skipLibCheck: true, types: [],
      baseUrl: dir, paths: { postgres: [path.join(ROOT, 'node_modules/postgres/types/index.d.ts')] }
    });
    const diags = ts.getPreEmitDiagnostics(program).map(d => {
      const where = d.file ? `${path.basename(d.file.fileName)}(${d.file.getLineAndCharacterOfPosition(d.start).line + 1})` : '';
      return `${where} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`;
    });
    assert.deepEqual(diags, []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
