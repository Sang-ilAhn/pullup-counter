// 뽐내기 카드: 누른 맥락(축하 창 종류·결과 화면)에 맞는 카드 종류·복사 문구·이름 고르기 — index.html의 순수 함수 블록을 꺼내 node에서 실행한다
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PU = require('../game.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cut = (from, to) => { const a = html.indexOf(from), b = html.indexOf(to, a); assert.ok(a >= 0 && b > a, from); return html.slice(a, b); };
const cheerSrc = cut('const CHEER = {', '\n};') + '\n};';
const pureSrc = cut('/* 뽐내기 카드 — 순수 함수', '/* 뽐내기 카드 — 순수 함수 끝 */');
const escSrc = cut('const esc = s =>', '\n');
const emblemSrc = cut('let svgSeq = 0;', '// 서버가 계산한 값(profiles.hobong');
const C = new Function('PU', [cheerSrc, pureSrc, escSrc, emblemSrc].join('\n') +
  '\nreturn { cardKind, cardCopy, cardNick, cardBadges, promoRank, svgForCanvas, plateSvg, rankMark, pbMarkSvg, emblemSvg };')(PU);

const set = (o = {}) => Object.assign({ n: 7, test: true, label: '이병', got: [], pb: null, st: { total: 40, streak: 2 } }, o);

/* 카드 종류 고르기 */
test('결과 화면에서 누른 세트가 PB면 PB 카드(이전 최고 → 새 기록)', () => {
  assert.deepEqual(C.cardKind(null, set({ n: 4, pb: { from: 3, to: 4, xp: 10 } })), { kind: 'pb', from: 3, to: 4 });
});

test('결과 화면에서 누른 세트가 PB가 아니면 개수 중심의 일반 세트 카드', () => {
  assert.deepEqual(C.cardKind(null, set()), { kind: 'set' });
  assert.deepEqual(C.cardKind(null, set({ test: false })), { kind: 'set' }); // 훈련 세트
});

test('PB 축하 창에서 누르면 그 창의 PB 값으로 PB 카드', () => {
  assert.deepEqual(C.cardKind({ id: 'pb', pb: { from: 12, to: 13 } }, set({ n: 13 })), { kind: 'pb', from: 12, to: 13 });
});

test('진급 축하 창에서 누르면 세트 개수 카드가 아니라 새 계급 카드(제목은 축하 창과 같은 말)', () => {
  const k = C.cardKind({ id: 'r15', pb: null }, set({ n: 15, pb: { from: 13, to: 15 } }));
  assert.equal(k.kind, 'promo'); assert.equal(k.rank, '병장'); assert.equal(k.title, '병장 진급'); assert.equal(k.pb, null);
  assert.equal(C.cardKind({ id: 'r6' }, set()).rank, '이병');
  assert.equal(C.cardKind({ id: 'k5' }, set()).title, '하사 임관'); // 축하 창 「하사 임관을 축하합니다」와 같은 말
  assert.equal(C.cardKind({ id: 'k14' }, set()).rank, '원사');
});

test('UDT 만점(r18)은 병장 계급장에 「UDT 만점」 제목', () => {
  const k = C.cardKind({ id: 'r18' }, set({ n: 18 }));
  assert.deepEqual([k.kind, k.rank, k.title], ['promo', '병장', 'UDT 만점']);
});

test('진급 축하에 PB가 합쳐져 있으면 진급 카드에 PB 줄을 함께 싣는다(종류는 진급)', () => {
  const k = C.cardKind({ id: 'r12', pb: { from: 10, to: 12, xp: 20 } }, set({ n: 12 }));
  assert.equal(k.kind, 'promo'); assert.deepEqual(k.pb, { from: 10, to: 12 });
});

test('입대 축하 창에서 누르면 입대 카드', () => {
  assert.equal(C.cardKind({ id: 'first' }, set({ n: 2 })).kind, 'join');
});

test('여러 축하가 쌓였을 때는 지금 보이는 창의 종류를 따른다(입대 다음 진급 창이면 진급 카드)', () => {
  const l = set({ n: 6, got: ['first', 'r3', 'r6'] });
  assert.equal(C.cardKind({ id: 'first' }, l).kind, 'join');
  assert.equal(C.cardKind({ id: 'r6' }, l).kind, 'promo');
});

test('기록이 없으면 카드도 없다, 알 수 없는 축하 id·객체 기본 키는 결과 화면처럼 고른다', () => {
  assert.equal(C.cardKind(null, null), null);
  assert.deepEqual(C.cardKind({ id: 'constructor' }, set()), { kind: 'set' });
  assert.deepEqual(C.cardKind({ id: 'r10' }, set()), { kind: 'set' }); // 두 자릿수 배지는 진급이 아니다
  assert.equal(C.promoRank('__proto__'), ''); assert.equal(C.promoRank('r99'), '');
});

test('결과 화면에서 누른 세트로 진급했으면 진급 카드(가장 높은 계급, PB가 겹치면 함께)', () => {
  const k = C.cardKind(null, set({ n: 15, got: ['r12', 'r15', 'pb'], pb: { from: 11, to: 15 } }));
  assert.equal(k.kind, 'promo'); assert.equal(k.rank, '병장'); assert.equal(k.title, '병장 진급'); assert.deepEqual(k.pb, { from: 11, to: 15 });
  assert.equal(C.cardKind(null, set({ got: ['k5'] })).title, '하사 임관');
  assert.deepEqual(C.cardKind(null, set({ got: ['first', 'pb'] })), { kind: 'set' }); // 입대 카드는 축하 창에서만
  assert.deepEqual(C.cardKind(null, set({ got: ['r10', 's3'] })), { kind: 'set' }); // 진급이 아닌 배지
});

test('PB 값이 올라간 것이 아니면(같거나 낮음) PB 카드를 만들지 않는다', () => {
  assert.deepEqual(C.cardKind(null, set({ pb: { from: 5, to: 5 } })), { kind: 'set' });
  assert.deepEqual(C.cardKind({ id: 'pb', pb: null }, set()), { kind: 'set' });
});

/* 복사 문구: 카드 종류에 맞게, 세부 규칙 설명 없이 */
test('복사 문구: PB는 「철봉부대 최고 기록 경신! 턱걸이 3 → 4개」', () => {
  assert.equal(C.cardCopy({ kind: 'pb', from: 3, to: 4 }, set({ n: 4 })), '철봉부대 최고 기록 경신! 턱걸이 3 → 4개');
});

test('복사 문구: 진급은 「철봉부대 병장 진급!」, 입대는 「철봉부대 입대!」', () => {
  assert.equal(C.cardCopy(C.cardKind({ id: 'r15' }, set()), set()), '철봉부대 병장 진급!');
  assert.equal(C.cardCopy(C.cardKind({ id: 'r18' }, set()), set()), '철봉부대 UDT 만점!');
  assert.equal(C.cardCopy({ kind: 'join' }, set()), '철봉부대 입대!');
});

test('복사 문구: 일반 세트는 개수 중심(박자·배지 같은 세부 설명 없음), 계급이 없으면 계급을 빼고', () => {
  assert.equal(C.cardCopy({ kind: 'set' }, set({ n: 7, label: '이병' })), '철봉부대 턱걸이 7개 · 이병');
  assert.equal(C.cardCopy({ kind: 'set' }, set({ n: 2, label: '입소 대기' })), '철봉부대 턱걸이 2개');
  assert.equal(C.cardCopy({ kind: 'set' }, set({ n: 10, test: false })), '철봉부대 턱걸이 훈련 10개 · 누적 40개');
  assert.doesNotMatch(C.cardCopy({ kind: 'set' }, set({ got: ['s3'] })), /초|배지|XP/);
  assert.equal(C.cardCopy(null, null), '');
});

/* 이름: 로그인했으면 순위표 별명, 아니면 이 휴대폰에 남긴 값 */
test('카드 이름: 로그인해 별명이 있으면 순위표 별명, 없으면 이 휴대폰에 쓴 값', () => {
  assert.equal(C.cardNick(true, '철봉대장', '옛이름'), '철봉대장');
  assert.equal(C.cardNick(false, '철봉대장', '옛이름'), '옛이름');
  assert.equal(C.cardNick(true, '', '옛이름'), '옛이름');           // 별명을 아직 안 정함
  assert.equal(C.cardNick(true, null, null), '');
  assert.equal(C.cardNick(false, null, 42), '');                   // 이상한 저장값은 버린다
});

/* 일반 카드의 배지 줄: 카드 주제(입대·PB·진급)와 겹치는 배지는 빼고 이름만 */
test('일반 카드 배지 줄: 입대·PB·진급 배지는 빼고(그 카드가 따로 있다) 나머지 배지 이름만', () => {
  assert.equal(C.cardBadges(['first', 'pb', 'r6', 'k5', 's3', 't100']), '3일 연속, 누적 100개');
  assert.equal(C.cardBadges(['r10', 'r18']), '두 자릿수');          // 두 자릿수는 진급이 아니라 남는다
  assert.equal(C.cardBadges([]), ''); assert.equal(C.cardBadges(['없는배지']), '');
});

/* 캔버스용 SVG: data URL 이미지로 읽히게 xmlns·크기를 붙이고 바깥 칩(span)을 벗긴다 */
test('svgForCanvas: 칩(span)을 벗기고 xmlns·폭·높이를 붙이며 스타일 크기는 지운다', () => {
  for (const m of [C.plateSvg(12, 48), C.emblemSvg('금', 40), C.rankMark('병장'), C.pbMarkSvg(110)]) {
    const s = C.svgForCanvas(m, 300, 250);
    assert.match(s, /^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(s, /^<svg [^>]*width="300" height="250"/);
    assert.doesNotMatch(s.slice(0, s.indexOf('>')), /style=/);
    assert.doesNotMatch(s, /<span|<\/span>/);
    assert.ok(s.endsWith('</svg>'));
    assert.equal((s.match(/<svg/g) || []).length, 1);
  }
  assert.equal(C.svgForCanvas('', 10, 10), ''); assert.equal(C.svgForCanvas(C.rankMark('하사'), 10, 10), ''); // 계급장이 없는 계급
});

test('뽐내기 카드 화면: 축하 창 종류를 기억해 뽐내기에 넘기고, 이미지가 안 읽히면 그 요소만 빼고 그린다', () => {
  assert.match(html, /celeNow = \{ id, pb: pb \|\| null \}/);
  assert.match(html, /\$\('cBrag'\)\.onclick = \(\) => \{ cardFrom = celeNow;/);
  assert.match(html, /\$\('brag'\)\.onclick = \(\) => \{ const src = cardFrom; cardFrom = null;/); // 결과 화면에서 누르면 늘 null(축하 맥락이 남지 않는다)
  assert.match(html, /img\.onerror = \(\) => done\(null\)/);
  assert.match(html, /const PU_BUILD = '20261224c';/);
  assert.doesNotMatch(html, /last\.got\.slice\(0, 4\)/); // 옛 배지 동그라미 줄은 없다
});
