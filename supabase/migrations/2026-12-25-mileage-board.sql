-- 철봉부대 — 마일리지 순위 서버 함수 (2026-12-25)
--
-- 설계: docs/superpowers/specs/2026-12-25-my-position-design.md 2-1절. 사용자 2026-12-25 동의: 메인 순위는 경험치(leaderboard) 그대로,
--   그 아래에 마일리지(총 개수) 순위를 더한다. 경험치·계급과 무관하다.
-- 하는 일: public.mileage_board(unit text) 하나를 만든다. 표·열·트리거·다른 함수(leaderboard 포함)는 건드리지 않는다.
--   unit: 'week' = KST 월요일 00:00부터, 'month' = KST 달력 월 1일 00:00부터. 둘 다 지금(at <= now())까지다.
--     날짜 인자는 받지 않는다 — 지금 기간 하나만 보인다(지난 기간을 골라 가며 남의 기록을 쪼개 볼 수는 없게).
--   'day'는 일부러 받지 않는다: 하루는 세트가 1~3개라 하루 합계가 그날 한 개수를 늘 드러낸다. 노출을 줄이는 것이지 막는 것은 아니다:
--     월요일·1일이나 그 기간 세트가 하나뿐이면 주·달 합계가 곧 그날(그 세트) 개수이고, leaderboard의 reached_at과 합치면
--     그 세트의 시각까지 짐작할 수 있다. 이 남는 노출은 사용자가 2026-12-25 받아들이고 회원에게 알리기로 했다(설계 2-1절).
--     그 밖의 값(null·대문자 포함)은 예외(22023). 화면도 이번 주·이번 달만 부른다.
--   total = 그 기간의 n > 0 세트의 n 합(측정·훈련·도전 모든 모드). 0개 세트·미래 시각 세트는 들지 않는다.
--   줄: 이번 기간 기록(n > 0 세트)이 있는 사람 + 나(0개여도). 프로필(별명)이 있는 사람만. 정렬 total desc, 별명, uid.
--     동점 순번(1, 2, 2, 4)과 10명 넘을 때 줄이기는 화면(game.js mileBoardRows = boardRows 재사용)이 한다.
--   내보내는 것은 사람마다 합계 하나뿐이다. 세트 단위 시각·개수를 열로 내보내지 않는다(위의 짐작 경로는 남는다).
--   auth.uid()가 null이면(로그인 안 한 요청·SQL Editor) 줄을 돌려주지 않는다. unit 검사가 먼저다.
--   security definer: sets·profiles는 RLS로 자기 행만 보이므로 남의 합계를 내려면 소유자 권한이 필요하다.
--     그래서 search_path = ''와 스키마 한정 이름으로 고정하고, 읽기만 한다(stable — 쓰기 문장이 있으면 Postgres가 거부한다).
-- 다시 실행해도 안전하다(drop function if exists → create). 한 트랜잭션.
-- 적용 순서: (1) 이 SQL(SQL Editor) → 맨 끝 확인 질의 (2) 화면 배포(PU_BUILD 20261225b).
--   화면은 함수가 없어도(PGRST202) 마일리지 구역만 숨기고 경험치 순위는 그대로 동작한다 — 순서가 바뀌어도 깨지지 않는다.
-- 되돌리기(이 함수만 지운다. 화면은 함수 없음으로 보고 구역을 숨긴다):
--   drop function if exists public.mileage_board(text);

begin;

drop function if exists public.mileage_board(text);
create function public.mileage_board(unit text)
returns table (uid uuid, nickname text, rank_label text, hobong int, total bigint, is_me boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := auth.uid();
  t_now timestamptz := now();
  t0 timestamptz;
begin
  if unit is null or unit not in ('week', 'month') then
    raise exception 'mileage_board: 기간은 week·month만 됩니다(%)', coalesce(unit, 'null') using errcode = '22023';
  end if;
  if me is null then return; end if;
  -- KST 벽시계로 자른 뒤 다시 KST로 읽는다: date_trunc('week')는 월요일 00:00, 'month'는 1일 00:00
  t0 := date_trunc(unit, t_now at time zone 'Asia/Seoul') at time zone 'Asia/Seoul';

  return query
    select p.id, p.nickname, p.rank_label, p.hobong, coalesce(a.total, 0)::bigint, p.id = me
    from public.profiles p
    left join (
      select t.user_id, sum(t.n)::bigint as total
      from public.sets t
      where t.at >= t0 and t.at <= t_now and t.n > 0
      group by t.user_id
    ) a on a.user_id = p.id
    where a.total > 0 or p.id = me     -- 이번 기간 기록이 있는 사람만(나는 0개여도 보임)
    order by 5 desc, p.nickname, p.id;
end $$;
revoke all on function public.mileage_board(text) from public, anon;
grant execute on function public.mileage_board(text) to authenticated;

commit;

-- ───────────────────────── 적용 뒤 확인 질의(주석) ─────────────────────────
-- 실행 권한(anon false, authenticated true):
--   select r.rolname, has_function_privilege(r.rolname, 'public.mileage_board(text)', 'execute') as can_exec
--   from (values ('anon'), ('authenticated')) r(rolname) order by 1;
-- 함수 속성(provolatile = s, prosecdef = true, proconfig = {search_path=""}):
--   select provolatile, prosecdef, proconfig from pg_proc where oid = 'public.mileage_board(text)'::regprocedure;
-- SQL Editor에서는 auth.uid()가 null이라 0줄이 정상이다. 내 계정으로 보려면(<내 uid>를 바꿔서, 되돌림 포함):
--   begin;
--   select set_config('request.jwt.claims', json_build_object('sub', '<내 uid>', 'role', 'authenticated')::text, true);
--   select * from public.mileage_board('week');
--   select * from public.mileage_board('month');
--   rollback;
-- 'day'는 거부되어야 한다(ERROR 22023):  select * from public.mileage_board('day');
-- 비로그인 호출 거부: supabase/check_rls.sh 5번
