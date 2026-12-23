-- 턱걸이 박자 카운터 — 표·접근 규칙·순위표. Supabase SQL Editor에서 한 번 실행한다(다시 실행해도 안전).
-- 주의: migrations/2026-12-23-rule-v2.sql을 적용한 뒤에는 이 파일을 다시 실행하지 말 것 — 아래 표 단위 grant가
-- sets.xp 쓰기 권한을 클라이언트에 되돌려 주고, leaderboard 반환형이 달라 중간에 오류가 난다. 새 DB는 이 파일 → migrations/ 순서.
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  nickname text not null check (char_length(nickname) between 1 and 12),
  rank_label text,
  created_at timestamptz not null default now()
);
create table if not exists public.sets (
  id uuid primary key,
  user_id uuid not null references auth.users on delete cascade,
  at timestamptz not null,
  mode text not null check (mode in ('test', 'train')),
  n int not null check (n between 0 and 100),
  up numeric, down numeric,
  challenge boolean not null default false,
  challenge_ok boolean not null default false,
  target int,
  xp int not null check (xp between 0 and 50),
  created_at timestamptz not null default now()
);
create index if not exists sets_user_at on public.sets (user_id, at);
create table if not exists public.leaves (
  user_id uuid not null references auth.users on delete cascade,
  start_day date not null,
  primary key (user_id, start_day)
);

-- 새 프로젝트는 표 권한을 자동으로 주지 않는다. 로그인 사용자에게만 주고, 행 범위는 아래 접근 규칙이 제한한다.
revoke all on public.profiles, public.sets, public.leaves from anon;
revoke truncate, references, trigger on public.profiles, public.sets, public.leaves from authenticated;
grant select, insert, update, delete on public.profiles, public.sets, public.leaves to authenticated;

alter table public.profiles enable row level security;
alter table public.sets enable row level security;
alter table public.leaves enable row level security;

drop policy if exists own_profile on public.profiles;
create policy own_profile on public.profiles for all to authenticated using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists own_sets on public.sets;
create policy own_sets on public.sets for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists own_leaves on public.leaves;
create policy own_leaves on public.leaves for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 주간 순위: 이번 주 기록이 있는 사람의 별명·계급 문자열·주간 경험치만 내보낸다. 하루 3세트 한도를 서버에서도 적용한다.
create or replace function public.leaderboard(week_start date)
returns table (nickname text, rank_label text, xp bigint, is_me boolean)
language sql stable security definer set search_path = '' as $$
  with w as (
    -- 어느 날짜를 받아도 그 주 월요일로 맞춘다(date_trunc('week')는 월요일 시작)
    select date_trunc('week', week_start::timestamp)::date as d
  ), s as (
    select t.user_id, t.xp,
           row_number() over (partition by t.user_id, (t.at at time zone 'Asia/Seoul')::date order by t.at, t.id) as rn
    from public.sets t, w
    where t.at >= (w.d::timestamp at time zone 'Asia/Seoul')
      and t.at <  ((w.d + 7)::timestamp at time zone 'Asia/Seoul')
      and t.n > 0
  )
  select p.nickname, p.rank_label,
         coalesce(sum(s.xp) filter (where s.rn <= 3), 0)::bigint as xp,
         p.id = auth.uid() as is_me
  from public.profiles p left join s on s.user_id = p.id
  group by p.id, p.nickname, p.rank_label
  having count(s.user_id) > 0 or p.id = auth.uid() -- 이번 주 기록이 있는 사람만(나는 기록이 없어도 보임)
  order by xp desc, p.nickname;
$$;
revoke all on function public.leaderboard(date) from public, anon;
grant execute on function public.leaderboard(date) to authenticated;

-- 순위표에 나가는 계급 문자열 길이 제한(다시 실행해도 안전)
alter table public.profiles drop constraint if exists rank_label_len;
alter table public.profiles add constraint rank_label_len check (rank_label is null or char_length(rank_label) <= 20);
