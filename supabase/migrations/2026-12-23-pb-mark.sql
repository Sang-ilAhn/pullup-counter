-- 철봉부대 — 순위표 PB 표식 서버 마이그레이션 (2026-12-23)
--
-- 사용자 요청: 「오늘 PB를 찍으면 표식이 뜨는가」 — 순위표 이름 옆에 이번 주 최고 기록 경신 표식(PB).
-- 하는 일
--   1) profiles.pb_at timestamptz: 그 사람의 마지막 PB 세트 시각. rescore(Edge Function, postgres 연결)만 쓴다.
--      클라이언트(authenticated)는 열 단위 권한이 insert(id, nickname)·update(nickname)뿐이라 이 열을 못 쓴다(아래 확인 질의).
--      PB = 그 신분 최고를 넘은 측정 세트, 신분마다 첫 측정(기준선)은 제외 — 계산은 compute.js의 pbAt.
--   2) leaderboard(date)를 다시 정의: 반환열 끝에 pb_week boolean(pb_at이 그 주 안이면 true)을 더한다.
--      나머지(정렬 xp desc·reached_at asc, 이번 주 기록 있는 사람 + 나, 방어 하한, 닫힌 주 week_results 스냅샷, 권한)는 rule-v2.sql 그대로.
--      닫힌 주 스냅샷 줄은 pb_week를 false로 준다(과거 주의 PB 표식은 보이지 않는다).
-- 다시 실행해도 안전하다(add column if not exists, drop function if exists → create). 한 트랜잭션.
-- 적용 순서: ① 이 SQL ② rescore 함수 파일(compute.js·index.ts) 다시 배포 ③ 전원 재계산 {"all": true}(pb_at 채우기) ④ 화면 배포.
--   함수(index.ts)가 pb_at 열을 읽으므로 반드시 SQL을 먼저 적용한다. 화면은 pb_week가 없어도(옛 서버) 표식만 안 보일 뿐 동작한다.

begin;

alter table public.profiles add column if not exists pb_at timestamptz;

-- 반환형이 바뀌므로 지우고 다시 만든다.
drop function if exists public.leaderboard(date);
create function public.leaderboard(week_start date)
returns table (uid uuid, nickname text, rank_label text, hobong int, badge text, xp bigint, reached_at timestamptz, is_me boolean, pb_week boolean)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare
  wk date;
  t0 timestamptz;
  t1 timestamptz;
  closes timestamptz;
  me uuid := auth.uid();
begin
  if week_start is null then raise exception 'leaderboard: 주가 없습니다' using errcode = '22004'; end if;
  -- 방어 하한(supply_of와 같음): 아주 옛날 주를 불러 빈 스냅샷 표시를 쌓지 못하게
  if week_start < date '2020-01-01' then raise exception 'leaderboard: 너무 이른 날짜(%)', week_start using errcode = '22023'; end if;
  wk := date_trunc('week', week_start::timestamp)::date;              -- 어느 날짜를 받아도 그 주 월요일
  t0 := wk::timestamp at time zone 'Asia/Seoul';
  t1 := (wk + 7)::timestamp at time zone 'Asia/Seoul';
  closes := (wk + 8)::timestamp at time zone 'Asia/Seoul';            -- 다음 주 화요일 00:00 KST

  if now() >= closes + interval '10 minutes' then
    perform pg_advisory_xact_lock(7102, wk - date '2000-01-03');
    if not exists (select 1 from public.week_snapshots w where w.week = wk) then
      insert into public.week_results (week, user_id, xp, place, reached_at)
      select wk, a.user_id, a.xp, rank() over (order by a.xp desc), a.reached_at
      from (
        select t.user_id, coalesce(sum(t.xp), 0)::int as xp, max(t.at) filter (where t.xp > 0) as reached_at
        from public.sets t
        where t.at >= t0 and t.at < t1
        group by t.user_id
        having count(*) filter (where t.n > 0) > 0
      ) a
      join public.profiles p on p.id = a.user_id;
      insert into public.week_snapshots (week) values (wk) on conflict (week) do nothing;
    end if;

    return query
      select q.uid, q.nickname, q.rank_label, q.hobong, q.badge, q.xp, q.reached_at, q.is_me, q.pb_week from (
        select p.id as uid, p.nickname, p.rank_label, p.hobong, p.badge, r.xp::bigint as xp, r.reached_at,
               coalesce(p.id = me, false) as is_me, false as pb_week
        from public.week_results r join public.profiles p on p.id = r.user_id
        where r.week = wk
        union all
        select p.id, p.nickname, p.rank_label, p.hobong, p.badge, 0::bigint, null::timestamptz, true, false
        from public.profiles p
        where p.id = me and not exists (select 1 from public.week_results r where r.week = wk and r.user_id = me)
      ) q
      order by q.xp desc, q.reached_at asc nulls last, q.nickname, q.uid;
    return;
  end if;

  -- 열린 주(지난 주가 닫히기 전 포함): 서버 sets.xp의 단순 합(하루 3세트·주 5일 규칙은 rescore가 xp에 이미 반영)
  return query
    select p.id, p.nickname, p.rank_label, p.hobong, p.badge, coalesce(a.xp, 0)::bigint, a.reached_at,
           coalesce(p.id = me, false),
           coalesce(p.pb_at >= t0 and p.pb_at < t1, false)     -- 마지막 PB 세트가 이 주 안이면 PB 표식
    from public.profiles p
    left join (
      select t.user_id, sum(t.xp) as xp, max(t.at) filter (where t.xp > 0) as reached_at,
             count(*) filter (where t.n > 0) as cnt
      from public.sets t
      where t.at >= t0 and t.at < t1
      group by t.user_id
    ) a on a.user_id = p.id
    where coalesce(a.cnt, 0) > 0 or p.id = me     -- 이번 주 기록이 있는 사람만(나는 기록이 없어도 보임)
    order by 6 desc, 7 asc nulls last, p.nickname, p.id;
end $$;
revoke all on function public.leaderboard(date) from public, anon;
grant execute on function public.leaderboard(date) to authenticated;

commit;

-- ───────────────────────── 적용 뒤 확인 질의(주석) ─────────────────────────
-- authenticated가 pb_at을 쓸 수 없어야 한다(insert·update 열 목록에 pb_at이 없음):
--   select column_name, privilege_type from information_schema.column_privileges
--   where grantee = 'authenticated' and table_schema = 'public' and table_name = 'profiles' order by 2, 1;
-- 반환열에 pb_week가 있는지:
--   select * from public.leaderboard((now() at time zone 'Asia/Seoul')::date);
