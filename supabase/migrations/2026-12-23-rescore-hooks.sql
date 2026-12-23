-- 철봉부대 — rescore 호출 트리거·매일 재계산 (2026-12-23)
--
-- 계획 Task 7. 대시보드 Database Webhooks(행마다 한 번 호출) 대신 「문장 단위 트리거」로 rescore Edge Function을 부른다.
--   - 한 문장(예: 첫 로그인 때 세트 200개 한꺼번에 올리기)에 사람마다 한 번만 부른다. 행 단위 웹훅이면 200번 부른다.
--   - rescore가 xp만 고친 sets 갱신은 트리거 단계에서 건너뛴다 — 다시 부르지 않으므로 반복이 생기지 않는다.
-- 전제: 2026-12-23-rule-v2.sql 적용, rescore 함수 배포(supabase/functions/rescore/README.md).
-- Supabase SQL Editor에서 통째로 실행한다. 다시 실행해도 안전하다(create or replace / drop ... if exists / 일정은 지우고 다시 만듦).
--
-- 비밀값은 이 파일에 넣지 않는다. Supabase Vault에 두 개를 먼저 넣는다(README 「Vault」):
--   rescore_url    = https://<프로젝트 ref>.supabase.co/functions/v1/rescore
--   rescore_secret = DB 안에서 만든다: select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'), 'rescore_secret');
--                    (함수는 RESCORE_SECRET 환경 변수가 없으면 이 Vault 값을 읽는다 — 사람이 값을 보거나 옮겨 적지 않는다)
-- Vault에 값이 없거나 호출 준비가 안 되면 경고(warning)만 남기고 클라이언트의 기록 저장은 그대로 성공시킨다
-- (기록을 잃는 것보다 경험치 계산이 늦는 편이 낫다 — 매일 재계산이 다음 날 채운다).

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ───────────────────────── 1. 호출 함수 ─────────────────────────
-- rescore_call(body): Vault에서 주소·비밀값을 읽어 rescore를 비동기로 부른다(pg_net은 트랜잭션이 커밋된 뒤 보낸다).
-- security definer: 클라이언트(authenticated)의 문장에서 불려도 Vault·pg_net을 쓸 수 있게. 클라이언트가 직접 부를 수는 없다.
create or replace function public.rescore_call(body jsonb, timeout_ms int default 5000) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  url text;
  sec text;
begin
  begin
    select s.decrypted_secret into url from vault.decrypted_secrets s where s.name = 'rescore_url';
    select s.decrypted_secret into sec from vault.decrypted_secrets s where s.name = 'rescore_secret';
    if url is null or sec is null or url = '' or sec = '' then
      raise warning 'rescore: Vault에 rescore_url·rescore_secret이 없어 재계산을 부르지 않았습니다';
      return false;
    end if;
    perform net.http_post(
      url := url,
      body := body,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-rescore-secret', sec),
      timeout_milliseconds := timeout_ms);
    return true;
  exception when others then
    -- 오류 문구에 비밀값이 들어가지 않도록 SQLSTATE만 남긴다
    raise warning 'rescore: 재계산 호출 실패(SQLSTATE %)', sqlstate;
    return false;
  end;
end $$;
revoke all on function public.rescore_call(jsonb, int) from public, anon, authenticated;

-- rescore_call_users(uids): 사람마다 {user_id} 한 번씩(중복은 부르기 전에 없앤다)
create or replace function public.rescore_call_users(uids uuid[]) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare
  u uuid;
  n int := 0;
begin
  for u in select distinct x from unnest(uids) x where x is not null order by 1 loop
    if public.rescore_call(jsonb_build_object('user_id', u)) then n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.rescore_call_users(uuid[]) from public, anon, authenticated;

-- ───────────────────────── 2. 문장 단위 트리거 ─────────────────────────
-- 전이 표(transition table)는 트리거 하나에 사건 하나만 받으므로 사건마다 트리거를 따로 둔다.
-- 트리거 함수도 security definer(전이 표 읽기 + rescore_call_users 실행). current_user를 쓰지 않으므로 definer여도 무해하다.
-- 본문은 예외를 경고로 바꾼다 — 호출 경로의 결함 때문에 클라이언트의 기록 저장이 실패하면 안 된다(경험치는 매일 재계산이 채운다).

-- sets: 넣기·지우기는 그 행들의 사람, 고치기는 xp 말고 다른 열이 바뀐 행의 사람만(xp만 바뀐 행 = rescore가 쓴 것)
-- 별칭은 열 이름과 겹치지 않게 nr·orw로 쓴다(sets에 n 열이 있어 별칭 n이면 to_jsonb(n)이 모호해 트리거가 실패한다 — 시험이 잡음)
create or replace function public.rescore_hook_sets() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if tg_op = 'INSERT' then
      perform public.rescore_call_users(array(select nr.user_id from new_rows nr));
    elsif tg_op = 'DELETE' then
      perform public.rescore_call_users(array(select orw.user_id from old_rows orw));
    else
      perform public.rescore_call_users(array(
        select nr.user_id from new_rows nr left join old_rows orw on orw.id = nr.id
        where orw.id is null or (to_jsonb(nr) - 'xp') is distinct from (to_jsonb(orw) - 'xp')
        union
        select orw.user_id from old_rows orw left join new_rows nr on nr.id = orw.id
        where nr.id is null or (to_jsonb(nr) - 'xp') is distinct from (to_jsonb(orw) - 'xp')));
    end if;
  exception when others then
    raise warning 'rescore: 호출 트리거 실패(SQLSTATE %) — 기록 저장은 계속한다', sqlstate;
  end;
  return null;
end $$;
revoke all on function public.rescore_hook_sets() from public, anon, authenticated;

drop trigger if exists rescore_sets_ins on public.sets;
drop trigger if exists rescore_sets_upd on public.sets;
drop trigger if exists rescore_sets_del on public.sets;
create trigger rescore_sets_ins after insert on public.sets
  referencing new table as new_rows for each statement execute function public.rescore_hook_sets();
create trigger rescore_sets_upd after update on public.sets
  referencing old table as old_rows new table as new_rows for each statement execute function public.rescore_hook_sets();
create trigger rescore_sets_del after delete on public.sets
  referencing old table as old_rows for each statement execute function public.rescore_hook_sets();

-- leaves(휴가권): 넣기만(고치기·지우기는 rule-v2 트리거가 막는다. 같은 값 upsert의 update는 값이 안 바뀌므로 부를 필요 없음)
create or replace function public.rescore_hook_leaves() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform public.rescore_call_users(array(select nr.user_id from new_rows nr));
  exception when others then
    raise warning 'rescore: 호출 트리거 실패(SQLSTATE %) — 기록 저장은 계속한다', sqlstate;
  end;
  return null;
end $$;
revoke all on function public.rescore_hook_leaves() from public, anon, authenticated;

drop trigger if exists rescore_leaves_ins on public.leaves;
create trigger rescore_leaves_ins after insert on public.leaves
  referencing new table as new_rows for each statement execute function public.rescore_hook_leaves();

-- sick_leaves(부상 휴가): 넣기, 그리고 값이 실제로 바뀐 고치기(끝내기)
create or replace function public.rescore_hook_sick() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  begin
    if tg_op = 'INSERT' then
      perform public.rescore_call_users(array(select nr.user_id from new_rows nr));
    else
      perform public.rescore_call_users(array(
        select nr.user_id from new_rows nr
        join old_rows orw on orw.user_id = nr.user_id and orw.start_day = nr.start_day
        where to_jsonb(nr) is distinct from to_jsonb(orw)
        union
        select nr.user_id from new_rows nr
        where not exists (select 1 from old_rows orw where orw.user_id = nr.user_id and orw.start_day = nr.start_day)));
    end if;
  exception when others then
    raise warning 'rescore: 호출 트리거 실패(SQLSTATE %) — 기록 저장은 계속한다', sqlstate;
  end;
  return null;
end $$;
revoke all on function public.rescore_hook_sick() from public, anon, authenticated;

drop trigger if exists rescore_sick_ins on public.sick_leaves;
drop trigger if exists rescore_sick_upd on public.sick_leaves;
create trigger rescore_sick_ins after insert on public.sick_leaves
  referencing new table as new_rows for each statement execute function public.rescore_hook_sick();
create trigger rescore_sick_upd after update on public.sick_leaves
  referencing old table as old_rows new table as new_rows for each statement execute function public.rescore_hook_sick();

-- ───────────────────────── 3. 매일 전원 재계산 ─────────────────────────
-- 호봉(감봉)·휘장은 날이 지나기만 해도 바뀐다. 기록이 없는 사람에게는 트리거가 돌지 않으므로 매일 한 번 전원을 다시 계산한다.
-- 자정 직전 「내일」 세트의 보급 미정도 여기서 채워진다. 00:10 KST = 15:10 UTC(pg_cron은 UTC).
create or replace function public.rescore_daily() returns boolean
language plpgsql volatile security definer set search_path = '' as $$
begin
  return public.rescore_call(jsonb_build_object('all', true), 120000);
end $$;
revoke all on function public.rescore_daily() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'rescore-daily';
  perform cron.schedule('rescore-daily', '10 15 * * *', 'select public.rescore_daily()');
end $$;

-- ───────────────────────── 적용 뒤 확인 질의(주석) ─────────────────────────
-- 트리거: 여섯 개(sets 3, leaves 1, sick_leaves 2), 모두 STATEMENT
--   select event_object_table, trigger_name, action_timing, event_manipulation, action_orientation
--   from information_schema.triggers where trigger_name like 'rescore_%' order by 1, 2;
-- 일정: 한 줄
--   select jobid, jobname, schedule, command from cron.job where jobname = 'rescore-daily';
-- Vault: 두 이름이 있는지만(값은 보지 않는다)
--   select name from vault.decrypted_secrets where name in ('rescore_url', 'rescore_secret');
-- 호출 결과(pg_net): 최근 응답
--   select id, status_code, left(content, 200) from net._http_response order by id desc limit 5;
-- 바로 한 번 전원 재계산:  select public.rescore_daily();
