// 나의 훈련 계획 — 계산만 한다(순수 함수, 화면·저장소를 건드리지 않는다). 설계: docs/superpowers/specs/2026-12-27-training-plan-design.md
// 근거: docs/research/2026-12-27-training-plan-rules.md(규칙), 2026-12-27-training-progress.json(향상 속도). 근거가 없는 숫자는 「설계값」이라고 적는다.
// 이 파일을 못 받아도 앱은 예전처럼 돈다(index.html이 PUPlan이 있을 때만 쓰고, 부를 때마다 try로 감싼다).
// 기록(hist)·경험치 규칙(game.js RULE_V2)은 바꾸지 않는다. 계획의 상태는 이 휴대폰의 pu.plan에만 있고 서버로 가지 않는다.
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

// 병 박자(game.js STATUSES[0]과 같다 — 시험이 대조한다). 이보다 빠른 박자의 측정은 실력(R)에 넣지 않는다
const ENL = Object.freeze({ up: 1.5, down: 1.5 });
const C = Object.freeze({
  window: 28,      // 지금 실력 R = 최근 28일 측정 최고
  measureEvery: 28,// 마지막 측정에서 28일이 지나면 측정을 권한다(설계값 — 검증된 주기는 못 찾음, 근거 7절)
  overR: 2,        // 힘의 날에 R 이상을 2번 하면 「이제 잴 때다」(설계값)
  trendGap: 21, trendSpan: 70, plateauDays: 3,
  adjMin: -3, adjMax: 2,
  tiredRatio: 0.8, tiredBase: 14, tiredMinDays: 3, tiredRir: 3, tiredSets: 4,
  shortRatio: 0.6, // 처방의 60% 이상이면 「조금 모자람」, 그 미만이면 「가벼운 세트」
  painDays: 3, painRepeat: 3, painWindow: 28, painLong: 14, askDays: 7,
  keep: 60, keepDays: 30, auxNeed: 3,
  goalMax: 50, weekDays: 3, slots: 3
});
const KINDS = Object.freeze(['power', 'slow', 'split']);
const NAME = Object.freeze({ power: '힘의 날', slow: '천천히의 날', split: '나눠서 하는 날' });
const PARTS = Object.freeze({ elbow: '팔꿈치', shoulder: '어깨', wrist: '손목·손', other: '그 밖' });
const ACTIONS = Object.freeze(['freq', 'nopower', 'moreset', 'slow5', 'weight', 'retest', 'keep']);
const PLATEAU = Object.freeze(['moreset', 'slow5', 'weight', 'retest']); // 정체 때 바꿀 것을 이 순서로 하나씩
const ACTION_TEXT = Object.freeze({
  freq: '횟수부터 · 개수는 1개 줄이고 하루 더',
  nopower: '이번 주는 힘의 날 빼기 · 그날은 나눠서',
  moreset: '힘의 날 세트 하나 더(4세트)',
  slow5: '천천히의 날 내려오기를 5초로',
  weight: '힘의 날에 2~3kg 달기',
  retest: '다시 재기 · 다음 힘의 날에 측정',
  keep: '그대로 · 지금처럼'
});
const nextKind = k => (k === 'power' ? 'slow' : k === 'slow' ? 'split' : 'power');
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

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
  st.reports = Array.isArray(r.reports) ? r.reports.filter(validDay).slice(-10) : [];
  st.tried = Array.isArray(r.tried) ? [...new Set(r.tried.filter(a => PLATEAU.includes(a)))] : [];
  const v = r.review;
  st.review = v && typeof v === 'object' && validDay(v.week) && ACTIONS.includes(v.action) ? { week: v.week, action: v.action, closed: v.closed === true } : null;
  st.aux = {};
  for (const [k, a] of Object.entries(lastKeys(r.aux, C.keepDays, (a, k) => validDay(k) && a && typeof a === 'object'))) st.aux[k] = { hang: a.hang === true, neg: a.neg === 3 || a.neg === 5 ? a.neg : 0 };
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
    out.push({ id: String(h.id || ''), at: h.at, n, test, plain: test && !h.challenge && Number(h.up) >= ENL.up && Number(h.down) >= ENL.down, day: d });
  }
  return out.sort((a, b) => a.at - b.at);
}
const median = a => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// 같은 날 측정은 그날 최고 하나로
function measureDays(L) {
  const by = new Map();
  for (const x of L) if (x.plain) by.set(x.day, Math.max(by.has(x.day) ? by.get(x.day) : -1, x.n));
  return [...by].map(([day, n]) => ({ day, n })).sort((a, b) => (a.day < b.day ? -1 : 1));
}

/* 진단(설계 1절). 계획은 그날 안에서 바뀌지 않게 오늘 전의 측정으로 정한다 — 오늘 처음 잰 사람만 오늘 측정을 쓴다 */
function diagnose(hist, now, state) {
  const st = load(state), today = kday(now), L = clean(hist, today);
  const allM = L.filter(x => x.plain), prior = allM.filter(x => x.day < today), base = prior.length ? prior : allM;
  const act = L.filter(x => x.n > 0 && ddiff(x.day, today) < C.window);
  const days28 = new Set(act.map(x => x.day)).size, tgs = act.filter(x => !x.test && own(st.tg, x.id));
  const out = { today, kind: 'first', R: 0, stale: false, staleDay: null, lastDay: null, lastAt: 0, days28, sets28: act.length,
    planned28: tgs.length, hit28: tgs.filter(x => x.n >= st.tg[x.id].t).length, trend: 'unknown', trendDiff: 0, plateau: false, tired: null };
  if (!base.length) return out;
  const last = base[base.length - 1], win = base.filter(x => ddiff(x.day, today) < C.window);
  out.R = win.length ? Math.max(...win.map(x => x.n)) : last.n;
  out.stale = !win.length; out.staleDay = out.stale ? last.day : null; out.lastDay = last.day; out.lastAt = last.at;
  out.kind = out.R > 0 ? 'ok' : 'zero';
  // 추세: 최근 70일 안에서 21일 이상 떨어진 두 측정(그날 최고)의 차이
  const ms = measureDays(base).filter(m => ddiff(m.day, today) < C.trendSpan);
  if (ms.length >= 2) {
    const b = ms[ms.length - 1], a = [...ms].reverse().find(m => ddiff(m.day, b.day) >= C.trendGap);
    if (a) {
      out.trendDiff = b.n - a.n; out.trend = out.trendDiff > 0 ? 'up' : 'flat';
      const span = ddiff(a.day, b.day), active = new Set(L.filter(x => x.n > 0 && x.day > a.day && x.day <= b.day).map(x => x.day)).size;
      out.plateau = out.trend === 'flat' && active / (span / 7) >= C.plateauDays;
    }
  }
  out.tired = tiredOf(L, st, today);
  return out;
}
// 지침: 어제 운동했고, 운동한 날 기준 최근 이틀 모두 그날 최고 훈련 개수가 앞선 14일 중앙값의 80% 미만이거나, 최근 4세트 중 3번 이상 「0개 남음」.
// 하루라도 쉬었으면 보지 않는다(쉬는 것이 권하는 처방이다)
function tiredOf(L, st, today) {
  const before = L.filter(x => x.n > 0 && x.day < today), days = [...new Set(before.map(x => x.day))].sort();
  if (!days.length || days[days.length - 1] !== kadd(today, -1)) return null;
  const tr = before.filter(x => !x.test), top = d => { const v = tr.filter(x => x.day === d).map(x => x.n); return v.length ? Math.max(...v) : null; };
  if (days.length >= 2) {
    const d1 = days[days.length - 2], d2 = days[days.length - 1], t1 = top(d1), t2 = top(d2);
    const base = [...new Set(tr.filter(x => x.day < d1 && ddiff(x.day, d1) <= C.tiredBase).map(x => x.day))].map(top);
    if (t1 != null && t2 != null && base.length >= C.tiredMinDays) { const m = median(base); if (t1 < C.tiredRatio * m && t2 < C.tiredRatio * m) return 'drop'; }
  }
  const last4 = tr.slice(-C.tiredSets);
  if (last4.length === C.tiredSets && last4.filter(x => st.rir[x.id] === 0).length >= C.tiredRir) return 'rir';
  return null;
}

/* 그날의 종류: 운동한 날마다 힘 → 천천히 → 나눠서. 저장한 날(pu.plan.days)은 그 종류로 고정이고, 표시가 없는 날(다른 휴대폰)은
   측정한 날이면 힘, 아니면 앞날의 다음 것. 오늘은 오늘 전의 날로만 정하므로 세트를 저장해도 바뀌지 않는다.
   통증에서 「괜찮아요」를 누른 뒤 첫 운동일은 나눠서 하는 날로 시작한다 */
function kindOf(L, st, today) {
  if (own(st.days, today)) return st.days[today];
  const days = [...new Set(L.filter(x => x.n > 0 && x.day < today).map(x => x.day))].sort(), mday = new Set(L.filter(x => x.plain && x.n > 0).map(x => x.day));
  let k = null;
  for (const d of days) k = own(st.days, d) ? st.days[d] : mday.has(d) ? 'power' : k == null ? 'power' : nextKind(k);
  const ok = st.pain && st.pain.ok;
  if (ok && ok <= today && !days.some(d => d >= ok)) return 'split';
  return k == null ? 'power' : nextKind(k);
}
// 조절값 adj: 마지막 측정 뒤의 훈련 세트 답으로 정한다(저장하지 않고 늘 다시 센다 — 답을 바꿔도 두 번 세지 않는다).
// 「0개」면 −1(바로 다음 세트부터), 힘의 날에 처방을 채우고 「3개 이상」이 2세트 연속이면 +1(다음 힘의 날부터 — 오늘 세트로 생긴 +1은 내일부터). −3~+2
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

// 종류별 처방(설계 2절 표). 개수는 1 이상 R 이하
function rxOf(kind, R, act) {
  const r6 = v => Math.round(v), up = v => Math.ceil(v);
  if (kind === 'power') {
    if (act === 'weight' && R >= 15) return { count: r6(R * 0.6), sets: 3, how: '2~3kg 달고 · 2개 남기고 멈추기', weight: true };
    return { count: R <= 2 ? 1 : R <= 5 ? R - 1 : R <= 14 ? R - 2 : R - 3, sets: act === 'moreset' ? 4 : 3, how: '2개 남기고 멈추기' };
  }
  if (kind === 'slow') {
    const how = act === 'slow5' || R <= 2 ? '5초에 버티며 내려오기' : R <= 5 ? '3초에 내려오기' : '3~4초에 내려오기';
    return { count: R <= 2 ? 1 : R <= 5 ? up(R * 0.6) : r6(R * 0.6), sets: 3, how };
  }
  return { count: R <= 2 ? 1 : R <= 5 ? up(R * 0.5) : r6(R * 0.5), sets: 5, how: '하루에 나눠서' };
}

/* 통증(설계 3절) */
function painNow(state, today) {
  const st = load(state), p = st.pain;
  const reps = st.reports.filter(d => d <= today && ddiff(d, today) < C.painWindow).length;
  if (!p || p.ok) return { active: false, ask: false, doctor: false, reps };
  const active = today >= p.start && today <= p.until, ask = today > p.until && ddiff(p.until, today) <= C.askDays;
  const long = ddiff(p.start, today) + 1 > C.painLong; // 실제로 이어진 날 수(연장으로 정한 끝날이 아니라 오늘까지)
  return { active, ask, until: p.until, part: p.part, start: p.start, doctor: (active || ask) && (reps >= C.painRepeat || long), reps };
}
// 「아파요」 신고: days = 3(3일 쉬기) 또는 1(오늘만). 이어지는 통증(전 신고가 어제 이후까지)이면 처음 날을 그대로 둔다
function reportPain(state, today, part, days) {
  const st = load(state), p = st.pain, n = days === 1 ? 1 : C.painDays;
  const cont = p && !p.ok && p.until >= kadd(today, -1);
  st.pain = { start: cont ? p.start : today, until: kadd(today, n - 1), part: own(PARTS, part) ? part : (cont ? p.part : ''), ok: null };
  if (cont && p.until > st.pain.until) st.pain.until = p.until;
  st.reports = [...st.reports.filter(d => ddiff(d, today) < C.painWindow), today];
  return st;
}
function painOk(state, today) {
  const st = load(state); if (!st.pain) return st;
  st.pain = Object.assign({}, st.pain, { ok: today }); // ok가 있으면 쉬는 날도 질문도 끝난다(painNow)
  return st;
}
function painMore(state, today) {
  const st = load(state); if (!st.pain) return st;
  st.pain = Object.assign({}, st.pain, { until: kadd(today, C.painDays - 1), ok: null });
  return st;
}

/* 이번 주에 바꿀 것(설계 3절 주마다). review는 그 주 한 번 정해 저장한다 */
function weekAction(state, today) { const st = load(state), wk = kweek(today); return st.review && st.review.week === wk ? st.review.action : null; }
function chooseAction(dg, lastDays, tried, R) {
  if (lastDays < 3) return { action: 'freq', tried };
  if (dg.tired) return { action: 'nopower', tried };
  if (dg.plateau) {
    const list = PLATEAU.filter(a => a !== 'weight' || R >= 15), left = list.filter(a => !tried.includes(a));
    const a = left.length ? left[0] : list[0];
    return { action: a, tried: left.length ? [...tried, a] : [a] };
  }
  return { action: 'keep', tried };
}

/* 오늘의 처방(설계 2절). 입력: hist, now, state(pu.plan), rest(부상 휴가·휴가권 날이면 참), back(복귀 첫 주면 참).
   돌려줌 { mode, kind, name, count, sets, how, R, dg, ... }. mode 우선순위: pain > rest > ask > back > first·zero > tired > measure > plan.
   count는 훈련 입력에 쓸 개수(처방이 없으면 0) — index.html todaySuggest가 이 값을 한 곳에서 받는다. 밤은 문구만 바꾸므로 여기서 보지 않는다 */
function today(input) {
  const { hist, now, rest, back } = input || {}, st = load(input && input.state), day = kday(now), L = clean(hist, day);
  const dg = diagnose(hist, now, st), pain = painNow(st, day), act = weekAction(st, day);
  let kind = kindOf(L, st, day);
  if (act === 'nopower' && kind === 'power' && !own(st.days, day)) kind = 'split';
  if (pain.ask && !own(st.days, day) && !L.some(x => x.n > 0 && x.day === day)) kind = 'split'; // 「괜찮아요」라고 하면 나눠서로 시작하므로 미리 그 개수로
  const out = { day, mode: 'plan', kind, name: NAME[kind], count: 0, sets: C.slots, how: '', R: dg.R, dg, pain, action: act, adj: 0, tomorrow: NAME[nextKind(kind)], weekAdj: 0 };
  const todaySets = L.filter(x => x.n > 0 && x.day === day);
  // done = 오늘 처방 세트 중 한 것: 훈련 세트(측정하는 날이면 측정 1세트를 더한다 — 그날 처방이 「측정 1세트 + 훈련 2세트」라서)
  out.measured = todaySets.some(x => x.plain); out.done = todaySets.filter(x => !x.test).length;
  out.auxToday = own(st.aux, day) ? st.aux[day] : { hang: false, neg: 0 };
  if (pain.active) { out.mode = 'pain'; return out; }
  if (rest) { out.mode = 'rest'; return out; }
  const ok = dg.kind === 'ok', R = dg.R, rx = ok ? rxOf(kind, R, act) : null, hi = Math.max(1, R - 1);
  if (ok) {
    out.adj = adjOf(L, st, day, dg.lastAt); out.weekAdj = act === 'freq' ? -1 : 0;
    let count = Math.max(1, Math.min(hi, rx.count + out.adj + out.weekAdj));
    const lastT = L.filter(x => !x.test && x.n > 0 && x.day === day).pop(), ltg = lastT && own(st.tg, lastT.id) ? st.tg[lastT.id] : null;
    if (ltg && grade(lastT.n, ltg.t) === 'short') count = Math.min(count, Math.max(1, ltg.t - 1)); // 조금 모자란 세트 다음은 1개 낮춘다(그날만)
    Object.assign(out, { count, sets: rx.sets, how: rx.how, weight: !!rx.weight });
  }
  if (pain.ask) { out.mode = 'ask'; return out; } // 개수는 「괜찮아요」 뒤의 나눠서 하는 날 것
  if (back) { out.mode = 'back'; out.count = 0; return out; } // 복귀 첫 주 개수는 index.html todaySuggest의 기존 규칙(최고의 절반)
  if (dg.kind === 'first') { out.mode = 'first'; return out; }
  if (dg.kind === 'zero') {
    const ok5 = Object.entries(st.aux).filter(([d, a]) => a.neg === 5 && d <= day && ddiff(d, day) < C.keepDays).length;
    const since = L.some(x => !x.test && x.n > 0 && x.at > dg.lastAt);
    out.mode = ok5 >= C.auxNeed || since ? 'zeroReady' : 'zero'; out.aux5 = ok5;
    return out;
  }
  if (dg.tired && (!own(st.days, day) || st.days[day] === 'split')) {
    const s = rxOf('split', R, act);
    Object.assign(out, { mode: 'tired', kind: 'split', name: NAME.split, tomorrow: NAME.power, count: Math.max(1, Math.min(hi, s.count + out.adj + out.weekAdj)), sets: s.sets, how: s.how });
    return out;
  }
  if (kind === 'power') {
    const since = dg.lastDay ? ddiff(dg.lastDay, day) : Infinity;
    const overR = L.filter(x => !x.test && x.at > dg.lastAt && x.day < day && own(st.tg, x.id) && st.tg[x.id].k === 'power' && x.n >= R).length;
    const why = dg.stale || since >= C.measureEvery ? 'old' : overR >= C.overR ? 'over' : act === 'retest' ? 'retest' : '';
    if (why) { out.mode = 'measure'; out.why = why; out.sets = C.slots; if (out.measured) out.done += 1; }
  }
  return out;
}

/* 오늘 카드 문구 { big, rx, cue } — 큰 글 = 오늘 할 일, 처방 = 굵은 한 줄, 재촉은 작은 글.
   p = today() 결과, o: { night, nightText, push(재촉 한 줄), xpSets, slots, rest{text,sub}, backSg, backPush, measured } */
function card(p, o = {}) {
  const slots = o.slots || C.slots, xp = o.xpSets || 0, all = p.done || 0;
  const full = all >= p.sets && (p.mode === 'plan' || p.mode === 'tired' || p.mode === 'measure');
  if (p.mode === 'pain') {
    const part = p.pain.part ? PARTS[p.pain.part] + ' ' : '';
    return { big: '오늘은 쉬는 날', rx: `${part}통증 · ${md(p.pain.until)}까지`, cue: p.pain.doctor ? '병원 진료를 권해요 · 「나」 탭 부상 휴가를 쓰면 감봉이 멈춰요' : '나아지면 아래 「이제 괜찮아요」를 눌러 주세요' };
  }
  if (p.mode === 'rest') return { big: '오늘은 쉬는 날', rx: o.rest ? o.rest.text : '', cue: o.rest ? o.rest.sub : '' };
  if (o.night && !full && !(p.mode === 'back' && xp >= slots)) return { big: o.nightText || '오늘은 여기까지. 잘 자야 강해진다.', rx: '', cue: '' }; // 밤에는 종류 대신 쉬라는 문구
  if (p.mode === 'ask') return { big: '오늘은 몸 상태 확인', rx: '이제 괜찮은가요?', cue: p.pain.doctor ? '병원 진료를 권해요 · 「나」 탭 부상 휴가를 쓰면 감봉이 멈춰요' : '괜찮으면 나눠서 하는 날로 다시 시작해요' };
  if (p.mode === 'back') return xp >= slots ? { big: '몸 풀기 완수', rx: `${o.backSg}개 × ${slots}세트 · 복귀 첫 주`, cue: '내일도 가볍게 이어 가요' } : { big: '오늘은 몸 푸는 날', rx: `${o.backSg}개 × ${slots}세트 · 복귀 첫 주`, cue: o.backPush || '' };
  if (p.mode === 'first') return { big: '오늘은 측정하는 날', rx: '측정 모드로 첫 세트 · 계급이 매겨져요', cue: '' };
  if (p.mode === 'zero') return { big: '오늘은 첫 1개 준비', rx: '매달리기 10~20초 × 3 · 버티며 내려오기 3번 × 3', cue: `내려오기 3초부터, 쉬우면 5초 · 5초 성공 ${Math.min(p.aux5 || 0, C.auxNeed)}/${C.auxNeed}일` };
  if (p.mode === 'zeroReady') return { big: '오늘은 첫 1개에 도전하는 날', rx: '측정 모드로 1개에 도전', cue: '안 되면 버티며 내려오기를 이어 가요' };
  const rxLine = p.mode === 'measure' ? `측정 1세트 + ${p.count}개 × ${p.sets - 1}세트` : p.mode === 'tired' ? `쉬기 권함 · 한다면 ${p.count}개 × ${p.sets}세트 나눠서` : `${p.count}개 × ${p.sets}세트 · ${p.how}`;
  if (full) return { big: `${p.mode === 'measure' ? NAME.power : p.name} 완수`, rx: rxLine, cue: `내일은 ${p.tomorrow}이에요` };
  if (p.mode === 'tired') return { big: '오늘은 쉬어 가는 날', rx: rxLine, cue: p.dg.tired === 'rir' ? '최근 세트에 「0개 남음」이 잦았어요' : '최근 이틀 개수가 평소보다 적었어요' };
  const extra = xp >= slots && all < p.sets ? `남은 ${p.sets - all}세트는 덤이에요 · 경험치는 하루 ${slots}세트까지` : ''; // 덤 진행(0/2)은 아래 세트 수 줄에
  if (p.mode === 'measure') return { big: '오늘은 측정하는 날', rx: rxLine, cue: extra || (o.measured ? '오늘 측정은 끝났다. 남은 칸은 훈련이다.' : p.why === 'old' ? '지난 측정에서 4주가 지났어요 · 측정 모드로 한 세트' : p.why === 'over' ? '힘의 날에 지금 실력만큼 두 번 했어요 · 이제 잴 때다' : '이번 주에 바꿀 것 · 다시 재기') };
  return { big: `오늘은 ${p.name}`, rx: rxLine, cue: extra || o.push || '' };
}
const kindLine = p => (p && NAME[p.kind] && (p.mode === 'plan' || p.mode === 'measure' || p.mode === 'tired') ? `오늘은 ${p.mode === 'measure' ? NAME.power : p.name}이에요` : '');

/* 세트마다 되먹임 한 줄(결과 화면). n = 한 개수, t = 그 세트의 처방, next = 저장 뒤 처방(todaySuggest와 같은 숫자), more = 오늘 처방 세트가 남았나 */
function feedback({ n, t, next, more }) {
  const g = grade(n, t);
  if (g === 'hit') return { grade: g, text: !more ? '계획대로 해냈다 · 오늘 처방 완수' : next === t ? `계획대로 해냈다 · 다음 세트도 ${next}개` : `계획대로 해냈다 · 다음은 ${next}개로` };
  if (g === 'short') return { grade: g, text: more ? `조금 모자람 · 다음은 ${next}개로` : '조금 모자람 · 오늘 처방은 끝났어요' };
  return { grade: g, text: more ? `가벼운 세트 · 힘이 남았다면 다음은 ${next}개` : '가벼운 세트 · 오늘 처방은 끝났어요' };
}

/* 예상(설계 4절). 4주당 증가 범위를 R 구간으로, 달이 갈수록 줄인다(설계값). 본인 속도(최근 90일 측정 3번 이상·28일 이상)가 있으면 섞어 좁힌다 */
const BANDS = Object.freeze([[5, 0.5, 2.4], [12, 0.2, 2.0], [Infinity, 0.2, 1.0]]);
const DECAY = Object.freeze([1, 0.8, 0.6, 0.5, 0.4, 0.3]);
function slopeOf(hist, now) {
  const today = kday(now), ms = measureDays(clean(hist, today)).filter(m => ddiff(m.day, today) < 90);
  if (ms.length < 3 || ddiff(ms[0].day, ms[ms.length - 1].day) < 28) return null;
  const xs = ms.map(m => ddiff(ms[0].day, m.day)), ys = ms.map(m => m.n), mx = xs.reduce((a, b) => a + b) / xs.length, my = ys.reduce((a, b) => a + b) / ys.length;
  const den = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  return den > 0 ? xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / den * 28 : null; // 4주당 개수
}
function forecast(R, slope) {
  if (!(R > 0)) return null;
  let [, lo, hi] = BANDS.find(([top]) => R <= top);
  if (slope != null && slope > 0) { const s = Math.max(lo, Math.min(hi, slope)); lo = (lo + s) / 2; hi = (hi + s) / 2; }
  const at = m => { const f = DECAY.slice(0, m).reduce((a, b) => a + b, 0); return { m, lo: Math.floor(R + lo * f), hi: Math.max(Math.floor(R + lo * f), Math.floor(R + hi * f)) }; };
  return { rows: [at(1), at(3), at(6)], flat: slope != null && slope <= 0, personal: slope != null && slope > 0 };
}
/* 목표(설계 5절): 기본은 다음 계급 문턱(병 박자 3·6·9·12·15, 그 위는 18). 18 이상이면 +3(부사관 계급은 다른 박자라 개수로 잇지 않는다) */
const STEPS = Object.freeze([3, 6, 9, 12, 15, 18]);
function goalOf(R, custom) {
  const def = STEPS.find(s => s > R) || Math.min(C.goalMax, R + 3);
  if (isInt(custom, 1, C.goalMax) && custom > R) return { goal: custom, custom: true, reached: null };
  if (isInt(custom, 1, C.goalMax)) return { goal: def, custom: false, reached: custom };
  return { goal: def, custom: false, reached: null };
}

/* 지난주 돌아보기(설계 3절). state.review가 이번 주 것이 아니면 새로 정해 state에 넣어 돌려준다(저장은 화면이 한다) */
function weekly(input) {
  const { hist, now } = input || {}, st = load(input && input.state), day = kday(now), wk = kweek(day), lw = kadd(wk, -7), pw = kadd(wk, -14);
  const L = clean(hist, day);
  if (!L.some(x => x.n > 0 && x.day < wk)) return { review: null, state: st, changed: false };
  const inW = (x, a) => x.n > 0 && x.day >= a && x.day < kadd(a, 7);
  const lwSets = L.filter(x => inW(x, lw)), tgs = lwSets.filter(x => !x.test && own(st.tg, x.id));
  const sum = a => L.filter(x => inW(x, a)).reduce((s, x) => s + x.n, 0);
  const days = new Set(lwSets.map(x => x.day)).size;
  const dg = diagnose(hist, Date.parse(wk + 'T12:00:00+09:00'), st); // 지난주가 끝난 때의 진단(이번 주 기록에 흔들리지 않게)
  let changed = false;
  if (!st.review || st.review.week !== wk) {
    const ch = chooseAction(dg, days, st.tried, dg.R);
    st.review = { week: wk, action: ch.action, closed: false }; st.tried = ch.tried; changed = true;
  }
  const line = dg.kind === 'first' ? '측정하면 계획이 시작돼요' : dg.kind === 'zero' ? '첫 1개를 준비하는 중이에요' : dg.tired ? '지친 날이 이어졌어요' : dg.plateau ? '3주 넘게 측정이 그대로예요'
    : dg.trend === 'up' ? `3주 사이 측정이 ${dg.trendDiff}개 늘었어요` : dg.trend === 'flat' ? '측정이 그대로예요 · 주 3일부터 채워 봐요' : '3주 간격으로 두 번 재면 추세가 보여요';
  return { state: st, changed, review: { week: lw, days, sets: lwSets.length, planned: tgs.length, hit: tgs.filter(x => x.n >= st.tg[x.id].t).length, total: sum(lw), prevTotal: sum(pw),
    line, action: st.review.action, actionText: ACTION_TEXT[st.review.action], closed: st.review.closed } };
}
// 이번 주 할 일: 주 3일 × 3세트(설계값). 「횟수부터」인 주는 지난주 운동일 + 1일(3일까지). done = 이번 주 세트(하루 3세트까지)
function weekPlan(input, lastDays) {
  const { hist, now } = input || {}, day = kday(now), wk = kweek(day), act = weekAction(input && input.state, day);
  const target = act === 'freq' ? Math.max(1, Math.min(C.weekDays, (lastDays || 0) + 1)) : C.weekDays;
  const per = {};
  for (const x of clean(hist, day)) if (x.n > 0 && x.day >= wk) per[x.day] = Math.min(C.slots, (per[x.day] || 0) + 1);
  const done = Object.values(per).reduce((a, b) => a + b, 0);
  return { days: target, goal: target * C.slots, done, activeDays: Object.keys(per).length };
}

const api = { C, ENL, KINDS, NAME, PARTS, ACTIONS, PLATEAU, ACTION_TEXT, BANDS, DECAY, STEPS, load, prune, clean, diagnose, kindOf, adjOf, grade, rxOf, today, card, kindLine, feedback,
  painNow, reportPain, painOk, painMore, chooseAction, weekAction, weekly, weekPlan, slopeOf, forecast, goalOf, nextKind, kday, kweek, kadd, ddiff };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PUPlan = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
