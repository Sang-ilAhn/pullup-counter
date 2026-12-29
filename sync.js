// sync.js — Supabase 로그인과 기록 동기화. supabase-js(UMD)를 먼저 불러야 한다.
// 주소와 publishable 키는 공개용 값이다. service_role·secret 키는 절대 넣지 않는다.
//
// RULE_V2(migrations/2026-12-23-rule-v2.sql) 뒤의 계약:
//  - 경험치(sets.xp)·호봉·휘장·계급 이름(profiles.rank_label)은 서버(rescore)가 계산해 쓴다. 클라이언트는 보내지 않는다(열 권한으로 거부됨).
//  - 세트 올리기는 upsert(ignoreDuplicates) — merge upsert는 on conflict do update에 id·user_id·at이 들어가 update 권한이 없어 거부된다.
//  - 닫힌 주(세트의 KST 주 월요일 + 8일)의 세트는 서버가 거부한다. 거를 것은 game.js planPush가 먼저 거르고, 그래도 묶음이 거부되면 한 줄씩 다시 보낸다.
//  - rpc는 POST로 부른다(get:true 금지 — supply_of는 처음 부를 때 추첨해 표에 쓰는 함수다).
(function (root) {
'use strict';
const SB_URL = 'https://eyvpvinacwetyfoynxrd.supabase.co';
const SB_KEY = 'sb_publishable_xtzIFNF91NDRfjuf20f-Gw_RmBiNz52';
let sb = null, user = null, unsure = false, checking = false, notify = null, fresh = false;

function client() {
  if (!sb && root.supabase && root.supabase.createClient) {
    sb = root.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' } });
  }
  return sb;
}
// 이 휴대폰에 로그인(세션)이 저장돼 있는가. SDK는 토큰이 정말 무효이거나 로그아웃하면 지우고, 연결이 안 돼 갱신만 못 했으면 남겨 둔다.
// 읽지 못하면 남아 있다고 본다 — 모르면 기록을 지우지 않는 쪽으로
function stored(c) {
  try {
    const k = (c && c.auth && c.auth.storageKey) || 'sb-' + new URL(SB_URL).hostname.split('.')[0] + '-auth-token';
    return !!root.localStorage.getItem(k);
  } catch (e) { return true; }
}
// 로그인 상태가 바뀌면 onChange(user)를 부른다. 카카오 동의를 취소하고 돌아오면 'cancel'을 돌려준다.
// 세션을 확인하지 못했으면(신호가 약하거나 서버가 멈춰 토큰 갱신이 실패했는데 저장된 세션은 남아 있음) user는 null이고 unsure가 true다.
// 이것은 로그아웃이 아니다 — 화면은 이때 기록을 정리하지 않는다. 갱신이 되면(TOKEN_REFRESHED) 또는 recheck로 확인되면 onChange(user),
// 그대로 로그아웃으로 확인되면(SDK가 세션을 지움) onChange(null)을 부른다(2026-12-27 검토 data-1: 26초 만에 기록이 전부 지워졌다)
async function init(onChange) {
  const cancelled = /error=access_denied/.test((location.hash || '') + '&' + (location.search || ''));
  fresh = /access_token=/.test(location.hash || ''); // 카카오 로그인에서 막 돌아왔다(화면이 남은 단계로 데려갈 때 쓴다)
  const c = client();
  notify = onChange || null;
  if (c) {
    let data = null, error = null;
    checking = stored(c); // 첫 확인이 끝날 때까지(토큰 갱신을 재시도하면 최대 약 26초) 화면은 로그인 단추를 보이지 않는다
    try { ({ data, error } = await c.auth.getSession()); } catch (e) { error = e; }
    checking = false;
    user = data && data.session ? data.session.user : null;
    unsure = !user && !!error && stored(c);
    c.auth.onAuthStateChange((event, s) => {
      if (event !== 'SIGNED_IN' && event !== 'SIGNED_OUT' && event !== 'TOKEN_REFRESHED') return;
      if (event !== 'SIGNED_OUT' && !(s && s.user)) return; // 세션 없는 알림을 로그아웃으로 읽지 않는다
      const prev = user && user.id, was = unsure;
      user = event === 'SIGNED_OUT' ? null : s.user; unsure = false;
      // 토큰 갱신 등 같은 사용자의 이벤트는 무시. 확인 못 함에서 로그아웃으로 확인된 것은 알린다(정리할 것이 있을 수 있다)
      if (((user && user.id) !== prev || (was && !user)) && notify) notify(user);
    });
  } else unsure = stored(null); // SDK 파일(vendor)을 못 받음: 저장된 세션이 있으면 로그아웃이 아니라 확인 못 함이다. 다시 열기 전에는 recheck로도 확인할 수 없다(ready=false)
  if (/access_token|error=/.test(location.hash || '') || /[?&](error|error_code|error_description)=/.test(location.search || '')) { // 주소에 남은 로그인 결과를 지운다(해시·쿼리 모두)
    const qs = new URLSearchParams(location.search || ''); ['error', 'error_code', 'error_description'].forEach(k => qs.delete(k));
    history.replaceState(null, '', location.pathname + (qs.toString() ? '?' + qs : ''));
  }
  return cancelled ? 'cancel' : user;
}
// 확인 못 한 세션을 다시 확인한다(연결이 돌아왔을 때·화면으로 돌아왔을 때 화면이 부른다). 확인되면 onChange가 불린다.
// SDK는 갱신에 실패한 토큰을 1분 동안 다시 보내지 않으므로 그 사이에는 그대로 확인 못 함으로 남는다
async function recheck() {
  const c = client();
  if (!c || user || !unsure) return user;
  let r = null;
  try { r = await c.auth.getSession(); } catch (e) { return user; }
  if (user || !unsure) return user; // 기다리는 사이 onAuthStateChange가 먼저 처리했다
  const s = r && r.data && r.data.session;
  if (s && s.user) { user = s.user; unsure = false; if (notify) notify(user); }
  else if (!stored(c)) { unsure = false; if (notify) notify(null); } // SDK가 세션을 지웠다 = 정말 로그아웃
  return user;
}
function signIn() {
  const c = client(); if (!c) return Promise.reject(new Error('offline'));
  return c.auth.signInWithOAuth({ provider: 'kakao', options: { redirectTo: location.origin + location.pathname } });
}
async function signOut() { // 이 기기에서만 나간다(다른 기기 로그인은 유지)
  const c = client(); if (c) { const r = await c.auth.signOut({ scope: 'local' }); if (r && r.error) throw r.error; }
  user = null; unsure = false;
}
function check(r) { if (r.error) throw r.error; return r.data; }
// 서버가 요청을 읽고 거부했는가(트리거·제약·권한 — PostgREST 오류 코드가 있음). 연결 오류는 코드가 비어 있다.
// 로그인 만료(PGRST3xx)는 다시 보내도 같으므로 거부로 보지 않고 오류로 올린다(동기화 대기로 남김)
const rejected = e => !!(e && e.code && !/^PGRST3/.test(String(e.code)));

// 프로필: 별명(클라이언트가 씀)과 서버가 계산하는 열, 생성 시각(닫힌 주 예외 판정 — game.js uploadable)
const PROFILE_COLS = 'nickname, created_at, hobong, badge, rank_label, unlocked';
// 프로필 조회만 한다(없으면 null). 만들기는 사용자가 별명을 정한 뒤 createProfile로만 한다 — 카카오 이름은 쓰지 않는다.
async function pullProfile() {
  return check(await client().from('profiles').select(PROFILE_COLS).eq('id', user.id).maybeSingle());
}
const ensureProfile = pullProfile;
async function createProfile(nickname) {
  const c = client();
  check(await c.from('profiles').upsert({ id: user.id, nickname }, { onConflict: 'id', ignoreDuplicates: true })); // 두 기기가 동시에 만들어도 오류 없이(열 권한: insert id·nickname)
  return pullProfile();
}
// 클라이언트가 고칠 수 있는 프로필 열은 별명뿐이다(열 권한 update(nickname)). 다른 키는 버린다
async function saveProfile(fields) {
  if (!fields || !('nickname' in fields)) return;
  check(await client().from('profiles').update({ nickname: fields.nickname }).eq('id', user.id));
}

// 세트 → 서버 행. xp는 넣지 않는다(서버가 계산하고, 넣으면 열 권한으로 거부된다)
function toRow(h) {
  return { id: h.id, user_id: user.id, at: new Date(h.at).toISOString(), mode: h.mode || 'test', n: h.n, up: h.up, down: h.down,
    challenge: !!h.challenge, challenge_ok: !!h.challengeOk, target: h.target || null };
}
// 서버 행 → 세트. 서버가 계산한 xp는 sxp로 둔다(rescore 전이면 없을 수 있다). 규칙은 rescore compute.js toHist와 같다
function fromRow(r) {
  const h = { id: r.id, at: Date.parse(r.at), n: Number(r.n), up: Number(r.up), down: Number(r.down), mode: r.mode, owner: r.user_id };
  if (r.xp != null && Number.isFinite(Number(r.xp))) h.sxp = Number(r.xp);
  if (r.challenge) Object.assign(h, { challenge: true, challengeOk: !!r.challenge_ok, target: r.target });
  return h;
}
const SET_COLS = 'id, user_id, at, mode, n, up, down, challenge, challenge_ok, target, xp';
async function pullSets() { // 1000개씩 끝까지 받는다(받은 개수가 1000보다 작으면 마지막). 같은 시각 기록이 쪽 경계에서 빠지지 않게 id로 한 번 더 정렬
  const all = [];
  for (let from = 0; ; from += 1000) {
    const part = check(await client().from('sets').select(SET_COLS).eq('user_id', user.id).order('at').order('id').range(from, from + 999));
    all.push(...part);
    if (part.length < 1000) break;
  }
  return all;
}
// list: 올릴 세트(game.js planPush의 push). 돌려줌 { ok: [서버에 들어간(또는 이미 있던) id], failed: [{ id, error }] }.
// 묶음 하나로 보내고, 서버가 거부하면 한 줄씩 다시 보내 되는 것만 올린다(닫힌 주 세트 하나 때문에 새 세트까지 막히지 않게).
// 연결 오류는 던진다 — 호출부가 「동기화 대기」로 두고 다음에 다시 보낸다
async function pushSets(list) {
  const out = { ok: [], failed: [] };
  if (!list.length) return out;
  const c = client(), opt = { onConflict: 'id', ignoreDuplicates: true };
  const r = await c.from('sets').upsert(list.map(toRow), opt);
  if (!r.error) { out.ok = list.map(h => h.id); return out; }
  if (!rejected(r.error)) throw r.error;
  if (list.length === 1) { out.failed.push({ id: list[0].id, error: r.error }); return out; }
  for (const h of list) {
    const one = await c.from('sets').upsert([toRow(h)], opt);
    if (!one.error) out.ok.push(h.id);
    else if (rejected(one.error)) out.failed.push({ id: h.id, error: one.error });
    else throw one.error;
  }
  return out;
}

// 잘못 저장한 기록 지우기(2026-12-27): 행을 지우지 않고 「훈련 0개」로 고친다 — 행을 지우면 그 기록을 아직 가진 다른 휴대폰의 planPush가
// 서버에 없는 기록으로 보고 다시 올린다. 고치는 열은 열 권한 update(n, mode, up, down, challenge, challenge_ok, target) 안의 것뿐이고(xp는 rescore가 다시 쓴다),
// 닫힌 주는 서버(sets_guard)가 거부한다. 돌려줌: 실제로 고쳐진 행이 1개이고 그 값이 0개 훈련이면 true.
// 0행(없는 id·다른 사람 행)·서버 거부(닫힌 주 등)는 false, 연결 오류·로그인 만료는 던진다(호출부가 아무것도 바꾸지 않고 「연결된 뒤에」로 알린다)
const ERASED = Object.freeze({ n: 0, mode: 'train', challenge: false, challenge_ok: false, target: null });
const ERASE_WAIT_MS = 12000;
async function eraseSet(id) {
  if (!user || !id) throw new Error('로그인이 필요합니다');
  // 응답이 오지 않으면 그동안 새 기록도 올라가지 않으므로 12초만 기다린다. 늦게라도 서버가 고쳤으면 다음 동기화가 휴대폰을 맞춘다
  let timer = 0;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('응답 없음')), ERASE_WAIT_MS); });
  const r = await Promise.race([client().from('sets').update(Object.assign({}, ERASED)).eq('id', id).eq('user_id', user.id).select('id, n, mode'), late]).finally(() => clearTimeout(timer));
  if (r.error) { if (rejected(r.error)) return false; throw r.error; }
  const rows = Array.isArray(r.data) ? r.data : [];
  return rows.length === 1 && rows[0].id === id && Number(rows[0].n) === 0 && rows[0].mode === 'train';
}

async function pullLeaves() { return check(await client().from('leaves').select('start_day')).map(x => x.start_day); }
// 휴가권 하나를 올린다. 서버가 거부하면(그날이 지났거나 그달 2장 초과) false — 동기화 전체를 멈추지 않게 던지지 않는다. 연결 오류는 던진다
async function pushLeave(day) {
  const r = await client().from('leaves').upsert({ user_id: user.id, start_day: day }, { onConflict: 'user_id,start_day', ignoreDuplicates: true });
  if (!r.error) return true;
  if (rejected(r.error)) return false;
  throw r.error;
}
async function leaderboard(week) { return check(await client().rpc('leaderboard', { week_start: week })); }
// 마일리지 순위(migrations/2026-12-25-mileage-board.sql): unit 'week' | 'month', 지금 기간만. 행 {uid, nickname, rank_label, hobong, total, is_me}.
// 서버에 함수가 아직 없으면 PGRST202로 던진다 — 화면이 그 구역만 숨긴다(경험치 순위와 따로)
async function mileageBoard(unit) { return check(await client().rpc('mileage_board', { unit })); }

// 보급: 이미 뽑힌 평일 값 {날짜: 숫자}(뽑지는 않는다. 주말은 game.js가 10으로 안다)
async function supplyDays(fromDay) {
  const rows = check(await client().rpc('supply_days', { from_day: fromDay })) || [], m = {};
  rows.forEach(r => { const v = Number(r.value); if (r.day && Number.isFinite(v)) m[r.day] = v; });
  return m;
}
// 그날 보급 열기: 서버가 그날 처음이면 추첨해 고정하고 값을 돌려준다(오늘 이후는 서버가 거부)
async function drawSupply(day) { return Number(check(await client().rpc('supply_of', { d: day }))); }
async function pullHolidays() { return (check(await client().from('holidays').select('day')) || []).map(x => x.day); }

// 부상 휴가 [{start, end}] — 서버가 정본이다(시작은 오늘만, 1년 1번, 지우기 금지는 서버 트리거가 지킨다)
async function pullSick() {
  return (check(await client().from('sick_leaves').select('start_day, end_day').order('start_day')) || [])
    .map(r => ({ start: r.start_day, end: r.end_day == null ? null : r.end_day }));
}
async function startSick(day) { check(await client().from('sick_leaves').insert({ user_id: user.id, start_day: day })); }
// 끝내기는 update(end_day)만 — 열 권한이 update(end_day)뿐이라 merge upsert는 거부된다.
// start(그 부상 휴가의 시작일)를 주면 그 행만, 없으면 그날 진행 중인 것(시작 ≤ 그날, 끝 없음 또는 그날 이후)을 고친다. 고친 행이 없으면 던진다
async function endSick(day, start) {
  let q = client().from('sick_leaves').update({ end_day: day }).eq('user_id', user.id);
  q = start ? q.eq('start_day', start) : q.lte('start_day', day).or(`end_day.is.null,end_day.gte.${day}`);
  const rows = check(await q.select('start_day'));
  if (!rows || !rows.length) throw new Error('끝낼 부상 휴가가 없습니다');
}

// 운영 설정: 규칙 판, 시범 운영 여부(값이 없으면 시범으로 본다 — 띠를 숨기는 쪽이 더 위험), 보급 시작일
async function appConfig() {
  const m = {}; (check(await client().from('app_config').select('key, value')) || []).forEach(r => { m[r.key] = r.value; });
  return { rule_version: m.rule_version || null, trial: m.trial !== 'false', supply_from: m.supply_from || null };
}

// 이야기·회차 댓글(migrations/2026-12-29-story.sql). 표는 직접 못 읽고 함수만 부른다. 로그인해야 열린 화가 온다.
// 서버에 함수가 아직 없으면 PGRST202로 던진다 — 화면이 「이야기 준비 중」을 보인다
async function storyList() { return check(await client().rpc('story_list')) || []; }
async function storyRead(id) { const r = check(await client().rpc('story_read', { eid: id })) || []; return r[0] || null; }
async function storyComments(id) { return check(await client().rpc('story_comments', { eid: id })) || []; }
async function storyCommentAdd(id, body) { return Number(check(await client().rpc('story_comment_add', { eid: id, body }))); }
async function storyCommentDelete(cid) { return !!check(await client().rpc('story_comment_delete', { cid })); }
async function storySeries() { return check(await client().rpc('story_series')) || []; }
// 반응(좋아요·하이프·주 1회 슈퍼챗) — 별도 시스템(migrations/2026-12-29-story-reactions.sql). 경험치·마일리지와 잇지 않는다
async function storyReactionList() { return check(await client().rpc('story_reaction_list')) || []; }
async function storyReactions(id) { const r = check(await client().rpc('story_reactions', { eid: id })) || []; return r[0] || null; }
async function storyReact(id, kind, on) { const r = check(await client().rpc('story_react', { eid: id, kind, on_: !!on })) || []; return r[0] || null; }
async function storySuperchats(id) { return check(await client().rpc('story_superchats', { eid: id })) || []; }
// 조회수(migrations/2026-12-29-story-views.sql): 화를 열 때 storyView(같은 사람 30분 안 다시 열기는 서버가 안 셈), 목록은 storyViewList
async function storyView(id) { const r = check(await client().rpc('story_view', { eid: id })) || []; return r[0] || null; }
async function storyViewList() { return check(await client().rpc('story_view_list')) || []; }
// 행정반 소식(migrations/2026-12-29-notices.sql): 실제 공지는 로그인 전에도, 부대 소식은 로그인한 부대원만 온다
async function unitNotices() { return check(await client().rpc('unit_notices')) || []; }
async function storySuperchatAdd(id, body) { return Number(check(await client().rpc('story_superchat_add', { eid: id, body }))); }

// node 시험에서만 쓴다: 가짜 클라이언트와 사용자를 넣는다
function _testSetClient(c, u) { sb = c; user = u; }

root.PUSync = { init, recheck, signIn, signOut, ensureProfile, pullProfile, createProfile, saveProfile, toRow, fromRow, pullSets, pushSets, eraseSet,
  pullLeaves, pushLeave, leaderboard, mileageBoard, supplyDays, drawSupply, pullHolidays, pullSick, startSick, endSick, appConfig,
  storyList, storyRead, storyComments, storyCommentAdd, storyCommentDelete, storySeries,
  storyReactionList, storyReactions, storyReact, storySuperchats, storySuperchatAdd, unitNotices, storyView, storyViewList, _testSetClient,
  get user() { return user; }, get unsure() { return unsure; }, get checking() { return checking; }, get ready() { return !!client(); }, get fresh() { return fresh && !!user; } };
if (typeof module !== 'undefined' && module.exports) module.exports = root.PUSync;
})(typeof globalThis !== 'undefined' ? globalThis : this);
