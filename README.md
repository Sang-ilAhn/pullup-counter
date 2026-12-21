# 턱걸이 박자 카운터

박자에 맞춰 올라가고 내려오며 개수를 소리로 세어 주는 턱걸이 타이머.
측정 모드(박자)와 훈련 모드(개수만 입력), 군 계급 등급·배지·기록 카드가 있다.

- 화면: GitHub Pages (`index.html` 한 장)
- 기록: 휴대폰 브라우저에 먼저 저장하고, 카카오로 로그인하면 Supabase(서울)에 올려 기기 간 동기화·주간 동료 순위표에 쓴다. 로그인하지 않아도 혼자 쓸 수 있다.
- 게임: 신분(병 → 부사관, 장교·장성은 보여 주기)·계급·경험치·호봉·휴가권·박자 도전.

## 구조
- `index.html` 화면 · `game.js` 계산(시험: `node --test`) · `sync.js` Supabase 연결(publishable 키만)
- `supabase/schema.sql` 표·접근 규칙·순위표 함수(SQL Editor에서 실행, 다시 실행해도 안전), `supabase/check_rls.sh` 비로그인 접근 차단 확인
- 설계: `docs/superpowers/specs/2026-12-21-gamification-design.md`, 계획: `docs/superpowers/plans/2026-12-21-gamification.md`
- 시작점: claude.ai에서 만든 판(2026-12-21)을 그대로 옮김.
- 외부 라이브러리: `vendor/supabase-2.120.1.js` = supabase-js 2.120.1 UMD 빌드(출처 `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.js`, 223,362바이트). CDN 변경에 영향받지 않게 저장소에 고정했다.
