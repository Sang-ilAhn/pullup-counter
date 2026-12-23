// 경험치 규칙 RULE_V2 (검증 반영 수정판) — game.js와 서버 함수에 옮겨 넣을 순수 함수. 이 파일이 규칙의 전부다.
// game.js는 신분표(STATUSES)·박자 판정(beatStatus)·계급(statusOf)만 require로 읽는다(고치지 않음).
// 날짜는 모두 KST(UTC+9, 일광절약시간 없음)로 고정한다 — 기기 시간대와 무관.
'use strict';
const G = require('../../../game.js');
const S = G.STATUSES;

const RULE_V2 = Object.freeze({
  version: 'RULE_V2',
  dailySets: 3,            // 하루 처음 3세트(1개 이상)만 경험치
  weekDays: 5,             // 한 주(월~일)에 경험치를 받는 날은 처음 5일
  setRepsMax: 5,           // 세트 XP = min(개수, 5)
  supplyNeed: 6,           // 보급 문턱 = 그날 경험치 세트 개수 합 ≥ min(6, 병 박자 최고). 측정 전이면 6
  supply: [[0.70, 10], [0.25, 15], [0.05, 25]], // 평일 보급 추첨(서버가 그날 처음 요청 때 뽑아 고정)
  pity: 20,                // 평일 20일 연속 +25가 없으면 다음 평일은 +25(천장)
  weekendSupply: 10,       // 주말 보급은 +10 고정
  salt: 'pullup-supply-v1',// 시뮬레이션에서 서버 추첨을 흉내 내는 데만 씀
  returnGap: 3, returnMin: 15, returnEvery: 28, // 평일 3일 이상 쉬고 온 날 보급 최소 +15, 28일에 1번
  rankStep: 30,            // 경신 단가 = 30 ÷ 그 신분 계급 간격(병·부사관 10, 장교·장성 15)
  pbAbove: 3,              // 적립 인정 상한 = 그 신분 마지막 계급 문턱 + 3 (병 18, 부사관 17, 장교 17, 장성 25)
  recentDays: 28, recentBonus: 30, recentEvery: 28, // 4주 최고 경신: 최근 28일 측정 최고를 넘으면(평생 최고 이하) 30 적립, 28일에 1번
  measureWeekCap: 30,      // 측정 보너스 지급은 사람 단위 한 주 30까지(모든 신분 합)
  payWithin: 2,            // 지급은 n ≥ 그 신분 최고 − 2인 측정 세트에서만
  chal: 10, chalTempo: 0.5,// 박자 도전: 현재 신분 박자 +0.5초 이상, 목표 = 현재 계급 문턱(다시 계산), 주 1회 +10
  hobongXp: 300,           // 300 XP = 1호봉
  flagRise: +(process.env.FLAGRISE || 5), flagDays: 28, // 「확인 권장」: 28일 전 기준보다 5개 이상 오른 경신, 또는 첫 측정이 그 신분 마지막 계급 문턱 이상
  officerHobong: 20        // 장교 해금 = 원사 AND (그 세트 시각의) 근속 20호봉, 한 번 열리면 영구 — 장교는 아직 잠김
});

/* ---------- KST 날짜 ---------- */
const H9 = 9 * 3600e3;
const kday = ts => new Date(ts + H9).toISOString().slice(0, 10);
const dms = d => Date.parse(d + 'T00:00:00Z');
const kadd = (d, n) => new Date(dms(d) + n * 864e5).toISOString().slice(0, 10);
const kdow = d => new Date(dms(d)).getUTCDay();
const kweekend = d => { const w = kdow(d); return w === 0 || w === 6; };
const kweek = d => kadd(d, -((kdow(d) + 6) % 7));
const ddiff = (a, b) => Math.round((dms(b) - dms(a)) / 864e5);
const kts = (d, hh = 12, mm = 30) => dms(d) - H9 + (hh * 60 + mm) * 60000; // KST d hh:mm의 시각

/* ---------- 보급 ---------- */
// FNV-1a 32비트 + murmur3 fmix32 (서버 추첨 흉내용)
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}
function drawRaw(u, rule) { let acc = 0; for (const [p, v] of rule.supply) { acc += p; if (u < acc) return v; } return rule.supply[rule.supply.length - 1][1]; }
// 서버 보급 표 흉내: 평일마다 한 번 뽑고, 평일 pity일 연속 +25가 없으면 다음 평일 +25. 주말은 고정.
const CAL = new Map();
function supplyCalendar(rule = RULE_V2, anchor = '2026-11-02') {
  const key = rule.salt + '|' + rule.pity + '|' + JSON.stringify(rule.supply) + '|' + anchor;
  if (CAL.has(key)) return CAL.get(key);
  const memo = new Map(); let last = kadd(anchor, -1), since = 0;
  const f = day => {
    if (kweekend(day)) return rule.weekendSupply;
    if (day < anchor) return drawRaw(fnv1a(rule.salt + '|' + day) / 4294967296, rule);
    while (last < day) {
      last = kadd(last, 1); if (kweekend(last)) continue;
      let v = drawRaw(fnv1a(rule.salt + '|' + last) / 4294967296, rule);
      if (rule.pity && since >= rule.pity) v = 25;
      since = v === 25 ? 0 : since + 1; memo.set(last, v);
    }
    return memo.get(day);
  };
  CAL.set(key, f); return f;
}

/* ---------- 신분 도우미 ---------- */
const topTh = si => { const r = S[si].ranks; return r[r.length - 1][0]; };
const pbUnit = (si, rule) => { const r = S[si].ranks; return rule.rankStep / (r[1][0] - r[0][0]); };
const sameTempoPrev = si => si > 0 && S[si].up === S[si - 1].up && S[si].down === S[si - 1].down && (S[si].hold || 0) === (S[si - 1].hold || 0);
function weekdaysBetween(prev, day, hol) { let n = 0, d = kadd(prev, 1); while (d < day) { if (!kweekend(d) && !(hol && hol.has(d))) n++; d = kadd(d, 1); } return n; }

/* opts: supplyOf(day) 덮어쓰기(서버 표), holidays(Set), hobongAt(day, xpSoFar) — 장교 해금 판정용(장교가 잠긴 지금은 쓰이지 않음) */
function scoreFinal(hist, rule = RULE_V2, opts = {}) {
  const supplyOf = opts.supplyOf || supplyCalendar(rule);
  const hol = opts.holidays || null;
  const list = hist.slice().sort((a, b) => (a.at - b.at) || String(a.id || '').localeCompare(String(b.id || '')));
  const NS = S.length, best = Array(NS).fill(0), meas = S.map(() => []);
  let pool = 0, paid = 0, xpTotal = 0, flags = 0, offPerm = false;
  const perDay = {}, dayReps = {}, wkDays = {}, supplied = new Set(), chalWeek = new Set(), weekPaid = {};
  let lastActive = null, curDay = null, prevActive = null, lastReturn = null, lastRecent = null;
  const unlocked = day => {
    let u = 1;
    while (u < NS) {
      if (best[u - 1] < topTh(u - 1)) break;
      if (S[u].id === 'off' && !offPerm) {
        const hb = opts.hobongAt ? opts.hobongAt(day, xpTotal) : 1 + Math.floor(xpTotal / rule.hobongXp);
        if (hb < rule.officerHobong) break; offPerm = true;
      }
      u++;
    }
    return u;
  };
  const rows = list.map(h => {
    const day = kday(h.at), wk = kweek(day), counts = h.n > 0;
    if (day !== curDay) { curDay = day; prevActive = lastActive; }
    const dayIdx = perDay[day] || 0; let xpDay = true;
    if (counts) {
      const wd = wkDays[wk] || (wkDays[wk] = new Set());
      if (!wd.has(day) && wd.size < rule.weekDays) wd.add(day);
      xpDay = wd.has(day); perDay[day] = dayIdx + 1; lastActive = day;
    }
    const capped = counts && (dayIdx >= rule.dailySets || !xpDay);
    const test = G.isTest(h), si = test ? G.beatStatus(h, unlocked(day)) : -1;
    const plain = test && si >= 0 && !h.challenge;
    const prevBest = si >= 0 ? best[si] : 0;
    let flag = false, recent = false, gain = 0;
    if (plain && counts) {
      const ms = meas[si];
      if (h.n > best[si]) {
        if (!ms.length) flag = h.n >= topTh(si);
        else { const old = ms.filter(([d]) => ddiff(d, day) >= rule.flagDays); const ref = old.length ? Math.max(...old.map(x => x[1])) : ms[0][1]; flag = h.n - ref >= rule.flagRise; }
        const cap = topTh(si) + rule.pbAbove, floor = sameTempoPrev(si) ? best[si - 1] : 0;
        const oldL = Math.max(floor, Math.min(best[si], cap)), newL = Math.max(floor, Math.min(h.n, cap));
        gain = Math.round(Math.max(0, newL - oldL) * pbUnit(si, rule)); pool += gain; best[si] = h.n;
      } else if (rule.recentBonus) {
        const win = ms.filter(([d]) => ddiff(d, day) < rule.recentDays);
        if (win.length && h.n > Math.max(...win.map(x => x[1])) && (!lastRecent || ddiff(lastRecent, day) >= rule.recentEvery)) { recent = true; lastRecent = day; pool += rule.recentBonus; }
      }
      if (flag) flags++;
      ms.push([day, h.n]);
    }
    let xp = 0, base = 0, pbx = 0, lotx = 0, chx = 0;
    if (counts && !capped) {
      base = Math.min(h.n, rule.setRepsMax);
      if (plain && h.n >= best[si] - rule.payWithin) {
        const left = rule.measureWeekCap - (weekPaid[wk] || 0);
        pbx = Math.max(0, Math.min(left, pool - paid));
        if (pbx) { paid += pbx; weekPaid[wk] = (weekPaid[wk] || 0) + pbx; }
      }
      if (test && h.challenge && !chalWeek.has(wk)) {
        const st = G.statusOf({ best, unlocked: unlocked(day) }), cs = S[st.si < 0 ? 0 : st.si];
        const goal = st.si < 0 ? 3 : S[st.si].ranks[st.ri][0];
        if (h.up >= cs.up + rule.chalTempo && h.down >= cs.down + rule.chalTempo && (h.hold || 0) >= cs.hold && h.n >= goal) { chalWeek.add(wk); chx = rule.chal; }
      }
      dayReps[day] = (dayReps[day] || 0) + h.n;
      const need = best[0] > 0 ? Math.min(rule.supplyNeed, best[0]) : rule.supplyNeed;
      if (!supplied.has(day) && dayReps[day] >= need) {
        supplied.add(day);
        lotx = kweekend(day) ? rule.weekendSupply : supplyOf(day);
        if (rule.returnMin && prevActive && weekdaysBetween(prevActive, day, hol) >= rule.returnGap && (!lastReturn || ddiff(lastReturn, day) >= rule.returnEvery)) { lotx = Math.max(lotx, rule.returnMin); lastReturn = day; }
      }
      xp = base + pbx + chx + lotx;
    }
    xpTotal += xp;
    return { h, day, wk, si, prevBest, capped, flag, recent, gain, xp, base, pbx, lotx, chx };
  });
  return { rows, best, unlocked: unlocked(curDay), xpTotal, pending: pool - paid, flags };
}

/* ---------- 호봉·감봉(운동한 날 = 1개 이상 세트가 있는 날, 공휴일·휴가는 세지 않음) ---------- */
const LEAVE_DAYS = 5, PENALTY_DAYS = 10, WARN_DAYS = 7;
function leaveDays(leaves, hol) { const off = new Set(); (leaves || []).forEach(k => { let d = k, c = 0; while (c < LEAVE_DAYS) { if (!kweekend(d) && !(hol && hol.has(d))) { off.add(d); c++; } d = kadd(d, 1); } }); return off; }
function hobongFinal(sc, leaves, now, rule = RULE_V2, opts = {}) {
  const hol = opts.holidays || null;
  const out = { hobong: Math.max(1, 1 + Math.floor(sc.xpTotal / rule.hobongXp)), missed: 0, warn: false, penalties: 0 };
  const act = sc.rows.filter(r => r.h.n > 0);
  if (act.length) {
    const days = new Set(act.map(r => kday(r.h.at))), off = leaveDays(leaves, hol), today = kday(now);
    let d = kday(act[0].h.at), missed = 0, pen = 0;
    while (d < today) { if (days.has(d)) missed = 0; else if (!kweekend(d) && !off.has(d) && !(hol && hol.has(d)) && ++missed >= PENALTY_DAYS) { pen++; missed = 0; } d = kadd(d, 1); }
    if (days.has(today)) missed = 0;
    Object.assign(out, { hobong: Math.max(1, out.hobong - pen), missed, warn: missed >= WARN_DAYS, penalties: pen });
  }
  out.stripes = Math.floor(out.hobong / 5) % 5; out.stars = Math.floor(out.hobong / 25);
  return out;
}
// 28일 휘장(표시 전용): 최근 28일 평일 중 휴가·공휴일을 뺀 날(분모)에 실제로 세트를 한 비율
function badgeOf(sc, leaves, now, opts = {}) {
  const hol = opts.holidays || null, off = leaveDays(leaves, hol);
  const days = new Set(sc.rows.filter(r => r.h.n > 0).map(r => kday(r.h.at)));
  let d = kadd(kday(now), -27), den = 0, att = 0;
  for (let i = 0; i < 28; i++, d = kadd(d, 1)) { if (kweekend(d) || off.has(d) || (hol && hol.has(d))) continue; den++; if (days.has(d)) att++; }
  if (den < 8) return { att, den, label: '휴가' };
  const r = att / den;
  return { att, den, label: r >= 1 ? '개근' : r >= 0.8 ? '금' : r >= 0.6 ? '은' : r >= 0.4 ? '동' : '-' };
}
module.exports = { RULE_V2, fnv1a, supplyCalendar, scoreFinal, hobongFinal, badgeOf, weekdaysBetween, kday, kadd, kweek, kweekend, kts, ddiff };
