// index.html 골격 점검(브라우저 없이): 이름·패널·탭·지운 것 — UI 설계 1-1·2·8절
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.webmanifest'), 'utf8'));
const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));

test('이름은 철봉부대, 옛 이름은 남지 않는다', () => {
  assert.match(html, /<title>철봉부대<\/title>/);
  assert.match(html, /name="apple-mobile-web-app-title" content="철봉부대"/);
  assert.equal(manifest.name, '철봉부대');
  assert.equal(manifest.short_name, '철봉부대');
  assert.match(readme, /^# 철봉부대/);
  assert.match(html, /철봉부대 · 박자에 맞춰 한 개 더/);
  assert.doesNotMatch(html, /턱걸이 박자 카운터/);
  assert.doesNotMatch(readme, /턱걸이 박자 카운터/);
});

test('패널 4개와 하단 탭 막대, 주소 해시는 쓰지 않는다', () => {
  for (const id of ['pWork', 'pBoard', 'pUnit', 'pMe', 'tabs', 'chip', 'hLogin', 'trial', 'warn']) assert.ok(ids.has(id), id);
  assert.match(html, /safe-area-inset-bottom/);
  assert.doesNotMatch(html, /location\.hash|hashchange|history\.(push|replace)State/);
});

test('지운 것: 기록 복사·붙여 넣기·박자 조절기·기본값으로', () => {
  for (const id of ['exp', 'expBox', 'impBox', 'imp', 'impWrap', 'reset', 'o_up', 'o_down']) assert.ok(!ids.has(id), id);
  assert.doesNotMatch(html, /exportText|parseExport|data-d=|class="step"/);
});

test('옮긴 것은 남아 있다: 앞으로 추가될 것·무음 안내·홈 화면 추가', () => {
  assert.match(html, /앞으로 추가될 것/);
  assert.match(html, /무음 모드에서는 소리가 작거나/);
  assert.match(html, /홈 화면에 추가하는 법/);
});

test('나 탭: 신분증·요약·차트·시트 세 종류의 뼈대', () => {
  for (const id of ['idCard', 'kpi', 'chart', 'chartNote', 'ladders', 'leave', 'sickBtn', 'badges', 'hist', 'histMore', 'openSet', 'openHow', 'sSet', 'sHow', 'sQ', 'sQtext']) assert.ok(ids.has(id), id);
  for (const id of ['sSet', 'sHow', 'sQ']) assert.match(html, new RegExp(`id="${id}"[^>]*role="dialog"[^>]*aria-modal="true"`), id);
  assert.match(html, /data-q="rank"/); assert.match(html, /data-q="hobong"/); assert.match(html, /data-q="xp"/);
  assert.match(html, /data-q="leave"/); assert.match(html, /data-q="sick"/);
});

test('나 탭: 잠금 문구·빈 차트 문구·도움말 문구', () => {
  assert.match(html, /기록이 쌓이면 여기에 그려져요/);
  assert.match(html, /달성 시 열림/);
  assert.match(html, /🔒 \$\{s\.id === 'gen' \? '★' : '◇'\} \?\?\?/); // 장교·장성 한 줄(이름·박자·계급 숨김)
  assert.match(html, /이 되면 열려요/);
  assert.match(html, /홈 화면 앱으로 쓰면 로그인이 가장 오래 유지돼요/);
  assert.match(html, /로그인하면 쓸 수 있어요/);
});

test('설정 시트로 옮긴 것: 별명·로그아웃·기록 모두 지우기, 순위 탭에는 남기지 않는다', () => {
  const set = html.slice(html.indexOf('id="sSet"'), html.indexOf('id="sHow"'));
  for (const id of ['voice', 'awake', 'boardNick', 'logout', 'clear']) assert.ok(set.includes(`id="${id}"`), id);
  const board = html.slice(html.indexOf('id="pBoard"'), html.indexOf('id="pUnit"'));
  for (const id of ['boardNick', 'logout']) assert.ok(!board.includes(`id="${id}"`), id);
});

test('옛 요약(연속 칸)·details 설정·도움말은 없다', () => {
  assert.ok(!ids.has('sStreak')); assert.ok(!ids.has('setBox')); assert.ok(!ids.has('help'));
});

/* 엠블럼(UI 설계 16절): emblemSvg·plateSvg 코드를 꺼내 node에서 실행해 본다 */
const PU = require('../game.js');
const emblemSrc = html.slice(html.indexOf('let svgSeq = 0;'), html.indexOf('// 서버가 계산한 값(profiles.hobong'));
const escSrc = html.slice(html.indexOf('const esc = s =>'), html.indexOf('\n', html.indexOf('const esc = s =>')));
const E = new Function('PU', escSrc + '\n' + emblemSrc + '\nreturn { emblemSvg, plateSvg, rankMark, esc, pbMarkSvg };')(PU);

test('엠블럼: 출석 6종과 각인판 4단계 색', () => {
  for (const l of ['-', '동', '은', '금', '개근', '휴가']) assert.match(E.emblemSvg(l, 44), /<svg /, l);
  assert.match(E.emblemSvg('휴가', 44), /휴가/);
  assert.match(E.emblemSvg('개근', 44), /#ff4a3a/); // 붉은 광륜
  assert.doesNotMatch(E.emblemSvg('동', 44), /<g transform/); // 동은 날개 없음
  assert.match(E.emblemSvg('금', 44), /<g transform/);
  const glow = { 3: '#ff9a52', 12: '#b9c8e0', 25: '#ffd65c', 52: '#ff4a3a' };
  for (const [n, c] of Object.entries(glow)) assert.ok(E.plateSvg(Number(n), 52).includes(`stroke="${c}"`), n);
  assert.match(E.plateSvg(6, 52), /근속/); assert.doesNotMatch(E.plateSvg(6, 26), />근속</); // 작게 그리면 숫자만
});

test('엠블럼: 그라데이션·필터 id는 호출마다 달라 한 화면에 여럿 있어도 겹치지 않는다', () => {
  const all = [E.emblemSvg('금', 44), E.emblemSvg('금', 26), E.emblemSvg('개근', 26), E.plateSvg(12, 52), E.plateSvg(12, 26)].join('');
  const idsFound = [...all.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(idsFound).size, idsFound.length);
  for (const m of all.matchAll(/url\(#([^)]+)\)/g)) assert.ok(idsFound.includes(m[1]), m[1]); // 참조한 id는 모두 정의돼 있다
});

test('병 계급장: 패치(52×40, 국방색 바탕·밝은 테두리)에 작대기 이병 1 ~ 병장 4, 훈련병·부사관은 글자만', () => {
  const bars = l => [...E.rankMark(l).matchAll(/<rect x="[\d.]+" y="[\d.]+" width="31" height="5"/g)].length; // 폭 60%(31/52)·높이 5
  assert.equal(bars('이병'), 1); assert.equal(bars('병장'), 4);
  assert.match(E.rankMark('상병'), /viewBox="0 0 52 40"[^>]*width:52px;height:40px/);
  assert.match(E.rankMark('상병'), /fill="#2f3a26" stroke="#b9c58a"/);
  assert.equal(E.rankMark('훈련병'), ''); assert.equal(E.rankMark('하사'), '');
  assert.equal(E.rankMark('constructor'), ''); assert.equal(E.rankMark('__proto__'), ''); // 객체 기본 키는 계급이 아니다
});

test('엠블럼·각인판: 서버 값은 이스케이프하고 기본 키·이상한 호봉에 흔들리지 않는다', () => {
  assert.doesNotMatch(E.emblemSvg('"><img src=x onerror=alert(1)>', 40), /<img/);
  assert.match(E.emblemSvg('toString', 40), /stroke-dasharray/); // 객체 기본 키는 「없음」 모양
  assert.match(E.plateSvg('x<b>', 30), />1</); assert.doesNotMatch(E.plateSvg('x<b>', 30), /<b>/);
});

test('PB 마크: 금빛 「PB」 엠블럼 SVG, id는 호출마다 고유', () => {
  const a = E.pbMarkSvg(110), b = E.pbMarkSvg(20);
  assert.match(a, />PB</); assert.match(a, /aria-label="최고 기록 경신"/); assert.match(a, /#fff3b0/); // 금 엠블럼 색
  const ids2 = [...(a + b).matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids2).size, ids2.length);
});

test('PB 축하·오늘 카드·순위 표식: 문구와 뼈대', () => {
  assert.match(html, /'최고 기록 경신!'/);
  assert.match(html, /\$\{pb\.from\} → \$\{pb\.to\}개\$\{pb\.xp > 0 \? ` · \+\$\{pb\.xp\} XP` : ''\}/); // 「12 → 13개 · +10 XP」, 지급분 0이면 XP 생략
  assert.match(html, /최고 기록 경신! \$\{pbText\(pb\)\}/); // 진급 축하에 PB 줄을 합친다
  assert.ok(ids.has('cBrag')); assert.match(html, /\$\('brag'\)\.onclick\(\)/);
  assert.match(html, /prefers-reduced-motion:reduce\)\{\.cbox i\.pb\{animation:none;box-shadow:none\}\.cbox i\.pb::before\{display:none\}\}/);
  assert.match(html, /row\.targetHit && row\.prevBest > 0/); // 기준선(첫 측정) 제외
  assert.match(html, /오늘 PB \$\{pbRow\.h\.n\}개/);
  assert.match(html, /r\.pb_week \? '<span class="pbtag" role="img" aria-label="이번 주 최고 기록 경신">PB<\/span>'/);
});

test('판 표시: game.js·sync.js를 같은 상수(PU_BUILD)로 불러오고 섞이면 한 번만 다시 불러온다', () => {
  assert.equal([...html.matchAll(/const PU_BUILD = /g)].length, 1);
  assert.match(html, /game\.js\?v=' \+ PU_BUILD/); assert.match(html, /sync\.js\?v=' \+ PU_BUILD/);
  assert.doesNotMatch(html, /<script src="(game|sync)\.js"/);
  assert.match(html, /window\.PU && PU\.RULE_V2 && window\.PUSync && PUSync\.pullProfile/);
  assert.match(html, /sessionStorage\.setItem\('pu\.stale'[\s\S]{0,30}location\.reload\(\)/);
});

test('접근성·모양: 탭은 aria-current, 박자 버튼 aria-pressed, 축하 창 Esc, 한글 줄바꿈, 무대 높이 고정', () => {
  assert.doesNotMatch(html, /role="tab"|role="tablist"|aria-selected/);
  assert.match(html, /aria-current="page"/);
  assert.match(html, /aria-pressed="\$\{pr === x\}"/);
  assert.match(html, /e\.key === 'Escape' && !\$\('cele'\)\.classList\.contains\('hidden'\)/);
  assert.match(html, /word-break:keep-all;overflow-wrap:anywhere/);
  assert.match(html, /\.cue\{[^}]*min-height:66px/);
  assert.match(html, /\.hbtn\{min-height:44px/); assert.match(html, /\.presets button\{min-height:44px/);
});

test('휴가권·부상 휴가: 로그인 상태에서만, 확인 창, 끝내기 안내', () => {
  assert.match(html, /휴가권을 쓸까요\?/); assert.match(html, /부상 휴가를 시작할까요\?/); assert.match(html, /부상 휴가를 끝낼까요\?/);
  assert.match(html, /연결되면 쓸 수 있어요/); assert.match(html, /로그인하면 쓸 수 있어요/);
  assert.match(html, /오늘까지 부상 휴가 · 내일부터 정상 경험치/);
});

test('순위 탭: 보일 때만 서버 호출, 별명 정하기 전 안내, 닫힌 주 알림은 계정별 키', () => {
  assert.match(html, /if \(tab !== 'Board'\) return;/);
  assert.match(html, /if \(t === 'Board'\) drawBoard\(\)/);
  assert.match(html, /별명을 정하면 순위가 보여요/);
  assert.match(html, /pu\.closedN\.' \+ uid/); assert.doesNotMatch(html, /'pu\.closedN'/);
});

test('줄·별(stripes·stars) 표시는 화면에서 쓰지 않는다', () => {
  assert.doesNotMatch(html, /\.stripes|\.stars|▮/);
});

test('운동 탭: 오늘 카드·보급 줄·훈련 4칸·결과 화면 줄', () => {
  for (const id of ['today', 'tPlan', 'tAchRow', 'tAch', 'tGoal', 'tBar', 'tSupply', 'tCount', 'tMinus', 'tPlus1', 'tPlus5', 'tReset',
    'rXp', 'rParts', 'rSupply', 'rPay', 'rCheck', 'rNudge', 'rLogin']) assert.ok(ids.has(id), id);
  assert.ok(!ids.has('due'), '측정 권유 띠는 오늘 카드가 대신한다');
  assert.match(html, /확인 권장 · 최근 4주에 5개 넘게 올랐어요\. 박자를 지켰다면 그대로 두세요/);
  assert.match(html, /오늘 권장 \$\{sg\}개 · −\/\+로 고쳐서 저장/);
  assert.match(html, /근력엔 권장 \$\{sg\}개/);
  assert.match(html, /PUSync\.drawSupply\(day\)/); // 보급 열기
  assert.match(html, /pu\.nudge/); // 로그인 권유는 하루 한 번
  assert.match(html, /\.kakao\{background:#FEE500;color:rgba\(0,0,0,\.85\)/);
});

test('동기화 뒤 서버 값(프로필 호봉·출석, 세트 xp)을 다시 받고, 마감 알림은 개수가 바뀔 때만', () => {
  assert.match(html, /refreshServer/); assert.match(html, /PUSync\.pullProfile\(\)/); assert.match(html, /pu\.closedN/);
  assert.match(html, /shownHobong/); assert.match(html, /shownBadge/);
});

test('순위 탭: 제목·? 시트·로그인 전 카드·공동 순위 줄·기준 문구', () => {
  const board = html.slice(html.indexOf('id="pBoard"'), html.indexOf('id="pUnit"'));
  assert.match(board, /이번 주 경험치 순위/);
  assert.match(board, /data-q="board"/);
  assert.match(board, /동료와 이번 주 경험치를 겨뤄 보세요/);
  for (const id of ['auth', 'login', 'nickBox', 'linkBox', 'board', 'boardGap', 'boardNote', 'wk']) assert.ok(board.includes(`id="${id}"`), id);
  assert.match(html, /PU\.boardRows\(rows\)\.map\(boardLi\)/);
  assert.match(html, /<small>공동<\/small>/); // 같은 경험치는 같은 순위(공동)
  assert.match(html, /plateSvg\(r\.hobong[\s\S]{0,60}emblemSvg\(r\.badge/); // 줄마다 근속 각인판·출석 엠블럼
  assert.match(html, /경험치 규칙 시범 운영 중 — 확정 전/);
});

test('선택 버튼(.modes): 고른 쪽은 반전색·체크, 안 고른 쪽은 흐린 글씨로 구분한다', () => {
  const rule = html.match(/\.modes button\{background:transparent;color:light-dark\((#\w{6}),(#\w{6})\)/), line = html.match(/--line:light-dark\((#\w{6}),(#\w{6})\)/);
  const lum = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
  for (const i of [1, 2]) { const [hi, lo] = [lum(rule[i]), lum(line[i])].sort((a, b) => b - a); assert.ok((hi + 0.05) / (lo + 0.05) >= 4.5, `안 고른 버튼 글씨 대비 ${i}`); }
  assert.match(html, /\.modes button\[aria-pressed=true\]\{background:var\(--ink\);color:var\(--bg\)/);
  assert.match(html, /\.modes button\[aria-pressed=true\]::before\{content:\"✓\"/);
});
