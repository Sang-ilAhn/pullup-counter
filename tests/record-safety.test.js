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
  const S = { sets: new Map(sets.map(r => [r.id, r])), prof, session, listeners: [], calls: [], gate: null, gateIf: () => true, held: 0, signOuts: 0, signOutGate: null, updates: [], updateMode: 'ok', now: () => Date.now() };
  S.getSession = async () => {
    if (S.session === 'ok') return { data: { session: SESSION }, error: null };
    if (S.session === 'fail') return { data: { session: null }, error: retryable() }; // 연결 끊김·503: SDK는 저장된 세션을 남겨 둔다
    if (S.session === 'hang') return new Promise(() => {}); // 첫 확인이 끝나지 않음(토큰 갱신을 재시도하는 동안)
    if (S.session === 'later') return S.later.then(() => ({ data: { session: SESSION }, error: null })); // 확인이 늦게 끝남
    if (S.session === 'invalid') { ls.removeItem(AK); return { data: { session: null }, error: Object.assign(new Error('Invalid Refresh Token'), { status: 400 }) }; } // SDK가 지운다
    return { data: { session: null }, error: null };
  };
  S.emit = (event, s) => S.listeners.forEach(f => f(event, s));
  const auth = {
    storageKey: AK,
    getSession: () => S.getSession(),
    onAuthStateChange: f => { S.listeners.push(f); return { data: { subscription: { unsubscribe() {} } } }; },
    signOut: async () => { S.signOuts++; if (S.signOutGate) await S.signOutGate; ls.removeItem(AK); S.emit('SIGNED_OUT', null); return { error: null }; },
    signInWithOAuth: async () => ({ data: {}, error: null })
  };
  const handle = q => {
    S.calls.push(q);
    const has = m => q.ops.some(o => o[0] === m), arg = m => q.ops.find(o => o[0] === m);
    if (q.table === 'profiles') return { data: has('maybeSingle') ? S.prof : (S.prof ? [S.prof] : []), error: null };
    if (q.table === 'sets' && has('update')) { // 기록 지우기(eraseSet): 열린 주의 내 행만 고친다(sets_guard·RLS 흉내). updateMode로 0행·연결 오류를 만든다
      const patch = arg('update')[1], eq = k => (q.ops.find(o => o[0] === 'eq' && o[1] === k) || [])[2], r = S.sets.get(eq('id'));
      S.updates.push({ id: eq('id'), user: eq('user_id'), patch });
      if (S.updateMode === 'net') return { data: null, error: { code: '', message: 'Failed to fetch' } };
      if (S.updateMode === 'zero' || !r || r.user_id !== eq('user_id')) return { data: [], error: null };
      if (PU.weekClosed(Date.parse(r.at), S.now())) return { data: null, error: { code: '42501', message: '닫힌 주의 기록은 고칠 수 없습니다' } };
      Object.assign(r, patch, { xp: 0 }); return { data: [{ id: r.id, n: r.n, mode: r.mode }], error: null };
    }
    if (q.table === 'sets' && has('upsert')) { for (const r of arg('upsert')[1]) if (!S.sets.has(r.id)) S.sets.set(r.id, { ...r, xp: 5 }); return { data: null, error: null }; }
    if (q.table === 'sets') return { data: [...S.sets.values()].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)), error: null };
    return { data: [], error: null };
  };
  const from = table => {
    const q = { table, ops: [] }, b = {};
    for (const m of ['select', 'eq', 'neq', 'order', 'range', 'maybeSingle', 'single', 'upsert', 'insert', 'update', 'delete', 'or', 'lte', 'gte', 'in', 'is'])
      b[m] = (...a) => { q.ops.push([m, ...a]); return b; };
    b.then = (ok, bad) => Promise.resolve(table === 'sets' && S.gate && S.gateIf(q) ? (S.held++, S.gate) : null).then(() => handle(q)).then(ok, bad); // gate: sets 요청을 붙잡아 둔다(그사이 다른 창이 저장)
    return b;
  };
  const rpc = async fn => ({ data: fn === 'supply_of' ? 10 : [], error: null });
  S.client = { auth, from, rpc };
  return S;
}
const row = h => ({ id: h.id, user_id: UID, at: new Date(h.at).toISOString(), mode: h.mode, n: h.n, up: h.up, down: h.down, challenge: false, challenge_ok: false, target: null, xp: 5 });

// 앱 한 창을 연다. ls(저장소)·server를 넘기면 다른 창과 나눠 쓴다
async function boot({ ls, server, hash = '', confirmAns = true, pu = PU, sync = 'new', clock: c0, noSdk = false, plan } = {}) { // plan = plan.js(PUPlan)를 넣으면 나의 훈련 계획이 켜진 앱
  ls = ls || makeLS();
  server = server || makeServer({ ls });
  const clk = { now: c0 != null ? c0 : T0, wall: 0 }; // now = 단조 시계(타이머·performance), wall = 벽시계(Date)가 그보다 앞선 만큼
  server.now = () => clk.now + clk.wall; // 가짜 서버의 주 닫힘 판정도 같은 시계로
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
  class FDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clk.now + clk.wall); } static now() { return clk.now + clk.wall; } }
  const els = {}, docOn = {}, winOn = {};
  const document = {
    getElementById: id => els[id] || (els[id] = makeEl(id)), querySelector: () => els.__q || (els.__q = makeEl('__q')), querySelectorAll: () => [],
    addEventListener: (k, f) => { (docOn[k] = docOn[k] || []).push(f); }, body: makeEl('body'), activeElement: null, visibilityState: 'visible', createElement: () => makeEl()
  };
  const confirms = [];
  const window = { addEventListener: (k, f) => { (winOn[k] = winOn[k] || []).push(f); }, scrollTo() {}, PUQuotes, PUPlan: plan };
  const navigator = { onLine: true };
  // sync.js는 전역(location·history·localStorage·supabase)을 쓴다. 창마다 새로 불러 자기 클라이언트를 갖게 한다
  Object.assign(globalThis, { supabase: noSdk ? undefined : { createClient: () => server.client }, location: { hash, search: '', pathname: '/', origin: 'http://x' }, history: { replaceState() {} }, localStorage: ls });
  let PUSync;
  if (sync === 'new') { delete require.cache[require.resolve(SYNC)]; PUSync = require(SYNC); }
  else PUSync = sync(server, ls); // 옛 sync.js 흉내(판 섞임)
  window.PUSync = PUSync;
  const names = ['PU', 'PUSync', 'PUQuotes', 'document', 'window', 'navigator', 'localStorage', 'performance', 'setTimeout', 'clearTimeout',
    'requestAnimationFrame', 'cancelAnimationFrame', 'confirm', 'matchMedia', 'Date', 'Image', 'speechSynthesis', 'SpeechSynthesisUtterance'];
  const tail = '\nreturn { get view() { return view; }, get count() { return count; }, get capCount() { return capCount; }, get hist() { return hist; }, get tab() { return tab; }, get last() { return last; }, setTab, restore: () => restoreDraft() };';
  const api = new Function(...names, APP + tail)(pu, PUSync, PUQuotes, document, window, navigator, ls, { now: () => clk.now - T0 }, setTimeout_, clearTimeout_,
    () => 0, () => {}, msg => { confirms.push(msg); return typeof confirmAns === 'function' ? confirmAns(msg) : confirmAns; }, () => ({ matches: true }), FDate, function () {}, undefined, undefined);
  await flush();
  const $ = id => document.getElementById(id);
  // pWork 안의 누르기: 저장 잠금(capture 단계)을 거친 뒤 onclick
  const tap = (id, xy) => { // xy = 누른 자리 [x, y](같은 자리 두 번 누르기 잠금을 볼 때). 없으면 좌표 0(키보드 누르기처럼)
    let stopped = false; const ev = { stopPropagation: () => { stopped = true; }, preventDefault() {}, clientX: xy ? xy[0] : 0, clientY: xy ? xy[1] : 0, target: $(id) };
    for (const { f, cap } of ($('pWork').on.click || [])) if (cap) f(ev);
    if (!stopped) $(id).onclick({ currentTarget: $(id), target: $(id) });
    return !stopped;
  };
  const fire = (on, k) => (on[k] || []).forEach(f => f({}));
  const shown = id => !$(id).classList.contains('hidden');
  return { api, $, tap, ls, server, clk, advance, suspend, PUSync, confirms, shown, nav: navigator, online: () => fire(winOn, 'online'), visible: () => fire(docOn, 'visibilitychange'), hide: () => fire(winOn, 'pagehide'),
    docClick: ev => (docOn.click || []).forEach(f => f(ev)) }; // 문서 전체에 건 누르기(아파요 등) — ev.target.closest를 넘긴다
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
  const A = await boot({ ls }); let B = await boot({ ls });
  assert.equal(A.api.view, 'stopped'); assert.equal(B.api.view, 'idle', 'A가 살아 있으면 B는 되살리지 않는다');
  A.hide(); const C = await boot({ ls }); assert.equal(C.api.view, 'stopped'); // A가 뒤로 간 채(bfcache) 살아 돌아와도
  A.tap('done'); C.tap('done'); B = C;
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

/* 독립 검토(2026-12-27) 뒤 보강 */
test('P1-1: SDK 파일만 못 받아도(클라이언트 없음) 저장된 세션이 있으면 기록·휴가권을 지우지 않고, 「연결되면」이 아니라 「다시 열면」으로 안내한다', async () => {
  const H = [rec(1, { owner: UID }), rec(2)];
  { const ls = makeLS({ 'pu.hist': H, 'pu.linked': UID, 'pu.leaves': ['2026-12-22'], [AK]: { access_token: 'old' } });
    const w = await boot({ ls, noSdk: true }); await w.advance(2000);
    assert.equal(ls.json('pu.hist').length, 2); assert.equal(ls.json('pu.linked'), UID); assert.deepEqual(ls.json('pu.leaves'), ['2026-12-22']);
    assert.equal(w.PUSync.unsure, true); assert.ok(!w.shown('hLogin') && !w.shown('auth'));
    assert.match(w.$('wAcct').textContent, /다시 열/); assert.doesNotMatch(w.$('wAcct').textContent + w.$('syncNote').textContent, /연결되면/);
    w.online(); await w.advance(1000); assert.equal(ls.json('pu.hist').length, 2); }
  { const ls = makeLS({ 'pu.hist': H, 'pu.linked': UID }); await boot({ ls, noSdk: true }); assert.deepEqual(ls.json('pu.hist').map(h => h.id), [rec(2).id], '저장된 세션이 없으면 지금처럼 정리'); }
});

test('P1-2: 올리기 전 두 창에서 한쪽이 로그아웃해도, 다른 창이 옛 배열로 정리해 안 올린 세트를 지우지 않는다', async () => {
  const ls = makeLS({ 'pu.hist': [rec(1)], [AK]: { access_token: 'ok' } }), server = makeServer({ ls, session: 'ok' });
  const a = await boot({ ls, server }); await a.advance(1000); const b = await boot({ ls, server }); await b.advance(1000);
  assert.ok(a.shown('linkBox') && b.shown('linkBox'));
  await trainSave(a, 5); await trainSave(a, 6);
  a.$('linkNo').onclick(); await a.advance(500); await b.advance(500); // 로그아웃 알림이 두 창에 다 간다
  assert.deepEqual(ls.json('pu.hist').map(h => h.n).sort(), [5, 6, 8]);
  await trainSave(b, 7); assert.deepEqual(ls.json('pu.hist').map(h => h.n).sort(), [5, 6, 7, 8]);
});

test('P1-2: 다른 계정 기록을 정리할 때도(dropOthers) 다른 창이 넣은 세트를 지우지 않는다', async () => {
  const ls = makeLS({ 'pu.hist': [rec(1, { owner: OTHER }), rec(2)], [AK]: { access_token: 'ok' } }), server = makeServer({ ls, session: 'later' });
  let open; server.later = new Promise(r => { open = r; });
  const w = await boot({ ls, server });
  ls.setItem('pu.hist', JSON.stringify([rec(3, { n: 4 }), rec(1, { owner: OTHER }), rec(2)])); // 그사이 다른 창이 4개를 저장
  open(); await w.advance(1000); assert.equal(w.PUSync.user.id, UID);
  assert.deepEqual(ls.json('pu.hist').map(h => h.id).sort(), [rec(2).id, rec(3).id]);
});

test('P2-1: 동기화가 서버를 기다리는 사이 다른 창이 저장한 세트를 덮지 않는다(내려받기·올리기·서버 값 다시 받기)', async () => {
  const H = [rec(1, { owner: UID })], has = (ls, id) => ls.json('pu.hist').some(h => h.id === id);
  const isPush = q => q.ops.some(o => o[0] === 'upsert');
  for (const at of ['pull', 'push', 'refresh']) {
    const ls = makeLS({ 'pu.hist': H, 'pu.linked': UID, [AK]: { access_token: 'ok' } }), server = makeServer({ ls, session: 'ok', sets: H.map(row) });
    const w = await boot({ ls, server }); await w.advance(5000);
    let open; const hold = f => { server.gateIf = f; server.held = 0; server.gate = new Promise(r => { open = r; }); };
    if (at === 'pull') { hold(q => !isPush(q)); w.online(); await w.advance(600); }
    if (at === 'push') { hold(isPush); await trainSave(w, 6); await w.advance(600); }
    if (at === 'refresh') { await trainSave(w, 6); await w.advance(1000); hold(q => !isPush(q)); await w.advance(3000); } // 올린 뒤 3.5초에 서버 값을 다시 받는다
    assert.equal(server.held, 1, at + ': 서버 요청을 붙잡았다');
    const other = rec(7, { n: 3 }); ls.setItem('pu.hist', JSON.stringify([other, ...ls.json('pu.hist')])); // 다른 창이 저장
    open(); server.gate = null; await w.advance(5000);
    assert.ok(has(ls, other.id), at + ': 다른 창 세트가 남는다');
    assert.ok(ls.json('pu.hist').filter(h => h.id !== other.id).every(h => h.owner === UID), at + ': 올린 세트에는 표시가 붙는다');
    assert.equal(server.sets.size, 2, at);
  }
});

test('P2-2: 측정 중인 다른 창의 초안은 되살리지 않는다(원래 창이 끝까지 센 개수가 남는다)', async () => {
  const ls = makeLS({ 'pu.hist': [rec(1, { mode: 'test', n: 10 })], 'pu.badges': { first: 1 } });
  const a = await boot({ ls }); await measure(a, 3);
  const b = await boot({ ls, clock: a.clk.now + 2000 }); assert.equal(b.api.view, 'idle', '살아 있는 창의 초안');
  await a.advance(2 * 3000); a.tap('stop'); assert.equal(a.api.count, 5); a.tap('done');
  assert.deepEqual(ls.json('pu.hist').map(h => h.n), [5, 10]);
  await b.advance(20000); assert.equal(b.api.view, 'idle'); assert.equal(ls.json('pu.hist').length, 2);
});

test('P2-2: 원래 창이 사라졌으면(닫힘·새로고침) 초안을 되살린다 — 새로고침은 바로, 알림 없이 닫힌 창은 잠시 뒤', async () => {
  const base = () => ({ 'pu.hist': [rec(1, { mode: 'test', n: 10 })], 'pu.badges': { first: 1 } });
  { const ls = makeLS(base()); const a = await boot({ ls }); await measure(a, 3); a.tap('stop'); a.hide();
    const b = await boot({ ls, clock: a.clk.now + 500 }); assert.equal(b.api.view, 'stopped'); assert.equal(b.api.count, 3); }
  { const ls = makeLS(base()); const a = await boot({ ls }); await measure(a, 3); // 휴대폰이 앱을 알림 없이 닫음(pagehide 없음)
    const b = await boot({ ls, clock: a.clk.now + 1000 }); assert.equal(b.api.view, 'idle');
    await b.advance(20000); assert.equal(b.api.view, 'stopped'); assert.equal(b.api.count, 3); }
});

test('P2-2: 같은 id가 다른 개수로 이미 저장돼 있으면 조용히 버리지 않는다(안 올렸으면 묻고 바꾸고, 올라갔으면 알리고 화면에 둔다)', async () => {
  const id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', draft = { id, n: 9, runCfg: { up: 1.5, down: 1.5, chal: false }, cap: 9, chal: false, at: T0 - 60e3 };
  const base = [rec(1, { mode: 'test', n: 10 })];
  const open = async (ans, owner) => {
    const ls = makeLS({ 'pu.hist': base, 'pu.badges': { first: 1 }, 'pu.draft': draft }), w = await boot({ ls, confirmAns: ans });
    assert.equal(w.api.view, 'stopped');
    ls.setItem('pu.hist', JSON.stringify([{ ...rec(5, { mode: 'test', n: 7 }), id, ...(owner ? { owner } : {}) }, ...base])); // 그사이 다른 창(또는 동기화)이 같은 세트를 7개로 저장
    w.tap('done'); return { w, ls };
  };
  { const { w, ls } = await open(false); assert.equal(w.confirms.length, 1); assert.match(w.confirms[0], /7개[\s\S]*9개로 바꿀까요/); assert.equal(w.api.view, 'stopped', '취소하면 화면에 둔다');
    assert.deepEqual(ls.json('pu.hist').map(h => h.n), [7, 10]); }
  { const { ls } = await open(true); assert.deepEqual(ls.json('pu.hist').map(h => [h.id === id, h.n]), [[true, 9], [false, 10]], '안 올린 기록은 같은 id로 바꾼다(두 번 저장 없음)'); }
  { const { w, ls } = await open(true, UID); assert.equal(w.confirms.length, 0); assert.equal(w.api.view, 'stopped'); assert.match(w.$('toast').textContent, /7개로 계정에/); assert.equal(ls.json('pu.hist').length, 2); }
});

test('P2-2: 저장 실패 뒤 고친 개수가 초안에 남고, 다시 열어 완료해도 한 번만 저장된다', async () => {
  const ls = makeLS({ 'pu.hist': [rec(1, { mode: 'test', n: 10 })], 'pu.badges': { first: 1 } });
  const w = await boot({ ls }); await measure(w, 5); w.tap('stop'); w.$('minus').onclick(); w.$('minus').onclick();
  ls.failKeys.add('pu.hist'); w.tap('done'); ls.failKeys.clear(); w.hide();
  const w2 = await boot({ ls, clock: w.clk.now + 1000 }); assert.equal(w2.api.view, 'stopped'); assert.equal(w2.api.count, 3);
  w2.tap('done'); assert.deepEqual(ls.json('pu.hist').map(h => h.n), [3, 10]);
  const w3 = await boot({ ls, clock: w2.clk.now + 1000 }); assert.equal(w3.api.view, 'idle'); assert.equal(ls.json('pu.hist').length, 2);
});

test('P2-3: 저장된 세션이 있으면 첫 확인이 끝나기 전에도 로그인 단추·권유·모두 지우기를 숨기고, 로그인한 적 없으면 로그인 단추가 바로 보인다', async () => {
  { const ls = makeLS({ 'pu.hist': [rec(1)], [AK]: { access_token: 'old' } }); const w = await boot({ ls, server: makeServer({ ls, session: 'hang' }) });
    assert.ok(!w.shown('hLogin') && !w.shown('auth')); assert.ok(!w.shown('clear'));
    await trainSave(w, 5); assert.ok(!w.api.last.nudge); assert.equal(ls.json('pu.hist').length, 2); }
  { const ls = makeLS({ 'pu.hist': [rec(1)] }); const w = await boot({ ls, server: makeServer({ ls, session: 'hang' }) });
    assert.ok(w.shown('hLogin') && w.shown('auth')); }
});

test('P2-4: 로그아웃을 누르면 바로 「로그아웃하는 중」을 보이고 두 번 누르기를 막는다', async () => {
  const ls = makeLS({ 'pu.hist': [rec(1, { owner: UID })], 'pu.linked': UID, [AK]: { access_token: 'ok' } }), server = makeServer({ ls, session: 'ok', sets: [row(rec(1))] });
  const w = await boot({ ls, server }); await w.advance(1000);
  let open; server.signOutGate = new Promise(r => { open = r; });
  w.$('logout').onclick(); await w.advance(10);
  assert.match(w.$('logout').textContent, /로그아웃하는 중/); assert.equal(w.$('logout').disabled, true);
  w.$('logout').onclick(); w.$('linkNo').onclick(); await w.advance(10); assert.equal(server.signOuts, 1);
  open(); await w.advance(100); assert.equal(w.$('logout').disabled, false); assert.equal(ls.json('pu.linked'), null);
});

test('기기가 잠들어 performance.now()가 멈춰도(벽시계만 감) 10초 넘게 비면 멈추고, 벽시계 보정(앞으로 몇 초·뒤로)에는 끊지 않는다', async () => {
  const fresh = async () => { const w = await boot({ ls: makeLS({ 'pu.hist': [rec(1, { mode: 'test', n: 12 })], 'pu.badges': { first: 1 } }) }); await measure(w, 4); return w; };
  { const w = await fresh(); w.clk.wall += 120e3; await w.advance(300); assert.equal(w.api.view, 'stopped'); assert.equal(w.api.count, 4); }
  { const w = await fresh(); w.clk.wall += 5000; await w.advance(300); assert.equal(w.api.view, 'run'); await w.advance(6000); assert.equal(w.api.count, 6); }
  { const w = await fresh(); w.clk.wall -= 3600e3; await w.advance(6300); assert.equal(w.api.view, 'run'); assert.equal(w.api.count, 6); }
});

test('쉬는 날·훈련 처음 값과 초안 복원이 어긋나지 않는다(되살린 개수가 훈련 처음 값에 덮이지 않고, 버리면 훈련 처음 값이 돌아온다)', async () => {
  const today = PU.dayKey(T0), id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const ls = makeLS({ 'pu.hist': [rec(1, { n: 6, at: T0 - 3600e3 }), rec(2, { mode: 'test', n: 10, at: T0 - 86400e3 * 3 })], 'pu.badges': { first: 1 }, 'pu.leaves': [today],
    'pu.draft': { id, n: 9, runCfg: { up: 1.5, down: 1.5, chal: false }, cap: 9, chal: false, at: T0 - 60e3 } });
  const w = await boot({ ls }); assert.equal(w.api.view, 'stopped'); assert.equal(w.api.count, 9);
  w.$('discard').onclick(); w.$('mTrain').onclick(); assert.equal(w.api.view, 'idle'); assert.equal(w.api.count, 6, '그날 마지막 훈련 개수');
  assert.equal(ls.json('pu.draft'), null);
});

test('주석이 같은 줄의 코드를 삼키지 않는다: 기록이 처음 들어오면 훈련 모드로(검토 2026-12-27)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(src, /\n\s*if \(wasEmpty && liveSets\(hist\)\.length\) homeMode\(\);/); // 줄 맨 앞에서 시작한다
});

/* 잘못 저장한 기록 지우기(2026-12-27): 행을 지우지 않고 「훈련 0개」로 고친다. 진짜 sync.js eraseSet을 가짜 서버로 돌린다 */
const del = (w, id) => w.$('hist').onclick({ target: { closest: () => ({ dataset: { del: id }, disabled: false }) } }); // 「나」 탭 기록 줄의 「지우기」
const OLD = Date.parse('2026-12-10T09:00:00+09:00'); // 닫힌 주(12-07 주 — 12-15 화요일 0시에 닫힘)
const histIds = w => [...w.$('hist').innerHTML.matchAll(/data-del="([^"]+)"/g)].map(m => m[1]);
const signedIn = async (H, sets = H.filter(h => h.owner).map(row), extra = {}) => {
  const ls = makeLS({ 'pu.hist': H, 'pu.linked': UID, 'pu.badges': { first: 1 }, [AK]: { access_token: 'ok' }, ...extra }), server = makeServer({ ls, session: 'ok', sets });
  const w = await boot({ ls, server }); await w.advance(1000); return { w, ls, server };
};

test('안 올린 기록 지우기: 확인 창에 날짜·종류·개수, 배열에서 빼지 않고 「훈련 0개」로 바꾸고, 목록·더 보기·모두 지우기에서 빠지며 최고·계급이 내려간다', async () => {
  const H = [rec(1, { mode: 'test', n: 12 }), ...[2, 3, 4, 5, 6].map(i => rec(i, { mode: 'test', n: 6 }))];
  const ls = makeLS({ 'pu.hist': H, 'pu.badges': { first: 1, r12: 1 } }), w = await boot({ ls });
  assert.equal(String(w.$('sBest').textContent), '12'); assert.equal(w.$('sTier').textContent, '상병');
  assert.ok(w.shown('histMore')); assert.match(w.$('histMore').textContent, /더 보기\(1개\)/);
  assert.match(w.$('hist').innerHTML, /aria-label="12월 2\d일 \d\d:\d\d 측정 12개 지우기"/);
  del(w, rec(1).id); await w.advance(10);
  assert.equal(w.confirms.length, 1); assert.match(w.confirms[0], /^12월 2\d일 \d\d:\d\d 측정 12개를 지울까요\?\n되돌릴 수 없어요$/);
  const d = ls.json('pu.hist'); assert.equal(d.length, 6, '배열에서 빼지 않는다');
  assert.deepEqual([d.find(h => h.id === rec(1).id).n, d.find(h => h.id === rec(1).id).mode], [0, 'train']);
  assert.doesNotMatch(w.$('hist').innerHTML, /12개/); assert.ok(!w.shown('histMore'), '더 보기 개수도 지운 것을 빼고 센다');
  assert.equal(String(w.$('sBest').textContent), '6'); assert.equal(w.$('sTier').textContent, '이병'); // 지운 뒤 최고·계급이 내려간다
  assert.match(w.$('toast').textContent, /지웠어요/);
  assert.ok(ls.json('pu.badges').r12, '이미 받은 배지는 그대로');
  for (const id of H.slice(1).map(h => h.id)) { del(w, id); await w.advance(10); }
  assert.match(w.$('hist').innerHTML, /완료한 기록이 여기에 남아요/); assert.ok(!w.shown('clear'), '모두 지우기는 지운 기록만 있으면 숨긴다');
  assert.equal(ls.json('pu.hist').length, 6);
});

test('취소하면 아무것도 바뀌지 않고, 닫힌 주 기록에는 「지우기」가 없으며 눌러도 바뀌지 않는다', async () => {
  const H = [rec(1), rec(2, { at: OLD })];
  const ls = makeLS({ 'pu.hist': H, 'pu.badges': { first: 1 } }), w = await boot({ ls, confirmAns: false });
  assert.deepEqual(histIds(w), [rec(1).id], '열린 주 기록 줄에만');
  del(w, rec(1).id); await w.advance(10); assert.equal(w.confirms.length, 1); assert.deepEqual(ls.json('pu.hist').map(h => h.n), [8, 8]);
  del(w, rec(2).id); await w.advance(10); assert.equal(w.confirms.length, 1, '닫힌 주는 묻지도 않는다'); assert.match(w.$('toast').textContent, /이번 주 기록만 지울 수 있어요/);
  assert.deepEqual(ls.json('pu.hist').map(h => h.n), [8, 8]);
});

test('다른 창의 옛 배열이 지운 기록을 되살리지 않는다(지운 창·안 지운 창 어느 쪽이 저장해도)', async () => {
  const ls = makeLS({ 'pu.hist': [rec(1), rec(2)], 'pu.badges': { first: 1 } });
  const A = await boot({ ls }), B = await boot({ ls });
  del(A, rec(1).id); await A.advance(10);
  await trainSave(B, 5); // B는 지우기 전 배열을 들고 있다
  const d = ls.json('pu.hist'); assert.equal(d.length, 3); assert.equal(d.find(h => h.id === rec(1).id).n, 0, 'B의 옛 배열이 되살리지 않는다');
  assert.doesNotMatch(B.$('hist').innerHTML, new RegExp(rec(1).id));
  await trainSave(A, 4); assert.equal(ls.json('pu.hist').find(h => h.id === rec(1).id).n, 0);
  del(B, rec(1).id); await B.advance(10); assert.match(B.$('toast').textContent, /이미 지운 기록/); assert.equal(B.confirms.length, 0);
});

test('계정 기록 지우기: 서버가 0개 훈련으로 고친 뒤에만 휴대폰도 바꾸고, 내 행만 집으며, 새 경험치를 다시 받아 온다 · 두 번 누르기 막기', async () => {
  const H = [rec(1, { owner: UID, mode: 'test', n: 12 }), rec(2, { owner: UID, mode: 'test', n: 6 })];
  const { w, ls, server } = await signedIn(H);
  let open; server.gateIf = q => q.ops.some(o => o[0] === 'update'); server.gate = new Promise(r => { open = r; });
  del(w, rec(1).id); await w.advance(10);
  assert.equal(ls.json('pu.hist').find(h => h.id === rec(1).id).n, 12, '서버가 답하기 전에는 바꾸지 않는다');
  del(w, rec(1).id); await w.advance(10); assert.equal(w.confirms.length, 1, '두 번째 누르기는 받지 않는다');
  open(); server.gate = null; await w.advance(100);
  assert.equal(server.updates.length, 1); assert.deepEqual(server.updates[0], { id: rec(1).id, user: UID, patch: { n: 0, mode: 'train', challenge: false, challenge_ok: false, target: null } });
  assert.deepEqual([server.sets.get(rec(1).id).n, server.sets.get(rec(1).id).mode], [0, 'train']); assert.equal(server.sets.size, 2, '행을 지우지 않는다');
  const h = ls.json('pu.hist').find(x => x.id === rec(1).id); assert.deepEqual([h.n, h.mode, h.sxp, h.owner], [0, 'train', 0, UID]);
  assert.equal(String(w.$('sBest').textContent), '6'); assert.match(w.$('toast').textContent, /지웠어요/);
  const pulls = server.calls.filter(q => q.table === 'sets' && q.ops.some(o => o[0] === 'range')).length;
  await w.advance(4000); assert.ok(server.calls.filter(q => q.table === 'sets' && q.ops.some(o => o[0] === 'range')).length > pulls, '서버가 다시 계산한 값을 받아 온다');
  assert.equal(ls.json('pu.hist').find(x => x.id === rec(1).id).n, 0);
});

test('계정 기록은 신호가 없거나 실패하면 아무것도 바꾸지 않는다: 오프라인 · 로그인 확인 못 함 · 0행 응답 · 연결 오류 · 서버 거부', async () => {
  const H = () => [rec(1, { owner: UID, mode: 'test', n: 12 })];
  const same = (ls, why) => { const h = ls.json('pu.hist')[0]; assert.deepEqual([h.n, h.mode], [12, 'test'], why); };
  { const { w, ls, server } = await signedIn(H()); w.nav.onLine = false; del(w, rec(1).id); await w.advance(10);
    assert.equal(w.confirms.length, 0); assert.equal(server.updates.length, 0); assert.match(w.$('toast').textContent, /연결된 뒤에 지울 수 있어요/); same(ls, '오프라인'); }
  { const ls = makeLS({ 'pu.hist': H(), 'pu.linked': UID, [AK]: { access_token: 'old' } }), w = await boot({ ls, server: makeServer({ ls, session: 'fail' }) });
    del(w, rec(1).id); await w.advance(10); assert.equal(w.confirms.length, 0); assert.match(w.$('toast').textContent, /연결된 뒤에/); same(ls, '로그인 확인 못 함'); }
  for (const [mode, msg] of [['zero', /지우지 못했어요/], ['net', /연결된 뒤에/]]) {
    const { w, ls, server } = await signedIn(H()); server.updateMode = mode; del(w, rec(1).id); await w.advance(100);
    assert.equal(server.updates.length, 1); assert.match(w.$('toast').textContent, msg); same(ls, mode); assert.equal(String(w.$('sBest').textContent), '12');
  }
  { const { w, ls, server } = await signedIn(H()); server.sets.get(rec(1).id).user_id = OTHER; del(w, rec(1).id); await w.advance(100); // 다른 사람 행(RLS에서 0행)
    assert.match(w.$('toast').textContent, /지우지 못했어요/); same(ls, '다른 사람 행'); }
});

test('올리는 중에는 지우지 않고 잠시 뒤에 하라고 알린다(안 올린 기록·계정 기록 모두)', async () => {
  const { w, ls, server } = await signedIn([rec(1, { owner: UID }), rec(2)], [row(rec(1))]);
  let open; server.gateIf = q => !q.ops.some(o => o[0] === 'update'); server.gate = new Promise(r => { open = r; });
  w.online(); await w.advance(600); assert.ok(server.held >= 1);
  for (const id of [rec(1).id, rec(2).id]) { del(w, id); await w.advance(10); assert.match(w.$('toast').textContent, /올리는 중이에요/); }
  assert.equal(w.confirms.length, 0); assert.deepEqual(ls.json('pu.hist').map(h => h.n), [8, 8]);
  open(); server.gate = null; await w.advance(1000);
});

test('다른 휴대폰에서 지운 기록은 동기화로 이 휴대폰도 지움으로 바꾼다(목록에서 빠지고 최고가 내려간다)', async () => {
  const H = [rec(1, { owner: UID, mode: 'test', n: 12 }), rec(2, { owner: UID, mode: 'test', n: 6 })];
  const { w, ls } = await signedIn(H, [row({ ...H[0], mode: 'train', n: 0 }), row(H[1])]);
  const h = ls.json('pu.hist').find(x => x.id === rec(1).id); assert.deepEqual([h.n, h.mode, h.sxp], [0, 'train', 0]);
  assert.deepEqual(histIds(w), [rec(2).id]); assert.equal(String(w.$('sBest').textContent), '6');
});

test('이 휴대폰은 지웠는데 서버 행이 살아 있으면: 열린 주는 다시 지우고(실패하면 다음 동기화에서 다시), 닫힌 주는 서버 값을 따른다', async () => {
  { const H = [{ ...rec(1, { owner: UID }), n: 0, mode: 'train' }], ls = makeLS({ 'pu.hist': H, 'pu.linked': UID, [AK]: { access_token: 'ok' } });
    const server = makeServer({ ls, session: 'ok', sets: [row(rec(1))] }); server.updateMode = 'net';
    const w = await boot({ ls, server }); await w.advance(1000);
    assert.equal(server.updates.length, 1); assert.equal(server.sets.get(rec(1).id).n, 8, '실패'); assert.equal(ls.json('pu.hist')[0].n, 0, '휴대폰은 지운 채');
    server.updateMode = 'ok'; w.online(); await w.advance(1000);
    assert.equal(server.updates.length, 2); assert.equal(server.sets.get(rec(1).id).n, 0, '다음 동기화에서 다시 지운다'); }
  { const H = [{ ...rec(1, { owner: UID, at: OLD }), n: 0, mode: 'train' }], { ls, server } = await signedIn(H, [row(rec(1, { at: OLD }))]);
    assert.equal(server.updates.length, 0); const h = ls.json('pu.hist')[0]; assert.deepEqual([h.n, h.mode], [8, 'train'], '닫힌 주는 서버 값'); }
});

test('지운 계정 기록은 다른 휴대폰(지우기 전 기록을 가진)이 동기화·저장해도 서버에서 되살아나지 않는다', async () => {
  const H = [rec(1, { owner: UID, mode: 'test', n: 12 })];
  const { w, server } = await signedIn(H); del(w, rec(1).id); await w.advance(100); assert.equal(server.sets.get(rec(1).id).n, 0);
  const ls2 = makeLS({ 'pu.hist': H, 'pu.linked': UID, 'pu.badges': { first: 1 }, [AK]: { access_token: 'ok' } }), s2 = makeServer({ ls: ls2, session: 'ok' }); s2.sets = server.sets;
  const p2 = await boot({ ls: ls2, server: s2 }); await p2.advance(1000); await trainSave(p2, 5); await p2.advance(1000);
  assert.deepEqual([server.sets.get(rec(1).id).n, server.sets.get(rec(1).id).mode], [0, 'train']); assert.equal(server.sets.size, 2);
  assert.equal(ls2.json('pu.hist').find(h => h.id === rec(1).id).n, 0, '그 휴대폰도 지움으로 바뀐다');
});

test('저장 결과의 「방금 기록 지우기」: 지우면 대기 화면으로 돌아가고 뽐내기·PB·축하가 남지 않는다', async () => {
  const ls = makeLS({ 'pu.hist': [rec(30, { mode: 'test', n: 10 })], 'pu.badges': { first: 1 } }), w = await boot({ ls });
  await measure(w, 12); w.tap('stop'); w.tap('done');
  assert.equal(w.api.view, 'done'); assert.ok(w.api.last.pb); assert.ok(w.shown('rErase')); assert.ok(w.shown('cele'), 'PB 축하 창');
  await w.advance(1000); w.tap('rErase'); await w.advance(10);
  assert.match(w.confirms[0], /측정 12개를 지울까요/);
  assert.equal(w.api.view, 'idle'); assert.equal(w.api.last, null); assert.ok(!w.shown('brag')); assert.ok(!w.shown('cele'), '축하 창도 닫는다'); assert.ok(!w.shown('rQuote'));
  assert.equal(w.$('tAch').textContent, '오늘 · 상병 진급', '「오늘 PB」 줄 대신 받은 배지(최근 성취) — 배지는 그대로 둔다'); // 오늘 PB가 있으면 이 줄이 아니라 PB 줄을 그린다 assert.equal(String(w.$('sBest').textContent), '10');
  assert.deepEqual(ls.json('pu.hist').map(h => h.n).sort((a, b) => a - b), [0, 10]); assert.equal(ls.json('pu.draft'), null);
  const w2 = await boot({ ls, clock: w.clk.now + 1000 }); assert.equal(w2.api.view, 'idle', '지운 세트를 초안으로 되살리지 않는다');
});

test('로그아웃 뒤 다시 로그인해도 지운 기록은 보이지 않는다(서버에 0개로 남아 있다)', async () => {
  const H = [rec(1, { owner: UID, mode: 'test', n: 12 }), rec(2, { owner: UID, mode: 'test', n: 6 })];
  const { w, ls, server } = await signedIn(H); del(w, rec(1).id); await w.advance(100);
  w.$('logout').onclick(); await w.advance(100); assert.deepEqual(ls.json('pu.hist'), []);
  server.session = 'ok'; ls.setItem(AK, JSON.stringify({ access_token: 'ok' })); server.emit('SIGNED_IN', SESSION); await w.advance(1500);
  assert.equal(ls.json('pu.hist').length, 2); assert.deepEqual(histIds(w), [rec(2).id]); assert.equal(String(w.$('sBest').textContent), '6');
});

test('첫날 훈련 0개로 입대한 기록은 목록에 안 보이지만 입대 배지는 남고, 기록이 없는 것으로 보아 앱을 열면 측정부터', async () => {
  const ls = makeLS(), w = await boot({ ls });
  w.$('mTrain').onclick(); w.tap('tSave'); await w.advance(1000);
  assert.equal(ls.json('pu.hist').length, 1); assert.ok(ls.json('pu.badges').first, '입대 배지'); assert.deepEqual(w.api.last.got.slice(0, 1), ['first']);
  w.$('again').onclick(); assert.match(w.$('hist').innerHTML, /완료한 기록이 여기에 남아요/);
  const w2 = await boot({ ls, clock: w.clk.now + 1000 }); assert.equal(w2.$('mTest').attrs['aria-pressed'], 'true'); assert.match(w2.$('bCount').textContent, /^1\//);
});

test('옛 sync.js와 섞이면(eraseSet 없음) 계정 기록은 지우지 않고 「다시 열면」으로 알린다 · 판 섞임 가드에 eraseSet이 있다', async () => {
  const oldSync = () => ({ user: null, async init() { return null; }, signIn: async () => {}, signOut: async () => {}, ensureProfile: async () => null, pullProfile: async () => null, mileageBoard: async () => [] });
  const ls = makeLS({ 'pu.hist': [rec(1, { owner: UID })], 'pu.linked': UID, [AK]: { access_token: 'old' } });
  const w = await boot({ ls, sync: oldSync }); del(w, rec(1).id); await w.advance(10);
  assert.equal(w.confirms.length, 0); assert.match(w.$('toast').textContent, /다시 열면/); assert.equal(ls.json('pu.hist')[0].n, 8);
  assert.match(html, /PUSync\.recheck && PUSync\.eraseSet;/);
});

test('복귀 첫 주: 입력 처음 값·「오늘 권장」·「지금 N개」·결과 화면 「근력엔 권장」이 같은 낮춘 숫자(최고 12 → 6)', async () => {
  const ls = makeLS({ 'pu.hist': [rec(1, { mode: 'test', n: 12, at: T0 - 20 * 864e5 })], 'pu.badges': { first: 1 } }), w = await boot({ ls });
  assert.equal(w.api.view, 'idle'); assert.equal(w.api.count, 6); assert.match(w.$('cue').textContent, /오늘 권장 6개/);
  assert.match(w.$('tBoxes').innerHTML, /지금 6개/); assert.match(w.$('tPlan').textContent, /복귀 첫 주 · 훈련 6개 × 3세트/);
  w.tap('tSave'); assert.match(w.$('rNext').textContent, /근력엔 권장 6개/);
  await w.advance(1000); w.$('again').onclick(); assert.equal(w.api.count, 6, '그날 마지막 훈련 개수');
  w.$('mTest').onclick(); assert.match(w.$('tPush').textContent, /이번 주는 몸 풀기다/); w.$('mTrain').onclick();
  const w8 = await boot({ ls, clock: T0 + 7 * 864e5 }); assert.equal(w8.api.count, 10, '8일째는 평소 권장');
});

test('안 올린 줄 알았지만 서버는 받은 기록을 지우면 바로 서버도 지운다 — 주가 닫힌 뒤 되살아나지 않게(검토 P2-1)', async () => {
  const { w, ls, server } = await signedIn([rec(1, { owner: UID })]); await w.advance(5000); // 첫 동기화는 끝났다
  const x = rec(2, { mode: 'test', n: 20 }); // 응답만 끊긴 기록: 서버에는 살아 있고 휴대폰에는 owner가 없다
  ls.setItem('pu.hist', JSON.stringify([x, ...ls.json('pu.hist')])); server.sets.set(x.id, row({ ...x, owner: UID }));
  del(w, x.id); await w.advance(3000);
  assert.equal(server.sets.get(x.id).n, 0, '서버도 0개'); assert.equal(ls.json('pu.hist').find(h => h.id === x.id).n, 0);
});

test('지운 기록만 있는 회원: 동기화해도 훈련 모드와 넣던 개수가 그대로다(검토 P2-2)', async () => {
  const H = [rec(1, { owner: UID, n: 0, mode: 'train' })], { w } = await signedIn(H, [{ ...row(rec(1, { owner: UID })), n: 0, mode: 'train' }]);
  w.$('mTrain').onclick(); for (let i = 0; i < 5; i++) w.$('tPlus1').onclick();
  w.online(); await w.advance(3000);
  assert.equal(w.$('mTrain').attrs['aria-pressed'], 'true'); assert.equal(String(w.$('num').textContent), '5');
});

/* 나의 훈련 계획(2026-12-27): 진짜 plan.js를 넣은 앱. 계획 계산·pu.plan이 깨져도 기록 저장·동기화가 그대로인지, 숫자가 한 곳에서 나오는지 */
const PUPlan = require('../plan.js');
const DAY = 864e5, dk = t => PU.dayKey(t);
// 최고 12개 회원: 지난주 운동 4일(12-15·16·17 훈련 6개, 12-18 측정 12개), 어제(12-22) 훈련 6개를 나눠서 하는 날로 저장 → 오늘(12-23 수)은 힘의 날
const P12 = () => {
  const h = [['2026-12-15', 6, 'train'], ['2026-12-16', 6, 'train'], ['2026-12-17', 6, 'train'], ['2026-12-18', 12, 'test'], ['2026-12-22', 6, 'train']]
    .map(([d, n, mode], i) => ({ id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(i).padStart(12, '0')}`, at: PU.kts(d, 9, 0), n, up: 1.5, down: 1.5, mode }));
  return { 'pu.hist': h, 'pu.plan': { days: { '2026-12-22': 'split' } } };
};
const planOf = ls => PUPlan.load(ls.json('pu.plan'));
const target = el => ({ closest: s => (s === '[data-pain]' && el.pain ? { dataset: { pain: el.pain } } : s === '[data-r]' && el.r != null ? { dataset: { r: String(el.r) } } : null) });

test('계획: 최고 12개 회원의 힘의 날 — 큰 글·처방·「지금 N개」·입력 처음 값·재촉이 모두 todaySuggest의 10개', async () => {
  const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan });
  assert.equal(w.$('tPush').textContent, '오늘은 힘의 날');
  assert.equal(w.$('tPlan').textContent, '10개 × 3세트 · 2개 남기고 멈추기');
  assert.match(w.$('tBoxes').innerHTML, /지금 10개<\/button>/); assert.equal(w.api.count, 10);
  assert.match(w.$('cue').textContent, /^오늘 처방 10개/); assert.match(w.$('tCue').textContent + '', /10개|철봉|생각|편한|첫 칸/);
  assert.doesNotMatch(w.$('tCue').textContent, /\d+개/.test(w.$('tCue').textContent) ? /(?!10)\d+개/ : /$^/);
  assert.ok(w.shown('tPain')); assert.match(w.$('tPain').innerHTML, /data-pain="open"/);
});

test('계획: 5개만 저장하면 「가벼운 세트」, 칸은 5/10으로 차오르고, 다시 시작은 처방 10개로 채우며 그 까닭을 말한다', async () => {
  const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan });
  await trainSave(w, 5);
  assert.equal(ls.json('pu.hist').length, 6); assert.equal(w.api.view, 'done');
  assert.equal(w.$('rPlan').textContent, '가벼운 세트 · 힘이 남았다면 다음은 10개'); assert.ok(w.shown('rRir')); assert.ok(w.shown('rRirQ'));
  const id = w.api.last.id, st = planOf(ls);
  assert.deepEqual(st.tg[id], { t: 10, k: 'power' }); assert.equal(st.days['2026-12-23'], 'power');
  assert.match(w.$('tBoxes').innerHTML, /class="ck part[^"]*" style="--f:50%"[^>]*>.*5\/10<\/span>/); assert.match(w.$('tBoxes').innerHTML, /지금 10개/);
  w.tap('again'); await w.advance(1000); w.$('again').onclick(); // 잠금 뒤 다시 시작
  assert.equal(w.api.count, 10); assert.equal(w.$('cue').textContent, '지난 세트 5개 · 처방 10개로 채웠어요');
});

test('계획: 10개를 채우고 「0개」라고 답하면 다음 처방이 9개로 바뀌고, 결과·칸·입력 처음 값이 같은 9개를 말한다', async () => {
  const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan });
  await trainSave(w, 10);
  assert.equal(w.$('rPlan').textContent, '계획대로 해냈다 · 다음 세트도 10개');
  await w.advance(1000); w.$('rRir').on.click[0].f({ target: target({ r: 0 }) });
  assert.equal(planOf(ls).rir[w.api.last.id], 0);
  assert.equal(w.$('rPlan').textContent, '계획대로 해냈다 · 다음은 9개로'); assert.match(w.$('tBoxes').innerHTML, /지금 9개/); assert.equal(w.$('tPlan').textContent, '9개 × 3세트 · 2개 남기고 멈추기');
  w.$('again').onclick(); assert.equal(w.api.count, 9); assert.equal(w.$('cue').textContent, '처방이 9개로 바뀌었어요 · 지난 세트 10개');
  w.$('rRir').on.click[0].f({ target: target({ r: 0 }) }); // 같은 답을 다시 누르면 지운다
  assert.equal(planOf(ls).rir[w.api.last.id], undefined);
});

test('계획: 7개(처방의 70%)는 「조금 모자람 · 다음도 10개」 · 1세트 뒤 아파요는 「오늘은 여기까지」(완수 아님) → 같은 날 괜찮아요면 카드도 나눠서로', async () => {
  const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan });
  await trainSave(w, 7);
  assert.equal(w.$('rPlan').textContent, '조금 모자람 · 다음도 10개');
  await w.advance(1000); w.docClick({ target: target({ pain: 'open' }) }); assert.ok(w.shown('sPain'));
  w.docClick({ target: target({ pain: 'd1' }) }); assert.equal(w.$('tPush').textContent, '오늘은 쉬는 날');
  assert.equal(w.$('rPlan').textContent, '조금 모자람 · 오늘은 여기까지', '결과 화면도 완수가 아니라 여기까지');
  w.$('again').onclick(); assert.equal(w.api.count, 0, '통증 날 처음 값은 오늘 세트가 있어도 0(검토 2차 P1-A, 승인)'); assert.equal(w.$('cue').textContent, '쉬는 날이에요 · 했으면 개수를 넣어 주세요');
  w.docClick({ target: target({ pain: 'ok' }) });
  assert.equal(planOf(ls).days['2026-12-23'], 'split', '같은 날 괜찮아요: 오늘은 나눠서로');
  assert.equal(w.$('tPush').textContent, '오늘은 나눠서 하는 날'); assert.equal(w.$('tPlan').textContent, '6개 × 5세트 · 하루에 나눠서'); assert.equal(w.api.count, 6);
});

test('계획: 운동 전 「아파요」 → 쉬는 날(부위·기간), 처음 값 0, 그래도 직접 넣어 저장할 수 있고 기록·서버 쪽은 그대로', async () => {
  const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan });
  w.docClick({ target: target({ pain: 'open' }) });
  w.$('painParts').onclick({ target: { closest: () => ({ dataset: { part: 'elbow' } }) } });
  w.docClick({ target: target({ pain: 'd3' }) });
  assert.ok(!w.shown('sPain'));
  assert.equal(w.$('tPush').textContent, '오늘은 쉬는 날'); assert.equal(w.$('tPlan').textContent, '팔꿈치 통증 · 12월 25일까지');
  assert.doesNotMatch(w.$('tBoxes').innerHTML, /next|지금/); assert.match(w.$('tPain').innerHTML, /이제 괜찮아요/);
  assert.equal(w.api.count, 0); assert.equal(w.$('cue').textContent, '쉬는 날이에요 · 했으면 개수를 넣어 주세요');
  assert.deepEqual(planOf(ls).pain, { start: '2026-12-23', until: '2026-12-25', part: 'elbow', ok: null });
  await trainSave(w, 4); assert.equal(ls.json('pu.hist').length, 6); assert.equal(w.api.view, 'done');
  assert.ok(!('plan' in ls.json('pu.hist')[0]) && !JSON.stringify(ls.json('pu.hist')).includes('elbow'), '기록에는 계획 정보가 들어가지 않는다');
});

for (const [why, plan, prep] of [
  ['today()가 던짐', Object.assign({}, PUPlan, { today: () => { throw new Error('boom'); } })],
  ['load()가 던짐', Object.assign({}, PUPlan, { load: () => { throw new Error('boom'); } })],
  ['feedback·card가 던짐', Object.assign({}, PUPlan, { feedback: () => { throw new Error('boom'); }, card: () => { throw new Error('boom'); } })],
  ['저장 직후 계획 기록(prune)이 던짐', Object.assign({}, PUPlan, { prune: () => { throw new Error('boom'); } })],
  ['pu.plan이 깨짐', PUPlan, ls => ls.m.set('pu.plan', '{"days":[1,2],"tg":"x","rir":{"__proto__":0},"pain":{"start":"x"},"goal":"99"')],
  ['pu.plan 쓰기 실패', PUPlan, ls => ls.failKeys.add('pu.plan')]
]) test(`계획 오류(${why})에도 기록은 저장되고 결과 화면이 뜨며 계정에 올라간다`, async () => {
  const ls = makeLS({ ...P12(), 'pu.linked': UID, [AK]: { access_token: 'ok' } }); if (prep) prep(ls);
  const server = makeServer({ ls, session: 'ok' }), w = await boot({ ls, server, plan });
  await w.advance(2000); const before = server.sets.size; assert.equal(before, 1, '이 휴대폰 기록 중 열린 주(어제) 것이 먼저 올라갔다 — 지난주는 마감');
  await trainSave(w, 8);
  assert.equal(ls.json('pu.hist').length, 6); assert.equal(w.api.view, 'done'); assert.equal(w.$('cue').textContent, '오늘 8개 기록했어요');
  await w.advance(3000); assert.equal(server.sets.size, before + 1, '동기화도 그대로');
});

test('계획: plan.js가 없으면 오늘 카드·입력은 예전 그대로(권장 = 최고 − 2), 계획 구역은 숨는다', async () => {
  const ls = makeLS(P12()), w = await boot({ ls });
  assert.equal(w.api.count, 10); assert.match(w.$('cue').textContent, /^오늘 권장 10개/); assert.ok(!w.shown('planWrap'));
  assert.match(html, /<div class="tpain hidden" id="tPain"><\/div>/); assert.match(html, /<p class="note tcue hidden" id="tCue"><\/p>/); assert.match(html, /<div id="planWrap" class="hidden">/); // 처음부터 숨겨 둔다(예전 길은 건드리지 않는다)
  assert.equal(w.$('tCue').textContent, ''); assert.equal(w.$('tPain').innerHTML, '');
  await trainSave(w, 8); assert.ok(!w.shown('rRir')); assert.equal(w.$('rPlan').textContent, ''); assert.match(w.$('rNext').textContent, /근력엔 권장 10개/);
});

test('계획: 로그아웃·기록 모두 지우기 때 pu.plan을 지운다', async () => {
  { const init = P12(); init['pu.plan'] = { ...init['pu.plan'], pain: { start: '2026-12-22', until: '2026-12-24', part: 'elbow' }, rir: { x: 0 }, goal: 20 };
    const ls = makeLS({ ...init, 'pu.linked': UID, [AK]: { access_token: 'ok' } }), w = await boot({ ls, server: makeServer({ ls, session: 'ok' }), plan: PUPlan });
    await w.advance(1000); assert.equal(planOf(ls).goal, 20); w.$('logout').onclick(); await w.advance(100);
    const st = planOf(ls); assert.equal(st.pain, null); assert.deepEqual(st.rir, {}); assert.equal(st.goal, null); assert.deepEqual(st.days, {}); }
  { const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan }); w.$('clear').onclick(); assert.equal(ls.json('pu.plan'), null); }
});

test('계획: 통증이 끝난 다음 날 한 번 묻는다 — 「괜찮아요」면 나눠서 하는 날로, 「아직 아파요」면 3일 더 쉬는 날', async () => {
  const mk = () => { const i = P12(); i['pu.plan'] = { ...i['pu.plan'], pain: { start: '2026-12-20', until: '2026-12-22', part: 'shoulder' } }; return i; };
  { const ls = makeLS(mk()), w = await boot({ ls, plan: PUPlan });
    assert.equal(w.$('tPush').textContent, '오늘은 몸 상태 확인'); assert.equal(w.$('tPlan').textContent, '이제 괜찮은가요?');
    assert.match(w.$('tAux').innerHTML, /data-pain="fine"[^]*data-pain="more"/); assert.ok(w.shown('tAux')); assert.ok(!w.shown('tPain'));
    w.docClick({ target: target({ pain: 'fine' }) });
    assert.equal(w.$('tPush').textContent, '오늘은 나눠서 하는 날'); assert.equal(w.$('tPlan').textContent, '6개 × 5세트 · 하루에 나눠서'); assert.equal(w.api.count, 6);
    assert.equal(planOf(ls).pain.ok, '2026-12-23'); }
  { const ls = makeLS(mk()), w = await boot({ ls, plan: PUPlan });
    w.docClick({ target: target({ pain: 'more' }) });
    assert.equal(w.$('tPush').textContent, '오늘은 쉬는 날'); assert.equal(w.$('tPlan').textContent, '어깨 통증 · 12월 25일까지'); assert.equal(planOf(ls).pain.start, '2026-12-20'); }
});

test('계획: 측정을 저장한 결과에도 「아파요」가 있고(몇 개 더 질문·한 줄 평가는 처방이 있던 훈련 세트만)', async () => {
  const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan });
  await measure(w, 11); w.$('stop').onclick(); w.tap('done');
  assert.equal(w.api.view, 'done'); assert.equal(ls.json('pu.hist').length, 6);
  assert.ok(w.shown('rRir')); assert.ok(!w.shown('rRirQ')); assert.ok(!w.shown('rPlan'));
  assert.equal(planOf(ls).days['2026-12-23'], 'power', '첫 세트가 측정이어도 그날의 종류를 고정한다'); assert.deepEqual(planOf(ls).tg, {});
});

/* 2026-12-27 독립 검토 P1·P2 — 화면에서 */
// 지난주(12-14~20) 2일만 운동한 회원: 월요일(12-21) 첫 열기에 이번 주 바꿀 것(횟수부터: −1)이 입력칸보다 먼저 정해져야 한다
const FEW = () => ({ 'pu.hist': [['2026-12-14', 12, 'test'], ['2026-12-17', 10, 'train']].map(([d, n, mode], i) => ({ id: `dddddddd-dddd-4ddd-8ddd-${String(i).padStart(12, '0')}`, at: PU.kts(d, 9, 0), n, up: 1.5, down: 1.5, mode })) });
const MON = Date.parse('2026-12-21T10:00:00+09:00'), num = s => Number((String(s).match(/(\d+)개 ×/) || [])[1]);
const bt = w => w.$('tBoxes').innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); // 칸 글(4·5칸 날은 「지금」과 개수가 두 줄)

test('P1-1a 월요일 첫 열기: 주간 결정(횟수부터 −1)이 먼저 — 큰 숫자(입력)와 처방이 같은 5개(나눠서 6 − 1)로 저장된다', async () => {
  const ls = makeLS(FEW()), w = await boot({ ls, plan: PUPlan, clock: MON });
  assert.equal(planOf(ls).review.action, 'freq'); assert.equal(w.$('tPlan').textContent, '5개 × 5세트 · 하루에 나눠서');
  assert.equal(w.api.count, 5); assert.match(bt(w), /지금 5개/);
  w.tap('tSave'); assert.equal(ls.json('pu.hist')[0].n, 5);
});

test('P1-1b 켜 둔 채 날이 바뀌면: 개수를 만지지 않았으면 새 처방으로, 만졌으면 그대로 두고 알린다', async () => {
  const SUN = Date.parse('2026-12-20T21:00:00+09:00');
  { const ls = makeLS(FEW()), w = await boot({ ls, plan: PUPlan, clock: SUN });
    const before = w.api.count; w.suspend(12 * 3600e3); w.visible(); await w.advance(100);
    assert.equal(w.api.count, num(w.$('tPlan').textContent), `일요일 ${before} → 월요일 처방`); assert.match(bt(w), new RegExp(`지금 ${w.api.count}개`)); }
  { const ls = makeLS(FEW()), w = await boot({ ls, plan: PUPlan, clock: SUN });
    w.$('tPlus1').onclick(); const mine = w.api.count; w.suspend(12 * 3600e3); w.visible(); await w.advance(100);
    assert.equal(w.api.count, mine, '만진 개수는 그대로'); assert.match(w.$('cue').textContent, /처방이 \d+개로 바뀌었어요 · 넣은 \d+개는 그대로예요/); }
});

test('P1-3 통증·부상 휴가 동안: 돌아보기에 바꿀 것이 없고 「나」 카드에 이번 주 할 일·바꿀 것이 없다 · 지난주 쉬었으면 횟수부터가 아니다', async () => {
  const st = FEW(); st['pu.plan'] = { pain: { start: '2026-12-19', until: '2026-12-22', part: 'elbow' }, reports: ['2026-12-19'] };
  const ls = makeLS(st), w = await boot({ ls, plan: PUPlan, clock: MON });
  assert.equal(w.$('tPush').textContent, '오늘은 쉬는 날');
  assert.doesNotMatch(w.$('wReview').innerHTML, /바꿀 것/); assert.doesNotMatch(w.$('planBox').innerHTML, /이번 주|바꿀 것|하루 더/);
  assert.notEqual(planOf(ls).review.action, 'freq', '지난주에 통증으로 쉰 날이 있었다');
  const sk = FEW(), ls2 = makeLS({ ...sk, 'pu.sick': [{ start: '2026-12-21', end: null }] }), w2 = await boot({ ls: ls2, plan: PUPlan, clock: MON });
  assert.equal(w2.$('tPush').textContent, '오늘은 쉬는 날'); assert.doesNotMatch(w2.$('planBox').innerHTML, /이번 주|바꿀 것/);
});

test('P1-5 이번 주 5일을 채운 6일째: 「오늘은 쉬는 날 · 이번 주 5일을 채웠어요」, 입력 0, 저장은 된다', async () => {
  const h = [['2026-12-21', 12, 'test']].concat(['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'].map(d => [d, 9, 'train']))
    .map(([d, n, mode], i) => ({ id: `eeeeeeee-eeee-4eee-8eee-${String(i).padStart(12, '0')}`, at: PU.kts(d, 9, 0), n, up: 1.5, down: 1.5, mode }));
  const ls = makeLS({ 'pu.hist': h }), w = await boot({ ls, plan: PUPlan, clock: Date.parse('2026-12-26T10:00:00+09:00') });
  assert.equal(w.$('tPush').textContent, '오늘은 쉬는 날'); assert.equal(w.$('tPlan').textContent, '이번 주 5일을 채웠어요'); assert.equal(w.api.count, 0);
  const st5 = { 'pu.hist': [{ id: 'abababab-abab-4bab-8bab-000000000001', at: PU.kts('2026-12-14', 9, 0), n: 12, up: 1.5, down: 1.5, mode: 'test' }].concat(['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'].map((d, i) => ({ id: `abababab-abab-4bab-8bab-00000000001${i}`, at: PU.kts(d, 9, 0), n: 7, up: 1.5, down: 1.5, mode: 'train' }))) };
  const w5 = await boot({ ls: makeLS(st5), plan: PUPlan });
  assert.equal(w5.$('tPlan').textContent, '5일 이어서 운동했어요 · 하루 쉬어요'); assert.doesNotMatch(w5.$('tBoxes').innerHTML, /class="ck next"/, '쉬는 날 칸은 숨 쉬지 않는다'); assert.equal(w5.api.count, 0);
  await trainSave(w, 6); assert.equal(ls.json('pu.hist').length, 6);
});

test('P2 처방보다 많이 하면 다음 숫자는 처방(「12개만 더」가 아니다) · 결과 화면에서는 돌아보기를 숨긴다', async () => {
  const ls = makeLS({ ...FEW(), 'pu.plan': { days: { '2026-12-20': 'split' } } }), w = await boot({ ls, plan: PUPlan, clock: Date.parse('2026-12-21T10:00:00+09:00') });
  const t = w.api.count; assert.ok(w.shown('wReview'));
  await trainSave(w, t + 3);
  assert.ok(!w.shown('wReview'), '결과 화면에서는 숨긴다');
  w.$('again').onclick(); assert.equal(w.api.count, t); assert.doesNotMatch(w.$('tCue').textContent, new RegExp(`${t + 3}개`));
  assert.match(bt(w), new RegExp(`지금 ${t}개`));
});

test('P2 나눠서 하는 날은 칸 5개(4·5번째는 덤), 아파요는 세트 수 줄 오른쪽', async () => {
  const ls = makeLS({ ...P12(), 'pu.plan': { days: { '2026-12-22': 'slow' } } }), w = await boot({ ls, plan: PUPlan });
  assert.equal(w.$('tPlan').textContent, '6개 × 5세트 · 하루에 나눠서');
  assert.equal((w.$('tBoxes').innerHTML.match(/class="ck[ "]/g) || []).length, 5); assert.equal(w.$('tBoxes').className, 'cks n5');
  assert.equal((w.$('tBoxes').innerHTML.match(/ extra/g) || []).length, 2); assert.match(w.$('tBoxes').innerHTML, />덤<\/button>/);
  assert.match(w.$('tCount').textContent, /경험치는 하루 3세트까지/);
  for (let i = 0; i < 4; i++) { await trainSave(w, 6); w.$('again').onclick(); }
  assert.equal((w.$('tBoxes').innerHTML.match(/class="ck on/g) || []).length, 4, '4번째 세트(경험치 한도 밖)도 칸에 찬다');
  assert.match(html, /<div class="tfoot"><p class="note" id="tCount"><\/p><div class="tpain hidden" id="tPain"><\/div><\/div>/);
});

test('P2 0개 회원이 첫 1개 도전에서 0개로 끝내면 그날을 적고, 다시 5초 3일을 채워야 권한다', async () => {
  const z = { 'pu.hist': [{ id: 'ffffffff-ffff-4fff-8fff-000000000001', at: PU.kts('2026-12-15', 9, 0), n: 0, up: 1.5, down: 1.5, mode: 'test' }], 'pu.plan': { aux: { '2026-12-20': { neg: 5 }, '2026-12-21': { neg: 5 }, '2026-12-22': { neg: 5 } } } };
  const ls = makeLS(z), w = await boot({ ls, plan: PUPlan });
  assert.equal(w.$('tPush').textContent, '오늘은 첫 1개에 도전하는 날');
  w.$('mTest').onclick(); w.tap('start'); await w.advance(11000); w.$('stop').onclick(); w.tap('done');
  assert.equal(planOf(ls).zeroTry, '2026-12-23'); assert.equal(ls.json('pu.hist').length, 1, '0개 측정은 저장하지 않는다');
  w.$('mTrain').onclick(); assert.equal(w.$('tPush').textContent, '오늘은 첫 1개 준비');
});

// 여러 날 화면 모의: 날마다 큰 글·처방 줄·입력칸·「지금 N개」·결과 문구의 숫자가 같은지 자동으로 견준다(시계를 하루씩 넘기며 화면 복귀)
test('화면 모의 3주: 늘 5개만 · 지난주 2일 회원의 월요일 · 매일 · 측정이 내려간 회원 — 처방 숫자가 어디서나 같다', async () => {
  const kinds = { 늘5개만: { does: () => 5, init: P12(), days: [1, 2, 4, 5] }, 지난주2일: { does: t => t, init: FEW(), days: [1, 3, 5] }, 매일: { does: t => t, init: P12(), days: [0, 1, 2, 3, 4, 5, 6] },
    측정내려감: { does: t => t, init: P12(), days: [1, 3, 5], measure: 9 } };
  for (const [name, m] of Object.entries(kinds)) {
    const ls = makeLS(m.init), start = Date.parse('2026-12-21T09:00:00+09:00'), w = await boot({ ls, plan: PUPlan, clock: start });
    let completeWithoutHits = 0, rests = 0;
    for (let i = 0; i < 21; i++) {
      if (i) { w.suspend(864e5 - (w.clk.now - (start + (i - 1) * 864e5))); w.visible(); await w.advance(50); }
      const dow = new Date(w.clk.now + 9 * 36e5).getUTCDay(), rx = w.$('tPlan').textContent, n = num(rx);
      if (/쉬는 날/.test(w.$('tPush').textContent)) rests++;
      if (n) { assert.equal(w.api.count, n, `${name} ${i}일 입력칸 ${w.api.count} ≠ 처방 ${rx}`); assert.match(bt(w), new RegExp(`지금 ${n}개`), `${name} ${i}일 칸`); }
      if (!m.days.includes(dow) || !n) continue;
      if (m.measure && i === 8) { await measure(w, m.measure); w.$('stop').onclick(); w.tap('done'); w.$('mTrain').onclick(); continue; }
      const sets = Number((rx.match(/× (\d+)세트/) || [])[1]) || 3;
      for (let k = 0; k < sets; k++) {
        const t = w.api.count; if (!t) break;
        await trainSave(w, m.does(t));
        const fb = w.$('rPlan').textContent, next = (fb.match(/(\d+)개(?!.*\d+개)/) || [])[1];
        w.$('again').onclick();
        if (next) assert.equal(Number(next), w.api.count, `${name} ${i}일 결과 「${fb}」 ≠ 입력 ${w.api.count}`);
        const n2 = num(w.$('tPlan').textContent); if (n2) assert.equal(w.api.count, n2, `${name} ${i}일 저장 뒤 입력 ≠ 처방`);
      }
      if (/완수/.test(w.$('tPush').textContent) && m.does(10) === 5) completeWithoutHits++;
    }
    if (name === '늘5개만') assert.equal(completeWithoutHits, 0, '5개만 한 날을 완수라고 하지 않는다');
    if (name === '매일') assert.ok(rests >= 2, `매일 하는 회원에게 쉬는 날 ${rests}`);
    if (name === '측정내려감') assert.ok(num(w.$('tPlan').textContent) <= 8 || !num(w.$('tPlan').textContent), '측정 9 뒤 처방은 8 이하');
  }
});

/* 검토 2차(2026-12-27) — 화면 */
test('3차 같은 자리 두 번 누르기: 창·카드를 바꾼 누르기 뒤 0.9초는 그 자리(40px 안)의 아래 단추만 막고, 다른 자리 누르기는 통과한다 · 새 회원도 0개 기록·첫 배지가 생기지 않는다', async () => {
  const at = (o, xy) => Object.assign(o, { clientX: xy[0], clientY: xy[1] }), P1 = [120, 520], FAR = [300, 140];
  for (const k of ['d3', 'd1', 'close']) {
    const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan }), n0 = ls.json('pu.hist').length;
    w.docClick(at({ target: target({ pain: 'open' }) }, [40, 60])); await w.advance(600);
    if (k === 'close') w.docClick(at({ target: { closest: s => (s === '[data-close]' ? {} : null) } }, P1)); else w.docClick(at({ target: target({ pain: k }) }, P1));
    assert.equal(w.tap('tSave', P1), false, `${k} 뒤 같은 자리 저장 막힘`); assert.equal(w.tap('tPro', [P1[0] + 30, P1[1] + 20]), false, `${k} 뒤 30px 옆 단백질 막힘`); assert.equal(ls.json('pu.hist').length, n0);
    assert.equal(w.tap('tPlus1', FAR), true, `${k} 뒤 다른 자리 누르기는 통과`);
    await w.advance(1000); assert.equal(w.tap('tPlus1', P1), true, '0.9초 뒤에는 같은 자리도 된다');
  }
  { const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan }); w.docClick(at({ target: target({ pain: 'open' }) }, [40, 60])); await w.advance(600); w.docClick(at({ target: target({ pain: 'd1' }) }, P1)); await w.advance(1000);
    w.docClick(at({ target: target({ pain: 'ok' }) }, P1)); assert.equal(w.tap('tSave', P1), false, '괜찮아요 뒤 같은 자리'); }
  { const ls = makeLS({ ...FEW() }), w = await boot({ ls, plan: PUPlan, clock: MON }); w.$('wReview').onclick(at({ target: { closest: () => ({ dataset: { rv: 'close' } }) } }, P1));
    assert.equal(w.tap('tSave', P1), false, '돌아보기 닫기 뒤 같은 자리'); assert.equal(w.tap('tPlus1', FAR), true); }
  { const ls = makeLS({}), w = await boot({ ls, plan: PUPlan }); w.$('mTrain').onclick();
    w.docClick(at({ target: target({ pain: 'open' }) }, P1)); await w.advance(600); w.docClick(at({ target: target({ pain: 'd3' }) }, P1)); w.tap('tSave', P1);
    assert.deepEqual(ls.json('pu.hist') || [], [], '새 회원 0개 훈련 기록이 생기지 않는다'); assert.ok(!(ls.json('pu.badges') || {}).first, '첫 배지도 없다'); }
  { const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan }), n0 = ls.json('pu.hist').length; // 저장 뒤 잠금은 예전 그대로(자리를 보지 않는다)
    await w.advance(1000); w.tap('tSave', P1); assert.equal(w.tap('tSave', FAR), false, '저장 직후 다른 자리도 막힘'); assert.equal(ls.json('pu.hist').length, n0 + 1); }
});

test('3차 아파요를 빠르게 두 번: 창이 열린 직후 0.5초는 같은 자리 누르기를 막아 「오늘만 쉬기」가 눌리지 않는다', async () => {
  const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan }), xy = { clientX: 300, clientY: 600 };
  w.docClick({ target: target({ pain: 'open' }), ...xy });
  w.$('sPain').on.click.forEach(({ f }) => { const ev = { ...xy, target: {}, stopPropagation() { this.stopped = true; }, preventDefault() {} }; f(ev); if (!ev.stopped) w.docClick({ target: target({ pain: 'd1' }), ...xy }); });
  assert.equal(planOf(ls).pain, null, '같은 자리 두 번째 누르기는 막혔다');
  await w.advance(600); w.docClick({ target: target({ pain: 'd1' }), ...xy }); assert.ok(planOf(ls).pain, '0.5초 뒤에는 누를 수 있다');
});

test('2차 P2 동기화로 측정이 들어와 처방이 바뀌면 입력칸도 다시 정한다(만지지 않았을 때)', async () => {
  const init = P12(), own = init['pu.hist'].map(h => ({ ...h, owner: UID }));
  const extra = { id: 'cdcdcdcd-cdcd-4dcd-8dcd-000000000001', at: PU.kts('2026-12-22', 18, 0), n: 9, up: 1.5, down: 1.5, mode: 'test' };
  const ls = makeLS({ ...init, 'pu.hist': own, 'pu.linked': UID, [AK]: { access_token: 'ok' } });
  const server = makeServer({ ls, session: 'ok', sets: [...own, extra].map(row) }); let release; server.gate = new Promise(r => { release = r; }); // 받아 오기를 붙잡아 둔다
  const w = await boot({ ls, server, plan: PUPlan }); await w.advance(1000);
  const before = w.api.count; release(); await w.advance(3000);
  assert.equal(ls.json('pu.hist').length, 6, '측정이 들어왔다');
  assert.equal(before, 10); assert.equal(w.api.count, num(w.$('tPlan').textContent)); assert.equal(w.api.count, 5, '어제 측정 9 → 오늘은 천천히 5(힘의 날 아님)');
});

test('2차 P2 만진 개수는 아파요 → 괜찮아요를 거쳐도 되살린다', async () => {
  const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan });
  w.$('tReset').onclick(); for (let i = 0; i < 8; i++) w.$('tPlus1').onclick();
  w.docClick({ target: target({ pain: 'open' }) }); w.docClick({ target: target({ pain: 'd1' }) }); assert.equal(w.api.count, 0);
  await w.advance(1000); w.docClick({ target: target({ pain: 'ok' }) });
  assert.equal(w.api.count, 8); assert.match(w.$('cue').textContent, /넣어 둔 8개/);
});

test('3차 P1 많이 낮아진 측정: 처방은 낮은 값대로, 카드와 나 탭에 작은 글 하나 — 나 탭 「지금 실력」은 처방의 근거와 같다', async () => {
  const init = P12(); init['pu.hist'].push({ id: 'efefefef-efef-4fef-8fef-000000000001', at: PU.kts('2026-12-21', 9, 0), n: 5, up: 1.5, down: 1.5, mode: 'test' });
  init['pu.plan'].days = { '2026-12-21': 'power', '2026-12-22': 'split' };
  const ls = makeLS(init), w = await boot({ ls, plan: PUPlan });
  assert.match(w.$('planBox').innerHTML, /지금 실력 <b>5<\/b>개 · 12월 21일 측정 그날 최고/); assert.match(w.$('planBox').innerHTML, /지난 측정보다 많이 낮아요 · 가볍게 쟀다면 다시 재 주세요/);
  assert.equal(num(w.$('tPlan').textContent), 4, '힘의 날 R 5 → 4'); assert.equal(w.$('tCue').textContent, '지난 측정보다 많이 낮아요 · 가볍게 쟀다면 다시 재 주세요');
});

test('2차 화면: 통증·부상으로 쉬는 날 보급·다음 목표 줄을 숨기는 코드, 아파요 줄바꿈 금지, 4·5칸의 「지금」은 두 줄', () => {
  assert.match(html, /const hush = !!pl && \(pl\.mode === 'pain' \|\| \(!!rest && rest\.kind === 'sick'\)\);/);
  assert.match(html, /\.tpain button\{white-space:nowrap\}/);
  assert.match(html, /extra \? `<span>지금<\/span><span>\$\{n\}개<\/span>`/);
});

test('2차 P1-C 쉬는 날(5일 연속 다음 날)에 한 세트를 하면 나눠서 처방 대비로 평가하고 질문을 붙인다', async () => {
  const st5 = { 'pu.hist': [{ id: 'acacacac-acac-4cac-8cac-000000000001', at: PU.kts('2026-12-14', 9, 0), n: 12, up: 1.5, down: 1.5, mode: 'test' }].concat(['2026-12-18', '2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'].map((d, i) => ({ id: `acacacac-acac-4cac-8cac-00000000001${i}`, at: PU.kts(d, 9, 0), n: 7, up: 1.5, down: 1.5, mode: 'train' }))) };
  const ls = makeLS(st5), w = await boot({ ls, plan: PUPlan });
  assert.equal(w.$('tPush').textContent, '오늘은 쉬는 날');
  await trainSave(w, 6);
  assert.equal(w.$('rPlan').textContent, '계획대로 해냈다 · 오늘은 쉬는 날이에요'); assert.ok(w.shown('rRirQ'));
  assert.deepEqual(planOf(ls).tg[w.api.last.id], { t: 6, k: 'split' });
});

test('2차 P1-A 아파요 창 자체도 잠금 중에는 누르기를 받지 않는다(브라우저 두 번 누르기 확인 48회와 함께)', () => {
  assert.match(html, /\$\('sPain'\)\.addEventListener\('click', e => \{ if \(Date\.now\(\) < holdUntil \|\| spotHit\(e\)\) \{ e\.stopPropagation\(\); e\.preventDefault\(\); \} \}, true\);/);
});

test('3차 P2-5 되살릴 개수는 저장하면 지우고, 날이 바뀌어도 지운다 — 이미 저장한 8개가 다시 나오지 않는다', async () => {
  { const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan });
    w.$('tReset').onclick(); for (let i = 0; i < 8; i++) w.$('tPlus1').onclick();
    w.docClick({ target: target({ pain: 'open' }) }); await w.advance(600); w.docClick({ target: target({ pain: 'd3' }) }); await w.advance(1000);
    await trainSave(w, 8); w.$('again').onclick(); await w.advance(1000);
    w.docClick({ target: target({ pain: 'ok' }) }); assert.notEqual(w.$('cue').textContent, '넣어 둔 8개를 되살렸어요'); assert.equal(w.api.count, num(w.$('tPlan').textContent)); }
  { const ls = makeLS(P12()), w = await boot({ ls, plan: PUPlan });
    w.$('tReset').onclick(); for (let i = 0; i < 8; i++) w.$('tPlus1').onclick();
    w.docClick({ target: target({ pain: 'open' }) }); await w.advance(600); w.docClick({ target: target({ pain: 'd1' }) });
    w.suspend(864e5); w.visible(); await w.advance(1000);
    if (w.$('tAux').innerHTML.includes('fine')) w.docClick({ target: target({ pain: 'fine' }) });
    assert.notEqual(w.api.count, 8, '다음 날에는 되살리지 않는다'); }
});

test('3차 P2-10 주 5일을 채운 뒤 나눠서 처방을 보이는 날에는 세트 칸도 보인다', async () => {
  const h = [['2026-12-14', 12, 'test']].concat(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'].map(d => [d, 9, 'train']))
    .map(([d, n, mode], i) => ({ id: `edededed-eded-4ded-8ded-${String(i).padStart(12, '0')}`, at: PU.kts(d, 9, 0), n, up: 1.5, down: 1.5, mode }));
  const ls = makeLS({ 'pu.hist': h }), w = await boot({ ls, plan: PUPlan, clock: Date.parse('2026-12-20T10:00:00+09:00') });
  assert.equal(w.$('tPlan').textContent, '6개 × 5세트 · 하루에 나눠서'); assert.match(w.$('tCue').textContent, /오늘 경험치는 0이에요/);
  assert.ok(!w.$('tBoxes').classList.contains('hidden'), '칸이 보인다'); assert.equal((w.$('tBoxes').innerHTML.match(/class="ck[ "]/g) || []).length, 5);
});
/* 4차 검토 — 화면 */
const R4 = (d, n, mode, h = 9, i = 0) => ({ id: `f4f4f4f4-f4f4-4f4f-8f4f-${String(d.replace(/-/g, '')) + String(h).padStart(2, '0') + String(i).padStart(2, '0')}`, at: PU.kts(d, h, 0), n, up: 1.5, down: 1.5, mode });
test('4차 1 12개 회원이 오늘 7개를 재면 카드·칸·입력칸·나 탭이 모두 오늘 7개에 맞는다(상한 6)', async () => {
  const init = P12(); init['pu.hist'].push(R4('2026-12-23', 7, 'test')); init['pu.plan'].days['2026-12-23'] = 'power'; init['pu.cfg2'] = { mode: 'train' };
  const ls = makeLS(init), w = await boot({ ls, plan: PUPlan });
  const c = num(w.$('tPlan').textContent); assert.ok(c >= 1 && c <= 6, w.$('tPlan').textContent);
  assert.equal(String(w.$('num').textContent), String(c), '입력칸');
  assert.match(w.$('tBoxes').innerHTML.replace(/<[^>]+>/g, ' '), new RegExp(`지금\\s+${c}개`), '칸');
  assert.match(w.$('planBox').innerHTML, /지금 실력 <b>7<\/b>개 · 12월 23일 측정 그날 최고/); assert.match(w.$('planBox').innerHTML, new RegExp(`${c}개 × 3세트`), '나 탭 오늘 처방');
});

test('4차 3 복귀 첫 주 「몸 풀기 완수」는 처방 개수를 채운 세트로만 — 6개 처방에 5개 × 3은 완수가 아니다', async () => {
  const back = () => ({ 'pu.hist': [R4('2026-12-01', 12, 'test')], 'pu.cfg2': { mode: 'train' } });
  { const ls = makeLS(back()), w = await boot({ ls, plan: PUPlan });
    assert.equal(w.$('tPush').textContent, '오늘은 몸 푸는 날'); assert.match(w.$('tPlan').textContent, /^6개 × 3세트/);
    for (let i = 0; i < 3; i++) { await trainSave(w, 5); await w.advance(1500); }
    assert.equal(ls.json('pu.hist').length, 4); assert.equal(w.$('tPush').textContent, '몸 풀기 · 3세트 했다'); assert.match(w.$('tCue').textContent, /처방대로는 0세트/); }
  { const ls = makeLS(back()), w = await boot({ ls, plan: PUPlan });
    for (let i = 0; i < 3; i++) { await trainSave(w, 6); await w.advance(1500); }
    assert.equal(w.$('tPush').textContent, '몸 풀기 완수'); }
});

test('4차 4 매일 회원의 측정하는 날: 측정을 저장한 뒤에도 카드가 「측정 1세트 + N개 × 2세트」 그대로, 「하루 쉬면 힘의 날이 돌아와요」도 그날 유지', async () => {
  const h = [R4('2026-12-01', 12, 'test')]; for (let i = 0; i < 13; i++) h.push(R4(PUPlan.kadd('2026-12-29', i), 6, 'train')); // 12월 29일부터 매일(복귀 첫 주는 1월 4일에 끝남), 측정은 41일 전
  const init = { 'pu.hist': h, 'pu.plan': { days: { '2027-01-10': 'split' }, review: { week: '2027-01-11', action: 'keep', closed: true } }, 'pu.cfg2': { mode: 'train' } };
  const w0 = await boot({ ls: makeLS(init), plan: PUPlan, clock: Date.parse('2027-01-11T12:00:00+09:00') });
  assert.equal(w0.$('tPush').textContent, '오늘은 측정하는 날'); const rx = w0.$('tPlan').textContent; assert.match(rx, /^측정 1세트 \+ \d+개 × 2세트$/);
  const after = JSON.parse(JSON.stringify(init)); after['pu.hist'].push(R4('2027-01-11', 12, 'test')); after['pu.plan'].days['2027-01-11'] = 'split';
  const w = await boot({ ls: makeLS(after), plan: PUPlan, clock: Date.parse('2027-01-11T12:00:00+09:00') });
  assert.equal(w.$('tPush').textContent, '오늘은 측정하는 날'); assert.equal(w.$('tPlan').textContent, rx, '측정 뒤에도 같은 구성'); assert.match(w.$('tCue').textContent, /하루 쉬면 힘의 날이 돌아와요/);
});
