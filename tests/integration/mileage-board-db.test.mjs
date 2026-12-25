// mileage_board DB 통합 시험: PGlite(진짜 Postgres)에 schema.sql → rule-v2.sql → pb-mark.sql → mileage-board.sql을 적용하고
// 실제 SQL로 기간 경계(KST 월요일 0시·달 1일 0시)·미래 세트·0개 세트·나 0개·unit 거부·권한·auth.uid() null·재실행·기존 leaderboard 불변을 본다.
// 개발 의존(PGlite)이 없으면 건너뛴다 — `npm ci` 뒤 `node --test`(인자 없이)로 함께 돈다.
// auth.uid()는 Supabase 정의와 같이 request.jwt.claim.sub 설정을 읽는 대역이다(rescore-db 시험의 대역은 늘 null이라 나를 못 만든다).
import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PU = require(path.join(ROOT, 'game.js'));

let PGlite = null;
try { PGlite = (await import('@electric-sql/pglite')).PGlite; } catch (_) { PGlite = null; }
const skip = PGlite ? false : '개발 의존이 없음 — `npm ci` 뒤 다시 실행';

const sqlFile = f => fs.readFileSync(path.join(ROOT, 'supabase', f), 'utf8');
const MILE = 'migrations/2026-12-25-mileage-board.sql';
const STUBS = `
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
`;
const id = n => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;
const U = { a: id(1), b: id(2), c: id(3), me0: id(4), t1: id(5), t2: id(6), np: id(7) }; // np = 프로필 없는 사람
let seq = 0;
const sid = () => `aaaaaaaa-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

describe('mileage_board DB 통합(PGlite)', { skip }, () => {
  let db, now, wk0, mo0, sets = [], lbBefore, lbDefBefore;
  const q = async (text, params) => (await db.query(text, params)).rows;
  // 사용자로 부르기: authenticated 역할 + JWT sub(=auth.uid()). 끝나면 되돌린다
  const as = async (uid, fn, role = 'authenticated') => {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid || '']);
    await db.exec(`set role ${role}`);
    try { return await fn(); } finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claim.sub', '', false)`); }
  };
  const board = (uid, unit) => as(uid, () => q('select uid::text as uid, nickname, rank_label, hobong, total, is_me from public.mileage_board($1)', [unit]));
  const expected = (unit, uid) => sets.filter(s => s.uid === uid && s.n > 0 && s.at >= (unit === 'week' ? wk0 : mo0) && s.at <= now).reduce((a, s) => a + s.n, 0);
  const put = async (uid, at, n, mode = 'train') => {
    sets.push({ uid, at, n });
    await db.query('insert into public.sets (id, user_id, at, mode, n, up, down) values ($1, $2, $3, $4, $5, 1.5, 1.5)', [sid(), uid, new Date(at).toISOString(), mode, n]);
  };

  before(async () => {
    db = await PGlite.create();
    await db.exec(STUBS);
    await db.exec(sqlFile('schema.sql'));
    await db.exec(sqlFile('migrations/2026-12-23-rule-v2.sql'));
    await db.exec(sqlFile('migrations/2026-12-23-pb-mark.sql'));
    await db.exec(`insert into auth.users values ${Object.values(U).map(u => `('${u}')`).join(', ')}`);
    await db.exec(`insert into public.profiles (id, nickname, rank_label, hobong) values
      ('${U.a}', '가', '일병', 2), ('${U.b}', '나', '상병', 3), ('${U.c}', '다', null, null), ('${U.me0}', '라', '이병', 1),
      ('${U.t1}', '마', '이병', 1), ('${U.t2}', '바', '이병', 1)`);
    now = Date.now();
    wk0 = PU.kts(PU.weekStart(now), 0, 0);                    // 이번 주 월요일 00:00 KST
    mo0 = PU.kts(PU.dayKey(now).slice(0, 8) + '01', 0, 0);   // 이번 달 1일 00:00 KST
    const recent = Math.max(now - 1000, wk0, mo0);            // 이번 주이자 이번 달인 지난 시각
    await put(U.a, wk0, 5, 'test');          // 월요일 0시 정각 → 이번 주
    await put(U.a, wk0 - 1, 7);              // 그 1ms 전(일요일 23:59:59.999) → 이번 주 아님
    await put(U.b, mo0, 11, 'test');         // 1일 0시 정각 → 이번 달
    await put(U.b, mo0 - 1, 13);             // 그 1ms 전(지난달 말일) → 이번 달 아님
    await put(U.c, recent, 0, 'test');       // 0개 세트만 → 기록 없음
    await put(U.c, now + 10 * 60000, 50);    // 미래 세트 → 빠짐
    await put(U.t1, recent, 9);              // 동점 두 사람(별명 순)
    await put(U.t2, recent, 9, 'test');
    await put(U.np, recent, 30);             // 프로필이 없으면 순위에 없다
    // 기존 leaderboard 결과와 정의(마일리지 SQL 적용 전)
    lbBefore = await as(U.a, () => q('select * from public.leaderboard($1::date)', [PU.weekStart(now)]));
    lbDefBefore = (await q(`select pg_get_functiondef('public.leaderboard(date)'::regprocedure) as d`))[0].d;
    await db.exec(sqlFile(MILE));
    await db.exec(sqlFile(MILE)); // 다시 실행해도 안전
  });
  after(async () => { if (db) await db.close(); });

  test('경계: 월요일 0시 정각은 이번 주, 1ms 전은 아님 · 1일 0시 정각은 이번 달, 1ms 전은 아님', async () => {
    const w = await board(U.a, 'week'), m = await board(U.b, 'month');
    assert.equal(Number(w.find(r => r.uid === U.a).total), 5);
    assert.equal(Number(m.find(r => r.uid === U.b).total), 11);
    for (const unit of ['week', 'month']) {
      const rows = await board(U.a, unit);
      for (const r of rows) assert.equal(Number(r.total), expected(unit, r.uid), `${unit} ${r.nickname}`);
    }
  });

  test('미래 세트·0개 세트는 빼고, 0개 세트뿐인 사람은 보이지 않는다(내가 아니면)', async () => {
    for (const unit of ['week', 'month']) {
      const rows = await board(U.a, unit);
      assert.ok(!rows.some(r => r.uid === U.c), unit);
      assert.ok(!rows.some(r => r.uid === U.np), `${unit} 프로필 없는 사람`);
    }
    const self = await board(U.c, 'week'); // 나는 0이어도 보인다 — 미래 50개는 들지 않는다
    assert.deepEqual(self.filter(r => r.uid === U.c).map(r => [Number(r.total), r.is_me]), [[0, true]]);
  });

  test('나는 0개여도 한 줄(is_me), 정렬은 total desc → 별명 → uid, 반환열은 합계 하나뿐', async () => {
    const res = await as(U.me0, () => db.query('select * from public.mileage_board($1)', ['week']));
    assert.deepEqual(res.fields.map(f => f.name), ['uid', 'nickname', 'rank_label', 'hobong', 'total', 'is_me']);
    const rows = res.rows;
    assert.deepEqual(rows.filter(r => r.is_me).map(r => [r.uid, Number(r.total)]), [[U.me0, 0]]);
    assert.equal(rows.filter(r => r.is_me).length, 1);
    const key = rows.map(r => [-Number(r.total), r.nickname, r.uid]);
    const sorted = key.slice().sort((x, y) => x[0] - y[0] || (x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0) || (x[2] < y[2] ? -1 : 1));
    assert.deepEqual(key, sorted);
    const ties = rows.filter(r => [U.t1, U.t2].includes(r.uid)).map(r => r.nickname);
    assert.deepEqual(ties, ['마', '바']);
    assert.equal(rows[rows.length - 1].uid, U.me0);
    const other = await board(U.a, 'week');
    assert.ok(!other.some(r => r.uid === U.me0), '남의 0개 줄은 없다');
    assert.ok(other.every(r => r.is_me === (r.uid === U.a)));
  });

  test('unit은 week·month만 — day·대문자·빈 값·null은 예외(22023)', async () => {
    for (const bad of ['day', 'DAY', 'Week', 'year', '', null]) {
      await assert.rejects(as(U.a, () => db.query('select * from public.mileage_board($1)', [bad])),
        e => e.code === '22023' && /mileage_board/.test(e.message), String(bad));
    }
  });

  test('권한: anon·public은 실행할 수 없고 authenticated만', async () => {
    await assert.rejects(as(U.a, () => db.query(`select * from public.mileage_board('week')`), 'anon'), /permission denied for function mileage_board/);
    const priv = await q(`select r.rolname, has_function_privilege(r.rolname, 'public.mileage_board(text)', 'execute') as ok
      from (values ('anon'), ('authenticated')) r(rolname) order by 1`);
    assert.deepEqual(priv.map(r => [r.rolname, r.ok]), [['anon', false], ['authenticated', true]]);
    const [{ acl }] = await q(`select proacl::text as acl from pg_proc where oid = 'public.mileage_board(text)'::regprocedure`);
    assert.doesNotMatch(acl, /(^|[{,])=X/); // PUBLIC(이름 없는 항목)에 실행 권한이 없다
  });

  test('auth.uid()가 null이면 아무 줄도 돌려주지 않는다', async () => {
    assert.deepEqual(await board(null, 'week'), []);
    assert.deepEqual(await board(null, 'month'), []);
    assert.deepEqual(await q(`select * from public.mileage_board('week')`), []); // SQL Editor(postgres)도 null
    await assert.rejects(board(null, 'day'), e => e.code === '22023'); // unit 검사가 먼저
  });

  test('함수 속성: stable·security definer·search_path 빈 값, 하나뿐(재실행 뒤에도), 읽기 전용', async () => {
    const fns = await q(`select provolatile, prosecdef, proconfig from pg_proc where proname = 'mileage_board' and pronamespace = 'public'::regnamespace`);
    assert.equal(fns.length, 1);
    assert.equal(fns[0].provolatile, 's');
    assert.equal(fns[0].prosecdef, true);
    assert.deepEqual(fns[0].proconfig, ['search_path=""']);
    const src = sqlFile(MILE);
    assert.match(src, /^begin;\r?$/m); assert.match(src, /^commit;\r?$/m); // 체크아웃이 CRLF여도
    assert.match(src, /drop function if exists public\.mileage_board\(text\);/);
    const body = src.slice(src.indexOf('as $$'), src.lastIndexOf('$$;'));
    assert.doesNotMatch(body, /\b(insert|update|delete|truncate|perform)\b/i);
  });

  test('기존 leaderboard는 정의·결과 모두 그대로', async () => {
    const after = await as(U.a, () => q('select * from public.leaderboard($1::date)', [PU.weekStart(now)]));
    assert.deepEqual(after, lbBefore);
    const def = (await q(`select pg_get_functiondef('public.leaderboard(date)'::regprocedure) as d`))[0].d;
    assert.equal(def, lbDefBefore);
  });
});
