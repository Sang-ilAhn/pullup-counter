# 턱걸이 박자 카운터

박자에 맞춰 올라가고 내려오며 개수를 소리로 세어 주는 턱걸이 타이머.
측정 모드(박자)와 훈련 모드(개수만 입력), 군 계급 등급·배지·기록 카드가 있다.

- 화면: GitHub Pages (`index.html` 한 장)
- 기록: 지금은 각 휴대폰 브라우저에만 저장. 동료 순위표용 공유 저장(Supabase + 카카오 로그인)을 붙이는 중.
- 시작점: claude.ai에서 만든 판(2026-12-21)을 그대로 옮김.
- 외부 라이브러리: `vendor/supabase-2.120.1.js` = supabase-js 2.120.1 UMD 빌드(출처 `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.js`, 223,362바이트). CDN 변경에 영향받지 않게 저장소에 고정했다.
