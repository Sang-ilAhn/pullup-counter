# 게임 요소·동료 순위표 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 턱걸이 박자 카운터에 신분·계급·경험치·호봉·박자 도전과 카카오 로그인 기반 주간 동료 순위표를 붙인다.

**Architecture:** 화면은 지금처럼 `index.html` 한 장이다. 계산은 `game.js`(순수 함수, node로 시험), 서버 연결은 `sync.js`(supabase-js 래퍼)로 뗀다. 기록은 휴대폰(localStorage)에 먼저 저장하고, 로그인돼 있으면 서버와 비교해 다른 것만 올린다.

**Tech Stack:** 순수 HTML/CSS/JS(빌드 없음), GitHub Pages, Supabase(Postgres + RLS + Auth 카카오), supabase-js v2(jsDelivr CDN), 시험은 `node --test`(node 24 내장).

**설계 문서:** `docs/superpowers/specs/2026-12-21-gamification-design.md`

**작업 규칙**
- 저장소: `C:\Python\Project\54_Health\pullup-counter` (공개). 커밋 작성자는 `-c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com`. 개인 이름·이메일·secret 키를 파일에 넣지 않는다.
- 작업마다 로컬 커밋, push는 사용자 확인 뒤 체크포인트(작업 7·11·14 끝)에서 한다. push하면 바로 사이트에 배포된다.
- 시험 기록을 만들면 「시험」이라고 밝히고 끝나면 지운다.

---

## 파일 구조

| 파일 | 책임 | 상태 |
|---|---|---|
| `game.js` | 날짜·신분·계급·경험치·호봉·도전·아까운 숫자·기록 합치기·배지. DOM을 모른다 | 새로 |
| `sync.js` | Supabase 클라이언트, 로그인, 프로필, 세트·휴가권 올리기/내려받기, 순위표 호출 | 새로 |
| `index.html` | 화면과 이벤트. `game.js`·`sync.js`를 부른다 | 고침 |
| `tests/game.test.js` | `game.js` 시험 | 새로 |
| `supabase/schema.sql` | 표·RLS·순위표 함수 | 새로 |
| `supabase/check_rls.sh` | 비로그인 키로 접근이 막히는지 확인 | 새로 |
| `manifest.webmanifest`, `icon-180.png`, `icon-192.png` | 홈 화면 앱 아이콘 | 새로 |

---

### Task 0: 설계 문서를 구현 방식에 맞추기

**Files:**
- Modify: `docs/superpowers/specs/2026-12-21-gamification-design.md`

- [ ] **Step 1: 5절 구조 문단 고치기**

`- 화면·계산은 모두 \`index.html\` 안에 둔다. 게임 계산은 기존 ...` 문단을 아래로 바꾼다.

```markdown
- 화면은 `index.html`, 게임 계산은 `game.js`(순수 함수, node로 시험), 서버 연결은 `sync.js`로 나눈다.
  - `scoreHistory(hist)` 세트별 신분·경험치·한도, `statusOf(sc)` 현재 계급, `hobongOf(sc, leaves, now)` 호봉·쉰 날·경고, `nearMiss(sc, row)` 아까운 숫자, `weekStart(ts)` 주 구분, `boardGap(rows)` 순위 차이
- 경험치는 기록에 저장하지 않고 늘 기록 전체에서 다시 계산한다(옛 기록을 옮겨 와도 순서대로 다시 매겨진다). 서버에는 계산된 값을 함께 올린다.
```

- [ ] **Step 2: 6.1절 표에서 `pu.outbox` 줄을 지우고 `pu.hist` 줄을 고치기**

```markdown
| `pu.hist` | 기록 배열. 각 기록에 `id`(UUID)를 붙이고, 박자 도전이면 `challenge`·`target`·`challengeOk`를 더한다. 기존 기록은 처음 읽을 때 `id`를 붙인다 |
| `pu.leaves` | 휴가권 사용 시작일 배열 |
| `pu.linked` | 이 휴대폰 기록을 올리기로 한 계정 id |
```

- [ ] **Step 3: 6.2절 `sets` 표에 `target int,` 줄을 `challenge_ok` 다음에 더하고, 7절 「세트를 마칠 때」 1·3을 고치기**

```markdown
1. 기록을 localStorage에 먼저 저장한다.
3. 로그인 상태면 서버 기록을 내려받아 합친 뒤, 서버에 없거나 경험치가 다른 세트만 올린다. 실패하면 다음 실행·온라인 복귀 때 같은 방식으로 다시 맞춘다.
```

- [ ] **Step 4: 커밋**

```bash
cd /c/Python/Project/54_Health/pullup-counter
git add docs/superpowers/specs/2026-12-21-gamification-design.md
git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit -m "설계: game.js·sync.js 분리, 대기열 대신 차이만 올리기"
```

---

### Task 1: 시험 틀과 기존 계산 옮기기

기존 `index.html`의 `/*TIMELINE_START*/ … /*GAME_END*/`(210~277행)를 `game.js`로 옮긴다. 이 작업에서는 동작을 바꾸지 않는다.

**Files:**
- Create: `game.js`, `tests/game.test.js`

- [ ] **Step 1: 실패하는 시험 쓰기** — `tests/game.test.js`

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const PU = require('../game.js');

test('koNum: 한국어 수 읽기', () => {
  assert.equal(PU.koNum(12), '열둘');
  assert.equal(PU.koNum(25), '스물다섯');
  assert.equal(PU.koNum(100), '100');
});

test('eventAt: 준비 10초 뒤 올라가기·내려오기', () => {
  const cfg = { up: 1.5, down: 1.5 };
  assert.deepEqual(PU.eventAt(4, cfg), { t: 10000, type: 'up', n: 0 });
  assert.deepEqual(PU.eventAt(5, cfg), { t: 11500, type: 'down', n: 1 });
});

test('dayKey: 휴대폰 시각 기준 날짜', () => {
  assert.equal(PU.dayKey(new Date(2026, 11, 21, 23, 59).getTime()), '2026-12-21');
});

test('statsOf: 최고 기록은 측정 모드만', () => {
  const at = new Date(2026, 11, 21, 9).getTime();
  const st = PU.statsOf([{ at, n: 20, mode: 'train' }, { at, n: 12, mode: 'test' }], at);
  assert.equal(st.best, 12);
  assert.equal(st.total, 32);
  assert.equal(st.streak, 1);
});
```

- [ ] **Step 2: 실행해서 실패 확인**

Run: `cd /c/Python/Project/54_Health/pullup-counter && node --test`
Expected: FAIL — `Cannot find module '../game.js'`

- [ ] **Step 3: `game.js` 만들기** — `index.html` 211~225행(`PREP`·`eventAt`·`koNum`)과 229~276행(`TIERS`~`backfillRanks`)을 그대로 옮기고 내보내기를 붙인다.

```js
// game.js — 계산만 하는 순수 함수. 화면(index.html)과 시험(node)에서 함께 쓴다.
(function (root) {
'use strict';

/* 박자 시간표 */
const PREP = 10000; // 준비 시간(ms): 시작 안내 뒤 마지막 3초에 셋·둘·하나
function eventAt(k, cfg) {
  if (k === 0) return { t: 0, type: 'prep' };
  if (k < 4) return { t: PREP - 3000 + (k - 1) * 1000, type: 'cd', word: ['셋', '둘', '하나'][k - 1] };
  const j = k - 4, cyc = (cfg.up + cfg.down) * 1000, r = Math.floor(j / 2);
  if (j % 2 === 0) return { t: PREP + r * cyc, type: 'up', n: r };
  return { t: PREP + r * cyc + cfg.up * 1000, type: 'down', n: r + 1 };
}
function koNum(n) {
  const u = ['', '하나', '둘', '셋', '넷', '다섯', '여섯', '일곱', '여덟', '아홉'];
  const t = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];
  if (n < 1 || n > 99) return String(n);
  return t[Math.floor(n / 10)] + u[n % 10];
}

/* 날짜 */
function dayKey(ts) { const d = new Date(ts); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

/* 기존 등급·통계·배지 (Task 2에서 신분 체계로 바꾼다) */
const TIERS = [
  { min: 0, name: '입소 대기' }, { min: 3, name: '훈련병' }, { min: 6, name: '이병' },
  { min: 9, name: '일병' }, { min: 12, name: '상병' }, { min: 15, name: '병장' }, { min: 18, name: 'UDT 만점' }
];
function tierOf(n) { let t = 0; TIERS.forEach((x, i) => { if (n >= x.min) t = i; }); return t; }
function statsOf(hist, now) {
  const days = new Set(hist.map(h => dayKey(h.at)));
  let streak = 0; const d = new Date(now);
  if (!days.has(dayKey(d.getTime()))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d.getTime()))) { streak++; d.setDate(d.getDate() - 1); }
  const tests = hist.filter(h => (h.mode || 'test') === 'test');
  return { total: hist.reduce((a, h) => a + h.n, 0), best: tests.reduce((a, h) => Math.max(a, h.n), 0), days: days.size, streak, sets: hist.length,
    tests: tests.length, lastTest: tests.reduce((a, h) => Math.max(a, h.at), 0) };
}
const BADGES = [
  { id: 'first', mark: '입대', name: '입대', desc: '첫 세트를 마치면 무조건', ok: c => c.st.sets >= 1 },
  { id: 'pb', mark: 'PB', name: '최고 기록 경신', desc: '이전 최고보다 많이', ok: c => c.test && c.prevBest > 0 && c.n > c.prevBest },
  { id: 'r3', mark: '3', name: '훈련병 진급', desc: '한 세트 3개', ok: c => c.test && c.n >= 3 },
  { id: 'r6', mark: '6', name: '이병 진급', desc: '한 세트 6개', ok: c => c.test && c.n >= 6 },
  { id: 'r9', mark: '9', name: '일병 진급', desc: '한 세트 9개', ok: c => c.test && c.n >= 9 },
  { id: 'r10', mark: '10', name: '두 자릿수', desc: '한 세트 10개', ok: c => c.test && c.n >= 10 },
  { id: 'r12', mark: '12', name: '상병 진급', desc: '한 세트 12개', ok: c => c.test && c.n >= 12 },
  { id: 'r15', mark: '15', name: '병장 진급', desc: '한 세트 15개', ok: c => c.test && c.n >= 15 },
  { id: 'r18', mark: '18', name: 'UDT 만점', desc: '한 세트 18개', ok: c => c.test && c.n >= 18 },
  { id: 'tempo', mark: '1.5', name: 'UDT 박자', desc: '1.5초 박자로 12개', ok: c => c.test && c.up === 1.5 && c.down === 1.5 && c.n >= 12 },
  { id: 's3', mark: '3일', name: '3일 연속', desc: '3일 연속 훈련', ok: c => c.st.streak >= 3 },
  { id: 's7', mark: '7일', name: '7일 연속', desc: '7일 연속 훈련', ok: c => c.st.streak >= 7 },
  { id: 'd10', mark: '10일', name: '열흘 출석', desc: '훈련한 날 10일', ok: c => c.st.days >= 10 },
  { id: 't100', mark: '100', name: '누적 100개', desc: '모두 합쳐 100개', ok: c => c.st.total >= 100 },
  { id: 't500', mark: '500', name: '누적 500개', desc: '모두 합쳐 500개', ok: c => c.st.total >= 500 },
  { id: 't1000', mark: '1000', name: '누적 1000개', desc: '모두 합쳐 1000개', ok: c => c.st.total >= 1000 },
  { id: 'dawn', mark: '05', name: '새벽 훈련', desc: '오전 6시 전에 완료', ok: c => new Date(c.at).getHours() < 6 }
];
function newBadges(c, have) { return BADGES.filter(b => !have[b.id] && b.ok(c)).map(b => b.id); }
function backfillRanks(hist, have) {
  const tests = hist.filter(h => (h.mode || 'test') === 'test').slice().sort((a, b) => a.at - b.at), added = [];
  if (!have.first && hist.length) { have.first = hist.reduce((a, h) => Math.min(a, h.at), Infinity); added.push('first'); }
  const ranks = { r3: 3, r6: 6, r9: 9, r10: 10, r12: 12, r15: 15, r18: 18 };
  for (const [id, min] of Object.entries(ranks)) {
    if (have[id]) continue;
    const h = tests.find(x => x.n >= min);
    if (h) { have[id] = h.at; added.push(id); }
  }
  return added;
}

const api = { PREP, eventAt, koNum, dayKey, TIERS, tierOf, statsOf, BADGES, newBadges, backfillRanks };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PU = api;
})(this);
```

- [ ] **Step 4: 시험 통과 확인**

Run: `node --test`
Expected: PASS 4건

- [ ] **Step 5: `index.html`이 `game.js`를 쓰게 바꾸기**

(a) 208행 `<script>` 바로 위에 한 줄을 넣는다.

```html
<script src="game.js"></script>
```

(b) 210행 `/*TIMELINE_START*/`부터 277행 `/*GAME_END*/`까지를 지우고 그 자리에 한 줄을 넣는다.

```js
const { PREP, eventAt, koNum, dayKey, TIERS, tierOf, statsOf, BADGES, newBadges, backfillRanks } = PU;
```

- [ ] **Step 6: 브라우저로 동작 확인**

Run: `cd /c/Python/Project/54_Health/pullup-counter && python -m http.server 8765` (백그라운드)
Chrome에서 `http://localhost:8765/` 를 열어 콘솔 오류가 없는지, 측정 모드 「시작」→ 10초 뒤 박자가 울리는지, 「중단」→「완료」로 기록이 남는지 본다. 이 시험 기록은 「기록 모두 지우기」로 지운다.

- [ ] **Step 7: 커밋**

```bash
git add game.js tests/game.test.js index.html
git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit -m "계산 함수를 game.js로 분리, node 시험 추가"
```

---

### Task 2: 날짜 도우미와 신분·계급

**Files:**
- Modify: `game.js`, `tests/game.test.js`

- [ ] **Step 1: 실패하는 시험 추가**

```js
test('weekStart: 월요일 시작', () => {
  const ts = (y, m, d) => new Date(y, m - 1, d, 12).getTime();
  assert.equal(PU.weekStart(ts(2026, 12, 24)), '2026-12-21'); // 목
  assert.equal(PU.weekStart(ts(2026, 12, 27)), '2026-12-21'); // 일
  assert.equal(PU.weekStart(ts(2026, 12, 28)), '2026-12-28'); // 월
});

test('addDays·isWeekend', () => {
  assert.equal(PU.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(PU.isWeekend('2026-12-26'), true);  // 토
  assert.equal(PU.isWeekend('2026-12-28'), false); // 월
});

test('rankIdx: 신분별 계급', () => {
  assert.equal(PU.rankIdx(0, 2), -1);
  assert.equal(PU.rankIdx(0, 12), 3);  // 상병
  assert.equal(PU.rankIdx(1, 8), 1);   // 중사
});

test('unlockedCount: 병장 15 → 부사관, 원사 14 → 장교', () => {
  assert.equal(PU.unlockedCount([14, 0, 0, 0]), 1);
  assert.equal(PU.unlockedCount([15, 0, 0, 0]), 2);
  assert.equal(PU.unlockedCount([15, 14, 0, 0]), 3);
});

test('beatStatus: 박자로 신분 판정, 잠긴 신분과 장교는 제외', () => {
  const s = (up, down, hold) => ({ up, down, hold, mode: 'test' });
  assert.equal(PU.beatStatus(s(1.5, 1.5), 1), 0);
  assert.equal(PU.beatStatus(s(1.5, 3), 1), 0);    // 부사관 잠김 → 병
  assert.equal(PU.beatStatus(s(1.5, 3), 2), 1);    // 부사관
  assert.equal(PU.beatStatus(s(2, 2), 2), 0);      // 영국 해병대 박자 → 병
  assert.equal(PU.beatStatus(s(1, 1), 2), -1);     // 병보다 빠름
  assert.equal(PU.beatStatus(s(1.5, 3, 1), 3), 1); // 장교는 열려 있지 않음 → 부사관
});
```

- [ ] **Step 2: 실패 확인**

Run: `node --test`
Expected: FAIL — `PU.weekStart is not a function`

- [ ] **Step 3: 구현** — `game.js`의 `dayKey` 아래에 넣고 `api`에 이름을 더한다.

```js
function parseDay(key) { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).getTime(); }
function addDays(key, n) { const d = new Date(parseDay(key)); d.setDate(d.getDate() + n); return dayKey(d.getTime()); }
function isWeekend(key) { const w = new Date(parseDay(key)).getDay(); return w === 0 || w === 6; }
function weekStart(ts) { const d = new Date(ts); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return dayKey(d.getTime()); }

/* 신분과 계급 — 설계 2절. open:false는 보여 주기만 한다 */
const STATUSES = [
  { id: 'enl', name: '병', up: 1.5, down: 1.5, hold: 0, coef: 1, open: true,
    ranks: [[3, '훈련병'], [6, '이병'], [9, '일병'], [12, '상병'], [15, '병장']] },
  { id: 'nco', name: '부사관', up: 1.5, down: 3, hold: 0, coef: 1.5, open: true,
    ranks: [[5, '하사'], [8, '중사'], [11, '상사'], [14, '원사']] },
  { id: 'off', name: '장교', up: 1.5, down: 3, hold: 1, coef: 2, open: false,
    ranks: [[4, '소위'], [6, '중위'], [8, '대위'], [10, '소령'], [12, '중령'], [14, '대령']] },
  { id: 'gen', name: '장성', up: 1.5, down: 3, hold: 1, coef: 2, open: false,
    ranks: [[16, '준장'], [18, '소장'], [20, '중장'], [22, '대장']] }
];
const isTest = h => (h.mode || 'test') === 'test';
function rankIdx(si, n) { let r = -1; STATUSES[si].ranks.forEach(([m], i) => { if (n >= m) r = i; }); return r; }
// 앞 신분의 마지막 계급을 달면 다음 신분이 열린다
function unlockedCount(best) {
  let u = 1;
  while (u < STATUSES.length) { const pr = STATUSES[u - 1].ranks; if (best[u - 1] >= pr[pr.length - 1][0]) u++; else break; }
  return u;
}
// 세트 박자가 충족하는 가장 높은 열린 신분. 없으면 -1
function beatStatus(h, unlocked) {
  for (let i = Math.min(unlocked, STATUSES.length) - 1; i >= 0; i--) {
    const s = STATUSES[i];
    if (s.open && h.up >= s.up && h.down >= s.down && (h.hold || 0) >= s.hold) return i;
  }
  return -1;
}
```

`api`에 `addDays, isWeekend, weekStart, STATUSES, isTest, rankIdx, unlockedCount, beatStatus`를 더한다.

- [ ] **Step 4: 통과 확인**

Run: `node --test`
Expected: PASS 9건

- [ ] **Step 5: 커밋**

```bash
git add game.js tests/game.test.js
git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit -m "신분·계급 표와 박자 판정"
```

---

### Task 3: 경험치 계산(scoreHistory)·현재 계급·도전 목표

**Files:**
- Modify: `game.js`, `tests/game.test.js`

- [ ] **Step 1: 실패하는 시험 추가**

```js
const T = (d, h, extra) => Object.assign({ at: new Date(2026, 11, d, h).getTime(), up: 1.5, down: 1.5, mode: 'test' }, extra);

test('scoreHistory: 측정은 개수×계수, 최고+1이면 +10', () => {
  const sc = PU.scoreHistory([T(21, 9, { n: 10 }), T(22, 9, { n: 10 }), T(23, 9, { n: 11 })]);
  assert.deepEqual(sc.rows.map(r => r.xp), [20, 10, 21]);
  assert.equal(sc.xpTotal, 51);
  assert.equal(sc.best[0], 11);
});

test('scoreHistory: 하루 3세트까지만 경험치, 훈련은 절반', () => {
  const sc = PU.scoreHistory([1, 2, 3, 4].map(h => T(21, h, { n: 10, mode: 'train' })));
  assert.deepEqual(sc.rows.map(r => r.xp), [5, 5, 5, 0]);
  assert.equal(sc.rows[3].capped, true);
});

test('scoreHistory: 병장 뒤 부사관 박자는 계수 1.5', () => {
  const sc = PU.scoreHistory([T(21, 9, { n: 15 }), T(22, 9, { n: 5, down: 3 })]);
  assert.equal(sc.rows[1].si, 1);
  assert.equal(sc.rows[1].xp, 7 + 10);
  assert.equal(sc.unlocked, 2);
});

test('scoreHistory: 해금 전 부사관 박자는 병으로', () => {
  const sc = PU.scoreHistory([T(21, 9, { n: 9, down: 3 })]);
  assert.equal(sc.rows[0].si, 0);
  assert.equal(sc.rows[0].xp, 9 + 10);
});

test('scoreHistory: 빠른 박자는 계급 없음·목표 없음', () => {
  const sc = PU.scoreHistory([T(21, 9, { n: 8, up: 1, down: 1 })]);
  assert.equal(sc.rows[0].si, -1);
  assert.equal(sc.rows[0].xp, 8);
});

test('scoreHistory: 박자 도전 성공 +5, 최고 기록에는 안 들어감', () => {
  const sc = PU.scoreHistory([T(21, 9, { n: 9, down: 2, challenge: true, target: 9, challengeOk: true })]);
  assert.equal(sc.rows[0].xp, 9 + 5);
  assert.equal(sc.best[0], 0);
});

test('scoreHistory: 한 세트 50XP 상한', () => {
  const sc = PU.scoreHistory([T(21, 9, { n: 15 }), T(22, 9, { n: 30, down: 3 })]);
  assert.equal(sc.rows[1].xp, 50);
});

test('statusOf: 가장 높은 계급을 단 신분', () => {
  assert.equal(PU.statusOf({ best: [0, 0, 0, 0], unlocked: 1 }).label, '입소 대기');
  assert.equal(PU.statusOf({ best: [12, 0, 0, 0], unlocked: 1 }).label, '상병');
  assert.equal(PU.statusOf({ best: [15, 8, 0, 0], unlocked: 2 }).label, '중사');
});

test('challengeGoal: 현재 계급 기준 개수, 없으면 3', () => {
  assert.equal(PU.challengeGoal({ best: [12, 0, 0, 0], unlocked: 1 }), 12);
  assert.equal(PU.challengeGoal({ best: [0, 0, 0, 0], unlocked: 1 }), 3);
});
```

- [ ] **Step 2: 실패 확인**

Run: `node --test`
Expected: FAIL — `PU.scoreHistory is not a function`

- [ ] **Step 3: 구현** — `beatStatus` 아래에 넣고 `api`에 `DAILY_CAP, XP_CAP, scoreHistory, statusOf, challengeGoal`을 더한다.

```js
/* 경험치 — 설계 3.1절. 기록 전체를 시간순으로 다시 매긴다 */
const DAILY_CAP = 3, XP_CAP = 50;
function scoreHistory(hist) {
  const list = hist.slice().sort((a, b) => a.at - b.at);
  const best = STATUSES.map(() => 0), perDay = {};
  let xpTotal = 0;
  const rows = list.map(h => {
    const day = dayKey(h.at), dayIdx = perDay[day] || 0; perDay[day] = dayIdx + 1;
    const test = isTest(h), si = test ? beatStatus(h, unlockedCount(best)) : -1;
    const prevBest = si >= 0 ? best[si] : 0;
    const targetHit = test && si >= 0 && !h.challenge && h.n >= prevBest + 1;
    const capped = dayIdx >= DAILY_CAP;
    let xp = 0;
    if (!capped) {
      xp = Math.floor(h.n * (test ? (si >= 0 ? STATUSES[si].coef : 1) : 0.5));
      if (targetHit) xp += 10;
      if (h.challenge && h.challengeOk) xp += 5;
      xp = Math.min(XP_CAP, xp);
    }
    if (test && si >= 0 && !h.challenge && h.n > best[si]) best[si] = h.n;
    xpTotal += xp;
    return { h, si, prevBest, targetHit, capped, xp };
  });
  return { rows, best, unlocked: unlockedCount(best), xpTotal };
}
function statusOf(sc) {
  let si = -1, ri = -1;
  sc.best.forEach((b, i) => { const r = rankIdx(i, b); if (r >= 0) { si = i; ri = r; } });
  return { si, ri, label: si < 0 ? '입소 대기' : STATUSES[si].ranks[ri][1], unlocked: sc.unlocked };
}
function challengeGoal(sc) { const st = statusOf(sc); return st.si < 0 ? 3 : STATUSES[st.si].ranks[st.ri][0]; }
```

- [ ] **Step 4: 통과 확인**

Run: `node --test`
Expected: PASS 18건

- [ ] **Step 5: 커밋**

```bash
git add game.js tests/game.test.js
git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit -m "경험치 계산·현재 계급·도전 목표"
```

---

### Task 4: 호봉·휴가권

**Files:**
- Modify: `game.js`, `tests/game.test.js`

시험 날짜(도구로 확인한 요일): 2026-12-21 월, 12-26 토, 12-28 월, 2027-01-04 월. 12-22~01-05의 평일은 12-22·23·24·25·28·29·30·31, 01-01·04·05(11일).

- [ ] **Step 1: 실패하는 시험 추가**

```js
const noon = (y, m, d) => new Date(y, m - 1, d, 12).getTime();
const one = PU.scoreHistory([T(21, 9, { n: 12 })]); // 12-21(월) 한 세트, 22XP

test('hobongOf: 평일 10일 쉬면 1호봉 감소하고 다시 센다', () => {
  const hb = PU.hobongOf(one, [], noon(2027, 1, 6));
  assert.equal(hb.penalties, 1);
  assert.equal(hb.missed, 1);
  assert.equal(hb.hobong, 1);
});

test('hobongOf: 7일째부터 경고', () => {
  const hb = PU.hobongOf(one, [], noon(2026, 12, 31));
  assert.equal(hb.missed, 7);
  assert.equal(hb.warn, true);
});

test('hobongOf: 휴가권 1장 = 평일 5일', () => {
  const hb = PU.hobongOf(one, ['2026-12-28'], noon(2027, 1, 6));
  assert.equal(hb.penalties, 0);
  assert.equal(hb.missed, 6);
});

test('hobongOf: 경험치 100마다 1호봉', () => {
  assert.equal(PU.hobongOf({ rows: one.rows, xpTotal: 250 }, [], noon(2026, 12, 22)).hobong, 3);
});

test('leavesLeft: 한 달 2장, 다음 달로 안 넘어감', () => {
  assert.equal(PU.leavesLeft(['2026-12-28'], noon(2026, 12, 29)), 1);
  assert.equal(PU.leavesLeft(['2026-12-28'], noon(2027, 1, 4)), 2);
});
```

- [ ] **Step 2: 실패 확인**

Run: `node --test`
Expected: FAIL — `PU.hobongOf is not a function`

- [ ] **Step 3: 구현** — `challengeGoal` 아래에 넣고 `api`에 `LEAVE_DAYS, PENALTY_DAYS, WARN_DAYS, LEAVES_PER_MONTH, hobongOf, leavesLeft`를 더한다.

```js
/* 호봉 — 설계 3.2절 */
const LEAVE_DAYS = 5, PENALTY_DAYS = 10, WARN_DAYS = 7, LEAVES_PER_MONTH = 2;
function leaveDays(leaves) {
  const off = new Set();
  leaves.forEach(k => { let d = k, c = 0; while (c < LEAVE_DAYS) { if (!isWeekend(d)) { off.add(d); c++; } d = addDays(d, 1); } });
  return off;
}
function hobongOf(sc, leaves, now) {
  const out = { hobong: Math.max(1, 1 + Math.floor(sc.xpTotal / 100)), missed: 0, warn: false, penalties: 0 };
  if (!sc.rows.length) return out;
  const days = new Set(sc.rows.map(r => dayKey(r.h.at))), off = leaveDays(leaves || []), today = dayKey(now);
  let d = dayKey(sc.rows[0].h.at), missed = 0, pen = 0;
  while (d < today) { // 오늘은 아직 끝나지 않았으므로 어제까지 센다
    if (days.has(d)) missed = 0;
    else if (!isWeekend(d) && !off.has(d) && ++missed >= PENALTY_DAYS) { pen++; missed = 0; }
    d = addDays(d, 1);
  }
  if (days.has(today)) missed = 0;
  return { hobong: Math.max(1, 1 + Math.floor(sc.xpTotal / 100) - pen), missed, warn: missed >= WARN_DAYS, penalties: pen };
}
function leavesLeft(leaves, now) { const m = dayKey(now).slice(0, 7); return LEAVES_PER_MONTH - leaves.filter(k => k.startsWith(m)).length; }
```

- [ ] **Step 4: 통과 확인**

Run: `node --test`
Expected: PASS 23건

- [ ] **Step 5: 커밋**

```bash
git add game.js tests/game.test.js
git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit -m "호봉·감봉·휴가권"
```

---

### Task 5: 아까운 숫자·순위 차이·부사관 배지

**Files:**
- Modify: `game.js`, `tests/game.test.js`

- [ ] **Step 1: 실패하는 시험 추가**

```js
const last = hist => { const sc = PU.scoreHistory(hist); return PU.nearMiss(sc, sc.rows[sc.rows.length - 1]); };

test('nearMiss: 목표 미달', () => {
  assert.equal(last([T(21, 9, { n: 10 }), T(22, 9, { n: 9 })]), '목표(최고 +1 = 11개)에 2개 모자람');
});
test('nearMiss: 목표 달성 → 다음 계급까지', () => {
  assert.equal(last([T(21, 9, { n: 10 })]), '다음 계급(상병)까지 2개');
});
test('nearMiss: 병장 달성 → 부사관 박자 열림', () => {
  assert.equal(last([T(21, 9, { n: 15 })]), '부사관 박자(1.5/3초)가 열렸어요');
});
test('nearMiss: 도전 실패', () => {
  assert.equal(last([T(21, 9, { n: 7, down: 2, challenge: true, target: 9, challengeOk: false })]), '7개째에서 놓침, 2개 차이');
});
test('nearMiss: 하루 한도', () => {
  assert.equal(last([1, 2, 3, 4].map(h => T(21, h, { n: 5, mode: 'train' }))), '오늘 경험치는 3세트까지예요. 내일 다시');
});

test('boardGap: 바로 위 사람과의 차이', () => {
  const rows = [{ nickname: '가', xp: 40, is_me: false }, { nickname: '나', xp: 37, is_me: true }];
  assert.equal(PU.boardGap(rows), '바로 위 가님과 3XP 차이');
  assert.equal(PU.boardGap([{ nickname: '나', xp: 40, is_me: true }, { nickname: '가', xp: 30, is_me: false }]), '1등 · 2등과 10XP 차이');
  assert.equal(PU.boardGap([]), '');
});

test('부사관 진급 배지: 부사관 박자 측정만', () => {
  const ids = c => PU.newBadges(Object.assign({ st: { sets: 1, streak: 1, days: 1, total: 5 }, at: new Date(2026, 11, 21, 9).getTime(), test: true, challenge: false }, c), {});
  assert.ok(ids({ n: 5, si: 1 }).includes('k5'));
  assert.ok(!ids({ n: 5, si: 0 }).includes('k5'));
});
```

- [ ] **Step 2: 실패 확인**

Run: `node --test`
Expected: FAIL — `PU.nearMiss is not a function`

- [ ] **Step 3: 구현**

(a) `leavesLeft` 아래에 넣는다.

```js
/* 아까운 숫자 — 설계 3.3절 */
function nearMiss(sc, row) {
  const h = row.h;
  if (row.capped) return '오늘 경험치는 3세트까지예요. 내일 다시';
  if (!isTest(h)) return '훈련 세트는 개수의 절반만큼 경험치가 쌓여요';
  if (h.challenge) return h.challengeOk ? `박자 도전 성공 (목표 ${h.target}개)` : `${h.n}개째에서 놓침, ${h.target - h.n}개 차이`;
  if (row.si < 0) return '박자가 1.5초보다 빨라 계급에는 넣지 않았어요';
  if (!row.targetHit) return `목표(최고 +1 = ${row.prevBest + 1}개)에 ${row.prevBest + 1 - h.n}개 모자람`;
  const s = STATUSES[row.si], nx = s.ranks.find(([m]) => m > h.n);
  if (nx) return `다음 계급(${nx[1]})까지 ${nx[0] - h.n}개`;
  const ns = STATUSES[row.si + 1];
  if (ns && ns.open && sc.unlocked > row.si + 1) return `${ns.name} 박자(${ns.up}/${ns.down}초)가 열렸어요`;
  return `${s.name} 최고 계급이에요`;
}
function boardGap(rows) {
  const i = rows.findIndex(r => r.is_me);
  if (i < 0) return '';
  if (i === 0) return rows.length > 1 ? `1등 · 2등과 ${rows[0].xp - rows[1].xp}XP 차이` : '1등';
  return `바로 위 ${rows[i - 1].nickname}님과 ${rows[i - 1].xp - rows[i].xp}XP 차이`;
}
```

(b) `BADGES` 배열에서 `r18` 줄 다음에 4줄을 넣는다.

```js
  { id: 'k5', mark: '하사', name: '하사 진급', desc: '부사관 박자 5개', ok: c => c.test && c.si === 1 && !c.challenge && c.n >= 5 },
  { id: 'k8', mark: '중사', name: '중사 진급', desc: '부사관 박자 8개', ok: c => c.test && c.si === 1 && !c.challenge && c.n >= 8 },
  { id: 'k11', mark: '상사', name: '상사 진급', desc: '부사관 박자 11개', ok: c => c.test && c.si === 1 && !c.challenge && c.n >= 11 },
  { id: 'k14', mark: '원사', name: '원사 진급', desc: '부사관 박자 14개', ok: c => c.test && c.si === 1 && !c.challenge && c.n >= 14 },
```

(c) `api`에 `nearMiss, boardGap`을 더한다.

- [ ] **Step 4: 통과 확인**

Run: `node --test`
Expected: PASS 30건

- [ ] **Step 5: 커밋**

```bash
git add game.js tests/game.test.js
git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit -m "아까운 숫자·순위 차이·부사관 진급 배지"
```

---

### Task 6: 기록 id·옛 앱 기록 읽기·합치기

**Files:**
- Modify: `game.js`, `tests/game.test.js`

- [ ] **Step 1: 실패하는 시험 추가**

```js
test('parseExport: 기록 복사 글을 읽는다(탭·띄어쓰기 모두)', () => {
  const txt = '턱걸이 기록 2세트 (복사한 날 2026-12-21)\n2026-12-16 12:10\t측정 1.5/1.5초\t12개\n2026-12-17 07:05 훈련 10개\n쓸데없는 줄';
  const r = PU.parseExport(txt);
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { at: new Date(2026, 11, 16, 12, 10).getTime(), n: 12, up: 1.5, down: 1.5, mode: 'test' });
  assert.equal(r[1].mode, 'train');
});

test('mergeHist: id나 같은 분·개수·모드면 하나로', () => {
  const a = [{ id: 'x', at: new Date(2026, 11, 16, 12, 10, 33).getTime(), n: 12, mode: 'test' }];
  const b = [{ at: new Date(2026, 11, 16, 12, 10).getTime(), n: 12, mode: 'test' }, { id: 'x', at: 1, n: 1 }, { id: 'y', at: 2, n: 3, mode: 'train' }];
  const m = PU.mergeHist(a, b);
  assert.equal(m.length, 2);
  assert.equal(m[0].id, 'x'); // 최근 것이 앞
});

test('ensureIds: id 없는 기록에만 붙인다', () => {
  const h = [{ at: 1, n: 1 }, { id: 'a', at: 2, n: 2 }];
  assert.equal(PU.ensureIds(h), 1);
  assert.match(h[0].id, /^[0-9a-f-]{36}$/);
  assert.equal(h[1].id, 'a');
});
```

- [ ] **Step 2: 실패 확인**

Run: `node --test`
Expected: FAIL — `PU.parseExport is not a function`

- [ ] **Step 3: 구현** — `boardGap` 아래에 넣고 `api`에 `uuid, ensureIds, parseExport, mergeHist`를 더한다.

```js
/* 기록 id·옮기기 */
function uuid() {
  if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
}
function ensureIds(hist) { let n = 0; hist.forEach(h => { if (!h.id) { h.id = uuid(); n++; } }); return n; }
// 「기록 복사」 글: YYYY-MM-DD HH:MM  (측정 a/b초 | 훈련)  N개
function parseExport(text) {
  const out = [], re = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})\s+(?:측정\s+([\d.]+)\/([\d.]+)초|(훈련))\s+(\d+)개\s*$/;
  text.split(/\r?\n/).forEach(line => {
    const m = line.trim().match(re); if (!m) return;
    const at = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
    out.push(m[8] ? { at, n: +m[9], up: 1.5, down: 1.5, mode: 'train' } : { at, n: +m[9], up: +m[6], down: +m[7], mode: 'test' });
  });
  return out;
}
const minuteKey = h => Math.floor(h.at / 60000) + '|' + h.n + '|' + (h.mode || 'test');
function mergeHist(base, extra) {
  const ids = new Set(base.map(h => h.id).filter(Boolean)), mins = new Set(base.map(minuteKey));
  const add = [];
  extra.forEach(h => { if ((h.id && ids.has(h.id)) || mins.has(minuteKey(h))) return; add.push(h); if (h.id) ids.add(h.id); mins.add(minuteKey(h)); });
  return base.concat(add).sort((a, b) => b.at - a.at);
}
```

`(function (root) { ... })(this)`에서 node의 `this`는 `module.exports`라 `root.crypto`가 없다. 맨 끝 호출을 `})(typeof globalThis !== 'undefined' ? globalThis : this);`로 바꾸고, 내보내기 줄은 그대로 둔다(`module`이 있으면 module.exports, 없으면 `globalThis.PU`).

- [ ] **Step 4: 통과 확인**

Run: `node --test`
Expected: PASS 33건

- [ ] **Step 5: 커밋**

```bash
git add game.js tests/game.test.js
git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit -m "기록 id·옛 앱 기록 읽기·합치기"
```

---

### Task 7: 화면에 게임 요소 연결 (로그인 없이)

**Files:**
- Modify: `index.html`

- [ ] **Step 1: 머리·CSS**

(a) `<title>` 다음 줄에 넣는다.

```html
<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png">
<link rel="icon" href="icon-128.png">
<meta name="theme-color" content="#121417">
```

(b) `#expBox{` 로 시작하는 CSS 줄의 선택자를 `#expBox,#impBox{`로 바꾸고, `</style>` 바로 위에 넣는다.

```css
.xp{font:800 24px/1.2 "Barlow Condensed",system-ui,sans-serif;color:var(--red);margin:8px 0 0}
.warn{margin:6px 2px 0;font-weight:700;color:var(--red)}
ol.ladder.lock{opacity:.4}
#board li.me{color:var(--red);font-weight:800}
```

- [ ] **Step 2: HTML 바꾸기**

(a) `<div id="idleTest"><button class="big" id="start">시작</button></div>`를 바꾼다.

```html
<div id="idleTest">
  <div class="set"><div>박자 도전<small id="chalNote"></small></div><button class="toggle" id="chal" aria-pressed="false" aria-label="박자 도전"></button></div>
  <button class="big" id="start">시작</button>
</div>
```

(b) 결과 칸 `<div class="tbar"><i id="rBar"></i></div>` 바로 위에 `<p class="xp" id="rXp"></p>`를 넣는다.

(c) `<h2>내 등급</h2>`부터 `<p class="note">18개 = UDT 만점 기준(참고). 한 세트 개수로 등급을 매겨요.</p>`까지 4줄을 바꾼다.

```html
<h2>내 계급</h2>
<p class="warn hidden" id="warn"></p>
<div class="mine"><div><small>최고</small><b id="sBest">0</b></div><div><small>계급</small><b id="sTier">입소 대기</b></div><div><small>경험치</small><b id="sXp">0</b></div><div><small>연속</small><b id="sStreak">0일</b></div></div>
<div id="ladders"></div>
<div class="set"><div>휴가권<small id="leaveNote"></small></div><button class="ghost" id="leave" style="padding:0 16px">오늘부터 쓰기</button></div>
<p class="note">측정은 주 1회면 충분해요. 경험치는 하루 3세트까지 쌓여요.</p>
```

(d) `<button class="link hidden" id="clear">기록 모두 지우기</button>` 바로 위에 넣는다.

```html
<details id="impWrap"><summary>예전 앱 기록 붙여 넣기</summary>
  <p class="howp">예전 앱(claude.ai)에서 「기록 복사」를 누른 뒤 아래에 붙여 넣어 주세요.</p>
  <textarea id="impBox" aria-label="붙여 넣을 기록"></textarea>
  <button class="ghost" id="imp" style="width:100%;margin-top:10px">붙여 넣은 기록 가져오기</button>
</details>
```

(e) 「앞으로 추가될 것」의 세 번째 항목과 「홈 화면에 추가하는 법」 맨 아래 안내 문구를 바꾼다.

```html
<li><b>동료와 함께:</b> 응원 기능을 준비하고 있어요.</li>
```
```html
<p class="note">로그인하지 않으면 기록은 이 휴대폰에만 남아요. 카카오로 로그인하면 계정에 저장되고 동료 순위표에 나와요.</p>
```

- [ ] **Step 3: 스크립트 — 박자 설정·도전**

(a) `const DEF = …`, `const PRESETS = …` 두 줄을 바꾼다.

```js
const DEF = { up: 1.5, down: 1.5, voice: true, awake: true, mode: 'test', chal: false };
const PRESETS = [{ up: 1.5, down: 1.5, note: 'UDT · 병' }, { up: 2, down: 2, note: '영국 해병대' }, { up: 1.5, down: 3, note: '부사관', need: 2 }];
```

(b) `let view = 'idle', …` 줄 아래에 넣는다.

```js
let runCfg = { up: cfg.up, down: cfg.down, chal: false }, leaves = store.get('pu.leaves', []);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
if (PU.ensureIds(hist)) store.set('pu.hist', hist);
```

(c) `loop()`와 `anim()` 안의 `eventAt(k, cfg)`·`eventAt(k + 1, cfg)` 3곳을 `runCfg`로 바꾼다.

(d) `begin()`을 `begin(keep)`로 바꾸고 `k = 0; cur = null;` 앞에 넣는다. 박자 도전은 설계 3.4대로 「현재 신분 박자 +0.5초」이고, 이어서 하기(`$('resume').onclick`은 `begin(true)`)는 박자를 다시 정하지 않는다. `begin` 위에 `challengeTempo`를 둔다.

```js
function challengeTempo(sc) { const S = PU.STATUSES[Math.max(0, PU.statusOf(sc).si)]; return { up: S.up, down: S.down + 0.5, name: S.name }; }
function begin(keep) {
  // …(기존 audio·keepAwake 줄)…
  if (!keep) {
    if (cfg.mode === 'test' && cfg.chal) { const T = challengeTempo(PU.scoreHistory(hist)); runCfg = { up: T.up, down: T.down, chal: true }; }
    else runCfg = { up: cfg.up, down: cfg.down, chal: false };
  }
  // k = 0; cur = null; …
```

중단 화면에서는 박자 설정을 숨긴다: `show()`의 `$('setBox').classList.toggle('hidden', v === 'run' || v === 'stopped');`. 도전이 켜져 있으면 박자 설정 위에 한 줄(`<p class="note hidden" id="chalHint">도전 중에는 신분 박자(+0.5초)로 돌아요</p>`, `<details id="setBox">` 바로 위)을 보이고, `drawHint()`가 켜고 끈다(`show()`·`drawCfg()`에서 호출). `show()`는 `last`가 없으면 `#brag`도 숨긴다.

(e) `drawCfg()` 전체를 바꾼다.

```js
function drawCfg() {
  const sc = PU.scoreHistory(hist);
  $('o_up').textContent = cfg.up.toFixed(1) + '초';
  $('o_down').textContent = cfg.down.toFixed(1) + '초';
  $('voice').setAttribute('aria-pressed', cfg.voice);
  $('awake').setAttribute('aria-pressed', cfg.awake);
  $('chal').setAttribute('aria-pressed', !!cfg.chal);
  const ct = challengeTempo(sc);
  $('chalNote').textContent = `내려오기 ${ct.down.toFixed(1)}초(${ct.name} 박자 +0.5초), 목표 ${PU.challengeGoal(sc)}개`;
  const list = PRESETS.filter(x => !x.need || sc.unlocked >= x.need);
  const pr = list.find(x => x.up === cfg.up && x.down === cfg.down);
  $('tempo').textContent = cfg.mode === 'train' ? '훈련 모드' : cfg.chal ? `${ct.up.toFixed(1)}초 / ${ct.down.toFixed(1)}초 (${ct.name} 박자 +0.5초) · 도전` : `${cfg.up}초 / ${cfg.down}초` + (pr ? ` (${pr.note})` : '');
  $('presets').innerHTML = list.map(x => `<button class="ghost${pr === x ? ' on' : ''}" data-p="${PRESETS.indexOf(x)}">${x.up}/${x.down}초 (${x.note})</button>`).join('');
  drawHint();
}
function drawHint() { $('chalHint').classList.toggle('hidden', !(cfg.chal && cfg.mode === 'test') || view === 'run' || view === 'stopped'); }
```

(f) `$('presets').onclick` 안의 `cfg.up = x.s; cfg.down = x.s;`를 `cfg.up = x.up; cfg.down = x.down;`로 바꾸고, 그 아래에 넣는다.

```js
$('chal').onclick = () => { cfg.chal = !cfg.chal; store.set('pu.cfg2', cfg); drawCfg(); };
```

- [ ] **Step 4: 스크립트 — 세트 마치기·결과**

(a) `function finish(mode) { … }` 전체를 바꾼다.

```js
function finish(mode) {
  const at = Date.now(), test = mode === 'test', before = PU.scoreHistory(hist);
  const rec = { id: PU.uuid(), at, n: count, up: test ? runCfg.up : cfg.up, down: test ? runCfg.down : cfg.down, mode };
  if (test && runCfg.chal) { const target = PU.challengeGoal(before); Object.assign(rec, { challenge: true, target, challengeOk: count >= target }); }
  hist.unshift(rec); store.set('pu.hist', hist); // 기록은 자르지 않는다(계급은 내려가지 않는 원칙)
  const sc = PU.scoreHistory(hist), row = sc.rows.find(r => r.h === rec);
  // PB 배지용 이전 최고는 박자 신분별·도전 제외 최고(row.prevBest). statsOf는 연속일·누적용(c.st)으로만 쓴다
  const c = { n: count, up: rec.up, down: rec.down, at, prevBest: row.prevBest, test, mode, si: row.si, challenge: !!rec.challenge, st: statsOf(hist, at) };
  const got = newBadges(c, have); got.forEach(id => have[id] = at); store.set('pu.badges', have);
  last = Object.assign({ got, row, near: PU.nearMiss(sc, row), label: PU.statusOf(sc).label, opened: sc.unlocked > before.unlocked && PU.STATUSES[sc.unlocked - 1].open ? PU.STATUSES[sc.unlocked - 1].name : '' }, c);
  drawHist(); drawGame(); showResult(); show('done'); setCue(`오늘 ${count}개 기록했어요`, 'up');
  const rank = ['k14', 'k11', 'k8', 'k5', 'r18', 'r15', 'r12', 'r9', 'r6', 'r3'].find(id => got.includes(id));
  queue = [got.includes('first') && 'first', rank].filter(Boolean);
  const big = queue.shift();
  if (big) celebrate(big, got.filter(id => id !== big && id !== queue[0]));
  else if (got.length) toast('새 배지: ' + got.map(id => BADGES.find(b => b.id === id).name).join(', '));
}
```

(b) `CHEER` 객체의 `r18` 줄 다음에 넣는다.

```js
  k5: ['하사 임관을 축하합니다', '부사관 박자로 5개, 새 신분의 첫 계급입니다'],
  k8: ['중사 진급을 축하합니다', '부사관 박자로 8개를 해냈습니다'],
  k11: ['상사 진급을 축하합니다', '부사관 박자로 11개를 해냈습니다'],
  k14: ['원사 진급을 축하합니다', '부사관 최고 계급입니다. 장교의 길이 보입니다'],
```

(c) `function showResult() { … }` 전체를 바꾼다.

```js
function showResult() {
  if (!last) return;
  const r = last.row, ok = last.test && r.si >= 0 && !last.challenge;
  $('rXp').textContent = r.capped ? '경험치 0 · 오늘 3세트를 다 채웠어요' : `+${r.xp} XP`;
  $('rNext').textContent = last.near;
  $('rNew').innerHTML = last.got.map(id => `<span>${BADGES.find(b => b.id === id).name}</span>`).join('') + (last.opened ? `<span>${last.opened} 박자 해금</span>` : '');
  $('rBar').parentElement.classList.toggle('hidden', !ok);
  if (!last.test) { $('rTier').textContent = `훈련 ${last.n}개`; return; }
  if (!ok) { $('rTier').textContent = `${last.n}개${last.challenge ? ' · 박자 도전' : ''}`; return; }
  const s = PU.STATUSES[r.si], ri = PU.rankIdx(r.si, last.n), nx = s.ranks[ri + 1], lo = ri >= 0 ? s.ranks[ri][0] : 0;
  $('rTier').textContent = `${last.n}개 · ${ri >= 0 ? s.ranks[ri][1] : s.name + ' 입소 대기'}`;
  $('rBar').style.width = (nx ? Math.max(0, (last.n - lo) / (nx[0] - lo)) * 100 : 100) + '%';
}
```

(d) `cardText()`의 `TIERS[tierOf(last.n)].name`과 `drawCard()`의 `TIERS[tierOf(last.n)].name`을 모두 `last.label`로 바꾼다.

(e) `drawHist()`의 `` `측정 ${h.up}초` ``를 `` `측정 ${h.up}/${h.down}초${h.challenge ? ' 도전' : ''}` ``로 바꾼다.

- [ ] **Step 5: 스크립트 — 내 계급 화면·휴가권·가져오기**

(a) `function drawGame() { … }` 전체를 바꾼다.

```js
function myLabel(sc, hb) { const st = PU.statusOf(sc); return st.si < 0 ? st.label : `${st.label} ${hb.hobong}호봉`; }
function drawGame() {
  const now = Date.now(), st = statsOf(hist, now), sc = PU.scoreHistory(hist), hb = PU.hobongOf(sc, leaves, now);
  $('sBest').textContent = st.best; $('sTier').textContent = myLabel(sc, hb);
  $('sXp').textContent = sc.xpTotal; $('sStreak').textContent = st.streak + '일';
  $('ladders').innerHTML = PU.STATUSES.map((s, i) => {
    const lock = !(s.open && i < sc.unlocked), ri = PU.rankIdx(i, sc.best[i]);
    const why = !lock ? '' : i < sc.unlocked ? ' · 준비 중' : ` · ${PU.STATUSES[i - 1].name} ${PU.STATUSES[i - 1].ranks.at(-1)[1]} 달성 시 열림`;
    return `<h3>${s.name} <small class="note">${s.up}/${s.down}초${s.hold ? ` · 위에서 ${s.hold}초` : ''}${why}</small></h3>` +
      `<ol class="ladder${lock ? ' lock' : ''}">` + s.ranks.map(([m, name], j) => `<li class="${j < ri ? 'on' : j === ri ? 'cur' : ''}"><b>${m}</b>${name}</li>`).join('') + '</ol>';
  }).join('');
  $('badges').innerHTML = BADGES.map(b => `<div class="badge${have[b.id] ? ' got' : ''}"><i>${b.mark}</i>${b.name}<small>${have[b.id] ? fmtDate(have[b.id]).split(' ').slice(0, 2).join(' ') : b.desc}</small></div>`).join('');
  $('bCount').textContent = `${Object.keys(have).length}/${BADGES.length}`;
  $('warn').textContent = hb.warn ? `호봉이 깎이기까지 평일 ${PU.PENALTY_DAYS - hb.missed}일 남았어요. 한 세트 하면 유지돼요` : '';
  $('warn').classList.toggle('hidden', !hb.warn);
  $('leaveNote').textContent = `이번 달 ${PU.leavesLeft(leaves, now)}장 남음 · 1장 = 평일 ${PU.LEAVE_DAYS}일`;
  const gap = st.lastTest ? Math.floor((now - st.lastTest) / 864e5) : -1;
  const msg = gap >= 7 ? `마지막 측정이 ${gap}일 전이에요. 측정 모드로 계급을 다시 확인해 보세요.` : (!st.tests && st.sets ? '아직 측정 기록이 없어요. 측정 모드로 계급을 매겨 보세요.' : '');
  $('due').textContent = msg; $('due').classList.toggle('hidden', !msg || view === 'run');
}
```

(b) `$('clear').onclick` 줄 위에 넣는다.

```js
$('leave').onclick = () => {
  const now = Date.now(), today = dayKey(now);
  if (leaves.includes(today)) { toast('오늘은 이미 휴가권을 썼어요'); return; }
  if (PU.leaveDays(leaves).has(today)) { toast('이미 휴가 중이에요'); return; }
  if (PU.leavesLeft(leaves, now) <= 0) { toast('이번 달 휴가권을 다 썼어요'); return; }
  leaves.push(today); store.set('pu.leaves', leaves); drawGame(); toast(`휴가권을 썼어요. 평일 ${PU.LEAVE_DAYS}일은 쉰 날로 세지 않아요`);
};
$('imp').onclick = () => {
  const got = PU.parseExport($('impBox').value);
  if (!got.length) { toast('읽을 수 있는 기록이 없어요. 「기록 복사」 글을 그대로 붙여 넣어 주세요'); return; }
  const before = hist.length;
  hist = PU.mergeHist(hist, got); PU.ensureIds(hist); store.set('pu.hist', hist); // id는 합친 뒤에 붙인다(id가 있으면 분 단위 중복 판정을 건너뜀)
  backfillRanks(hist, have); store.set('pu.badges', have);
  $('impBox').value = ''; drawHist(); drawGame(); drawCfg();
  toast(`${hist.length - before}세트를 가져왔어요${got.length > hist.length - before ? ` (겹친 ${got.length - (hist.length - before)}세트 제외)` : ''}`);
};
```

- [ ] **Step 6: node 시험이 여전히 통과하는지와 문법 확인**

Run: `node --test && node -e "const s=require('fs').readFileSync('index.html','utf8').split('<script>')[1].split('</script>')[0]; new Function(s); console.log('syntax ok')"`
Expected: PASS 41건, `syntax ok`

- [ ] **Step 7: 브라우저로 확인(로컬 서버 `http://localhost:8765/`)**

시험 기록으로 아래를 확인하고, 끝나면 「기록 모두 지우기」로 지운다.
1. 측정 모드 1.5/1.5초로 시작→중단→개수 12→완료: 결과에 `+22 XP`, 「다음 계급(병장)까지 3개」, 「내 계급」에 「상병 1호봉」, 병 사다리에서 상병이 빨간색.
2. 박자 도전 켜고 측정→중단→개수 5→완료: 「5개째에서 놓침, 7개 차이」.
3. 훈련 모드로 2번 저장: 4세트째 결과에 「경험치 0 · 오늘 3세트를 다 채웠어요」.
4. 휴가권 「오늘부터 쓰기」 두 번: 두 번째는 「오늘은 이미 휴가권을 썼어요」. 시험 뒤 개발자 도구에서 `localStorage.removeItem('pu.leaves')`.
5. 「예전 앱 기록 붙여 넣기」에 `2026-12-01 07:00\t측정 1.5/1.5초\t3개`(시험용 가짜 기록)를 넣고 가져오기 → 「1세트를 가져왔어요」. 다시 가져오기 → 「0세트를 가져왔어요 (겹친 1세트 제외)」.
6. 콘솔에 오류가 없어야 한다.

- [ ] **Step 8: 커밋 (체크포인트 — 사용자에게 push 여부를 묻는다)**

```bash
git add index.html
git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit -m "화면: 신분 사다리·경험치·호봉·휴가권·박자 도전·옛 기록 가져오기"
```

---

### Task 8: 홈 화면 아이콘과 매니페스트

**Files:**
- Create: `manifest.webmanifest`, `icon-180.png`, `icon-192.png`

- [ ] **Step 1: 아이콘 만들기**

Run:
```bash
cd /c/Python/Project/54_Health/pullup-counter && python -c "
from PIL import Image
im = Image.open('icon-512.png')
for s in (180, 192): im.resize((s, s), Image.LANCZOS).save(f'icon-{s}.png', optimize=True)
print('ok')"
```
Expected: `ok`

- [ ] **Step 2: `manifest.webmanifest` 쓰기**

```json
{
  "name": "턱걸이 박자 카운터",
  "short_name": "턱걸이",
  "start_url": "./",
  "scope": "./",
  "display": "standalone",
  "background_color": "#121417",
  "theme_color": "#121417",
  "icons": [
    { "src": "icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "icon-512.png", "sizes": "512x512", "type": "image/png" }
  ]
}
```

- [ ] **Step 3: 확인** — 로컬 서버에서 Chrome 개발자 도구 Application → Manifest에 이름·아이콘 2개가 오류 없이 보인다.

- [ ] **Step 4: 커밋**

```bash
git add manifest.webmanifest icon-180.png icon-192.png
git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit -m "홈 화면 아이콘·매니페스트"
```

---

### Task 9: Supabase 표·접근 규칙·순위표 함수

**Files:**
- Create: `supabase/schema.sql`, `supabase/check_rls.sh`

- [ ] **Step 1: `supabase/schema.sql` 쓰기**

```sql
-- 턱걸이 박자 카운터 — 표·접근 규칙·순위표. Supabase SQL Editor에서 한 번 실행한다(다시 실행해도 안전).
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

alter table public.profiles enable row level security;
alter table public.sets enable row level security;
alter table public.leaves enable row level security;

drop policy if exists own_profile on public.profiles;
create policy own_profile on public.profiles for all to authenticated using (auth.uid() = id) with check (auth.uid() = id);
drop policy if exists own_sets on public.sets;
create policy own_sets on public.sets for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists own_leaves on public.leaves;
create policy own_leaves on public.leaves for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 주간 순위: 별명·계급 문자열·주간 경험치만 내보낸다. 하루 3세트 한도를 서버에서도 적용한다.
create or replace function public.leaderboard(week_start date)
returns table (nickname text, rank_label text, xp bigint, is_me boolean)
language sql stable security definer set search_path = public as $$
  with s as (
    select user_id, xp,
           row_number() over (partition by user_id, (at at time zone 'Asia/Seoul')::date order by at, id) as rn
    from sets
    where at >= (week_start::timestamp at time zone 'Asia/Seoul')
      and at <  ((week_start + 7)::timestamp at time zone 'Asia/Seoul')
      and n > 0
  )
  select p.nickname, p.rank_label,
         coalesce(sum(s.xp) filter (where s.rn <= 3), 0)::bigint as xp,
         p.id = auth.uid() as is_me
  from profiles p left join s on s.user_id = p.id
  group by p.id, p.nickname, p.rank_label
  order by xp desc, p.nickname;
$$;
revoke all on function public.leaderboard(date) from public, anon;
grant execute on function public.leaderboard(date) to authenticated;
```

- [ ] **Step 2: SQL Editor에서 실행** — 클립보드에 넣고 Chrome으로 붙여 넣는다.

Run (PowerShell): `Get-Content -Raw -Encoding UTF8 C:\Python\Project\54_Health\pullup-counter\supabase\schema.sql | Set-Clipboard`
Chrome: `https://supabase.com/dashboard/project/eyvpvinacwetyfoynxrd/sql/new` → 편집기 클릭 → Ctrl+A → Ctrl+V → Run(Ctrl+Enter).
Expected: 「Success. No rows returned」. 위험 경고 창이 뜨면 내용(표 생성·정책)을 사용자에게 보여 주고 확인받은 뒤 실행한다.

- [ ] **Step 3: `supabase/check_rls.sh` 쓰기**

```bash
#!/usr/bin/env bash
# 비로그인(publishable) 키로 남의 기록을 읽거나 쓰지 못하는지 확인한다.
B=https://eyvpvinacwetyfoynxrd.supabase.co
K=sb_publishable_xtzIFNF91NDRfjuf20f-Gw_RmBiNz52
H=(-H "apikey: $K" -H "Content-Type: application/json")
echo "1) sets 읽기(빈 목록이어야 함):"; curl -s "${H[@]}" "$B/rest/v1/sets?select=id&limit=1"; echo
echo "2) sets 쓰기(거부되어야 함):"; curl -s -o /dev/null -w "%{http_code}\n" "${H[@]}" -X POST "$B/rest/v1/sets" \
  -d '{"id":"00000000-0000-4000-8000-000000000000","user_id":"00000000-0000-4000-8000-000000000000","at":"2026-12-21T00:00:00Z","mode":"test","n":1,"xp":1}'
echo "3) profiles 읽기(빈 목록이어야 함):"; curl -s "${H[@]}" "$B/rest/v1/profiles?select=nickname"; echo
echo "4) leaderboard 비로그인 호출(거부되어야 함):"; curl -s -o /dev/null -w "%{http_code}\n" "${H[@]}" -X POST "$B/rest/v1/rpc/leaderboard" -d '{"week_start":"2026-12-21"}'
```

- [ ] **Step 4: 실행해서 확인**

Run: `bash supabase/check_rls.sh`
Expected:
```
1) sets 읽기(빈 목록이어야 함):
[]
2) sets 쓰기(거부되어야 함):
401
3) profiles 읽기(빈 목록이어야 함):
[]
4) leaderboard 비로그인 호출(거부되어야 함):
401
```
(2·4는 401 또는 403이면 통과. 200·201이면 멈추고 정책을 다시 본다.)

- [ ] **Step 5: 커밋**

```bash
git add supabase/schema.sql supabase/check_rls.sh
git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit -m "Supabase 표·접근 규칙·주간 순위 함수"
```

---

### Task 10: sync.js — 로그인·프로필·세트 올리기/내려받기

**Files:**
- Create: `sync.js`

- [ ] **Step 1: `sync.js` 쓰기**

```js
// sync.js — Supabase 로그인과 기록 동기화. supabase-js(UMD)를 먼저 불러야 한다.
// 주소와 publishable 키는 공개용 값이다. service_role·secret 키는 절대 넣지 않는다.
(function (root) {
'use strict';
const SB_URL = 'https://eyvpvinacwetyfoynxrd.supabase.co';
const SB_KEY = 'sb_publishable_xtzIFNF91NDRfjuf20f-Gw_RmBiNz52';
let sb = null, user = null;

function client() {
  if (!sb && root.supabase && root.supabase.createClient) {
    sb = root.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' } });
  }
  return sb;
}
// 로그인 상태가 바뀌면 onChange(user)를 부른다. 카카오 동의를 취소하고 돌아오면 'cancel'을 돌려준다.
async function init(onChange) {
  const cancelled = /error=access_denied/.test(location.hash);
  const c = client();
  if (c) {
    const { data } = await c.auth.getSession();
    user = data.session ? data.session.user : null;
    c.auth.onAuthStateChange((event, s) => {
      if (event !== 'SIGNED_IN' && event !== 'SIGNED_OUT') return;
      user = s ? s.user : null; if (onChange) onChange(user);
    });
  }
  if (/access_token|error=/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
  return cancelled ? 'cancel' : user;
}
function signIn() {
  const c = client(); if (!c) return Promise.reject(new Error('offline'));
  return c.auth.signInWithOAuth({ provider: 'kakao', options: { redirectTo: location.origin + location.pathname } });
}
function signOut() { const c = client(); user = null; return c ? c.auth.signOut() : Promise.resolve(); }
function kakaoName(u) { const m = (u && u.user_metadata) || {}; return String(m.full_name || m.name || m.preferred_username || m.user_name || '동료').slice(0, 12); }
function check(r) { if (r.error) throw r.error; return r.data; }

async function ensureProfile() {
  const c = client();
  const got = check(await c.from('profiles').select('nickname, rank_label').eq('id', user.id).maybeSingle());
  if (got) return got;
  const p = { id: user.id, nickname: kakaoName(user) };
  check(await c.from('profiles').insert(p));
  return { nickname: p.nickname, rank_label: null };
}
async function saveProfile(fields) { check(await client().from('profiles').update(fields).eq('id', user.id)); }

function toRow(h, xp) {
  return { id: h.id, user_id: user.id, at: new Date(h.at).toISOString(), mode: h.mode || 'test', n: h.n, up: h.up, down: h.down,
    challenge: !!h.challenge, challenge_ok: !!h.challengeOk, target: h.target || null, xp };
}
function fromRow(r) {
  const h = { id: r.id, at: Date.parse(r.at), n: r.n, up: Number(r.up), down: Number(r.down), mode: r.mode };
  if (r.challenge) Object.assign(h, { challenge: true, challengeOk: r.challenge_ok, target: r.target });
  return h;
}
async function pullSets() { // 1000개씩 끝까지 받는다(받은 개수가 1000보다 작으면 마지막). 같은 시각 기록이 쪽 경계에서 빠지지 않게 id로 한 번 더 정렬
  const all = [];
  for (let from = 0; ; from += 1000) {
    const part = check(await client().from('sets').select('*').order('at').order('id').range(from, from + 999));
    all.push(...part);
    if (part.length < 1000) break;
  }
  return all;
}
async function pushSets(list) { // list: [{ h, xp }]
  if (!list.length) return 0;
  check(await client().from('sets').upsert(list.map(x => toRow(x.h, x.xp)), { onConflict: 'id' }));
  return list.length;
}
async function pullLeaves() { return check(await client().from('leaves').select('start_day')).map(x => x.start_day); }
async function pushLeave(day) { check(await client().from('leaves').upsert({ user_id: user.id, start_day: day })); }
async function leaderboard(week) { return check(await client().rpc('leaderboard', { week_start: week })); }

root.PUSync = { init, signIn, signOut, kakaoName, ensureProfile, saveProfile, fromRow, pullSets, pushSets, pullLeaves, pushLeave, leaderboard,
  get user() { return user; } };
})(typeof globalThis !== 'undefined' ? globalThis : this);
```

- [ ] **Step 2: 문법 확인**

Run: `node -e "globalThis.location={hash:''};require('./sync.js');console.log(Object.keys(globalThis.PUSync).length)"`
Expected: `13`

- [ ] **Step 3: 커밋**

```bash
git add sync.js
git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit -m "sync.js: 카카오 로그인·프로필·기록 동기화·순위표 호출"
```

---

### Task 11: 화면에 로그인·동기화·순위표 연결

> 실제 구현은 검토 반영으로 달라짐 — sync.js·index.html이 기준.

**Files:**
- Modify: `index.html`

- [ ] **Step 1: 스크립트 불러오기** — `<script src="game.js"></script>` 줄을 바꾼다.

```html
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
<script src="game.js"></script>
<script src="sync.js"></script>
```

- [ ] **Step 2: HTML — 순위표 칸** — `<h2>배지 <small id="bCount"`로 시작하는 줄 바로 위에 넣는다.

```html
<h2>동료 순위 <small class="note" id="wk"></small></h2>
<div id="auth"><button class="ghost" id="login" style="width:100%">카카오로 로그인하고 순위표 보기</button></div>
<div id="me" class="hidden">
  <div class="set"><div><span id="meName"></span><small id="syncNote">로그인됨</small></div><button class="link" id="logout">로그아웃</button></div>
  <label class="nick">순위표 별명(12자 이내)<input id="boardNick" maxlength="12" autocomplete="off"></label>
</div>
<div id="linkBox" class="result hidden"><p>이 휴대폰 기록 <b id="linkN"></b>세트를 내 계정으로 올릴까요?</p><div class="row"><button class="ghost" id="linkYes">올리기</button><button class="ghost" id="linkNo">로그아웃</button></div></div>
<ol id="board"></ol>
<p class="note" id="boardGap"></p>
```

- [ ] **Step 3: 스크립트 — 로그인·동기화·순위표** — 맨 끝 `drawCfg(); drawHist(); setMode(…); drawGame(); show('idle');` 줄 바로 위에 넣는다.

```js
/* 로그인·동기화·순위표 */
let profile = null, loginDone = false, syncing = false, syncTimer = 0;
function setSyncNote(t) { $('syncNote').textContent = t || '로그인됨 · 기록이 계정에 저장돼요'; }
function drawAuth() {
  const u = PUSync.user;
  $('auth').classList.toggle('hidden', !!u); $('me').classList.toggle('hidden', !u);
  if (u) $('meName').textContent = (profile ? profile.nickname : PUSync.kakaoName(u)) + '님';
  else $('linkBox').classList.add('hidden');
  drawHist(); drawBoard();
}
async function afterLogin() {
  if (loginDone || !PUSync.user) return; loginDone = true;
  try { profile = await PUSync.ensureProfile(); $('boardNick').value = profile.nickname; } catch (e) { setSyncNote('프로필을 불러오지 못했어요'); }
  drawAuth();
  if (store.get('pu.linked', null) !== PUSync.user.id && hist.length) { $('linkN').textContent = hist.length; $('linkBox').classList.remove('hidden'); return; }
  store.set('pu.linked', PUSync.user.id); syncAll();
}
async function syncAll() {
  if (!PUSync.user || syncing || store.get('pu.linked', null) !== PUSync.user.id) return;
  syncing = true; setSyncNote('동기화 중…');
  try {
    const rows = await PUSync.pullSets();
    hist = PU.mergeHist(hist, rows.map(PUSync.fromRow)); store.set('pu.hist', hist);
    const xpById = new Map(rows.map(r => [r.id, r.xp])), sc = PU.scoreHistory(hist);
    await PUSync.pushSets(sc.rows.filter(r => xpById.get(r.h.id) !== r.xp).map(r => ({ h: r.h, xp: r.xp })));
    const lv = await PUSync.pullLeaves();
    for (const d of leaves) if (!lv.includes(d)) await PUSync.pushLeave(d);
    leaves = Array.from(new Set(leaves.concat(lv))).sort(); store.set('pu.leaves', leaves);
    const label = myLabel(sc, PU.hobongOf(sc, leaves, Date.now()));
    if (!profile || profile.rank_label !== label) { await PUSync.saveProfile({ rank_label: label }); if (profile) profile.rank_label = label; }
    backfillRanks(hist, have); store.set('pu.badges', have);
    setSyncNote(''); drawHist(); drawGame(); drawCfg(); drawBoard();
  } catch (e) { setSyncNote('동기화 대기 · 연결되면 다시 올려요'); }
  finally { syncing = false; }
}
function syncSoon() { clearTimeout(syncTimer); syncTimer = setTimeout(syncAll, 500); }
async function drawBoard() {
  const wk = PU.weekStart(Date.now()); $('wk').textContent = wk.slice(5).replace('-', '.') + '. 주';
  if (!PUSync.user) { $('board').innerHTML = '<li class="empty">로그인하면 이번 주 동료 순위가 보여요.</li>'; $('boardGap').textContent = ''; return; }
  try {
    const rows = await PUSync.leaderboard(wk);
    $('board').innerHTML = rows.length
      ? rows.map((r, i) => `<li class="${r.is_me ? 'me' : ''}"><span>${i + 1}. ${esc(r.nickname)} <small class="note">${esc(r.rank_label || '')}</small></span><b>${r.xp}</b></li>`).join('')
      : '<li class="empty">이번 주 기록이 아직 없어요.</li>';
    $('boardGap').textContent = PU.boardGap(rows);
  } catch (e) { $('board').innerHTML = '<li class="empty">연결되면 보여 드려요.</li>'; $('boardGap').textContent = ''; }
}
$('login').onclick = () => PUSync.signIn().catch(() => toast('로그인을 시작하지 못했어요. 인터넷 연결을 확인해 주세요'));
$('logout').onclick = () => PUSync.signOut().then(() => { loginDone = false; profile = null; drawAuth(); });
$('linkYes').onclick = () => { store.set('pu.linked', PUSync.user.id); $('linkBox').classList.add('hidden'); toast(`기록 ${hist.length}세트를 올려요`); syncAll(); };
$('linkNo').onclick = () => $('logout').onclick();
$('boardNick').onchange = async () => {
  const v = $('boardNick').value.trim().slice(0, 12);
  if (!v || !profile) { $('boardNick').value = profile ? profile.nickname : ''; return; }
  try { await PUSync.saveProfile({ nickname: v }); profile.nickname = v; drawAuth(); toast('별명을 바꿨어요'); } catch (e) { toast('별명을 바꾸지 못했어요'); }
};
window.addEventListener('online', syncSoon);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSoon(); });
PUSync.init(u => { loginDone = false; profile = null; drawAuth(); if (u) afterLogin(); })
  .then(r => { if (r === 'cancel') toast('로그인을 취소했어요'); drawAuth(); afterLogin(); })
  .catch(() => drawAuth());
```

- [ ] **Step 4: 동기화 시점 연결**

(a) `finish()` 맨 끝(`else if (got.length) toast(…);` 다음)에 `syncSoon();`을 넣는다.
(b) `$('leave').onclick` 안 `drawGame();` 다음에 `syncSoon();`을 넣는다.
(c) `$('imp').onclick` 안 `drawCfg();` 다음에 `syncSoon();`을 넣는다.
(d) `drawHist()`의 `$('clear').classList.toggle('hidden', !hist.length);`를 바꾼다(로그인 중엔 서버에 남으므로 지우기를 숨긴다).

```js
  $('clear').classList.toggle('hidden', !hist.length || !!PUSync.user);
```

- [ ] **Step 5: 문법·시험 확인**

Run: `node --test && node -e "const s=require('fs').readFileSync('index.html','utf8').split('<script>')[1].split('</script>')[0]; new Function(s); console.log('syntax ok')"`
Expected: PASS 41건, `syntax ok`

- [ ] **Step 6: 로컬에서 로그인 없이 동작 확인** — `http://localhost:8765/`에서 「동료 순위」에 「로그인하면 이번 주 동료 순위가 보여요」, 콘솔 오류 없음. (로그인은 Supabase 허용 주소가 Pages라서 배포 뒤에 확인한다.)

- [ ] **Step 7: 커밋 후 배포 (체크포인트 — 사용자 확인 뒤 push)**

```bash
git add index.html
git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit -m "화면: 카카오 로그인·기록 동기화·주간 동료 순위표"
git push origin main
```
Expected: 1~2분 뒤 `curl -s https://sang-ilahn.github.io/pullup-counter/sync.js | head -2`에 `// sync.js` 줄이 보인다.

---

### Task 12: 배포본으로 로그인·순위표 확인 (PC Chrome)

- [ ] **Step 1: 로그인** — Chrome에서 `https://sang-ilahn.github.io/pullup-counter/` → 「카카오로 로그인하고 순위표 보기」. 이미 동의한 계정이라 바로 돌아온다. 확인: 「○○님」, 주소창에 `#access_token`이 남지 않음.
- [ ] **Step 2: 첫 연결** — PC 브라우저에 기록이 없으면 확인 칸 없이 동기화된다. 「동료 순위」에 내 줄(0XP)이 빨간색으로 보인다.
- [ ] **Step 3: 시험 세트** — 훈련 모드로 「시험」 세트 1개(개수 1)를 저장한다. 결과 `+0 XP`(1×0.5 버림), 순위표 0XP 그대로. Supabase Table Editor → `sets`에 1행이 생겼는지 본다.
- [ ] **Step 4: 다른 사람 행이 안 보이는지** — 개발자 도구 콘솔: `await PUSync.pullSets()` → 내 행만 나온다.
- [ ] **Step 5: 정리** — Supabase Table Editor에서 시험 행을 지우고, 브라우저에서 `localStorage.removeItem('pu.hist')` 뒤 새로고침. 순위표 0XP 확인.

---

### Task 13: 휴대폰 실기기 확인 (사용자와 함께)

- [ ] **Step 1: 옛 앱 기록 복사** — 사용자가 옛 홈 화면 아이콘(claude.ai)에서 「기록 복사」를 누른다.
- [ ] **Step 2: 새 주소 열기** — 아이폰 Safari에서 `https://sang-ilahn.github.io/pullup-counter/` → 공유 → 홈 화면에 추가(철봉 아이콘 확인).
- [ ] **Step 3: 홈 화면 앱에서 로그인** — 새 아이콘으로 열고 카카오 로그인. 확인: 로그인 뒤 홈 화면 앱으로 돌아와 「○○님」이 보인다.
  - 돌아오지 못하거나 로그인이 유지되지 않으면(아이폰 홈 화면 앱은 Safari와 저장 공간이 따로다): `index.html`의 `<meta name="apple-mobile-web-app-capable" content="yes">`와 매니페스트 `"display": "standalone"`을 `"browser"`로 바꿔 Safari 탭으로 열리게 하고 다시 시험한다. 결과를 README에 적는다.
- [ ] **Step 4: 옛 기록 붙여 넣기** — 「예전 앱 기록 붙여 넣기」에 붙여 넣고 가져오기 → 「n세트를 가져왔어요」 → 「이 휴대폰 기록 n세트를 내 계정으로 올릴까요?」가 나오면 「올리기」.
- [ ] **Step 5: 실제 세트 1개** — 다음 운동 때 측정 또는 훈련 세트를 하고 결과 화면과 순위표를 확인한다(실제 기록이므로 지우지 않는다).
- [ ] **Step 6: 옛 아이콘 삭제** — 기록 수가 맞으면 옛 아이콘을 지운다.

---

### Task 14: 문서 정리

**Files:**
- Modify: `README.md`(pullup-counter), `docs/superpowers/specs/2026-12-21-gamification-design.md`
- Modify: `C:\Python\Project\54_Health\pullup\README.md` (private health-records)

- [ ] **Step 1: pullup-counter `README.md`에 절 추가**

```markdown
## 구조
- `index.html` 화면 · `game.js` 계산(시험: `node --test`) · `sync.js` Supabase 연결
- `supabase/schema.sql` 표·접근 규칙·순위표 함수(SQL Editor에서 실행), `supabase/check_rls.sh` 비로그인 접근 차단 확인
- 설계: `docs/superpowers/specs/2026-12-21-gamification-design.md`, 계획: `docs/superpowers/plans/2026-12-21-gamification.md`
```

- [ ] **Step 2: 설계 문서 상태 줄** — `- 상태: 사용자 검토 대기`를 `- 상태: 구현 완료(YYYY-MM-DD, 실제 날짜)`로 바꾼다.

- [ ] **Step 3: 커밋·push (pullup-counter)**

```bash
git add README.md docs/superpowers/specs/2026-12-21-gamification-design.md
git -c user.name=Sang-ilAhn -c user.email=24732517+Sang-ilAhn@users.noreply.github.com commit -m "문서: 구조·상태 갱신"
git push origin main
```

- [ ] **Step 4: health-records `pullup/README.md`** — 「턱걸이 박자 카운터 앱」 절에 새 주소·카카오 로그인·순위표 시작일을 적고, 54_Health는 같은 턴에 커밋·push한다.

```bash
cd /c/Python/Project/54_Health && git add pullup/README.md && git commit -m "턱걸이 앱: 새 주소·동료 순위표" && git push
```
