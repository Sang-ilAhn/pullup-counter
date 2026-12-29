// story.js — 이야기(연재) 화면용 순수 함수. 서버·저장소·화면을 건드리지 않는다(시험: tests/story.test.js).
// 원고는 이 저장소에 없다(비공개 저장소 → Supabase story_episodes). 여기는 받은 본문을 안전한 HTML로 바꾸는 일만 한다.
// 본문 표기(원고 Markdown의 일부만): 빈 줄 = 문단, 「> 」로 시작하는 줄 = 머리글·예고(작은 글), 「▸ 」 = 평가표 갱신 줄,
//   「* * *」 = 장면 바꿈, `글` = 화면 속 글자(메일·일지), **글** = 굵게. 그 밖의 기호는 글자 그대로 보인다(HTML은 모두 이스케이프).
(function (root) {
'use strict';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 한 줄 안의 꾸밈: 이스케이프한 뒤에 `…`·**…**만 태그로 바꾼다(짝이 맞을 때만)
const inline = s => esc(s).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');

function renderBody(md) {
  const lines = String(md == null ? '' : md).replace(/\r\n?/g, '\n').split('\n');
  const out = []; let para = [], note = [];
  const flushPara = () => { if (para.length) out.push('<p>' + para.map(inline).join('<br>') + '</p>'); para = []; };
  const flushNote = () => { if (note.length) out.push('<p class="snote">' + note.filter(x => x !== '').map(inline).join('<br>') + '</p>'); note = []; };
  for (const raw of lines) {
    const t = raw.trim();
    if (t === '') { flushPara(); flushNote(); continue; }
    if (/^>/.test(t)) { flushPara(); note.push(t.replace(/^>\s?/, '').trim()); continue; }
    flushNote();
    if (t === '---' || /^#{1,6}\s/.test(t)) { flushPara(); continue; } // 화 구분선·제목 줄은 화면이 따로 그린다
    if (/^\*\s\*\s\*$/.test(t)) { flushPara(); out.push('<hr class="sbrk">'); continue; }
    if (/^▸\s/.test(t)) { flushPara(); out.push('<p class="sgrade">' + inline(t) + '</p>'); continue; }
    para.push(t);
  }
  flushPara(); flushNote();
  return out.join('');
}

// 원고 파일(「## n화 · 제목」 절들)을 화 단위로 자른다. 첫 「## 」 앞(작가 메모)은 버린다. 원고 올리기 스크립트가 쓴다
function splitEpisodes(md) {
  const text = String(md == null ? '' : md).replace(/\r\n?/g, '\n');
  const parts = text.split(/\n(?=## )/), eps = [];
  for (const part of parts) {
    const m = /^## (\d+)화 · (.+)\n([\s\S]*)$/.exec(part.replace(/^\n+/, ''));
    if (!m) continue;
    const body = m[3].replace(/\n-{3,}\s*$/, '').trim();
    eps.push({ ep: Number(m[1]), title: m[2].trim(), body });
  }
  return eps;
}

// 댓글: 앞뒤 공백을 빼고 1~200자(서버 story_comment_add와 같은 규칙). 통과하면 다듬은 글, 아니면 null
const COMMENT_MAX = 200;
function cleanComment(s) { const b = String(s == null ? '' : s).trim(); return b.length >= 1 && b.length <= COMMENT_MAX ? b : null; }

// 새 댓글 점: 화마다 마지막 댓글 시각이 내가 그 화를 마지막으로 본 시각보다 뒤면 true. seen = {episode id: ISO 시각}
function hasNew(row, seen) {
  if (!row || !row.last_comment_at) return false;
  const s = seen && seen[row.id];
  return !s || Date.parse(row.last_comment_at) > Date.parse(s);
}

// 댓글 시각: 오늘이면 「오후 3:05」, 아니면 「12. 28.」(KST 기준으로 쓰도록 tz를 받는다 — 시험은 'Asia/Seoul')
function commentTime(iso, now, tz) {
  const d = new Date(iso), n = new Date(now == null ? Date.now() : now), o = { timeZone: tz || undefined };
  const day = x => x.toLocaleDateString('ko-KR', o);
  if (day(d) === day(n)) return d.toLocaleTimeString('ko-KR', Object.assign({ hour: 'numeric', minute: '2-digit' }, o));
  return d.toLocaleDateString('ko-KR', Object.assign({ month: 'numeric', day: 'numeric' }, o));
}

// 첫 화면 새 소식(운동 탭 맨 위 줄·부대 탭 점): 안 본 행정반 소식(seen 시각 뒤에 공개된 것, 새것부터 온다)과
// 안 읽은 연재(read에 없는 열린 화). 줄은 소식 먼저, 연재 다음 — 최대 두 줄. go = 누르면 갈 곳 {notice: id} / {ep: id}
function newsSummary(eps, read, notices, seen) {
  const unread = (Array.isArray(eps) ? eps : []).filter(r => r && !(read && read[r.id]));
  const s = Date.parse(seen || '') || 0;
  const fresh = (Array.isArray(notices) ? notices : []).filter(n => n && (Date.parse(n.publish_at) || 0) > s);
  const lines = [];
  if (fresh.length) {
    const n = fresh[0];
    lines.push({ text: `${n.kind === 'real' ? '공지' : '행정반 소식'} · ${n.title}${fresh.length > 1 ? ` 외 ${fresh.length - 1}건` : ''}`, go: { notice: n.id } });
  }
  if (unread.length) {
    const first = unread[0], last = unread[unread.length - 1];
    lines.push(unread.length === 1
      ? { text: `새 연재 · ${last.ep}화 「${last.title}」`, go: { ep: last.id } }
      : { text: `안 읽은 연재 ${unread.length}화 · ${first.ep}화 「${first.title}」부터`, go: { ep: first.id } });
  }
  return { unread: unread.length, notices: fresh.length, lines };
}

// 목록 한 줄 지표(끝에 올린 날짜): 조회수가 맨 앞(늘 보임 — 서버에서 못 받았으면 뺀다), 반응은 0이면 빼고, 댓글은 늘. v = {views}, x = {likes, hypes, superchats}
function listMeta(v, x, comments, date) {
  const n = (o, k) => (o && Number(o[k])) || 0;
  return [v ? '조회 ' + n(v, 'views') : '', n(x, 'likes') ? '❤️ ' + n(x, 'likes') : '', n(x, 'hypes') ? '🔥 ' + n(x, 'hypes') : '',
    n(x, 'superchats') ? '⭐ ' + n(x, 'superchats') : '', '댓글 ' + (Number(comments) || 0), date || ''].filter(Boolean).join(' · ');
}

const api = { renderBody, splitEpisodes, cleanComment, hasNew, commentTime, newsSummary, listMeta, COMMENT_MAX };
root.PUStory = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
