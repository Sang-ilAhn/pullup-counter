-- 철봉부대 — 이야기 조회수 서버 표와 함수 (2026-12-29)
--
-- 사용자 지시(2026-12-29): 「각 에피소드에 "댓글"만 있고, 조회수가 없다. 조회수가 댓글보다 더 중요한 지표 아닌가?」
-- 셈법: 화를 열면 1. 같은 사람이 같은 화를 30분 안에 다시 열면 세지 않는다(새로고침·앞뒤 이동으로 부풀지 않게).
--   조회수(views) = 센 횟수 합, 읽은 사람(readers) = 그 화를 한 번이라도 연 사람 수. 누가 읽었는지는 내보내지 않는다.
-- 하는 일
--   표 story_views(화·사람마다 한 줄: 센 횟수, 처음·마지막으로 센 시각). RLS 켜고 정책 없음 + 표 권한 모두 거둠.
--   함수(security definer, 로그인 필수, 열린 화만):
--     story_view(eid)       화를 열 때 부른다 → 그 화의 {views, readers}
--     story_view_list()     열린 화마다 {id, views, readers} — 목록 화면용
-- 적용 순서: 2026-12-29-story.sql 다음(story_episodes를 참조). 화면은 함수가 없으면 조회수만 숨긴다.
-- 다시 실행해도 안전하다. 한 트랜잭션.
-- 되돌리기: drop function if exists public.story_view(text), public.story_view_list(); drop table if exists public.story_views;

-- 2026-12-29 오후: 「열린 화」는 story.sql의 story_can_read(eid)로 거른다(날짜 연재 + 오늘 한 세트면 다음 한 화 먼저). story.sql을 먼저 적용한다.
begin;

create table if not exists public.story_views (
  episode_id text not null references public.story_episodes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  views int not null default 1 check (views >= 1),
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (episode_id, user_id)
);

alter table public.story_views enable row level security;
revoke all on public.story_views from public, anon, authenticated;

drop function if exists public.story_view(text);
create function public.story_view(eid text)
returns table (views bigint, readers bigint)
language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'story_view: 로그인이 필요합니다' using errcode = '42501'; end if;
  if not exists (select 1 from public.story_episodes e where e.id = eid and public.story_can_read(e.id)) then
    raise exception 'story_view: 열린 화가 아닙니다' using errcode = '22023';
  end if;
  insert into public.story_views as v (episode_id, user_id) values (eid, me)
  on conflict (episode_id, user_id) do update
    set views = v.views + 1, last_at = now()
    where v.last_at < now() - interval '30 minutes';
  return query select coalesce(sum(s.views), 0)::bigint, count(*)::bigint
    from public.story_views s where s.episode_id = eid;
end;
$$;

drop function if exists public.story_view_list();
create function public.story_view_list()
returns table (id text, views bigint, readers bigint)
language sql stable security definer set search_path = '' as $$
  select e.id, coalesce(sum(s.views), 0)::bigint, count(s.user_id)::bigint
  from public.story_episodes e
  left join public.story_views s on s.episode_id = e.id
  where public.story_can_read(e.id)
  group by e.id, e.season, e.ep
  order by e.season, e.ep;
$$;

revoke all on function public.story_view(text), public.story_view_list() from public, anon;
grant execute on function public.story_view(text), public.story_view_list() to authenticated;

commit;

-- 확인 질의: 표 권한 없음(0행)
-- select grantee, privilege_type from information_schema.role_table_grants
--   where table_schema = 'public' and table_name = 'story_views' and grantee in ('anon', 'authenticated');
