# 철봉부대

박자에 맞춰 올라가고 내려오며 개수를 소리로 세어 주는 턱걸이 타이머.
측정 모드(박자)와 훈련 모드(개수만 입력), 군 계급 등급·배지·기록 카드가 있다.

- 화면: GitHub Pages (`index.html` 한 장)
- 기록: 휴대폰 브라우저에 먼저 저장하고, 카카오로 로그인하면 Supabase(서울)에 올려 기기 간 동기화·주간 동료 순위표에 쓴다. 로그인하지 않아도 혼자 쓸 수 있다.
- 게임: 신분(병 → 부사관, 장교·장성은 보여 주기)·계급·경험치·호봉·휴가권·박자 도전.

## 구조
- `index.html` 화면 · `game.js` 계산(시험: `node --test`) · `sync.js` Supabase 연결(publishable 키만)
- `plan.js` 나의 훈련 계획(오늘의 처방·되먹임·예상, 순수 함수). 상태 `pu.plan`은 이 휴대폰에만 두고 서버로 보내지 않는다. 못 받아도 앱은 예전 권장(최고 − 2)으로 돈다. 설계: `docs/superpowers/specs/2026-12-27-training-plan-design.md`
- `supabase/schema.sql` 표·접근 규칙·순위표 함수(SQL Editor에서 실행, 다시 실행해도 안전), `supabase/check_rls.sh` 비로그인 접근 차단 확인
- 설계: `docs/superpowers/specs/2026-12-21-gamification-design.md`, 계획: `docs/superpowers/plans/2026-12-21-gamification.md`
- 시작점: claude.ai에서 만든 판(2026-12-21)을 그대로 옮김.
- 외부 라이브러리: `vendor/supabase-2.120.1.js` = supabase-js 2.120.1 UMD 빌드(출처 `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.js`, 223,362바이트). CDN 변경에 영향받지 않게 저장소에 고정했다.
- 글꼴: `vendor/fonts/barlow-condensed-{600,800}-latin.woff2` = Barlow Condensed(숫자용) Google Fonts v13 latin 파일(출처 `https://fonts.gstatic.com/s/barlowcondensed/v13/`), 라이선스 SIL OFL 1.1(`vendor/fonts/OFL.txt`, google/fonts 저장소 `ofl/barlowcondensed/OFL.txt`). 바깥 글꼴 주소가 늘어지면 화면이 안 그려져서 저장소에 두었다(2026-12-27).
