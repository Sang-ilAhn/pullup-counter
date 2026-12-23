// 최종 권고 경험치 규칙 RULE_V2 — game.js에 옮겨 넣을 순수 함수(이 파일이 규칙의 전부다)
// game.js는 읽기 전용으로 require만 한다.
'use strict';
const G = require('../../../game.js');

const RULE_V2 = Object.freeze({
  version: 'RULE_V2',
  setRepsMax: 5,          // 세트 XP = min(개수, 5)
  supplyMinN: 2,          // 보급은 그날 처음으로 2개 이상 한 세트에
  supply: [[0.70, 10], [0.25, 15], [0.05, 25]],   // 오늘의 보급(날짜 공용)
  salt: 'pullup-supply-v1',
  returnGap: 3,           // 평일 3일 이상 쉬고 돌아온 날
  returnMin: 15,          // 그날 보급은 최소 +15
  rankStep: 30,           // 경신 단가 = 30 ÷ 그 신분 계급 간격(병·부사관 10)
  pbWeekCap: 30,          // 경신 적립은 신분마다 한 주 30 XP(= 계급 한 칸 몫)까지 지급, 나머지는 다음 측정 때
  chal: 10,               // 박자 도전 성공, 주 1회
  hobongXp: 300,          // 300 XP = 1호봉
  flagJump: 4             // 직전 최고보다 4개 이상 많으면 「확인 권장」 표시(XP 무관)
});

// FNV-1a 32비트 + murmur3 fmix32 — 어느 기기에서나 같은 값
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35) >>> 0; h ^= h >>> 16;
  return h >>> 0;
}
function supplyOf(day, rule = RULE_V2, who = '') {
  const u = fnv1a(rule.salt + '|' + (who ? who + '|' : '') + day) / 4294967296;
  let acc = 0;
  for (const [p, v] of rule.supply) { acc += p; if (u < acc) return v; }
  return rule.supply[rule.supply.length - 1][1];
}
const pbUnit = (si, rule) => { const r = G.STATUSES[si].ranks; return rule.rankStep / (r[1][0] - r[0][0]); };
// prev(포함 안 함)와 day(포함 안 함) 사이의 평일 수
function weekdaysBetween(prev, day) { let n = 0, d = G.addDays(prev, 1); while (d < day) { if (!G.isWeekend(d)) n++; d = G.addDays(d, 1); } return n; }

/* opts.who: 개인 보급 변형 시험용(최종 규칙은 '' = 날짜 공용) */
function scoreFinal(hist, rule = RULE_V2, opts = {}) {
  const S = G.STATUSES;
  const list = hist.slice().sort((a, b) => (a.at - b.at) || String(a.id || '').localeCompare(String(b.id || '')));
  const best = S.map(() => 0), earned = S.map(() => 0), paid = S.map(() => 0);
  const perDay = {}, supplied = new Set(), chalWeek = new Set(), weekPaid = {};
  let xpTotal = 0, lastActive = null, curDay = null, prevActive = null, flags = 0;
  const rows = list.map(h => {
    const day = G.dayKey(h.at), counts = h.n > 0;
    if (day !== curDay) { curDay = day; prevActive = lastActive; }
    const dayIdx = perDay[day] || 0; if (counts) { perDay[day] = dayIdx + 1; lastActive = day; }
    const capped = counts && dayIdx >= G.DAILY_CAP;
    const test = G.isTest(h), si = test ? G.beatStatus(h, G.unlockedCount(best)) : -1;
    const plain = test && si >= 0 && !h.challenge; // 기록에 들어가는 측정
    const prevBest = si >= 0 ? best[si] : 0;
    let flag = false;
    if (plain && h.n > best[si]) {
      if (best[si] > 0 && h.n - best[si] >= rule.flagJump) { flag = true; flags++; }
      earned[si] += Math.round((h.n - best[si]) * pbUnit(si, rule));
      best[si] = h.n;
    }
    let xp = 0, base = 0, pbx = 0, lotx = 0, chx = 0;
    if (counts && !capped) {
      base = Math.min(h.n, rule.setRepsMax);
      if (plain) {
        const wk = G.weekStart(h.at) + '|' + si, left = rule.pbWeekCap - (weekPaid[wk] || 0);
        pbx = Math.max(0, Math.min(left, earned[si] - paid[si]));
        if (pbx) { paid[si] += pbx; weekPaid[wk] = (weekPaid[wk] || 0) + pbx; }
      }
      if (test && h.challenge && h.target != null && h.n >= h.target) {
        const wk = G.weekStart(h.at); if (!chalWeek.has(wk)) { chalWeek.add(wk); chx = rule.chal; }
      }
      if (!supplied.has(day) && h.n >= rule.supplyMinN) {
        supplied.add(day);
        lotx = supplyOf(day, rule, opts.who || '');
        if (rule.returnMin && prevActive && weekdaysBetween(prevActive, day) >= rule.returnGap) lotx = Math.max(lotx, rule.returnMin);
      }
      xp = base + pbx + chx + lotx;
    }
    xpTotal += xp;
    return { h, si, prevBest, capped, flag, xp, base, pbx, lotx, chx };
  });
  return { rows, best, unlocked: G.unlockedCount(best), xpTotal, pending: earned.map((e, i) => e - paid[i]), flags };
}

// 호봉 = 1 + floor(누적 XP / 300) − 감봉(현행 감봉·휴가권 규칙 그대로)
function hobongFinal(sc, leaves, now, rule = RULE_V2) {
  const r = G.hobongOf({ ...sc, xpTotal: 0 }, leaves, now); // 감봉·경고만 현행 함수로 구함
  const hobong = Math.max(1, 1 + Math.floor(sc.xpTotal / rule.hobongXp) - r.penalties);
  return { ...r, hobong, stripes: Math.floor(hobong / 5) % 5, stars: Math.floor(hobong / 25) };
}
// 28일 출석 휘장(표시 전용): 최근 28일의 평일 20일 중 세트를 했거나 휴가인 날
function badgeOf(sc, leaves, now) {
  const days = new Set(sc.rows.filter(r => r.h.n > 0).map(r => G.dayKey(r.h.at)));
  const off = G.leaveDays ? G.leaveDays(leaves || []) : new Set();
  let d = G.addDays(G.dayKey(now), -27), n = 0;
  for (let i = 0; i < 28; i++, d = G.addDays(d, 1)) if (!G.isWeekend(d) && (days.has(d) || off.has(d))) n++;
  return { days: n, label: n >= 20 ? '개근' : n >= 16 ? '금' : n >= 12 ? '은' : n >= 8 ? '동' : '-' };
}
module.exports = { RULE_V2, fnv1a, supplyOf, scoreFinal, hobongFinal, badgeOf, weekdaysBetween };
