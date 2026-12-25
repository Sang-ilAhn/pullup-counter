// game.js — 계산만 하는 순수 함수. 화면(index.html)과 시험(node)에서 함께 쓴다.
(function (root) {
'use strict';

/* 박자 시간표 */
const PREP = 10000; // 준비 시간(ms): 시작 안내 뒤 마지막 3초에 셋·둘·하나
function eventAt(k, cfg) {
  // k번째 사건의 시각(ms, 시작 기준)과 종류
  if (k === 0) return { t: 0, type: 'prep' };
  if (k < 4) return { t: PREP - 3000 + (k - 1) * 1000, type: 'cd', word: ['셋', '둘', '하나'][k - 1] };
  const j = k - 4, cyc = (cfg.up + cfg.down) * 1000, r = Math.floor(j / 2);
  if (j % 2 === 0) return { t: PREP + r * cyc, type: 'up', n: r };
  return { t: PREP + r * cyc + cfg.up * 1000, type: 'down', n: r + 1 };
}
function koNum(n) {
  const u = ['', '하나', '둘', '셋', '넷', '다섯', '여섯', '일곱', '여덟', '아홉'];
  const t = ['', '열', '스물', '서른', '마흔', '쉰', '예순', '일흔', '여든', '아흔'];
  if (n < 1 || n > 99) return String(n);
  return t[Math.floor(n / 10)] + u[n % 10];
}

/* 날짜 — 모두 KST(UTC+9, 일광절약시간 없음)로 고정한다. 기기 시간대와 무관 */
const H9 = 9 * 3600e3, DAY_MS = 864e5;
const kday = ts => new Date(ts + H9).toISOString().slice(0, 10);
const dms = d => Date.parse(d + 'T00:00:00Z'); // 날짜 키 → 그날 UTC 자정(날짜 계산 전용)
const kadd = (d, n) => new Date(dms(d) + n * DAY_MS).toISOString().slice(0, 10);
const kdow = d => new Date(dms(d)).getUTCDay();
const kweekend = d => { const w = kdow(d); return w === 0 || w === 6; };
const kweek = d => kadd(d, -((kdow(d) + 6) % 7));
const ddiff = (a, b) => Math.round((dms(b) - dms(a)) / DAY_MS);
const kts = (d, hh = 12, mm = 30) => dms(d) - H9 + (hh * 60 + mm) * 60000; // KST d hh:mm의 시각
const khour = ts => Math.floor((((ts + H9) % DAY_MS) + DAY_MS) % DAY_MS / 3600e3);
const dayKey = kday, addDays = kadd, isWeekend = kweekend;
// parseDay: 날짜 키 → 그날 UTC 자정. 날짜 계산 전용이며 실제 시각(KST 0시)이 아니므로 시각으로 쓰지 말 것(시각은 kts)
const parseDay = dms;
const weekStart = ts => kweek(kday(ts));

/* 신분과 계급 — 설계 2절. open:false는 보여 주기만 한다 */
const STATUSES = [
  { id: 'enl', name: '병', up: 1.5, down: 1.5, hold: 0, open: true,
    ranks: [[3, '훈련병'], [6, '이병'], [9, '일병'], [12, '상병'], [15, '병장']] },
  { id: 'nco', name: '부사관', up: 1.5, down: 3, hold: 0, open: true,
    ranks: [[5, '하사'], [8, '중사'], [11, '상사'], [14, '원사']] },
  { id: 'off', name: '장교', up: 1.5, down: 3, hold: 1, open: false,
    ranks: [[4, '소위'], [6, '중위'], [8, '대위'], [10, '소령'], [12, '중령'], [14, '대령']] },
  { id: 'gen', name: '장성', up: 1.5, down: 3, hold: 1, open: false,
    ranks: [[16, '준장'], [18, '소장'], [20, '중장'], [22, '대장']] }
];
const isTest = h => (h.mode || 'test') === 'test';
function rankIdx(si, n) { let r = -1; STATUSES[si].ranks.forEach(([m], i) => { if (n >= m) r = i; }); return r; }
// 세트 박자가 충족하는 가장 높은 열린 신분. 없으면 -1
function beatStatus(h, unlocked) {
  for (let i = Math.min(unlocked, STATUSES.length) - 1; i >= 0; i--) {
    const s = STATUSES[i];
    if (s.open && h.up >= s.up && h.down >= s.down && (h.hold || 0) >= s.hold) return i;
  }
  return -1;
}

/* 경험치 RULE_V2 — 설계 문서 2026-12-23-xp-rule-v2-design.md 3절. 기록 전체를 시간순으로 다시 매긴다 */
const RULE_V2 = Object.freeze({
  version: 'RULE_V2',
  dailySets: 3,            // 하루 처음 3세트(1개 이상)만 경험치
  weekDays: 5,             // 한 주(월~일)에 경험치를 받는 날은 처음 5일
  setRepsMax: 5,           // 세트 XP = min(개수, 5)
  supplyNeed: 6,           // 보급 문턱 = 그날 경험치 세트 개수 합 ≥ min(6, 병 박자 최고). 측정 전이면 6
  supply: [[0.70, 10], [0.25, 15], [0.05, 25]], // 평일 보급 추첨 확률·값. 서버(supply_of)가 뽑으므로 계산에는 안 쓰고 도움말 문구에만 쓴다
  pity: 20,                // 평일 20일 연속 +25가 없으면 다음 평일은 +25(천장) — 도움말 문구용
  weekendSupply: 10,       // 주말 보급은 +10 고정
  returnGap: 3, returnMin: 15, returnEvery: 28, // 평일 3일 이상 쉬고 온 날 보급 최소 +15, 28일에 1번
  rankStep: 30,            // 경신 단가 = 30 ÷ 그 신분 계급 간격(병·부사관 10, 장교·장성 15)
  pbAbove: 3,              // 적립 인정 상한 = 그 신분 마지막 계급 문턱 + 3 (병 18, 부사관 17, 장교 17, 장성 25)
  recentDays: 28, recentBonus: 30, recentEvery: 28, // 4주 최고 경신: 최근 28일 측정 최고를 넘으면(평생 최고 이하) 30 적립, 28일에 1번
  measureWeekCap: 30,      // 측정 보너스 지급은 사람 단위 한 주 30까지(모든 신분 합)
  payWithin: 2,            // 지급은 n ≥ 그 신분 최고 − 2인 측정 세트에서만
  chal: 10, chalTempo: 0.5,// 박자 도전: 내려오기를 현재 신분보다 0.5초 이상 늦춤(올라가기는 같거나 느리게), 목표 = 현재 계급 문턱(다시 계산), 주 1회 +10
  hobongXp: 300,           // 300 XP = 1호봉
  flagRise: 5, flagDays: 28, // 「확인 권장」: 28일 전 기준보다 5개 이상 오른 경신, 또는 첫 측정이 그 신분 마지막 계급 문턱 이상
  officerHobong: 20,       // 장교 해금 = 원사 AND (그 세트 시각의) 근속 20호봉, 한 번 열리면 영구 — 장교는 아직 잠김
  sickWeekdays: 30         // 부상 휴가: 평일 최대 30일(그 뒤는 계산에서 무시)
});
const DAILY_CAP = RULE_V2.dailySets, XP_CAP = 60, HOBONG_XP = RULE_V2.hobongXp, SICK_WEEKDAYS = RULE_V2.sickWeekdays;
const topTh = si => { const r = STATUSES[si].ranks; return r[r.length - 1][0]; };
const pbUnit = si => { const r = STATUSES[si].ranks; return RULE_V2.rankStep / (r[1][0] - r[0][0]); };
const sameTempoPrev = si => si > 0 && STATUSES[si].up === STATUSES[si - 1].up && STATUSES[si].down === STATUSES[si - 1].down && (STATUSES[si].hold || 0) === (STATUSES[si - 1].hold || 0);
// 같은 시각이면 id 순. localeCompare는 기기 언어에 따라 순서가 달라지므로 코드 단위 비교를 쓴다(Deno 서버와 같음)
const cmpId = (x, y) => { const a = String(x || ''), b = String(y || ''); return a < b ? -1 : a > b ? 1 : 0; };
function weekdaysBetween(prev, day, hol) { let n = 0, d = kadd(prev, 1); while (d < day) { if (!kweekend(d) && !(hol && hol.has(d))) n++; d = kadd(d, 1); } return n; }
// 부상 휴가 날 집합: 시작일부터 평일(공휴일 제외) 30일째까지(중간의 주말·공휴일 포함). end가 있으면 그날까지, 없으면 30일
const validDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(dms(d)) && kday(dms(d)) === d;
function sickDays(sick, hol) {
  const out = new Set();
  (Array.isArray(sick) ? sick : []).forEach(s => {
    // 잘못된 항목(start 없음·날짜 형식 틀림, end가 있는데 틀림)은 무시하고 계속 계산한다
    if (!s || !validDay(s.start) || (s.end != null && s.end !== '' && !validDay(s.end))) return;
    let d = s.start, c = 0;
    while (c < SICK_WEEKDAYS && (!s.end || d <= s.end)) { out.add(d); if (!kweekend(d) && !(hol && hol.has(d))) c++; d = kadd(d, 1); }
  });
  return out;
}
// 박자 도전 성공 판정은 여기 한 곳에서만 한다(서버 판정식): 올라가기 ≥ 현재 신분 올라가기, 내려오기 ≥ 현재 신분 내려오기 +0.5초, 개수 ≥ 그 시각 현재 계급 문턱. 저장된 target·challengeOk는 보지 않는다
// 참조 구현(rules_final.js)은 올라가기도 +0.5초를 요구하지만, 기존 앱·12-21 설계 3.4절과 같이 내려오기만 +0.5초로 정했다(2026-12-23 결정) — 참조 구현과 다른 점은 이것뿐이다
function chalCheck(h, best, unlockedN) {
  const st = statusOf({ best, unlocked: unlockedN }), cs = STATUSES[st.si < 0 ? 0 : st.si], goal = st.si < 0 ? 3 : STATUSES[st.si].ranks[st.ri][0];
  const upOk = h.up >= cs.up, downOk = h.down >= cs.down + RULE_V2.chalTempo, tempo = upOk && downOk && (h.hold || 0) >= cs.hold;
  return { ok: tempo && h.n >= goal, tempo, upOk, downOk, goal };
}
/* opts: supplyOf(day) — 서버가 정한 평일 보급 값(모르면 undefined → 그 세트 lotx 0, row.supplyPending)
 *       holidays(Set), sick([{start,end}]) — 부상 휴가 날의 세트는 xp 0(기록·최고에는 반영)
 *       collectSupplyDays — true면 보급 문턱을 넘은 평일 목록을 result.supplyDays로 돌려준다(서버가 supply_of를 부를 날짜)
 *       hobongAt(day, xpSoFar) — 장교 해금 판정용(장교가 잠긴 지금은 쓰이지 않음) */
function scoreHistory(hist, opts = {}) {
  const R = RULE_V2, hol = opts.holidays || null, sickSet = sickDays(opts.sick, hol), supplyDays = [];
  const list = hist.slice().sort((a, b) => (a.at - b.at) || cmpId(a.id, b.id));
  const NS = STATUSES.length, best = Array(NS).fill(0), meas = STATUSES.map(() => []);
  let pool = 0, paid = 0, xpTotal = 0, flags = 0, offPerm = false;
  const perDay = {}, dayReps = {}, wkDays = {}, supplied = new Set(), chalWeek = new Set(), weekPaid = {};
  let lastActive = null, curDay = null, prevActive = null, lastReturn = null, lastRecent = null;
  const unlocked = day => {
    let u = 1;
    while (u < NS) {
      if (best[u - 1] < topTh(u - 1)) break;
      if (STATUSES[u].id === 'off' && !offPerm) {
        // 정본은 「그 세트 시각까지의 경험치·감봉」. 지금은 감봉을 빼고 센다(장교가 잠겨 있어 무해) — Task 6에서 hobongAt(감봉 포함)을 넘긴다
        const hb = opts.hobongAt ? opts.hobongAt(day, xpTotal) : 1 + Math.floor(xpTotal / R.hobongXp);
        if (hb < R.officerHobong) break; offPerm = true;
      }
      u++;
    }
    return u;
  };
  const rows = list.map(h => {
    const day = kday(h.at), wk = kweek(day), counts = h.n > 0, sick = counts && sickSet.has(day);
    if (day !== curDay) { curDay = day; prevActive = lastActive; }
    const dayIdx = perDay[day] || 0; let xpDay = true;
    if (counts) {
      const wd = wkDays[wk] || (wkDays[wk] = new Set());
      if (sick) xpDay = false; // 부상 휴가 날은 경험치 날(주 5일)에 세지 않는다
      else { if (!wd.has(day) && wd.size < R.weekDays) wd.add(day); xpDay = wd.has(day); }
      perDay[day] = dayIdx + 1; lastActive = day;
    }
    const dayFull = counts && dayIdx >= R.dailySets, weekFull = counts && !sick && !xpDay;
    const capped = dayFull || weekFull;
    const test = isTest(h), si = test ? beatStatus(h, unlocked(day)) : -1;
    const plain = test && si >= 0 && !h.challenge;
    const prevBest = si >= 0 ? best[si] : 0;
    let flag = false, recent = false, gain = 0;
    if (plain && counts) {
      const ms = meas[si];
      if (h.n > best[si]) {
        if (!ms.length) flag = h.n >= topTh(si);
        else { const old = ms.filter(([d]) => ddiff(d, day) >= R.flagDays); const ref = old.length ? Math.max(...old.map(x => x[1])) : ms[0][1]; flag = h.n - ref >= R.flagRise; }
        const cap = topTh(si) + R.pbAbove, floor = sameTempoPrev(si) ? best[si - 1] : 0;
        const oldL = Math.max(floor, Math.min(best[si], cap)), newL = Math.max(floor, Math.min(h.n, cap));
        // 첫 측정(그 신분에서 처음 1개 이상 잰 기록)은 기준선 — 적립하지 않는다(2026-12-23 사용자: 첫 측정 적립이 주 상한을 채워 그 뒤 PB 보상을 가림)
        gain = best[si] > 0 ? Math.round(Math.max(0, newL - oldL) * pbUnit(si)) : 0; pool += gain; best[si] = h.n;
      } else {
        const win = ms.filter(([d]) => ddiff(d, day) < R.recentDays);
        if (win.length && h.n > Math.max(...win.map(x => x[1])) && (!lastRecent || ddiff(lastRecent, day) >= R.recentEvery)) { recent = true; lastRecent = day; pool += R.recentBonus; }
      }
      if (flag) flags++;
      ms.push([day, h.n]);
    }
    const chal = test && h.challenge ? chalCheck(h, best, unlocked(day)) : null;
    let xp = 0, base = 0, pbx = 0, lotx = 0, chx = 0, supplyPending = false;
    if (counts && !capped && !sick) {
      base = Math.min(h.n, R.setRepsMax);
      if (plain && h.n >= best[si] - R.payWithin) {
        const left = R.measureWeekCap - (weekPaid[wk] || 0);
        pbx = Math.max(0, Math.min(left, pool - paid));
        if (pbx) { paid += pbx; weekPaid[wk] = (weekPaid[wk] || 0) + pbx; }
      }
      if (chal && chal.ok && !chalWeek.has(wk)) { chalWeek.add(wk); chx = R.chal; }
      dayReps[day] = (dayReps[day] || 0) + h.n;
      const need = best[0] > 0 ? Math.min(R.supplyNeed, best[0]) : R.supplyNeed;
      if (!supplied.has(day) && dayReps[day] >= need) {
        supplied.add(day);
        const weekend = kweekend(day);
        if (!weekend) supplyDays.push(day);
        const raw = weekend ? R.weekendSupply : (opts.supplyOf && !opts.collectSupplyDays ? opts.supplyOf(day) : undefined);
        const v = raw == null || raw === '' ? NaN : Number(raw); // 서버가 "15"처럼 문자열로 줘도 숫자로 받는다
        if (Number.isFinite(v)) lotx = v; else supplyPending = true; // 서버 값을 아직 모름: 0으로 두고 표시만 한다
        if (prevActive && weekdaysBetween(prevActive, day, hol) >= R.returnGap && (!lastReturn || ddiff(lastReturn, day) >= R.returnEvery)) { if (!supplyPending) lotx = Math.max(lotx, R.returnMin); lastReturn = day; }
      }
      xp = base + pbx + chx + lotx;
    }
    xpTotal += xp;
    return { h, day, wk, si, prevBest, capped, dayFull, weekFull, sick, targetHit: plain && counts && h.n > prevBest, flag, recent, gain, xp, base, pbx, lotx, chx, supplyPending,
      chalOk: chal ? chal.ok : false, goal: chal ? chal.goal : 0, chalTempo: chal ? chal.tempo : false, chalUpOk: chal ? chal.upOk : false, chalDownOk: chal ? chal.downOk : false };
  });
  const out = { rows, best, unlocked: unlocked(curDay), xpTotal, pending: pool - paid, flags, sickSet, wkDays, perDay }; // 뒤의 세 값은 화면용 판단(dayState)이 같은 기준으로 쓴다
  if (opts.collectSupplyDays) out.supplyDays = supplyDays;
  return out;
}
function statusOf(sc) {
  let si = -1, ri = -1;
  sc.best.forEach((b, i) => { const r = rankIdx(i, b); if (r >= 0) { si = i; ri = r; } });
  return { si, ri, label: si < 0 ? '입소 대기' : STATUSES[si].ranks[ri][1], unlocked: sc.unlocked };
}
function challengeGoal(sc) { const st = statusOf(sc); return st.si < 0 ? 3 : STATUSES[st.si].ranks[st.ri][0]; }

/* 호봉·감봉 — 설계 3절. 운동한 날 = 1개 이상 세트가 있는 날. 공휴일·휴가권·부상 휴가 날은 쉰 날로 세지 않는다 */
const LEAVE_DAYS = 5, PENALTY_DAYS = 10, WARN_DAYS = 7, LEAVES_PER_MONTH = 2, STRIPE_EVERY = 5, STAR_EVERY = 25;
// 도움말 「평일 열흘 꽉 채우면 약 1호봉」의 근거: 하루 세트 경험치(3세트 × 5) + 평균 보급(약 12) ≈ 27, 열흘이면 약 270 ≈ HOBONG_XP. 규칙을 바꾸면 이 기준일수도 다시 정한다(시험이 어긋남을 잡는다)
const FULL_DAYS_PER_HOBONG = 10;
function leaveDays(leaves, hol) {
  const off = new Set();
  (leaves || []).forEach(k => { let d = k, c = 0; while (c < LEAVE_DAYS) { if (!kweekend(d) && !(hol && hol.has(d))) { off.add(d); c++; } d = kadd(d, 1); } });
  return off;
}
// opts: holidays(Set), sick([{start,end}])
function hobongOf(sc, leaves, now, opts = {}) {
  const hol = opts.holidays || null;
  const out = { hobong: Math.max(1, 1 + Math.floor(sc.xpTotal / HOBONG_XP)), missed: 0, warn: false, penalties: 0 };
  const act = sc.rows.filter(r => r.h.n > 0);
  if (act.length) {
    const days = new Set(act.map(r => kday(r.h.at))), off = leaveDays(leaves, hol), sick = sickDays(opts.sick, hol), today = kday(now);
    let d = kday(act[0].h.at), missed = 0, pen = 0;
    while (d < today) { // 오늘은 아직 끝나지 않았으므로 어제까지 센다
      if (days.has(d)) missed = 0;
      else if (!kweekend(d) && !off.has(d) && !sick.has(d) && !(hol && hol.has(d)) && ++missed >= PENALTY_DAYS) { pen++; missed = 0; }
      d = kadd(d, 1);
    }
    if (days.has(today)) missed = 0;
    Object.assign(out, { hobong: Math.max(1, out.hobong - pen), missed, warn: missed >= WARN_DAYS, penalties: pen });
  }
  out.stripes = Math.floor(out.hobong / STRIPE_EVERY) % (STAR_EVERY / STRIPE_EVERY); out.stars = Math.floor(out.hobong / STAR_EVERY); // 5호봉마다 줄, 25호봉마다 별(별이 생기면 줄은 0부터)
  return out;
}
// 근속 각인판 단계(표시 전용): 1~9 구리, 10~24 은, 25~49 금, 50 이상 빨강
const HOBONG_TIERS = [[50, 'red'], [25, 'gold'], [10, 'silver'], [1, 'copper']];
function hobongTier(n) { const t = HOBONG_TIERS.find(([from]) => n >= from); return t ? t[1] : 'copper'; }
// 28일 휘장(표시 전용): 최근 28일 평일 중 휴가·공휴일·부상 휴가를 뺀 날이 분모, 실제로 세트를 한 날이 분자
function badgeOf(sc, leaves, now, opts = {}) {
  const hol = opts.holidays || null, off = leaveDays(leaves, hol), sick = sickDays(opts.sick, hol);
  const days = new Set(sc.rows.filter(r => r.h.n > 0).map(r => kday(r.h.at)));
  const today = kday(now);
  let d = kadd(today, -27), den = 0, att = 0;
  for (let i = 0; i < 28; i++, d = kadd(d, 1)) {
    if (kweekend(d) || off.has(d) || sick.has(d) || (hol && hol.has(d))) continue;
    if (d === today && !days.has(d)) continue; // 오늘은 오늘 운동했을 때만 분모에 넣는다(운동 전 등급이 떨어져 보이지 않게, 표시 전용)
    den++; if (days.has(d)) att++;
  }
  if (den < 8) return { att, den, label: '휴가' };
  const r = att / den;
  return { att, den, label: r >= 1 ? '개근' : r >= 0.8 ? '금' : r >= 0.6 ? '은' : r >= 0.4 ? '동' : '-' };
}
function leavesLeft(leaves, now) { const m = dayKey(now).slice(0, 7); return Math.max(0, LEAVES_PER_MONTH - leaves.filter(k => k.startsWith(m)).length); }

/* 아까운 숫자 — 설계 3.3절 */
function nearMiss(sc, row) {
  const h = row.h;
  if (row.capped && !isTest(h)) return row.dayFull ? '오늘 경험치는 3세트까지예요. 내일 다시' : '이번 주 경험치는 5일까지예요. 다음 주에 다시'; // 측정 세트는 계급 정보를 보여 준다(한도는 rXp가 말함)
  if (!isTest(h)) return '경험치는 5개면 다 차요';
  if (h.challenge) {
    if (row.chalOk) return row.chx > 0 ? `박자 도전 성공 (목표 ${row.goal}개)` : '이번 주 도전 보너스는 이미 받았어요'; // 같은 주 둘째 도전·한도에 걸린 세트는 조건은 맞아도 보너스가 없다
    if (!row.chalTempo) return !row.chalUpOk && !row.chalDownOk ? '올라가기는 신분 박자로 지키고 내려오기는 0.5초 늦춰야 해요' : !row.chalUpOk ? '올라가기를 신분 박자로 지켜야 해요' : !row.chalDownOk ? '박자 도전은 내려오기를 0.5초 늦춰야 해요' : '박자 도전 박자를 지키지 못했어요';
    return `${h.n}개째에서 놓침, ${row.goal - h.n}개 차이`;
  }
  if (row.si < 0) return '박자가 1.5초보다 빨라 계급에는 넣지 않았어요';
  if (!row.targetHit) return `목표(최고 +1 = ${row.prevBest + 1}개)에 ${row.prevBest + 1 - h.n}개 모자람`;
  const s = STATUSES[row.si], nx = s.ranks.find(([m]) => m > h.n);
  if (nx) return `다음 계급(${nx[1]})까지 ${nx[0] - h.n}개`;
  const ns = STATUSES[row.si + 1];
  // 이번 세트로 처음 열렸을 때만 알린다(이전 최고가 마지막 계급 미만이었을 때)
  if (ns && ns.open && sc.unlocked > row.si + 1 && row.prevBest < s.ranks[s.ranks.length - 1][0]) return `${ns.name} 박자(${ns.up}/${ns.down}초)가 열렸어요`;
  return `${s.name} 최고 계급이에요`;
}
/* 화면용 판단 — UI 설계 3·4·5·6·15절. 모두 순수 함수 */
// 그날(세트가 없어도) 경험치를 받을 수 있는 날인지 — scoreHistory와 같은 기준: 부상 휴가 날 / 주 5일이 찼고 그날이 그 안에 없음 / 하루 3세트를 다 씀
function dayState(sc, day) {
  const wd = (sc.wkDays || {})[kweek(day)], sick = !!sc.sickSet && sc.sickSet.has(day);
  return { sick, weekFull: !sick && !!wd && wd.size >= RULE_V2.weekDays && !wd.has(day), dayFull: !sick && ((sc.perDay || {})[day] || 0) >= RULE_V2.dailySets };
}
// 오늘 경험치가 쌓인 세트: 1개 이상, 부상 휴가 날이 아니고 하루 3세트·주 5일 한도에 안 걸린 세트(규칙과 같은 기준으로 scoreHistory 결과를 쓴다)
function todaySets(hist, now, opts = {}) {
  const today = kday(now);
  return scoreHistory(hist, opts).rows.filter(r => r.day === today && r.h.n > 0 && !r.sick && !r.capped).length;
}
// 이번 주(월~일) 경험치를 받은 날 수(최대 5)
function weekDaysUsed(hist, now, opts = {}) {
  const wk = weekStart(now);
  return new Set(scoreHistory(hist, opts).rows.filter(r => r.wk === wk && r.h.n > 0 && !r.sick && !r.weekFull).map(r => r.day)).size;
}
// 훈련 권장 개수 = max(1, 현재 신분 최고 − 2). 측정 기록이 없으면 0
function trainSuggest(sc) {
  const st = statusOf(sc), b = sc.best[st.si >= 0 ? st.si : 0];
  return b > 0 ? Math.max(1, b - 2) : 0;
}
const TEST_REVIEW_DAYS = 7;
// 「측정 있음·마지막 측정」의 한 기준: 도전이 아니고 1개 이상이며 계급이 매겨지는 박자(si ≥ 0)의 측정 세트. 부상 휴가 날 측정도 포함(기록·최고에는 들어가므로)
const measuredRows = sc => sc.rows.filter(r => r.si >= 0 && !r.h.challenge && r.h.n > 0);
// 오늘 할 일: first(측정 전) / test(마지막 측정 7일 이상) / train / sick(부상 휴가 날) / weekFull(주 5일이 찼고 오늘이 그 안에 없음)
function todayPlan(hist, now, opts = {}) {
  const sc = scoreHistory(hist, opts), today = kday(now), stt = dayState(sc, today);
  const sets = sc.rows.filter(r => r.day === today && r.h.n > 0 && !r.sick && !r.capped).length;
  const measured = measuredRows(sc), lastTest = measured.reduce((a, r) => Math.max(a, r.h.at), 0);
  let kind = 'train', text, done = sets >= RULE_V2.dailySets;
  if (!measured.length) { kind = 'first'; text = '측정 모드로 첫 세트를 해 보세요 · 계급이 매겨져요'; }
  else if (ddiff(kday(lastTest), today) >= TEST_REVIEW_DAYS) { kind = 'test'; text = '이번 주 측정해 보세요'; }
  if (stt.sick) { text = kind === 'train' ? '부상 휴가 중이에요 · 무리하지 마세요' : '부상 휴가 중에는 측정을 권하지 않아요'; kind = 'sick'; done = true; }
  else if (kind === 'train' && stt.weekFull) { kind = 'weekFull'; text = '이번 주 경험치는 다 찼어요'; done = true; } // 측정 권유(first·test)는 기록·적립에 쓰이므로 그대로 둔다
  else if (kind === 'train') text = done ? '오늘 경험치 다 채웠어요' : `훈련 ${trainSuggest(sc)}개 × ${RULE_V2.dailySets}세트`;
  return { kind, text, done, sets, dots: '●'.repeat(sets) + '○'.repeat(Math.max(0, RULE_V2.dailySets - sets)) };
}
// 오늘의 보급 줄. 상태 인자: false(오프라인)이면 평일 보급 값은 확정 전이라 「연결되면 열려요」, 'login'(로그인 전)이면 「로그인하면 열려요」(생략하면 아는 것으로 본다)
function supplyLine(sc, day, supplyKnown) {
  const closed = supplyKnown === 'login' ? '보급 상자는 로그인하면 열려요' : '보급 상자는 연결되면 열려요';
  const rows = sc.rows.filter(r => r.day === day), got = rows.find(r => r.lotx > 0), pending = rows.some(r => r.supplyPending);
  if (got && (isWeekend(day) || (supplyKnown !== false && supplyKnown !== 'login'))) return got.lotx === 25 ? '오늘은 보급의 날! +25' : `오늘의 보급 +${got.lotx} 받음`;
  if (got || pending) return closed;
  const st = dayState(sc, day), none = '오늘은 보급이 없어요 · ';
  if (st.sick) return none + '부상 휴가 중';
  if (st.weekFull) return none + '이번 주 경험치는 다 찼어요';
  if (st.dayFull) return none + '오늘 경험치 세트를 다 썼어요';
  return `오늘의 보급: ${sc.best[0] > 0 ? Math.min(RULE_V2.supplyNeed, sc.best[0]) : RULE_V2.supplyNeed}개 채우면 열려요`;
}
// 다음 목표 {text, pct(0~100)}
function nextGoal(sc) {
  const st = statusOf(sc), pct = (v, lo, hi) => Math.max(0, Math.min(100, Math.round((v - lo) / (hi - lo) * 100)));
  if (st.si < 0) { const [m, name] = STATUSES[0].ranks[0]; return { text: `${name}까지 ${m - sc.best[0]}개`, pct: pct(sc.best[0], 0, m) }; }
  const s = STATUSES[st.si], rk = s.ranks, b = sc.best[st.si], next = STATUSES[st.si + 1], last = rk.length - 1;
  if (st.ri < last) {
    const nx = rk[st.ri + 1];
    return { text: `${nx[1]}까지 ${nx[0] - b}개` + (st.ri + 1 === last && next && next.open ? ` · ${nx[0]}개면 ${next.name} 박자가 열려요` : ''), pct: pct(b, rk[st.ri][0], nx[0]) };
  }
  if (next && next.open && sc.unlocked > st.si + 1) { const [m, name] = next.ranks[0], nb = sc.best[st.si + 1]; return { text: `${name}까지 ${m - nb}개 · ${next.name} 박자`, pct: pct(nb, 0, m) }; }
  return { text: `${rk[last][1]} 달성 · 다음은 🔒 ???`, pct: 100 };
}
const BADGE_PRIORITY = ['k14', 'k11', 'k8', 'k5', 'r18', 'r15', 'r12', 'r10', 'r9', 'r6', 'r3', 'pb', 't1000', 't500', 't100', 's7', 's3', 'd10', 'dawn', 'first'];
const RECENT_BADGE_DAYS = 7;
// 최근 7일(KST 날짜 기준, 7일 전 포함) 안에 딴 가장 새 배지. have = {배지id: 딴 시각}
function recentAchievement(have, now) {
  const today = kday(now), prio = id => { const i = BADGE_PRIORITY.indexOf(id); return i < 0 ? 99 : i; };
  let pick = null;
  BADGES.forEach(b => {
    const ts = have && have[b.id]; if (!ts) return;
    const ago = Math.max(0, ddiff(kday(ts), today)); if (ago > RECENT_BADGE_DAYS) return;
    if (!pick || ts > pick.ts || (ts === pick.ts && prio(b.id) < prio(pick.id))) pick = { id: b.id, name: b.name, ts, ago };
  });
  return pick && { id: pick.id, name: pick.name, when: pick.ago === 0 ? '오늘' : pick.ago === 1 ? '어제' : `${pick.ago}일 전` };
}
// 순위표 줄 고르기. 입력은 서버 leaderboard 행(정렬은 서버가 한다 — 다시 정렬하지 않는다). rank = 나보다 경험치가 많은 사람 수 + 1(같은 경험치는 같은 순위)
const BOARD_ALL = 10;
function boardRows(rows) {
  const n = rows.length; if (!n) return [];
  const xs = rows.map(r => Number(r.xp)); // 서버가 문자열로 줘도 숫자로 비교한다
  const ranked = rows.map((r, i) => ({ ...r, xp: xs[i], rank: 1 + xs.filter(x => x > xs[i]).length, tie: xs.filter(x => x === xs[i]).length > 1 }));
  if (n <= BOARD_ALL) return ranked;
  const keep = new Set([0, 1, 2]), me = rows.findIndex(r => r.is_me);
  if (me >= 0) for (let i = me - 2; i <= me + 2; i++) if (i >= 0 && i < n) keep.add(i);
  const out = []; let prev = -1;
  ranked.forEach((r, i) => { if (!keep.has(i)) return; if (i > prev + 1) out.push({ gap: true }); out.push(r); prev = i; });
  if (prev < n - 1) out.push({ gap: true });
  return out;
}
// 순위표 아래 한 줄(전체 행을 넣는다)
function boardGap(rows) {
  const i = rows.findIndex(r => r.is_me); if (i < 0) return '';
  const xs = rows.map(r => Number(r.xp)), mine = xs[i], higher = xs.filter(x => x > mine), others = xs.filter((x, j) => j !== i);
  if (higher.length) return `한 칸 위까지 ${Math.min(...higher) - mine} XP`; // 같은 경험치는 건너뛰고 더 높은 사람과 비교
  if (others.some(x => x === mine)) return '공동 1위예요';
  return others.length ? `1위예요 · 2위와 ${mine - Math.max(...others)} XP 차이` : '1위예요';
}
// 최근 days일(오늘 포함, 오래된 날부터): total = 1개 이상 세트의 개수 합, best = 도전이 아닌 측정 최고(없으면 null)
function chartDays(hist, now, days = 28) {
  const today = kday(now), by = {};
  hist.forEach(h => { if (h.n > 0) (by[kday(h.at)] || (by[kday(h.at)] = [])).push(h); });
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = kadd(today, -i), list = by[day] || [], tests = list.filter(h => isTest(h) && !h.challenge);
    out.push({ day, total: list.reduce((a, h) => a + h.n, 0), best: tests.length ? Math.max(...tests.map(h => h.n)) : null });
  }
  return out;
}
// 「?」 안내 문구. 숫자는 RULE_V2·상수에서 넣는다(문구와 규칙이 따로 놀지 않게). 문구 출처: RULE_V2 설계 2-4절
function helpText(key) {
  const R = RULE_V2, E = STATUSES[0], N = STATUSES[1], hd = n => (n === 10 ? '열흘' : `${n}일`), wk = d => d / 7;
  const top = Math.max(...R.supply.map(([, v]) => v));
  const supply = `오늘의 보급: 그날 한 개수가 ${R.supplyNeed}개(내 최고가 ${R.supplyNeed}개보다 적으면 내 최고)에 닿으면 ${R.supply.map(([, v]) => '+' + v).join(', ')} 중 하나. 그날 처음 연 사람이 상자를 열고, 그날 운동한 사람은 모두 같은 보급을 받아요. +${top} 없이 평일 ${R.pity}일이 지나면 다음 평일은 꼭 +${top}예요. 평일 ${R.returnGap}일 이상 쉬고 돌아온 날은 최소 +${R.returnMin}(${wk(R.returnEvery)}주에 1번).`;
  const hobong = lead => `${HOBONG_XP} XP마다 ${lead}. 평일 ${hd(FULL_DAYS_PER_HOBONG)} 꽉 채우면 약 1호봉, 평일 ${PENALTY_DAYS}일을 쉬면 1호봉 감봉이에요(평일 ${WARN_DAYS}일을 쉬면 미리 알려 드려요).`;
  const t = {
    rank: `측정 모드로 잰 한 세트 최고 개수로 정해져요. ${E.name} 박자(올라가기 ${E.up}초·내려오기 ${E.down}초)로 ${E.ranks.map(([m, nm]) => `${m}개 ${nm}`).join(', ')}. ${E.ranks[E.ranks.length - 1][1]}이 되면 ${N.name} 박자(내려오기 ${N.down}초)가 열려요. 훈련 모드 세트는 계급에 들어가지 않아요. 한 번 오른 계급은 내려가지 않아요.`,
    hobong: `${hobong('1호봉 올라요')} 쉬어야 할 때는 휴가권을 쓰세요. 근속 각인판 빛이 ${HOBONG_TIERS[2][0]}호봉 은빛, ${HOBONG_TIERS[1][0]}호봉 금빛, ${HOBONG_TIERS[0][0]}호봉 붉은 빛으로 바뀌어요.`,
    leave: `한 달에 ${LEAVES_PER_MONTH}장. 1장을 쓰면 그날부터 평일 ${LEAVE_DAYS}일은 호봉이 깎이는 날로 세지 않아요.`,
    sick: `부상 휴가는 1년에 한 번, 평일 최대 ${SICK_WEEKDAYS}일까지 쓸 수 있어요. 쉬는 동안 호봉이 깎이지 않고 출석 엠블럼 계산에서도 빠져요. 세트 경험치·보급은 없어요(측정 최고와 적립은 남아요). 부상 휴가 중에는 측정을 권하지 않아요. 끝내기를 누르면 오늘까지 쉬고 내일부터 다시 경험치를 받아요.`,
    board: `이번 주(월~일) 경험치 순서예요. 하루 ${R.dailySets}세트, 한 주 ${R.weekDays}일까지 들어가요. 이번 주 기록이 있는 사람만 보여요. 경험치가 같으면 같은 순위이고, 그 주에 먼저 도달한 사람이 위에 보여요.`,
    supply,
    xp: ['경험치는 이렇게 쌓여요',
      `1. 세트 하나 = 개수만큼 경험치, ${R.setRepsMax}개까지. 측정이든 훈련이든 같아요. 하루 ${R.dailySets}세트, 한 주 ${R.weekDays}일까지 쳐요.`,
      `2. ${supply}`,
      `3. 처음 잰 측정은 기준선이에요. 그 뒤 측정으로 최고 기록이 오르면 1개마다 ${Math.round(pbUnit(0))} XP가 적립돼요. 최고가 안 올라도 최근 ${wk(R.recentDays)}주 최고를 넘으면 ${R.recentBonus} XP가 적립돼요(${wk(R.recentEvery)}주에 1번). 적립은 최고−${R.payWithin}개 이상 한 측정에서 한 주 ${R.measureWeekCap}까지 받아요.`,
      `4. 박자 도전(내려오기 +${R.chalTempo}초로 지금 계급 개수)에 성공하면 주 1회 +${R.chal}.`,
      `5. ${hobong('1호봉')}`,
      '', '계급은 실력, 근속은 꾸준함이에요. 둘은 따로 셉니다.'].join('\n')
  };
  return t[key] || '';
}

/* 내 위치(나 탭) — 최댓값은 외부 집단 대비 추월 인원(첫 비교 노르웨이 청년, 고른 나이대의 「내 또래」, 그 아래 상위 목표 미 해병대), 마일리지(총 횟수)는 내 과거와 단계 목표 대비. 경험치·계급과는 무관한 표시 전용 */
// 첫 비교는 노르웨이 청년, 미 해병대는 그 아래 상위 목표로 내린다(2026-12-25). 노르웨이는 1개부터 셀 수 있는 실측 분포다(해병대는 8개부터·정규분포 추정).
// Aandstad 2021, Eur J Appl Physiol, PMC8505311, CC BY 4.0. 노르웨이 징병검사 17~21세 남성 18,847명(2017~2019), 반동 없이 팔을 다 편 턱걸이.
// 그림 2h 누적 분포를 화소로 읽었다(오차 1%포인트 안팎, 수치표 Online Resource 6은 받지 못함). 정규분포 가정 없는 실측이다.
// beat[n] = 「n개를 하면 앞서는 인원(100명 중)」 = n−1개 이하의 누적 %. n=1..20만 쓰고 beat[0]은 자리 맞춤.
// 20개 이상은 원 그림이 한 칸으로 묶어 구분하지 않는다(cap). 19→20은 반올림하면 같은 값(99)이라 1개 더 해도 그대로다
const NORWAY = Object.freeze({ n: 18847, beat: Object.freeze([0, 12, 18, 24, 30, 36, 43, 50, 57, 63, 69, 80, 85, 89, 92, 94, 96, 97, 98, 99, 99]), cap: 20 });
// 비교할 수 없으면(측정 전·0개·비유한) null. 개수는 정수라 소수는 내림, cap 넘으면 cap
function norwayTop(n) {
  if (!Number.isFinite(n) || n < 1) return null;
  const beat = NORWAY.beat[Math.floor(Math.min(n, NORWAY.cap))];
  return { top: 100 - beat, beat };
}
// 화면 문구: big(큰 글)·sub(아래)·next(다음 목표, 1개 더 해도 그대로면 빈 글 — 거짓 약속을 하지 않는다)·beat(추월 인원, 비교 전 null)·fill(가로 막대 %, 비교 전 null)
function norwayLine(best) {
  const t = norwayTop(best);
  if (!t) return { big: '', sub: '측정 모드로 첫 세트를 재면 비교가 시작돼요', next: '', beat: null, fill: null };
  const up = norwayTop(best + 1);
  return { big: `노르웨이 청년 남성 100명 중 ${t.beat}명 추월`, sub: `징병검사를 받은 17~21세 기준 · 상위 ${t.top}%`,
    next: up.beat > t.beat ? `1개 더 하면 ${up.beat}명 추월` : '', beat: t.beat, fill: t.beat };
}
// 상위 목표(사용자 2026-12-25): 미 해병대는 첫 비교에서 내려와 카드 아래 한 줄이 된다. 아래는 그 바탕 자료.
// Keefer·DeBeliso 2020, 미 해병대 현역 병사 남성 PFT 턱걸이. 평균·표준편차로 정규분포를 가정한 추정이다.
// from 미만은 분포 꼬리라 근사를 믿기 어렵고, cap은 만점 개수라 그 위는 기록이 몰려 구분할 수 없다
// cap 23 = 미 해병대 체력시험 턱걸이 만점, 21~35세 남성(Looney 외 2024, Frontiers in Physiology 10.3389/fphys.2024.1406749 표 1)
const MARINE = Object.freeze({ n: 19678, mean: 18.0, sd: 5.0, from: 8, cap: 23 });
// 오차함수 근사(Abramowitz–Stegun 7.1.26, 오차 1.5e-7 이하)
function erf(x) {
  const a = Math.abs(x), t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return x < 0 ? -y : y;
}
// 상위 %. 개수는 정수라 n-0.5를 경계로 본다(연속성 보정). 비교할 수 없으면 null
function marineTop(n) {
  if (!Number.isFinite(n) || n < MARINE.from) return null;
  const z = (Math.min(n, MARINE.cap) - 0.5 - MARINE.mean) / MARINE.sd, top = Math.round(100 * (1 - (1 + erf(z / Math.SQRT2)) / 2));
  return { top, beat: 100 - top, capped: n >= MARINE.cap };
}
// 「내 위치」 카드 아래 한 줄(측정 전이면 빈 글). 추월 인원 = 100 − 추정 상위 %(%는 내지 않는다 — 사용자 2026-12-25, 같은 수라도 추월 인원이 더 와닿는다).
// 만점(cap 이상)은 추월 숫자도 %도 내지 않는다: 만점에 기록이 몰려 그 위 순위는 자료가 말해 주지 않는다(검토 2026-12-25)
function marineGoal(best) {
  if (!Number.isFinite(best) || best < 1) return '';
  const t = marineTop(best), lead = '상위 목표 · ';
  if (!t) return `${lead}미 해병대 비교는 ${MARINE.from}개부터예요(${MARINE.from - best}개 남음)`;
  if (t.capped) return `${lead}미 해병대 체력시험 만점 ${MARINE.cap}개 달성`;
  const up = marineTop(best + 1);
  return `${lead}미 해병대 남성 100명 중 ${t.beat}명 추월, 1개 더 하면 ${up.capped ? '만점' : `${up.beat}명`}`;
}
// (20261225c 화면 호환용으로 한 판 더 내보내던 해병대 큰 글 함수는 20261225e에서 지웠다. 20261225d 화면은 그 함수를 쓰지 않는다)

// 내 또래(사용자 2026-12-25): 고른 나이대의 남성과 비교한다. 순위는 미 해안경비대, 한국은 1983년 부산 시민 평균. 두 표 모두 원문을 직접 확인했다
// 순위: 미 해안경비대 Fitness Study Phase I(2013-11-30) 표 8, 남성 900명(자원자), 연령별 턱걸이 백분위 25/50/75/90/95
//   30세 미만 2/5.5/9.25/13/15 · 30대 1/4/8/11/13 · 40대 0/2/5/11/13, 10백분위는 셋 다 0. 미 연방기관 문서다
//   보고서에 자세(그립·반동) 기준이 없다. 50대는 남녀 합쳐 16명뿐이라 쓰지 않는다(cg null)
//   https://www.dcms.uscg.mil/Portals/10/CG-1/cg111/docs/HPM/Phase-I-Fitness-Study.pdf
// 한국: 서울대 체육연구소 1983 「체육공원용 체력평가 기준치 설정을 위한 기초연구」 표 11, 부산 시민 21세 이상 남성 265명 평균(58·80·85·42명, 18~20세 49명은 쓰지 않는다. 반동·비틀기 불인정)
//   21~30세 5.72 · 31~40세 4.47 · 41~50세 2.73 · 51세 이상 2.21 → 소수 한 자리로 반올림해 kr에 넣었다
//   비교적 건강한 사람 위주로 모았고, 연구진이 한국인 대표치로 보기 무리라고 밝혔다. 나이 구간이 해안경비대(30대)와 한 살 어긋난다(31~40세) — krAge로 그대로 보인다
//   https://www.sports.re.kr/pyxis-api/1/digital-files/9cef6f14-26bf-48c1-be40-f7c18eff1bd8
// cg = [백분위 p, 값 v]: 「v개 이하인 사람이 p%」. 키는 나이대('20'·'30'·'40'·'50'), 화면 버튼의 data-a와 같다
const peerCg = (...v) => Object.freeze([10, 25, 50, 75, 90, 95].map((p, i) => Object.freeze([p, v[i]])));
const PEER = Object.freeze({
  20: Object.freeze({ name: '20대', cg: peerCg(0, 2, 5.5, 9.25, 13, 15), krAge: '21~30세', kr: 5.7 }),
  30: Object.freeze({ name: '30대', cg: peerCg(0, 1, 4, 8, 11, 13), krAge: '31~40세', kr: 4.5 }),
  40: Object.freeze({ name: '40대', cg: peerCg(0, 0, 2, 5, 11, 13), krAge: '41~50세', kr: 2.7 }),
  50: Object.freeze({ name: '50대 이상', cg: null, krAge: '51세 이상', kr: 2.2 })
});
// 두 자료의 표본 수·연도(도움말과 kr 문구가 여기서 읽는다)
const PEER_SRC = Object.freeze({ cg: Object.freeze({ n: 900, year: 2013 }), kr: Object.freeze({ n: 265, year: 1983 }) });
// 10배 정수 → 소수 한 자리 글(부동소수 오차 없이, 정수면 .0 없이). t ≥ 0
const tenths = t => `${Math.floor(t / 10)}${t % 10 ? '.' + (t % 10) : ''}`;
// 화면 문구 { big, sub, next, kr }. 나이대가 PEER의 제 키(글자)가 아니면 null — 상속 속성('__proto__' 등)과 숫자·배열 같은 저장값을 받지 않는다
// 「p명 이상 추월」: best가 값 v를 넘을 때만(같으면 아님 — v개 이하가 p%라 v개는 그 p% 안에 든다). 넘은 칸 가운데 가장 큰 p
// next: 다음 칸의 v를 넘는 최소 정수 floor(v)+1까지 남은 개수. 95를 넘었으면 빈 글. 개수는 정수라 소수는 내린다(norwayTop과 같다)
// 한국 평균(kr)은 모두 정수가 아니라 정수 개수와 같아질 수 없다 — 「같아요」 문구가 없는 이유(시험이 고정)
function peerLine(best, age) {
  if (typeof age !== 'string' || !Object.hasOwn(PEER, age)) return null;
  const p = PEER[age], k10 = Math.round(p.kr * 10), kr = `${PEER_SRC.kr.year}년 부산 시민 ${p.krAge} 남성 평균 ${tenths(k10)}개`;
  if (!Number.isFinite(best) || best < 1) return { big: '', sub: '측정 모드로 첫 세트를 재면 비교가 시작돼요', next: '', kr };
  const n = Math.floor(best), d = n * 10 - k10, vs = d > 0 ? `${kr}보다 ${tenths(d)}개 많아요` : `${kr}까지 ${tenths(-d)}개 남았어요`;
  if (!p.cg) return { big: '', sub: '50대 순위는 자료가 적어 한국 평균만 보여요', next: '', kr: vs };
  let i = 0; // 10백분위 값은 0이라 1개 이상이면 늘 넘는다
  p.cg.forEach(([, v], j) => { if (n > v) i = j; }); // 값은 칸마다 줄지 않으므로 마지막으로 넘은 칸이 가장 큰 p
  const up = p.cg[i + 1];
  return { big: `100명 중 ${p.cg[i][0]}명 이상 추월`, sub: `미 해안경비대 ${age === '20' ? '30세 미만' : p.name} 남성 기준`, // 해안경비대 표의 첫 구간은 「30세 미만」
    next: up ? `${Math.floor(up[1]) + 1 - n}개 더 하면 ${up[0]}명 이상 추월` : '', kr: vs };
}
// 우리가 정한 목표이며 통계가 아니다
const MILE_STEPS = Object.freeze({ day: [10, 20, 40, 60], week: [30, 60, 120, 200], month: [120, 240, 480, 800] });
const MILE_RANK_MIN = 4; // 순위는 기록이 있는 지난 기간 전부와 겨루고, 4개가 쌓여야 매긴다.
// 최근 몇 개로 자르지 않는다 — 자르면 그보다 오래된 더 많은 기간을 빼고 「지금까지 가장 많은」이라고 말하게 된다(검토 2026-12-25)
// unit: 'day' | 'week'(월요일 시작) | 'month'(달력 월), 모두 KST. 측정·훈련·도전의 1개 이상 세트를 모두 더한다. 미래 시각 세트는 뺀다
function mileage(hist, now, unit) {
  const keyOf = unit === 'day' ? kday : unit === 'month' ? ts => kday(ts).slice(0, 7) : weekStart;
  const sets = hist.filter(h => h.n > 0 && h.at <= now), key = keyOf(now), by = {};
  sets.forEach(h => { const k = keyOf(h.at); by[k] = (by[k] || 0) + h.n; });
  // cut: 직전 기간의 같은 경과 시점. 달은 같은 일·시각이고, 직전 달이 짧으면 말일의 같은 시각
  let cut = now - (unit === 'day' ? 1 : 7) * DAY_MS;
  if (unit === 'month') {
    const today = kday(now), last = kadd(today.slice(0, 8) + '01', -1), day = today.slice(8) < last.slice(8) ? last.slice(0, 8) + today.slice(8) : last;
    cut = kts(day, 0, 0) + (now - kts(today, 0, 0));
  }
  const prevKey = keyOf(cut), prevSame = sets.filter(h => keyOf(h.at) === prevKey && h.at <= cut).reduce((a, h) => a + h.n, 0);
  const tests = sets.filter(h => keyOf(h.at) === key && isTest(h) && !h.challenge);
  const total = by[key] || 0, past = Object.keys(by).filter(k => k !== key).sort().map(k => by[k]); // 오래된 것부터, 전부
  const step = MILE_STEPS[unit].filter(s => total >= s).length, next = step < MILE_STEPS[unit].length ? MILE_STEPS[unit][step] : null;
  return { total, best: tests.length ? Math.max(...tests.map(h => h.n)) : null, prevSame, past,
    rank: past.length >= MILE_RANK_MIN ? 1 + past.filter(v => v > total).length : null, of: past.length + 1,
    step, next, toNext: next == null ? null : next - total };
}
// 화면 문구: rank(순위·안내)·prev(직전 기간 이맘때와 비교)·next(다음 단계)
function mileLine(m, unit) {
  const [now, prevName, cnt, most] = { day: ['오늘', '어제', '일', '날이에요'], week: ['이번 주', '지난주', '주', '주예요'], month: ['이번 달', '지난달', '달', '달이에요'] }[unit];
  const next = m.next == null ? '최고 단계예요' : `${m.step + 1}단계까지 ${m.toNext}개`;
  if (!m.total) return { rank: `${now} 첫 세트를 기다려요`, prev: '', next }; // 0개일 때는 순위·비교를 말하지 않는다
  const rank = m.rank == null ? `지난 기록이 ${MILE_RANK_MIN}${cnt} 쌓이면 순위가 나와요`
    : m.rank === 1 ? `지금까지 가장 많은 ${most}!` : `기록한 ${m.of}${cnt} 중 ${m.rank}번째로 많아요`;
  const d = m.total - m.prevSame;
  const prev = m.prevSame > 0 ? `${prevName} 이맘때${d ? `보다 ${d > 0 ? '+' : '−'}${Math.abs(d)}개` : '와 같아요'}` : '';
  return { rank, prev, next };
}

/* 마일리지 순위(순위 탭) — 서버 mileage_board 행(이번 주·이번 달 총 개수). 메인 순위는 경험치(boardRows·boardGap)이고 이것은 그 아래 덧붙인 표 */
// 줄 고르기·순번은 경험치 순위와 같은 규칙을 그대로 쓴다(boardRows 재사용 — boardRows는 지문에 드는 함수라 고치지 않는다).
// rows: 서버가 total desc·별명·uid로 정렬한 것. 돌려줌: boardRows 결과에 total(숫자) — 동점은 같은 번호, 10명 넘으면 위 3명 + 나 앞뒤 2명
function mileBoardRows(rows) {
  return boardRows(rows.map(r => ({ ...r, xp: Number(r.total) }))).map(r => (r.gap ? r : { ...r, total: r.xp }));
}
// 목록 아래 한 줄. unit: 'week' | 'month'. 0개면 순위를 말하지 않고, 혼자면 비교할 사람이 없어 말하지 않는다
function mileBoardGap(rows, unit) {
  const i = rows.findIndex(r => r.is_me); if (i < 0) return '';
  const xs = rows.map(r => Number(r.total)), mine = xs[i], higher = xs.filter(x => x > mine), others = xs.filter((x, j) => j !== i);
  if (!(mine > 0)) return `${unit === 'month' ? '이번 달' : '이번 주'} 첫 세트를 기다려요`;
  if (higher.length) return `한 칸 위까지 ${Math.min(...higher) - mine}개`; // 같은 개수는 건너뛰고 더 많은 사람과 비교
  if (others.some(x => x === mine)) return '공동 1위예요';
  return others.length ? `1위예요 · 2위와 ${mine - Math.max(...others)}개 차이` : '';
}

/* 기록 id·옮기기 */
function uuid() {
  if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
}
function ensureIds(hist) { let n = 0; hist.forEach(h => { if (!h.id) { h.id = uuid(); n++; } }); return n; }
const minuteKey = h => Math.floor(h.at / 60000) + '|' + h.n + '|' + (h.mode || 'test');
// id가 있는 기록은 id로만 판정하고, 분 단위 비교는 id 없는 기록(붙여넣은 옛 기록)에만 쓴다
function mergeHist(base, extra) {
  const ids = new Set(base.map(h => h.id).filter(Boolean)), mins = new Set(base.map(minuteKey));
  const add = [];
  extra.forEach(h => { if (h.id ? ids.has(h.id) : mins.has(minuteKey(h))) return; add.push(h); if (h.id) ids.add(h.id); mins.add(minuteKey(h)); });
  return base.concat(add).sort((a, b) => b.at - a.at);
}

/* 로그인·동기화 판단 — 올릴 것·지울 것·오류 종류를 화면 밖에서 시험할 수 있게 */
// 서버 표 제약(sets: n 0~100, mode test/train, id 필수)과 같은 기준
function validSet(h) {
  return Number.isInteger(h.n) && h.n >= 0 && h.n <= 100 && ['test', 'train'].includes(h.mode || 'test') && typeof h.id === 'string' && Number.isFinite(h.at);
}
// owner가 없는(아직 안 올린) 기록과 내 계정 기록만 내 것으로 본다
const mine = (hist, uid) => hist.filter(h => !h.owner || h.owner === uid);
// 주 닫힘(서버 sets_guard와 같은 기준): 세트의 KST 주 월요일 + 8일(다음 주 화요일 00:00 KST)부터 그 주 기록은 넣고 고치고 지울 수 없다
const weekClosed = (at, now) => now >= kts(kadd(weekStart(at), 8), 0, 0);
// 올릴 수 있는가: 열린 주이거나, 닫힌 주라도 첫 로그인 가져오기(프로필 생성 시각 전 기록이면서 생성 뒤 7일 안)일 때만.
// 생성 시각을 모르면(null·잘못된 값) 예외를 주지 않는다 — 서버도 프로필이 없으면 거부한다
function uploadable(h, profileCreatedAt, now) {
  if (!weekClosed(h.at, now)) return true;
  const pc = typeof profileCreatedAt === 'number' ? profileCreatedAt : Date.parse(profileCreatedAt);
  return Number.isFinite(pc) && h.at < pc && now < pc + 7 * DAY_MS;
}
// 올릴 기록: 서버에 없는(id 기준) 내 기록 중 서버 제약에 맞는 것. xp는 보내지도 비교하지도 않는다(서버 rescore가 계산).
// 닫힌 주라 서버가 거부할 기록은 push에서 빼 closed로 돌려준다 — 묶음 하나가 거부되면 같은 묶음의 새 기록도 못 올라가기 때문.
// opts: now(기본 지금), createdAt(프로필 생성 시각, 첫 로그인 예외 판정). 순서는 시각순(같으면 id)
function planPush(hist, serverRows, uid, opts = {}) {
  const now = opts.now != null ? opts.now : Date.now(), have = new Set(serverRows.map(r => r.id)), push = [], closed = [];
  mine(hist, uid).filter(h => validSet(h) && !have.has(h.id)).sort((a, b) => (a.at - b.at) || cmpId(a.id, b.id))
    .forEach(h => (uploadable(h, opts.createdAt, now) ? push : closed).push(h));
  return { push, closed };
}
// 서버가 계산한 세트 xp를 같은 id 기록의 sxp로 둔다(바꾼 개수). 화면은 서버 값이 있으면 그것을 먼저 보인다
function setServerXp(hist, rows) {
  const m = new Map(); rows.forEach(r => { if (r && r.xp != null && Number.isFinite(Number(r.xp))) m.set(r.id, Number(r.xp)); });
  let n = 0;
  hist.forEach(h => { if (m.has(h.id) && h.sxp !== m.get(h.id)) { h.sxp = m.get(h.id); n++; } });
  return n;
}
// 아직 안 올렸는데 서버 제약에 걸려 못 올리는 기록
function invalidSets(hist, uid) { return mine(hist, uid).filter(h => !h.owner && !validSet(h)); }
// 서버에 있는 것이 확인된 기록에 owner를 붙인다(붙인 개수)
function markOwned(hist, ids, uid) {
  const set = new Set(ids); let n = 0;
  hist.forEach(h => { if (set.has(h.id) && !h.owner) { h.owner = uid; n++; } });
  return n;
}
// 로그아웃: 그 계정으로 서버에 올라간 기록은 휴대폰에서 지운다(다시 로그인하면 내려받음)
const forget = (hist, uid) => hist.filter(h => h.owner !== uid);
// 로그인: 다른 계정으로 올라간 기록은 이 휴대폰에서 지운다(그 계정으로 로그인하면 내려받음)
// 저장된 연결 표시(pu.linked)가 지금 계정과 다르면 이전 계정의 흔적이므로 정리한다(uid가 null이면 로그아웃 상태)
const staleLink = (linked, uid) => (linked && linked !== uid ? 'drop' : 'keep');
const dropOthers = (hist, uid) => hist.filter(h => !h.owner || h.owner === uid);
function syncErrorKind(e) {
  if (!e) return 'other';
  if (e instanceof TypeError || /Fetch/.test(e.name || '')) return 'network';
  return e.code ? 'server' : 'other';
}
// 로그인 직후 다음 단계: 별명이 없으면 먼저 정하고(그 전엔 프로필도 기록 올리기도 없음), 올릴 기록이 있고 아직 연결 전이면 묻고, 아니면 바로 동기화
function loginStep({ hasProfile, localCount, linked, uid }) {
  if (!hasProfile) return 'nick';
  return linked !== uid && localCount > 0 ? 'link' : 'sync';
}
const cut12 = s => Array.from(String(s)).slice(0, 12).join('');

/* 기존 배지·통계. 계급 표시는 STATUSES를 쓴다 */
// 등급: 한 세트 개수 기준. 18개 = UDT 만점(사용자 참고 기준)
const TIERS = [
  { min: 0, name: '입소 대기' }, { min: 3, name: '훈련병' }, { min: 6, name: '이병' },
  { min: 9, name: '일병' }, { min: 12, name: '상병' }, { min: 15, name: '병장' }, { min: 18, name: 'UDT 만점' }
];
function tierOf(n) { let t = 0; TIERS.forEach((x, i) => { if (n >= x.min) t = i; }); return t; }
function statsOf(hist, now) {
  const days = new Set(hist.map(h => dayKey(h.at)));
  let streak = 0, d = dayKey(now);
  if (!days.has(d)) d = addDays(d, -1); // 오늘 아직 안 했으면 어제부터 셈
  while (days.has(d)) { streak++; d = addDays(d, -1); }
  // 등급·최고 기록은 측정 모드 기록만, 누적·연속은 두 모드 모두
  const tests = hist.filter(h => (h.mode || 'test') === 'test');
  return { total: hist.reduce((a, h) => a + h.n, 0), best: tests.reduce((a, h) => Math.max(a, h.n), 0), days: days.size, streak, sets: hist.length,
    tests: tests.length, lastTest: tests.reduce((a, h) => Math.max(a, h.at), 0) };
}
// 병 박자(계급이 매겨지는 가장 느린 박자 이상)로 잰, 도전이 아닌 측정 세트
const isEnl = c => c.test && !c.challenge && c.si === 0;
const BADGES = [
  { id: 'first', mark: '입대', name: '입대', desc: '첫 세트를 마치면 무조건', ok: c => c.st.sets >= 1 },
  { id: 'pb', mark: 'PB', name: '최고 기록 경신', desc: '이전 최고보다 많이', ok: c => c.test && !c.challenge && c.prevBest > 0 && c.n > c.prevBest },
  { id: 'r3', mark: '3', name: '훈련병 진급', desc: '한 세트 3개', ok: c => isEnl(c) && c.n >= 3 },
  { id: 'r6', mark: '6', name: '이병 진급', desc: '한 세트 6개', ok: c => isEnl(c) && c.n >= 6 },
  { id: 'r9', mark: '9', name: '일병 진급', desc: '한 세트 9개', ok: c => isEnl(c) && c.n >= 9 },
  { id: 'r10', mark: '10', name: '두 자릿수', desc: '한 세트 10개', ok: c => isEnl(c) && c.n >= 10 },
  { id: 'r12', mark: '12', name: '상병 진급', desc: '한 세트 12개', ok: c => isEnl(c) && c.n >= 12 },
  { id: 'r15', mark: '15', name: '병장 진급', desc: '한 세트 15개', ok: c => isEnl(c) && c.n >= 15 },
  { id: 'r18', mark: '18', name: 'UDT 만점', desc: '한 세트 18개', ok: c => isEnl(c) && c.n >= 18 },
  { id: 'k5', mark: '하사', name: '하사 진급', desc: '부사관 박자 5개', ok: c => c.test && c.si === 1 && !c.challenge && c.n >= 5 },
  { id: 'k8', mark: '중사', name: '중사 진급', desc: '부사관 박자 8개', ok: c => c.test && c.si === 1 && !c.challenge && c.n >= 8 },
  { id: 'k11', mark: '상사', name: '상사 진급', desc: '부사관 박자 11개', ok: c => c.test && c.si === 1 && !c.challenge && c.n >= 11 },
  { id: 'k14', mark: '원사', name: '원사 진급', desc: '부사관 박자 14개', ok: c => c.test && c.si === 1 && !c.challenge && c.n >= 14 },
  // 「UDT 박자」(1.5초 박자로 12개)는 2026-12-24 뺐다 — 기본 박자가 1.5초라 상병 진급과 같은 배지였다. 이미 받은 기록(pu.badges.tempo)은 지우지 않고 목록·개수에서만 빠진다
  { id: 's3', mark: '3일', name: '3일 연속', desc: '3일 연속 훈련', ok: c => c.st.streak >= 3 },
  { id: 's7', mark: '7일', name: '7일 연속', desc: '7일 연속 훈련', ok: c => c.st.streak >= 7 },
  { id: 'd10', mark: '10일', name: '열흘 출석', desc: '훈련한 날 10일', ok: c => c.st.days >= 10 },
  { id: 't100', mark: '100', name: '누적 100개', desc: '모두 합쳐 100개', ok: c => c.st.total >= 100 },
  { id: 't500', mark: '500', name: '누적 500개', desc: '모두 합쳐 500개', ok: c => c.st.total >= 500 },
  { id: 't1000', mark: '1000', name: '누적 1000개', desc: '모두 합쳐 1000개', ok: c => c.st.total >= 1000 },
  { id: 'dawn', mark: '05', name: '새벽 훈련', desc: '오전 6시 전에 완료', ok: c => khour(c.at) < 6 }
];
function newBadges(c, have) { return BADGES.filter(b => !have[b.id] && b.ok(c)).map(b => b.id); }
// 진급 배지를 지난 측정 기록으로 채움: 처음 그 개수를 넘긴 날짜로
function backfillRanks(hist, have) {
  // 실시간 판정(isEnl)과 같은 기준: scoreHistory가 시간순으로 다시 매긴 기록 중 병 박자(si === 0)로 잰, 도전이 아닌 측정 세트
  const tests = scoreHistory(hist).rows.filter(r => r.si === 0 && !r.h.challenge).map(r => r.h), added = [];
  if (!have.first && hist.length) { have.first = hist.reduce((a, h) => Math.min(a, h.at), Infinity); added.push('first'); }
  const ranks = { r3: 3, r6: 6, r9: 9, r10: 10, r12: 12, r15: 15, r18: 18 };
  for (const [id, min] of Object.entries(ranks)) {
    if (have[id]) continue;
    const h = tests.find(x => x.n >= min);
    if (h) { have[id] = h.at; added.push(id); }
  }
  return added;
}

const api = { PREP, eventAt, koNum, dayKey, TIERS, tierOf, statsOf, BADGES, newBadges, backfillRanks,
  addDays, isWeekend, weekStart, parseDay, kts, ddiff, STATUSES, isTest, rankIdx, beatStatus,
  RULE_V2, DAILY_CAP, XP_CAP, HOBONG_XP, SICK_WEEKDAYS, sickDays, scoreHistory, statusOf, challengeGoal,
  LEAVE_DAYS, PENALTY_DAYS, WARN_DAYS, LEAVES_PER_MONTH, leaveDays, hobongOf, hobongTier, badgeOf, leavesLeft,
  nearMiss, boardGap, uuid, ensureIds, mergeHist,
  FULL_DAYS_PER_HOBONG, todaySets, weekDaysUsed, trainSuggest, todayPlan, supplyLine, nextGoal, recentAchievement, boardRows, chartDays, helpText,
  validSet, mine, weekClosed, uploadable, planPush, setServerXp, invalidSets, markOwned, forget, dropOthers, staleLink, syncErrorKind, cut12, loginStep };
// 「내 위치」·마일리지 순위는 화면 전용이라 서버 재계산(rescore)이 쓰지 않는다. 지문(compute.js fingerprint = Object.keys(PU))에 들지 않게
// 열거되지 않는 속성으로 내보낸다 — 지문에 들면 서버를 다시 배포하기 전까지 서버 응답의 game 값과 어긋난다. 서버가 쓰게 되면 위 api로 옮길 것
Object.entries({ NORWAY, norwayTop, norwayLine, MARINE, marineTop, marineGoal, PEER, PEER_SRC, peerLine, MILE_STEPS, mileage, mileLine, mileBoardRows, mileBoardGap }).forEach(([k, value]) => Object.defineProperty(api, k, { value }));
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PU = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
