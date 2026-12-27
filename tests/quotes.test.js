const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const Q = require('../quotes.js');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const N = Q.QUOTES.length;

test('명언 목록: 30개 이상, id·문장은 겹치지 않고 출처가 있다', () => {
  assert.ok(N >= 30);
  assert.equal(new Set(Q.QUOTES.map(q => q.id)).size, N); assert.equal(new Set(Q.QUOTES.map(q => q.text)).size, N);
  for (const q of Q.QUOTES) { assert.ok(q.text && q.by, q.id); assert.ok(q.text.length <= 75, q.id); assert.match(q.id, /^[a-z0-9-]+$/); }
});
test('처음에는 앱 격언, 한 바퀴 도는 동안 겹치지 않고, 바퀴가 바뀌어도 잇달아 같은 것이 나오지 않는다', () => {
  for (const rnd of [() => 0, () => 0.999999, Math.random]) {
    let seen = [], prev = null;
    for (let lap = 0; lap < 3; lap++) {
      const got = [];
      for (let i = 0; i < N; i++) { const r = Q.nextQuote(seen, rnd); if (!lap && !i) assert.equal(r.quote.id, 'own-order'); assert.notEqual(r.quote.id, prev); prev = r.quote.id; got.push(prev); seen = r.seen; }
      assert.equal(new Set(got).size, N);
    }
  }
});
test('새로 더한 명언은 다음에 나오고, 지운 id·깨진 저장값은 버린다', () => {
  const all = Q.QUOTES.map(q => q.id), added = all[5];
  assert.equal(Q.nextQuote(all.filter(x => x !== added)).quote.id, added);
  assert.deepEqual(Q.nextQuote(['gone', all[1], all[1]], () => 0).seen, [all[1], all[0]]);
  for (const bad of [null, undefined, {}, 'x', 3, [null, 1, {}]]) assert.equal(Q.nextQuote(bad).quote.id, 'own-order');
});
test('화면: 기록할 때만 새로 뽑고, 기록 저장이 먼저이며, 본 것을 적고, 명언·격언을 실제로 그린다', () => {
  const i = html.indexOf('function finish(mode)'), fin = html.slice(i, i + 6000), at = s => { const k = fin.indexOf(s); assert.ok(k >= 0, s); return k; };
  assert.equal([...html.matchAll(/PUQuotes\.nextQuote\(/g)].length, 1);
  assert.ok(at("store.set('pu.hist', hist)") < at("try { nq = window.PUQuotes && PUQuotes.nextQuote(store.get('pu.quotes', []))"));
  assert.ok(at("store.set('pu.quotes', nq.seen)") < at("showResult(); show('done')")); at('last.quote = nq.quote'); at('window.scrollTo(0, 0)');
  assert.ok(!/rec\.quote|quote:/.test(fin)); // 기록(서버로 가는 것)에는 넣지 않는다
  assert.match(html, /\$\('rQuoteT'\)\.textContent = last\.quote\.text; \$\('rQuoteBy'\)\.textContent = last\.quote\.by/);
  assert.match(html, /\$\('rQuote'\)\.classList\.toggle\('hidden', !\(v === 'done' && last && last\.quote\)\)/);
  assert.ok(html.indexOf('id="rQuote"') < html.indexOf('id="today"')); assert.match(html, /id="rQuote" role="status"/); // 저장하면 맨 위에서 보이고 읽어 준다
  assert.match(html, /\$\('motto'\)\.textContent = window\.PUQuotes \? PUQuotes\.MOTTO/); assert.equal(Q.MOTTO, '꾸준히 → 바른 자세 → 개수 → 무게');
  assert.match(html, /quotes\.js\?v=' \+ PU_BUILD/);
});
test('화면: 훈련이 왼쪽이고 앱을 열면 훈련(기록이 없는 첫날만 측정)', () => {
  assert.ok(html.indexOf('id="mTrain"') < html.indexOf('id="mTest"')); assert.match(html, /mode: 'train', chal: false \};/); assert.match(html, /const homeMode = \(\) => \{ if \(view === 'idle'\) setMode\(liveSets\(hist\)\.length \? 'train' : 'test'\); \};/); assert.match(html, /drawHist\(\); homeMode\(\); \/\/ 앱을 열면/);
});
test('재촉 한 줄: 칸 수에 따라 바뀌고, 같은 날 같은 칸에서는 그대로, 다 채우면·밤에는 재촉하지 않는다', () => {
  const P = o => Q.pushLine({ sets: 0, slots: 3, n: 10, day: '2027-01-11', hour: 12, ...o });
  assert.deepEqual([0, 1, 2, 3, 4].map(sets => P({ sets }).kind), ['start', 'mid', 'last', 'done', 'done']);
  assert.deepEqual([22, 23, 0, 4, 5].map(hour => P({ hour }).kind), ['start', 'night', 'night', 'night', 'start']); assert.equal(P({ sets: 3, hour: 23 }).kind, 'done');
  assert.equal(P().text, P().text); assert.ok(new Set(Array.from({ length: 20 }, (_, i) => P({ day: '2027-01-' + (10 + i) }).text)).size > 2);
  for (const k of Object.keys(Q.PUSH)) for (const s of Q.PUSH[k]) assert.ok(s.length <= 26, s);
  for (let i = 0; i < 20; i++) assert.doesNotMatch(P({ day: 'd' + i, n: 0 }).text, /[{}]| 0개/);
});
test('화면: 단백질 기록은 이 휴대폰에만 — sync.js·game.js는 모른다', () => {
  for (const f of ['sync.js', 'game.js']) assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), /pu\.pro|pu\.quotes/);
});
test('저장 직후 연달아 누르기·빈칸 누르기가 기록과 개수를 망치지 않는다(검토 2026-12-26 P1)', () => {
  const src = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return html.slice(i, j); };
  // 저장 잠금: 진짜 코드를 가짜 화면에서 실행한다
  let clock = 1000; const on = {}, $ = () => ({ addEventListener: (k, f, cap) => { assert.equal(cap, true); on[k] = f; } });
  const api = new Function('$', 'Date', src('let holdUntil = 0;', 'function finish(mode)') + '; return { hold: () => { holdUntil = Date.now() + HOLD_MS; } };')($, { now: () => clock });
  const tap = () => { let stopped = false; on.click({ stopPropagation: () => { stopped = true; }, preventDefault() {} }); return stopped; };
  assert.equal(tap(), false); api.hold(); clock += 100; assert.equal(tap(), true); clock += 700; assert.equal(tap(), true); clock += 200; assert.equal(tap(), false);
  assert.match(html, /function finish\(mode\) \{\r?\n\s*holdUntil = Date\.now\(\) \+ HOLD_MS;/); // 저장보다 먼저 잠근다
  let rep = 0; on.keydown({ repeat: true, key: 'Enter', preventDefault: () => rep++ }); on.keydown({ repeat: false, key: 'Enter', preventDefault: () => rep++ }); assert.equal(rep, 1);
  // 빈칸 누르기: 이미 훈련 대기 화면이면 넣던 개수를 그대로 둔다
  const run = (mode, view, kind, measured = false, back = null) => { const calls = [], els = {}, get = id => els[id] || (els[id] = { scrollIntoView() {}, focus() { calls.push('focus:' + id); } });
    new Function('$', 'PU', 'hist', 'ropts', 'cfg', 'view', 'setMode', 'matchMedia', 'measuredToday', 'suggestToday', src("$('tBoxes').onclick", '\nfunction drawToday'))(get, { todayPlan: () => ({ kind }) }, [], () => ({}), { mode }, view, m => calls.push('mode:' + m), () => ({ matches: true }), () => measured, () => ({ sg: 6, back }));
    els.tBoxes.onclick({ target: { closest: () => ({}) } }); return calls; };
  assert.deepEqual(run('train', 'idle', 'train'), ['focus:tSave']); assert.deepEqual(run('test', 'idle', 'train'), ['focus:start']); assert.deepEqual(run('test', 'idle', 'train', true), ['mode:train', 'focus:tSave']); // 측정 모드면 측정으로, 오늘 이미 쟀으면 훈련으로
  assert.deepEqual(run('train', 'done', 'train'), ['mode:train', 'focus:tSave']); assert.deepEqual(run('train', 'idle', 'first'), ['mode:test', 'focus:start']);
  assert.deepEqual(run('test', 'idle', 'test', false, '2027-01-11'), ['mode:train', 'focus:tSave']); // 복귀 첫 주는 측정 모드여도 훈련으로(시작 단추로 재는 것은 막지 않는다)
});
