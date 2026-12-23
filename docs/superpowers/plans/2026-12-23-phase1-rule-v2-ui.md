# 1단계 — 경험치 RULE_V2(시범) + 화면 정리 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 경험치 체계 RULE_V2를 서버 계산으로 시범 시행하고, 앱을 「철봉부대」 하단 탭 4개 화면(부대 탭은 1단계에서 빈 자리)으로 정리한다.

**Architecture:** 규칙은 `game.js` 한 곳에만 쓴다(순수 함수, 날짜는 KST). 브라우저는 그 함수로 미리 보여 주고, 서버는 Supabase Edge Function `rescore`(Deno)가 **같은 `game.js`**로 그 사람의 기록 전체를 다시 계산해 `sets.xp`·`profiles`(호봉·계급·휘장)를 쓴다. 보급 추첨·주 닫힘·시각·휴가권·공휴일은 SQL 트리거·함수가 지킨다. 화면은 `index.html` 한 파일.

**Tech Stack:** 순수 JS(UMD `globalThis.PU`), `node --test`, Supabase(Postgres 트리거·security definer 함수, Edge Function Deno, Database Webhook), GitHub Pages.

**설계 문서:** `docs/superpowers/specs/2026-12-23-xp-rule-v2-design.md`(규칙·결정), `docs/superpowers/specs/2026-12-23-ui-redesign-design.md`(화면, 15절이 RULE_V2 맞춤). **참조 구현** `docs/research/2026-12-23-xp-economy/rules_final.js`·`tests.js`(시뮬레이션으로 검증된 코드 — 포팅의 기준).

**2단계(별도 계획):** 이야기(본편·특별편)·행정반 예약 소식·투표·경례. 1단계에서는 부대 탭에 「준비 중」만 둔다.

**브랜치:** 1단계 작업은 `phase1` 브랜치에서 한다. **main에는 Task 9(서버 적용) 직후에만 합친다** — main은 GitHub Pages 배포본이라, 서버보다 먼저 나가면 옛 화면이 새 규칙 xp를 서버에 올리고 호봉을 덮어쓴다(검토 Important 2).

**모든 작업자에게 공통 지시**
- 프로세스는 이름으로 끄지 않는다(`taskkill /IM`, `Stop-Process -Name` 금지). 자기가 띄운 PID만 끈다.
- `node --test`(인자 없이)로 시험한다. node 24에서 `node --test tests/`는 실패한다.
- 공개 저장소다. 비밀 키(service role, DB 비밀번호, 액세스 토큰)·개인정보·이야기 원고를 코드·커밋에 넣지 않는다.
- 커밋 작성자: `git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit`, 메시지 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- 응답·주석은 한국어.

---

## 파일 구조

| 파일 | 책임 | 작업 |
|---|---|---|
| `game.js` | 규칙 전부(KST 날짜, RULE_V2 점수, 호봉·감봉·부상 휴가, 휘장, 화면용 판단) | 크게 바꿈 |
| `tests/game.test.js` | 단위 시험 | 바꿈·추가 |
| `tests/vectors/*.json` | 클라이언트·서버 공용 시험 벡터(기록 → 세트별 xp·호봉) | 새로 |
| `tests/vectors.test.js` | 벡터를 `game.js`로 확인 | 새로 |
| `supabase/migrations/2026-12-23-rule-v2.sql` | 표·트리거·함수·권한 | 새로 |
| `supabase/functions/rescore/index.ts` | 서버 재계산(Edge Function) | 새로 |
| `supabase/functions/rescore/game.js` | 배포 때 루트 `game.js`를 복사(커밋하지 않음, `.gitignore`) | 배포 스크립트가 만듦 |
| `scripts/deploy-rescore.ps1` | `game.js` 복사 + 함수 배포 | 새로 |
| `sync.js` | xp 안 보냄, 서버 xp·프로필·보급·공휴일·부상 휴가 받기 | 바꿈 |
| `index.html` | 하단 탭 4개, 오늘 카드, 순위, 나 탭, 시트, 이름 변경 | 크게 바꿈 |
| `manifest.webmanifest`, `README.md` | 이름 「철봉부대」 | 바꿈 |

---

### Task 0: 배포 경로 확인 (컨트롤러가 직접, 하위 에이전트 아님)

- [ ] Supabase 대시보드(Chrome, 사용자 로그인 상태)에서 Edge Function을 만드는 길을 확인한다: ① 대시보드 편집기(여러 파일 가능 여부) ② Supabase CLI(`npx supabase functions deploy`, 개인 액세스 토큰 필요 — 토큰은 사용자가 만들어 `00_INFRA/credentials/supabase_access_token.txt`에 저장, 대화에 붙여 넣지 않음).
- [ ] Database Webhooks(테이블 이벤트 → Edge Function 호출) 메뉴가 Free 판에 있는지 확인한다. 없으면 `pg_net` 트리거로 대신한다(Task 7에 두 가지를 다 적는다).
- [ ] 결과를 이 계획 맨 아래 「Task 0 결과」에 적는다.

### Task 1: KST 날짜로 바꾸기

**Files:** Modify `game.js`(날짜 절), Test `tests/game.test.js`

- [ ] **시험 먼저.** `tests/game.test.js`에 추가:

```js
test('KST 날짜: 기기 시간대와 무관하게 같은 날', () => {
  const ts = Date.parse('2026-12-23T15:30:00Z'); // KST 12-24 00:30
  assert.equal(PU.dayKey(ts), '2026-12-24');
  assert.equal(PU.weekStart(ts), '2026-12-21');
  assert.equal(PU.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(PU.isWeekend('2026-12-26'), true);
  assert.equal(PU.isWeekend('2026-12-28'), false);
});
```

- [ ] `TZ`를 바꿔 같은 시험이 통과하는지 확인하는 스크립트 `tests/tz-check.ps1`을 만든다: `$env:TZ='America/Los_Angeles'; node --test` 와 `'Europe/London'`, `'Pacific/Kiritimati'`, `'UTC'`, `'Asia/Seoul'` 다섯 번.
- [ ] 구현: `rules_final.js` 31~39행(`H9`, `kday`, `dms`, `kadd`, `kdow`, `kweekend`, `kweek`, `ddiff`, `kts`)을 옮겨 `dayKey=kday`, `addDays=kadd`, `isWeekend=kweekend`, `weekStart=ts=>kweek(kday(ts))`, `parseDay=dms`로 바꾼다. 이름은 기존 export 이름을 유지해 화면 코드가 그대로 쓰게 한다. `kts`·`ddiff`도 export.
- [ ] 기존 시험 59건이 모두 통과하는지 확인(날짜 기대값이 로컬 시간 전제였으면 KST 기준으로 고친다 — 고친 시험은 커밋 메시지에 적는다).
- [ ] 커밋: `RULE_V2 준비: 날짜를 KST로 고정`

### Task 2: RULE_V2 점수 — `scoreHistory` 대체

**Files:** Modify `game.js`(경험치 절), Test `tests/game.test.js`, Create `tests/vectors/basic.json`, `tests/vectors.test.js`

- [ ] **시험 먼저.** `docs/research/2026-12-23-xp-economy/tests.js`의 여섯 사례(박자 도전 서버 판정, 두 신분 측정 주 30, 4번째 세트 0 XP와 다음 날 지급, 7일 운동 6·7번째 날 0, 보급 문턱 세 경우)를 `node:test` 형식으로 옮긴다. 보급 값은 `opts.supplyOf = day => 10` 같은 고정 함수로 넣는다. 기대값은 `tests.log`와 같아야 한다.
- [ ] 추가 시험:
  - 훈련 12개 = 5 XP, 측정 3개 = 3 XP(+경신 적립 30이지만 지급은 주 30까지).
  - 경로 무관: 10→13 한 번에, 10→11→12→13 세 주에 나눠 — 적립 총액 30으로 같음.
  - 인정 상한: 병 측정 20개 → 적립은 18까지(180).
  - 4주 최고 경신: 평생 최고 15, 최근 28일 최고 12, 오늘 13 → 적립 30, 28일 안에 다시 하면 0.
  - 부상 휴가 기간의 세트는 XP 0(기록·최고에는 들어감).
- [ ] `tests/vectors/basic.json`: `{ "name", "hist": [...], "supply": {"YYYY-MM-DD": n}, "holidays": [], "leaves": [], "sick": [], "now": ts, "expect": { "xpBySet": {id: xp}, "xpTotal", "hobong", "pending" } }` 형식으로 위 사례 5개 이상. `tests/vectors.test.js`가 모두 읽어 확인한다(서버 함수도 같은 파일로 시험한다 — Task 8).
- [ ] 구현: `rules_final.js`의 `RULE_V2`(8~29행, `flagRise`는 상수 5로), `pbUnit`·`topTh`·`sameTempoPrev`·`weekdaysBetween`, `scoreFinal`(77~153행)을 `game.js`로 옮겨 **`scoreHistory(hist, opts)`라는 이름으로** 내보낸다(화면 코드 호환). 반환 `{rows, best, unlocked, xpTotal, pending, flags}`. `rows[i]`에 `base, pbx, lotx, chx, recent, flag, capped`를 유지한다.
  - `opts.supplyOf(day)`: 서버에서 받은 보급 값. 값이 없으면(`undefined`) 그 세트의 `lotx`는 0이고 `row.supplyPending=true`.
  - `opts.holidays`(Set), `opts.sick`(배열 `{start,end}`): 부상 휴가 날의 세트는 `xp=0`, 표시용 `row.sick=true`.
  - `supplyCalendar`·`fnv1a`·`salt`는 옮기지 않는다(서버 추첨).
  - 장교 해금 `officerHobong`: `rules_final.js`의 `unlocked(day)` 그대로(장교는 `open:false`라 실제로 열리지 않음).
- [ ] 옛 상수 `XP_CAP`는 60으로, `DAILY_CAP`은 3 유지. `chalOk`는 저장된 `target`을 보지 않고 서버 판정식(올라가기 ≥ 현재 신분, 내려오기 ≥ 현재 신분 +0.5초, 개수 ≥ 그 시각 현재 계급 문턱)으로 바꾼다.
- [ ] 커밋: `RULE_V2: 세트 5개 포화·보급·측정 적립/지급·4주 최고·도전 주1회`

### Task 3: 호봉·감봉·부상 휴가·휘장

**Files:** Modify `game.js`(호봉 절), Test

- [ ] **시험 먼저.**
  - 300 XP = 2호봉, 299 = 1호봉.
  - 0개 세트만 있는 날은 운동한 날이 아니다(평일 10일이면 감봉 1).
  - 공휴일은 감봉 계산에서 뺀다.
  - 부상 휴가(평일 최대 30일, 1년 1번) 기간은 감봉 계산·휘장 분모에서 뺀다. 31일째부터는 다시 센다.
  - `stripes = floor(hobong/5) % 5`, `stars = floor(hobong/25)`.
  - 휘장: 분모 8일 미만 「휴가」, 40/60/80/100% 동·은·금·개근.
- [ ] 구현: `hobongFinal`→`hobongOf(sc, leaves, now, opts)`, `badgeOf(sc, leaves, now, opts)`를 옮기고 `opts.sick`을 반영. `HOBONG_XP=300` export. `leaveDays`는 공휴일 인자 추가.
- [ ] 커밋: `RULE_V2: 호봉 300·감봉(1개 이상·공휴일 제외)·부상 휴가·28일 휘장`

### Task 4: 화면용 판단 함수

**Files:** Modify `game.js`, Test

UI 설계 9절·15절. 모든 함수는 순수 함수다.

- [ ] `todaySets(hist, now)` — 오늘(KST) 1개 이상 세트 수, 최대 3. `weekDaysUsed(hist, now)` — 이번 주 경험치를 받은 날 수(최대 5).
- [ ] `trainSuggest(sc)` — max(1, 현재 신분 최고 − 2), 측정 기록 없으면 0.
- [ ] `todayPlan(hist, now, opts)` — `{kind:'first'|'test'|'train', text, done}`. 측정 없음 → 「측정 모드로 첫 세트를 해 보세요 · 계급이 매겨져요」, 마지막 측정 7일 이상 → 「이번 주 측정해 보세요」, 그 밖 → 「훈련 {권장}개 × 3세트」.
- [ ] `supplyLine(sc, day, supplyKnown)` — 「오늘의 보급: {문턱}개 채우면 열려요」/「오늘의 보급 +15 받음」/「오늘은 보급의 날! +25」/「보급 상자는 연결되면 열려요」.
- [ ] `nextGoal(sc)` — `{text, pct}`. 계급 없음 「훈련병까지 n개」, 신분 안 「{다음}까지 n개」(다음이 그 신분 마지막이면 「 · {개수}개면 {다음 신분} 박자가 열려요」), 신분 끝이고 다음 신분 열림 「{첫 계급}까지 n개 · {신분} 박자」, 열 수 있는 마지막(원사) 「원사 달성 · 다음은 🔒 ???」.
- [ ] `recentAchievement(have, now)` — 최근 7일(KST) 안 가장 새 배지. 같은 시각이면 우선순위 `['k14','k11','k8','k5','r18','r15','r12','r10','r9','r6','r3','pb','tempo','t1000','t500','t100','s7','s3','d10','dawn','first']`. `{id,name,when:'오늘'|'어제'|'n일 전'}` 또는 null.
- [ ] `boardRows(rows)` — 서버 순서 그대로, 같은 xp는 같은 순위 번호. 10명 이하 모두, 넘으면 1~3위 + 내 위아래 2명 + 사이·끝에 `{gap:true}`.
- [ ] `boardGap(rows)` — 「공동 1위예요」/「1위예요 · 2위와 n XP 차이」/「한 칸 위까지 n XP」(같은 xp는 건너뛰고 더 높은 사람과 비교).
- [ ] `chartDays(hist, now, days=28)` — `{day,total,best}` 28개(KST), total은 1개 이상 세트 합, best는 도전 아닌 측정 최고(없으면 null).
- [ ] `helpText(key)` — 'rank'|'hobong'|'xp'|'leave'|'board'|'sick'. 문구는 RULE_V2 설계 2-4절, 숫자는 `RULE_V2`·상수에서 넣는다. 시험은 문자열 전체 일치.
- [ ] `parseExport`와 그 시험 3건을 지운다(`mergeHist`는 남김).
- [ ] 시험: 각 함수마다 경계(7일, 10명/11명, 114명 중 114위, 1위·공동 1위, 28일 범위·0개 제외) — UI 설계 9절 목록.
- [ ] 커밋: `화면용 판단 함수(오늘 카드·다음 목표·보급 줄·순위 줄·차트·도움말), 기록 붙여 넣기 제거`

### Task 5: 서버 마이그레이션 SQL (작성만, 실행은 Task 9)

**Files:** Create `supabase/migrations/2026-12-23-rule-v2.sql`

요구 사항(모두 다시 실행해도 안전하게 `if not exists`·`create or replace`·`drop ... if exists`):

- [ ] `app_config(key text primary key, value text)` + `('rule_version','RULE_V2')`, `('trial','true')`. `select` 권한 anon·authenticated.
- [ ] `holidays(day date primary key, name text)` — select 권한 authenticated. 2027년 공휴일을 넣는 insert(달력 자료, 날짜는 python으로 확인한 값을 넣는다).
- [ ] `supply_draw(day date primary key, value int not null check (value in (10,15,25)), created_at timestamptz default now())` — 직접 쓰기 권한 없음, update·delete 금지 트리거.
- [ ] `supply_of(d date) returns int` security definer, `search_path=''`:
  - `d > (now() at time zone 'Asia/Seoul')::date`이면 예외.
  - 주말이면 10 반환(표에 넣지 않음).
  - `app_config.supply_from`(첫 기록일 2026-12-21) 이후 비어 있는 평일을 날짜순으로 먼저 채운 뒤 `d`를 채운다. 추첨: `random()`으로 0.70→10, 0.25→15, 0.05→25. 천장: 직전 평일 20일에 25가 없으면 25.
  - `insert ... on conflict (day) do nothing` 뒤 표 값을 돌려준다.
  - 시범 시작 전의 지난 날짜도 같은 방식으로 처음 요청 때 뽑는다(지난 날이라 공정성 문제가 없고, 해시를 JS·SQL 두 곳에 구현하지 않기 위해 — 보고서의 「시행 전은 해시」를 이렇게 바꾼다).
  - 실행 권한 authenticated(+ service role).
- [ ] `sets` 바꾸기:
  - `created_at timestamptz default now()` 열 추가, 트리거로 insert 때 `now()` 강제.
  - insert·update 때 `at <= now() + interval '10 minutes'`.
  - **주 닫힘**: 그 세트의 주(KST 월요일) + 8일(다음 주 화 00:00 KST)이 지났으면 insert·update·delete 거부. 예외: `at < profiles.created_at`(첫 로그인 가져오기)의 insert.
  - `xp` 제약 `0~60`, 클라이언트 열 권한: `revoke insert, update on sets from authenticated; grant insert (id,user_id,at,mode,n,up,down,challenge,challenge_ok,target) , update (n,mode,up,down,challenge,challenge_ok,target) on sets to authenticated;` — `xp`는 service role만 쓴다.
- [ ] `profiles`에 `hobong int`, `badge text`, `rank_label` 유지(서버가 씀), `unlocked int`, `xp_week_reached timestamptz` 등 순위용 열. 클라이언트의 `rank_label` 쓰기 권한 회수.
- [ ] `leaves` 트리거: `start_day = (now() at time zone 'Asia/Seoul')::date`만, 그달 2장 초과 거부.
- [ ] `sick_leaves(user_id uuid, start_day date, end_day date null, primary key(user_id,start_day))` — RLS 자기 것만, 트리거: 시작일은 오늘(KST)만, 1년(같은 해)에 1번, 평일 30일 넘으면 그 뒤는 계산에서 무시(계산은 game.js), `end_day`는 오늘 이후로만 설정.
- [ ] `week_results(week date, user_id uuid, xp int, place int, primary key(week,user_id))` — 주가 닫힌 뒤 `leaderboard`가 처음 불릴 때 채운다.
- [ ] `leaderboard(week_start date)` 다시 정의: 서버 `sets.xp` 합(하루 처음 3세트 규칙은 xp에 이미 반영돼 있으므로 단순 합), 반환 `(uid uuid, nickname, rank_label, hobong, badge, xp, reached_at, is_me)`, 정렬 `xp desc, reached_at asc`(그 주에 마지막으로 xp가 오른 세트 시각). 닫힌 주는 `week_results`에서 읽는다. 이번 주 기록 있는 사람만(나는 기록 없어도) — 기존 보호 장치 유지.
- [ ] 끝에 확인용 질의(주석): 권한·트리거 목록.
- [ ] 커밋: `서버: RULE_V2 마이그레이션 SQL(보급 추첨·주 닫힘·열 권한·부상 휴가·공휴일·순위)` — **실행하지 않는다.**

### Task 6: 서버 재계산 Edge Function

**Files:** Create `supabase/functions/rescore/index.ts`, `scripts/deploy-rescore.ps1`, `.gitignore`(함수 폴더의 `game.js`)

- [ ] `index.ts`(Deno):
  - 입력: 데이터베이스 웹훅 본문(`{type, table, record, old_record}`) 또는 `{user_id}`. 비밀 헤더(`x-rescore-secret`, 함수 환경 변수)로 호출자를 확인한다.
  - 그 사람의 `sets`(전체), `leaves`, `sick_leaves`, `holidays`를 service role로 읽는다.
  - `await import('./game.js')` 뒤 `globalThis.PU`를 쓴다.
  - 보급: 그 사람 기록에서 보급 문턱을 넘은 날짜를 먼저 한 번 계산(`supplyOf`가 값을 모를 때 그 날짜를 모으는 모드 — `opts.collectSupplyDays`)한 뒤, 그 날짜들의 `supply_of(d)`를 불러 값을 얻고 다시 계산한다.
  - 바뀐 세트만 `update sets set xp=...`(service role). `profiles`에 `hobong`, `badge`, `rank_label`(계급 이름), `unlocked`를 쓴다.
  - 같은 사람에 대한 동시 호출은 `pg_advisory_xact_lock(hashtext(user_id))`을 쓰는 SQL 함수 `rescore_lock`으로 막는다.
- [ ] `game.js`에 `collectSupplyDays` 모드를 지원하도록 `scoreHistory`에 옵션 추가(Task 2 함수에 시험 1건 추가).
- [ ] `deploy-rescore.ps1`: 루트 `game.js`를 `supabase/functions/rescore/game.js`로 복사 → Task 0에서 정한 방법으로 배포. 토큰은 `C:/Python/Project/00_INFRA/credentials/supabase_access_token.txt`에서 읽고 화면에 찍지 않는다.
- [ ] 로컬 확인: `deno`가 없으면 Node로 `index.ts`의 계산 부분(별도 `compute.js`로 나눔)을 `tests/vectors/*.json`에 돌려 같은 결과인지 시험(`tests/rescore.test.js`).
- [ ] 커밋: `서버: rescore Edge Function(game.js와 같은 코드로 재계산)`

### Task 7: 웹훅 연결 문서

**Files:** Modify `supabase/migrations/2026-12-23-rule-v2.sql`(맨 끝 주석) 또는 `supabase/README-rescore.md`

- [ ] Task 0 결과에 따라 ① 대시보드 Database Webhook(`sets` insert·update·delete, `leaves`·`sick_leaves` insert·update → `rescore`, 헤더 `x-rescore-secret`) 또는 ② `pg_net.http_post` 트리거 SQL을 적는다.
- [ ] 커밋.

### Task 8: sync.js 바꾸기

**Files:** Modify `sync.js`, `game.js`(`planPush`)

- [ ] `toRow`에서 `xp`를 빼고, `planPush`는 xp 비교 없이 「서버에 없는 세트」만 고른다(시험 고침).
- [ ] 새 함수: `pullProfile()`(hobong, badge, rank_label, unlocked), `supplyDays(from)`(`supply_draw` 읽기 함수 `supply_days(from date)` — Task 5에 security definer로 추가), `drawSupply(day)`(`supply_of` 호출), `pullHolidays()`, `pullSick()`, `startSick()`, `endSick()`, `appConfig()`.
- [ ] `saveProfile`에서 `rank_label` 쓰기를 없앤다.
- [ ] `pullSets`는 `xp`도 받아 `h.sxp`로 저장(화면에서 서버 값 우선 표시).
- [ ] 커밋.

### Task 9: 서버 적용 (컨트롤러가 직접, 사용자 확인 뒤)

- [ ] 실행 전 사용자에게 알린다: 「서버 규칙을 바꿉니다. 지금 회원 기록은 남고 경험치·호봉이 새 규칙으로 다시 계산됩니다(시범).」
- [ ] Supabase SQL 편집기에서 Task 5 SQL 실행 → 확인 질의.
- [ ] Task 6 함수 배포, 비밀값 설정, Task 7 웹훅 연결.
- [ ] 회원 전원 재계산: `select id from profiles` 각각에 `rescore` 호출(SQL 편집기에서 `pg_net` 또는 대시보드 함수 테스트).
- [ ] **전후 비교표**: 재계산 전에 `sets`·`profiles`를 질의 결과로 받아(별명·주별 xp·호봉·계급만) 비공개 위치 `C:/Python/Project/54_Health/pullup/xp_v2_전후비교_20261223.md`에 저장. 공개 저장소에 넣지 않는다.

### Task 10: 화면 — 이름·탭 골격·빼는 것

**Files:** Modify `index.html`, `manifest.webmanifest`, `README.md`

UI 설계 1-1·2·8·15절.

- [ ] 이름: `<title>철봉부대</title>`, `apple-mobile-web-app-title`, 매니페스트 `name`·`short_name`, 뽐내기 카드 서명 「철봉부대 · 박자에 맞춰 한 개 더」, `claude:search` 설명, README 제목.
- [ ] 머리줄: 왼쪽 「철봉부대」, 오른쪽 두 칸 칩 「상병 · 근속 1」(390 px), 로그인 전이면 작은 「로그인」.
- [ ] 패널 4개(`pWork`, `pBoard`, `pUnit`, `pMe`) + 하단 탭 막대(아이콘 SVG + 글자, 안전 영역). 탭은 해시를 쓰지 않는다. 운동 중(run·stopped)에는 탭 막대 숨김. 부대 탭은 「행정반 준비 중」 카드만.
- [ ] 호봉 경고 띠·시범 운영 띠(`app_config.trial`)를 머리줄 아래에.
- [ ] 지운다: 기록 복사·복사 글 상자·옛 기록 붙여 넣기(화면과 처리), 박자 ± 조절기·「기본값으로」, 「앞으로 추가될 것」 펼침, 맨 아래 무음 문단(도움말 시트로).
- [ ] 측정 박자: 버튼 「병 1.5/1.5」 「영국 해병대 2/2」 「부사관 1.5/3」(해금 뒤)만. 저장된 설정이 셋 중 하나가 아니면 병 박자로.
- [ ] 측정 중단 화면: `+`는 박자가 센 개수까지만 올릴 수 있다(빼기는 자유).
- [ ] 커밋.

### Task 11: 화면 — 운동 탭

- [ ] 오늘 카드 세 줄 + 보급 줄 + 「오늘 n/3세트 · 이번 주 n/5일」(Task 4 함수).
- [ ] 훈련 모드 열 때 권장 개수 미리 입력, 「오늘 권장 10개 · −/+로 고쳐서 저장」.
- [ ] 결과 화면: 세트 XP·보급·적립/지급·「확인 권장」(본인만)·하루 한 번 로그인 권유 줄(`pu.nudge`).
- [ ] 보급 열기: 오늘 처음 문턱을 넘는 세트를 저장할 때 로그인 상태면 `drawSupply(today)`를 불러 결과를 보여 준다(서버가 그날 처음이면 추첨). 오프라인이면 「연결되면 열려요」.
- [ ] 커밋.

### Task 12: 화면 — 순위 탭

- [ ] 제목 「이번 주 경험치 순위」 + 기간 + ?, 시범 띠.
- [ ] `boardRows`로 줄 고르기, 내 줄 강조, 줄마다 계급·근속·휘장, 공동 순위, `boardGap` 한 줄.
- [ ] 로그인 전 카드(카카오 노란 버튼). 별명 정하기·기록 올리기 상자는 이 탭에.
- [ ] 커밋.

### Task 13: 화면 — 나 탭·시트

- [ ] 세 칸 신분증, 요약 4칸(최고·계급·근속·경험치) + 휘장, ? 버튼(계급·호봉·경험치).
- [ ] 최근 4주 차트(SVG, `chartDays`). 구현 전에 `dataviz` 스킬을 읽는다.
- [ ] 신분 사다리: 병 전부, 부사관(잠김이면 흐리게 + 「🔒 병장(15개)이 되면 열려요」), 장교 「🔒 ◇ ???」, 장성 「🔒 ★ ???」 한 줄씩.
- [ ] 휴가권 + ?, 부상 휴가 시작·끝내기 + ?.
- [ ] 배지: 딴 것 → 딸 수 있는 것 → 잠긴 것(부사관 배지 🔒 「병장 달성 시 열림」).
- [ ] 기록 최근 5개 + 「더 보기(n개)」.
- [ ] 「설정」 시트(음성, 화면 켜 두기, 별명, 로그아웃, 기록 모두 지우기), 「도움말」 시트(홈 화면 추가법 + 「홈 화면 앱으로 쓰면 로그인이 가장 오래 유지돼요」, 앞으로 추가될 것, 무음 안내).
- [ ] ? 시트: 아래에서 올라옴, 밖 누르기·닫기·Esc로 닫힘, `helpText`.
- [ ] 커밋.

### Task 14: 화면 확인 (컨트롤러)

- [ ] 로컬 서버(자기 PID)를 띄워 Chrome 390 px에서: 네 탭, 운동 중 탭 숨김, 시트 세 종류, 로그인 전 화면, 측정 박자 버튼, 중단 화면 `+` 제한, 훈련 권장 미리 입력.
- [ ] Task 9 뒤 Pages에서 로그인 상태로: 순위(서버 xp·공동 순위), 보급 열기, 결과 화면 적립/지급, 나 탭 근속·휘장.
- [ ] 전체 검토: `superpowers:code-reviewer`에게 1단계 전체 diff 검토를 맡기고 지적을 고친다.

### Task 15: 배포·공지·문서

- [ ] 순서: Task 9(서버) → Pages push → 사용자 아이폰 확인.
- [ ] 동료 공지 카톡 문안(`paste_text_lint`로 txt): 새 이름, 홈 화면 다시 추가, 경험치 규칙 시범 2주, 호봉 숫자가 바뀐 이유, 계급은 그대로.
- [ ] 설계 문서 상태 갱신(시범 시작일), README 갱신, 메모리 갱신, `54_Health/pullup/README.md`에 기록(같은 턴 commit·push).
- [ ] 시범 종료일(시작 + 14일)을 메모리에 적고, 그날 전후 비교·체감 확인 뒤 동결 여부를 사용자에게 묻는다.

---

## Task 0 결과 (2026-12-23 확인)

- **배포: 대시보드 편집기**(Edge Functions → Deploy a new function → Via Editor)로 한다. 「Add File」로 여러 파일(`index.ts`, `game.js`, `compute.js`)을 넣을 수 있다. CLI·액세스 토큰은 쓰지 않는다 → `scripts/deploy-rescore.ps1`은 만들지 않는다. 배포는 컨트롤러가 Chrome으로 파일 내용을 붙여 넣어 한다. `game.js`를 고칠 때마다 함수도 다시 배포한다(체크리스트에 적음).
- 편집기 기본 틀은 `import "jsr:@supabase/functions-js/edge-runtime.d.ts"` + `withSupabase`(jsr:@supabase/server@^1)다. 우리 함수는 의존을 줄이려고 `Deno.serve` + **`SUPABASE_DB_URL`(직접 Postgres 연결) + `npm:postgres`**를 쓴다. 한 트랜잭션 안에서 `pg_advisory_xact_lock`으로 같은 사람 동시 계산을 막고, `sets.xp`·`profiles`를 쓴다. `supply_of(d)`도 같은 연결로 부른다.
- 함수 기본 환경 변수: `SUPABASE_URL`, `SUPABASE_DB_URL`, `SUPABASE_PUBLISHABLE_KEYS`, `SUPABASE_SECRET_KEYS`(JSON), `SUPABASE_ANON_KEY`·`SUPABASE_SERVICE_ROLE_KEY`(옛 키, deprecated). 우리 비밀값 `RESCORE_SECRET`은 Secrets 화면에서 넣는다.
- **Database Webhooks**: 통합(Integrations)에 있고 Free 판에서 설치할 수 있다(`pg_net` 필요). 표 이벤트 insert·update·delete → Edge Function 호출. Task 7은 ① 대시보드 웹훅으로 한다.
