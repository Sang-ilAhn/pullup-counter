// sync.js — Supabase 로그인과 기록 동기화. supabase-js(UMD)를 먼저 불러야 한다.
// 주소와 publishable 키는 공개용 값이다. service_role·secret 키는 절대 넣지 않는다.
(function (root) {
'use strict';
const SB_URL = 'https://eyvpvinacwetyfoynxrd.supabase.co';
const SB_KEY = 'sb_publishable_xtzIFNF91NDRfjuf20f-Gw_RmBiNz52';
let sb = null, user = null;

function client() {
  if (!sb && root.supabase && root.supabase.createClient) {
    sb = root.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' } });
  }
  return sb;
}
// 로그인 상태가 바뀌면 onChange(user)를 부른다. 카카오 동의를 취소하고 돌아오면 'cancel'을 돌려준다.
async function init(onChange) {
  const cancelled = /error=access_denied/.test((location.hash || '') + '&' + (location.search || ''));
  const c = client();
  if (c) {
    const { data } = await c.auth.getSession();
    user = data.session ? data.session.user : null;
    c.auth.onAuthStateChange((event, s) => {
      if (event !== 'SIGNED_IN' && event !== 'SIGNED_OUT') return;
      const prev = user && user.id; user = s ? s.user : null;
      if ((user && user.id) !== prev && onChange) onChange(user); // 토큰 갱신 등 같은 사용자의 이벤트는 무시
    });
  }
  if (/access_token|error=/.test(location.hash || '') || /[?&](error|error_code|error_description)=/.test(location.search || '')) { // 주소에 남은 로그인 결과를 지운다(해시·쿼리 모두)
    const qs = new URLSearchParams(location.search || ''); ['error', 'error_code', 'error_description'].forEach(k => qs.delete(k));
    history.replaceState(null, '', location.pathname + (qs.toString() ? '?' + qs : ''));
  }
  return cancelled ? 'cancel' : user;
}
function signIn() {
  const c = client(); if (!c) return Promise.reject(new Error('offline'));
  return c.auth.signInWithOAuth({ provider: 'kakao', options: { redirectTo: location.origin + location.pathname } });
}
async function signOut() { // 이 기기에서만 나간다(다른 기기 로그인은 유지)
  const c = client(); if (c) { const r = await c.auth.signOut({ scope: 'local' }); if (r && r.error) throw r.error; }
  user = null;
}
function kakaoName(u) { const m = (u && u.user_metadata) || {}; return Array.from(String(m.full_name || m.name || m.preferred_username || m.user_name || '동료')).slice(0, 12).join(''); }
function check(r) { if (r.error) throw r.error; return r.data; }

async function ensureProfile() {
  const c = client();
  const got = check(await c.from('profiles').select('nickname, rank_label').eq('id', user.id).maybeSingle());
  if (got) return got;
  const p = { id: user.id, nickname: kakaoName(user) };
  check(await c.from('profiles').upsert(p, { onConflict: 'id', ignoreDuplicates: true })); // 두 기기가 동시에 처음 로그인해도 오류 없이
  return check(await c.from('profiles').select('nickname, rank_label').eq('id', user.id).maybeSingle()) || { nickname: p.nickname, rank_label: null };
}
async function saveProfile(fields) { check(await client().from('profiles').update(fields).eq('id', user.id)); }

function toRow(h, xp) {
  return { id: h.id, user_id: user.id, at: new Date(h.at).toISOString(), mode: h.mode || 'test', n: h.n, up: h.up, down: h.down,
    challenge: !!h.challenge, challenge_ok: !!h.challengeOk, target: h.target || null, xp };
}
function fromRow(r) {
  const h = { id: r.id, at: Date.parse(r.at), n: r.n, up: Number(r.up), down: Number(r.down), mode: r.mode, owner: r.user_id };
  if (r.challenge) Object.assign(h, { challenge: true, challengeOk: r.challenge_ok, target: r.target });
  return h;
}
async function pullSets() { // 1000개씩 끝까지 받는다(받은 개수가 1000보다 작으면 마지막). 같은 시각 기록이 쪽 경계에서 빠지지 않게 id로 한 번 더 정렬
  const all = [];
  for (let from = 0; ; from += 1000) {
    const part = check(await client().from('sets').select('*').eq('user_id', user.id).order('at').order('id').range(from, from + 999));
    all.push(...part);
    if (part.length < 1000) break;
  }
  return all;
}
async function pushSets(list) { // list: [{ h, xp }]
  if (!list.length) return 0;
  check(await client().from('sets').upsert(list.map(x => toRow(x.h, x.xp)), { onConflict: 'id' }));
  return list.length;
}
async function pullLeaves() { return check(await client().from('leaves').select('start_day')).map(x => x.start_day); }
async function pushLeave(day) { check(await client().from('leaves').upsert({ user_id: user.id, start_day: day })); }
async function leaderboard(week) { return check(await client().rpc('leaderboard', { week_start: week })); }

root.PUSync = { init, signIn, signOut, kakaoName, ensureProfile, saveProfile, fromRow, pullSets, pushSets, pullLeaves, pushLeave, leaderboard,
  get user() { return user; } };
})(typeof globalThis !== 'undefined' ? globalThis : this);
