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

test('첫 화면 새 소식: 소식 먼저·연재 다음, 읽은 화·본 소식은 빠짐', () => {
  const eps = [{ id: 's1-00', ep: 0, title: '가' }, { id: 's1-01', ep: 1, title: '나' }, { id: 's1-02', ep: 2, title: '다' }];
  const nts = [{ id: 3, kind: 'real', title: '새 기능', publish_at: '2026-12-29T03:00:00Z' }, { id: 2, kind: 'unit', title: '부대 소식', publish_at: '2026-12-28T03:00:00Z' }];
  const a = S.newsSummary(eps, {}, nts, '');
  assert.deepEqual(a.lines, [{ text: '공지 · 새 기능 외 1건', go: { notice: 3 } }, { text: '안 읽은 연재 3화 · 0화 「가」부터', go: { ep: 's1-00' } }]);
  assert.equal(a.unread, 3); assert.equal(a.notices, 2);
  const b = S.newsSummary(eps, { 's1-00': 1, 's1-01': 1 }, nts, '2026-12-28T12:00:00Z');
  assert.deepEqual(b.lines, [{ text: '공지 · 새 기능', go: { notice: 3 } }, { text: '새 연재 · 2화 「다」', go: { ep: 's1-02' } }]);
  const c = S.newsSummary(eps, { 's1-00': 1, 's1-01': 1, 's1-02': 1 }, nts, '2026-12-29T03:00:00Z');
  assert.deepEqual(c, { unread: 0, notices: 0, lines: [] });
  assert.deepEqual(S.newsSummary(null, null, null, null).lines, []);
  assert.equal(S.newsSummary([], {}, [{ id: 1, kind: 'unit', title: '철봉일보', publish_at: '2026-12-29T00:00:00Z' }], '').lines[0].text, '행정반 소식 · 철봉일보');
});

test('목록 지표: 조회수가 맨 앞, 0인 반응은 빼고 댓글은 늘', () => {
  assert.equal(S.listMeta({ views: 12 }, { likes: 3, hypes: 0, superchats: 1 }, 2), '조회 12 · ❤️ 3 · ⭐ 1 · 댓글 2');
  assert.equal(S.listMeta({ views: 0 }, null, 0), '조회 0 · 댓글 0');
  assert.equal(S.listMeta(null, { likes: 1 }, '4'), '❤️ 1 · 댓글 4'); // 조회수를 못 받았으면 뺀다
  assert.equal(S.listMeta({ views: 5 }, null, 1, '12. 29.'), '조회 5 · 댓글 1 · 12. 29.');
});

// 날짜 연재 + 「한 번 땡기고 봅시다!」(2026-12-29)
test('공개 시각 문구: 오늘·내일·그 뒤(한국 시간)', () => {
  const now = Date.parse('2026-12-29T05:00:00Z'); // 12-29(화) 14:00 KST
  assert.equal(S.openAtText('2026-12-29T22:00:00Z', now, 'Asia/Seoul'), '내일 오전 7:00'); // 12-30 07:00 KST
  assert.equal(S.openAtText('2026-12-29T08:00:00Z', now, 'Asia/Seoul'), '오늘 오후 5:00');
  assert.equal(S.openAtText('2027-01-03T22:00:00Z', now, 'Asia/Seoul'), '1월 4일(월) 오전 7:00');
  assert.equal(S.openAtText('엉터리', now, 'Asia/Seoul'), '');
});
test('잠긴 다음 화 권고·목록 안내', () => {
  const now = Date.parse('2026-12-29T05:00:00Z'), row = { id: 's1-05', ep: 5, status: 'locked', published_at: '2026-12-29T22:00:00Z' };
  assert.deepEqual(S.pullPrompt(row, now, 'Asia/Seoul', false),
    { title: '한 번 땡기고 봅시다!', note: '오늘 턱걸이 1세트(1개 이상)를 하면 5화를 지금 볼 수 있어요. 안 해도 내일 오전 7:00에 열려요.' });
  assert.equal(S.pullPrompt(row, now, 'Asia/Seoul', true).note, '오늘 땡긴 기록을 올리는 중이에요. 올라가면 바로 열려요.');
  assert.equal(S.lockLine(row, now, 'Asia/Seoul'), '내일 오전 7:00 공개 · 한 번 땡기면 지금 열려요');
  assert.equal(S.lockLine(Object.assign({}, row, { status: 'early' }), now, 'Asia/Seoul'), '땡겨서 먼저 열림 · 내일 오전 7:00 공개');
  assert.equal(S.lockLine({ status: 'open' }, now, 'Asia/Seoul'), '');
});
test('새 소식: 잠긴 다음 화는 안 읽은 연재로 치지 않는다(먼저 열린 화는 친다)', () => {
  const eps = [{ id: 's1-04', ep: 4, title: '라', status: 'open' }, { id: 's1-05', ep: 5, title: '마', status: 'locked' }];
  assert.equal(S.newsSummary(eps, { 's1-04': 1 }, [], '').unread, 0);
  eps[1].status = 'early';
  assert.deepEqual(S.newsSummary(eps, { 's1-04': 1 }, [], '').lines, [{ text: '새 연재 · 5화 「마」', go: { ep: 's1-05' } }]);
});
