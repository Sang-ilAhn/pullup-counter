-- 철봉부대 — 경험치 체계 RULE_V2 서버 마이그레이션 (2026-12-23)
--
-- 설계: docs/superpowers/specs/2026-12-23-xp-rule-v2-design.md (1·1-2·2·3절), 계획 Task 5.
-- 전제: supabase/schema.sql(profiles·sets·leaves, RLS, leaderboard)이 이미 적용된 상태.
-- Supabase SQL Editor에서 통째로 실행한다. 다시 실행해도 안전하다(if not exists / create or replace / drop ... if exists).
--
-- !!! 적용 직후 새 화면(phase1 → main)을 배포할 것 !!!
--   이 SQL 뒤에는 클라이언트가 sets.xp·profiles.rank_label을 쓸 수 없다(열 단위 권한).
--   옛 화면은 세트를 올릴 때 xp를 넣고(upsert) 별명 외 프로필 열을 고치므로 그 요청은 거부된다 — 의도한 것이다.
--   경험치는 Edge Function `rescore`(service role, Task 6)가 game.js와 같은 코드로 다시 계산해 쓴다.
--
-- 적용 순서(Task 9):
--   1) 이 SQL 실행 → 맨 끝 확인 질의
--   2) rescore 배포·비밀값·웹훅 연결(Task 6·7)
--   3) 회원 전원 재계산
--   4) 재계산을 마친 뒤 postgres로 한 번:  delete from public.week_results; delete from public.week_snapshots;
--      (재계산 전에 누가 지난 주 순위를 불렀으면 V1 xp가 스냅샷에 굳어 있다. 비우면 다음 호출 때 V2 xp로 다시 찍힌다)
--   5) 새 화면 배포(phase1 → main)
--
-- 역할 구분(트리거): current_user가 'authenticated'·'anon'이면 클라이언트(PostgREST 요청)로 보고 규칙을 지킨다.
--   그 밖(postgres = Edge Function의 SUPABASE_DB_URL 연결·SQL Editor, service_role, supabase_auth_admin = 계정 삭제 연쇄)은
--   규칙 검사를 건너뛴다. rescore가 닫힌 주 세트의 xp를 다시 써야 하고, 계정 삭제가 지난 기록을 지워야 하기 때문이다.
--   그래서 트리거 함수는 security definer로 만들지 않는다(definer면 current_user가 소유자로 바뀌어 구분이 사라진다).
--
-- 날짜는 모두 KST: 오늘 = (now() at time zone 'Asia/Seoul')::date, 세트의 날 = (at at time zone 'Asia/Seoul')::date,
--   주 시작(월) = date_trunc('week', at at time zone 'Asia/Seoul')::date.

begin;

-- ───────────────────────── 1. 규칙 판·시범 설정 ─────────────────────────
create table if not exists public.app_config (
  key text primary key,
  value text not null
);
insert into public.app_config (key, value) values
  ('rule_version', 'RULE_V2'),
  ('trial', 'true'),
  ('supply_from', '2026-12-21')   -- 보급 추첨을 날짜순으로 빈틈없이 채우기 시작하는 날(첫 기록 주 월요일)
on conflict (key) do nothing;     -- 다시 실행해도 운영 중에 바꾼 값(trial 종료 등)을 덮어쓰지 않는다

alter table public.app_config enable row level security;
revoke all on public.app_config from public, anon, authenticated;
grant select on public.app_config to anon, authenticated;
drop policy if exists app_config_read on public.app_config;
create policy app_config_read on public.app_config for select to anon, authenticated using (true);

-- ───────────────────────── 2. 공휴일 ─────────────────────────
-- 자료이지 규칙 상수가 아니다. 매년 1월에 다음 해를 넣는다. 표가 비면 「공휴일 없음」으로 계산된다.
-- 보급 추첨(supply_of)은 공휴일과 무관하다(평일이면 추첨). 공휴일은 감봉·휘장·복귀 보급 판정에서만 쓴다(game.js).
create table if not exists public.holidays (
  day date primary key,
  name text not null
);
alter table public.holidays enable row level security;
revoke all on public.holidays from public, anon, authenticated;
grant select on public.holidays to authenticated;
drop policy if exists holidays_read on public.holidays;
create policy holidays_read on public.holidays for select to authenticated using (true);

-- 2027년 관공서 공휴일 24개(그중 일요일과 겹치는 날 4개: 2.7 설날, 6.6 현충일, 8.15 광복절, 10.3 개천절).
-- 근거(2026-12-23 확인):
--  ① 「관공서의 공휴일에 관한 규정」(대통령령, 2026-04-30 공포·2026-05-01 시행) 제2조·제3조(국가법령정보센터 조회).
--     제2조제2호는 「국경일에 관한 법률」 제2조의 국경일 전부(3·1절, 제헌절, 광복절, 개천절, 한글날)이고,
--     제6호 노동절(5월 1일)이 들어 있다 → 제헌절·노동절도 공휴일이며 토·일과 겹치면 대체공휴일(제3조제1항제1호).
--     설·추석은 일요일과 겹칠 때만 대체(제1항제2호), 신정·현충일은 대체 없음.
--  ② 음력 → 양력: Python korean-lunar-calendar(양력→음력 역변환 대조, 윤달 아님 확인, 2025·2026년 실제 날짜로 시험).
--     설날 = 음 1.1 = 2027-02-07(일), 부처님 오신 날 = 음 4.8 = 2027-05-13(목), 추석 = 음 8.15 = 2027-09-15(수).
--  ③ 대체공휴일은 제3조를 코드로 옮겨 계산했고, 우주항공청 2027 월력요항 보도(2026-06-29, 헤럴드경제 —
--     「관공서의 공휴일은 … 76일이 되나 … 실질적인 총 공휴일은 72일」 = 일요일 52 + 이 표의 일요일 아닌 날 20)와
--     한국천문연구원 천문우주지식정보 달력 자료(2027)에서 날짜를 대조했다.
-- 선거일(제10호의2)은 2027년에 없고, 임시공휴일(제11호)은 지정될 때 넣는다.
insert into public.holidays (day, name) values
  ('2027-01-01', '신정'),
  ('2027-02-06', '설날 연휴'),
  ('2027-02-07', '설날'),
  ('2027-02-08', '설날 연휴'),
  ('2027-02-09', '대체공휴일(설날)'),
  ('2027-03-01', '삼일절'),
  ('2027-05-01', '노동절'),
  ('2027-05-03', '대체공휴일(노동절)'),
  ('2027-05-05', '어린이날'),
  ('2027-05-13', '부처님 오신 날'),
  ('2027-06-06', '현충일'),
  ('2027-07-17', '제헌절'),
  ('2027-07-19', '대체공휴일(제헌절)'),
  ('2027-08-15', '광복절'),
  ('2027-08-16', '대체공휴일(광복절)'),
  ('2027-09-14', '추석 연휴'),
  ('2027-09-15', '추석'),
  ('2027-09-16', '추석 연휴'),
  ('2027-10-03', '개천절'),
  ('2027-10-04', '대체공휴일(개천절)'),
  ('2027-10-09', '한글날'),
  ('2027-10-11', '대체공휴일(한글날)'),
  ('2027-12-25', '기독탄신일'),
  ('2027-12-27', '대체공휴일(기독탄신일)')
on conflict (day) do nothing;

-- ───────────────────────── 3. 오늘의 보급 ─────────────────────────
-- 평일 보급 값은 그날 처음 요청을 받을 때 서버가 뽑아 고정한다. 그날 운동한 사람은 모두 같은 값을 받는다.
-- 주말은 +10 고정이라 표에 넣지 않는다. 한 번 들어간 값은 바꾸거나 지울 수 없다(아래 트리거).
create table if not exists public.supply_draw (
  day date primary key,
  value int not null,
  created_at timestamptz not null default now()
);
alter table public.supply_draw drop constraint if exists supply_draw_value;
alter table public.supply_draw add constraint supply_draw_value check (value in (10, 15, 25));
alter table public.supply_draw drop constraint if exists supply_draw_weekday;
alter table public.supply_draw add constraint supply_draw_weekday check (extract(isodow from day) < 6);
alter table public.supply_draw enable row level security;   -- 정책 없음 = 클라이언트는 직접 읽지도 쓰지도 못한다(supply_of·supply_days로만)
revoke all on public.supply_draw from public, anon, authenticated;

create or replace function public.supply_draw_frozen() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'supply_draw는 바꾸거나 지울 수 없습니다(%)', tg_op using errcode = '42501';
end $$;
revoke all on function public.supply_draw_frozen() from public, anon, authenticated;
drop trigger if exists supply_draw_frozen on public.supply_draw;
create trigger supply_draw_frozen before update or delete on public.supply_draw
  for each row execute function public.supply_draw_frozen();

-- truncate 거부(문장 단위): 소유자(postgres)의 실수로 보급 표·순위 스냅샷을 통째로 날리지 않게.
-- week_results·week_snapshots는 시행 절차에서 delete로 비우므로 delete는 막지 않는다(아래 8절에서 같은 함수를 건다).
create or replace function public.forbid_truncate() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception '%는 truncate할 수 없습니다', tg_table_name using errcode = '42501';
end $$;
revoke all on function public.forbid_truncate() from public, anon, authenticated;
drop trigger if exists supply_draw_no_truncate on public.supply_draw;
create trigger supply_draw_no_truncate before truncate on public.supply_draw
  for each statement execute function public.forbid_truncate();

-- supply_of(d): 그날 보급 값. 평일이면 표에서 읽고, 없으면 뽑아 넣는다.
--  - d가 오늘(KST)보다 뒤면 예외. 2020-01-01 전도 예외(아무 날짜나 넣어 표를 부풀리지 못하게 하는 방어 하한).
--  - 주말이면 10(표에 넣지 않음).
--  - d ≥ supply_from이면 supply_from부터 d까지 비어 있는 평일을 날짜순으로 먼저 채운다(천장이 순서에 기대므로).
--    d < supply_from(시범 전 지난 날짜)이면 그날 하나만, 천장 없이 뽑는다 — 지난 날이라 공정성 문제가 없고,
--    해시 공식을 JS·SQL 두 곳에 두지 않으려는 결정(계획 Task 5). 참조 구현도 기준일 전은 천장 없는 순수 추첨이다.
--  - 추첨: random() < 0.70 → 10, < 0.95 → 15, 나머지 → 25.
--  - 천장(d ≥ supply_from만): 직전 평일 20일(= d-28 ~ d-1, 정확히 평일 20일) 중 supply_from 이후 행이 20개 모두 있고
--    그중 25가 없으면 25. 20개가 안 되면 적용하지 않는다. supply_from 이후는 빈틈없이 채우므로
--    참조 구현(rules_final.js supplyCalendar: 기준일부터 since ≥ 20이면 25)과 같은 결과다.
--  - 공휴일도 평일처럼 추첨한다(보급은 공휴일과 무관 — game.js도 공휴일에 supplyOf를 부른다).
--  - 동시 호출: 전역 advisory lock(7101, 1)으로 줄 세우고, insert는 on conflict do nothing.
create or replace function public.supply_of(d date) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  start_day date;
  g date;
  v int;
  r float8;
  n int;
  has25 boolean;
begin
  if d is null then raise exception 'supply_of: 날짜가 없습니다' using errcode = '22004'; end if;
  if d > today then raise exception 'supply_of: 아직 오지 않은 날(%)의 보급은 열 수 없습니다', d using errcode = '22023'; end if;
  if d < date '2020-01-01' then raise exception 'supply_of: 너무 이른 날짜(%)', d using errcode = '22023'; end if;
  if extract(isodow from d) >= 6 then return 10; end if;

  select s.value into v from public.supply_draw s where s.day = d;
  if found then return v; end if;

  perform pg_advisory_xact_lock(7101, 1);
  select coalesce((select c.value::date from public.app_config c where c.key = 'supply_from'), date '2026-12-21') into start_day;

  for g in
    select x::date from generate_series((case when d >= start_day then start_day else d end)::timestamp, d::timestamp, interval '1 day') x
    where extract(isodow from x) < 6
    order by 1
  loop
    if exists (select 1 from public.supply_draw s where s.day = g) then continue; end if;
    -- 천장 창은 supply_from 이후 행만 센다(시범 전 행은 부르는 순서에 따라 생기므로 넣으면 순서로 +25 날을 고를 수 있다)
    select count(*), coalesce(bool_or(s.value = 25), false) into n, has25
      from public.supply_draw s where s.day >= greatest(g - 28, start_day) and s.day < g;
    if g >= start_day and n >= 20 and not has25 then
      v := 25;
    else
      r := random();
      v := case when r < 0.70 then 10 when r < 0.95 then 15 else 25 end;
    end if;
    insert into public.supply_draw (day, value) values (g, v) on conflict (day) do nothing;
  end loop;

  select s.value into v from public.supply_draw s where s.day = d;
  return v;
end $$;
revoke all on function public.supply_of(date) from public, anon;
grant execute on function public.supply_of(date) to authenticated, service_role;

-- supply_days(from_day): 이미 뽑힌 평일 보급(뽑지는 않는다). 주말은 화면이 10으로 안다.
create or replace function public.supply_days(from_day date) returns table (day date, value int)
language sql stable security definer set search_path = '' as $$
  select s.day, s.value from public.supply_draw s
  where from_day is null or s.day >= from_day
  order by s.day;
$$;
revoke all on function public.supply_days(date) from public, anon;
grant execute on function public.supply_days(date) to authenticated, service_role;

-- ───────────────────────── 4. profiles ─────────────────────────
-- 서버가 쓰는 열: hobong(근속 호봉), badge(28일 휘장), unlocked(열린 신분 수), rank_label(계급 이름).
alter table public.profiles add column if not exists hobong int;
alter table public.profiles add column if not exists badge text;
alter table public.profiles add column if not exists unlocked int;
-- created_at: 주 닫힘 예외(at < 프로필 생성 시각인 첫 로그인 가져오기)의 기준. schema.sql에 이미 있으면 값을 건드리지 않는다.
-- 없던 경우에만 추가하고, 기존 행은 now()가 아니라 서비스 시작일로 채운다(now()로 채우면 그 사람이 앞으로
-- 「지금 이전」 아무 기록이나 닫힌 주에 넣을 수 있게 된다).
alter table public.profiles add column if not exists created_at timestamptz;
update public.profiles set created_at = timestamptz '2026-12-21 00:00+09' where created_at is null;
alter table public.profiles alter column created_at set default now();
alter table public.profiles alter column created_at set not null;

alter table public.profiles drop constraint if exists profiles_hobong;
alter table public.profiles add constraint profiles_hobong check (hobong is null or hobong >= 1);
alter table public.profiles drop constraint if exists profiles_unlocked;
alter table public.profiles add constraint profiles_unlocked check (unlocked is null or unlocked between 1 and 4);
alter table public.profiles drop constraint if exists profiles_badge_len;
alter table public.profiles add constraint profiles_badge_len check (badge is null or char_length(badge) <= 10);

create or replace function public.profiles_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();             -- 클라이언트가 생성 시각을 정하지 못한다(주 닫힘 예외의 기준)
  else
    new.created_at := old.created_at;    -- 아무도 바꾸지 못한다(바꾸면 닫힌 주가 다시 열린다)
  end if;
  return new;
end $$;
revoke all on function public.profiles_guard() from public, anon, authenticated;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before insert or update on public.profiles
  for each row execute function public.profiles_guard();

-- 클라이언트: 만들기는 id·nickname만(createProfile = upsert ignoreDuplicates = insert … on conflict do nothing),
-- 고치기는 nickname만. 지우기는 막는다 — 지우고 다시 만들면 created_at이 새로 잡혀 닫힌 주가 다시 열린다.
-- (계정 삭제는 auth.users on delete cascade로 서버가 지우므로 영향 없음)
revoke insert, update, delete on public.profiles from authenticated;
grant insert (id, nickname), update (nickname) on public.profiles to authenticated;

-- ───────────────────────── 5. sets ─────────────────────────
-- xp: 서버(rescore)만 쓴다. 한 세트 최대 5 + 30 + 25 = 60. 클라이언트는 xp를 보내지 않으므로 기본값 null = 「아직 계산 전」
-- (0과 구분한다 — 계산 전인 세트를 0 XP로 보이지 않게. 화면은 null이면 자기 계산값을 유지한다. 합계는 null을 건너뛴다)
do $$
declare c record;
begin
  -- schema.sql의 열 제약(xp between 0 and 50, 자동 이름 sets_xp_check)을 이름과 무관하게 찾아 지운다
  for c in
    select conname from pg_constraint
    where conrelid = 'public.sets'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ '\mxp\M'
  loop
    execute format('alter table public.sets drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.sets add constraint sets_xp_range check (xp between 0 and 60);
alter table public.sets alter column xp drop not null;
alter table public.sets alter column xp drop default;   -- 기본값 null (다시 실행해도 안전)
alter table public.sets add column if not exists created_at timestamptz not null default now();

-- sets_guard:
--  - created_at은 insert 때 now()로 강제, update로 바꾸지 못함(모든 역할).
--  - 클라이언트만: at ≤ now() + 10분(insert, at을 바꾸는 update).
--  - 클라이언트만, 주 닫힘: 세트의 KST 주 월요일 + 8일(다음 주 화요일 00:00 KST)이 지났으면 insert·update·delete 거부.
--    예외는 insert이면서 at < 그 사용자 profiles.created_at(첫 로그인 때 올리는 그 전 기록)이고
--    now() < created_at + 7일(첫 로그인 직후 한 주 안)일 때뿐. 그 뒤에는 닫힌 주에 아무것도 넣을 수 없다.
--    update는 옛 시각·새 시각 어느 쪽이든 닫힌 주면 거부(at은 열 권한상 못 바꾸지만 방어로 둘 다 본다).
create or replace function public.sets_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  client boolean := current_user in ('authenticated', 'anon');
  pc timestamptz;
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  elsif tg_op = 'UPDATE' then
    new.created_at := old.created_at;
  end if;
  if not client then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  -- 이미 서버에 있는 세트를 다시 올리는 경우(upsert ignoreDuplicates의 insert 단계 — insert 트리거는 충돌 판정보다 먼저 돈다):
  -- 새 행이 생기지 않으므로 검사하지 않는다(안 그러면 닫힌 주 세트 하나 때문에 일괄 업로드 전체가 실패한다).
  -- id·user_id·at이 모두 같을 때만 건너뛴다 — 닫힌 주 행은 지울 수 없으므로 「동시 삭제 + 재삽입」으로 닫힌 주에 끼워 넣을 수 없다.
  -- 충돌 시 do update로 가면 아래 UPDATE 검사가 따로 돈다.
  if tg_op = 'INSERT' and exists (select 1 from public.sets s where s.id = new.id and s.user_id = new.user_id and s.at = new.at) then
    return new;
  end if;

  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.at is distinct from old.at) then
    if new.at > now() + interval '10 minutes' then
      raise exception '세트 시각이 미래입니다(%)', new.at using errcode = '22023';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if now() >= ((date_trunc('week', new.at at time zone 'Asia/Seoul')::date + 8)::timestamp at time zone 'Asia/Seoul') then
      select p.created_at into pc from public.profiles p where p.id = new.user_id;
      -- 예외는 첫 로그인 가져오기뿐: 프로필 생성 전 기록이면서, 프로필을 만든 지 7일 안일 때만
      if pc is null or new.at >= pc or now() >= pc + interval '7 days' then
        raise exception '닫힌 주의 기록은 넣을 수 없습니다(%)', new.at using errcode = '42501';
      end if;
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if now() >= ((date_trunc('week', old.at at time zone 'Asia/Seoul')::date + 8)::timestamp at time zone 'Asia/Seoul')
       or now() >= ((date_trunc('week', new.at at time zone 'Asia/Seoul')::date + 8)::timestamp at time zone 'Asia/Seoul') then
      raise exception '닫힌 주의 기록은 고칠 수 없습니다(%)', old.at using errcode = '42501';
    end if;
    return new;
  else
    if now() >= ((date_trunc('week', old.at at time zone 'Asia/Seoul')::date + 8)::timestamp at time zone 'Asia/Seoul') then
      raise exception '닫힌 주의 기록은 지울 수 없습니다(%)', old.at using errcode = '42501';
    end if;
    return old;
  end if;
end $$;
revoke all on function public.sets_guard() from public, anon, authenticated;
drop trigger if exists sets_guard on public.sets;
create trigger sets_guard before insert or update or delete on public.sets
  for each row execute function public.sets_guard();

-- 열 단위 권한: 표 단위 insert·update를 먼저 거둬야 열 단위 grant가 실제로 제한이 된다.
-- 주의(Task 8): PostgREST upsert(merge)는 on conflict do update set에 보낸 열을 모두 넣으므로 id·user_id·at에
-- update 권한이 필요해 거부된다. pushSets는 insert 또는 upsert(ignoreDuplicates: true)로 바꿔야 한다.
-- select·delete는 schema.sql 그대로(delete는 위 트리거가 주 닫힘을 지킨다).
revoke insert, update on public.sets from authenticated;
grant insert (id, user_id, at, mode, n, up, down, challenge, challenge_ok, target),
      update (n, mode, up, down, challenge, challenge_ok, target) on public.sets to authenticated;

-- ───────────────────────── 6. leaves(휴가권) ─────────────────────────
-- 클라이언트만: 시작일은 오늘(KST)만, 그달 2장까지. 고치기(값이 바뀌는 update)·지우기 거부.
-- 값이 같은 update는 허용한다(옛 화면 pushLeave의 upsert가 충돌 시 같은 값으로 update하기 때문).
create or replace function public.leaves_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  used int;
begin
  if current_user not in ('authenticated', 'anon') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'INSERT' then
    -- 이미 있는 휴가권을 다시 올리는 경우(upsert의 insert 단계 — insert 트리거는 충돌 판정보다 먼저 돈다):
    -- 새로 쓰는 것이 아니므로 검사하지 않는다. 충돌 처리(do nothing / 같은 값 update)가 이어진다.
    if exists (select 1 from public.leaves l where l.user_id = new.user_id and l.start_day = new.start_day) then
      return new;
    end if;
    if new.start_day is distinct from today then
      raise exception '휴가권은 오늘(%)만 쓸 수 있습니다', today using errcode = '22023';
    end if;
    select count(*) into used from public.leaves l
      where l.user_id = new.user_id and date_trunc('month', l.start_day) = date_trunc('month', new.start_day);
    if used >= 2 then
      raise exception '휴가권은 한 달에 2장까지입니다' using errcode = '22023';
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if (new.user_id, new.start_day) is distinct from (old.user_id, old.start_day) then
      raise exception '휴가권은 고칠 수 없습니다' using errcode = '42501';
    end if;
    return new;
  else
    raise exception '휴가권은 지울 수 없습니다' using errcode = '42501';
  end if;
end $$;
revoke all on function public.leaves_guard() from public, anon, authenticated;
drop trigger if exists leaves_guard on public.leaves;
create trigger leaves_guard before insert or update or delete on public.leaves
  for each row execute function public.leaves_guard();
revoke delete on public.leaves from authenticated;

-- ───────────────────────── 7. sick_leaves(부상 휴가) ─────────────────────────
-- 1년(같은 해)에 1번, 평일 최대 30일(30일을 넘는 부분은 game.js가 계산에서 무시). end_day가 없으면 30일까지.
create table if not exists public.sick_leaves (
  user_id uuid not null references auth.users on delete cascade,
  start_day date not null,
  end_day date,
  created_at timestamptz not null default now(),
  primary key (user_id, start_day)
);
alter table public.sick_leaves drop constraint if exists sick_leaves_end_after_start;
alter table public.sick_leaves add constraint sick_leaves_end_after_start check (end_day is null or end_day >= start_day);

alter table public.sick_leaves enable row level security;
revoke all on public.sick_leaves from public, anon, authenticated;
grant select on public.sick_leaves to authenticated;
grant insert (user_id, start_day, end_day), update (end_day) on public.sick_leaves to authenticated;
drop policy if exists own_sick_leaves on public.sick_leaves;
create policy own_sick_leaves on public.sick_leaves for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 클라이언트만: 시작일은 오늘만, 같은 해에 1번. end_day는 오늘 이후로만 정할 수 있고,
-- 이미 지난날로 끝난 부상 휴가는 다시 고칠 수 없다(지난 계산이 바뀌므로). 지우기 금지.
create or replace function public.sick_leaves_guard() returns trigger
language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
  elsif tg_op = 'UPDATE' then
    new.created_at := old.created_at;
  end if;
  if current_user not in ('authenticated', 'anon') then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'INSERT' then
    -- 이미 있는 부상 휴가를 다시 올리는 경우(upsert의 insert 단계): 새 행이 아니므로 검사하지 않는다. 지우기가 막혀 있어 경합도 없다.
    if exists (select 1 from public.sick_leaves s where s.user_id = new.user_id and s.start_day = new.start_day) then
      return new;
    end if;
    if new.start_day is distinct from today then
      raise exception '부상 휴가는 오늘(%)부터만 시작할 수 있습니다', today using errcode = '22023';
    end if;
    if new.end_day is not null and new.end_day < today then
      raise exception '부상 휴가 끝나는 날은 오늘 이후여야 합니다' using errcode = '22023';
    end if;
    if exists (select 1 from public.sick_leaves s
               where s.user_id = new.user_id and extract(year from s.start_day) = extract(year from new.start_day)) then
      raise exception '부상 휴가는 1년에 1번입니다' using errcode = '22023';
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if (new.user_id, new.start_day) is distinct from (old.user_id, old.start_day) then
      raise exception '부상 휴가 시작일은 고칠 수 없습니다' using errcode = '42501';
    end if;
    if old.end_day is not null and old.end_day < today and new.end_day is distinct from old.end_day then
      raise exception '이미 끝난 부상 휴가는 고칠 수 없습니다' using errcode = '42501';
    end if;
    if new.end_day is distinct from old.end_day and new.end_day is not null and new.end_day < today then
      raise exception '부상 휴가 끝나는 날은 오늘 이후여야 합니다' using errcode = '22023';
    end if;
    return new;
  else
    raise exception '부상 휴가는 지울 수 없습니다' using errcode = '42501';
  end if;
end $$;
revoke all on function public.sick_leaves_guard() from public, anon, authenticated;
drop trigger if exists sick_leaves_guard on public.sick_leaves;
create trigger sick_leaves_guard before insert or update or delete on public.sick_leaves
  for each row execute function public.sick_leaves_guard();

-- ───────────────────────── 8. 주간 순위 ─────────────────────────
-- 닫힌 주(다음 주 화요일 00:00 KST + 10분 여유)는 처음 불릴 때 스냅샷으로 고정한다.
-- 10분 여유: 닫히기 직전 세트의 rescore(웹훅, 비동기)가 끝난 뒤에 찍기 위해서다.
-- week_snapshots는 「찍었음」 표시 — 참가자가 0명인 주도 찍은 뒤에는 다시 계산하지 않는다
-- (닫힌 주에 첫 로그인 가져오기가 들어와도 스냅샷은 바뀌지 않는다, 설계 2-2절).
create table if not exists public.week_results (
  week date not null,
  user_id uuid not null references auth.users on delete cascade,
  xp int not null,
  place int not null,                 -- 같은 xp는 같은 순위(rank())
  reached_at timestamptz,             -- 동점 순서: 그 주에 마지막으로 xp가 오른 세트 시각(먼저 도달한 사람이 앞)
  primary key (week, user_id)
);
create table if not exists public.week_snapshots (
  week date primary key,
  taken_at timestamptz not null default now()
);
alter table public.week_results enable row level security;
alter table public.week_snapshots enable row level security;
revoke all on public.week_results, public.week_snapshots from public, anon, authenticated;
drop trigger if exists week_results_no_truncate on public.week_results;
create trigger week_results_no_truncate before truncate on public.week_results
  for each statement execute function public.forbid_truncate();
drop trigger if exists week_snapshots_no_truncate on public.week_snapshots;
create trigger week_snapshots_no_truncate before truncate on public.week_snapshots
  for each statement execute function public.forbid_truncate();

-- 반환형이 바뀌므로 지우고 다시 만든다.
drop function if exists public.leaderboard(date);
create function public.leaderboard(week_start date)
returns table (uid uuid, nickname text, rank_label text, hobong int, badge text, xp bigint, reached_at timestamptz, is_me boolean)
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
      select q.uid, q.nickname, q.rank_label, q.hobong, q.badge, q.xp, q.reached_at, q.is_me from (
        select p.id as uid, p.nickname, p.rank_label, p.hobong, p.badge, r.xp::bigint as xp, r.reached_at,
               coalesce(p.id = me, false) as is_me
        from public.week_results r join public.profiles p on p.id = r.user_id
        where r.week = wk
        union all
        select p.id, p.nickname, p.rank_label, p.hobong, p.badge, 0::bigint, null::timestamptz, true
        from public.profiles p
        where p.id = me and not exists (select 1 from public.week_results r where r.week = wk and r.user_id = me)
      ) q
      order by q.xp desc, q.reached_at asc nulls last, q.nickname, q.uid;
    return;
  end if;

  -- 열린 주(지난 주가 닫히기 전 포함): 서버 sets.xp의 단순 합(하루 3세트·주 5일 규칙은 rescore가 xp에 이미 반영)
  return query
    select p.id, p.nickname, p.rank_label, p.hobong, p.badge, coalesce(a.xp, 0)::bigint, a.reached_at,
           coalesce(p.id = me, false)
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

-- ───────────────────────── 9. 재계산 잠금 ─────────────────────────
-- Edge Function rescore가 한 트랜잭션 안에서 맨 먼저 부른다: 같은 사람에 대한 동시 재계산을 줄 세운다.
-- 키 공간: bigint 한 개(hashtext) — supply_of(7101,1)·leaderboard(7102,주)의 int 두 개 키와 겹치지 않는다.
create or replace function public.rescore_lock(target uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext(target::text));
end $$;
revoke all on function public.rescore_lock(uuid) from public, anon, authenticated;
grant execute on function public.rescore_lock(uuid) to service_role;

commit;

-- ───────────────────────── 적용 뒤 확인 질의(주석 — 필요한 것만 골라 실행) ─────────────────────────
-- 표 권한(열 단위 포함): authenticated는 sets에 xp 쓰기가 없어야 하고, profiles는 nickname만 update.
--   select table_name, privilege_type, column_name from information_schema.column_privileges
--   where grantee = 'authenticated' and table_schema = 'public' and table_name in ('sets','profiles','sick_leaves')
--   order by 1, 2, 3;
--   select table_name, grantee, privilege_type from information_schema.role_table_grants
--   where table_schema = 'public' and grantee in ('anon','authenticated') order by 1, 2, 3;
-- 함수 실행 권한:
--   select p.proname, r.rolname, has_function_privilege(r.rolname, p.oid, 'execute') as can_exec
--   from pg_proc p cross join (values ('anon'),('authenticated'),('service_role')) r(rolname)
--   where p.pronamespace = 'public'::regnamespace
--     and p.proname in ('supply_of','supply_days','leaderboard','rescore_lock') order by 1, 2;
-- 트리거 목록:
--   select event_object_table, trigger_name, action_timing, string_agg(event_manipulation, ',') as events
--   from information_schema.triggers where trigger_schema = 'public' group by 1, 2, 3 order by 1, 2;
-- 설정·공휴일:
--   select * from public.app_config;  select count(*) from public.holidays where day between '2027-01-01' and '2027-12-31'; -- 24
-- 보급 시험 호출(SQL Editor = postgres): 오늘 값과, supply_from 이후 평일이 빠짐없이 찼는지
--   select public.supply_of((now() at time zone 'Asia/Seoul')::date);
--   select public.supply_of(date '2026-12-26');   -- 토요일 → 10, 표에 안 들어감
--   select count(*) as rows, (select count(*) from generate_series(date '2026-12-21', (now() at time zone 'Asia/Seoul')::date, interval '1 day') x
--          where extract(isodow from x) < 6) as weekdays from public.supply_draw where day >= date '2026-12-21';
-- 순위(SQL Editor에서는 auth.uid()가 null이라 is_me가 모두 false):
--   select * from public.leaderboard((now() at time zone 'Asia/Seoul')::date);
