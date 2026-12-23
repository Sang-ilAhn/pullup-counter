# rescore — 서버 재계산 Edge Function

한 사람의 기록 전체를 `game.js`(화면과 같은 파일)로 다시 계산해 `sets.xp`와 `profiles`(hobong·badge·rank_label·unlocked)를 쓴다.
계획: `docs/superpowers/plans/2026-12-23-phase1-rule-v2-ui.md` Task 6·7.
SQL: `supabase/migrations/2026-12-23-rule-v2.sql`(표·함수, 먼저), `supabase/migrations/2026-12-23-rescore-hooks.sql`(호출 트리거·매일 재계산, 함수 배포 뒤).

| 파일 | 하는 일 |
|---|---|
| `index.ts` | 요청 확인(비밀 헤더) → 사람마다 계산 트랜잭션: `rescore_lock` → 읽기 → 계산 → 바뀐 것만 쓰기 |
| `compute.js` | DB 없는 계산(보급 날짜 묻기 → 최종 계산), 요청 해석, 쓰기 계획, game.js 지문. 시험 `tests/rescore.test.js` |
| `game.js` | **저장소 루트 `game.js` 그대로.** 함수 폴더에는 커밋하지 않는다(`.gitignore`) — 배포 때 붙여 넣는다 |

## 받는 요청

`POST`, 헤더 `x-rescore-secret: <RESCORE_SECRET>`(다르면 401). 본문:

- `{"user_id": "<uuid>"}` — 한 사람(호출 트리거가 이 형식으로 부른다)
- `{"all": true}` — 프로필이 있는 사람 + 세트만 있는 사람 전원(매일 00:10 KST 일정, 시행 때, 공휴일 표·`game.js`를 고친 뒤)
- 대시보드 Database Webhooks 형식 `{type, table, record, old_record}`도 받는다(쓰지 않지만 들어와도 처리하고, xp만 바뀐 갱신은 건너뛴다)

응답 `{users, updatedSets, updatedProfiles, rule, build, game}`. 실패가 있으면 `errors`와 500, 보급 값을 모르는 날(자정 직전 「내일」 세트)이 남은 사람 수는 `incomplete`.
`rule`은 `RULE_V2` 같은 규칙 판, `build`는 배포 날짜, `game`은 배포된 `game.js`의 지문이다.

**보급:** 계산 트랜잭션 안에서는 이미 뽑힌 값만 `supply_days`로 한 번에 읽는다. 아직 안 뽑힌 지난 평일이 있으면 아무것도 쓰지 않고 나와서
짧은 별도 트랜잭션에서 `supply_of`로 뽑은 뒤 한 번 더 계산한다(그래도 비면 그 사람은 오류로 남기고 아무것도 쓰지 않는다).
오늘(KST) 뒤의 날은 뽑을 수 없으므로 보급 미정으로 계산하고, 다음 호출(다음 기록 또는 매일 재계산)에서 채운다.

**무한 반복 방지:** ① 값이 바뀐 세트·프로필 열만 쓴다 — 다 같으면 아무것도 쓰지 않는다.
② rescore가 xp를 고친 `sets` 갱신은 호출 트리거가 「xp만 바뀐 행」으로 보고 rescore를 다시 부르지 않는다.

## 배포 (대시보드 편집기 — CLI·액세스 토큰은 쓰지 않는다)

1. 배포할 커밋을 정한다(보통 phase1 또는 main의 최신). 그 커밋의 파일을 꺼낸다 — 작업 중인 파일을 붙여 넣지 않는다:
   ```
   git show <커밋>:game.js
   git show <커밋>:supabase/functions/rescore/compute.js
   git show <커밋>:supabase/functions/rescore/index.ts
   ```
2. Supabase 대시보드 → Edge Functions → Deploy a new function(이미 있으면 그 함수의 Code) → **Via Editor**.
   함수 이름 **`rescore`**. 「Add File」로 세 파일 `index.ts`, `compute.js`, `game.js`를 넣는다(`game.js`는 위에서 꺼낸 루트 파일 그대로).
   `index.ts`의 `const BUILD = '…'`는 붙여 넣으면서 배포 날짜(예: `'2026-12-23 5bf2c5b'`처럼 커밋도 함께)로 고친다.
3. 함수 설정에서 **JWT 검증(Enforce JWT Verification)을 끈다** — 호출자는 비밀 헤더로 확인한다(트리거·일정은 사용자 JWT를 갖지 않는다).
4. Edge Functions → Secrets에 **`RESCORE_SECRET`**을 넣는다(긴 무작위 값, 예: `python -c "import secrets;print(secrets.token_urlsafe(32))"`).
   같은 값을 아래 Vault의 `rescore_secret`에도 넣는다. 값은 저장소·대화·메일에 쓰지 않는다. `SUPABASE_DB_URL`은 함수 기본 환경 변수라 따로 넣지 않는다.
5. 확인
   - 헤더 없이 호출 → 401
   - 헤더 + `{"user_id": "<내 uuid>"}` → 200 `{users:1, ...}`, 응답의 `game`이 저장소에서 `npm run fingerprint`로 낸 값과 같은지
     (`git checkout <커밋>` 상태에서). 다르면 다른 `game.js`가 올라간 것이다
   - 같은 요청을 한 번 더 → `updatedSets: 0, updatedProfiles: 0`(바뀐 것이 없으면 쓰지 않음)
   - 함수 Logs에 비밀값·DB 주소가 찍히지 않았는지 본다

**`game.js`나 `compute.js`를 고칠 때마다 다시 배포하고, 이어서 `select public.rescore_daily();`로 전원을 다시 계산한다.**
배포하지 않으면 화면(새 `game.js`)과 서버(옛 `game.js`)의 경험치가 어긋난다 — 응답의 `game` 지문으로 알아챌 수 있다.

## Vault (호출 주소·비밀값)

호출 트리거와 매일 일정은 주소·비밀값을 SQL에 쓰지 않고 Supabase Vault에서 읽는다. SQL Editor에서 한 번 넣는다
(실행한 SQL은 편집기 기록에 남으므로, 넣은 뒤 그 탭의 글을 지운다):

```sql
select vault.create_secret('https://<프로젝트 ref>.supabase.co/functions/v1/rescore', 'rescore_url');
select vault.create_secret('<RESCORE_SECRET과 같은 값>', 'rescore_secret');
-- 바꿀 때: select vault.update_secret((select id from vault.secrets where name = 'rescore_secret'), '<새 값>');
--          (Edge Function Secrets의 RESCORE_SECRET도 같은 값으로 바꾼다)
-- 확인(값은 보지 않는다): select name from vault.decrypted_secrets where name in ('rescore_url', 'rescore_secret');
```

Vault에 값이 없으면 기록 저장은 그대로 성공하고 rescore만 부르지 않는다(DB 로그에 경고 `rescore: Vault에 … 없어`).

## 호출 연결 (Task 7 — 문장 단위 트리거 + 매일 재계산)

대시보드 Database Webhooks는 **쓰지 않는다**(행마다 한 번 부르므로, 첫 로그인 때 세트 200개를 올리면 200번 부른다). 대신:

1. 위 「배포」와 「Vault」를 먼저 한다.
2. SQL Editor에서 `supabase/migrations/2026-12-23-rescore-hooks.sql`을 통째로 실행한다(다시 실행해도 안전). 하는 일:
   - `pg_net`·`pg_cron` 확장을 켠다.
   - 문장 단위 트리거 여섯 개: `sets`(넣기·고치기·지우기), `leaves`(넣기), `sick_leaves`(넣기·고치기).
     한 문장에서 바뀐 사람마다 `{"user_id"}`로 한 번 부른다. `sets` 고치기는 **xp 말고 다른 열이 바뀐 행**만 센다.
   - 매일 00:10 KST(`10 15 * * *` UTC) `rescore-daily` 일정이 `{"all": true}`를 부른다 — 기록이 없는 날에도 감봉·휘장이 반영되고,
     자정 직전 「내일」 세트의 보급 미정이 채워진다.
   - 호출 경로에 문제가 생겨도(확장·Vault 없음, 오류) 클라이언트의 기록 저장은 실패하지 않는다(경고만 남는다).
3. 확인
   - 파일 맨 끝의 확인 질의: 트리거 여섯 개(모두 STATEMENT), 일정 한 줄, Vault 두 이름
   - 앱에서 세트 하나를 저장 → 함수 Logs에 `users=1` 한 줄. 그 뒤 더 이상 호출이 이어지지 않으면 정상
     (rescore가 xp를 고친 갱신은 트리거가 부르지 않는다)
   - `select public.rescore_daily();` → 잠시 뒤 `select status_code, left(content, 200) from net._http_response order by id desc limit 1;`에 200

`profiles`·`holidays`·`supply_draw`에는 트리거를 걸지 않는다(`profiles`는 rescore가 쓰는 표라 걸면 반복이 생긴다).
공휴일 표에 새 해를 넣은 뒤에는 `select public.rescore_daily();`를 한 번 부른다.

## 시험

- `node --test`(인자 없이) — 계산 시험(`tests/rescore.test.js`)은 언제나 돈다.
- DB 통합 시험·형 검사(`tests/integration/rescore-db.test.mjs`)는 개발 의존이 있어야 돈다. 없으면 건너뛴다(`skipped`로 보인다):
  ```
  npm ci        # PGlite·postgres·typescript (node_modules는 커밋하지 않는다)
  node --test
  ```
  PGlite(진짜 Postgres)에 SQL 세 파일을 적용하고 `index.ts` 처리기를 실제 드라이버로 끝까지 돌린다. pg_net·pg_cron·Vault는 대역을 둔다.
