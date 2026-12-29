// story.js — 이야기 화면 순수 함수 시험
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../story.js');

test('본문: 문단·머리글·평가표 줄·장면 바꿈', () => {
  const md = '> D-1 · 주인공 · 특이사항: 없음\n\n첫 문장이다.\n\n둘째 줄은\n이어진다.\n\n* * *\n\n▸ 기록 갱신 · 1회\n\n> 다음 화 예고 · 예시';
  assert.equal(S.renderBody(md),
    '<p class="snote">D-1 · 주인공 · 특이사항: 없음</p><p>첫 문장이다.</p><p>둘째 줄은<br>이어진다.</p>' +
    '<hr class="sbrk"><p class="sgrade">▸ 기록 갱신 · 1회</p><p class="snote">다음 화 예고 · 예시</p>');
});

test('본문: HTML은 모두 이스케이프하고 `…`·**…**만 꾸민다', () => {
  assert.equal(S.renderBody('<script>alert(1)</script> & "q"'), '<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;q&quot;</p>');
  assert.equal(S.renderBody('메일 `22:11 · 0714` 그리고 **굵게**'), '<p>메일 <code>22:11 · 0714</code> 그리고 <b>굵게</b></p>');
  assert.equal(S.renderBody('`<b>`'), '<p><code>&lt;b&gt;</code></p>');
});

test('본문: 여러 줄 인용(빈 > 줄 포함)은 한 덩어리, 구분선·제목 줄은 버린다', () => {
  assert.equal(S.renderBody('> 특집입니다. (약 3분)\n>\n> D-2 · 주인공'), '<p class="snote">특집입니다. (약 3분)<br>D-2 · 주인공</p>');
  assert.equal(S.renderBody('## 0화 · 제목\n\n본문\n\n---'), '<p>본문</p>');
  assert.equal(S.renderBody(null), '');
  assert.equal(S.renderBody('줄1\r\n줄2'), '<p>줄1<br>줄2</p>');
});

test('원고 자르기: 작가 메모는 버리고 화 번호·제목·본문', () => {
  const md = '# 제목\n\n> 작가 메모\n\n---\n\n## 0화 · 예시 제목 가\n\n> D-140\n\n첫 문장.\n\n---\n\n## 1화 · 예시 제목 나\n\n둘째.\n';
  assert.deepEqual(S.splitEpisodes(md), [
    { ep: 0, title: '예시 제목 가', body: '> D-140\n\n첫 문장.' },
    { ep: 1, title: '예시 제목 나', body: '둘째.' }]);
  assert.deepEqual(S.splitEpisodes('## 4화 · 사내 체육대회 (특집)\r\n\r\n본문\r\n'), [{ ep: 4, title: '사내 체육대회 (특집)', body: '본문' }]);
});

test('댓글: 앞뒤 공백을 빼고 1~200자', () => {
  assert.equal(S.cleanComment('  좋아요  '), '좋아요');
  assert.equal(S.cleanComment('   '), null);
  assert.equal(S.cleanComment(''), null);
  assert.equal(S.cleanComment('가'.repeat(200)), '가'.repeat(200));
  assert.equal(S.cleanComment('가'.repeat(201)), null);
});

test('새 댓글 점: 마지막 댓글이 마지막으로 본 시각보다 뒤일 때만', () => {
  const row = { id: 's1-00', last_comment_at: '2026-12-29T01:00:00Z' };
  assert.equal(S.hasNew(row, {}), true);
  assert.equal(S.hasNew(row, { 's1-00': '2026-12-29T01:00:00Z' }), false);
  assert.equal(S.hasNew(row, { 's1-00': '2026-12-29T00:59:00Z' }), true);
  assert.equal(S.hasNew({ id: 's1-01', last_comment_at: null }, {}), false);
});

test('댓글 시각: 오늘이면 시각, 아니면 날짜(KST)', () => {
  const now = Date.parse('2026-12-29T06:00:00Z'); // KST 15:00
  assert.match(S.commentTime('2026-12-29T05:30:00Z', now, 'Asia/Seoul'), /2:30/);
  assert.match(S.commentTime('2026-12-28T05:30:00Z', now, 'Asia/Seoul'), /12\. 28\./);
});
