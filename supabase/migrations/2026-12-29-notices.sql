-- 철봉부대 — 행정반 소식(부대 소식·실제 공지) 서버 표와 함수 (2026-12-29)
--
-- 설계: docs/superpowers/specs/2026-12-23-ui-redesign-design.md 11절(행정반 소식 — 예약 공개) + 11-1절(첫 화면 새 소식, 2026-12-29).
-- 사용자 지시(2026-12-29): 「새로운 소식(신규 연재, 행정반 소식 등)이 있으면 첫 화면에서 인지할 수 있도록 하자.」
-- 하는 일
--   표 unit_notices: kind 'unit'(부대 소식 — 세계관) / 'real'(실제 공지 — 규칙 변경·새 기능), 제목·본문, publish_at(예약 공개 시각).
--   RLS를 켜고 정책을 두지 않는다 + 표 권한을 모두 거둔다 → 직접 조회·쓰기 불가. 글은 대시보드 SQL로 넣는다(예약분 미리 넣기 가능).
--   함수 unit_notices() — publish_at <= now()인 글만, 최근 30건, 새것부터. 실제 공지는 로그인 전에도, 부대 소식은 로그인한 부대원만.
-- 다시 실행해도 안전하다. 한 트랜잭션.
-- 되돌리기: drop function if exists public.unit_notices(); drop table if exists public.unit_notices;

begin;

create table if not exists public.unit_notices (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('unit', 'real')),
  title text not null check (char_length(title) between 1 and 60),
  body text not null check (char_length(body) between 1 and 2000),
  publish_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists unit_notices_publish on public.unit_notices (publish_at desc);

alter table public.unit_notices enable row level security;
revoke all on public.unit_notices from public, anon, authenticated;

drop function if exists public.unit_notices();
create function public.unit_notices()
returns table (id bigint, kind text, title text, body text, publish_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select n.id, n.kind, n.title, n.body, n.publish_at
  from public.unit_notices n
  where n.publish_at <= now() and (n.kind = 'real' or auth.uid() is not null)
  order by n.publish_at desc, n.id desc
  limit 30;
$$;
revoke all on function public.unit_notices() from public;
grant execute on function public.unit_notices() to anon, authenticated;

commit;

-- 확인 질의: 표 권한 없음(0행)
-- select grantee, privilege_type from information_schema.role_table_grants
--   where table_schema = 'public' and table_name = 'unit_notices' and grantee in ('anon', 'authenticated');
