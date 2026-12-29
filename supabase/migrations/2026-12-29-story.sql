-- 철봉부대 — 이야기(연재) 읽기·회차 댓글 서버 표와 함수 (2026-12-29)
--
-- 설계: docs/superpowers/specs/2026-12-23-ui-redesign-design.md 10절(이야기) + 10-1절(회차 댓글, 2026-12-29 사용자 결정).
-- 사용자 결정(2026-12-29): 시범 기간에는 올린 화(published)를 로그인한 부대원 모두에게 연다(호봉 잠금은 시즌을 다 쓴 뒤).
--   회차마다 댓글을 단다. 그 화를 볼 수 있는 사람만 그 화 댓글을 보고 쓴다(시범 기간에는 로그인한 부대원 전원).
-- 원고는 공개 저장소에 넣지 않는다(미리 읽기 방지). 이 파일은 표·함수만 만들고, 원고는 비공개 저장소에서 따로 insert한다.
-- 하는 일
--   표 story_episodes(원고), story_comments(댓글). 둘 다 RLS를 켜고 정책을 두지 않는다 + 표 권한을 모두 거둔다 → 직접 조회·쓰기 불가.
--   함수(security definer, search_path = '', 로그인 필수 — auth.uid()가 null이면 빈 결과·예외):
--     story_series()               시즌 제목·작가 이름·작가 소개(작가 팬덤 — 화 끝에 작가 이름과 「작가의 말」을 붙인다)
--     story_list()                 열린 화 목록 {id, season, ep, title, comments, last_comment_at, published_at}
--     story_read(eid)              열린 화 본문 {id, season, ep, title, body, author_note}
--     story_comments(eid)          그 화 댓글 {id, nickname, body, created_at, is_mine} 오래된 순
--     story_comment_add(eid, body) 댓글 쓰기 → 새 id. 앞뒤 공백 뺀 1~200자, 같은 사람 10초에 1개·하루 30개까지
--     story_comment_delete(cid)    내 댓글 지우기 → 지웠으면 true
--   별명은 profiles.nickname(없으면 「부대원」). 남의 user_id는 내보내지 않는다.
-- 다시 실행해도 안전하다(create table if not exists, drop function if exists → create). 한 트랜잭션.
-- 적용 순서: (1) 이 SQL(SQL Editor) → 맨 끝 확인 질의 (2) 원고 insert(비공개 저장소) (3) 화면 배포(PU_BUILD 20261229a).
--   화면은 함수가 없으면(PGRST202) 「이야기 준비 중」만 보인다 — 순서가 바뀌어도 깨지지 않는다.
-- 반응(좋아요·하이프·슈퍼챗)은 별도 시스템 — 2026-12-29-story-reactions.sql. 이 파일 다음에 적용한다.
-- 되돌리기: drop function if exists public.story_series(), public.story_list(), public.story_read(text), public.story_comments(text),
--   public.story_comment_add(text, text), public.story_comment_delete(bigint); drop table if exists public.story_comments, public.story_episodes, public.story_series;

begin;

create table if not exists public.story_episodes (
  id text primary key check (id ~ '^s[0-9]+-[0-9]{2}$'),
  season int not null check (season between 1 and 99),
  ep int not null check (ep between 0 and 99),
  title text not null check (char_length(title) between 1 and 60),
  body text not null check (char_length(body) between 1 and 20000),
  author_note text check (author_note is null or char_length(author_note) <= 1000),
  published boolean not null default false,
  published_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (season, ep)
);
alter table public.story_episodes add column if not exists author_note text
  check (author_note is null or char_length(author_note) <= 1000);
-- 올린 날짜(목록에 보인다). 처음 열 때(published를 true로 바꿀 때) now()로 적는다 — 원고를 고쳐도 바뀌지 않는다
alter table public.story_episodes add column if not exists published_at timestamptz not null default now();
create table if not exists public.story_series (
  season int primary key check (season between 1 and 99),
  title text not null check (char_length(title) between 1 and 60),
  author text not null check (char_length(author) between 1 and 30),
  author_bio text check (author_bio is null or char_length(author_bio) <= 300)
);
create table if not exists public.story_comments (
  id bigint generated always as identity primary key,
  episode_id text not null references public.story_episodes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 200),
  created_at timestamptz not null default now()
);
create index if not exists story_comments_ep_at on public.story_comments (episode_id, created_at);
create index if not exists story_comments_user_at on public.story_comments (user_id, created_at);

alter table public.story_episodes enable row level security;
alter table public.story_comments enable row level security;
alter table public.story_series enable row level security;
revoke all on public.story_episodes, public.story_comments, public.story_series from public, anon, authenticated;

drop function if exists public.story_series();
create function public.story_series()
returns table (season int, title text, author text, author_bio text)
language sql stable security definer set search_path = '' as $$
  select s.season, s.title, s.author, s.author_bio from public.story_series s
  where auth.uid() is not null order by s.season;
$$;

drop function if exists public.story_list();
create function public.story_list()
returns table (id text, season int, ep int, title text, comments bigint, last_comment_at timestamptz, published_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.id, e.season, e.ep, e.title,
         count(c.id) as comments, max(c.created_at) as last_comment_at, e.published_at
  from public.story_episodes e
  left join public.story_comments c on c.episode_id = e.id
  where e.published and auth.uid() is not null
  group by e.id, e.season, e.ep, e.title, e.published_at
  order by e.season, e.ep;
$$;

drop function if exists public.story_read(text);
create function public.story_read(eid text)
returns table (id text, season int, ep int, title text, body text, author_note text)
language sql stable security definer set search_path = '' as $$
  select e.id, e.season, e.ep, e.title, e.body, e.author_note
  from public.story_episodes e
  where e.id = eid and e.published and auth.uid() is not null;
$$;

drop function if exists public.story_comments(text);
create function public.story_comments(eid text)
returns table (id bigint, nickname text, body text, created_at timestamptz, is_mine boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, coalesce(p.nickname, '부대원') as nickname, c.body, c.created_at, c.user_id = auth.uid() as is_mine
  from public.story_comments c
  join public.story_episodes e on e.id = c.episode_id and e.published
  left join public.profiles p on p.id = c.user_id
  where c.episode_id = eid and auth.uid() is not null
  order by c.created_at, c.id;
$$;

drop function if exists public.story_comment_add(text, text);
create function public.story_comment_add(eid text, body text)
returns bigint
language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  b text := btrim(coalesce(body, ''));
  new_id bigint;
begin
  if me is null then raise exception 'story_comment_add: 로그인이 필요합니다' using errcode = '42501'; end if;
  if char_length(b) < 1 or char_length(b) > 200 then
    raise exception 'story_comment_add: 댓글은 1~200자입니다' using errcode = '22023';
  end if;
  if not exists (select 1 from public.story_episodes e where e.id = eid and e.published) then
    raise exception 'story_comment_add: 열린 화가 아닙니다' using errcode = '22023';
  end if;
  if exists (select 1 from public.story_comments c where c.user_id = me and c.created_at > now() - interval '10 seconds') then
    raise exception 'story_comment_add: 잠시 뒤에 다시 써 주세요' using errcode = 'P0001';
  end if;
  if (select count(*) from public.story_comments c where c.user_id = me and c.created_at > now() - interval '1 day') >= 30 then
    raise exception 'story_comment_add: 하루 30개까지 쓸 수 있습니다' using errcode = 'P0001';
  end if;
  insert into public.story_comments (episode_id, user_id, body) values (eid, me, b) returning id into new_id;
  return new_id;
end;
$$;

drop function if exists public.story_comment_delete(bigint);
create function public.story_comment_delete(cid bigint)
returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid(); n int;
begin
  if me is null then raise exception 'story_comment_delete: 로그인이 필요합니다' using errcode = '42501'; end if;
  delete from public.story_comments c where c.id = cid and c.user_id = me;
  get diagnostics n = row_count;
  return n > 0;
end;
$$;

revoke all on function public.story_series(), public.story_list(), public.story_read(text), public.story_comments(text),
  public.story_comment_add(text, text), public.story_comment_delete(bigint) from public, anon;
grant execute on function public.story_series(), public.story_list(), public.story_read(text), public.story_comments(text),
  public.story_comment_add(text, text), public.story_comment_delete(bigint) to authenticated;

commit;

-- 확인 질의(적용 뒤 SQL Editor에서): 함수 6개, 표 권한 없음
-- select routine_name from information_schema.routines where routine_schema = 'public' and routine_name like 'story%' order by 1;
-- select grantee, table_name, privilege_type from information_schema.role_table_grants
--   where table_schema = 'public' and table_name like 'story%' and grantee in ('anon', 'authenticated');  -- 0행이어야 한다
