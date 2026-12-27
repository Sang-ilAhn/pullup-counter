// 나의 훈련 계획(plan.js) — 순수 함수 시험. 설계: docs/superpowers/specs/2026-12-27-training-plan-design.md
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
// 측정 하나 + 어제를 lock한 종류로 오늘의 종류를 정한다(어제 lock이 split이면 오늘은 힘의 날)
const withKind = (R, kind, d = '2027-01-13') => {
  const y = P.kadd(d, -1), prev = { power: 'split', slow: 'power', split: 'slow' }[kind];
  return { hist: [S(P.kadd(d, -3), R), T(y, Math.max(1, R - 2))], state: { days: { [y]: prev } }, d };
};

test('병 박자는 game.js 병 신분과 같다', () => {
  assert.equal(P.ENL.up, PU.STATUSES[0].up); assert.equal(P.ENL.down, PU.STATUSES[0].down); assert.equal(PU.STATUSES[0].hold, 0);
});

test('처방 표: R 1·2·3·5·6·12·14·15·25에서 종류별 개수·세트, 늘 1개 이상 R개 이하', () => {
  const want = { 1: [1, 1, 1], 2: [1, 1, 1], 3: [2, 2, 2], 5: [4, 3, 3], 6: [4, 4, 3], 12: [10, 7, 6], 14: [12, 8, 7], 15: [12, 9, 8], 25: [22, 15, 13] };
  for (const [R, [p, s, sp]] of Object.entries(want).map(([k, v]) => [Number(k), v])) {
    for (const [kind, c, sets] of [['power', p, 3], ['slow', s, 3], ['split', sp, 5]]) {
      const w = withKind(R, kind), x = today(w.hist, w.d, w.state);
      assert.equal(x.mode, 'plan', `R${R} ${kind}`); assert.equal(x.kind, kind, `R${R} ${kind}`);
      assert.equal(x.count, c, `R${R} ${kind}`); assert.equal(x.sets, sets);
      assert.ok(x.count >= 1 && x.count <= R, `R${R} ${kind} 1..R`);
    }
  }
  assert.equal(P.rxOf('slow', 2).how, '5초에 버티며 내려오기'); assert.equal(P.rxOf('slow', 4).how, '3초에 내려오기'); assert.equal(P.rxOf('slow', 12).how, '3~4초에 내려오기');
  assert.equal(P.rxOf('power', 12).how, '2개 남기고 멈추기'); assert.equal(P.rxOf('split', 12).how, '하루에 나눠서');
});

test('R 0(0개 측정)은 첫 1개 준비 — 개수 처방 없이 매달리기·버티며 내려오기, 확인 칸 5초 3일이면 첫 1개에 도전', () => {
  const h = [S('2027-01-04', 0)];
  const x = today(h, '2027-01-05'); assert.equal(x.mode, 'zero'); assert.equal(x.count, 0);
  assert.deepEqual(P.card(x), { big: '오늘은 첫 1개 준비', rx: '매달리기 10~20초 × 3 · 버티며 내려오기 3번 × 3', cue: '내려오기 3초부터, 쉬우면 5초 · 5초 성공 0/3일' });
  const st = { aux: { '2027-01-05': { hang: true, neg: 5 }, '2027-01-06': { hang: false, neg: 3 }, '2027-01-07': { neg: 5 } } };
  assert.equal(today(h, '2027-01-08', st).mode, 'zero'); assert.equal(today(h, '2027-01-08', st).aux5, 2);
  st.aux['2027-01-08'] = { neg: 5 }; assert.equal(today(h, '2027-01-08', st).mode, 'zeroReady');
  assert.equal(today([...h, T('2027-01-06', 1)], '2027-01-08').mode, 'zeroReady', '훈련으로 1개를 했으면 잴 때다');
});

test('기록 없음 = first, 측정 없이 훈련만 있어도 first', () => {
  assert.equal(today([], '2027-01-05').mode, 'first'); assert.equal(today(null, '2027-01-05').mode, 'first');
  assert.equal(today([T('2027-01-04', 8)], '2027-01-05').mode, 'first');
  assert.equal(P.card(today([], '2027-01-05')).big, '오늘은 측정하는 날');
});

test('오래된 측정: 28일 안에 없으면 마지막 측정을 R로 쓰고 stale, 힘의 날에 측정을 권한다', () => {
  const h = [S('2026-11-01', 12), S('2026-12-01', 9)], dg = P.diagnose(h, at('2027-01-05'), {});
  assert.equal(dg.R, 9); assert.equal(dg.stale, true); assert.equal(dg.staleDay, '2026-12-01');
  const in28 = P.diagnose(h, at('2026-12-28'), {}); assert.equal(in28.stale, false); assert.equal(in28.R, 9);
  assert.equal(P.diagnose([S('2026-12-01', 12), S('2026-12-20', 9)], at('2026-12-28'), {}).R, 12, '28일 안의 최고');
  const x = today(h, '2027-01-05'); assert.equal(x.kind, 'slow'); assert.equal(x.mode, 'plan', '힘의 날이 아니면 측정 권유 없음(힘의 날이 연달아 오지 않게)');
  const w = withKind(12, 'power', '2027-01-20'); w.hist[0] = S('2026-12-01', 12);
  const m = today(w.hist, w.d, w.state); assert.equal(m.mode, 'measure'); assert.equal(m.why, 'old'); assert.equal(m.count, 10);
  assert.equal(P.card(m).big, '오늘은 측정하는 날'); assert.equal(P.card(m).rx, '측정 1세트 + 10개 × 2세트');
});

test('측정 권유: 마지막 측정에서 28일째에 권하고 27일째에는 아니다 · 힘의 날에 R 이상 두 번이면 「이제 잴 때다」', () => {
  for (const [gap, mode] of [[27, 'plan'], [28, 'measure']]) {
    const d = '2027-02-01', w = withKind(12, 'power', d); w.hist = [S(P.kadd(d, -gap), 12), T(P.kadd(d, -1), 6)];
    assert.equal(today(w.hist, d, w.state).mode, mode, String(gap));
  }
  const w = withKind(12, 'power'), a = T('2027-01-10', 12, { h: 18 }), b = T('2027-01-11', 13, { h: 18 }); // 측정(1-10 정오) 뒤의 세트
  w.hist.unshift(S('2027-01-09', 12)); w.hist.push(a, b); w.state.tg = { [a.id]: { t: 10, k: 'power' }, [b.id]: { t: 10, k: 'power' } };
  const x = today(w.hist, w.d, w.state); assert.equal(x.mode, 'measure'); assert.equal(x.why, 'over');
});

test('추세: 두 측정 간격 20일은 unknown, 21일이면 up/flat · 70일 밖 측정은 보지 않는다', () => {
  const d = '2027-02-20';
  assert.equal(P.diagnose([S('2027-01-20', 10), S('2027-02-09', 12)], at(d), {}).trend, 'unknown', '20일');
  const up = P.diagnose([S('2027-01-19', 10), S('2027-02-09', 12)], at(d), {}); assert.equal(up.trend, 'up'); assert.equal(up.trendDiff, 2);
  assert.equal(P.diagnose([S('2027-01-19', 12), S('2027-02-09', 12)], at(d), {}).trend, 'flat');
  assert.equal(P.diagnose([S('2027-01-19', 13), S('2027-02-09', 12)], at(d), {}).trend, 'flat', '떨어져도 flat(변화 0 이하)');
  assert.equal(P.diagnose([S('2026-12-01', 10), S('2027-02-09', 12)], at(d), {}).trend, 'unknown', '70일 밖');
});

test('정체 = flat이고 그 사이 주 평균 운동일 3일 이상 — 운동을 덜 했으면 정체가 아니다', () => {
  const m = [S('2027-01-04', 12), S('2027-01-25', 12)], d = '2027-01-27';
  const days = k => { const out = []; for (let i = 1; i <= 21; i++) if (i % 7 < k) out.push(T(P.kadd('2027-01-04', i), 8)); return out; };
  assert.equal(P.diagnose([...m, ...days(3)], at(d), {}).plateau, true);
  assert.equal(P.diagnose([...m, ...days(2)], at(d), {}).plateau, false);
  assert.equal(P.chooseAction({ plateau: true }, 4, [], 12).action, 'moreset');
});

test('지침: 어제까지 이틀 연속 그날 최고 훈련 개수가 앞선 14일 중앙값의 80% 미만이면 쉬기 권함(하면 나눠서) · 하루 쉬었으면 아니다', () => {
  const base = [S('2027-01-01', 12), ...['2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05'].map(d => T(d, 10))];
  const tired = [...base, T('2027-01-07', 7), T('2027-01-08', 7)];
  const x = today(tired, '2027-01-09'); assert.equal(x.mode, 'tired'); assert.equal(x.kind, 'split'); assert.equal(x.count, 6); assert.equal(x.sets, 5);
  assert.deepEqual(P.card(x), { big: '오늘은 쉬어 가는 날', rx: '쉬기 권함 · 한다면 6개 × 5세트 나눠서', cue: '최근 이틀 개수가 평소보다 적었어요' });
  assert.notEqual(today(tired, '2027-01-10').mode, 'tired', '하루 쉬었다');
  assert.notEqual(today([...base, T('2027-01-07', 8), T('2027-01-08', 7)], '2027-01-09').mode, 'tired', '8 = 80%는 미만이 아니다');
  const r = [...base, ...[6, 7, 8, 9].map(h => T('2027-01-08', 10, { h }))], st = { rir: {} };
  r.slice(-3).forEach(x => { st.rir[x.id] = 0; }); assert.equal(P.diagnose(r, at('2027-01-09'), st).tired, 'rir');
  delete st.rir[r[r.length - 1].id]; assert.equal(P.diagnose(r, at('2027-01-09'), st).tired, null);
});

test('종류 돌리기: 힘 → 천천히 → 나눠서, 측정한 날은 힘, 힘의 날은 연달아 오지 않고, 저장한 날의 종류는 그날 안에서 그대로', () => {
  let h = [S('2027-01-04', 12)], st = {};
  const seen = [];
  for (const d of ['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10', '2027-01-11']) {
    const x = today(h, d, st); seen.push(x.kind);
    const r = T(d, x.count); st = P.load(st); st.days[d] = x.kind; h = h.concat(r);
    assert.equal(today(h, d, st, { h: 22 }).kind, x.kind, '저장 뒤에도 그날은 그대로');
    assert.equal(today(h, d, {}, { h: 22 }).kind, x.kind, '표시가 없어도 오늘 기록으로 바뀌지 않는다');
  }
  assert.deepEqual(seen, ['slow', 'split', 'power', 'slow', 'split', 'power', 'slow']);
  for (let i = 1; i < seen.length; i++) assert.ok(!(seen[i] === 'power' && seen[i - 1] === 'power'));
  // 쉬는 날이 끼어도 운동한 날 기준으로 돈다
  assert.equal(today(h, '2027-01-20', st).kind, 'split');
  // 오늘 측정해도 오늘의 종류·처방은 바뀌지 않는다(다음 날부터 새 R)
  const y = withKind(12, 'slow'), before = today(y.hist, y.d, y.state);
  const after = today([...y.hist, S(y.d, 15, 'test', { h: 9 })], y.d, y.state);
  assert.equal(after.kind, before.kind); assert.equal(after.count, before.count);
});

test('조절값 adj: 0개면 다음 세트부터 −1, 힘의 날 처방을 채우고 3개 이상 두 번이면 다음 힘의 날 +1, −3~+2에서 멈추고 새 측정이면 0', () => {
  const w = withKind(12, 'power'), d = w.d;
  const add = (n, r, k = 'power', dd = d, t = 10) => { const x = T(dd, n, { h: 8 + w.hist.length }); w.hist.push(x); w.state.tg = Object.assign({}, w.state.tg, { [x.id]: { t, k } }); w.state.rir = Object.assign({}, w.state.rir, { [x.id]: r }); return x; };
  add(10, 0); assert.equal(today(w.hist, d, w.state).count, 9);
  add(9, 0, 'power', d, 9); add(8, 0, 'power', d, 8); add(7, 0, 'power', d, 7); assert.equal(today(w.hist, d, w.state).adj, -3); assert.equal(today(w.hist, d, w.state).count, 7, '−3에서 멈춘다');
  const v = withKind(12, 'power', '2027-01-20');
  const put = (dd, n, r) => { const x = T(dd, n); v.hist.push(x); v.state.tg = Object.assign({}, v.state.tg, { [x.id]: { t: 10, k: 'power' } }); v.state.rir = Object.assign({}, v.state.rir, { [x.id]: r }); };
  v.hist[0] = S('2027-01-10', 12);
  put('2027-01-14', 10, 3); put('2027-01-14', 11, 3); // 같은 날 두 번: 다음 힘의 날부터 +1
  assert.equal(P.adjOf(P.clean(v.hist, '2027-01-14'), P.load(v.state), '2027-01-14', at('2027-01-10')), 0, '그날에는 아직 아니다');
  assert.equal(today(v.hist, v.d, v.state).adj, 1); assert.equal(today(v.hist, v.d, v.state).count, 11, '최대 R − 1');
  put('2027-01-15', 10, 3); put('2027-01-15', 10, 3); put('2027-01-16', 10, 3); put('2027-01-16', 10, 3);
  assert.equal(today(v.hist, v.d, v.state).adj, 2, '+2에서 멈춘다'); assert.equal(today(v.hist, v.d, v.state).count, 11);
  put('2027-01-17', 9, 3); put('2027-01-17', 10, 3); assert.equal(today(v.hist, v.d, v.state).adj, 2, '처방을 못 채운 세트가 끼면 연속이 끊긴다');
  v.hist.push(S('2027-01-18', 12)); assert.equal(today(v.hist, v.d, v.state).adj, 0, '새 측정이면 처음부터');
});

test('조금 모자란 세트(60% 이상) 뒤에는 그날만 1개 낮추고, 가벼운 세트(60% 미만)는 그대로', () => {
  const w = withKind(12, 'power'), add = n => { const x = T(w.d, n, { h: 8 + w.hist.length }); w.hist.push(x); w.state.tg = Object.assign({}, w.state.tg, { [x.id]: { t: 10, k: 'power' } }); };
  assert.equal(P.grade(10, 10), 'hit'); assert.equal(P.grade(6, 10), 'short'); assert.equal(P.grade(5, 10), 'light');
  add(6); assert.equal(today(w.hist, w.d, w.state).count, 9);
  w.hist.pop(); add(5); assert.equal(today(w.hist, w.d, w.state).count, 10);
  assert.equal(today(w.hist, P.kadd(w.d, 3), w.state).count >= 1, true);
});

test('되먹임 한 줄: 계획대로·조금 모자람·가벼운 세트, 숫자는 다음 처방 그대로, 깎아내리는 말 없음', () => {
  assert.equal(P.feedback({ n: 10, t: 10, next: 10, more: true }).text, '계획대로 해냈다 · 다음 세트도 10개');
  assert.equal(P.feedback({ n: 10, t: 10, next: 9, more: true }).text, '계획대로 해냈다 · 다음은 9개로');
  assert.equal(P.feedback({ n: 12, t: 10, next: 10, more: false }).text, '계획대로 해냈다 · 오늘 처방 완수');
  assert.equal(P.feedback({ n: 7, t: 10, next: 9, more: true }).text, '조금 모자람 · 다음은 9개로');
  assert.equal(P.feedback({ n: 5, t: 10, next: 10, more: true }).text, '가벼운 세트 · 힘이 남았다면 다음은 10개');
  const all = [0, 3, 5, 7, 10, 13].flatMap(n => [true, false].map(more => P.feedback({ n, t: 10, next: 9, more }).text));
  for (const s of all) assert.doesNotMatch(s, /실패|못했|부족하|약하|참아|①|②|③/);
});

test('우선순위: 통증 > 쉬는 날 > (밤) > 통증 뒤 질문 > 복귀 > 지침 > 측정 권유 > 평소', () => {
  const w = withKind(12, 'power', '2027-01-20'); w.hist[0] = S('2026-12-01', 12); // 측정 권유가 걸리는 힘의 날
  const base = today(w.hist, w.d, w.state); assert.equal(base.mode, 'measure');
  const pain = { ...w.state, pain: { start: w.d, until: w.d, part: 'elbow' } };
  assert.equal(today(w.hist, w.d, pain, { rest: true, back: true }).mode, 'pain');
  assert.equal(today(w.hist, w.d, w.state, { rest: true, back: true }).mode, 'rest');
  const ask = { ...w.state, pain: { start: '2027-01-17', until: '2027-01-19' } };
  assert.equal(today(w.hist, w.d, ask, { back: true }).mode, 'ask');
  assert.equal(today(w.hist, w.d, w.state, { back: true }).mode, 'back'); assert.equal(today(w.hist, w.d, w.state, { back: true }).count, 0, '복귀 개수는 index.html 기존 규칙');
  // 밤: 계획은 그대로(개수는 입력에 쓴다), 문구만 쉬라는 말
  const night = P.card(base, { night: true, nightText: '오늘은 여기까지. 잘 자야 강해진다.' });
  assert.deepEqual(night, { big: '오늘은 여기까지. 잘 자야 강해진다.', rx: '', cue: '' });
  assert.equal(P.card(today(w.hist, w.d, pain), { night: true }).big, '오늘은 쉬는 날', '통증이 밤보다 먼저');
  assert.equal(P.card(today(w.hist, w.d, w.state, { rest: true }), { night: true, rest: { text: '오늘은 휴가 · 1월 22일까지', sub: '' } }).rx, '오늘은 휴가 · 1월 22일까지');
});

test('통증: 운동 전 신고(3일·오늘만), 부위, 끝난 다음 날 질문, 연장, 괜찮아요 뒤 첫 운동일은 나눠서', () => {
  const d = '2027-01-20';
  let st = P.reportPain({}, d, 'elbow', 3);
  assert.deepEqual(st.pain, { start: d, until: '2027-01-22', part: 'elbow', ok: null }); assert.deepEqual(st.reports, [d]);
  assert.equal(P.reportPain({}, d, '', 1).pain.until, d); assert.equal(P.reportPain({}, d, 'nope', 1).pain.part, '');
  const w = withKind(12, 'power', d), x = today(w.hist, d, { ...w.state, pain: st.pain });
  assert.equal(x.mode, 'pain'); assert.equal(x.count, 0);
  assert.deepEqual(P.card(x), { big: '오늘은 쉬는 날', rx: '팔꿈치 통증 · 1월 22일까지', cue: '나아지면 아래 「이제 괜찮아요」를 눌러 주세요' });
  assert.equal(P.painNow(st, '2027-01-22').active, true); assert.equal(P.painNow(st, '2027-01-23').ask, true); assert.equal(P.painNow(st, '2027-01-23').active, false);
  assert.equal(P.painNow(st, '2027-01-31').ask, false, '일주일이 지나면 묻지 않는다');
  const more = P.painMore(st, '2027-01-23'); assert.equal(more.pain.until, '2027-01-25'); assert.equal(more.pain.start, d); assert.equal(P.painNow(more, '2027-01-24').active, true);
  const ok = P.painOk(st, '2027-01-23'); assert.equal(P.painNow(ok, '2027-01-23').ask, false); assert.equal(P.painNow(ok, '2027-01-23').active, false);
  const h = [S('2027-01-16', 12), T('2027-01-19', 10)], s2 = { days: { '2027-01-19': 'split' }, pain: ok.pain };
  assert.equal(today(h, '2027-01-23', s2).kind, 'split', '괜찮아요 뒤 첫 운동일'); assert.equal(today(h, '2027-01-23', { days: s2.days }).kind, 'power', '통증이 없었다면 힘의 날');
  const h2 = [...h, T('2027-01-23', 6)]; assert.equal(today(h2, '2027-01-24', { ...s2, days: { ...s2.days, '2027-01-23': 'split' } }).kind, 'power', '그다음은 다시 돌린다');
  // 질문 중에도 오늘 개수는 괜찮아요 뒤의 나눠서 개수
  const q = today(h, '2027-01-23', { days: s2.days, pain: st.pain }); assert.equal(q.mode, 'ask'); assert.equal(q.kind, 'split'); assert.equal(q.count, 6);
  assert.equal(P.card(q).big, '오늘은 몸 상태 확인');
  // 「이제 괜찮아요」를 쉬는 중에 누르면 바로 끝난다
  assert.equal(P.painNow(P.painOk(st, '2027-01-21'), '2027-01-21').active, false);
});

test('통증: 28일 안에 세 번째 신고이거나 이어서 14일을 넘기면 진료를 권한다(부상 휴가는 저절로 시작하지 않는다)', () => {
  let st = P.reportPain({}, '2027-01-01', '', 1); st = P.reportPain(st, '2027-01-10', '', 1);
  assert.equal(P.painNow(st, '2027-01-10').doctor, false);
  st = P.reportPain(st, '2027-01-20', 'shoulder', 3); assert.equal(P.painNow(st, '2027-01-20').doctor, true);
  assert.match(P.card({ mode: 'pain', pain: P.painNow(st, '2027-01-20') }).cue, /진료.*부상 휴가/);
  assert.equal(P.painNow(P.reportPain(P.reportPain({}, '2026-12-01', '', 1), '2026-12-20', '', 1), '2027-01-20').doctor, false);
  let long = P.reportPain({}, '2027-01-01', 'elbow', 3);
  for (let d = '2027-01-04'; d <= '2027-01-13'; d = P.kadd(d, 3)) long = P.painMore(long, d);
  assert.equal(long.pain.start, '2027-01-01'); assert.equal(P.painNow(long, '2027-01-13').doctor, false, '13일째까지는 아직');
  long = P.painMore(long, '2027-01-14'); assert.equal(P.painNow(long, '2027-01-14').doctor, false, '14일째는 아직(넘겨야 권한다)'); assert.equal(P.painNow(long, '2027-01-15').doctor, true, '이어서 14일 넘김');
  assert.equal(P.reportPain(long, '2027-01-15', '', 3).pain.start, '2027-01-01', '이어지는 신고는 처음 날을 지킨다');
});

test('예상: 범위는 R·달에 대해 단조, R 12 → 1개월 12~14·3개월 12~16, 6개월은 참고', () => {
  assert.deepEqual(P.forecast(12, null).rows.slice(0, 2), [{ m: 1, lo: 12, hi: 14 }, { m: 3, lo: 12, hi: 16 }]);
  for (let R = 1; R <= 40; R++) {
    const f = P.forecast(R, null), g = P.forecast(R + 1, null);
    for (let i = 0; i < 3; i++) { assert.ok(f.rows[i].lo >= R && f.rows[i].lo <= f.rows[i].hi); if (i) { assert.ok(f.rows[i].lo >= f.rows[i - 1].lo); assert.ok(f.rows[i].hi >= f.rows[i - 1].hi); } assert.ok(g.rows[i].lo >= f.rows[i].lo, `R${R} lo`); }
  }
  assert.equal(P.forecast(0, null), null);
  const hi = P.forecast(12, 5).rows[1], mid = P.forecast(12, 1).rows[1], plain = P.forecast(12, null).rows[1];
  assert.ok(hi.hi - hi.lo < plain.hi - plain.lo && mid.hi - mid.lo < plain.hi - plain.lo, '본인 속도를 섞으면 좁아진다');
  assert.deepEqual(hi, { m: 3, lo: 14, hi: 16 }); assert.deepEqual(mid, { m: 3, lo: 13, hi: 15 }); assert.equal(P.forecast(12, 5).personal, true);
});

test('본인 속도: 90일 측정 3번 이상·28일 이상일 때만, 0 이하면 숨기지 않고 flat', () => {
  assert.equal(P.slopeOf([S('2027-01-01', 10), S('2027-01-15', 11)], at('2027-02-01')), null);
  assert.equal(P.slopeOf([S('2027-01-01', 10), S('2027-01-10', 11), S('2027-01-20', 12)], at('2027-02-01')), null, '19일 간격');
  const up = P.slopeOf([S('2027-01-01', 10), S('2027-01-15', 11), S('2027-01-29', 12)], at('2027-02-01')); assert.ok(Math.abs(up - 2) < 1e-9);
  const flat = P.slopeOf([S('2027-01-01', 12), S('2027-01-15', 11), S('2027-01-29', 12)], at('2027-02-01')); assert.equal(flat, 0);
  assert.equal(P.forecast(12, 0).flat, true); assert.equal(P.forecast(12, -1).flat, true); assert.equal(P.forecast(12, -1).rows[1].lo, 12, '범위는 그대로 보인다');
});

test('목표: 기본은 다음 계급 문턱(18 위는 +3), 1~50 사이에서 바꿀 수 있고 닿으면 축하 + 다음 목표', () => {
  assert.deepEqual([0, 2, 3, 11, 12, 14, 15, 17, 18, 30, 49].map(R => P.goalOf(R, null).goal), [3, 3, 6, 12, 15, 15, 18, 18, 21, 33, 50]);
  assert.deepEqual(P.goalOf(12, 20), { goal: 20, custom: true, reached: null });
  assert.deepEqual(P.goalOf(12, 10), { goal: 15, custom: false, reached: 10 });
  for (const bad of [0, 51, 1.5, '20', null]) assert.equal(P.goalOf(12, bad).custom, false);
});

test('깨진 pu.plan은 버리고 기본값: 문자열·배열·이상한 값·__proto__', () => {
  for (const raw of [null, undefined, 'x', 5, [], { rir: [], tg: 'x', days: [1], pain: { start: 'nope' }, tried: {}, review: { week: 'x' }, aux: 3, goal: 99 }]) {
    const st = P.load(raw);
    assert.deepEqual(st, { goal: null, rir: {}, tg: {}, days: {}, pain: null, reports: [], tried: [], review: null, aux: {} });
    assert.equal(today([S('2027-01-04', 12)], '2027-01-05', raw).count, 7);
  }
  const st = P.load(JSON.parse('{"rir":{"__proto__":0,"a":2,"b":3},"tg":{"c":{"t":0,"k":"power"},"d":{"t":5,"k":"x"},"e":{"t":5,"k":"slow"}},"days":{"2027-02-30":"power","2027-01-01":"split","2027-01-02":"up"}}'));
  assert.deepEqual(st.rir, { b: 3 }); assert.deepEqual(st.tg, { e: { t: 5, k: 'slow' } }); assert.deepEqual(st.days, { '2027-01-01': 'split' });
  assert.equal(Object.getPrototypeOf(st.rir), Object.prototype);
  const many = {}; for (let i = 0; i < 80; i++) many['r' + i] = 1; assert.equal(Object.keys(P.load({ rir: many }).rir).length, 60, '최근 60개만');
  assert.deepEqual(Object.keys(P.prune({ days: { '2026-11-01': 'power', '2027-01-01': 'slow' }, aux: { '2026-11-01': { neg: 5 } } }, '2027-01-10').days), ['2027-01-01']);
});

test('지운 기록(훈련 0개)은 없는 것: 운동한 날·종류·꾸준함에 넣지 않는다 · 0개 측정은 측정이다', () => {
  const h = [S('2027-01-04', 12), T('2027-01-05', 0), T('2027-01-06', 0)];
  assert.equal(today(h, '2027-01-07').kind, 'slow', '지운 날은 운동한 날이 아니다');
  assert.equal(P.diagnose(h, at('2027-01-07'), {}).sets28, 1);
  assert.equal(P.diagnose([S('2027-01-04', 0)], at('2027-01-05'), {}).kind, 'zero');
  assert.equal(P.diagnose([S('2027-01-04', 9, 'test', { challenge: true })], at('2027-01-05'), {}).kind, 'first', '박자 도전은 실력에 넣지 않는다');
  assert.equal(P.diagnose([S('2027-01-04', 9, 'test', { up: 1, down: 1 })], at('2027-01-05'), {}).kind, 'first', '병 박자보다 빠르면 넣지 않는다');
  assert.equal(P.diagnose([S('2027-01-04', 9, 'test', { up: 1.5, down: 3 })], at('2027-01-05'), {}).R, 9, '부사관 박자도 병 박자 이상');
  assert.equal(P.diagnose([{ at: NaN, n: 5 }, { at: at('2027-01-04'), n: 'x' }, { at: at('2027-01-04'), n: 500 }, null, 7], at('2027-01-05'), {}).kind, 'first');
});

test('미래 시각(기기 시계 어긋남): 미래 날짜의 기록은 그날이 올 때까지 넣지 않는다 — 날마다 오늘 세트로 부풀지 않는다', () => {
  const h = [S('2027-01-04', 12), S('2027-03-01', 20), T('2027-03-01', 9)];
  for (const d of ['2027-01-05', '2027-01-06', '2027-02-28']) { const x = today(h, d); assert.equal(x.R, 12, d); assert.equal(x.done, 0, d); }
  assert.equal(today(h, '2027-01-05').kind, 'slow');
  assert.equal(P.diagnose(h, at('2027-03-02'), {}).R, 20, '그날이 지나면 들어간다');
  assert.equal(P.clean(h, '2027-01-05').length, 1);
  const sameDay = [S('2027-01-04', 12), T('2027-01-05', 7, { h: 23 })]; assert.equal(today(sameDay, '2027-01-05', {}, { h: 9 }).done, 1, '같은 날 안의 미래 시각은 오늘');
});

test('오늘 카드 문구: 큰 글 = 오늘 할 일, 처방 한 줄, 재촉은 작은 글 · 다 채우면 「힘의 날 완수」와 내일 · 덤 세트', () => {
  const w = withKind(12, 'power'), x = today(w.hist, w.d, w.state);
  assert.deepEqual(P.card(x, { push: '첫 칸이 비었다. 지금 10개.' }), { big: '오늘은 힘의 날', rx: '10개 × 3세트 · 2개 남기고 멈추기', cue: '첫 칸이 비었다. 지금 10개.' });
  const s = withKind(12, 'slow'), sp = withKind(12, 'split');
  assert.equal(P.card(today(s.hist, s.d, s.state)).rx, '7개 × 3세트 · 3~4초에 내려오기'); assert.equal(P.card(today(sp.hist, sp.d, sp.state)).rx, '6개 × 5세트 · 하루에 나눠서');
  assert.equal(P.card(today(s.hist, s.d, s.state)).big, '오늘은 천천히의 날'); assert.equal(P.card(today(sp.hist, sp.d, sp.state)).big, '오늘은 나눠서 하는 날');
  const done = [...w.hist, ...[9, 10, 11].map(h => T(w.d, 10, { h }))], y = today(done, w.d, w.state);
  assert.deepEqual(P.card(y, { xpSets: 3 }), { big: '힘의 날 완수', rx: '10개 × 3세트 · 2개 남기고 멈추기', cue: '내일은 천천히의 날이에요' });
  const half = [...sp.hist, ...[9, 10, 11].map(h => T(sp.d, 6, { h }))], z = today(half, sp.d, sp.state);
  assert.equal(P.card(z, { xpSets: 3 }).cue, '남은 2세트는 덤이에요 · 경험치는 하루 3세트까지'); assert.equal(P.card(z, { xpSets: 3 }).big, '오늘은 나눠서 하는 날');
  assert.equal(P.kindLine(x), '오늘은 힘의 날이에요'); assert.equal(P.kindLine(today([], w.d)), '');
  for (const c of [P.card(x), P.card(y), P.card(z)]) for (const v of Object.values(c)) assert.doesNotMatch(v, /[\u2460-\u24ff]/, '동그라미 숫자 금지');
});

test('주마다: 운동일 3일 미만 → 횟수부터(개수 −1, 하루 더), 지침 → 힘의 날 빼기, 정체 → 차례로, 늘고 있음 → 그대로', () => {
  assert.equal(P.chooseAction({}, 2, [], 12).action, 'freq'); assert.equal(P.chooseAction({ tired: 'drop' }, 4, [], 12).action, 'nopower');
  assert.equal(P.chooseAction({ trend: 'up' }, 4, [], 12).action, 'keep');
  let tried = [], seen = [];
  for (let i = 0; i < 4; i++) { const c = P.chooseAction({ plateau: true }, 4, tried, 12); seen.push(c.action); tried = c.tried; }
  assert.deepEqual(seen, ['moreset', 'slow5', 'retest', 'moreset'], 'R 15 미만은 무게를 건너뛴다');
  tried = []; seen = [];
  for (let i = 0; i < 4; i++) { const c = P.chooseAction({ plateau: true }, 4, tried, 16); seen.push(c.action); tried = c.tried; }
  assert.deepEqual(seen, ['moreset', 'slow5', 'weight', 'retest']);
  // 이번 주 바꿀 것이 처방에 들어간다
  const w = withKind(12, 'power', '2027-01-13'), wk = '2027-01-11', r = a => ({ ...w.state, review: { week: wk, action: a, closed: false } });
  assert.equal(today(w.hist, w.d, r('freq')).count, 9); assert.equal(today(w.hist, w.d, r('moreset')).sets, 4); assert.equal(today(w.hist, w.d, r('nopower')).kind, 'split');
  assert.equal(today(w.hist, w.d, r('retest')).mode, 'measure');
  const s = withKind(12, 'slow', '2027-01-13'); assert.equal(today(s.hist, s.d, { ...s.state, review: { week: wk, action: 'slow5' } }).how, '5초에 버티며 내려오기');
  const big = withKind(16, 'power', '2027-01-13'), wt = today(big.hist, big.d, { ...big.state, review: { week: wk, action: 'weight' } });
  assert.equal(wt.count, 10); assert.equal(wt.how, '2~3kg 달고 · 2개 남기고 멈추기');
});

test('지난주 돌아보기: 그 주 처음 한 번 정해 저장하고, 기록이 없던 사람에게는 없다 · 이번 주 할 일', () => {
  assert.equal(P.weekly({ hist: [], now: at('2027-01-11'), state: {} }).review, null);
  const h = [S('2027-01-04', 12), T('2027-01-05', 10), T('2027-01-07', 7), T('2027-01-08', 6)], st = { tg: {} };
  st.tg[h[1].id] = { t: 10, k: 'power' }; st.tg[h[2].id] = { t: 7, k: 'slow' }; st.tg[h[3].id] = { t: 6, k: 'split' };
  const r = P.weekly({ hist: h, now: at('2027-01-11', 8), state: st });
  assert.equal(r.changed, true); assert.equal(r.review.week, '2027-01-04'); assert.equal(r.review.days, 4); assert.equal(r.review.sets, 4); assert.equal(r.review.total, 35);
  assert.equal(r.review.planned, 3); assert.equal(r.review.hit, 3); assert.equal(r.review.action, 'keep');
  const again = P.weekly({ hist: [...h, T('2027-01-11', 5)], now: at('2027-01-13'), state: r.state }); assert.equal(again.changed, false); assert.equal(again.review.action, 'keep');
  const rare = P.weekly({ hist: [S('2027-01-05', 6)], now: at('2027-01-11'), state: {} });
  assert.equal(rare.review.action, 'freq'); assert.deepEqual(P.weekPlan({ hist: [], now: at('2027-01-11'), state: rare.state }, 1), { days: 2, goal: 6, done: 0, activeDays: 0 });
  assert.deepEqual(P.weekPlan({ hist: [...h, ...[8, 9, 10, 11].map(x => T('2027-01-12', 5, { h: x }))], now: at('2027-01-13'), state: r.state }, 4), { days: 3, goal: 9, done: 3, activeDays: 1 }, '하루 3세트까지 센다');
});

/* 12주 모의: 여러 회원 유형 */
const START = '2027-01-04';
const TYPES = {
  꾸준히: { max: 8, grow: 0.12, days: [1, 3, 5, 6], does: t => t, rir: () => 1 },
  다섯개만: { max: 12, grow: 0, days: [1, 2, 4, 5], does: () => 5, rir: () => null },
  정체12: { max: 12, grow: 0, days: [1, 2, 4, 5], does: t => t, rir: () => 1 },
  정체16: { max: 16, grow: 0, days: [1, 2, 4, 5], does: t => t, rir: () => 1 },
  주1회: { max: 6, grow: 0, days: [3], does: t => t, rir: () => 1 },
  넘치게: { max: 10, grow: 0.1, days: [1, 3, 5], does: t => t + 2, rir: () => 3 },
  지침: { max: 6, grow: 0, days: [1, 2, 3, 4, 5], does: t => Math.max(1, t - 3), rir: () => 0 },
  초보2: { max: 2, grow: 0.05, days: [1, 3, 5], does: t => t, rir: () => 1 },
  영개: { max: 0, grow: 0.08, days: [1, 3, 5], does: t => t, rir: () => 1 }
};
const runs = Object.fromEntries(Object.entries(TYPES).map(([k, m]) => [k, simulate(Object.assign({ start: START, weeks: 12 }, m))]));

test('12주 모의: 어떤 회원도 처방이 1개 미만·R 초과로 가지 않고, 그날의 종류가 하루 안에 바뀌지 않으며, 힘의 날이 연달아 오지 않는다', () => {
  for (const [k, r] of Object.entries(runs)) {
    const plans = r.log.filter(x => x.mode);
    for (const x of plans) if (x.count > 0) assert.ok(x.count >= 1 && x.count <= x.R, `${k} ${x.day} ${x.count}/${x.R}`);
    for (const x of r.log.filter(x => x.t != null)) assert.ok(x.t >= 1 && x.next >= 1, k);
    assert.equal(r.log.filter(x => x.kindChanged).length, 0, k);
    const kinds = plans.filter(x => x.mode === 'plan' || x.mode === 'measure' || x.mode === 'tired').map(x => x.kind);
    for (let i = 1; i < kinds.length; i++) assert.ok(!(kinds[i] === 'power' && kinds[i - 1] === 'power'), `${k} 힘의 날 연속`);
  }
});

test('12주 모의: 정체 회원에게 바꿀 것이 차례로 나온다(12개: 세트 더 → 5초 → 다시 재기, 16개: 무게까지)', () => {
  const seq = k => runs[k].log.filter(x => x.review && x.review !== 'keep').map(x => x.review);
  assert.deepEqual(seq('정체12').slice(0, 4), ['moreset', 'slow5', 'retest', 'moreset']);
  assert.deepEqual(seq('정체16').slice(0, 4), ['moreset', 'slow5', 'weight', 'retest']);
  assert.ok(runs.정체12.log.some(x => x.mode === 'measure'), '측정을 권한다');
  assert.ok(seq('꾸준히').length === 0, '늘고 있으면 그대로');
  assert.ok(seq('주1회').every(a => a === 'freq') && seq('주1회').length > 0, '주 1회는 횟수부터');
});

test('12주 모의: 5개씩만 하는 최고 12개 회원에게 「가벼운 세트」 되먹임이 실제로 나오고, 칸은 5/10이 된다', () => {
  const fb = runs.다섯개만.log.filter(x => x.fb);
  assert.ok(fb.some(x => x.fb === '가벼운 세트 · 힘이 남았다면 다음은 10개'));
  assert.ok(fb.filter(x => x.grade === 'light').length >= 10, '주마다 힘의 날마다');
  assert.ok(runs.다섯개만.log.filter(x => x.mode === 'plan').every(x => x.R === 12), 'R은 측정으로 정한다(5개 훈련으로 낮추지 않는다)');
});

test('12주 모의: 지치는 회원에게 쉬어 가는 날이, 0개 회원에게 첫 1개 준비 → 도전 → 처방이 나온다', () => {
  assert.ok(runs.지침.log.some(x => x.mode === 'tired'));
  const z = runs.영개.log.filter(x => x.mode).map(x => x.mode);
  assert.ok(z.indexOf('zero') >= 0 && z.indexOf('zeroReady') > z.indexOf('zero') && z.lastIndexOf('plan') > z.indexOf('zeroReady'));
});

test('plan.js는 화면·저장소·서버를 모르고, game.js·sync.js는 plan.js·pu.plan을 모른다', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'plan.js'), 'utf8');
  assert.doesNotMatch(src, /localStorage|document\.|window\.|fetch\(|PUSync|supabase/);
  for (const f of ['game.js', 'sync.js']) assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), /pu\.plan|PUPlan/);
  assert.doesNotMatch(src, /[\u2460-\u24ff]/);
});
