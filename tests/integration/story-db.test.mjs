// 이야기·회차 댓글 DB 통합 시험(2026-12-29): PGlite(진짜 Postgres)에 schema.sql → migrations/2026-12-29-story.sql을 적용하고
// authenticated 역할·JWT sub로 함수를 불러 본다. 표 직접 조회 금지, 로그인 필수, 열린 화만, 댓글 길이·속도 제한, 남의 댓글 못 지움을 본다.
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
const STUBS = `
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
`;
const ME = '11111111-1111-4111-8111-111111111111', YOU = '22222222-2222-4222-8222-222222222222';

describe('이야기·회차 댓글 — 권한·열린 화·제한(PGlite)', { skip }, () => {
  let db;
  const q = async (text, params) => (await db.query(text, params)).rows;
  const as = async (uid, fn, role = 'authenticated') => {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid || '']);
    await db.exec(`set role ${role}`);
    try { return await fn(); } finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claim.sub', '', false)`); }
  };
  const rejects = async (p, re) => { await assert.rejects(p, e => re.test(String(e.message || e))); };

  before(async () => {
    db = await PGlite.create();
    await db.exec(STUBS);
    await db.exec(sqlFile('schema.sql'));
    await db.exec(sqlFile('migrations/2026-12-29-story.sql'));
    await db.exec(sqlFile('migrations/2026-12-29-story.sql')); // 다시 실행해도 안전
    await db.exec(sqlFile('migrations/2026-12-29-story-reactions.sql'));
    await db.exec(sqlFile('migrations/2026-12-29-story-reactions.sql'));
    await db.query('insert into auth.users (id) values ($1), ($2)', [ME, YOU]);
    await db.query(`insert into public.profiles (id, nickname) values ($1, '철봉어린이')`, [ME]);
    await db.query(`insert into public.story_episodes (id, season, ep, title, body, published) values
      ('s1-00', 1, 0, '예시 제목 가', '본문 0', true), ('s1-01', 1, 1, '예시 제목 나', '본문 1', true), ('s1-02', 1, 2, '예시 제목 다', '본문 2', false)`);
    await db.query(`update public.story_episodes set author_note = '작가의 말 0' where id = 's1-00'`);
    await db.query(`insert into public.story_series (season, title, author, author_bio) values (1, '철봉부대', '가명작가', '소개')`);
  });
  after(async () => { if (db) await db.close(); });

  test('표 직접 조회·쓰기는 막힌다(anon·authenticated 모두)', async () => {
    await as(ME, () => rejects(db.query('select * from public.story_episodes'), /permission denied/));
    await as(ME, () => rejects(db.query('select * from public.story_comments'), /permission denied/));
    await as(ME, () => rejects(db.query(`insert into public.story_comments (episode_id, user_id, body) values ('s1-00', '${ME}', 'x')`), /permission denied/));
    await as(null, () => rejects(db.query('select * from public.story_episodes'), /permission denied/), 'anon');
  });

  test('비로그인(anon)은 함수를 부를 수 없다', async () => {
    await as(null, () => rejects(db.query('select * from public.story_list()'), /permission denied/), 'anon');
  });

  test('목록·본문은 열린 화만, 로그인해야', async () => {
    const list = await as(ME, () => q('select id, ep, title, comments::int as c, published_at is not null as dated from public.story_list()'));
    assert.deepEqual(list.map(r => r.id), ['s1-00', 's1-01']);
    assert.ok(list.every(r => r.dated)); // 올린 날짜
    assert.equal(list[0].c, 0);
    assert.equal((await as(ME, () => q(`select body from public.story_read('s1-00')`)))[0].body, '본문 0');
    assert.equal((await as(ME, () => q(`select * from public.story_read('s1-02')`))).length, 0); // 안 열린 화
    assert.equal((await as(null, () => q('select * from public.story_list()'))).length, 0); // 토큰 없는 authenticated
  });

  test('댓글 쓰기·읽기·별명·내 것 표시', async () => {
    const id = (await as(ME, () => q(`select public.story_comment_add('s1-00', '  첫 댓글  ') as id`)))[0].id;
    assert.ok(Number(id) > 0);
    await as(YOU, () => q(`select public.story_comment_add('s1-00', '두 번째')`));
    const mine = await as(ME, () => q(`select nickname, body, is_mine from public.story_comments('s1-00')`));
    assert.deepEqual(mine, [{ nickname: '철봉어린이', body: '첫 댓글', is_mine: true }, { nickname: '부대원', body: '두 번째', is_mine: false }]);
    const list = await as(ME, () => q('select id, comments::int as c from public.story_list()'));
    assert.equal(list.find(r => r.id === 's1-00').c, 2);
  });

  test('댓글 제한: 길이, 안 열린 화, 10초에 1개', async () => {
    await as(YOU, () => rejects(db.query(`select public.story_comment_add('s1-01', '   ')`), /1~200자/));
    await as(YOU, () => rejects(db.query(`select public.story_comment_add('s1-01', $1)`, ['가'.repeat(201)]), /1~200자/));
    await as(YOU, () => rejects(db.query(`select public.story_comment_add('s1-02', '안 열린 화')`), /열린 화가 아닙니다/));
    await as(YOU, () => rejects(db.query(`select public.story_comment_add('s1-01', '연달아')`), /잠시 뒤/)); // 방금 위에서 썼다
  });

  test('내 댓글만 지운다', async () => {
    const rows = await as(ME, () => q(`select id, is_mine from public.story_comments('s1-00')`));
    const mineId = rows.find(r => r.is_mine).id, yourId = rows.find(r => !r.is_mine).id;
    assert.equal((await as(ME, () => q('select public.story_comment_delete($1) as ok', [yourId])))[0].ok, false);
    assert.equal((await as(ME, () => q('select public.story_comment_delete($1) as ok', [mineId])))[0].ok, true);
    assert.equal((await as(ME, () => q(`select id from public.story_comments('s1-00')`))).length, 1);
  });

  test('작가 정보·작가의 말', async () => {
    assert.deepEqual(await as(ME, () => q('select season, author from public.story_series()')), [{ season: 1, author: '가명작가' }]);
    assert.equal((await as(ME, () => q(`select author_note from public.story_read('s1-00')`)))[0].author_note, '작가의 말 0');
    assert.equal((await as(null, () => q('select * from public.story_series()'))).length, 0);
    await as(ME, () => rejects(db.query('select * from public.story_series'), /permission denied/));
  });
});

describe('이야기 반응 — 좋아요·하이프·주 1회 슈퍼챗(PGlite, 별도 시스템)', { skip }, () => {
  let db;
  const q = async (text, params) => (await db.query(text, params)).rows;
  const as = async (uid, fn, role = 'authenticated') => {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid || '']);
    await db.exec(`set role ${role}`);
    try { return await fn(); } finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claim.sub', '', false)`); }
  };
  const rejects = async (p, re) => { await assert.rejects(p, e => re.test(String(e.message || e))); };
  const R = (rows) => rows.map(r => ({ likes: Number(r.likes), hypes: Number(r.hypes), my_like: r.my_like, my_hype: r.my_hype, used: r.superchat_used }));

  before(async () => {
    db = await PGlite.create();
    await db.exec(STUBS);
    await db.exec(sqlFile('schema.sql'));
    await db.exec(sqlFile('migrations/2026-12-29-story.sql'));
    await db.exec(sqlFile('migrations/2026-12-29-story-reactions.sql'));
    await db.query('insert into auth.users (id) values ($1), ($2)', [ME, YOU]);
    await db.query(`insert into public.profiles (id, nickname) values ($1, '철봉어린이')`, [ME]);
    await db.query(`insert into public.story_episodes (id, season, ep, title, body, published) values
      ('s1-00', 1, 0, '가', '본문 0', true), ('s1-01', 1, 1, '나', '본문 1', true), ('s1-02', 1, 2, '다', '본문 2', false)`);
  });
  after(async () => { if (db) await db.close(); });

  test('표 직접 조회 막힘, anon 거부', async () => {
    await as(ME, () => rejects(db.query('select * from public.story_reactions'), /permission denied/));
    await as(ME, () => rejects(db.query('select * from public.story_superchats'), /permission denied/));
    await as(null, () => rejects(db.query(`select * from public.story_reactions('s1-00')`), /permission denied/), 'anon');
    await as(ME, () => rejects(db.query('select public.story_week_kst()'), /permission denied/));
  });

  test('좋아요·하이프 켜고 끄기, 두 번 눌러도 한 번', async () => {
    assert.deepEqual(R(await as(ME, () => q(`select * from public.story_react('s1-00', 'like', true)`))), [{ likes: 1, hypes: 0, my_like: true, my_hype: false, used: false }]);
    await as(ME, () => q(`select * from public.story_react('s1-00', 'like', true)`));
    await as(YOU, () => q(`select * from public.story_react('s1-00', 'like', true)`));
    await as(YOU, () => q(`select * from public.story_react('s1-00', 'hype', true)`));
    assert.deepEqual(R(await as(ME, () => q(`select * from public.story_reactions('s1-00')`))), [{ likes: 2, hypes: 1, my_like: true, my_hype: false, used: false }]);
    assert.deepEqual(R(await as(ME, () => q(`select * from public.story_react('s1-00', 'like', false)`))), [{ likes: 1, hypes: 1, my_like: false, my_hype: false, used: false }]);
    await as(ME, () => rejects(db.query(`select * from public.story_react('s1-00', 'heart', true)`), /반응 종류/));
    await as(ME, () => rejects(db.query(`select * from public.story_react('s1-02', 'like', true)`), /열린 화가 아닙니다/));
    assert.equal((await as(ME, () => q(`select * from public.story_reactions('s1-02')`))).length, 0);
  });

  test('슈퍼챗: 1~40자, 주 1회, 별명·내 것', async () => {
    await as(ME, () => rejects(db.query(`select public.story_superchat_add('s1-00', '  ')`), /1~40자/));
    await as(ME, () => rejects(db.query(`select public.story_superchat_add('s1-00', $1)`, ['가'.repeat(41)]), /1~40자/));
    await as(ME, () => rejects(db.query(`select public.story_superchat_add('s1-02', '안 열린 화')`), /열린 화가 아닙니다/));
    await as(ME, () => q(`select public.story_superchat_add('s1-00', ' 주인공 힘내라 ')`));
    await as(ME, () => rejects(db.query(`select public.story_superchat_add('s1-01', '또')`), /이미 썼습니다/));
    assert.equal(R(await as(ME, () => q(`select * from public.story_reactions('s1-01')`)))[0].used, true);
    assert.equal(R(await as(YOU, () => q(`select * from public.story_reactions('s1-01')`)))[0].used, false);
    await as(YOU, () => q(`select public.story_superchat_add('s1-00', '다음 화')`));
    assert.deepEqual(await as(ME, () => q(`select nickname, body, is_mine from public.story_superchats('s1-00')`)),
      [{ nickname: '철봉어린이', body: '주인공 힘내라', is_mine: true }, { nickname: '부대원', body: '다음 화', is_mine: false }]);
  });

  test('지난주 슈퍼챗은 이번 주 한도에 들지 않는다', async () => {
    await db.query(`update public.story_superchats set week_start = week_start - 7 where body = '주인공 힘내라'`);
    await as(ME, () => q(`select public.story_superchat_add('s1-01', '이번 주 것')`));
    const list = (await as(ME, () => q('select id, likes::int, hypes::int, superchats::int from public.story_reaction_list()')));
    assert.deepEqual(list, [{ id: 's1-00', likes: 1, hypes: 1, superchats: 2 }, { id: 's1-01', likes: 0, hypes: 0, superchats: 1 }]);
  });

  test('주의 시작은 한국 시간 월요일', async () => {
    const r = (await q(`select extract(isodow from public.story_week_kst())::int as d,
      public.story_week_kst() <= (now() at time zone 'Asia/Seoul')::date as past`))[0];
    assert.deepEqual(r, { d: 1, past: true });
  });
});

describe('행정반 소식 — 예약 공개·실제 공지는 로그인 전에도(PGlite)', { skip }, () => {
  let db;
  const q = async (text, params) => (await db.query(text, params)).rows;
  const as = async (uid, fn, role = 'authenticated') => {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid || '']);
    await db.exec(`set role ${role}`);
    try { return await fn(); } finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claim.sub', '', false)`); }
  };
  const rejects = async (p, re) => { await assert.rejects(p, e => re.test(String(e.message || e))); };
  before(async () => {
    db = await PGlite.create();
    await db.exec(STUBS);
    await db.exec(sqlFile('schema.sql'));
    await db.exec(sqlFile('migrations/2026-12-29-notices.sql'));
    await db.exec(sqlFile('migrations/2026-12-29-notices.sql'));
    await db.query(`insert into public.unit_notices (kind, title, body, publish_at) values
      ('real', '공지 가', '본문', now() - interval '2 hours'), ('unit', '소식 나', '본문', now() - interval '1 hour'), ('unit', '예약 다', '본문', now() + interval '1 day')`);
  });
  after(async () => { if (db) await db.close(); });

  test('표 직접 조회 막힘', async () => {
    await as(ME, () => rejects(db.query('select * from public.unit_notices'), /permission denied/));
    await as(null, () => rejects(db.query('select * from public.unit_notices'), /permission denied/), 'anon');
  });
  test('공개 시각 지난 것만, 새것부터 · 비로그인은 실제 공지만', async () => {
    assert.deepEqual((await as(ME, () => q('select title from public.unit_notices()'))).map(r => r.title), ['소식 나', '공지 가']);
    assert.deepEqual((await as(null, () => q('select title, kind from public.unit_notices()'), 'anon')), [{ title: '공지 가', kind: 'real' }]);
  });
});

describe('이야기 조회수 — 30분 안 다시 열기는 안 셈(PGlite)', { skip }, () => {
  let db;
  const q = async (text, params) => (await db.query(text, params)).rows;
  const as = async (uid, fn, role = 'authenticated') => {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid || '']);
    await db.exec(`set role ${role}`);
    try { return await fn(); } finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claim.sub', '', false)`); }
  };
  const rejects = async (p, re) => { await assert.rejects(p, e => re.test(String(e.message || e))); };
  const V = rows => rows.map(r => ({ views: Number(r.views), readers: Number(r.readers) }));
  before(async () => {
    db = await PGlite.create();
    await db.exec(STUBS);
    await db.exec(sqlFile('schema.sql'));
    await db.exec(sqlFile('migrations/2026-12-29-story.sql'));
    await db.exec(sqlFile('migrations/2026-12-29-story-views.sql'));
    await db.exec(sqlFile('migrations/2026-12-29-story-views.sql'));
    await db.query('insert into auth.users (id) values ($1), ($2)', [ME, YOU]);
    await db.query(`insert into public.story_episodes (id, season, ep, title, body, published) values
      ('s1-00', 1, 0, '가', '본문 0', true), ('s1-01', 1, 1, '나', '본문 1', true), ('s1-02', 1, 2, '다', '본문 2', false)`);
  });
  after(async () => { if (db) await db.close(); });

  test('표 직접 조회 막힘, anon 거부, 안 열린 화 거부', async () => {
    await as(ME, () => rejects(db.query('select * from public.story_views'), /permission denied/));
    await as(null, () => rejects(db.query(`select * from public.story_view('s1-00')`), /permission denied/), 'anon');
    await as(ME, () => rejects(db.query(`select * from public.story_view('s1-02')`), /열린 화가 아닙니다/));
  });
  test('처음 열면 1, 30분 안 다시 열면 그대로, 30분 지나면 +1, 다른 사람은 읽은 사람 +1', async () => {
    assert.deepEqual(V(await as(ME, () => q(`select * from public.story_view('s1-00')`))), [{ views: 1, readers: 1 }]);
    assert.deepEqual(V(await as(ME, () => q(`select * from public.story_view('s1-00')`))), [{ views: 1, readers: 1 }]);
    await db.query(`update public.story_views set last_at = now() - interval '31 minutes'`);
    assert.deepEqual(V(await as(ME, () => q(`select * from public.story_view('s1-00')`))), [{ views: 2, readers: 1 }]);
    assert.deepEqual(V(await as(YOU, () => q(`select * from public.story_view('s1-00')`))), [{ views: 3, readers: 2 }]);
    const list = await as(ME, () => q('select id, views::int, readers::int from public.story_view_list()'));
    assert.deepEqual(list, [{ id: 's1-00', views: 3, readers: 2 }, { id: 's1-01', views: 0, readers: 0 }]);
  });
});


// 날짜 연재 + 「한 번 땡기고 봅시다!」(2026-12-29 사용자 결정): 공개 시각이 지난 화는 모두, 다음 한 화는 오늘(한국 시간) 1개 이상 한 사람만 먼저
describe('이야기 날짜 연재 — 오늘 한 세트면 다음 한 화 먼저(PGlite)', { skip }, () => {
  let db;
  const q = async (text, params) => (await db.query(text, params)).rows;
  const as = async (uid, fn, role = 'authenticated') => {
    await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid || '']);
    await db.exec(`set role ${role}`);
    try { return await fn(); } finally { await db.exec('reset role'); await db.query(`select set_config('request.jwt.claim.sub', '', false)`); }
  };
  const rejects = async (p, re) => { await assert.rejects(p, e => re.test(String(e.message || e))); };
  const list = uid => as(uid, () => q('select id, status from public.story_list()'));
  const canRead = async (uid, id) => (await as(uid, () => q(`select id from public.story_read($1)`, [id]))).length === 1;
  let n = 0;
  const addSet = (uid, at, reps) => db.query(`insert into public.sets (id, user_id, at, mode, n, xp) values ($1, $2, ${at}, 'train', $3, 0)`,
    [`00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, uid, reps]);
  before(async () => {
    db = await PGlite.create();
    await db.exec(STUBS);
    await db.exec(sqlFile('schema.sql'));
    await db.exec(sqlFile('migrations/2026-12-29-story.sql'));
    await db.exec(sqlFile('migrations/2026-12-29-story.sql')); // 다시 실행해도 안전
    await db.exec(sqlFile('migrations/2026-12-29-story-reactions.sql'));
    await db.exec(sqlFile('migrations/2026-12-29-story-views.sql'));
    await db.query('insert into auth.users (id) values ($1), ($2)', [ME, YOU]);
    await db.query(`insert into public.story_episodes (id, season, ep, title, body, published, published_at) values
      ('s1-00', 1, 0, '가', '본문 0', true, now() - interval '1 day'),
      ('s1-01', 1, 1, '나', '본문 1', true, now() + interval '1 hour'),
      ('s1-02', 1, 2, '다', '본문 2', true, now() + interval '1 day'),
      ('s1-03', 1, 3, '라', '본문 3', false, now() - interval '1 day')`);
  });
  after(async () => { if (db) await db.close(); });

  test('도우미 함수는 직접 부를 수 없다', async () => {
    await as(ME, () => rejects(db.query(`select public.story_can_read('s1-00')`), /permission denied/));
    await as(ME, () => rejects(db.query('select public.story_pulled_today()'), /permission denied/));
  });
  test('세트가 없으면: 공개된 화 + 다음 한 화(잠김, 제목만). 다음 화 본문·댓글·반응·조회는 막힌다', async () => {
    assert.deepEqual(await list(ME), [{ id: 's1-00', status: 'open' }, { id: 's1-01', status: 'locked' }]);
    assert.equal(await canRead(ME, 's1-00'), true);
    assert.equal(await canRead(ME, 's1-01'), false);
    await as(ME, () => rejects(db.query(`select public.story_comment_add('s1-01', '먼저')`), /열린 화가 아닙니다/));
    await as(ME, () => rejects(db.query(`select * from public.story_react('s1-01', 'like', true)`), /열린 화가 아닙니다/));
    await as(ME, () => rejects(db.query(`select * from public.story_view('s1-01')`), /열린 화가 아닙니다/));
    assert.equal((await as(ME, () => q(`select * from public.story_comments('s1-01')`))).length, 0);
  });
  test('지운 세트(0개)·어제 세트는 치지 않는다', async () => {
    await addSet(YOU, 'now()', 0);
    await addSet(YOU, `now() - interval '1 day'`, 5);
    assert.deepEqual(await list(YOU), [{ id: 's1-00', status: 'open' }, { id: 's1-01', status: 'locked' }]);
    assert.equal(await canRead(YOU, 's1-01'), false);
  });
  test('오늘 1개 이상 하면 다음 한 화만 먼저 열린다(그다음 화는 여전히 안 보임)', async () => {
    await addSet(ME, 'now()', 1);
    assert.deepEqual(await list(ME), [{ id: 's1-00', status: 'open' }, { id: 's1-01', status: 'early' }]);
    assert.equal(await canRead(ME, 's1-01'), true);
    assert.equal(await canRead(ME, 's1-02'), false);
    assert.equal(await canRead(ME, 's1-03'), false); // 안 올린 화
    assert.ok(Number((await as(ME, () => q(`select public.story_comment_add('s1-01', '먼저 봤다') as id`)))[0].id) > 0);
    assert.equal((await as(ME, () => q(`select * from public.story_view('s1-01')`))).length, 1);
    assert.deepEqual((await as(YOU, () => q(`select id from public.story_view_list()`))).map(r => r.id), ['s1-00']); // 못 여는 사람 목록에는 안 나온다
  });
  test('공개 시각이 지나면 모두에게 열리고, 그다음 화가 다음 화가 된다', async () => {
    await db.query(`update public.story_episodes set published_at = now() - interval '1 minute' where id = 's1-01'`);
    assert.deepEqual(await list(YOU), [{ id: 's1-00', status: 'open' }, { id: 's1-01', status: 'open' }, { id: 's1-02', status: 'locked' }]);
    assert.deepEqual(await list(ME), [{ id: 's1-00', status: 'open' }, { id: 's1-01', status: 'open' }, { id: 's1-02', status: 'early' }]);
  });
});
