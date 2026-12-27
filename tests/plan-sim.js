// 12주 모의(시험 도우미 — 파일 이름이 .test.js가 아니라 따로 돌지 않는다). 앱의 저장 직후 절차(planAfterSave)와 같은 방식으로 pu.plan을 쌓는다
const P = require('../plan.js');
const kts = (d, h) => Date.parse(`${d}T${String(h).padStart(2, '0')}:00:00+09:00`);
// m: { start, max(진짜 실력), grow(운동일마다 늘어나는 양), days(요일 번호 배열, 0=일), does(처방 → 실제 개수), rir(처방·개수 → 답), weeks }
function simulate(m) {
  let hist = [], state = {}, seq = 0, maxNow = m.max;
  const log = [];
  for (let i = 0; i < (m.weeks || 12) * 7; i++) {
    const day = P.kadd(m.start, i), dow = new Date(Date.parse(day + 'T00:00:00Z')).getUTCDay();
    const now0 = kts(day, 8);
    const wk = P.weekly({ hist, now: now0, state }); if (wk.changed) state = wk.state;
    if (wk.review && dow === 1) log.push({ day, review: wk.review.action });
    if (!m.days.includes(dow)) continue;
    let h = 9;
    const save = (n, mode, p) => {
      const rec = { id: 's' + (++seq), at: kts(day, h++), n, up: 1.5, down: 1.5, mode };
      const st = P.load(state);
      if (n > 0 && !Object.prototype.hasOwnProperty.call(st.days, day)) st.days[day] = p.kind;
      if (mode === 'train' && n > 0 && p.count > 0 && ['plan', 'measure', 'tired'].includes(p.mode)) st.tg[rec.id] = { t: p.count, k: p.kind };
      hist = hist.concat(rec);
      const r = mode === 'train' && st.tg[rec.id] ? m.rir(st.tg[rec.id].t, n, maxNow) : null;
      if (r != null) st.rir[rec.id] = r;
      state = P.prune(st, day);
      return rec;
    };
    let p = P.today({ hist, now: kts(day, h), state });
    const first = p;
    log.push({ day, mode: p.mode, kind: p.kind, count: p.count, sets: p.sets, R: p.R, adj: p.adj });
    if (p.mode === 'first' || p.mode === 'measure' || p.mode === 'zeroReady') save(Math.floor(maxNow), 'test', p);
    if (p.mode === 'zero') { const st = P.load(state); st.aux[day] = { hang: true, neg: 5 }; state = st; }
    for (let k = p.mode === 'measure' ? 1 : 0; k < (p.sets || 3); k++) {
      p = P.today({ hist, now: kts(day, h), state });
      if (!(p.count > 0)) break;
      const n = m.does(p.count, maxNow, p), rec = save(n, 'train', p);
      const after = P.today({ hist, now: kts(day, h), state });
      log.push({ day, set: n, t: p.count, grade: P.grade(n, p.count), fb: P.feedback({ n, t: p.count, next: after.count, more: after.done < after.sets }).text, next: after.count, kindAfter: after.kind });
    }
    if (first.kind !== P.today({ hist, now: kts(day, 22), state }).kind) log.push({ day, kindChanged: true });
    maxNow += m.grow;
  }
  return { log, hist, state };
}
module.exports = { simulate, kts };
