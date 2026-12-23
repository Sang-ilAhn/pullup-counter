# rescore — 서버 재계산 Edge Function

한 사람의 기록 전체를 `game.js`(화면과 같은 파일)로 다시 계산해 `sets.xp`와 `profiles`(hobong·badge·rank_label·unlocked)를 쓴다.
계획: `docs/superpowers/plans/2026-12-23-phase1-rule-v2-ui.md` Task 6·7, SQL: `supabase/migrations/2026-12-23-rule-v2.sql`(먼저 적용돼 있어야 한다).

| 파일 | 하는 일 |
|---|---|
| `index.ts` | 요청 확인(비밀 헤더) → 사람마다 한 트랜잭션: `rescore_lock` → 읽기 → 계산 → 바뀐 것만 쓰기 |
| `compute.js` | DB 없는 계산(보급 날짜 묻기 → 최종 계산), 요청 해석, 쓰기 계획. 시험 `tests/rescore.test.js` |
| `game.js` | **저장소 루트 `game.js` 그대로.** 함수 폴더에는 커밋하지 않는다(`.gitignore`) — 배포 때 붙여 넣는다 |

## 받는 요청

`POST`, 헤더 `x-rescore-secret: <RESCORE_SECRET>`(다르면 401). 본문:

- 데이터베이스 웹훅 `{type, table, schema, record, old_record}` — `record`·`old_record`의 `user_id`를 다시 계산
- `{"user_id": "<uuid>"}` — 한 사람
- `{"all": true}` — 프로필이 있는 사람 + 세트만 있는 사람 전원(시행 때, 공휴일 표·`game.js`를 고친 뒤)

응답 `{users, updatedSets, updatedProfiles}`(+ 실패가 있으면 `errors`와 500, 보급 값을 모르는 날이 남은 사람 수 `incomplete`).

**웹훅 무한 반복 방지:** ① 값이 바뀐 세트·프로필 열만 쓴다 — 다 같으면 아무것도 쓰지 않으므로 다음 웹훅이 생기지 않는다.
② 우리가 `sets.xp`를 고치면 그 행마다 UPDATE 웹훅이 다시 오는데, **xp만 바뀐 갱신**은 DB에 붙지 않고 `{skipped}`로 바로 돌려보낸다
(xp는 클라이언트가 쓸 수 없는 열이라, xp만 바뀐 갱신은 rescore 자신이 쓴 것이다).

## 배포 (대시보드 편집기 — CLI·액세스 토큰은 쓰지 않는다)

1. Supabase 대시보드 → Edge Functions → Deploy a new function → **Via Editor**.
2. 함수 이름 **`rescore`**. 「Add File」로 세 파일을 넣는다: `index.ts`, `compute.js`(이 폴더), `game.js`(**저장소 루트 파일 그대로**).
3. 함수 설정에서 **JWT 검증(Enforce JWT Verification)을 끈다** — 호출자는 비밀 헤더로 확인한다(웹훅은 사용자 JWT를 갖지 않는다).
4. Edge Functions → Secrets에 **`RESCORE_SECRET`**을 넣는다(긴 무작위 값, 예: `python -c "import secrets;print(secrets.token_urlsafe(32))"`).
   값은 저장소·대화·메일에 쓰지 않는다. `SUPABASE_DB_URL`은 함수 기본 환경 변수라 따로 넣지 않는다.
5. 확인
   - 헤더 없이 호출 → 401
   - 헤더 + `{"user_id": "<내 uuid>"}` → 200 `{users:1, ...}`
   - 같은 요청을 한 번 더 → `updatedSets: 0, updatedProfiles: 0`(바뀐 것이 없으면 쓰지 않음 = 반복 방지 확인)
   - 함수 Logs에 비밀값·DB 주소가 찍히지 않았는지 본다

**`game.js`나 `compute.js`를 고칠 때마다 다시 배포하고, 이어서 `{"all": true}`로 전원을 다시 계산한다.**
배포하지 않으면 화면(새 `game.js`)과 서버(옛 `game.js`)의 경험치가 어긋난다.

## 웹훅 연결 (Task 7 — 대시보드 Database Webhooks)

1. Integrations → **Database Webhooks** → 설치(Enable). `pg_net`이 함께 켜진다.
2. 웹훅 세 개를 만든다. 모두 Type **Supabase Edge Functions** → 함수 `rescore`, Method `POST`, **Timeout 5000 ms**,
   HTTP Headers에 `x-rescore-secret: <RESCORE_SECRET 값>`(`Content-type: application/json`은 기본값 그대로).
   「Authorization 헤더에 service key 넣기」는 켜지 않는다(JWT 검증을 끄므로 필요 없고, 키를 트리거 정의에 남기지 않는다).

   | 이름 | 표 | 이벤트 |
   |---|---|---|
   | `rescore_sets` | `public.sets` | Insert, Update, Delete |
   | `rescore_leaves` | `public.leaves` | Insert |
   | `rescore_sick_leaves` | `public.sick_leaves` | Insert, Update |

   `profiles`·`holidays`·`supply_draw`에는 걸지 않는다(`profiles`는 rescore가 쓰는 표라 걸면 반복이 생긴다).
3. 확인: 앱에서 세트 하나를 저장 → 함수 Logs에 `users=1` 한 줄, 이어서 xp를 고친 행 수만큼 `skipped`(xp만 바뀐 갱신) 응답.
   그 뒤 더 이상 호출이 이어지지 않으면 정상이다.

웹훅 헤더 값(비밀값)은 DB 트리거 정의(`supabase_functions.http_request` 인자)에 저장된다 — postgres 역할만 볼 수 있다.
비밀값을 바꾸면 Secrets와 웹훅 세 개의 헤더를 함께 바꾼다.

## 전원 다시 계산 (`{"all": true}`)

대시보드 함수 화면의 Test(헤더 `x-rescore-secret`, 본문 `{"all": true}`) 또는 SQL Editor:

```sql
select net.http_post(
  url := 'https://<프로젝트 ref>.supabase.co/functions/v1/rescore',
  headers := jsonb_build_object('content-type', 'application/json', 'x-rescore-secret', '<RESCORE_SECRET 값>'),
  body := '{"all": true}'::jsonb,
  timeout_milliseconds := 60000);
-- 결과: select status_code, content from net._http_response order by id desc limit 1;
```

언제: 시행 직후(Task 9), 공휴일 표에 새 해를 넣은 뒤, `game.js`·`compute.js`를 다시 배포한 뒤.
