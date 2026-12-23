// compute.js — 서버 재계산(rescore)의 계산 부분. DB를 모르는 순수 함수만 둔다(브라우저·Deno·node 공용).
// 규칙은 하나도 여기 쓰지 않는다: 점수·호봉·휘장·계급은 전부 game.js(PU)의 함수를 그대로 부른다.
// 그래서 PU를 인자로 받는다 — Deno에서는 globalThis.PU, node 시험에서는 require('../../../game.js').
//
// 두 단계로 쓴다(index.ts):
//   1단계 compute(PU, {..., supply: {}}) → needSupplyDays(보급 문턱을 넘은 평일 중 값을 모르는 날)
//   index.ts가 그 날짜마다 supply_of(d)를 불러 값을 얻는다
//   2단계 compute(PU, {..., supply: {날짜: 값}}) → needSupplyDays가 비면 최종값
// 보급 문턱을 넘는 날은 보급 값과 무관하다(그날 세트 개수 합과 병 최고로만 정해짐) — 그래서 1단계에서 날짜를 다 알 수 있다.
(function (root) {
'use strict';

class BadRequest extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const asUuid = v => { const s = typeof v === 'string' ? v.toLowerCase() : ''; if (!UUID.test(s)) throw new BadRequest('user_id가 uuid가 아닙니다'); return s; };

// 시각: ISO 문자열, ms 숫자, Date 어느 것이든 ms로
function toMs(at) {
  const t = at instanceof Date ? at.getTime() : typeof at === 'number' ? at : Date.parse(at);
  if (!Number.isFinite(t)) throw new Error('세트 시각을 읽을 수 없습니다');
  return t;
}
// DB sets 행 → game.js 기록. sync.js fromRow와 같은 규칙(up·down은 Number, 도전 세트만 challenge 필드)
function toHist(r) {
  const h = { id: r.id, at: toMs(r.at), n: Number(r.n), up: Number(r.up), down: Number(r.down), mode: r.mode };
  if (r.hold != null) h.hold = Number(r.hold);
  if (r.challenge) Object.assign(h, { challenge: true, challengeOk: !!r.challenge_ok, target: r.target });
  return h;
}
// DB sick_leaves 행 → game.js 형식
const toSick = r => ({ start: r.start_day, end: r.end_day == null ? null : r.end_day });

/* input: { sets, leaves: [날짜], sick: [{start_day,end_day}], holidays: [날짜], supply: {날짜: 값}, now: ms }
 * 반환: { needSupplyDays, complete, xpById, xpTotal, pending, hobong, badge, rankLabel, unlocked, pbAt(ms 또는 null) }
 * complete가 false이면 값을 모르는 날의 세트는 보급 0으로 계산된 값이다(지어내지 않는다). */
function compute(PU, input) {
  const hist = (input.sets || []).map(toHist);
  const holidays = new Set(input.holidays || []), sick = (input.sick || []).map(toSick), leaves = input.leaves || [];
  const supply = input.supply || {};
  const known = d => Object.prototype.hasOwnProperty.call(supply, d) && supply[d] != null && supply[d] !== '' && Number.isFinite(Number(supply[d]));
  const opts = { supplyOf: d => (known(d) ? Number(supply[d]) : undefined), holidays, sick };
  const days = PU.scoreHistory(hist, Object.assign({}, opts, { collectSupplyDays: true })).supplyDays;
  const needSupplyDays = days.filter(d => !known(d));
  const sc = PU.scoreHistory(hist, opts);
  const now = input.now == null ? Date.now() : input.now;
  const xpById = {};
  sc.rows.forEach(r => { xpById[r.h.id] = r.xp; });
  // 마지막 PB 세트 시각(순위표 PB 표식용): 그 신분 최고를 넘은 측정 중 기준선(첫 측정, prevBest 0)은 뺀다
  let pbAt = null;
  sc.rows.forEach(r => { if (r.targetHit && r.prevBest > 0 && (pbAt == null || r.h.at > pbAt)) pbAt = r.h.at; });
  return {
    needSupplyDays, complete: needSupplyDays.length === 0,
    xpById, xpTotal: sc.xpTotal, pending: sc.pending,
    hobong: PU.hobongOf(sc, leaves, now, opts).hobong,
    badge: PU.badgeOf(sc, leaves, now, opts).label,
    rankLabel: PU.statusOf(sc).label,
    unlocked: sc.unlocked, pbAt
  };
}

/* supply_of를 불러도 되는 날만 고른다. today = DB의 오늘(KST, 'YYYY-MM-DD').
 * 세트 시각은 now()+10분까지 허용되므로 자정 직전에는 「내일」 세트가 있을 수 있는데, supply_of(미래)는 예외를 내
 * 트랜잭션 전체를 실패시킨다. 그런 날(오늘 뒤)과 supply_of의 하한(2020-01-01) 전은 부르지 않는다 —
 * 값을 모르는 채로 계산되어 그 세트는 보급 0(supplyPending)이고, 그 사람의 다음 기록(다음 웹훅)에서 다시 계산될 때 채워진다. */
const MIN_SUPPLY_DAY = '2020-01-01';
function supplyDaysToFetch(needSupplyDays, today) {
  if (typeof today !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(today)) throw new Error('오늘 날짜를 읽을 수 없습니다');
  return (needSupplyDays || []).filter(d => d <= today && d >= MIN_SUPPLY_DAY);
}

/* 쓰기 계획: 서버에 있는 값과 다른 것만. 다 같으면 { sets: [], profile: null } — 그러면 아무것도 쓰지 않아 다음 웹훅이 생기지 않는다.
 * dbSets: [{id, xp}], profile: {hobong, badge, rank_label, unlocked, pb_at} 또는 null(프로필 없음 → 쓰지 않음).
 * pb_at은 시각(ms 숫자·ISO·Date 어느 것이든)으로 비교하고, 쓸 때는 ISO 문자열(없으면 null)로 쓴다 */
function writePlan(result, dbSets, profile) {
  const sets = [];
  (dbSets || []).forEach(s => {
    const xp = result.xpById[s.id];
    if (xp !== undefined && (s.xp == null || Number(s.xp) !== xp)) sets.push({ id: s.id, xp });
  });
  let prof = null;
  if (profile) {
    const want = { hobong: result.hobong, badge: result.badge, rank_label: result.rankLabel, unlocked: result.unlocked };
    for (const k of Object.keys(want)) {
      const cur = profile[k] == null ? null : (k === 'hobong' || k === 'unlocked' ? Number(profile[k]) : profile[k]);
      if (cur !== want[k]) (prof || (prof = {}))[k] = want[k];
    }
    const wantAt = result.pbAt == null ? null : result.pbAt, curAt = profile.pb_at == null ? null : toMs(profile.pb_at);
    if (curAt !== wantAt) (prof || (prof = {})).pb_at = wantAt == null ? null : new Date(wantAt).toISOString();
  }
  return { sets, profile: prof };
}

/* 요청 본문 해석 → { all: true } | { userIds: [...] } | { skip: 사유 }. 잘못되면 BadRequest(400)
 *  - 데이터베이스 웹훅: { type: 'INSERT'|'UPDATE'|'DELETE', table, schema, record, old_record }
 *  - 직접 호출: { user_id } / 전원: { all: true } (시행 때·공휴일 표를 고친 뒤) */
function parseRequest(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequest('본문이 JSON 객체가 아닙니다');
  if ('all' in body) { if (body.all === true) return { all: true }; throw new BadRequest('all은 true만 받습니다'); }
  if (typeof body.type === 'string') {
    const rec = body.record && typeof body.record === 'object' ? body.record : null;
    const old = body.old_record && typeof body.old_record === 'object' ? body.old_record : null;
    if (body.type === 'UPDATE' && rec && old) {
      const keys = new Set([...Object.keys(rec), ...Object.keys(old)]);
      const diff = [...keys].filter(k => JSON.stringify(rec[k]) !== JSON.stringify(old[k]));
      if (!diff.length) return { skip: '바뀐 값이 없는 갱신' };
      // xp는 rescore(서버)만 쓴다(클라이언트 열 권한 없음). xp만 바뀐 갱신은 rescore 자신이 쓴 것이므로 다시 계산하지 않는다
      if (body.table === 'sets' && diff.every(k => k === 'xp')) return { skip: 'xp만 바뀐 sets 갱신(rescore가 쓴 것)' };
    }
    const ids = [];
    for (const r of [rec, old]) if (r && r.user_id != null) { const u = asUuid(r.user_id); if (!ids.includes(u)) ids.push(u); }
    if (!ids.length) throw new BadRequest('웹훅 본문에 user_id가 없습니다');
    return { userIds: ids };
  }
  if ('user_id' in body) return { userIds: [asUuid(body.user_id)] };
  throw new BadRequest('알 수 없는 요청입니다');
}

// 비밀 헤더 비교(상수 시간). 설정값이 비어 있으면 무엇이든 거부한다(이것은 비밀값이 아니라 설정 상태라 시간 차가 문제 되지 않는다).
// 받은 값의 길이·내용과 무관하게 언제나 설정값 길이만큼 돌고, 길이 차이도 같은 누산기에 넣는다 —
// 앞에서 일찍 끝나는 분기가 없으므로 응답 시간으로 비밀값의 앞부분이나 길이를 알아낼 수 없다.
function secretOk(given, expected) {
  if (typeof expected !== 'string' || !expected) return false;
  const g = typeof given === 'string' ? given : '';
  let d = g.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) d |= (i < g.length ? g.charCodeAt(i) : 0) ^ expected.charCodeAt(i);
  return d === 0;
}

// game.js 지문: 내보낸 함수의 원문과 상수를 이어 FNV-1a 32비트로. 서버 응답의 game 값과 저장소의 `npm run fingerprint` 값이
// 같으면 같은 game.js가 배포된 것이다. 줄바꿈(CR)은 빼고 센다(붙여 넣기에서 CRLF가 섞여도 같은 값).
function fingerprint(PU) {
  const ser = v => typeof v === 'function' ? String(v) : JSON.stringify(v, (k, x) => (typeof x === 'function' ? String(x) : x));
  const text = Object.keys(PU).sort().map(k => k + '=' + ser(PU[k])).join('\n').replace(/\r/g, '');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

// 응답·로그용 오류 문구: 비밀값·DB 주소를 지운다
function safeMessage(err, secrets) {
  let m = err && typeof err === 'object' && 'message' in err ? String(err.message) : String(err);
  (secrets || []).filter(s => typeof s === 'string' && s.length >= 4).forEach(s => { m = m.split(s).join('[숨김]'); });
  return m.replace(/postgres(?:ql)?:\/\/\S+/gi, '[숨김]').slice(0, 300);
}

// DB 접속 문자열에서 가릴 값(문자열 전체, 비밀번호 원문·디코드 값)
function urlSecrets(url) {
  const out = typeof url === 'string' && url ? [url] : [];
  try { const u = new URL(url); if (u.password) { out.push(u.password); try { out.push(decodeURIComponent(u.password)); } catch (_) { /* 잘못된 % 인코딩 */ } } } catch (_) { /* 주소가 아님 */ }
  return out;
}

const api = { BadRequest, toMs, toHist, toSick, compute, supplyDaysToFetch, writePlan, parseRequest, secretOk, fingerprint, safeMessage, urlSecrets };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PURescore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
