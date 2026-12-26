// 화면 다듬기 — 검토 workout-4(글꼴)·a11y-1·a11y-3·a11y-4·a11y-5·a11y-6·workout-5·workout-7·server-5
// 브라우저 없이 index.html의 CSS·문구·코드를 읽어 계약을 확인한다(실제 화면은 playwright로 따로 봤다)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PU = require('../game.js');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
const cut = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return html.slice(a, b); };

// WCAG 명암비
const lum = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const v = name => { const m = css.match(new RegExp(`--${name}:light-dark\\((#\\w{6}),(#\\w{6})\\)`)); assert.ok(m, name); return { light: m[1], dark: m[2] }; };
const RED = css.match(/--red:(#\w{6})/)[1];

/* 글꼴(workout-4) */
test('글꼴은 저장소의 woff2로만 쓴다: 바깥 글꼴 주소를 부르지 않고 swap으로 먼저 그린다', () => {
  assert.doesNotMatch(html, /<link[^>]+href="https?:/); // preconnect·구글 글꼴 CSS 링크 없음
  assert.doesNotMatch(css, /@import|url\(\s*["']?https?:/);
  const faces = [...css.matchAll(/@font-face\{([^}]*)\}/g)].map(m => m[1]);
  assert.deepEqual(faces.map(f => f.match(/font-weight:(\d+)/)[1]), ['600', '800']); // 예전 링크가 부르던 굵기 그대로
  for (const f of faces) {
    assert.match(f, /font-family:"Barlow Condensed"/); assert.match(f, /font-display:swap/);
    const file = f.match(/src:url\((vendor\/fonts\/[\w.-]+\.woff2)\) format\("woff2"\)/)[1];
    const buf = fs.readFileSync(path.join(ROOT, file));
    assert.equal(buf.subarray(0, 4).toString('latin1'), 'wOF2', file); assert.ok(buf.length > 10000, file);
  }
});

test('글꼴 라이선스(SIL OFL 1.1) 파일을 글꼴 옆에 둔다', () => {
  const ofl = fs.readFileSync(path.join(ROOT, 'vendor', 'fonts', 'OFL.txt'), 'utf8');
  assert.match(ofl, /SIL Open Font License, Version 1\.1/); assert.match(ofl, /Barlow Project Authors/);
});

test('서비스 워커는 넣지 않았다(판이 섞이는 위험 — 별도 작업)', () => {
  assert.doesNotMatch(html, /serviceWorker/);
});

/* 못 딴 배지·잠긴 계급표(a11y-1) */
test('못 딴 배지는 원형 도장만 흐리게 하고 글씨는 흐리게 하지 않는다', () => {
  assert.match(css, /\.badge:not\(\.got\) i\{opacity:\.42\}/);
  assert.doesNotMatch(css, /\.badge:not\(\.got\)\{[^}]*opacity/);
  assert.doesNotMatch(css, /\.badge\.lock\{[^}]*opacity/);
});

test('잠긴 계급표는 흐리게 하지 않고 바탕을 비운 점선 칸으로 구분한다', () => {
  assert.doesNotMatch(css, /ol\.ladder\.lock\{[^}]*opacity/);
  assert.match(css, /ol\.ladder\.lock li:not\(\.on\):not\(\.cur\)\{background:transparent;border:1px dashed var\(--steel\);padding:5px 1px\}/); // 채운 칸(on·cur)이 생겨도 흰 글씨가 빈 바탕에 놓이지 않게 // 테두리만큼 안쪽 여백을 줄여 칸 크기는 같다
});

test('배지·잠긴 계급표 글씨는 나 탭 바탕 위에서 라이트·다크 모두 4.5:1 이상', () => {
  const soft = v('soft'), ink = v('ink'), bg = v('bg');
  for (const m of ['light', 'dark']) {
    assert.ok(ratio(soft[m], bg[m]) >= 4.5, `조건 글·계급표 ${m} ${ratio(soft[m], bg[m]).toFixed(2)}`);
    assert.ok(ratio(ink[m], bg[m]) >= 4.5, `배지 이름 ${m}`);
  }
});

/* 하단 탭(a11y-3) */
test('지금 탭은 색만이 아니라 위쪽 빨간 막대로도 구분하고, 글씨는 본문색이라 4.5:1을 넘는다', () => {
  assert.match(css, /#tabs button\[aria-current=page\]\{color:var\(--ink\)\}/);
  assert.match(css, /#tabs button\[aria-current=page\]::before\{content:"";position:absolute;top:0;[^}]*height:3px;[^}]*background:var\(--red\)\}/);
  assert.doesNotMatch(css, /#tabs button\[aria-current=page\]\{color:var\(--red\)\}/);
  assert.match(css, /#tabs button\{position:relative;[^}]*min-height:60px/); // 막대는 겹쳐 그려 탭 높이는 그대로
  const ink = v('ink'), panel = v('panel');
  for (const m of ['light', 'dark']) { assert.ok(ratio(ink[m], panel[m]) >= 4.5, m); assert.ok(ratio(RED, panel[m]) >= 3, `막대 ${m}`); }
});

/* 스위치(a11y-4) */
test('스위치: 모양은 58×34 그대로, 누르는 높이는 위아래 5px씩 넓혀 44px', () => {
  assert.match(css, /\.toggle\{width:58px;min-height:34px;/);
  assert.match(css, /\.toggle::before\{content:"";position:absolute;left:0;right:0;top:-5px;bottom:-5px\}/);
  assert.equal(34 + 5 + 5, 44);
});

test('스위치 꺼짐(라이트): 바탕이 흰 손잡이·화면 바탕·패널과 3:1 이상, 켜짐(빨강)과 다른 색', () => {
  const off = css.match(/\.toggle\{[^}]*background:light-dark\((#\w{6}),(#\w{6})\)/)[1], bg = v('bg'), panel = v('panel');
  assert.ok(ratio(off, '#ffffff') >= 3, `손잡이 ${ratio(off, '#ffffff').toFixed(2)}`);
  assert.ok(ratio(off, bg.light) >= 3, `화면 바탕 ${ratio(off, bg.light).toFixed(2)}`);
  assert.ok(ratio(off, panel.light) >= 3, '패널');
  assert.notEqual(off.toLowerCase(), RED.toLowerCase());
  assert.match(css, /\.toggle\[aria-pressed=true\]\{background:var\(--red\)\}/);
});

/* 낮은 화면(a11y-6·workout-5·a11y-5) */
test('중단 화면 설명은 한 줄로 짧게 — 「늘릴 수 없다」는 + 를 누르면 알림으로 나온다', () => {
  const adj = cut('<div class="adj">', '</div>');
  assert.match(adj, /<p>많이 셌으면 빼서 고쳐 주세요<\/p>/);
  assert.doesNotMatch(adj, /<p>[^<]*늘릴 수는 없어요/);
  assert.match(html, /toast\('박자가 센 개수까지만 올릴 수 있어요'\)/);
});

test('낮은 화면에서만: 측정·중단 중 철봉 그림을 줄여 완료 단추가 첫 화면에 들어온다(넓은 화면은 그대로)', () => {
  assert.match(css, /@media\(max-height:700px\)\{body\.notabs \.stage svg\{height:136px\}\}/);
  assert.match(css, /@media\(max-height:600px\)\{body\.notabs \.stage\{[^}]*\}body\.notabs \.stage svg\{height:120px\}\}/);
  assert.match(css, /\nsvg\{width:108px;height:200px;display:block\}/); // 기본 크기는 그대로
});

test('낮은 화면 저장 뒤: 명언이 맨 위에 그대로 있고, 결과(경험치·보급)가 채워진 칸보다 앞으로 온다', () => {
  const m = css.match(/@media\(max-height:830px\)\{([^@]*)\}/); assert.ok(m, '830px 이하 규칙');
  const r = m[1];
  assert.match(r, /body\.isdone #pWork\{display:flex;flex-direction:column\}/); assert.match(r, /body\.isdone #vDone\{display:contents\}/);
  const ord = sel => Number((r.match(new RegExp(sel.replace(/[.#]/g, '\\$&') + '\\{order:(\\d)')) || [])[1]);
  assert.deepEqual([ord('body.isdone #vDone .result'), ord('body.isdone #today'), ord('body.isdone #again')], [1, 2, 3]);
  assert.doesNotMatch(r, /#rQuote|\.quote\{order/); // 명언은 order 0 그대로 = 맨 위
  assert.ok(html.indexOf('id="rQuote"') < html.indexOf('id="today"') && html.indexOf('id="today"') < html.indexOf('id="vDone"')); // 넓은 화면 순서(명언 → 칸 → 결과)는 그대로
});

test('가로로 눕힌 낮은 화면: 큰 숫자와 그림을 줄이고, 측정을 시작하면 무대를 맨 위로 올린다', () => {
  assert.match(css, /@media\(orientation:landscape\) and \(max-height:500px\)\{\.num\{font-size:clamp\(80px,30vh,120px\)\}\.stage svg\{height:120px\}\}/);
  assert.match(cut('function show(v)', 'function fmtDate'), /if \(v === 'run' && matchMedia\('\(orientation: landscape\) and \(max-height: 500px\)'\)\.matches\) document\.querySelector\('\.stage'\)\.scrollIntoView\(\{ block: 'start' \}\);/);
});

/* 박자 도전(workout-7) */
test('도전에 성공해 저장하면 도전을 끄고, 실패하면 다시 할 수 있게 켜 둔다(finish 안 한 줄)', () => {
  const all = cut('function finish(mode)', 'const CHEER'), fin = all.slice(all.indexOf('hist.unshift(rec)')); // 기록을 넣은 뒤의 흐름(앞에는 이미 저장된 초안을 걸러 내는 이른 반환이 있다)
  assert.ok(fin.startsWith('hist.unshift(rec)'));
  assert.equal((fin.match(/cfg\.chal = false/g) || []).length, 1);
  assert.match(fin, /if \(rec\.challenge && row\.chalOk\) \{ cfg\.chal = false; store\.set\('pu\.cfg2', cfg\); \}/);
  assert.ok(fin.indexOf('cfg.chal = false') < fin.indexOf('drawCfg()')); // 저장 직후 스위치 그림도 꺼진다
});

test('도전 기록이 최고·계급에 안 들어간다는 것을 도전 설명·결과·도움말(계급·경험치)에 적는다', () => {
  const NOTE = '도전 기록은 최고·계급에 넣지 않아요';
  assert.match(cut('function drawCfg()', '/* 버튼 */'), new RegExp(`chalNote'\\)\\.textContent = .*${NOTE}`));
  assert.match(cut('function showResult()', '// 오늘 보급 열기'), new RegExp(`last\\.challenge \\? ' · ${NOTE}'`));
  const helpHtml = new Function('PU', 'plateSvg', cut('function helpHtml(key)', "document.addEventListener('click'") + '\nreturn helpHtml;')(PU, () => '');
  assert.match(helpHtml('rank').html, /<li>박자 도전 기록은 최고·계급에 넣지 않아요<\/li>/);
  assert.match(helpHtml('xp').html, new RegExp(`<li>${NOTE}</li><li>성공하면 도전은 저절로 꺼져요</li>`));
});

test('game.js 판정과 맞다: 도전 세트는 최고에 들어가지 않는다', () => {
  const S = (n, o = {}) => Object.assign({ id: 'c' + n + (o.challenge ? 'x' : ''), at: PU.kts('2027-01-05', 12, n), n, up: 1.5, down: 1.5, mode: 'test' }, o);
  const sc = PU.scoreHistory([S(12), S(13, { down: 2, challenge: true })], {});
  assert.equal(sc.best[0], 12);
});

/* 계정 삭제 안내(server-5) */
test('설정(로그인 상태)에 「계정과 기록 삭제는 운영자에게 요청해 주세요」 한 줄, 연락처는 적지 않는다', () => {
  const acct = cut('<div id="setAcct"', '<div class="sbottom">');
  assert.match(acct, /<p class="note" id="acctDel">계정과 기록 삭제는 운영자에게 요청해 주세요<\/p>/);
  assert.doesNotMatch(acct, /@|https?:|010-/);
});
