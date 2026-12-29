-- 철봉부대 — 이야기 반응(좋아요·하이프·슈퍼챗) 서버 표와 함수 (2026-12-29)
--
-- 사용자 지시(2026-12-29): 「반응을 볼 수 있는 기능(좋아요, 하이프, 슈퍼챗[실제 돈은 아니고 기분만, 1주일에 1번만 쓸 수 있음])도 추가하자.
--   네이버, 다음의 웹소설 체계를 벤치마킹하라. 이건 별도 시스템으로 운영하라.」
-- 별도 시스템: 이야기 원고·댓글(2026-12-29-story.sql)과 표·함수를 나눈다. 경험치·마일리지·보급과도 잇지 않는다(점수가 오르내리지 않는다).
-- 반응 셋
--   좋아요(like)  화마다 한 사람 한 번, 다시 누르면 취소. 「재밌었다」 (웹툰·웹소설 회차 좋아요)
--   하이프(hype)  화마다 한 사람 한 번, 다시 누르면 취소. 「다음 화 빨리」 (연재 독촉)
--   슈퍼챗        주(월~일, 한국 시간)에 한 사람 한 번. 40자 한 줄 메시지가 그 화 밑에 강조되어 남는다. 돈은 오가지 않는다.
--                 쓰면 취소·수정할 수 없다(한 주 한 번이라는 무게를 지키려고). 다음 주 월요일 0시(KST)에 다시 쓸 수 있다.
-- 하는 일
--   표 story_reactions, story_superchats. RLS를 켜고 정책을 두지 않는다 + 표 권한을 모두 거둔다 → 직접 조회·쓰기 불가.
--   함수(security definer, search_path = '', 로그인 필수 — 열린 화만):
--     story_reaction_list()            열린 화마다 {id, likes, hypes, superchats} — 목록 화면용
--     story_reactions(eid)             그 화 {likes, hypes, my_like, my_hype, superchat_used} — superchat_used = 이번 주에 이미 씀
--     story_react(eid, kind, on_)      좋아요·하이프 켜기/끄기 → story_reactions(eid)와 같은 한 행
--     story_superchats(eid)            그 화 슈퍼챗 {id, nickname, body, created_at, is_mine} 오래된 순
--     story_superchat_add(eid, body)   슈퍼챗 쓰기 → 새 id. 앞뒤 공백 뺀 1~40자, 이번 주에 이미 썼으면 P0001
--   별명은 profiles.nickname(없으면 「부대원」). 남의 user_id는 내보내지 않는다.
-- 다시 실행해도 안전하다(create table if not exists, drop function if exists → create). 한 트랜잭션.
-- 적용 순서: 2026-12-29-story.sql 다음. 화면은 함수가 없으면(PGRST202) 반응 줄만 숨긴다.
-- 되돌리기: drop function if exists public.story_reaction_list(), public.story_reactions(text), public.story_react(text, text, boolean),
--   public.story_superchats(text), public.story_superchat_add(text, text); drop table if exists public.story_reactions, public.story_superchats;

-- 2026-12-29 오후: 「열린 화」는 story.sql의 story_can_read(eid)로 거른다(날짜 연재 + 오늘 한 세트면 다음 한 화 먼저). story.sql을 먼저 적용한다.
begin;

create table if not exists public.story_reactions (
  episode_id text not null references public.story_episodes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('like', 'hype')),
  created_at timestamptz not null default now(),
  primary key (episode_id, user_id, kind)
);
create table if not exists public.story_superchats (
  id bigint generated always as identity primary key,
  episode_id text not null references public.story_episodes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  week_start date not null,
  body text not null check (char_length(body) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (user_id, week_start)
);
create index if not exists story_superchats_ep_at on public.story_superchats (episode_id, created_at);

alter table public.story_reactions enable row level security;
alter table public.story_superchats enable row level security;
revoke all on public.story_reactions, public.story_superchats from public, anon, authenticated;

-- 이번 주 월요일(한국 시간). date_trunc('week')는 월요일에서 자른다
drop function if exists public.story_week_kst();
create function public.story_week_kst()
returns date
language sql stable set search_path = '' as $$
  select (date_trunc('week', (now() at time zone 'Asia/Seoul')))::date;
$$;
revoke all on function public.story_week_kst() from public, anon, authenticated;

drop function if exists public.story_reaction_list();
create function public.story_reaction_list()
returns table (id text, likes bigint, hypes bigint, superchats bigint)
language sql stable security definer set search_path = '' as $$
  select e.id,
         (select count(*) from public.story_reactions r where r.episode_id = e.id and r.kind = 'like') as likes,
         (select count(*) from public.story_reactions r where r.episode_id = e.id and r.kind = 'hype') as hypes,
         (select count(*) from public.story_superchats s where s.episode_id = e.id) as superchats
  from public.story_episodes e
  where public.story_can_read(e.id)
  order by e.season, e.ep;
$$;

drop function if exists public.story_reactions(text);
create function public.story_reactions(eid text)
returns table (likes bigint, hypes bigint, my_like boolean, my_hype boolean, superchat_used boolean)
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.story_reactions r where r.episode_id = e.id and r.kind = 'like'),
         (select count(*) from public.story_reactions r where r.episode_id = e.id and r.kind = 'hype'),
         exists (select 1 from public.story_reactions r where r.episode_id = e.id and r.kind = 'like' and r.user_id = auth.uid()),
         exists (select 1 from public.story_reactions r where r.episode_id = e.id and r.kind = 'hype' and r.user_id = auth.uid()),
         exists (select 1 from public.story_superchats s where s.user_id = auth.uid() and s.week_start = public.story_week_kst())
  from public.story_episodes e
  where e.id = eid and public.story_can_read(e.id);
$$;

drop function if exists public.story_react(text, text, boolean);
create function public.story_react(eid text, kind text, on_ boolean)
returns table (likes bigint, hypes bigint, my_like boolean, my_hype boolean, superchat_used boolean)
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'story_react: 로그인이 필요합니다' using errcode = '42501'; end if;
  if kind is null or kind not in ('like', 'hype') then
    raise exception 'story_react: 반응 종류가 틀렸습니다' using errcode = '22023';
  end if;
  if not exists (select 1 from public.story_episodes e where e.id = eid and public.story_can_read(e.id)) then
    raise exception 'story_react: 열린 화가 아닙니다' using errcode = '22023';
  end if;
  if on_ then
    insert into public.story_reactions (episode_id, user_id, kind) values (eid, me, story_react.kind)
    on conflict do nothing;
  else
    delete from public.story_reactions r where r.episode_id = eid and r.user_id = me and r.kind = story_react.kind;
  end if;
  return query select * from public.story_reactions(eid);
end;
$$;

drop function if exists public.story_superchats(text);
create function public.story_superchats(eid text)
returns table (id bigint, nickname text, body text, created_at timestamptz, is_mine boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, coalesce(p.nickname, '부대원') as nickname, s.body, s.created_at, s.user_id = auth.uid() as is_mine
  from public.story_superchats s
  join public.story_episodes e on e.id = s.episode_id and public.story_can_read(e.id)
  left join public.profiles p on p.id = s.user_id
  where s.episode_id = eid and auth.uid() is not null
  order by s.created_at, s.id;
$$;

drop function if exists public.story_superchat_add(text, text);
create function public.story_superchat_add(eid text, body text)
returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  b text := btrim(coalesce(body, ''));
  wk date := public.story_week_kst();
  new_id bigint;
begin
  if me is null then raise exception 'story_superchat_add: 로그인이 필요합니다' using errcode = '42501'; end if;
  if char_length(b) < 1 or char_length(b) > 40 then
    raise exception 'story_superchat_add: 슈퍼챗은 1~40자입니다' using errcode = '22023';
  end if;
  if not exists (select 1 from public.story_episodes e where e.id = eid and public.story_can_read(e.id)) then
    raise exception 'story_superchat_add: 열린 화가 아닙니다' using errcode = '22023';
  end if;
  if exists (select 1 from public.story_superchats s where s.user_id = me and s.week_start = wk) then
    raise exception 'story_superchat_add: 이번 주 슈퍼챗을 이미 썼습니다' using errcode = 'P0001';
  end if;
  insert into public.story_superchats (episode_id, user_id, week_start, body) values (eid, me, wk, b) returning id into new_id;
  return new_id;
exception when unique_violation then
  raise exception 'story_superchat_add: 이번 주 슈퍼챗을 이미 썼습니다' using errcode = 'P0001';
end;
$$;

revoke all on function public.story_reaction_list(), public.story_reactions(text), public.story_react(text, text, boolean),
  public.story_superchats(text), public.story_superchat_add(text, text) from public, anon;
grant execute on function public.story_reaction_list(), public.story_reactions(text), public.story_react(text, text, boolean),
  public.story_superchats(text), public.story_superchat_add(text, text) to authenticated;
-- story_week_kst는 security definer 함수 안(소유자 권한)에서만 부른다 — authenticated에게 주지 않는다

commit;

-- 확인 질의(적용 뒤 SQL Editor에서): 함수 5개(+ story_week_kst), 표 권한 없음
-- select routine_name from information_schema.routines where routine_schema = 'public' and routine_name like 'story%' order by 1;
-- select grantee, table_name, privilege_type from information_schema.role_table_grants
--   where table_schema = 'public' and table_name in ('story_reactions', 'story_superchats') and grantee in ('anon', 'authenticated');  -- 0행
