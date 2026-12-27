// 나의 훈련 계획 — 계산만 한다(순수 함수, 화면·저장소를 건드리지 않는다). 설계: docs/superpowers/specs/2026-12-27-training-plan-design.md
// 근거: docs/research/2026-12-27-training-plan-rules.md(규칙), 2026-12-27-training-progress.json(향상 속도). 근거가 없는 숫자는 「설계값」이라고 적는다.
// 이 파일을 못 받아도 앱은 예전처럼 돈다(index.html이 PUPlan이 있을 때만 쓰고, 부를 때마다 try로 감싼다).
// 기록(hist)·경험치 규칙(game.js RULE_V2)은 바꾸지 않는다. 계획의 상태는 이 휴대폰의 pu.plan에만 있고 서버로 가지 않는다.
// 2026-12-27 독립 검토 반영: 완수는 처방을 채운 세트로 센다(개수만 채운 것을 칭찬하지 않는다), 쉬는 날을 만든다, 처방은 마지막 측정 − 1을 넘지 않는다.
(function (root) {
'use strict';
const H9 = 9 * 3600e3, DAY_MS = 864e5;
const kday = ts => new Date(ts + H9).toISOString().slice(0, 10);
const dms = d => Date.parse(d + 'T00:00:00Z');
const kadd = (d, n) => new Date(dms(d) + n * DAY_MS).toISOString().slice(0, 10);
const ddiff = (a, b) => Math.round((dms(b) - dms(a)) / DAY_MS);
const kweek = d => kadd(d, -((new Date(dms(d)).getUTCDay() + 6) % 7));
const validDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(dms(d)) && kadd(d, 0) === d;
const md = d => `${Number(d.slice(5, 7))}월 ${Number(d.slice(8))}일`;
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// 병 박자(game.js STATUSES[0]과 같다 — 시험이 대조한다). 이보다 빠른 박자의 측정은 실력(R)에 넣지 않는다. 부사관 박자(내려오기 3초)는 R에는 넣고 추세에는 넣지 않는다
const ENL = Object.freeze({ up: 1.5, down: 1.5, ncoDown: 3 });
const C = Object.freeze({
  window: 28,      // 지금 실력 R = 최근 28일 측정 최고
  measureEvery: 28,// 마지막 측정에서 28일이 지나면 측정을 권한다(설계값 — 검증된 주기는 못 찾음, 근거 7절)
  overR: 2,        // 힘의 날에 R 이상을 2번 하면 「이제 잴 때다」(설계값)
  trendGap: 21, trendSpan: 70, plateauDays: 3,
  adjMin: -3, adjMax: 2,
  tiredRatio: 0.8, tiredBase: 14, tiredMinDays: 3, tiredRir: 3, tiredSets: 4,
  shortRatio: 0.6, // 처방의 60% 이상이면 「조금 모자람」, 그 미만이면 「가벼운 세트」
  painDays: 3, painRepeat: 3, painWindow: 28, painLong: 14, askDays: 7, painMaxAhead: 30,
  keep: 60, keepDays: 30, auxNeed: 3,
  goalMax: 50, weekDays: 3, slots: 3,
  streakSplit: 4, streakRest: 5, // 4일 연속 운동한 다음 날은 힘의 날 대신 나눠서, 5일 연속 다음 날은 쉬는 날(한 번만 — 그날도 했으면 나눠서로, 5일 더 이으면 또). 설계값, 근거 6절
  dropRatio: 0.7, // 마지막 측정일 최고가 앞 측정일보다 30% 넘게 낮으면 처방은 낮은 값대로 하고 「많이 낮아요 · 다시 재 주세요」만 알린다(3차 확정 — 건너뛰지 않는다)
  floorRatio: 0.65, // 힘의 날 처방은 실력의 65%(올림) 밑으로 내려가지 않는다(거짓 「0개」 막기). 바닥에서 「0개」가 2번이면 다시 재기
  dayZeroMax: 2,
  fillRate: 0.5, fillMin: 3, lowerZero: 0.5 // 최근 2주 처방대로 한 세트가 절반 미만이면 개수 채우기, 그 답이 「0개」 위주면 처방 낮추기(설계값)
});
const KINDS = Object.freeze(['power', 'slow', 'split']);
const NAME = Object.freeze({ power: '힘의 날', slow: '천천히의 날', split: '나눠서 하는 날' });
const PARTS = Object.freeze({ elbow: '팔꿈치', shoulder: '어깨', wrist: '손목·손', other: '그 밖' });
const ACTIONS = Object.freeze(['freq', 'nopower', 'fill', 'lower', 'restpower', 'moreset', 'slow5', 'weight', 'retest', 'guard', 'keep']);
const PLATEAU = Object.freeze(['moreset', 'slow5', 'weight', 'retest']); // 정체 때 바꿀 것을 이 순서로 하나씩
const ACTION_TEXT = Object.freeze({
  freq: '횟수부터 · 개수는 1개 줄이고 하루 더',
  nopower: '이번 주는 힘의 날 빼기 · 그날은 나눠서',
  fill: '개수 채우기 · 세트를 줄여서라도 처방 개수를 채워요',
  lower: '처방 낮추기 · 이번 주는 1개씩 적게',
  moreset: '힘의 날 세트 하나 더(4세트)',
  slow5: '천천히의 날 내려오기를 5초로',
  weight: '힘의 날에 2~3kg 달기',
  retest: '다시 재기 · 다음 힘의 날에 측정',
  restpower: '하루 쉬고 힘의 날 하기',
  guard: '힘의 날 지키기 · 처방 개수를 꼭 채워요',
  keep: '그대로 · 지금처럼'
});
const REST_MODES = Object.freeze(['pain', 'rest', 'ask', 'weekfull', 'restday']); // 쉬는 동안: 주간 할 일·바꿀 것·「하루 더」를 보이지 않는다
const PLAN_MODES = Object.freeze(['plan', 'measure', 'tired']); // 처방(개수 × 세트)이 있는 날
const nextKind = k => (k === 'power' ? 'slow' : k === 'slow' ? 'split' : 'power');
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/* 저장 상태 pu.plan — 깨진 값은 버리고 기본값. 늘 새 객체를 돌려준다 */
function lastKeys(o, n, ok) {
  const out = {};
  if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
  const ks = Object.keys(o).filter(k => k && k !== '__proto__' && ok(o[k], k));
  for (const k of ks.slice(-n)) out[k] = o[k];
  return out;
}
function load(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const st = { goal: isInt(r.goal, 1, C.goalMax) ? r.goal : null };
  st.rir = lastKeys(r.rir, C.keep, v => v === 0 || v === 1 || v === 3);
  st.tg = {};
  for (const [k, v] of Object.entries(lastKeys(r.tg, C.keep, v => v && typeof v === 'object' && isInt(v.t, 1, 100) && KINDS.includes(v.k)))) st.tg[k] = { t: v.t, k: v.k };
  st.days = lastKeys(r.days, C.keepDays + 5, (v, k) => validDay(k) && KINDS.includes(v));
  const p = r.pain;
  st.pain = p && typeof p === 'object' && validDay(p.start) && validDay(p.until) && p.start <= p.until
    ? { start: p.start, until: p.until, part: own(PARTS, p.part) ? p.part : '', ok: validDay(p.ok) ? p.ok : null } : null;
  st.reports = Array.isArray(r.reports) ? [...new Set(r.reports.filter(validDay))].sort().slice(-10) : [];
  st.tried = Array.isArray(r.tried) ? [...new Set(r.tried.filter(a => PLATEAU.includes(a)))] : [];
  const v = r.review;
  st.review = v && typeof v === 'object' && validDay(v.week) && ACTIONS.includes(v.action) ? { week: v.week, action: v.action, closed: v.closed === true } : null;
  st.aux = {};
  for (const [k, a] of Object.entries(lastKeys(r.aux, C.keepDays, (a, k) => validDay(k) && a && typeof a === 'object'))) st.aux[k] = { hang: a.hang === true, neg: a.neg === 3 || a.neg === 5 ? a.neg : 0 };
  st.zeroTry = validDay(r.zeroTry) ? r.zeroTry : null; // 0개 회원이 첫 1개 도전에 실패한 날(측정 0개는 기록에 남지 않아 여기 적는다)
  return st;
}
// 오래된 날짜 표시는 지운다(저장 직전에 부른다). rir·tg는 개수로 자른다(load)
function prune(state, today) {
  const st = load(state), cut = kadd(today, -C.keepDays);
  for (const k of Object.keys(st.days)) if (k < cut) delete st.days[k];
  for (const k of Object.keys(st.aux)) if (k < cut) delete st.aux[k];
  st.reports = st.reports.filter(d => d >= kadd(today, -C.painWindow));
  return st;
}

/* 기록 정리: 지운 기록(훈련 0개)·깨진 기록은 뺀다. 미래 날짜의 기록(기기 시계 어긋남)은 그날이 올 때까지 넣지 않는다 —
   오늘로 당겨 세면 그날이 올 때까지 날마다 「오늘 한 세트」가 되어 진행이 부풀었다(game.js 오늘 칸도 그 날짜로 센다). 같은 날 안의 미래 시각은 그대로 오늘이다 */
function clean(hist, today) {
  const out = [];
  for (const h of Array.isArray(hist) ? hist : []) {
    if (!h || typeof h !== 'object' || !Number.isFinite(h.at)) continue;
    const n = Number(h.n), test = (h.mode || 'test') === 'test';
    if (!Number.isFinite(n) || n < 0 || n > 100 || (!test && n === 0)) continue;
    const d = kday(h.at);
    if (d > today) continue;
    const plain = test && !h.challenge && Number(h.up) >= ENL.up && Number(h.down) >= ENL.down;
    out.push({ id: String(h.id || ''), at: h.at, n, test, plain, enl: plain && Number(h.down) < ENL.ncoDown, day: d });
  }
  return out.sort((a, b) => a.at - b.at);
}
const median = a => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// 같은 날 측정은 그날 최고 하나로(key = 'plain' 또는 같은 박자끼리 비교할 때 'enl')
function measureDays(L, key = 'plain') {
  const by = new Map();
  for (const x of L) if (x[key]) by.set(x.day, Math.max(by.has(x.day) ? by.get(x.day) : -1, x.n));
  return [...by].map(([day, n]) => ({ day, n })).sort((a, b) => (a.day < b.day ? -1 : 1));
}
// 오늘 전까지 이어서 운동한 날 수(어제부터 거꾸로, 달력 날짜 기준)
function streakOf(L, today) {
  const act = new Set(L.filter(x => x.n > 0 && x.day < today).map(x => x.day));
  let n = 0; for (let d = kadd(today, -1); act.has(d); d = kadd(d, -1)) n++;
  return n;
}

/* 진단(설계 1절). 계획은 그날 안에서 바뀌지 않게 오늘 전의 측정으로 정한다 — 오늘 처음 잰 사람만 오늘 측정을 쓴다.
   지금 실력 R = 언제나 마지막 측정일의 그날 최고(병 박자끼리 — 부사관 박자 측정은 쓰지 않는다. 병 박자 측정이 없을 때만 다른 박자).
   가볍게 잰 측정을 건너뛰던 규칙은 없앴다(3차 검토: 쉬고 돌아와 7개를 잰 사람에게 10개를 처방했다). 앞 측정일보다 30% 넘게 낮으면 dropped로 알리기만 한다 */
function diagnose(hist, now, state) {
  const st = load(state), today = kday(now), L = clean(hist, today);
  const pick = key => { const all = L.filter(x => x[key]), pr = all.filter(x => x.day < today); return pr.length ? pr : all; };
  const enl = pick('enl'), base = enl.length ? enl : pick('plain'), prior = base.filter(x => x.day < today);
  const act = L.filter(x => x.n > 0 && ddiff(x.day, today) < C.window);
  const days28 = new Set(act.map(x => x.day)).size, tgs = act.filter(x => !x.test && own(st.tg, x.id));
  const out = { today, kind: 'first', R: 0, lastN: 0, stale: false, staleDay: null, lastDay: null, lastAt: 0, resetAt: 0, days28, sets28: act.length,
    planned28: tgs.length, hit28: tgs.filter(x => x.n >= st.tg[x.id].t).length, trend: 'unknown', trendDiff: 0, plateau: false, tired: null };
  if (!base.length) return out;
  const last = base[base.length - 1], days = measureDays(base, 'plain');
  // 조절값을 처음으로 돌리는 측정일: 앞 측정일 이상인 날만(내려간 측정은 조절값을 지우지 않는다 — 처방은 상한이 낮춘다)
  let resetDay = days[0].day;
  for (let i = 1; i < days.length; i++) if (days[i].n >= days[i - 1].n) resetDay = days[i].day;
  const lastM = days[days.length - 1], prevM = days.length > 1 ? days[days.length - 2] : null;
  out.R = lastM.n; out.lastN = lastM.n; out.realDay = lastM.day; out.dropped = !!prevM && lastM.n < C.dropRatio * prevM.n;
  // 4차: 오늘 같은 박자로 잰 것이 앞 실력보다 낮으면 오늘 남은 세트부터 그 값으로(상한 = 오늘 그날 최고 − 1). 더 높으면 오늘 처방은 그대로(내일부터)
  const todayM = prior.length ? measureDays((enl.length ? L.filter(x => x.enl) : L.filter(x => x.plain)).filter(x => x.day === today), 'plain')[0] : null;
  if (todayM && todayM.n >= 1 && todayM.n < lastM.n) { out.dropped = todayM.n < C.dropRatio * lastM.n; out.R = todayM.n; out.lastN = todayM.n; out.realDay = today; }
  // 「4주가 지났어요」는 어느 박자로든 4주 안에 쟀으면 띄우지 않는다(부사관 박자만 재는 회원)
  const anyLast = L.filter(x => x.plain && (x.day < today || !prior.length)).map(x => x.day).sort().pop() || last.day;
  out.stale = ddiff(anyLast, today) >= C.window; out.staleDay = out.stale ? last.day : null; out.lastDay = anyLast > last.day ? anyLast : last.day; out.lastAt = last.at;
  out.resetAt = Math.max(...base.filter(x => x.day === resetDay).map(x => x.at));
  out.kind = out.R > 0 ? 'ok' : 'zero';
  // 추세: 같은 박자(병 박자, 도전 제외)끼리, 최근 70일 안에서 21일 이상 떨어진 두 측정(그날 최고)의 차이
  const ms = measureDays(L.filter(x => x.day < today || !prior.length), 'enl').filter(m => ddiff(m.day, today) < C.trendSpan);
  if (ms.length >= 2) {
    const b = ms[ms.length - 1], a = [...ms].reverse().find(m => ddiff(m.day, b.day) >= C.trendGap);
    if (a) {
      out.trendDiff = b.n - a.n; out.trend = out.trendDiff > 0 ? 'up' : out.trendDiff < 0 ? 'down' : 'flat';
      const span = ddiff(a.day, b.day), active = new Set(L.filter(x => x.n > 0 && x.day > a.day && x.day <= b.day).map(x => x.day)).size;
      out.plateau = out.trendDiff <= 0 && active / (span / 7) >= C.plateauDays;
    }
  }
  out.tired = tiredOf(L, st, today);
  return out;
}
// 지침: 어제 운동했고, 운동한 날 기준 최근 이틀이 모두 「낮은 날」이거나, 최근 4세트 중 3번 이상 「0개 남음」. 하루라도 쉬었으면 보지 않는다.
// 낮은 날: 처방이 있던 세트가 있는 날은 처방 대비로만 본다(그날 최고 비율이 80% 미만) — 처방대로 줄어든 개수는 지친 것이 아니다.
// 처방이 없던 날은 앞선 14일의 처방 없던 날 최고 개수의 중앙값과 견준다(처방 이전 기록과 처방 있는 기록을 섞지 않는다)
function tiredOf(L, st, today) {
  const before = L.filter(x => x.n > 0 && x.day < today), days = [...new Set(before.map(x => x.day))].sort();
  if (!days.length || days[days.length - 1] !== kadd(today, -1)) return null;
  const tr = before.filter(x => !x.test), tgd = x => own(st.tg, x.id);
  // 그날 점수: 처방이 있던 날은 처방 대비 비율(그날 최고), 없던 날은 최고 개수. 같은 종류의 앞선 14일 점수 중앙값의 80% 미만이면 「낮은 날」 —
  // 늘 처방보다 적게 하는 사람은 그것이 평소라 지친 것으로 보지 않는다(그런 사람에게는 주간 「개수 채우기」가 간다)
  // 처방 대비 비율은 1.0에서 자른다(처방보다 많이 하던 사람이 처방대로 한 날은 지친 날이 아니다)
  const score = d => { const sets = tr.filter(x => x.day === d), p = sets.filter(tgd); return sets.length ? { pres: p.length > 0, v: p.length ? Math.min(1, Math.max(...p.map(x => x.n / st.tg[x.id].t))) : Math.max(...sets.map(x => x.n)) } : null; };
  const low = d => {
    const s = score(d); if (!s) return false;
    const prev = [...new Set(tr.filter(x => x.day < d && ddiff(x.day, d) <= C.tiredBase).map(x => x.day))].map(score).filter(x => x && x.pres === s.pres).map(x => x.v);
    return prev.length >= C.tiredMinDays && s.v < C.tiredRatio * median(prev);
  };
  if (days.length >= 2 && low(days[days.length - 2]) && low(days[days.length - 1])) return 'drop';
  const last4 = tr.slice(-C.tiredSets);
  if (last4.length === C.tiredSets && last4.filter(x => st.rir[x.id] === 0).length >= C.tiredRir) return 'rir';
  return null;
}

/* 그날의 종류: 운동한 날마다 힘 → 천천히 → 나눠서. 저장한 날(pu.plan.days)은 그 종류로 고정이고, 표시가 없는 날(다른 휴대폰)은
   측정한 날이면 힘, 아니면 앞날의 다음 것. 오늘은 오늘 전의 날로만 정하므로 세트를 저장해도 바뀌지 않는다.
   통증 뒤(「괜찮아요」 또는 답 없이 끝남) 첫 운동일은 나눠서 하는 날, 최대 측정 다음 날은 힘의 날이 아니다 */
function kindOf(L, st, today) {
  if (own(st.days, today)) return st.days[today];
  const days = [...new Set(L.filter(x => x.n > 0 && x.day < today).map(x => x.day))].sort(), mday = new Set(L.filter(x => x.plain && x.n > 0).map(x => x.day));
  let k = null;
  for (const d of days) k = own(st.days, d) ? st.days[d] : mday.has(d) ? 'power' : k == null ? 'power' : nextKind(k);
  const p = st.pain, back = p ? (p.ok || (p.until < today ? kadd(p.until, 1) : null)) : null;
  if (back && back <= today && !days.some(d => d >= back)) return 'split';
  const out = k == null ? 'power' : nextKind(k);
  const firstBack = back && days.find(d => d >= back); // 통증 뒤 나눠서 하는 날 다음 운동일은 힘의 날이 아니라 천천히
  return out === 'power' && (mday.has(kadd(today, -1)) || (firstBack && firstBack === days[days.length - 1])) ? 'slow' : out;
}
// 조절값 adj(힘의 날에만 쓴다): 조절값을 처음으로 돌린 측정(resetAt) 뒤의 훈련 세트 답으로 정한다(저장하지 않고 늘 다시 센다).
// 「0개」면 −1(바로 다음 힘의 세트부터), 힘의 날에 처방을 채우고 「3개 이상」이 2세트 연속이면 +1(오늘 세트로 생긴 +1은 내일부터). −3~+2, −3에서도 같은 방법으로 1씩 회복한다
function adjOf(L, st, today, fromAt) {
  let adj = 0, streak = 0;
  for (const x of L) {
    if (x.test || x.n <= 0 || x.at <= fromAt) continue;
    const r = own(st.rir, x.id) ? st.rir[x.id] : null, tg = own(st.tg, x.id) ? st.tg[x.id] : null;
    if (r === 0) { adj = Math.max(C.adjMin, adj - 1); streak = 0; continue; }
    if (!tg || tg.k !== 'power') continue;
    if (r === 3 && x.n >= tg.t) { if (++streak >= 2) { if (x.day < today) adj = Math.min(C.adjMax, adj + 1); streak = 0; } }
    else streak = 0;
  }
  return adj;
}
const grade = (n, t) => (n >= t ? 'hit' : n >= C.shortRatio * t ? 'short' : 'light');

// 종류별 처방(설계 2절 표). 나눠서는 R의 50%를 넘지 않는다. act = 이번 주에 바꿀 것
function rxOf(kind, R, act) {
  const fill = act === 'fill';
  if (kind === 'power') {
    if (act === 'weight' && R >= 15) return { count: Math.round(R * 0.6), sets: 3, how: '2~3kg 달고 · 2개 남기고 멈추기', weight: true };
    return { count: R <= 2 ? 1 : R <= 5 ? R - 1 : R <= 14 ? R - 2 : R - 3, sets: act === 'moreset' ? 4 : fill ? 2 : 3, how: '2개 남기고 멈추기' };
  }
  if (kind === 'slow') {
    const how = act === 'slow5' || R <= 2 ? '5초에 버티며 내려오기' : R <= 5 ? '3초에 내려오기' : '3~4초에 내려오기';
    return { count: R <= 2 ? 1 : R <= 5 ? Math.ceil(R * 0.6) : Math.round(R * 0.6), sets: fill ? 2 : 3, how };
  }
  return { count: Math.max(1, Math.floor(R / 2)), sets: fill ? 3 : 5, how: '하루에 나눠서' };
}

/* 통증(설계 3절). 끝날이 오늘 + 30일보다 먼 값은 버린다(손댄 값·깨진 값) */
function painOf(st, today) { const p = st.pain; return p && p.until <= kadd(today, C.painMaxAhead) ? p : null; }
function painNow(state, today) {
  const st = load(state), p = painOf(st, today);
  const reps = st.reports.filter(d => d <= today && ddiff(d, today) < C.painWindow).length;
  if (!p || p.ok) return { active: false, ask: false, doctor: false, reps };
  const active = today >= p.start && today <= p.until, ask = today > p.until && ddiff(p.until, today) <= C.askDays;
  const long = ddiff(p.start, today) + 1 > C.painLong; // 실제로 이어진 날 수(연장으로 정한 끝날이 아니라 오늘까지)
  return { active, ask, until: p.until, part: p.part, start: p.start, doctor: (active || ask) && (reps >= C.painRepeat || long), reps };
}
// 「아파요」 신고: days = 3(3일 쉬기) 또는 1(오늘만). 이어지는 통증(전 신고가 어제 이후까지)이면 처음 날을 그대로 둔다. 같은 날 신고는 한 번으로 센다
function reportPain(state, today, part, days) {
  const st = load(state), p = painOf(st, today), n = days === 1 ? 1 : C.painDays;
  const cont = p && !p.ok && p.until >= kadd(today, -1);
  st.pain = { start: cont ? p.start : today, until: kadd(today, n - 1), part: own(PARTS, part) ? part : (cont ? p.part : ''), ok: null };
  if (cont && p.until > st.pain.until) st.pain.until = p.until;
  st.reports = [...new Set([...st.reports.filter(d => ddiff(d, today) < C.painWindow), today])].sort();
  return st;
}
// 「괜찮아요」: 쉬는 날·질문을 끝낸다. 오늘 이미 세트를 저장해 종류가 고정됐어도 오늘은 나눠서 하는 날로 바꾼다(다음 운동일은 그다음 종류)
function painOk(state, today) {
  const st = load(state); if (!st.pain) return st;
  st.pain = Object.assign({}, st.pain, { ok: today });
  if (own(st.days, today)) st.days[today] = 'split';
  return st;
}
function painMore(state, today) {
  const st = load(state); if (!st.pain) return st;
  st.pain = Object.assign({}, st.pain, { until: kadd(today, C.painDays - 1), ok: null });
  return st;
}

/* 이번 주에 바꿀 것(설계 3절 주마다). review는 그 주 한 번 정해 저장한다 */
function weekAction(state, today) { const st = load(state), wk = kweek(today); return st.review && st.review.week === wk ? st.review.action : null; }
// o: { hadRest(지난주에 쉬는 날이 있었나), planned·hits·answered·zeros(최근 2주 처방 세트와 답), noPower(지난주 3일 넘게 운동했는데 힘의 날이 없었다) }
// 3차: 줄고 있는 회원에게는 「그대로」를 고르지 않는다(주 3일 미만이면 횟수부터, 다른 규칙이 없으면 힘의 날 지키기)
function chooseAction(dg, lastDays, tried, R, o = {}) {
  const down = dg.trend === 'down' || o.slope < 0; // 3주 추세가 아직 없어도(측정 간격이 들쭉날쭉) 석 달 기울기가 내려가면 줄고 있는 회원이다
  if (lastDays < 3 && (!o.hadRest || down)) return { action: 'freq', tried };
  if (dg.tired) return { action: 'nopower', tried };
  if ((o.planned || 0) >= C.fillMin && o.hits / o.planned < C.fillRate)
    return { action: (o.answered || 0) >= C.fillMin && o.zeros / o.answered >= C.lowerZero ? 'lower' : 'fill', tried };
  if (o.noPower) return { action: 'restpower', tried }; // 매일 하는 회원: 이어서 운동해 힘의 날이 한 번도 없었다
  if (dg.plateau) {
    const list = PLATEAU.filter(a => a !== 'weight' || R >= 15), left = list.filter(a => !tried.includes(a));
    const a = left.length ? left[0] : list[0];
    return { action: a, tried: left.length ? [...tried, a] : [a] };
  }
  return { action: down ? 'guard' : 'keep', tried };
}

/* 오늘의 처방(설계 2절). 입력: hist, now, state(pu.plan), rest(부상 휴가·휴가권 날), back(복귀 첫 주), weekFull(이번 주 경험치 5일을 채웠고 오늘은 그 밖).
   돌려줌 { mode, kind, name, count, sets, how, R, dg, done, hits, ... }.
   mode 우선순위: pain > rest > weekfull > restday > ask > back > first·zero > tired > measure > plan.
   count는 훈련 입력에 쓸 개수(처방이 없으면 0) — index.html todaySuggest가 이 값을 한 곳에서 받는다. 밤은 문구만 바꾸므로 여기서 보지 않는다 */
function today(input) {
  const { hist, now, rest, back, weekFull } = input || {}, st = load(input && input.state), day = kday(now), L = clean(hist, day);
  const dg = diagnose(hist, now, st), pain = painNow(st, day), act = weekAction(st, day), streak = streakOf(L, day);
  const todaySets = L.filter(x => x.n > 0 && x.day === day), locked = own(st.days, day);
  // 쉬는 날 권고는 한 번만: 5일 연속 다음 날(그날도 했으면 다음 날부터는 나눠서, 5일 더 이으면 또), 주 5일을 채운 첫날(그 뒤에도 했으면 나눠서 + 「경험치 0」)
  const restAgain = streak >= C.streakRest && (streak - C.streakRest) % (C.streakRest + 1) === 0;
  const wk = kweek(day), weekBefore = new Set(L.filter(x => x.n > 0 && x.day >= wk && x.day < day).map(x => x.day)).size;
  const weekRest = !!weekFull && weekBefore <= 5, xpZero = !!weekFull && !weekRest;
  let kind = kindOf(L, st, day);
  // 첫 세트를 저장해 그날 종류(나눠서)가 고정된 뒤에도 같은 판단을 유지한다(4차: 측정을 저장하면 구성·작은 글이 바뀌던 것) — 고정 전 종류로 본다
  const natural = locked ? kindOf(L, Object.assign({}, st, { days: Object.fromEntries(Object.entries(st.days).filter(([d]) => d !== day)) }), day) : kind;
  const streakSplit = (!locked || st.days[day] === 'split') && (streak > C.streakRest || (natural === 'power' && streak >= C.streakSplit)); // 이어서 운동해 나눠서가 된 날(「하루 쉬면 힘의 날이 돌아와요」)
  if (!locked && (xpZero || streakSplit || (kind === 'power' && act === 'nopower'))) kind = 'split';
  if (pain.ask && !locked && !todaySets.length) kind = 'split'; // 「괜찮아요」라고 하면 나눠서로 시작하므로 미리 그 개수로
  const out = { day, mode: 'plan', kind, name: NAME[kind], count: 0, sets: C.slots, how: '', R: dg.R, dg, pain, action: act, adj: 0, weekAdj: 0, streak, tomorrow: '', xpZero, streakSplit };
  out.measured = todaySets.some(x => x.plain);
  const tr = todaySets.filter(x => !x.test);
  out.done = tr.length;
  out.auxToday = own(st.aux, day) ? st.aux[day] : { hang: false, neg: 0 };
  out.painToday = st.reports.includes(day) && !(st.pain && st.pain.ok === day); // 오늘 「아파요」를 눌렀다(같은 날 「괜찮아요」를 눌렀으면 아니다)
  const ok = dg.kind === 'ok', R = dg.R, hi = Math.max(1, R - 1); // 처방 상한: 1개 이상, 지금 실력(마지막 측정일 최고) − 1 이하
  const split = ok ? clamp(rxOf('split', R, act).count, 1, hi) : 0;
  // 처방 표시가 없는 세트(다른 휴대폰·배포 전 판)는 그날 처방 개수 이상이면 채운 것으로 센다
  const countHits = t => tr.filter(x => (own(st.tg, x.id) ? x.n >= st.tg[x.id].t : x.n >= t)).length;
  out.hits = countHits(Infinity);
  if (pain.active) { out.mode = 'pain'; return out; }
  if (rest) { out.mode = 'rest'; return out; }
  // 계획이 쉬라고 한 날: 입력 처음 값은 0, 그래도 한 세트를 하면 나눠서 처방(restT) 대비로 평가한다
  if (weekRest) { Object.assign(out, { mode: 'weekfull', restT: split, kind: 'split', name: NAME.split }); return out; }
  if (restAgain) { Object.assign(out, { mode: 'restday', restT: split, kind: 'split', name: NAME.split }); return out; }
  if (ok) {
    const rx = rxOf(kind, R, act), floor = Math.max(1, Math.min(hi, Math.ceil(R * C.floorRatio), rx.count - 1)); // 바닥: 실력의 65% 올림, 단 「0개」에 1개는 낮아지게(원래 처방 − 1까지)
    out.weekAdj = act === 'freq' || act === 'lower' ? -1 : 0;
    let count = rx.count + out.weekAdj;
    if (kind === 'power') { out.adj = adjOf(L, st, day, dg.resetAt); count = rx.weight ? count + out.adj : Math.max(count + out.adj, floor); } // 거짓 「0개」로 바닥 밑까지 내려가지 않는다(무게를 단 날은 따로)
    else count -= Math.min(C.dayZeroMax, tr.filter(x => st.rir[x.id] === 0).length); // 천천히·나눠서: 오늘 「0개」면 그날 남은 세트만 1개씩(최대 2)
    Object.assign(out, { count: clamp(count, 1, hi), sets: rx.sets, how: rx.how, weight: !!rx.weight, floor });
    out.hits = countHits(out.count);
  }
  if (pain.ask) { out.mode = 'ask'; return out; } // 개수는 「괜찮아요」 뒤의 나눠서 하는 날 것
  if (back) { out.mode = 'back'; out.count = 0; return out; } // 복귀 첫 주 개수는 index.html todaySuggest의 기존 규칙(최고의 절반)
  if (dg.kind === 'first') { out.mode = 'first'; return out; }
  if (dg.kind === 'zero') {
    const from = [dg.lastDay, st.zeroTry].filter(Boolean).sort().pop(); // 도전에 실패했으면 그 뒤의 5초 성공을 다시 센다
    const ok5 = Object.entries(st.aux).filter(([d, a]) => a.neg === 5 && d <= day && d > from && ddiff(d, day) < C.keepDays).length;
    const since = L.some(x => !x.test && x.n > 0 && x.at > dg.lastAt && (!st.zeroTry || x.day > st.zeroTry));
    out.mode = ok5 >= C.auxNeed || since ? 'zeroReady' : 'zero'; out.aux5 = ok5;
    return out;
  }
  if (dg.tired && (!locked || st.days[day] === 'split')) {
    const s = rxOf('split', R, act);
    Object.assign(out, { mode: 'tired', kind: 'split', name: NAME.split, count: clamp(s.count + out.weekAdj, 1, hi), sets: s.sets, how: s.how });
    out.hits = countHits(out.count);
  } else if (kind === 'power' || (streakSplit && (dg.stale || (dg.lastDay && ddiff(dg.lastDay, day) >= C.measureEvery)))) { // 매일 하는 회원: 4주가 지나면 나눠서 날에도 다시 재기
    const since = dg.lastDay ? ddiff(dg.lastDay, day) : Infinity;
    const overR = L.filter(x => !x.test && x.at > dg.lastAt && x.day < day && own(st.tg, x.id) && st.tg[x.id].k === 'power' && x.n >= R).length;
    const measuredWeek = L.some(x => x.plain && x.n > 0 && x.day >= kweek(day) && x.day < day);
    // 바닥에 닿았는데도 「0개」가 2번이면 더 낮추지 않고 다시 재기
    const floorZeros = L.filter(x => !x.test && x.at > dg.resetAt && own(st.tg, x.id) && st.tg[x.id].k === 'power' && st.tg[x.id].t <= out.floor && st.rir[x.id] === 0).length;
    const why = dg.stale || since >= C.measureEvery ? 'old' : overR >= C.overR ? 'over' : floorZeros >= 2 ? 'floor' : act === 'retest' && !measuredWeek ? 'retest' : '';
    if (why) { out.mode = 'measure'; out.why = why; out.sets = C.slots; if (out.measured) { out.done += 1; out.hits += 1; } }
  }
  out.weekDaysAfter = weekBefore + (todaySets.length || PLAN_MODES.includes(out.mode) ? 1 : 0);
  out.tomorrow = tomorrowOf(out, act);
  return out;
}
// 내일 할 일(완수했을 때 작은 글): 오늘이 운동한 날이 된다고 보고 종류를 돌린다. 이번 주 「힘의 날 빼기」·연속 운동 규칙을 함께 본다
function tomorrowOf(p, act) {
  const t = kadd(p.day, 1), sameWeek = kweek(t) === kweek(p.day), streak = p.streak + 1;
  if (streak >= C.streakRest && (streak - C.streakRest) % (C.streakRest + 1) === 0) return '쉬는 날';
  if (sameWeek && p.weekDaysAfter === 5) return '쉬는 날'; // 오늘로 이번 주 5일을 채운다
  let k = nextKind(p.kind);
  if (streak > C.streakRest) k = 'split';
  if (k === 'power' && ((act === 'nopower' && sameWeek) || streak >= C.streakSplit || p.mode === 'measure')) k = p.mode === 'measure' ? 'slow' : 'split';
  return NAME[k];
}

/* 종류에 맞는 재촉(천천히·나눠서). 힘의 날은 index.html이 quotes.js pushLine을 넘긴다. 같은 날 같은 칸이면 같은 문장 */
const KIND_PUSH = Object.freeze({
  slow: { start: ['오늘은 천천히. 내려올 때 끝까지 버텨라.', '서두르지 마라. 천천히가 오늘의 힘이다.'], mid: ['한 개씩, 끝까지 버티며 내려와라.', '숨을 고르고, 다음 칸도 천천히.'], last: ['마지막 칸. 끝까지 천천히 내려와라.'] },
  split: { start: ['가볍게 한 세트. 나머지는 이따가.', '깔끔하게 한 세트, 쉬었다가 또.'], mid: ['쉬었다 왔나. 가볍게 한 세트 더.', '오늘은 나눠서. 무리 없이 다음 칸.'], last: ['마지막 한 세트. 가볍게 끝내라.'] }
});
function kindPush(kind, done, sets, day) {
  const L = KIND_PUSH[kind]; if (!L) return '';
  const list = done === 0 ? L.start : done >= sets - 1 ? L.last : L.mid, k = [...String(day)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, done);
  return list[k % list.length];
}

/* 오늘 카드 문구 { big, rx, cue } — 큰 글 = 오늘 할 일, 처방 = 굵은 한 줄, 재촉은 작은 글.
   p = today() 결과, o: { night, nightText, push(힘의 날 재촉 한 줄), slots, rest{text,sub}, backSg, backPush, backDone(세트 수를 채움), backHits(처방 개수를 채운 세트 — 완수는 이것으로), measured } */
function card(p, o = {}) {
  const slots = o.slots || C.slots, all = p.done || 0, planDay = PLAN_MODES.includes(p.mode);
  const full = planDay && all >= p.sets, won = full && p.hits >= p.sets && !p.painToday && p.mode !== 'tired'; // 쉬어 가는 날은 완수 없음
  const DOCTOR = '병원 진료를 권해요 · 「나」 탭 부상 휴가를 쓰면 감봉이 멈춰요';
  if (p.mode === 'pain') {
    const part = p.pain.part ? PARTS[p.pain.part] + ' ' : '';
    return { big: '오늘은 쉬는 날', rx: `${part}통증 · ${md(p.pain.until)}까지`, cue: p.pain.doctor ? DOCTOR : '나아지면 아래 「이제 괜찮아요」를 눌러 주세요' };
  }
  if (p.mode === 'rest') return { big: '오늘은 쉬는 날', rx: o.rest ? o.rest.text : '', cue: o.rest ? o.rest.sub : '' };
  if (p.mode === 'weekfull') return { big: '오늘은 쉬는 날', rx: '이번 주 5일을 채웠어요', cue: '하고 싶으면 저장은 돼요 · 오늘 경험치는 0이에요' };
  if (p.mode === 'restday') return { big: '오늘은 쉬는 날', rx: `${p.streak}일 이어서 운동했어요 · 하루 쉬어요`, cue: '쉬는 날에 근육이 자라요 · 하고 싶으면 저장은 돼요' };
  const xp0 = p.xpZero ? ' · 오늘 경험치는 0이에요' : '';
  if (o.night && !full && !(p.mode === 'back' && o.backDone)) return { big: o.nightText || '오늘은 여기까지. 잘 자야 강해진다.', rx: '', cue: '' }; // 밤에는 종류 대신 쉬라는 문구
  if (p.mode === 'ask') return { big: '오늘은 몸 상태 확인', rx: '이제 괜찮은가요?', cue: p.pain.doctor ? DOCTOR : '괜찮으면 나눠서 하는 날로 다시 시작해요' };
  if (p.mode === 'back' && o.backDone && !((o.backHits || 0) >= slots)) return { big: `몸 풀기 · ${slots}세트 했다`, rx: `${o.backSg}개 × ${slots}세트 · 복귀 첫 주`, cue: `처방대로는 ${o.backHits || 0}세트 · 내일도 가볍게 이어 가요` }; // 4차: 처방 개수를 채운 세트로만 완수
  if (p.mode === 'back') return o.backDone ? { big: '몸 풀기 완수', rx: `${o.backSg}개 × ${slots}세트 · 복귀 첫 주`, cue: '내일도 가볍게 이어 가요' } : { big: '오늘은 몸 푸는 날', rx: `${o.backSg}개 × ${slots}세트 · 복귀 첫 주`, cue: o.backPush || '' };
  if (p.mode === 'first') return { big: '오늘은 측정하는 날', rx: '측정 모드로 첫 세트 · 계급이 매겨져요', cue: '' };
  if (p.mode === 'zero') return { big: '오늘은 첫 1개 준비', rx: '매달리기 10~20초 × 3 · 버티며 내려오기 3번 × 3', cue: `내려오기 3초부터, 쉬우면 5초 · 5초 성공 ${Math.min(p.aux5 || 0, C.auxNeed)}/${C.auxNeed}일` };
  if (p.mode === 'zeroReady') return { big: '오늘은 첫 1개에 도전하는 날', rx: '측정 모드로 1개에 도전', cue: '안 되면 버티며 내려오기를 이어 가요' };
  const name = p.mode === 'measure' ? NAME.power : p.name;
  const rxLine = p.mode === 'measure' ? `측정 1세트 + ${p.count}개 × ${p.sets - 1}세트` : p.mode === 'tired' ? `쉬기 권함 · 한다면 ${p.count}개 × ${p.sets}세트 나눠서` : `${p.count}개 × ${p.sets}세트 · ${p.how}`;
  if (won) return { big: `${name} 완수`, rx: rxLine, cue: `내일은 ${p.tomorrow}이에요` };
  if (p.mode === 'tired' && all > 0) return { big: '오늘은 쉬어 가는 날', rx: rxLine, cue: `${all}세트 가볍게 했다 · 더 하지 말고 쉬어요` };
  if (full && p.painToday) return { big: '오늘은 여기까지', rx: rxLine, cue: `${all}세트 했다 · 아픈 곳이 나아지면 다시 시작해요` }; // 아파요를 누른 날은 완수라고 하지 않는다
  // 세트 수는 채웠지만 처방 개수를 못 채운 세트가 있다: 사실대로 말하고 다음에 할 일을 준다(개수만 채운 것을 완수라고 하지 않는다)
  if (full) return { big: `${name} · ${all}세트 했다`, rx: rxLine, cue: `처방대로는 ${p.hits}세트 · ` + (p.hits === 0 ? `다음 세트는 ${p.count}개를 채워 봐요(세트를 줄여도 돼요)` : `남았으면 ${p.count}개 한 세트 더`) };
  if (p.mode === 'tired') return { big: '오늘은 쉬어 가는 날', rx: rxLine, cue: p.dg.tired === 'rir' ? '최근 세트에 「0개 남음」이 잦았어요' : '최근 이틀 처방보다 적었어요' };
  if (p.mode === 'measure') return { big: '오늘은 측정하는 날', rx: rxLine, cue: o.measured ? (p.streakSplit ? '오늘 측정은 끝났다 · 하루 쉬면 힘의 날이 돌아와요' : '오늘 측정은 끝났다. 남은 칸은 훈련이다.') : p.why === 'old' ? '지난 측정에서 4주가 지났어요 · 측정 모드로 한 세트' : p.why === 'over' ? '힘의 날에 지금 실력만큼 두 번 했어요 · 이제 잴 때다' : p.why === 'floor' ? '「0개 남음」이 이어졌어요 · 바꿀 것 · 다시 재기' : '이번 주에 바꿀 것 · 다시 재기' };
  // 작은 글 하나: 많이 낮아진 측정 > 이어서 운동해 나눠서가 된 날 > 재촉
  const note = p.dg && p.dg.dropped ? DROPPED : p.streakSplit ? '하루 쉬면 힘의 날이 돌아와요' : '';
  return { big: `오늘은 ${p.name}`, rx: rxLine, cue: (note || (p.kind === 'power' ? o.push || '' : kindPush(p.kind, all, p.sets, p.day))) + xp0 };
}
const DROPPED = '지난 측정보다 많이 낮아요 · 가볍게 쟀다면 다시 재 주세요';
const kindLine = p => (p && NAME[p.kind] && PLAN_MODES.includes(p.mode) ? `오늘은 ${p.mode === 'measure' ? NAME.power : p.name}이에요` : '');

/* 세트마다 되먹임 한 줄(결과 화면). n = 한 개수, t = 그 세트의 처방, next = 저장 뒤 처방(todaySuggest와 같은 숫자),
   more = 오늘 처방 세트가 남았나, hits/sets = 처방을 채운 세트 수/오늘 처방 세트 수, stop = 오늘 「아파요」를 눌렀다 */
function feedback({ n, t, next, more, hits = 0, sets = 3, stop = false, rest = false, tired = false }) {
  const g = grade(n, t), head = g === 'hit' ? '계획대로 해냈다' : g === 'short' ? '조금 모자람' : '가벼운 세트';
  if (stop) return { grade: g, text: `${head} · 오늘은 여기까지` };
  if (tired) return { grade: g, text: '가볍게 했다 · 오늘은 쉬어 가는 날이에요' }; // 쉬어 가는 날은 처방을 채워도 완수라고 하지 않는다
  if (rest) return { grade: g, text: `${head} · 오늘은 쉬는 날이에요` }; // 쉬는 날에 한 세트: 나눠서 처방 대비로 평가
  if (more) return { grade: g, text: g === 'hit' ? (next === t ? `${head} · 다음 세트도 ${next}개` : `${head} · 다음은 ${next}개로`) : g === 'short' ? `${head} · 다음도 ${next}개` : `${head} · 힘이 남았다면 다음은 ${next}개` };
  if (hits >= sets) return { grade: g, text: `${head} · 오늘 처방 완수` };
  return { grade: g, text: `${head} · 처방대로 ${hits}/${sets}세트 · 남았으면 ${next}개 한 세트 더` };
}

/* 예상(설계 4절). 4주당 증가 범위를 실력 구간으로 정하고, 달마다 늘어난 실력의 구간 속도로 다시 센다. 달이 갈수록 줄인다(설계값).
   본인 속도(최근 90일 같은 박자 측정 3번 이상·28일 이상)가 있으면 섞어 좁힌다 */
const BANDS = Object.freeze([[5, 0.5, 2.4], [12, 0.2, 2.0], [Infinity, 0.2, 1.0]]);
const DECAY = Object.freeze([1, 0.8, 0.6, 0.5, 0.4, 0.3]);
function slopeOf(hist, now) {
  const today = kday(now), ms = measureDays(clean(hist, today), 'enl').filter(m => ddiff(m.day, today) < 90);
  if (ms.length < 3 || ddiff(ms[0].day, ms[ms.length - 1].day) < 28) return null;
  const xs = ms.map(m => ddiff(ms[0].day, m.day)), ys = ms.map(m => m.n), mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  return den > 0 ? xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / den * 28 : null; // 4주당 개수
}
// 그 실력 구간의 4주당 속도(side 0 = 낮은 쪽, 1 = 높은 쪽). 본인 속도가 있으면 범위 안으로 자른 뒤 양끝을 그 속도와의 가운데로 옮긴다
function rateOf(x, side, slope) {
  let [, lo, hi] = BANDS.find(([top]) => x <= top);
  if (slope != null && slope > 0) { const s = clamp(slope, lo, hi); lo = (lo + s) / 2; hi = (hi + s) / 2; }
  return side ? hi : lo;
}
// 달마다 지난달까지 늘어난 실력의 구간 속도로 다시 센다(R 1~30에서 시작 실력이 높을수록 예상이 낮아지는 역전이 없음을 시험이 본다)
function forecast(R, slope) {
  if (!(R > 0)) return null;
  let lo = R, hi = R; const rows = [], fl = v => Math.floor(v + 1e-9);
  DECAY.forEach((f, i) => {
    lo += rateOf(lo, 0, slope) * f; hi += rateOf(hi, 1, slope) * f;
    if ([1, 3, 6].includes(i + 1)) rows.push({ m: i + 1, lo: fl(lo), hi: Math.max(fl(lo), fl(hi)) });
  });
  return { rows, flat: slope != null && slope <= 0, personal: slope != null && slope > 0 };
}
/* 목표(설계 5절): 기본은 다음 계급 문턱(병 박자 3·6·9·12·15, 그 위는 18). 18 이상이면 +3(부사관 계급은 다른 박자라 개수로 잇지 않는다) */
const STEPS = Object.freeze([3, 6, 9, 12, 15, 18]);
function goalOf(R, custom) {
  const def = STEPS.find(s => s > R) || Math.min(C.goalMax, R + 3);
  if (isInt(custom, 1, C.goalMax) && custom > R) return { goal: custom, custom: true, reached: null };
  if (isInt(custom, 1, C.goalMax)) return { goal: def, custom: false, reached: custom };
  return { goal: def, custom: false, reached: null };
}

/* 지난주 돌아보기(설계 3절). state.review가 이번 주 것이 아니면 새로 정해 state에 넣어 돌려준다(저장은 화면이 한다).
   restDays = 지난주의 부상 휴가·휴가권 날(화면이 넘긴다). 통증으로 쉰 날은 pu.plan에서 본다 */
function weekly(input) {
  const { hist, now } = input || {}, st = load(input && input.state), day = kday(now), wk = kweek(day), lw = kadd(wk, -7), pw = kadd(wk, -14);
  const L = clean(hist, day);
  if (!L.some(x => x.n > 0 && x.day < wk)) return { review: null, state: st, changed: false };
  const inW = (x, a) => x.n > 0 && x.day >= a && x.day < kadd(a, 7);
  const lwSets = L.filter(x => inW(x, lw)), tgs = lwSets.filter(x => !x.test && own(st.tg, x.id));
  const sum = a => L.filter(x => inW(x, a)).reduce((s, x) => s + x.n, 0);
  const days = new Set(lwSets.map(x => x.day)).size;
  let dg = diagnose(hist, Date.parse(wk + 'T12:00:00+09:00'), st); // 지난주가 끝난 때의 진단(이번 주 기록에 흔들리지 않게)
  const p = st.pain, painLast = !!p && p.start < wk && p.until >= lw || st.reports.some(d => d >= lw && d < wk);
  const hadRest = painLast || (Array.isArray(input && input.restDays) && input.restDays.some(d => d >= lw && d < wk));
  const two = L.filter(x => !x.test && x.n > 0 && x.day >= pw && x.day < wk && own(st.tg, x.id)), ans = two.filter(x => own(st.rir, x.id));
  const lwDays = [...new Set(lwSets.map(x => x.day))], noPower = lwDays.length >= 3 && lwDays.every(d => own(st.days, d)) && !lwDays.some(d => st.days[d] === 'power' || L.some(x => x.plain && x.n > 0 && x.day === d)); // 종류 표시가 없는 날(다른 휴대폰·업데이트 전)이 있으면 모른다 — 「힘의 날이 없었다」고 하지 않는다
  let slope = slopeOf(hist, Date.parse(wk + 'T12:00:00+09:00'));
  const o = { hadRest, noPower, slope, planned: two.length, hits: two.filter(x => x.n >= st.tg[x.id].t).length, answered: ans.length, zeros: ans.filter(x => st.rir[x.id] === 0).length };
  let changed = false;
  if (!st.review || st.review.week !== wk) {
    const ch = chooseAction(dg, days, st.tried, dg.R, o);
    st.review = { week: wk, action: ch.action, closed: false }; st.tried = ch.tried; changed = true;
  } else if (st.review.action === 'keep' && day > wk) {
    // 4차: 주중에 새 측정으로 줄어든 것이 확인되면 「그대로」만 줄고 있을 때의 바꿀 것으로(다른 결정은 그 주 유지). 오늘 잰 것은 내일부터 본다(그날 처방이 바뀌지 않게)
    const before = (hist || []).filter(x => x && Number(x.at) < Date.parse(day + 'T00:00:00+09:00')), dn = diagnose(before, now, st), sl = slopeOf(before, now);
    if (dn.trend === 'down' || sl < 0) { st.review = Object.assign({}, st.review, { action: days < 3 ? 'freq' : 'guard' }); changed = true; dg = dn; slope = sl; }
  }
  const a = st.review.action;
  const line = dg.kind === 'first' ? '측정하면 계획이 시작돼요' : dg.kind === 'zero' ? '첫 1개를 준비하는 중이에요' : dg.tired ? '지친 날이 이어졌어요'
    : a === 'lower' ? '「0개 남음」이 잦았어요 · 처방이 높았어요' : a === 'restpower' ? '지난주에 힘의 날이 한 번도 없었어요' : a === 'fill' && o.planned ? `지난 2주 처방대로 한 세트가 ${o.hits}/${o.planned}이에요`
    : dg.trend === 'down' ? `3주 사이 측정이 ${-dg.trendDiff}개 줄었어요` : dg.plateau ? '3주 넘게 측정이 그대로예요'
    : dg.trend === 'up' ? `3주 사이 측정이 ${dg.trendDiff}개 늘었어요` : dg.trend === 'flat' ? '측정이 그대로예요 · 주 3일부터 채워 봐요' : slope < 0 ? '요즘 측정이 조금씩 줄고 있어요' : '3주 간격으로 두 번 재면 추세가 보여요';
  return { state: st, changed, review: { week: lw, days, sets: lwSets.length, planned: tgs.length, hit: tgs.filter(x => x.n >= st.tg[x.id].t).length, total: sum(lw), prevTotal: sum(pw),
    line, action: a, actionText: ACTION_TEXT[a], closed: st.review.closed, hadRest } };
}
// 이번 주 할 일: 주 3일(설계값). 「횟수부터」인 주는 지난주 운동일 + 1일(3일까지). 세트 수는 실제 처방의 합 — 한 날은 그날 종류의 세트, 남은 날은 돌아올 종류의 세트.
// done = 날마다 그날 처방 세트까지 센 이번 주 세트. p = 오늘의 today() 결과
function weekPlan(input, lastDays, p) {
  const { hist, now } = input || {}, st = load(input && input.state), day = kday(now), wk = kweek(day), act = weekAction(st, day);
  const target = act === 'freq' ? Math.max(1, Math.min(C.weekDays, (lastDays || 0) + 1)) : C.weekDays;
  const L = clean(hist, day), per = {};
  for (const x of L) if (x.n > 0 && x.day >= wk) per[x.day] = (per[x.day] || 0) + 1;
  const setsOf = k => rxOf(k, 12, act).sets, ds = Object.keys(per).sort();
  let goal = 0, done = 0;
  for (const d of ds) { const s = setsOf(own(st.days, d) ? st.days[d] : d === day && p ? p.kind : 'power'); goal += s; done += Math.min(per[d], s); }
  let k = p && p.kind ? (per[day] ? nextKind(p.kind) : p.kind) : 'power';
  for (let i = ds.length; i < target; i++) { const kk = k === 'power' && act === 'nopower' ? 'split' : k; goal += setsOf(kk); k = nextKind(k); }
  return { days: target, goal, done: Math.min(done, goal), activeDays: ds.length };
}

const api = { DROPPED, C, ENL, KINDS, NAME, PARTS, ACTIONS, PLATEAU, ACTION_TEXT, REST_MODES, PLAN_MODES, BANDS, DECAY, STEPS, KIND_PUSH, load, prune, clean, diagnose, kindOf, adjOf, grade, rxOf, today, card, kindLine, kindPush, feedback,
  painNow, reportPain, painOk, painMore, chooseAction, weekAction, weekly, weekPlan, slopeOf, forecast, goalOf, nextKind, streakOf, kday, kweek, kadd, ddiff };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PUPlan = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
