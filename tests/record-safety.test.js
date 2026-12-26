// 기록 안전(검토 2026-12-27): index.html의 앱 스크립트 전체와 진짜 sync.js를 가짜 화면·가짜 서버·가짜 시계로 실행해 본다.
// 세션을 확인하지 못한 것을 로그아웃으로 읽어 기록을 지우지 않는지(data-1), 진짜 로그아웃이면 지금처럼 정리하는지, 다른 창이 넣은 기록을
// 덮지 않는지(data-4), 저장 실패를 저장했다고 하지 않는지(data-3), 저장 전 초안을 되살리되 두 번 저장하지 않는지(workout-3·data-6),
// 자리를 비운 시간만큼 개수가 불어나지 않는지(workout-1), 0개 측정(workout-6), 남은 로그인 단계 안내(data-2), 저장 잠금(quality-3)을 본다.
// 네트워크·실제 Supabase는 쓰지 않는다.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PU = require('../game.js');
const PUQuotes = require('../quotes.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
// 앱 스크립트(블록 하나)를 꺼낸다. 표시가 바뀌어 못 찾으면 조용히 넘어가지 않고 실패한다
const APP = (() => {
  const head = '<script>\n{\nconst { PREP', a = html.indexOf(head), b = html.indexOf('\n}\n</script>\n</body>', a);
  assert.ok(a >= 0 && b > a, '앱 스크립트 블록을 찾지 못했다');
  return html.slice(a + '<script>\n{\n'.length, b);
})();
const SYNC = path.join(__dirname, '..', 'sync.js');
const UID = '22222222-2222-4222-8222-222222222222', OTHER = '33333333-3333-4333-8333-333333333333';
const AK = 'sb-eyvpvinacwetyfoynxrd-auth-token';
const T0 = Date.parse('2026-12-23T12:00:00+09:00'); // 수요일 낮
const SESSION = { access_token: 'a', refresh_token: 'r', expires_at: 1, user: { id: UID } };
const retryable = () => Object.assign(new Error('Failed to fetch'), { name: 'AuthRetryableFetchError', status: 0 });
const rec = (i, o = {}) => ({ id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(i).padStart(12, '0')}`, at: T0 - i * 5 * 3600e3, n: 8, up: 1.5, down: 1.5, mode: 'train', ...o });
const flush = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setImmediate(r)); };

// 가짜 화면 요소: 앱이 쓰는 속성·메서드만
function makeEl(id) {
  const cls = new Set(), attrs = {}, on = {};
  const el = {
    id, textContent: '', innerHTML: '', value: '', disabled: false, style: {}, dataset: {}, children: [], attrs, on,
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, f) => { if (f === undefined ? !cls.has(c) : f) cls.add(c); else cls.delete(c); } },
    setAttribute: (k, v) => { attrs[k] = String(v); }, getAttribute: k => attrs[k] ?? null, removeAttribute: k => { delete attrs[k]; },
    addEventListener: (k, f, cap) => { (on[k] = on[k] || []).push({ f, cap }); }, removeEventListener() {},
    focus() {}, blur() {}, scrollIntoView() {}, play: () => Promise.resolve(), pause() {}, remove() {}, appendChild() {},
    querySelector: () => makeEl(), querySelectorAll: () => [], closest: () => null, contains: () => false, getContext: () => null
  };
  let parent = null;
  Object.defineProperty(el, 'parentElement', { get: () => parent || (parent = makeEl()) });
  Object.defineProperty(el, 'hidden', { get: () => cls.has('hidden') });
  return el;
}
// 가짜 localStorage(실패시킬 키를 고를 수 있다). 두 창이 같은 저장소를 쓰는 것도 이것 하나를 나눠 쓰면 된다
function makeLS(init = {}) {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, JSON.stringify(v)]));
  return {
    m, failKeys: new Set(), failRead: new Set(),
    getItem(k) { if (this.failRead.has(k)) throw new Error('SecurityError'); return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { if (this.failKeys.has(k)) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; } m.set(k, String(v)); },
    removeItem: k => { m.delete(k); }, key: i => [...m.keys()][i] ?? null, get length() { return m.size; },
    json: k => (m.has(k) ? JSON.parse(m.get(k)) : null)
  };
}
// 가짜 서버: sets·profiles·나머지 표는 빈 값. supabase 클라이언트 모양(auth·from·rpc)으로 sync.js에 넣는다
function makeServer({ ls, session = 'none', prof = { nickname: '나', created_at: '2026-12-01T00:00:00Z', hobong: 3, badge: '-', rank_label: '이병', unlocked: 1 }, sets = [] } = {}) {
  const S = { sets: new Map(sets.map(r => [r.id, r])), prof, session, listeners: [], calls: [] };
  S.getSession = async () => {
    if (S.session === 'ok') return { data: { session: SESSION }, error: null };
    if (S.session === 'fail') return { data: { session: null }, error: retryable() }; // 연결 끊김·503: SDK는 저장된 세션을 남겨 둔다
    if (S.session === 'invalid') { ls.removeItem(AK); return { data: { session: null }, error: Object.assign(new Error('Invalid Refresh Token'), { status: 400 }) }; } // SDK가 지운다
    return { data: { session: null }, error: null };
  };
  S.emit = (event, s) => S.listeners.forEach(f => f(event, s));
  const auth = {
    storageKey: AK,
    getSession: () => S.getSession(),
    onAuthStateChange: f => { S.listeners.push(f); return { data: { subscription: { unsubscribe() {} } } }; },
    signOut: async () => { ls.removeItem(AK); S.emit('SIGNED_OUT', null); return { error: null }; },
    signInWithOAuth: async () => ({ data: {}, error: null })
  };
  const handle = q => {
    S.calls.push(q);
    const has = m => q.ops.some(o => o[0] === m), arg = m => q.ops.find(o => o[0] === m);
    if (q.table === 'profiles') return { data: has('maybeSingle') ? S.prof : (S.prof ? [S.prof] : []), error: null };
    if (q.table === 'sets' && has('upsert')) { for (const r of arg('upsert')[1]) if (!S.sets.has(r.id)) S.sets.set(r.id, { ...r, xp: 5 }); return { data: null, error: null }; }
    if (q.table === 'sets') return { data: [...S.sets.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)), error: null };
    return { data: [], error: null };
  };
  const from = table => {
    const q = { table, ops: [] }, b = {};
    for (const m of ['select', 'eq', 'neq', 'order', 'range', 'maybeSingle', 'single', 'upsert', 'insert', 'update', 'delete', 'or', 'lte', 'gte', 'in', 'is'])
      b[m] = (...a) => { q.ops.push([m, ...a]); return b; };
    b.then = (ok, bad) => Promise.resolve(handle(q)).then(ok, bad);
    return b;
  };
  const rpc = async fn => ({ data: fn === 'supply_of' ? 10 : [], error: null });
  S.client = { auth, from, rpc };
  return S;
}
const row = h => ({ id: h.id, user_id: UID, at: new Date(h.at).toISOString(), mode: h.mode, n: h.n, up: h.up, down: h.down, challenge: false, challenge_ok: false, target: null, xp: 5 });

// 앱 한 창을 연다. ls(저장소)·server를 넘기면 다른 창과 나눠 쓴다
async function boot({ ls, server, hash = '', confirmAns = true, pu = PU, sync = 'new', clock: c0 } = {}) {
  ls = ls || makeLS();
  server = server || makeServer({ ls });
  const clk = { now: c0 != null ? c0 : T0 };
  const timers = []; let seq = 0;
  const setTimeout_ = (f, ms = 0) => { const id = ++seq; timers.push({ id, at: clk.now + Math.max(0, ms), f }); return id; };
  const clearTimeout_ = id => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); };
  // 시계를 ms만큼 돌리며 그사이 타이머를 차례로 실행한다
  const advance = async ms => {
    const end = clk.now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const t = timers[0]; if (!t || t.at > end) break;
      timers.shift(); clk.now = Math.max(clk.now, t.at); t.f(); await flush();
    }
    clk.now = end; await flush();
  };
  const suspend = ms => { clk.now += ms; }; // 화면이 잠겨 타이머가 하나도 돌지 못함
  class FDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clk.now); } static now() { return clk.now; } }
  const els = {}, docOn = {}, winOn = {};
  const document = {
    getElementById: id => els[id] || (els[id] = makeEl(id)), querySelector: () => els.__q || (els.__q = makeEl('__q')), querySelectorAll: () => [],
    addEventListener: (k, f) => { (docOn[k] = docOn[k] || []).push(f); }, body: makeEl('body'), activeElement: null, visibilityState: 'visible', createElement: () => makeEl()
  };
  const confirms = [];
  const window = { addEventListener: (k, f) => { (winOn[k] = winOn[k] || []).push(f); }, scrollTo() {}, PUQuotes };
  const navigator = { onLine: true };
  // sync.js는 전역(location·history·localStorage·supabase)을 쓴다. 창마다 새로 불러 자기 클라이언트를 갖게 한다
  Object.assign(globalThis, { supabase: { createClient: () => server.client }, location: { hash, search: '', pathname: '/', origin: 'http://x' }, history: { replaceState() {} }, localStorage: ls });
  let PUSync;
  if (sync === 'new') { delete require.cache[require.resolve(SYNC)]; PUSync = require(SYNC); }
  else PUSync = sync(server, ls); // 옛 sync.js 흉내(판 섞임)
  window.PUSync = PUSync;
  const names = ['PU', 'PUSync', 'PUQuotes', 'document', 'window', 'navigator', 'localStorage', 'performance', 'setTimeout', 'clearTimeout',
    'requestAnimationFrame', 'cancelAnimationFrame', 'confirm', 'matchMedia', 'Date', 'Image', 'speechSynthesis', 'SpeechSynthesisUtterance'];
  const tail = '\nreturn { get view() { return view; }, get count() { return count; }, get capCount() { return capCount; }, get hist() { return hist; }, get tab() { return tab; }, get last() { return last; }, setTab };';
  const api = new Function(...names, APP + tail)(pu, PUSync, PUQuotes, document, window, navigator, ls, { now: () => clk.now - T0 }, setTimeout_, clearTimeout_,
    () => 0, () => {}, msg => { confirms.push(msg); return typeof confirmAns === 'function' ? confirmAns(msg) : confirmAns; }, () => ({ matches: true }), FDate, function () {}, undefined, undefined);
  await flush();
  const $ = id => document.getElementById(id);
  // pWork 안의 누르기: 저장 잠금(capture 단계)을 거친 뒤 onclick
  const tap = id => {
    let stopped = false; const ev = { stopPropagation: () => { stopped = true; }, preventDefault() {} };
    for (const { f, cap } of ($('pWork').on.click || [])) if (cap) f(ev);
    if (!stopped) $(id).onclick({ currentTarget: $(id), target: $(id) });
    return !stopped;
  };
  const fire = (on, k) => (on[k] || []).forEach(f => f({}));
  const shown = id => !$(id).classList.contains('hidden');
  return { api, $, tap, ls, server, clk, advance, suspend, PUSync, confirms, shown, online: () => fire(winOn, 'online'), visible: () => fire(docOn, 'visibilitychange') };
}
// 훈련 n개 저장
const trainSave = async (w, n) => { await w.advance(1000); w.$('tReset').onclick(); for (let i = 0; i < n; i++) w.$('tPlus1').onclick(); w.tap('tSave'); };
// 측정: 시작해서 n개까지 센다(0.25초마다 loop가 돈다)
async function measure(w, n, beat = 1.5) {
  w.$('mTest').onclick(); w.tap('start');
  const until = 10000 + n * beat * 2 * 1000 + 200; // 준비 10초 + 한 개에 올라가기·내려오기
  await w.advance(until);
  assert.equal(w.api.view, 'run'); assert.equal(w.api.count, n);
}

/* data-1: 세션을 확인하지 못한 것은 로그아웃이 아니다 */
test('세션 확인 실패(토큰 갱신 연결 끊김·503, 저장된 세션은 남음): 기록·연결 표시·휴가권을 지우지 않고 로그인 단추 대신 「연결되면」 안내를 보인다', async () => {
  const H = [1, 2, 3, 4, 5].map(i => rec(i, { owner: UID }));
  const ls = makeLS({ 'pu.hist': H, 'pu.linked': UID, 'pu.leaves': ['2026-12-22'], [AK]: { access_token: 'old' } });
  const w = await boot({ ls, server: makeServer({ ls, session: 'fail', sets: H.map(row) }) });
  await w.advance(30000);
  assert.equal(ls.json('pu.hist').length, 5); assert.equal(ls.json('pu.linked'), UID); assert.deepEqual(ls.json('pu.leaves'), ['2026-12-22']);
  assert.equal(w.PUSync.user, null); assert.equal(w.PUSync.unsure, true);
  assert.ok(!w.shown('hLogin') && !w.shown('auth'), '로그인 단추를 보이지 않는다'); assert.ok(w.shown('me'));
  assert.match(w.$('syncNote').textContent, /연결되면/); assert.ok(w.shown('wAcct')); assert.match(w.$('wAcct').textContent, /연결되면 기록을 올려요/);
  // 그 사이 저장한 세트도 남고, 로그인 권유를 띄우지 않는다
  await trainSave(w, 7); assert.equal(ls.json('pu.hist').length, 6); assert.ok(!w.api.last.nudge);
});

test('세션 확인 실패 뒤 토큰 갱신이 되면(TOKEN_REFRESHED) 로그인으로 돌아오고, 그 사이 세트가 계정에 올라간다', async () => {
  const H = [1, 2, 3].map(i => rec(i, { owner: UID }));
  const ls = makeLS({ 'pu.hist': H, 'pu.linked': UID, [AK]: { access_token: 'old' } });
  const server = makeServer({ ls, session: 'fail', sets: H.map(row) });
  const w = await boot({ ls, server });
  await trainSave(w, 7); await w.advance(1000);
  assert.equal(server.sets.size, 3);
  server.session = 'ok'; server.emit('TOKEN_REFRESHED', SESSION); await w.advance(1000);
  assert.equal(w.PUSync.user.id, UID); assert.equal(w.PUSync.unsure, false);
  assert.equal(ls.json('pu.linked'), UID); assert.equal(server.sets.size, 4, '그 사이 세트가 올라간다');
  assert.ok(ls.json('pu.hist').every(h => h.owner === UID)); assert.ok(!w.shown('wAcct'));
});

test('세션 확인 실패 뒤 연결이 돌아오면(online) 세션을 다시 확인해 이어 간다', async () => {
  const H = [rec(1, { owner: UID })];
  const ls = makeLS({ 'pu.hist': H, 'pu.linked': UID, [AK]: { access_token: 'old' } });
  const server = makeServer({ ls, session: 'fail', sets: H.map(row) });
  const w = await boot({ ls, server });
  server.session = 'ok'; w.online(); await w.advance(1000);
  assert.equal(w.PUSync.user.id, UID); assert.equal(ls.json('pu.hist').length, 1); assert.equal(ls.json('pu.linked'), UID);
});

test('진짜 로그아웃은 지금처럼 정리한다: 저장된 세션 없음 · 무효 토큰(SDK가 지움) · 확인 못 함 뒤 SIGNED_OUT · 로그아웃 단추', async () => {
  const mk = () => ({ 'pu.hist': [rec(1, { owner: UID }), rec(2, { owner: UID }), rec(3)], 'pu.linked': UID, 'pu.leaves': ['2026-12-22'] });
  const check = (ls, why, keep = [rec(3).id]) => { assert.deepEqual(ls.json('pu.hist').map(h => h.id), keep, why); assert.equal(ls.json('pu.linked'), null, why); assert.deepEqual(ls.json('pu.leaves'), [], why); };
  { const ls = makeLS(mk()); await boot({ ls, server: makeServer({ ls, session: 'none' }) }); check(ls, '저장된 세션 없음'); }
  { const ls = makeLS({ ...mk(), [AK]: { access_token: 'old' } }); await boot({ ls, server: makeServer({ ls, session: 'invalid' }) }); check(ls, '무효 토큰'); }
  {
    const ls = makeLS({ ...mk(), [AK]: { access_token: 'old' } }), server = makeServer({ ls, session: 'fail' });
    const w = await boot({ ls, server }); assert.equal(ls.json('pu.hist').length, 3);
    ls.removeItem(AK); server.emit('SIGNED_OUT', null); await w.advance(100); check(ls, '확인 못 함 → 로그아웃 확인');
    assert.ok(w.shown('hLogin')); assert.ok(!w.shown('wAcct'));
  }
  {
    const ls = makeLS({ ...mk(), [AK]: { access_token: 'old' } }), server = makeServer({ ls, session: 'fail' });
    const w = await boot({ ls, server }); server.session = 'invalid'; w.visible(); await w.advance(1000); check(ls, '확인 못 함 → 다시 확인하니 무효');
  }
  {
    const ls = makeLS({ ...mk(), [AK]: { access_token: 'ok' } }), server = makeServer({ ls, session: 'ok', sets: [row(rec(1)), row(rec(2))] });
    const w = await boot({ ls, server }); await w.advance(1000); assert.equal(w.PUSync.user.id, UID);
    assert.ok(ls.json('pu.hist').every(h => h.owner === UID)); // 안 올린 rec(3)도 동기화로 올라가 계정 기록이 됐다
    w.$('logout').onclick(); await w.advance(100); check(ls, '로그아웃 단추', []);
  }
});

test('옛 sync.js와 섞여도(unsure 없음) 저장된 세션이 남아 있으면 기록을 지우지 않는다', async () => {
  const oldSync = (server, ls) => ({ // 옛 판: getSession 오류를 버리고 user만 돌려준다
    user: null, async init() { const { data } = await server.client.auth.getSession(); this.user = data.session ? data.session.user : null; return this.user; },
    signIn: async () => {}, signOut: async () => {}, ensureProfile: async () => null, pullProfile: async () => null, mileageBoard: async () => []
  });
  const H = [rec(1, { owner: UID })];
  { const ls = makeLS({ 'pu.hist': H, 'pu.linked': UID, [AK]: { access_token: 'old' } }); await boot({ ls, server: makeServer({ ls, session: 'fail' }), sync: oldSync }); assert.equal(ls.json('pu.hist').length, 1); assert.equal(ls.json('pu.linked'), UID); }
  { const ls = makeLS({ 'pu.hist': H, 'pu.linked': UID }); await boot({ ls, server: makeServer({ ls, session: 'none' }), sync: oldSync }); assert.equal(ls.json('pu.hist').length, 0); } // 세션이 없으면 지금처럼 정리
});

test('이미 연결 표시가 지워진 회원은 순위 탭 「올리기」로 복구된다(묻지 않고 올리지 않는다)', async () => {
  const H = [rec(1, { owner: UID }), rec(2)];
  const ls = makeLS({ 'pu.hist': H, [AK]: { access_token: 'ok' } }), server = makeServer({ ls, session: 'ok', sets: [row(H[0])] });
  const w = await boot({ ls, server }); await w.advance(1000);
  assert.ok(w.shown('linkBox')); assert.equal(server.sets.size, 1, '묻기 전에는 올리지 않는다');
  assert.ok(w.shown('wAcct')); assert.match(w.$('wAcct').textContent, /아직 계정에 올라가지 않았어요/);
  assert.equal(w.api.tab, 'Work', '막 로그인한 것이 아니면 탭을 옮기지 않는다');
  w.$('linkYes').onclick(); await w.advance(1000);
  assert.equal(server.sets.size, 2); assert.equal(ls.json('pu.linked'), UID); assert.ok(!w.shown('wAcct'));
});

/* data-2: 남은 로그인 단계 안내 */
test('카카오 로그인에서 막 돌아왔는데 별명·올리기가 남았으면 순위 탭으로 데려가고, 저장 결과에도 안내한다', async () => {
  for (const [prof, want] of [[null, /별명/], [undefined, /올리기/]]) {
    const ls = makeLS({ 'pu.hist': [rec(1), rec(2)], [AK]: { access_token: 'ok' } });
    const server = makeServer({ ls, session: 'ok', ...(prof === null ? { prof: null } : {}) });
    const w = await boot({ ls, server, hash: '#access_token=x' }); await w.advance(1000);
    assert.equal(w.api.tab, 'Board'); assert.match(w.$('wAcct').textContent, want);
    w.api.setTab('Work'); await trainSave(w, 6); await w.advance(1000);
    assert.ok(w.shown('rAcct')); assert.match(w.$('rAcct').textContent, /아직 계정에 올라가지 않았어요/);
    assert.equal(server.sets.size, 0, '묻지 않고 올리지 않는다');
    w.$('rAcct').onclick(); assert.equal(w.api.tab, 'Board');
  }
});

/* data-4: 다른 창 */
test('다른 창이 넣은 기록을 덮지 않는다(저장 직전 다시 읽어 id로 합침)', async () => {
  const ls = makeLS({ 'pu.hist': [rec(5)] });
  const A = await boot({ ls }), B = await boot({ ls });
  await trainSave(B, 5); await trainSave(A, 6);
  assert.deepEqual(ls.json('pu.hist').map(h => h.n).sort(), [5, 6, 8]);
  await trainSave(B, 4); assert.equal(ls.json('pu.hist').length, 4); assert.equal(new Set(ls.json('pu.hist').map(h => h.id)).size, 4);
  ls.failRead.add('pu.hist'); await trainSave(A, 3); ls.failRead.clear(); // 저장소를 읽지 못하면 이 창의 기록을 그대로 쓴다(빈 값으로 읽어 지우지 않는다)
  assert.equal(A.api.hist.length, 4); assert.equal(ls.json('pu.hist').length, 4);
});

test('다른 창에서 로그아웃·모두 지우기로 비운 기록은 이 창이 저장해도 되살아나지 않는다(옛 판 창이 비운 경우 포함)', async () => {
  { // 새 판 창 B가 로그아웃(정리 표시를 남김) → 창 A가 저장
    // 창마다 자기 클라이언트(로그아웃 알림이 A에 아직 안 닿은 때)이고 서버 표는 같다
    const ls = makeLS({ 'pu.hist': [rec(1, { owner: UID }), rec(2)], 'pu.linked': UID, [AK]: { access_token: 'ok' } });
    const sa = makeServer({ ls, session: 'ok', sets: [row(rec(1))] }), sb = makeServer({ ls, session: 'ok' }); sb.sets = sa.sets;
    const A = await boot({ ls, server: sa }); await A.advance(1000);
    const B = await boot({ ls, server: sb }); await B.advance(1000);
    assert.equal(A.api.hist.length, 2); assert.ok(A.api.hist.every(h => h.owner === UID));
    B.$('logout').onclick(); await B.advance(100);
    assert.deepEqual(ls.json('pu.hist'), []);
    await trainSave(A, 6); await A.advance(1000);
    assert.deepEqual(ls.json('pu.hist').map(h => h.n), [6], '로그아웃으로 지운 계정 기록이 되살아나지 않는다');
  }
  { // 모두 지우기
    const ls = makeLS({ 'pu.hist': [rec(1), rec(2)] });
    const A = await boot({ ls }), B = await boot({ ls });
    B.$('clear').onclick(); assert.deepEqual(ls.json('pu.hist'), []);
    await trainSave(A, 6); assert.deepEqual(ls.json('pu.hist').map(h => h.n), [6]);
  }
  { // 옛 판 창이 로그아웃(정리 표시 없음, 연결 표시만 지움)
    const ls = makeLS({ 'pu.hist': [rec(1, { owner: UID }), rec(2)], 'pu.linked': UID });
    const A = await boot({ ls, server: makeServer({ ls, session: 'fail' }) });
    ls.setItem('pu.hist', JSON.stringify([rec(2)])); ls.setItem('pu.linked', 'null');
    await trainSave(A, 6);
    assert.ok(!ls.json('pu.hist').some(h => h.id === rec(1).id)); assert.equal(ls.json('pu.hist').length, 2);
  }
});

/* data-3: 저장 실패 */
test('휴대폰 저장이 실패하면 「기록했어요」라고 하지 않고 저장하지 못했다고 알린다', async () => {
  const ls = makeLS({ 'pu.hist': [rec(1)] });
  const w = await boot({ ls });
  ls.failKeys.add('pu.hist'); await trainSave(w, 5);
  assert.equal(ls.json('pu.hist').length, 1);
  assert.doesNotMatch(w.$('cue').textContent, /기록했어요/); assert.match(w.$('cue').textContent, /저장하지 못했어요/);
  assert.ok(w.shown('rFail'));
  ls.failKeys.clear(); w.$('again').onclick(); await trainSave(w, 4);
  assert.deepEqual(ls.json('pu.hist').map(h => h.n), [4, 5, 8], '다음 저장 때 함께 들어간다'); assert.ok(!w.shown('rFail'));
});

test('측정 저장이 실패하면 초안을 남겨, 다시 열면 그 세트를 되살린다', async () => {
  const ls = makeLS({ 'pu.hist': [rec(1, { mode: 'test', n: 10 })], 'pu.badges': { first: 1 } });
  const w = await boot({ ls });
  await measure(w, 4); w.tap('stop'); ls.failKeys.add('pu.hist'); w.tap('done');
  assert.ok(ls.json('pu.draft')); ls.failKeys.clear();
  const w2 = await boot({ ls, clock: w.clk.now + 60e3 });
  assert.equal(w2.api.view, 'stopped'); assert.equal(w2.api.count, 4);
});

/* workout-3·data-6: 초안 */
test('저장 전 측정 개수는 초안에 남고, 다시 열면 중단 화면으로 되살아나며, 저장하면 한 번만 남는다', async () => {
  const ls = makeLS({ 'pu.hist': [rec(1, { mode: 'test', n: 10 })], 'pu.badges': { first: 1 } });
  const w = await boot({ ls });
  await measure(w, 3);
  assert.equal(ls.json('pu.draft').n, 3, '세는 동안에도 적는다');
  w.tap('stop'); w.$('minus').onclick();
  const d = ls.json('pu.draft'); assert.equal(d.n, 2); assert.equal(d.cap, 3); assert.deepEqual([d.runCfg.up, d.runCfg.down, d.chal], [1.5, 1.5, false]);
  const w2 = await boot({ ls, clock: w.clk.now + 10 * 60e3 }); // 앱이 닫혔다가 다시 열림
  assert.equal(w2.api.view, 'stopped'); assert.equal(w2.api.count, 2); assert.equal(w2.api.capCount, 3);
  w2.$('plus').onclick(); assert.equal(w2.api.count, 3); w2.$('plus').onclick(); assert.equal(w2.api.count, 3, '박자가 센 개수까지만');
  w2.tap('done');
  const h = ls.json('pu.hist'); assert.equal(h.length, 2); assert.equal(h[0].id, d.id); assert.equal(h[0].n, 3); assert.equal(ls.json('pu.draft'), null);
  const w3 = await boot({ ls, clock: w2.clk.now + 1000 }); assert.equal(w3.api.view, 'idle'); assert.equal(ls.json('pu.hist').length, 2);
});

test('초안은 30분 안·같은 날·아직 저장 안 된 id일 때만 되살린다(저장 뒤 지우기 전에 닫혀도 두 번 저장되지 않는다)', async () => {
  const draft = (o = {}) => ({ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', n: 7, runCfg: { up: 1.5, down: 1.5, chal: false }, cap: 7, chal: false, at: T0 - 60e3, ...o });
  const base = { 'pu.hist': [rec(1, { mode: 'test', n: 10 })], 'pu.badges': { first: 1 } };
  const open = async (o, extra = {}) => { const ls = makeLS({ ...base, ...extra, 'pu.draft': draft(o) }); const w = await boot({ ls }); return { w, ls }; };
  { const { w } = await open(); assert.equal(w.api.view, 'stopped'); assert.equal(w.api.count, 7); }
  { const { w, ls } = await open({ at: T0 - 31 * 60e3 }); assert.equal(w.api.view, 'idle'); assert.equal(ls.json('pu.draft'), null); }
  { const ls = makeLS({ ...base, 'pu.draft': draft({ at: Date.parse('2026-12-22T23:55:00+09:00') }) }); const w = await boot({ ls, clock: Date.parse('2026-12-23T00:05:00+09:00') }); assert.equal(w.api.view, 'idle', '다른 날 초안은 버린다'); }
  { const saved = { ...rec(9, { mode: 'test', n: 7 }), id: draft().id }; const { w, ls } = await open({}, { 'pu.hist': [saved] }); assert.equal(w.api.view, 'idle'); assert.equal(ls.json('pu.hist').length, 1); }
});

test('두 창이 같은 초안을 되살려도 한 번만 저장된다', async () => {
  const ls = makeLS({ 'pu.hist': [rec(1, { mode: 'test', n: 10 })], 'pu.badges': { first: 1 }, 'pu.draft': { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', n: 6, runCfg: { up: 1.5, down: 1.5, chal: false }, cap: 6, chal: false, at: T0 - 60e3 } });
  const A = await boot({ ls }), B = await boot({ ls });
  assert.equal(A.api.view, 'stopped'); assert.equal(B.api.view, 'stopped');
  A.tap('done'); B.tap('done');
  assert.equal(ls.json('pu.hist').filter(h => h.id === 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee').length, 1); assert.equal(B.api.view, 'idle');
});

/* workout-1: 자리 비움 */
test('측정 중 3초 넘게 끊기면(화면 잠금·다른 앱) 밀린 박자를 세지 않고 끊기기 직전 개수로 멈춘다', async () => {
  const ls = makeLS({ 'pu.hist': [rec(1, { mode: 'test', n: 12 })], 'pu.badges': { first: 1 } });
  const w = await boot({ ls });
  await measure(w, 5);
  w.suspend(3 * 60e3); await w.advance(300);
  assert.equal(w.api.view, 'stopped'); assert.equal(w.api.count, 5); assert.equal(w.api.capCount, 5);
  assert.match(w.$('cue').textContent, /다른 앱/);
  w.$('plus').onclick(); assert.equal(w.api.count, 5);
  w.tap('done'); assert.equal(ls.json('pu.hist')[0].n, 5);
});

test('자리 비움: 준비 시간 중에 끊겨도 멈추고, 2.5초 멈춤·긴 측정은 끊지 않는다', async () => {
  { const w = await boot({ ls: makeLS({ 'pu.badges': { first: 1 }, 'pu.hist': [rec(1)] }) }); w.$('mTest').onclick(); w.tap('start'); await w.advance(4000); w.suspend(60e3); await w.advance(300); assert.equal(w.api.view, 'stopped'); assert.equal(w.api.count, 0); }
  { const w = await boot(); await measure(w, 2); w.suspend(2500); await w.advance(300); assert.equal(w.api.view, 'run'); await w.advance(5 * 60e3); assert.equal(w.api.view, 'run'); assert.ok(w.api.count > 90); }
});

test('최고보다 5개 넘게 많으면 완료 전에 한 번 묻고, 취소하면 저장하지 않는다(첫 측정·5개 이내는 묻지 않는다)', async () => {
  const run = async ({ best, n, ans }) => {
    const ls = makeLS(best == null ? {} : { 'pu.hist': [rec(1, { mode: 'test', n: best })], 'pu.badges': { first: 1 } });
    const w = await boot({ ls, confirmAns: ans });
    await measure(w, n); w.tap('stop'); w.tap('done');
    return { asked: w.confirms.length, saved: (ls.json('pu.hist') || []).length - (best == null ? 0 : 1), view: w.api.view, msg: w.confirms[0] || '' };
  };
  const a = await run({ best: 12, n: 18, ans: false }); assert.deepEqual([a.asked, a.saved, a.view], [1, 0, 'stopped']); assert.match(a.msg, /18개가 맞나요\?[\s\S]*12개/);
  const b = await run({ best: 12, n: 18, ans: true }); assert.deepEqual([b.asked, b.saved], [1, 1]);
  const c = await run({ best: 12, n: 17, ans: false }); assert.deepEqual([c.asked, c.saved], [0, 1]);
  const d = await run({ best: null, n: 20, ans: false }); assert.deepEqual([d.asked, d.saved], [0, 1]);
});

/* workout-6: 0개 측정 */
test('이미 입대했으면 0개 측정은 저장하지 않고 이유를 알린다(첫 기록의 0개 입대는 저장)', async () => {
  { const ls = makeLS({ 'pu.hist': [rec(1, { mode: 'test', n: 12 })], 'pu.badges': { first: 1 } }); const w = await boot({ ls });
    w.$('mTest').onclick(); w.tap('start'); await w.advance(4000); w.tap('stop'); w.tap('done');
    assert.equal(ls.json('pu.hist').length, 1); assert.equal(w.api.view, 'stopped'); assert.match(w.$('toast').textContent, /센 개수가 없어/); }
  { const ls = makeLS(); const w = await boot({ ls });
    w.$('mTest').onclick(); w.tap('start'); await w.advance(4000); w.tap('stop'); w.tap('done');
    assert.equal(ls.json('pu.hist').length, 1); assert.equal(ls.json('pu.hist')[0].n, 0); }
});

/* quality-3: 저장이 오래 걸려도 끝난 때부터 다시 잠근다 */
test('저장 처리가 0.9초보다 오래 걸려도 끝난 직후 누르기는 막힌다', async () => {
  let w;
  const slow = Object.create(PU); slow.scoreHistory = (...a) => { if (w) w.clk.now += 300; return PU.scoreHistory(...a); }; // 느린 휴대폰: 계산 한 번에 0.3초
  w = await boot({ ls: makeLS({ 'pu.hist': [rec(1)] }), pu: slow });
  await trainSave(w, 5); const t = w.clk.now;
  w.clk.now = t + 100; assert.equal(w.tap('again'), false, '저장 직후 누르기는 막힌다');
  w.clk.now = t + 1000; assert.equal(w.tap('again'), true);
});
