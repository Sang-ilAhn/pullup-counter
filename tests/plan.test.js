// 나의 훈련 계획(plan.js) — 순수 함수 시험. 설계: docs/superpowers/specs/2026-12-27-training-plan-design.md
// 2026-12-27 독립 검토 반영: 완수 = 처방을 채운 세트, 쉬는 날, 처방 상한(마지막 측정 − 1), adj는 힘의 날에만, 예상 단조
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../plan.js');
const PU = require('../game.js');
const { simulate } = require('./plan-sim.js');

const at = (d, h = 12) => Date.parse(`${d}T${String(h).padStart(2, '0')}:00:00+09:00`);
let seq = 0;
const S = (d, n, mode = 'test', o = {}) => Object.assign({ id: 'p' + String(++seq).padStart(5, '0'), at: at(d, o.h || 12), n, up: 1.5, down: 1.5, mode }, o);
const T = (d, n, o) => S(d, n, 'train', o);
const today = (hist, d, state = {}, o = {}) => P.today(Object.assign({ hist, now: at(d, o.h || 13), state }, o));
// 측정(사흘 전) + 어제 훈련(그 종류를 저장한 날) → 오늘의 종류. 그저께는 쉬어 연속 운동 규칙에 걸리지 않는다
const withKind = (R, kind, d = '2027-01-13') => {
  const y = P.kadd(d, -1), prev = { power: 'split', slow: 'power', split: 'slow' }[kind];
  return { hist: [S(P.kadd(d, -3), R), T(y, Math.max(1, R - 2))], state: { days: { [y]: prev } }, d };
};
const tag = (w, x, t, k) => { w.state.tg = Object.assign({}, w.state.tg, { [x.id]: { t, k } }); return x; };
const ans = (w, x, r) => { w.state.rir = Object.assign({}, w.state.rir, { [x.id]: r }); return x; };

test('병 박자는 game.js 병 신분과 같다', () => {
  assert.equal(P.ENL.up, PU.STATUSES[0].up); assert.equal(P.ENL.down, PU.STATUSES[0].down); assert.equal(PU.STATUSES[0].hold, 0);
  assert.equal(P.ENL.ncoDown, PU.STATUSES[1].down);
});

test('처방 표: R 1·2·3·5·6·12·14·15·25에서 종류별 개수·세트, 늘 1개 이상 R − 1 이하(R 1이면 1), 나눠서는 R의 50%를 넘지 않는다', () => {
  const want = { 1: [1, 1, 1], 2: [1, 1, 1], 3: [2, 2, 1], 5: [4, 3, 2], 6: [4, 4, 3], 12: [10, 7, 6], 14: [12, 8, 7], 15: [12, 9, 7], 25: [22, 15, 12] };
  for (const [R, [p, s, sp]] of Object.entries(want).map(([k, v]) => [Number(k), v])) {
    for (const [kind, c, sets] of [['power', p, 3], ['slow', s, 3], ['split', sp, 5]]) {
      const w = withKind(R, kind), x = today(w.hist, w.d, w.state);
      assert.equal(x.mode, 'plan', `R${R} ${kind}`); assert.equal(x.kind, kind, `R${R} ${kind}`);
      assert.equal(x.count, c, `R${R} ${kind}`); assert.equal(x.sets, sets);
      assert.ok(x.count >= 1 && x.count <= Math.max(1, R - 1), `R${R} ${kind} 상한`);
      if (kind === 'split') assert.ok(x.count <= Math.max(1, R / 2), `R${R} 나눠서 50%`);
    }
  }
  assert.equal(P.rxOf('slow', 2).how, '5초에 버티며 내려오기'); assert.equal(P.rxOf('slow', 4).how, '3초에 내려오기'); assert.equal(P.rxOf('slow', 12).how, '3~4초에 내려오기');
  assert.equal(P.rxOf('power', 12).how, '2개 남기고 멈추기'); assert.equal(P.rxOf('split', 12).how, '하루에 나눠서');
});

test('실력·상한 = 마지막 측정일의 그날 최고(병 박자끼리): 12·9·7을 잰 날은 12, 내려간 측정은 처방도 내린다, 부사관 박자 8은 쓰지 않는다', () => {
  const st = { days: { '2027-01-18': 'split' } };
  assert.equal(today([S('2027-01-18', 12, 'test', { h: 9 }), S('2027-01-18', 9, 'test', { h: 10 }), S('2027-01-18', 7, 'test', { h: 11 })], '2027-01-20', st).R, 12, '그날 최고');
  const x = today([S('2027-01-10', 12), T('2027-01-12', 10), S('2027-01-18', 9)], '2027-01-20', st);
  assert.equal(x.R, 9); assert.equal(x.count, 7, '힘의 날 9 − 2 = 7(28일 최고 12가 아니라)');
  const n = today([S('2027-01-04', 15), S('2027-01-18', 8, 'test', { down: 3 })], '2027-01-20', st);
  assert.equal(n.R, 15, '부사관 박자 측정은 실력·상한에 쓰지 않는다'); assert.equal(n.count, 12);
  assert.equal(today([S('2027-01-04', 15), S('2027-01-18', 12, 'test', { down: 3 })], '2027-01-20', st).R, 15, '70% 이상인 부사관 박자 12도 쓰지 않는다(가벼운 측정 규칙과 따로)');
  const w = withKind(12, 'power', '2027-01-25'); w.hist = [S('2027-01-10', 12), S('2027-01-20', 1), S('2027-01-22', 1), T('2027-01-24', 1)];
  assert.equal(today(w.hist, w.d, w.state).count, 1, '마지막 측정(이어서 두 번)이 1이면 1');
});

test('3차 P1 R은 언제나 마지막 측정일의 그날 최고 — 건너뛰지 않는다. 앞 측정일보다 30% 넘게 낮으면 처방은 낮은 값대로, 알림 하나만', () => {
  // 40일 쉬고 돌아와 7개: 복귀 주가 끝난 뒤 처방은 7 기준(힘의 날 5), 「많이 낮아요」
  const rest = [S('2026-11-07', 12), T('2026-11-08', 10), S('2026-12-19', 7), ...['2026-12-21', '2026-12-22', '2026-12-24'].map(d => T(d, 6))];
  const r = today(rest, '2026-12-29', { days: { '2026-12-24': 'split' } }); assert.equal(r.R, 7); assert.equal(r.count, 5); assert.equal(r.dg.dropped, true);
  assert.equal(P.card(r, { push: 'p' }).cue, P.DROPPED);
  // 쉬지 않고 12 → 8: 처방은 8 기준, 30% 넘게 낮다(8 < 8.4)
  const n = today([S('2027-01-10', 12), T('2027-01-12', 10), S('2027-01-18', 8)], '2027-01-20', { days: { '2027-01-18': 'split' } });
  assert.equal(n.R, 8); assert.equal(n.count, 6); assert.equal(n.dg.dropped, true);
  assert.equal(today([S('2027-01-10', 12), S('2027-01-18', 9)], '2027-01-20', { days: { '2027-01-18': 'split' } }).dg.dropped, false, '9는 30% 안');
  // 실수로 5개: 처방은 5 기준(4), 알림. 다시 12를 재면 돌아온다
  const m = [S('2027-01-10', 12), T('2027-01-19', 6), S('2027-01-15', 5)], st = { days: { '2027-01-19': 'split' } };
  assert.equal(today(m, '2027-01-20', st).count, 4); assert.equal(today(m, '2027-01-20', st).dg.dropped, true);
  assert.equal(today([...m, S('2027-01-17', 12)], '2027-01-20', st).R, 12);
});

test('조절값: 새 측정이 직전 실력보다 낮으면 0으로 되돌리지 않는다 · 같거나 높으면 처음부터', () => {
  const w = withKind(12, 'power', '2027-01-27'); w.hist = [S('2027-01-10', 12)];
  for (const [d, n] of [['2027-01-12', 10], ['2027-01-13', 10]]) ans(w, tag(w, w.hist[w.hist.length] = T(d, n), 10, 'power'), 0);
  w.hist.push(S('2027-01-20', 11), T('2027-01-26', 6)); // 11 < 12: 내려간 측정
  assert.equal(today(w.hist, w.d, w.state).adj, -2);
  w.hist.push(S('2027-01-24', 12));
  assert.equal(today(w.hist, w.d, w.state).adj, 0, '직전 실력과 같은 측정은 처음부터');
});

test('조절값은 힘의 날에만: 「0개」면 다음 힘의 세트부터 −1, 천천히·나눠서는 R 비율 그대로 · −3에서도 「3개 이상」 두 번이면 1씩 회복', () => {
  const w = withKind(12, 'slow'); ans(w, tag(w, w.hist[w.hist.length] = T(w.d, 7, { h: 9 }), 7, 'slow'), 0);
  const s = today(w.hist, w.d, w.state); assert.equal(s.count, 6, '천천히: 오늘 「0개」면 그날 남은 세트만 −1'); assert.equal(s.adj, 0);
  assert.equal(today(w.hist, P.kadd(w.d, 2), w.state).count >= 1, true);
  const v = withKind(12, 'power', '2027-01-30'); v.hist = [S('2027-01-10', 12)];
  ['2027-01-12', '2027-01-14', '2027-01-16', '2027-01-18'].forEach(d => ans(v, tag(v, v.hist[v.hist.length] = T(d, 9), 10, 'power'), 0));
  ans(v, v.hist[v.hist.length] = T('2027-01-28', 6), 1); v.hist.push(T('2027-01-29', 6)); assert.equal(today(v.hist, v.d, v.state).adj, -3, '−3에서 멈춘다'); assert.equal(today(v.hist, v.d, v.state).count, 8, '바닥: 실력의 65% 올림(7.8 → 8)이 −3(7)보다 높다');
  ['2027-01-20', '2027-01-22'].forEach(d => ans(v, tag(v, v.hist[v.hist.length] = T(d, 7), 7, 'power'), 3));
  assert.equal(today(v.hist, v.d, v.state).adj, -2, '−3에서도 회복');
  const g = withKind(12, 'power', '2027-01-20'); g.hist[0] = S('2027-01-10', 12);
  ['2027-01-14', '2027-01-14'].forEach((d, i) => ans(g, tag(g, g.hist[g.hist.length] = T(d, 10 + i, { h: 9 + i }), 10, 'power'), 3));
  assert.equal(P.adjOf(P.clean(g.hist, '2027-01-14'), P.load(g.state), '2027-01-14', at('2027-01-10')), 0, '오늘 생긴 +1은 내일부터');
  assert.equal(today(g.hist, g.d, g.state).count, 11, '+1, 최대 R − 1');
});

test('R 0(0개 측정)은 첫 1개 준비 — 5초 3일이면 첫 1개에 도전, 도전에 실패하면 그 뒤 5초를 다시 3일', () => {
  const h = [S('2027-01-04', 0)];
  const x = today(h, '2027-01-05'); assert.equal(x.mode, 'zero'); assert.equal(x.count, 0);
  assert.deepEqual(P.card(x), { big: '오늘은 첫 1개 준비', rx: '매달리기 10~20초 × 3 · 버티며 내려오기 3번 × 3', cue: '내려오기 3초부터, 쉬우면 5초 · 5초 성공 0/3일' });
  const st = { aux: { '2027-01-05': { neg: 5 }, '2027-01-06': { neg: 3 }, '2027-01-07': { neg: 5 }, '2027-01-08': { neg: 5 } } };
  assert.equal(today(h, '2027-01-08', st).mode, 'zeroReady');
  const fail = { ...st, zeroTry: '2027-01-08' };
  assert.equal(today(h, '2027-01-09', fail).mode, 'zero', '도전 실패 뒤에는 다시 센다'); assert.equal(today(h, '2027-01-09', fail).aux5, 0);
  const again = { ...fail, aux: { ...fail.aux, '2027-01-09': { neg: 5 }, '2027-01-10': { neg: 5 }, '2027-01-11': { neg: 5 } } };
  assert.equal(today(h, '2027-01-11', again).mode, 'zeroReady');
  assert.equal(today([...h, T('2027-01-06', 1)], '2027-01-08').mode, 'zeroReady', '훈련으로 1개를 했으면 잴 때다');
  assert.deepEqual(P.load({ zeroTry: 'x' }).zeroTry, null);
});

test('기록 없음 = first, 측정 없이 훈련만 있어도 first', () => {
  assert.equal(today([], '2027-01-05').mode, 'first'); assert.equal(today(null, '2027-01-05').mode, 'first');
  assert.equal(today([T('2027-01-04', 8)], '2027-01-05').mode, 'first');
  assert.equal(P.card(today([], '2027-01-05')).big, '오늘은 측정하는 날');
});

test('오래된 측정: 28일 안에 없으면 마지막 측정을 R로 쓰고 stale, 힘의 날에 측정을 권한다', () => {
  const h = [S('2026-11-01', 12), S('2026-12-01', 9)], dg = P.diagnose(h, at('2027-01-05'), {});
  assert.equal(dg.R, 9); assert.equal(dg.stale, true); assert.equal(dg.staleDay, '2026-12-01');
  assert.equal(P.diagnose(h, at('2026-12-28'), {}).stale, false);
  assert.equal(P.diagnose([S('2026-12-01', 12), S('2026-12-20', 9)], at('2026-12-28'), {}).R, 9, '마지막 측정일의 그날 최고(28일 최고가 아니라)');
  const w = withKind(12, 'power', '2027-01-20'); w.hist[0] = S('2026-12-01', 12);
  const m = today(w.hist, w.d, w.state); assert.equal(m.mode, 'measure'); assert.equal(m.why, 'old'); assert.equal(m.count, 10);
  assert.equal(P.card(m).big, '오늘은 측정하는 날'); assert.equal(P.card(m).rx, '측정 1세트 + 10개 × 2세트');
});

test('측정 권유: 28일째에 권하고 27일째에는 아니다 · 힘의 날에 R 이상 두 번이면 「이제 잴 때다」 · 「다시 재기」 주는 이번 주에 이미 쟀으면 끝', () => {
  for (const [gap, mode] of [[27, 'plan'], [28, 'measure']]) {
    const d = '2027-02-01', w = withKind(12, 'power', d); w.hist = [S(P.kadd(d, -gap), 12), T(P.kadd(d, -1), 6)];
    assert.equal(today(w.hist, w.d, w.state).mode, mode, String(gap));
  }
  const w = withKind(12, 'power', '2027-01-15'); w.hist = [S('2027-01-08', 12), T('2027-01-14', 6)];
  [['2027-01-10', 12], ['2027-01-12', 13]].forEach(([d, n]) => tag(w, w.hist[w.hist.length] = T(d, n, { h: 18 }), 10, 'power'));
  const x = today(w.hist, w.d, w.state); assert.equal(x.mode, 'measure'); assert.equal(x.why, 'over');
  const r = withKind(12, 'power', '2027-01-15'), wk = '2027-01-11', st = { ...r.state, review: { week: wk, action: 'retest' } }; r.hist[0] = S('2027-01-07', 12); // 지난주 측정
  assert.equal(today(r.hist, r.d, st).mode, 'measure');
  const done = withKind(12, 'power', '2027-01-15'); done.hist = [S('2027-01-11', 12), T('2027-01-14', 6)];
  assert.equal(today(done.hist, done.d, { ...done.state, review: { week: wk, action: 'retest' } }).mode, 'plan', '이번 주에 이미 쟀다');
});

test('추세: 같은 박자(병 박자)끼리, 간격 20일은 unknown, 21일이면 up/flat/down · 70일 밖은 보지 않는다', () => {
  const d = '2027-02-20';
  assert.equal(P.diagnose([S('2027-01-20', 10), S('2027-02-09', 12)], at(d), {}).trend, 'unknown', '20일');
  const up = P.diagnose([S('2027-01-19', 10), S('2027-02-09', 12)], at(d), {}); assert.equal(up.trend, 'up'); assert.equal(up.trendDiff, 2);
  assert.equal(P.diagnose([S('2027-01-19', 12), S('2027-02-09', 12)], at(d), {}).trend, 'flat');
  assert.equal(P.diagnose([S('2027-01-19', 13), S('2027-02-09', 12)], at(d), {}).trend, 'down');
  assert.equal(P.diagnose([S('2026-12-01', 10), S('2027-02-09', 12)], at(d), {}).trend, 'unknown', '70일 밖');
  assert.equal(P.diagnose([S('2027-01-19', 12), S('2027-02-09', 6, 'test', { down: 3 })], at(d), {}).trend, 'unknown', '부사관 박자 측정과 견주지 않는다');
  assert.equal(P.diagnose([S('2027-01-19', 12), S('2027-02-09', 12, 'test', { challenge: true, down: 2 })], at(d), {}).trend, 'unknown', '도전은 빼고');
});

test('정체 = 그대로이거나 줄었고 그 사이 주 평균 운동일 3일 이상 — 운동을 덜 했으면 정체가 아니다', () => {
  const m = [S('2027-01-04', 12), S('2027-01-25', 12)], d = '2027-01-27';
  const days = k => { const out = []; for (let i = 1; i <= 21; i++) if (i % 7 < k) out.push(T(P.kadd('2027-01-04', i), 8)); return out; };
  assert.equal(P.diagnose([...m, ...days(3)], at(d), {}).plateau, true);
  assert.equal(P.diagnose([...m, ...days(2)], at(d), {}).plateau, false);
  assert.equal(P.diagnose([S('2027-01-04', 13), S('2027-01-25', 12), ...days(3)], at(d), {}).plateau, true, '줄어도 정체로 본다');
});

test('지침: 처방이 있던 날은 처방 대비로만(처방대로 줄어든 개수는 지친 것이 아니다), 처방 없던 날끼리만 중앙값과 견준다 · 하루 쉬었으면 아니다', () => {
  const base = [S('2027-01-01', 12), ...['2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'].map(d => T(d, 10))];
  const tired = [...base, T('2027-01-07', 7), T('2027-01-08', 7)];
  const x = today(tired, '2027-01-09'); assert.equal(x.mode, 'tired'); assert.equal(x.kind, 'split'); assert.equal(x.count, 6); assert.equal(x.sets, 5);
  assert.deepEqual(P.card(x), { big: '오늘은 쉬어 가는 날', rx: '쉬기 권함 · 한다면 6개 × 5세트 나눠서', cue: '최근 이틀 처방보다 적었어요' });
  assert.notEqual(today(tired, '2027-01-10').mode, 'tired', '하루 쉬었다');
  // 처방대로 천천히 7·나눠서 6을 한 사람(처방 이전 10개와 섞으면 지친 것으로 잘못 읽었다 — 검토 falsetired)
  const a = T('2027-01-07', 7), b = T('2027-01-08', 6), st = { tg: { [a.id]: { t: 7, k: 'slow' }, [b.id]: { t: 6, k: 'split' } } };
  assert.equal(today([...base, a, b], '2027-01-09', st).mode === 'tired', false);
  const pre = ['2027-01-02', '2027-01-03', '2027-01-04'].map(d => T(d, 10)), stp = { tg: Object.fromEntries(pre.map(x => [x.id, { t: 10, k: 'power' }])) };
  const c = T('2027-01-07', 5), e = T('2027-01-08', 4); stp.tg[c.id] = { t: 7, k: 'slow' }; stp.tg[e.id] = { t: 6, k: 'split' };
  assert.equal(P.diagnose([S('2027-01-01', 12), ...pre, c, e], at('2027-01-09'), stp).tired, 'drop', '평소(처방대로 1.0)보다 80% 미만이 이틀');
  const usual = ['2027-01-02', '2027-01-03', '2027-01-04'].map(d => T(d, 5)), stu = { tg: Object.fromEntries(usual.map(x => [x.id, { t: 10, k: 'power' }])) };
  const c2 = T('2027-01-07', 5), e2 = T('2027-01-08', 5); stu.tg[c2.id] = { t: 10, k: 'power' }; stu.tg[e2.id] = { t: 10, k: 'power' };
  assert.equal(P.diagnose([S('2027-01-01', 12), ...usual, c2, e2], at('2027-01-09'), stu).tired, null, '늘 5개인 사람은 그것이 평소라 지친 것이 아니다');
  const r = [...base, ...[6, 7, 8, 9].map(h => T('2027-01-08', 10, { h }))], st3 = { rir: {} };
  r.slice(-3).forEach(x => { st3.rir[x.id] = 0; }); assert.equal(P.diagnose(r, at('2027-01-09'), st3).tired, 'rir');
});

test('종류 돌리기: 힘 → 천천히 → 나눠서, 측정한 날은 힘, 그날 저장한 종류는 그날 안에서 그대로 · 최대 측정 다음 날은 힘의 날이 아니다', () => {
  let h = [S('2027-01-04', 12)], st = {};
  const seen = [];
  for (const d of ['2027-01-06', '2027-01-08', '2027-01-10', '2027-01-12', '2027-01-14', '2027-01-16']) {
    const x = today(h, d, st); seen.push(x.kind);
    st = P.load(st); st.days[d] = x.kind; h = h.concat(T(d, x.count));
    assert.equal(today(h, d, st, { h: 22 }).kind, x.kind, '저장 뒤에도 그날은 그대로');
  }
  assert.deepEqual(seen, ['slow', 'split', 'power', 'slow', 'split', 'power']);
  const y = withKind(12, 'slow'), before = today(y.hist, y.d, y.state), after = today([...y.hist, S(y.d, 15, 'test', { h: 9 })], y.d, y.state);
  assert.equal(after.kind, before.kind); assert.equal(after.count, before.count, '오늘 측정해도 오늘 처방은 그대로');
  const m = { hist: [S('2027-01-10', 12), T('2027-01-12', 6)], state: { days: { '2027-01-12': 'slow' } } }; // 나눠서 다음이지만
  m.hist.push(S('2027-01-12', 12, 'test', { h: 18 })); m.state.days['2027-01-12'] = 'split';
  assert.equal(today(m.hist, '2027-01-13', m.state).kind, 'slow', '어제 최대 측정 → 힘의 날 금지');
});

test('쉬는 날: 4일 연속 운동한 다음 날은 힘의 날 대신 나눠서, 5일 연속 다음 날은 쉬는 날 · 주 5일을 채웠으면 쉬는 날', () => {
  const run = n => { const h = [S('2027-01-02', 12)]; for (let i = 0; i < n; i++) h.push(T(P.kadd('2027-01-11', -n + i), 6)); return h; };
  const st4 = { days: { '2027-01-10': 'split' } };
  assert.equal(today(run(4), '2027-01-11', st4).kind, 'split', '4일 연속 뒤 힘 → 나눠서'); assert.equal(today(run(3), '2027-01-11', st4).kind, 'power');
  const r5 = today(run(5), '2027-01-11'); assert.equal(r5.mode, 'restday'); assert.equal(r5.count, 0);
  assert.deepEqual(P.card(r5), { big: '오늘은 쉬는 날', rx: '5일 이어서 운동했어요 · 하루 쉬어요', cue: '쉬는 날에 근육이 자라요 · 하고 싶으면 저장은 돼요' });
  const wf = today(run(2), '2027-01-11', {}, { weekFull: true }); assert.equal(wf.mode, 'weekfull'); assert.equal(wf.count, 0);
  assert.deepEqual(P.card(wf), { big: '오늘은 쉬는 날', rx: '이번 주 5일을 채웠어요', cue: '하고 싶으면 저장은 돼요 · 오늘 경험치는 0이에요' });
});

test('완수는 처방을 채운 세트로 센다: 10개 처방에 5개 × 3이면 「힘의 날 · 3세트 했다」, 「0개」로 낮춘 처방을 채운 것은 완수', () => {
  const w = withKind(12, 'power');
  [9, 10, 11].forEach(h => tag(w, w.hist[w.hist.length] = T(w.d, 5, { h }), 10, 'power'));
  const x = today(w.hist, w.d, w.state); assert.equal(x.done, 3); assert.equal(x.hits, 0);
  assert.deepEqual(P.card(x), { big: '힘의 날 · 3세트 했다', rx: '10개 × 3세트 · 2개 남기고 멈추기', cue: '처방대로는 0세트 · 다음 세트는 10개를 채워 봐요(세트를 줄여도 돼요)' });
  assert.doesNotMatch(Object.values(P.card(x)).join(), /완수/);
  const v = withKind(12, 'power'); const a = ans(v, tag(v, v.hist[v.hist.length] = T(v.d, 10, { h: 9 }), 10, 'power'), 0);
  [10, 11].forEach(h => tag(v, v.hist[v.hist.length] = T(v.d, 9, { h }), 9, 'power')); // 0개 답 뒤 처방 9를 채움
  const y = today(v.hist, v.d, v.state); assert.equal(y.hits, 3); assert.equal(P.card(y).big, '힘의 날 완수'); assert.equal(P.card(y).cue, '내일은 천천히의 날이에요'); assert.ok(a);
  const z = withKind(12, 'power'); [9, 10].forEach(h => tag(z, z.hist[z.hist.length] = T(z.d, 10, { h }), 10, 'power')); tag(z, z.hist[z.hist.length] = T(z.d, 7, { h: 11 }), 10, 'power');
  assert.equal(P.card(today(z.hist, z.d, z.state)).cue, '처방대로는 2세트 · 남았으면 10개 한 세트 더');
});

test('되먹임 한 줄: 숫자는 늘 다음 처방, 세트를 다 했어도 처방대로 몇 세트인지 사실대로, 아파요를 누른 날은 「오늘은 여기까지」', () => {
  assert.equal(P.feedback({ n: 10, t: 10, next: 10, more: true }).text, '계획대로 해냈다 · 다음 세트도 10개');
  assert.equal(P.feedback({ n: 10, t: 10, next: 9, more: true }).text, '계획대로 해냈다 · 다음은 9개로');
  assert.equal(P.feedback({ n: 7, t: 10, next: 10, more: true }).text, '조금 모자람 · 다음도 10개');
  assert.equal(P.feedback({ n: 5, t: 10, next: 10, more: true }).text, '가벼운 세트 · 힘이 남았다면 다음은 10개');
  assert.equal(P.feedback({ n: 12, t: 10, next: 10, more: false, hits: 3, sets: 3 }).text, '계획대로 해냈다 · 오늘 처방 완수');
  assert.equal(P.feedback({ n: 5, t: 10, next: 10, more: false, hits: 0, sets: 3 }).text, '가벼운 세트 · 처방대로 0/3세트 · 남았으면 10개 한 세트 더');
  assert.equal(P.feedback({ n: 10, t: 10, next: 0, more: false, hits: 1, sets: 3, stop: true }).text, '계획대로 해냈다 · 오늘은 여기까지');
  const all = [0, 3, 5, 7, 10, 13].flatMap(n => [true, false].map(more => P.feedback({ n, t: 10, next: 9, more }).text));
  for (const s of all) assert.doesNotMatch(s, /실패|못했|부족하|약하|참아|①|②|③/);
});

test('우선순위: 통증 > 쉬는 날 > 주 5일 > 연속 5일 > 통증 뒤 질문 > 복귀 > 지침 > 측정 권유 > 평소', () => {
  const w = withKind(12, 'power', '2027-01-20'); w.hist[0] = S('2026-12-01', 12);
  assert.equal(today(w.hist, w.d, w.state).mode, 'measure');
  const pain = { ...w.state, pain: { start: w.d, until: w.d, part: 'elbow' } };
  assert.equal(today(w.hist, w.d, pain, { rest: true, back: true, weekFull: true }).mode, 'pain');
  assert.equal(today(w.hist, w.d, w.state, { rest: true, back: true, weekFull: true }).mode, 'rest');
  assert.equal(today(w.hist, w.d, w.state, { back: true, weekFull: true }).mode, 'weekfull');
  const ask = { ...w.state, pain: { start: '2027-01-15', until: '2027-01-17' } };
  assert.equal(today(w.hist, w.d, ask, { back: true }).mode, 'ask');
  assert.equal(today(w.hist, w.d, w.state, { back: true }).mode, 'back'); assert.equal(today(w.hist, w.d, w.state, { back: true }).count, 0);
  assert.deepEqual(P.card(today(w.hist, w.d, w.state), { night: true, nightText: '오늘은 여기까지. 잘 자야 강해진다.' }), { big: '오늘은 여기까지. 잘 자야 강해진다.', rx: '', cue: '' });
  assert.equal(P.card(today(w.hist, w.d, pain), { night: true }).big, '오늘은 쉬는 날', '통증이 밤보다 먼저');
});

test('통증: 신고·부위·끝난 다음 날 질문·연장·괜찮아요 뒤 첫 운동일은 나눠서 · 같은 날 괜찮아요면 오늘도 나눠서 · 답 없이 끝나도 첫날은 나눠서', () => {
  const d = '2027-01-20';
  let st = P.reportPain({}, d, 'elbow', 3);
  assert.deepEqual(st.pain, { start: d, until: '2027-01-22', part: 'elbow', ok: null }); assert.deepEqual(st.reports, [d]);
  assert.deepEqual(P.reportPain(st, d, '', 1).reports, [d], '같은 날 두 번 신고해도 한 번');
  const w = withKind(12, 'power', d), x = today(w.hist, d, { ...w.state, pain: st.pain });
  assert.equal(x.mode, 'pain'); assert.equal(x.count, 0);
  assert.deepEqual(P.card(x), { big: '오늘은 쉬는 날', rx: '팔꿈치 통증 · 1월 22일까지', cue: '나아지면 아래 「이제 괜찮아요」를 눌러 주세요' });
  assert.equal(P.painNow(st, '2027-01-23').ask, true); assert.equal(P.painNow(st, '2027-01-31').ask, false, '일주일이 지나면 묻지 않는다');
  const more = P.painMore(st, '2027-01-23'); assert.equal(more.pain.until, '2027-01-25'); assert.equal(more.pain.start, d);
  const h = [S('2027-01-16', 12), T('2027-01-18', 10)], days = { '2027-01-18': 'split' };
  assert.equal(today(h, '2027-01-23', { days, pain: P.painOk(st, '2027-01-23').pain }).kind, 'split', '괜찮아요 뒤 첫 운동일');
  assert.equal(today(h, '2027-01-23', { days }).kind, 'power', '통증이 없었다면 힘의 날');
  assert.equal(today(h, '2027-02-02', { days, pain: st.pain }).kind, 'split', '답 없이 7일이 지나도 첫날은 나눠서');
  const q = today(h, '2027-01-23', { days, pain: st.pain }); assert.equal(q.mode, 'ask'); assert.equal(q.kind, 'split'); assert.equal(q.count, 6);
  // 같은 날: 힘의 날 1세트 → 아파요 → 괜찮아요 → 오늘은 나눠서, 다음 운동일은 그다음(힘)
  const sd = { days: { ...days, [d]: 'power' } }, one = [...h, T(d, 10, { h: 9 })];
  const same = P.painOk(P.reportPain(sd, d, '', 1), d);
  assert.equal(same.days[d], 'split'); assert.equal(today(one, d, same).kind, 'split');
  assert.equal(today(one, '2027-01-22', same).kind, 'slow', '같은 날 괜찮아요 뒤 다음 운동일은 힘이 아니라 천천히');
  assert.equal(P.card(today(one, d, same)).big, '오늘은 나눠서 하는 날', '같은 날 괜찮아요: 카드도 바로 나눠서');
  const full = [...one, ...[10, 11, 12, 13].map(h => T(d, 6, { h }))], stf = { ...same, tg: Object.fromEntries(full.slice(-4).map(x => [x.id, { t: 6, k: 'split' }])) };
  assert.notEqual(P.card(today(full, d, stf)).big, '오늘은 여기까지', '같은 날 괜찮아요 뒤에는 「오늘은 여기까지」를 말하지 않는다');
  const stay = P.reportPain(sd, d, '', 1), sf = { ...stay, pain: { ...stay.pain, until: d }, tg: stf.tg };
  assert.equal(P.card(today(full, P.kadd(d, 0), { ...sf, pain: null, reports: [d] })).big, '오늘은 여기까지', '아파요를 누르고 괜찮아요를 안 한 날은 다 채워도 완수 아님');
  assert.equal(P.painNow({ pain: { start: d, until: '2027-12-31' } }, d).active, false, '오늘 + 30일보다 먼 끝날은 버린다');
  assert.equal(today(w.hist, d, { ...w.state, pain: { start: '0001-01-01', until: '9999-12-31' } }).mode !== 'pain', true);
});

test('통증: 28일 안에 세 번째 신고(날짜로 센다)이거나 이어서 14일을 넘기면 진료를 권한다', () => {
  let st = P.reportPain({}, '2027-01-01', '', 1); st = P.reportPain(st, '2027-01-10', '', 1); st = P.reportPain(st, '2027-01-10', '', 1);
  assert.equal(P.painNow(st, '2027-01-10').doctor, false, '같은 날 두 번은 한 번');
  st = P.reportPain(st, '2027-01-20', 'shoulder', 3); assert.equal(P.painNow(st, '2027-01-20').doctor, true);
  let long = P.reportPain({}, '2027-01-01', 'elbow', 3);
  for (let d = '2027-01-04'; d <= '2027-01-13'; d = P.kadd(d, 3)) long = P.painMore(long, d);
  long = P.painMore(long, '2027-01-14');
  assert.equal(P.painNow(long, '2027-01-14').doctor, false, '14일째는 아직'); assert.equal(P.painNow(long, '2027-01-15').doctor, true, '이어서 14일 넘김');
});

test('예상: R 1~30에서 시작 실력이 높을수록 예상이 낮아지는 역전이 없고(본인 속도가 있어도), 달마다 늘어난 실력의 구간 속도로 다시 센다', () => {
  assert.deepEqual(P.forecast(12, null).rows, [{ m: 1, lo: 12, hi: 14 }, { m: 3, lo: 12, hi: 15 }, { m: 6, lo: 12, hi: 16 }]);
  for (const s of [null, 0.3, 1, 2, 5, 0, -1]) for (let R = 1; R < 30; R++) {
    const f = P.forecast(R, s), g = P.forecast(R + 1, s);
    for (let i = 0; i < 3; i++) {
      assert.ok(g.rows[i].lo >= f.rows[i].lo && g.rows[i].hi >= f.rows[i].hi, `역전 R${R} s${s}`);
      assert.ok(f.rows[i].lo >= R && f.rows[i].lo <= f.rows[i].hi);
      if (i) { assert.ok(f.rows[i].lo >= f.rows[i - 1].lo); assert.ok(f.rows[i].hi >= f.rows[i - 1].hi); }
    }
  }
  assert.equal(P.forecast(0, null), null);
  const hi = P.forecast(12, 5).rows[1], mid = P.forecast(12, 1).rows[1], plain = P.forecast(12, null).rows[1];
  assert.ok(hi.hi - hi.lo < plain.hi - plain.lo && mid.hi - mid.lo < plain.hi - plain.lo, '본인 속도를 섞으면 좁아진다');
});

test('본인 속도: 90일 같은 박자 측정 3번 이상·28일 이상일 때만, 0 이하면 flat', () => {
  assert.equal(P.slopeOf([S('2027-01-01', 10), S('2027-01-15', 11)], at('2027-02-01')), null);
  assert.equal(P.slopeOf([S('2027-01-01', 10), S('2027-01-10', 11), S('2027-01-20', 12)], at('2027-02-01')), null);
  const up = P.slopeOf([S('2027-01-01', 10), S('2027-01-15', 11), S('2027-01-29', 12)], at('2027-02-01')); assert.ok(Math.abs(up - 2) < 1e-9);
  assert.equal(P.slopeOf([S('2027-01-01', 12), S('2027-01-15', 11), S('2027-01-29', 12)], at('2027-02-01')), 0);
  assert.equal(P.forecast(12, 0).flat, true); assert.equal(P.forecast(12, -1).flat, true);
});

test('목표: 기본은 다음 계급 문턱(18 위는 +3), 1~50, 닿으면 축하 + 다음 목표', () => {
  assert.deepEqual([0, 2, 3, 11, 12, 14, 15, 17, 18, 30, 49].map(R => P.goalOf(R, null).goal), [3, 3, 6, 12, 15, 15, 18, 18, 21, 33, 50]);
  assert.deepEqual(P.goalOf(12, 20), { goal: 20, custom: true, reached: null });
  assert.deepEqual(P.goalOf(12, 10), { goal: 15, custom: false, reached: 10 });
  for (const bad of [0, 51, 1.5, '20', null]) assert.equal(P.goalOf(12, bad).custom, false);
});

test('깨진 pu.plan은 버리고 기본값: 문자열·배열·이상한 값·__proto__ · 같은 날 신고는 한 번', () => {
  const empty = { goal: null, rir: {}, tg: {}, days: {}, pain: null, reports: [], tried: [], review: null, aux: {}, zeroTry: null };
  for (const raw of [null, undefined, 'x', 5, [], { rir: [], tg: 'x', days: [1], pain: { start: 'nope' }, tried: {}, review: { week: 'x' }, aux: 3, goal: 99, zeroTry: 5 }]) {
    assert.deepEqual(P.load(raw), empty);
    assert.equal(today([S('2027-01-04', 12)], '2027-01-05', raw).count, 7);
  }
  const st = P.load(JSON.parse('{"rir":{"__proto__":0,"a":2,"b":3},"tg":{"c":{"t":0,"k":"power"},"e":{"t":5,"k":"slow"}},"days":{"2027-02-30":"power","2027-01-01":"split"},"reports":["2027-01-02","2027-01-02","x"]}'));
  assert.deepEqual(st.rir, { b: 3 }); assert.deepEqual(st.tg, { e: { t: 5, k: 'slow' } }); assert.deepEqual(st.days, { '2027-01-01': 'split' }); assert.deepEqual(st.reports, ['2027-01-02']);
  const many = {}; for (let i = 0; i < 80; i++) many['r' + i] = 1; assert.equal(Object.keys(P.load({ rir: many }).rir).length, 60);
  assert.deepEqual(Object.keys(P.prune({ days: { '2026-11-01': 'power', '2027-01-01': 'slow' } }, '2027-01-10').days), ['2027-01-01']);
});

test('지운 기록(훈련 0개)은 없는 것 · 0개 측정은 측정 · 도전·빠른 박자는 실력에 넣지 않는다 · 깨진 기록', () => {
  const h = [S('2027-01-04', 12), T('2027-01-06', 0), T('2027-01-08', 0)];
  assert.equal(today(h, '2027-01-10').kind, 'slow');
  assert.equal(P.diagnose(h, at('2027-01-10'), {}).sets28, 1);
  assert.equal(P.diagnose([S('2027-01-04', 0)], at('2027-01-05'), {}).kind, 'zero');
  assert.equal(P.diagnose([S('2027-01-04', 9, 'test', { challenge: true })], at('2027-01-05'), {}).kind, 'first');
  assert.equal(P.diagnose([S('2027-01-04', 9, 'test', { up: 1, down: 1 })], at('2027-01-05'), {}).kind, 'first');
  assert.equal(P.diagnose([S('2027-01-04', 9, 'test', { up: 1.5, down: 3 })], at('2027-01-05'), {}).R, 9);
  assert.equal(P.diagnose([{ at: NaN, n: 5 }, { at: at('2027-01-04'), n: 'x' }, { at: at('2027-01-04'), n: 500 }, null, 7], at('2027-01-05'), {}).kind, 'first');
});

test('미래 날짜의 기록은 그날이 올 때까지 넣지 않는다 — 날마다 오늘 세트로 부풀지 않는다', () => {
  const h = [S('2027-01-04', 12), S('2027-03-01', 20), T('2027-03-01', 9)];
  for (const d of ['2027-01-06', '2027-02-28']) { const x = today(h, d); assert.equal(x.R, 12, d); assert.equal(x.done, 0, d); }
  assert.equal(P.diagnose(h, at('2027-03-02'), {}).R, 20);
  assert.equal(today([S('2027-01-04', 12), T('2027-01-06', 7, { h: 23 })], '2027-01-06', {}, { h: 9 }).done, 1, '같은 날 안의 미래 시각은 오늘');
});

test('오늘 카드 문구: 큰 글 = 오늘 할 일, 처방 한 줄, 재촉은 종류에 맞게(천천히·나눠서는 서두르지 않는 말) · 완수와 내일 · 힘의 날 빼기 주의 내일', () => {
  const w = withKind(12, 'power'), x = today(w.hist, w.d, w.state);
  assert.deepEqual(P.card(x, { push: '첫 칸이 비었다. 지금 10개.' }), { big: '오늘은 힘의 날', rx: '10개 × 3세트 · 2개 남기고 멈추기', cue: '첫 칸이 비었다. 지금 10개.' });
  const s = withKind(12, 'slow'), sp = withKind(12, 'split'), cs = P.card(today(s.hist, s.d, s.state), { push: '생각은 그만. 7개만 당기고 와라.' });
  assert.equal(cs.rx, '7개 × 3세트 · 3~4초에 내려오기'); assert.ok(P.KIND_PUSH.slow.start.includes(cs.cue), '천천히의 날은 quotes 재촉 대신 천천히 문구');
  assert.equal(P.card(today(sp.hist, sp.d, sp.state)).rx, '6개 × 5세트 · 하루에 나눠서');
  for (const list of Object.values(P.KIND_PUSH)) for (const l of Object.values(list)) for (const t of l) { assert.ok(t.length <= 26, t); assert.doesNotMatch(t, /빨리|당겨|일어나라|지금 끝내라/); }
  const done = [...w.hist]; [9, 10, 11].forEach(h => tag(w, done[done.length] = T(w.d, 10, { h }), 10, 'power'));
  assert.deepEqual(P.card(today(done, w.d, w.state)), { big: '힘의 날 완수', rx: '10개 × 3세트 · 2개 남기고 멈추기', cue: '내일은 천천히의 날이에요' });
  const np = withKind(12, 'split', '2027-01-13'), npSt = { ...np.state, review: { week: '2027-01-11', action: 'nopower' } };
  const sDone = [...np.hist]; [9, 10, 11, 12, 13].forEach(h => tag(np, sDone[sDone.length] = T(np.d, 6, { h }), 6, 'split'));
  assert.equal(today(sDone, np.d, { ...npSt, tg: np.state.tg }).tomorrow, '나눠서 하는 날', '힘의 날 빼기 주의 내일은 힘이 아니다');
  assert.equal(P.kindLine(x), '오늘은 힘의 날이에요'); assert.equal(P.kindLine(today([], w.d)), '');
});

test('주마다: 지난주 쉬는 날이 있었으면 횟수부터를 고르지 않는다 · 처방대로 절반 미만 → 개수 채우기 · 그 답이 「0개」 위주 → 처방 낮추기 · 정체 → 차례로', () => {
  assert.equal(P.chooseAction({}, 2, [], 12).action, 'freq'); assert.equal(P.chooseAction({}, 2, [], 12, { hadRest: true }).action, 'keep');
  assert.equal(P.chooseAction({ tired: 'drop' }, 4, [], 12).action, 'nopower');
  assert.equal(P.chooseAction({}, 4, [], 12, { planned: 12, hits: 5, answered: 0, zeros: 0 }).action, 'fill');
  assert.equal(P.chooseAction({}, 4, [], 12, { planned: 12, hits: 6, answered: 0, zeros: 0 }).action, 'keep', '절반이면 그대로');
  assert.equal(P.chooseAction({}, 4, [], 12, { planned: 12, hits: 2, answered: 10, zeros: 6 }).action, 'lower');
  let tried = [], seen = [];
  for (let i = 0; i < 4; i++) { const c = P.chooseAction({ plateau: true }, 4, tried, 12); seen.push(c.action); tried = c.tried; }
  assert.deepEqual(seen, ['moreset', 'slow5', 'retest', 'moreset']);
  tried = []; seen = [];
  for (let i = 0; i < 4; i++) { const c = P.chooseAction({ plateau: true }, 4, tried, 16); seen.push(c.action); tried = c.tried; }
  assert.deepEqual(seen, ['moreset', 'slow5', 'weight', 'retest']);
  const w = withKind(12, 'power', '2027-01-13'), wk = '2027-01-11', r = a => ({ ...w.state, review: { week: wk, action: a } });
  assert.equal(today(w.hist, w.d, r('freq')).count, 9); assert.equal(today(w.hist, w.d, r('lower')).count, 9);
  assert.equal(today(w.hist, w.d, r('fill')).sets, 2); assert.equal(today(w.hist, w.d, r('fill')).count, 10, '개수 채우기는 개수는 그대로, 세트를 줄인다');
  assert.equal(today(w.hist, w.d, r('moreset')).sets, 4); assert.equal(today(w.hist, w.d, r('nopower')).kind, 'split');
  const big = withKind(16, 'power', '2027-01-13'), wt = today(big.hist, big.d, { ...big.state, review: { week: wk, action: 'weight' } });
  assert.equal(wt.count, 10); assert.equal(wt.how, '2~3kg 달고 · 2개 남기고 멈추기');
});

test('지난주 돌아보기: 그 주 한 번 정해 저장, 기록이 없던 사람에게는 없다, 지난주 쉬는 날(부상 휴가·통증)이 있었으면 횟수부터가 아니다', () => {
  assert.equal(P.weekly({ hist: [], now: at('2027-01-11'), state: {} }).review, null);
  const h = [S('2027-01-04', 12), T('2027-01-05', 10), T('2027-01-07', 7), T('2027-01-09', 6)], st = { tg: {} };
  st.tg[h[1].id] = { t: 10, k: 'power' }; st.tg[h[2].id] = { t: 7, k: 'slow' }; st.tg[h[3].id] = { t: 6, k: 'split' };
  const r = P.weekly({ hist: h, now: at('2027-01-11', 8), state: st });
  assert.equal(r.changed, true); assert.equal(r.review.days, 4); assert.equal(r.review.total, 35); assert.equal(r.review.planned, 3); assert.equal(r.review.hit, 3); assert.equal(r.review.action, 'keep');
  assert.equal(P.weekly({ hist: [...h, T('2027-01-11', 5)], now: at('2027-01-13'), state: r.state }).changed, false);
  const rare = [S('2027-01-05', 6)];
  assert.equal(P.weekly({ hist: rare, now: at('2027-01-11'), state: {} }).review.action, 'freq');
  assert.equal(P.weekly({ hist: rare, now: at('2027-01-11'), state: {}, restDays: ['2027-01-06'] }).review.action, 'keep', '부상 휴가·휴가권 날이 있었다');
  assert.equal(P.weekly({ hist: rare, now: at('2027-01-11'), state: { pain: { start: '2027-01-08', until: '2027-01-12' }, reports: ['2027-01-08'] } }).review.action, 'keep', '통증으로 쉬었다');
  // 5개씩만 한 2주 → 개수 채우기
  const five = [S('2026-12-24', 12)], fs5 = { tg: {} };
  for (const d of ['2026-12-28', '2026-12-29', '2026-12-31', '2027-01-01', '2027-01-04', '2027-01-05', '2027-01-07', '2027-01-08']) for (const hh of [9, 10, 11]) { const x = T(d, 5, { h: hh }); five.push(x); fs5.tg[x.id] = { t: 10, k: 'power' }; }
  const fr = P.weekly({ hist: five, now: at('2027-01-11'), state: fs5 }); assert.equal(fr.review.action, 'fill'); assert.match(fr.review.line, /처방대로 한 세트가 0\/24/);
});

test('이번 주 할 일의 세트 수는 실제 처방의 합(힘 3 + 천천히 3 + 나눠서 5 = 11)', () => {
  const w = withKind(12, 'power', '2027-01-11'), p = today(w.hist, w.d, w.state);
  assert.deepEqual(P.weekPlan({ hist: w.hist, now: at(w.d), state: w.state }, 4, p), { days: 3, goal: 11, done: 0, activeDays: 0 });
  const h2 = [...w.hist, ...[9, 10, 11, 12].map(h => T(w.d, 10, { h }))], st2 = { ...w.state, days: { ...w.state.days, [w.d]: 'power' } };
  assert.deepEqual(P.weekPlan({ hist: h2, now: at(w.d), state: st2 }, 4, today(h2, w.d, st2)), { days: 3, goal: 11, done: 3, activeDays: 1 }, '그날 처방 세트까지 센다');
});

test('쉬는 날 권고는 한 번만: 5일 연속 다음 날 쉬는 날, 그날도 했으면 다음 날은 나눠서, 5일 더 이으면 또 · 쉬는 날 한 세트는 나눠서 처방(restT) 대비', () => {
  const h = [S('2027-01-02', 12)]; for (const d of ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']) h.push(T(d, 6));
  const r = today(h, '2027-01-09'); assert.equal(r.mode, 'restday'); assert.equal(r.restT, 6); assert.equal(r.count, 0);
  h.push(T('2027-01-09', 6));
  const n = today(h, '2027-01-10'); assert.equal(n.mode, 'plan', '두 번 권하지 않는다'); assert.equal(n.kind, 'split');
  for (const d of ['2027-01-10', '2027-01-11', '2027-01-12', '2027-01-13']) h.push(T(d, 6));
  assert.equal(today(h, '2027-01-14').mode, 'plan'); h.push(T('2027-01-14', 6));
  assert.equal(today(h, '2027-01-15').mode, 'restday', '5일 더 이은 다음 날 또');
  assert.equal(P.feedback({ n: 6, t: 6, next: 0, more: false, rest: true }).text, '계획대로 해냈다 · 오늘은 쉬는 날이에요');
});

test('주 5일을 채운 날: 그 주 첫날만 쉬는 날, 이미 지나 운동했으면 다음 날은 나눠서 + 「오늘 경험치는 0」', () => {
  const h = [S('2027-01-04', 12)]; for (const d of ['2027-01-05', '2027-01-07', '2027-01-08']) h.push(T(d, 6)); h.push(T('2027-01-06', 6));
  const first = today(h, '2027-01-09', {}, { weekFull: true }); assert.equal(first.mode, 'weekfull');
  h.push(T('2027-01-09', 6));
  const next = today(h, '2027-01-10', {}, { weekFull: true }); assert.equal(next.mode, 'plan'); assert.equal(next.kind, 'split'); assert.equal(next.xpZero, true);
  assert.match(P.card(next, { push: 'p' }).cue, /오늘 경험치는 0이에요$/);
});

test('처방 표시가 없는 세트(다른 휴대폰·배포 전 판)는 그날 처방 개수 이상이면 채운 것 — 「처방대로는 0세트」라고 하지 않는다', () => {
  const w = withKind(12, 'power'); [9, 10, 11].forEach(h => w.hist.push(T(w.d, 10, { h })));
  const x = today(w.hist, w.d, w.state); assert.equal(x.hits, 3); assert.equal(P.card(x).big, '힘의 날 완수');
  const v = withKind(12, 'power'); [9, 10].forEach(h => v.hist.push(T(v.d, 10, { h }))); v.hist.push(T(v.d, 5, { h: 11 }));
  assert.equal(today(v.hist, v.d, v.state).hits, 2);
});

test('내일 문구: 내일이 쉬는 날이면 「내일은 쉬는 날이에요」(오늘로 이번 주 5일을 채움 · 5일 연속)', () => {
  const h = [S('2027-01-02', 12)]; for (const d of ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-08']) h.push(T(d, 6)); // 월·화·수·금, 오늘(토)이 5일째
  const x = today(h, '2027-01-09', { days: { '2027-01-08': 'slow' } }); assert.equal(x.tomorrow, '쉬는 날');
  const y = [S('2027-01-02', 12)]; for (const d of ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14']) y.push(T(d, 6));
  assert.equal(today(y, '2027-01-15', { days: { '2027-01-14': 'slow' } }).tomorrow, '쉬는 날', '5일 연속');
  assert.match(P.card({ ...today(y, '2027-01-15', { days: { '2027-01-14': 'slow' } }), done: 5, hits: 5 }).cue, /내일은 쉬는 날이에요/);
});

test('거짓 「0개」: 힘의 날 처방은 실력의 65%(올림) 밑으로 가지 않고, 바닥에서 「0개」가 2번이면 다시 재기 · 천천히·나눠서의 오늘 −1은 최대 2', () => {
  const w = withKind(12, 'power', '2027-01-30'); w.hist = [S('2027-01-10', 12)];
  ['2027-01-12', '2027-01-14', '2027-01-16', '2027-01-18', '2027-01-20'].forEach(d => ans(w, tag(w, w.hist[w.hist.length] = T(d, 5), 8, 'power'), 0));
  ans(w, w.hist[w.hist.length] = T('2027-01-28', 6), 1); w.hist.push(T('2027-01-29', 6)); // 지침(0개 4세트 중 3) 규칙과 섞이지 않게
  const x = today(w.hist, w.d, w.state); assert.equal(x.count, 8); assert.equal(x.mode, 'measure'); assert.equal(x.why, 'floor');
  assert.match(P.card(x).cue, /다시 재기/);
  const s = withKind(12, 'slow'); [9, 10, 11].forEach(h => ans(s, tag(s, s.hist[s.hist.length] = T(s.d, 5, { h }), 7, 'slow'), 0));
  assert.equal(today(s.hist, s.d, s.state).count, 5, '7 → 최대 2개까지 낮춘다');
  assert.equal(today(s.hist, P.kadd(s.d, 4), s.state).count >= 1, true);
});

test('3차 P2-1 줄고 있는 회원에게 「그대로」 금지: 주 3일 미만이면 횟수부터(쉰 주여도), 다른 규칙이 없으면 힘의 날 지키기', () => {
  assert.equal(P.chooseAction({ trend: 'down' }, 4, [], 12).action, 'guard');
  assert.equal(P.ACTION_TEXT.guard, '힘의 날 지키기 · 처방 개수를 꼭 채워요');
  assert.equal(P.chooseAction({ trend: 'down' }, 2, [], 12, { hadRest: true }).action, 'freq');
  assert.equal(P.chooseAction({ trend: 'down', tired: 'drop' }, 4, [], 12).action, 'nopower', '다른 규칙이 고른 것');
  assert.equal(P.chooseAction({ trend: 'flat' }, 4, [], 12).action, 'keep', '줄지 않았으면 그대로도 된다');
  // 측정 간격이 들쭉날쭉해 3주 추세가 'unknown'이어도 석 달 기울기가 내려가면 줄고 있는 회원이다(r3 s3 모의의 남은 「그대로」 1~2%)
  assert.equal(P.chooseAction({ trend: 'unknown' }, 4, [], 12, { slope: -1.2 }).action, 'guard');
  assert.equal(P.chooseAction({ trend: 'unknown' }, 2, [], 12, { slope: -1.2, hadRest: true }).action, 'freq');
  const h = [S('2026-09-20', 13), S('2026-10-01', 12), S('2026-11-20', 10)]; // 70일 안에는 한 번(추세 unknown), 90일 안에는 세 번
  for (const d of ['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-08', '2026-12-09', '2026-12-11']) h.push(T(d, 6));
  const w = P.weekly({ hist: h, now: Date.parse('2026-12-14T09:00:00+09:00'), state: { days: { '2026-12-08': 'power' } } });
  assert.equal(w.review.action, 'guard', JSON.stringify(w.review));
  assert.equal(w.review.line, '요즘 측정이 조금씩 줄고 있어요');
});

test('3차 P2-2 매일 하는 회원: 측정한 지 4주가 지나면 나눠서 날에도 다시 재기, 연속으로 나눠서가 된 날은 「하루 쉬면 힘의 날이 돌아와요」, 지난주 힘의 날이 없었으면 「하루 쉬고 힘의 날 하기」', () => {
  const h = [S('2026-12-01', 12)]; for (let i = 0; i < 6; i++) h.push(T(P.kadd('2027-01-04', i), 6));
  const st = { days: { '2027-01-09': 'split' } };
  const x = today(h, '2027-01-10', st); assert.equal(x.mode, 'measure'); assert.equal(x.why, 'old', '4주 넘음 → 나눠서 날에도 다시 재기');
  const y = [S('2027-01-01', 12)]; for (let i = 0; i < 6; i++) y.push(T(P.kadd('2027-01-04', i), 6));
  const z = today(y, '2027-01-10', st); assert.equal(z.kind, 'split'); assert.equal(z.streakSplit, true); assert.equal(P.card(z, { push: 'p' }).cue, '하루 쉬면 힘의 날이 돌아와요');
  assert.equal(P.chooseAction({}, 7, [], 12, { noPower: true }).action, 'restpower');
  const lw = [S('2026-12-30', 12)], sl = { days: {} }; for (let i = 0; i < 7; i++) { const d = P.kadd('2027-01-04', i); lw.push(T(d, 6)); sl.days[d] = i % 2 ? 'slow' : 'split'; }
  assert.equal(P.weekly({ hist: lw, now: at('2027-01-11'), state: sl }).review.action, 'restpower');
  // 그날 종류 표시가 없는 날(다른 휴대폰·업데이트 전 기록)은 힘의 날이었는지 모른다 — 「힘의 날이 한 번도 없었어요」라고 말하지 않는다
  const un = P.weekly({ hist: lw, now: at('2027-01-11'), state: {} }).review;
  assert.notEqual(un.action, 'restpower'); assert.notEqual(un.line, '지난주에 힘의 날이 한 번도 없었어요');
  const half = { days: Object.fromEntries(Object.entries(sl.days).slice(0, 3)) };
  assert.notEqual(P.weekly({ hist: lw, now: at('2027-01-11'), state: half }).review.action, 'restpower', '일부만 표시가 있어도 모르는 날이 있으면 고르지 않는다');
});

test('3차 P2-6 지침의 평소 비율은 1.0에서 자른다: 처방보다 많이 하던 사람이 처방대로 한 날은 지친 날이 아니다', () => {
  const pre = ['2027-01-02', '2027-01-03', '2027-01-04'].map(d => T(d, 12)), st = { tg: Object.fromEntries(pre.map(x => [x.id, { t: 10, k: 'power' }])) };
  const a = T('2027-01-07', 9), b = T('2027-01-08', 9); st.tg[a.id] = { t: 10, k: 'power' }; st.tg[b.id] = { t: 10, k: 'power' };
  assert.equal(P.diagnose([S('2027-01-01', 12), ...pre, a, b], at('2027-01-09'), st).tired, null, '0.9는 평소(1.0으로 자름)의 80% 이상');
  const c = T('2027-01-07', 7), e = T('2027-01-08', 7); st.tg[c.id] = { t: 10, k: 'power' }; st.tg[e.id] = { t: 10, k: 'power' };
  assert.equal(P.diagnose([S('2027-01-01', 12), ...pre, c, e], at('2027-01-09'), st).tired, 'drop');
});

test('3차 P2-7 실력 8개 이하에서도 「0개」에 1개는 낮아진다: 바닥 = min(65% 올림, 원래 처방 − 1), 최소 1', () => {
  const w = withKind(8, 'power'); assert.equal(today(w.hist, w.d, w.state).count, 6);
  ans(w, tag(w, w.hist[w.hist.length] = T(w.d, 6, { h: 9 }), 6, 'power'), 0); assert.equal(today(w.hist, w.d, w.state).count, 5);
  const v = withKind(3, 'power'); ans(v, tag(v, v.hist[v.hist.length] = T(v.d, 2, { h: 9 }), 2, 'power'), 0); assert.equal(today(v.hist, v.d, v.state).count, 1);
});

test('3차 P2-8 쉬어 가는 날에 한 세트는 처방을 채워도 완수가 아니라 「가볍게 했다」 · 나눠서 하는 날(R 10, 5개)의 완수는 그대로', () => {
  const base = [S('2027-01-01', 12), ...['2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'].map(d => T(d, 10))];
  const h = [...base, T('2027-01-07', 7), T('2027-01-08', 7)], x0 = today(h, '2027-01-09'); assert.equal(x0.mode, 'tired');
  const h2 = [...h, ...[9, 10, 11, 12, 13].map(hh => T('2027-01-09', 6, { h: hh }))], x = today(h2, '2027-01-09', { days: { '2027-01-09': 'split' } });
  assert.equal(x.mode, 'tired'); assert.equal(P.card(x).big, '오늘은 쉬어 가는 날'); assert.match(P.card(x).cue, /5세트 가볍게 했다/);
  assert.equal(P.feedback({ n: 6, t: 6, next: 6, more: false, hits: 5, sets: 5, tired: true }).text, '가볍게 했다 · 오늘은 쉬어 가는 날이에요');
  const s = withKind(10, 'split'); [9, 10, 11, 12, 13].forEach(hh => tag(s, s.hist[s.hist.length] = T(s.d, 5, { h: hh }), 5, 'split'));
  assert.equal(P.card(today(s.hist, s.d, s.state)).big, '나눠서 하는 날 완수');
});

test('3차 P2-9 부사관 박자만 재는 회원: 4주 안에 어느 박자로든 쟀으면 「4주가 지났어요」를 띄우지 않는다', () => {
  const w = withKind(15, 'power', '2027-02-10'); w.hist = [S('2026-12-20', 15), S('2027-02-01', 8, 'test', { down: 3 }), T('2027-02-09', 10)];
  const x = today(w.hist, w.d, w.state); assert.notEqual(x.why, 'old'); assert.equal(x.R, 15);
  w.hist[1] = S('2027-01-05', 8, 'test', { down: 3 }); assert.equal(today(w.hist, w.d, w.state).why, 'old', '부사관 박자 측정도 4주가 지나면');
});

/* 12주 모의: 여러 회원 유형(앱의 저장 직후 절차와 같은 방식으로 pu.plan을 쌓는다) */
const START = '2027-01-04';
const TYPES = {
  꾸준히: { max: 8, grow: 0.12, days: [1, 3, 5, 6], does: t => t, rir: () => 1 },
  늘5개만: { max: 12, grow: 0, days: [1, 2, 4, 5], does: () => 5, rir: () => null },
  정체12: { max: 12, grow: 0, days: [1, 2, 4, 5], does: t => t, rir: () => 1 },
  정체16: { max: 16, grow: 0, days: [1, 2, 4, 5], does: t => t, rir: () => 1 },
  주1회: { max: 6, grow: 0, days: [3], does: t => t, rir: () => 1 },
  넘치게: { max: 10, grow: 0.1, days: [1, 3, 5], does: t => t + 2, rir: () => 3 },
  지침: { max: 6, grow: 0, days: [1, 2, 3, 4, 5], does: t => Math.max(1, t - 3), rir: () => 0 },
  매일: { max: 10, grow: 0.05, days: [0, 1, 2, 3, 4, 5, 6], does: t => t, rir: () => 1 },
  측정내려감: { max: 12, grow: -0.12, days: [1, 3, 5], does: t => t, rir: () => 1 },
  초보2: { max: 2, grow: 0.05, days: [1, 3, 5], does: t => t, rir: () => 1 },
  영개: { max: 0, grow: 0.08, days: [1, 3, 5], does: t => t, rir: () => 1 }
};
const D30 = { 매일5개30일: { max: 12, grow: 0, days: [0, 1, 2, 3, 4, 5, 6], does: () => 5, rir: () => null, weeks: 5, setsMax: 3 },
  거짓0개10: { max: 10, grow: 0, days: [1, 2, 4, 5], does: () => 5, rir: () => 0, setsMax: 3 }, 거짓0개12: { max: 12, grow: 0, days: [1, 2, 4, 5], does: () => 5, rir: () => 0, setsMax: 3 } };
Object.assign(TYPES, D30, {
  매일60일: { max: 10, grow: 0.03, days: [0, 1, 2, 3, 4, 5, 6], does: t => t, rir: () => 1, weeks: 9, ignoreRest: true },
  거짓0개다섯세트: { max: 12, grow: 0, days: [1, 2, 4, 5], does: () => 5, rir: () => 0 } });
const runs = Object.fromEntries(Object.entries(TYPES).map(([k, m]) => [k, simulate(Object.assign({ start: START, weeks: 12 }, m))]));

test('12주 모의: 처방은 1개 이상·R − 1 이하·마지막 측정 − 1 이하, 그날의 종류는 하루 안에 그대로, 힘의 날은 연달아 오지 않는다, 숫자는 카드·처방·되먹임이 같다', () => {
  for (const [k, r] of Object.entries(runs)) {
    for (const x of r.log.filter(x => x.mode)) if (x.count > 0) {
      assert.ok(x.count >= 1 && x.count <= Math.max(1, x.R - 1) && x.count <= Math.max(1, x.lastN - 1), `${k} ${x.day} ${x.count}/${x.R}/${x.lastN}`);
      if (['plan', 'measure', 'tired'].includes(x.mode)) assert.ok(x.rx.includes(`${x.count}개 ×`), `${k} ${x.day} 처방 줄 ${x.rx}`);
    }
    for (const x of r.log.filter(x => x.t != null)) { assert.ok(x.t >= 1 && x.next >= 1, k); if (x.fbNum != null) assert.equal(x.fbNum, x.next, `${k} 되먹임 숫자 ${x.fb}`); }
    assert.equal(r.log.filter(x => x.kindChanged).length, 0, k);
    const kinds = r.log.filter(x => x.worked && ['plan', 'measure', 'tired'].includes(x.mode)); // 실제로 운동한 날끼리
    for (let i = 1; i < kinds.length; i++) assert.ok(!(kinds[i].kind === 'power' && kinds[i - 1].kind === 'power' && P.ddiff(kinds[i - 1].day, kinds[i].day) === 1), `${k} 힘의 날 연속`);
  }
});

test('12주 모의: 늘 5개만 하는 회원은 완수라는 말을 듣지 않고 「개수 채우기」를 받는다', () => {
  const L = runs.늘5개만.log;
  assert.equal(L.filter(x => x.big && /완수/.test(x.big)).length, 0, '완수 없음');
  assert.ok(L.some(x => x.big && /3세트 했다/.test(x.big)));
  assert.ok(L.some(x => x.fb === '가벼운 세트 · 힘이 남았다면 다음은 10개'));
  assert.ok(L.filter(x => x.review).some(x => x.review === 'fill'), '개수 채우기');
  assert.ok(!L.filter(x => x.review).slice(2).every(x => x.review === 'keep'), '3주를 그래도 「그대로」가 아니다');
});

test('12주 모의: 정체 회원에게 바꿀 것이 차례로(12개: 세트 더 → 5초 → 다시 재기, 16개: 무게까지), 매일 하는 회원에게 쉬는 날, 측정이 내려간 회원은 처방도 내려간다', () => {
  const seq = k => runs[k].log.filter(x => x.review && !['keep'].includes(x.review)).map(x => x.review);
  assert.deepEqual(seq('정체12').slice(0, 3), ['moreset', 'slow5', 'retest']);
  assert.deepEqual(seq('정체16').slice(0, 4), ['moreset', 'slow5', 'weight', 'retest']);
  assert.ok(seq('주1회').length > 0 && seq('주1회').every(a => a === 'freq'));
  assert.ok(runs.매일.log.some(x => x.mode === 'restday' || x.mode === 'weekfull'), '매일 하는 회원에게 쉬는 날');
  const down = runs.측정내려감.log.filter(x => x.mode === 'plan' && x.kind === 'power');
  assert.ok(down[down.length - 1].count < down[0].count, '처방이 따라 내려간다');
  assert.ok(runs.지침.log.some(x => x.mode === 'tired') || runs.지침.log.filter(x => x.review).some(x => x.review === 'lower' || x.review === 'nopower'));
  const z = runs.영개.log.filter(x => x.mode).map(x => x.mode);
  assert.ok(z.indexOf('zero') >= 0 && z.indexOf('zeroReady') > z.indexOf('zero') && z.lastIndexOf('plan') > z.indexOf('zeroReady'));
});

test('30일 매일 5개 × 3 회원: 「개수 채우기」를 계속 받고 완수 0번, 쉬는 날은 30일 중 10일 이하 · 거짓 「0개」 10·12개 회원은 5개 × 3으로 완수를 받지 못한다', () => {
  const L = runs.매일5개30일.log.filter(x => x.day < P.kadd(START, 30));
  assert.equal(L.filter(x => x.big && /완수/.test(x.big)).length, 0);
  const rest = L.filter(x => x.mode === 'restday' || x.mode === 'weekfull').length; assert.ok(rest <= 10, `쉬는 날 ${rest}`); assert.ok(rest >= 1);
  const rv = L.filter(x => x.review); assert.ok(rv.slice(1).every(x => x.review === 'fill'), rv.map(x => x.review).join());
  for (const k of ['거짓0개10', '거짓0개12']) assert.equal(runs[k].log.filter(x => x.big && /완수/.test(x.big)).length, 0, k);
});

test('3차 모의: 60일 매일 회원은 「그대로」만 이어지지 않는다 · 정체 회원에게 「그대로」가 나오지 않는다 · 거짓 「0개」 12개 회원은 5세트를 다 해도 완수가 없다', () => {
  const rv = runs.매일60일.log.filter(x => x.review).map(x => x.review);
  assert.ok(rv.some(a => a !== 'keep'), rv.join()); assert.ok(rv.includes('restpower'));
  for (const k of ['정체12', '정체16']) { const r = runs[k].log.filter(x => x.review).map(x => x.review); const i = r.findIndex(a => a !== 'keep' && a !== 'freq'); assert.ok(i >= 0 && r.slice(i).every(a => a !== 'keep'), `${k} ${r.join()}`); }
  assert.equal(runs.거짓0개다섯세트.log.filter(x => x.big && /완수/.test(x.big)).length, 0);
});

test('plan.js는 화면·저장소·서버를 모르고, game.js·sync.js는 plan.js·pu.plan을 모른다', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'plan.js'), 'utf8');
  assert.doesNotMatch(src, /localStorage|document\.|window\.|fetch\(|PUSync|supabase/);
  for (const f of ['game.js', 'sync.js']) assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), /pu\.plan|PUPlan/);
  assert.doesNotMatch(src, /[\u2460-\u24ff]/);
});
/* 4차 검토(bb6e7a0 PASS 뒤 배포 전 다섯 가지) */
test('4차 1 오늘 측정이 앞 실력보다 낮으면 오늘 남은 세트의 상한도 오늘 그날 최고 − 1(실력도 그 값), 더 높으면 오늘 처방은 그대로', () => {
  const w = withKind(12, 'power'), lock = { days: Object.assign({}, w.state.days, { [w.d]: 'power' }) };
  const before = today(w.hist, w.d, w.state); assert.equal(before.kind, 'power'); assert.equal(before.R, 12);
  const lo = today([...w.hist, S(w.d, 7, 'test', { h: 9 })], w.d, lock);
  assert.equal(lo.R, 7, '오늘 7개 → 실력 7'); assert.ok(lo.count >= 1 && lo.count <= 6, String(lo.count)); assert.equal(lo.dg.realDay, w.d); assert.equal(lo.dg.dropped, true);
  assert.ok(P.card(lo, {}).rx.startsWith(`${lo.count}개 × `), P.card(lo, {}).rx);
  const hi = today([...w.hist, S(w.d, 14, 'test', { h: 9 })], w.d, lock);
  assert.equal(hi.R, 12, '더 높게 잰 것은 내일부터'); assert.equal(hi.count, before.count);
  const nco = today([...w.hist, S(w.d, 5, 'test', { h: 9, down: 3 })], w.d, lock);
  assert.equal(nco.R, 12, '부사관 박자로 낮게 잰 것은 병 박자 실력을 낮추지 않는다');
});

test('4차 3 복귀 첫 주 「몸 풀기 완수」도 처방 개수를 채운 세트로만 센다', () => {
  const p = { mode: 'back', pain: {}, done: 3, sets: 3, hits: 0, dg: {} };
  const part = P.card(p, { backSg: 6, backDone: true, backHits: 1 });
  assert.notEqual(part.big, '몸 풀기 완수'); assert.equal(part.big, '몸 풀기 · 3세트 했다'); assert.match(part.cue, /처방대로는 1세트/);
  assert.equal(P.card(p, { backSg: 6, backDone: true, backHits: 3 }).big, '몸 풀기 완수');
  assert.notEqual(P.card(p, { backSg: 6, backDone: true }).big, '몸 풀기 완수', '채운 세트 수를 모르면 완수라고 하지 않는다');
  assert.equal(P.card(p, { backSg: 6, backDone: false, backHits: 0 }).big, '오늘은 몸 푸는 날');
});

test('4차 4 매일 회원의 측정하는 날: 측정을 저장한 뒤에도 그날 구성(측정 1 + N개 × 2)이 그대로, 연속으로 나눠서가 된 날은 첫 세트 뒤에도 「하루 쉬면 힘의 날이 돌아와요」', () => {
  const h = [S('2026-12-01', 12)]; for (let i = 0; i < 6; i++) h.push(T(P.kadd('2027-01-04', i), 6));
  const st = { days: { '2027-01-09': 'split' } }, x = today(h, '2027-01-10', st);
  assert.equal(x.mode, 'measure'); const rx0 = P.card(x, {}).rx; assert.match(rx0, /^측정 1세트 \+ \d+개 × 2세트$/);
  const after = today([...h, S('2027-01-10', 12, 'test', { h: 9 })], '2027-01-10', { days: { '2027-01-09': 'split', '2027-01-10': 'split' } });
  assert.equal(after.mode, 'measure', '측정을 저장해도 측정하는 날'); assert.equal(after.sets, 3); assert.equal(after.done, 1);
  assert.equal(P.card(after, { measured: true }).rx, rx0, '그날 구성이 바뀌지 않는다'); assert.match(P.card(after, { measured: true }).cue, /하루 쉬면 힘의 날이 돌아와요/);
  const y = [S('2026-12-28', 12)]; for (let i = 0; i < 6; i++) y.push(T(P.kadd('2027-01-04', i), 6));
  const z0 = today(y, '2027-01-10', { days: { '2027-01-09': 'split' } }); assert.equal(z0.streakSplit, true);
  const z = today([...y, T('2027-01-10', 6, { h: 9 })], '2027-01-10', { days: { '2027-01-09': 'split', '2027-01-10': 'split' } });
  assert.equal(z.streakSplit, true, '첫 세트를 저장해 그날 종류가 고정돼도'); assert.equal(P.card(z, {}).cue, '하루 쉬면 힘의 날이 돌아와요');
});

test('4차 5 주중에 새 측정으로 줄어든 것이 확인되면 저장된 「그대로」만 줄고 있을 때의 바꿀 것으로 바꾼다(다른 결정은 그 주 유지)', () => {
  const h = [S('2026-12-02', 12), S('2026-12-22', 12)];
  for (const d of ['2026-12-28', '2026-12-30', '2027-01-01', '2027-01-04', '2027-01-06', '2027-01-08', '2027-01-11']) h.push(T(d, 8));
  const days = { '2027-01-04': 'power', '2027-01-06': 'slow', '2027-01-08': 'split', '2027-01-11': 'power' };
  const mon = P.weekly({ hist: h, now: at('2027-01-11', 9), state: { days } }); assert.equal(mon.review.action, 'keep', '월요일에는 줄지 않았다');
  const low = [...h, S('2027-01-12', 9)];
  const same = P.weekly({ hist: low, now: at('2027-01-12', 20), state: mon.state }); assert.equal(same.review.action, 'keep', '잰 날에는 그날 처방을 바꾸지 않는다(다음 날부터)');
  const wed = P.weekly({ hist: low, now: at('2027-01-13', 9), state: mon.state });
  assert.equal(wed.review.action, 'guard'); assert.equal(wed.changed, true); assert.equal(wed.review.actionText, P.ACTION_TEXT.guard); assert.match(wed.review.line, /줄었어요|줄고 있어요/);
  assert.equal(P.today({ hist: low, now: at('2027-01-13', 10), state: wed.state }).action, 'guard');
  const ms = Object.assign({}, mon.state, { review: Object.assign({}, mon.state.review, { action: 'moreset' }) });
  assert.equal(P.weekly({ hist: low, now: at('2027-01-13', 9), state: ms }).review.action, 'moreset', '다른 결정은 그 주 유지');
});
