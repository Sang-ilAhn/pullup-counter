// 경험치 체계 RULE_V2(검증 반영 수정판) 시뮬레이션 — 실행: node sim.js [MC횟수]
// 환경변수: WEEKS(기본 12) GAIN(근력 향상 배율, 기본 1) PRE(모든 유형에 앞선 기록 주 수, 기본 0) SKIPADD(결석률 더하기, 공휴일·연차 흉내)
//           KEYS(채점 방식) RES(결과 파일 이름) DET(결정론·꼼수 표 출력 여부, 기본 1)
// 사용자 행동·근력 생성기는 직전 판(r1/sim.js)과 같다(공통 난수). 시각은 모두 KST 12:30부터 5분 간격(기기 시간대 무관).
// game.js는 require로 읽기만 한다.
'use strict';
const path = require('path');
const fs = require('fs');
const G = require('../../../game.js');
const F = require('./rules_final.js');
const R1 = require('./rules_r1.js');

const MC = +(process.argv[2] || 1000);
const START = process.env.START || '2026-12-28';
const WEEKS = +(process.env.WEEKS || 12);
const GAIN = process.env.GAIN !== undefined ? +process.env.GAIN : 1;
const PRE = +(process.env.PRE || 0);
const SKIPADD = +(process.env.SKIPADD || 0);
const DET = process.env.DET !== '0';

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function gauss(rng) { let u = 0, v = 0; while (u === 0) u = rng(); while (v === 0) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
function rawRate(M) { return M < 6 ? 0.8 : M < 9 ? 0.6 : M < 12 ? 0.45 : M < 15 ? 0.4 : M < 18 ? 0.25 : 0.12; }
const NCO_RATIO = 0.72;

const TYPES = {
  A: { name: '묵묵이', M0: 10, skip: 0.05, pattern: 'daily5', perDay: 3, testEvery: 2 },
  B: { name: '측정파', M0: 10, skip: 0.10, pattern: 'daily5', perDay: 2, testEvery: 1, testExtra: true },
  C: { name: '가끔이', M0: 8, skip: 0, pattern: 'some', perDay: 1, testEvery: 2 },
  D: { name: '초보', M0: 4, skip: 0.15, pattern: 'four', perDay: 3, testEvery: 1 },
  E: { name: '고수', M0: 20, skip: 0.10, pattern: 'three', perDay: 3, testEvery: 2 },
  F: { name: '복귀자', M0: 10, skip: 0.05, pattern: 'daily5', perDay: 3, testEvery: 2, offWeeks: [1, 2, 3, 4], pre: 6 },
  G: { name: '매일 한계측정', M0: 10, skip: 0.05, pattern: 'daily5', perDay: 3, allTest: true },
  H: { name: 'PB 쪼개기', M0: 10, skip: 0.05, pattern: 'daily5', perDay: 3, sandbag: true },
  B3: { name: '같은 출석·매주 측정', M0: 10, skip: 0.05, pattern: 'daily5', perDay: 3, testEvery: 1 },
  K: { name: '1개×3 출석찍기', M0: 10, skip: 0.05, pattern: 'daily5', perDay: 3, oneRep: true },
  Z: { name: '입문자(1개)', M0: 1, skip: 0.05, pattern: 'daily5', perDay: 3, testEvery: 1 }
};
const IDS = ['A', 'B', 'C', 'D', 'E', 'F'];
const ALL = Object.keys(TYPES);

function weekdaysFor(t, w, rng, det) {
  if (t.pattern === 'daily5') return [0, 1, 2, 3, 4];
  if (t.pattern === 'four') return [0, 1, 3, 4];
  if (t.pattern === 'three') return [0, 2, 4];
  if (det) return w % 2 ? [0, 3] : [0, 2, 4];
  const k = rng() < 0.5 ? 2 : 3, all = [0, 1, 2, 3, 4];
  for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; }
  return all.slice(0, k).sort();
}
function genHistory(id, rng, det) {
  const t = TYPES[id];
  const resp = det ? 1 : Math.exp(0.3 * gauss(rng));
  let M = t.M0, peak = t.M0, pbEnl = 0, ncoOpen = false;
  const hist = []; let seq = 0; const weeks = [];
  const preW = t.pre || PRE;
  for (let wi = -preW; wi < WEEKS; wi++) {
    const w = wi + 1, monday = F.kadd(START, wi * 7), off = t.offWeeks && t.offWeeks.includes(w);
    let setsThisWeek = 0;
    if (!off) {
      const days = weekdaysFor(t, w, rng, det); let testedThisWeek = false;
      const testWeek = (w - 1 + 100) % (t.testEvery || 1) === 0;
      for (const d of days) {
        if (!det && rng() < Math.min(0.95, t.skip + SKIPADD)) continue;
        const key = F.kadd(monday, d); let k = 0;
        const push = h => { h.id = id + '-' + (seq++).toString(36).padStart(5, '0'); h.at = F.kts(key, 12, 30 + 5 * k++); hist.push(h); setsThisWeek++; };
        const noise = () => det ? 0 : gauss(rng) * (0.6 + 0.03 * M);
        let nSets = t.perDay;
        if (t.oneRep) { for (let s = 0; s < 3; s++) push({ mode: 'train', up: 1.5, down: 1.5, n: 1 }); continue; }
        if (t.allTest) { [1, 0.85, 0.75].forEach(f => { const n = Math.max(0, Math.round(M * f + noise())); push({ mode: 'test', up: 1.5, down: 1.5, n }); }); continue; }
        if (t.sandbag) { const n = Math.min(pbEnl + 1, Math.round(M)); push({ mode: 'test', up: 1.5, down: 1.5, n }); pbEnl = Math.max(pbEnl, n); nSets -= 1; for (let s2 = 0; s2 < nSets; s2++) push({ mode: 'train', up: 1.5, down: 1.5, n: Math.max(1, Math.round(M) - 2) }); continue; }
        if (testWeek && !testedThisWeek) {
          testedThisWeek = true;
          if (ncoOpen) push({ mode: 'test', up: 1.5, down: 3, n: Math.max(0, Math.round(NCO_RATIO * M + noise())) });
          else { const n = Math.max(0, Math.round(M + noise())); push({ mode: 'test', up: 1.5, down: 1.5, n }); pbEnl = Math.max(pbEnl, n); if (pbEnl >= 15) ncoOpen = true; }
          if (!t.testExtra) nSets -= 1;
        }
        for (let s = 0; s < nSets; s++) push({ mode: 'train', up: 1.5, down: 1.5, n: Math.max(1, Math.round(M) - 2) });
      }
    }
    if (off) M = M * Math.pow(0.88, 1 / 4);
    else { const vol = Math.sqrt(Math.min(1, setsThisWeek / 15)); const g = (M < peak ? 2 * rawRate(M) : GAIN * rawRate(M)) * vol * resp; M += g; peak = Math.max(peak, M); }
    if (w >= 1) weeks.push({ w, M });
  }
  return { hist, weeks };
}

/* =================== 채점 방식 =================== */
function scoreCurrent(hist) { const sc = G.scoreHistory(hist); sc.rows.forEach(r => { r.pbx = r.targetHit && !r.capped ? 10 : 0; r.lotx = 0; r.base = r.xp - r.pbx; }); return sc; }
const V = F.RULE_V2;
const SCHEMES = {
  cur: { title: '현행', score: scoreCurrent, div: 100 },
  r1: { title: '검증 전 최종안', score: h => R1.scoreFinal(h), div: 300 },
  fin: { title: '수정 RULE_V2', score: h => F.scoreFinal(h), div: 300 },
  finfix: { title: '보급 확률 끔(평일 12 고정)', score: h => F.scoreFinal(h, V, { supplyOf: () => 12 }), div: 300 },
  noRec: { title: '4주 최고 없음', score: h => F.scoreFinal(h, { ...V, recentBonus: 0 }), div: 300 },
  rec20: { title: '4주 최고 20', score: h => F.scoreFinal(h, { ...V, recentBonus: 20 }), div: 300 },
  cap20: { title: '측정 보너스 주 20', score: h => F.scoreFinal(h, { ...V, measureWeekCap: 20 }), div: 300 }
};
const kweekTs = ts => F.kweek(F.kday(ts));
const wkOf = ts => Math.round(F.ddiff(START, kweekTs(ts)) / 7) + 1;
function summarize(sc, div) {
  const wk = Array.from({ length: WEEKS + 1 }, () => ({ xp: 0, base: 0, pb: 0, lot: 0, active: false, cum: 0, days: 0, _d: new Set() }));
  sc.rows.forEach(r => { const w = wkOf(r.h.at); if (w >= 1 && w <= WEEKS) { const o = wk[w]; o.xp += r.xp; o.base += r.base; o.pb += (r.pbx || 0); o.lot += (r.lotx || 0); if (r.h.n > 0) { o.active = true; o._d.add(F.kday(r.h.at)); o.days = o._d.size; } } });
  const rule = { ...V, hobongXp: div };
  for (let w = 1; w <= WEEKS; w++) {
    const endTs = F.kts(F.kadd(START, w * 7 - 1), 23, 59);
    const rows = sc.rows.filter(r => r.h.at <= endTs), sub = { rows, xpTotal: rows.reduce((a, r) => a + r.xp, 0) };
    const best = G.STATUSES.map(() => 0);
    rows.forEach(r => { if (G.isTest(r.h) && r.si >= 0 && !r.h.challenge && r.h.n > best[r.si]) best[r.si] = r.h.n; });
    const st = G.statusOf({ best, unlocked: G.unlockedCount(best) }), hb = F.hobongFinal(sub, [], endTs + 60000, rule);
    Object.assign(wk[w], { cum: sub.xpTotal, hobong: hb.hobong, pen: hb.penalties, rank: st.label, badge: F.badgeOf(sub, [], endTs).label });
  }
  return wk;
}
function runOnce(seed, det, keys) {
  const data = {}; ALL.forEach((id, i) => { data[id] = genHistory(id, mulberry32(seed * 31 + i + 1), det); });
  const out = {}, raw = {};
  keys.forEach(k => { out[k] = {}; raw[k] = {}; ALL.forEach(id => { const sc = SCHEMES[k].score(data[id].hist); raw[k][id] = sc; out[k][id] = summarize(sc, SCHEMES[k].div); }); });
  return { data, out, raw };
}
function board(S, w, ids) { return ids.filter(id => S[id][w].active).map(id => ({ id, xp: S[id][w].xp })).sort((a, b) => b.xp - a.xp || a.id.localeCompare(b.id)); }
const topSet = b => b.filter(r => r.xp === b[0].xp).map(r => r.id).join('=');
function metrics(S, ids) {
  let changes = 0, strict = 0, prev = null, ties = 0, n = 0; const who = new Set();
  for (let w = 1; w <= WEEKS; w++) {
    const b = board(S, w, ids); if (!b.length) continue; n++;
    const t = topSet(b); t.split('=').forEach(x => who.add(x)); if (t.includes('=')) ties++;
    if (prev && t !== prev) changes++;
    if (prev && !t.split('=').some(x => prev.split('=').includes(x))) strict++;
    prev = t;
  }
  return { changes, strict, distinct: who.size, ties: ties / Math.max(1, n) };
}

const lines = []; const P = s => { lines.push(s); console.log(s); };
const pct = (a, b) => b ? (a / b * 100).toFixed(1) + '%' : '-';
P(`# RULE_V2 수정판 시뮬레이션 (${new Date().toISOString()}) — MC ${MC}회, ${WEEKS}주, GAIN ${GAIN}, PRE ${PRE}주, 결석 +${SKIPADD}`);

/* ---------- 검증 ---------- */
if (DET) {
  let n = 0, maxXp = 0;
  for (let s = 1; s <= 40; s++) ALL.forEach((id, i) => {
    const { hist } = genHistory(id, mulberry32(s * 31 + i + 1), false);
    const sc = F.scoreFinal(hist);
    const a = sc.rows.map(r => r.h.id + ':' + r.xp).join(',');
    const b = F.scoreFinal(JSON.parse(JSON.stringify(hist)).reverse()).rows.map(r => r.h.id + ':' + r.xp).join(',');
    if (a !== b) throw new Error('결정성 실패 ' + id);
    sc.rows.forEach(r => { if (r.xp < 0 || r.xp > 60) throw new Error('세트 xp 범위 ' + r.xp); maxXp = Math.max(maxXp, r.xp); });
    const first = sc.rows.find(r => r.lotx > 0);
    if (first) { const rest = hist.filter(h => h !== first.h).map(h => ({ ...h })); rest.push({ ...first.h, id: 'zz-new' }); const r2 = F.scoreFinal(rest).rows.find(r => r.day === first.day && r.lotx > 0); if (r2 && r2.lotx !== first.lotx) throw new Error('다시 긁기 ' + id); }
    n += hist.length;
  });
  P(`- 결정성: 기록 뒤집기·JSON 왕복 같은 xp, 보급 세트 지우고 새 id로 다시 넣어도 같은 보급, 세트 xp 0~${maxXp}(≤60) — ${n}세트`);
  // 경로 무관성: 첫 측정 10의 적립(100)을 다 받은 뒤 10→13
  const mk = (seq => (w, d, n, mode = 'test', down = 1.5) => ({ id: 'p' + (seq++), at: F.kts(F.kadd(START, w * 7 + d)), mode, up: 1.5, down, n }))(0);
  const pre = [mk(0, 0, 10), mk(1, 0, 10), mk(2, 0, 10), mk(3, 0, 10), mk(4, 0, 10)];
  const paths = { '한 번에(6주차 13)': [mk(6, 0, 13), mk(7, 0, 13), mk(8, 0, 13)], '세 주에 1개씩': [mk(6, 0, 11), mk(7, 0, 12), mk(8, 0, 13)], '같은 주에 1개씩': [mk(6, 0, 11), mk(6, 1, 12), mk(6, 2, 13), mk(7, 0, 13), mk(8, 0, 13)], '10→16 한 번에': [mk(6, 0, 16), mk(7, 0, 16), mk(8, 0, 16)] };
  const res = Object.entries(paths).map(([k, h]) => { const sc = F.scoreFinal(pre.concat(h)); const after = sc.rows.filter(r => r.h.at >= F.kts(F.kadd(START, 42), 0, 0)); return `${k} 합 ${after.reduce((a, r) => a + r.pbx, 0)} (주별 ${after.filter(r => r.pbx).map(r => r.pbx).join('·')})`; });
  P(`- 경로 무관성(첫 측정 적립 100을 다 받은 뒤): ${res.join(' / ')}`);
  // 보급 분포(천장 포함)
  const f = F.supplyCalendar(V); const cnt = {}; let sum = 0, nW = 0, gap = 0, maxGap = 0, d = '2027-01-04', no12 = 0;
  const wk25 = [];
  for (let i = 0; i < 3650; i++, d = F.kadd(d, 1)) { if (F.kweekend(d)) continue; const v = f(d); cnt[v] = (cnt[v] || 0) + 1; sum += v; nW++; if (v === 25) { maxGap = Math.max(maxGap, gap); gap = 0; } else gap++; wk25.push(v === 25 ? 1 : 0); }
  for (let i = 0; i + 60 <= wk25.length; i++) if (!wk25.slice(i, i + 60).some(Boolean)) no12++;
  P(`- 평일 보급 분포(천장 20 포함, 평일 ${nW}일): +10 ${pct(cnt[10], nW)} / +15 ${pct(cnt[15], nW)} / +25 ${pct(cnt[25], nW)}, 평균 ${(sum / nW).toFixed(2)}, +25 사이 최장 ${maxGap}평일, 평일 60일(12주) 동안 +25 0회인 창 ${no12}개`);
  const f0 = F.supplyCalendar({ ...V, pity: 0 }); let s0 = 0, c0 = 0, g0 = 0, m0 = 0; d = '2027-01-04';
  for (let i = 0; i < 3650; i++, d = F.kadd(d, 1)) { if (F.kweekend(d)) continue; const v = f0(d); s0 += v; c0++; if (v === 25) { m0 = Math.max(m0, g0); g0 = 0; } else g0++; }
  P(`- 참고(천장 없음): 평일 평균 ${(s0 / c0).toFixed(2)}, +25 사이 최장 ${m0}평일`);
}

/* ---------- 결정론 실행 ---------- */
function detTables(k) {
  const { out } = runOnce(1, true, [k]); const S = out[k];
  P(`\n## ${SCHEMES[k].title} — 결정론 실행(잡음·결석 없음)\n`);
  P('| 주 | ' + IDS.map(id => `${id} ${TYPES[id].name}`).join(' | ') + ' | 1위 |'); P('|---|' + IDS.map(() => '---').join('|') + '|---|');
  for (let w = 1; w <= WEEKS; w++) { const b = board(S, w, IDS), pos = id => 1 + b.filter(r => r.xp > S[id][w].xp).length; P(`| ${w} | ${IDS.map(id => S[id][w].active ? `${S[id][w].xp} (${pos(id)})` : '–').join(' | ')} | ${topSet(b)} |`); }
  P('\n| 주말 누적 · 계급 │ 근속 │ 휘장 | ' + IDS.join(' | ') + ' |'); P('|---|' + IDS.map(() => '---').join('|') + '|');
  for (const w of [4, 8, WEEKS]) P(`| ${w}주 | ${IDS.map(id => { const o = S[id][w]; return `${o.cum} · ${o.rank} │ ${o.hobong}호봉${o.pen ? '(감봉' + o.pen + ')' : ''} │ ${o.badge}`; }).join(' | ')} |`);
  const m = metrics(S, IDS);
  P(`\n- 진짜 1위 교체 ${m.strict}회 / 공동 포함 교체 ${m.changes}회, 1위 해 본 사람 ${m.distinct}명, 공동 1위 주 ${(m.ties * 100).toFixed(0)}%`);
}
if (DET && WEEKS === 12) { detTables('fin'); detTables('cur'); }

/* ---------- 꼼수 점검(결정론) ---------- */
if (DET && WEEKS === 12) {
  let seq = 0;
  const set = (day, k, mode, n, down = 1.5) => ({ id: 'x' + (seq++).toString().padStart(6, '0'), at: F.kts(day, 12, 30 + 5 * k), mode, up: 1.5, down, n });
  const build = (plan, days = 5, weeks = WEEKS, M0 = 10, g = 0.4) => { const h = []; for (let w = 0; w < weeks; w++) for (let d = 0; d < days; d++) { const day = F.kadd(START, w * 7 + d), M = Math.round(M0 + g * w); plan(w, d, M).forEach(([mo, n, dn], k) => h.push(set(day, k, mo, n, dn))); } return h; };
  const hw = (w, d, M) => d === 0 ? [['test', M], ['train', M - 2], ['train', M - 2]] : [['train', M - 2], ['train', M - 2], ['train', M - 2]];
  const SC = {};
  SC['정직(월 측정 + 훈련 최고−2)'] = build(hw);
  SC['측정 안 함(훈련만)'] = build((w, d, M) => [['train', M - 2], ['train', M - 2], ['train', M - 2]]);
  SC['훈련도 매번 한계까지'] = build((w, d, M) => d === 0 ? [['test', M], ['train', M], ['train', M]] : [['train', M], ['train', M], ['train', M]]);
  SC['매일 3세트 한계 측정'] = build((w, d, M) => [['test', M], ['test', Math.round(M * .85)], ['test', Math.round(M * .75)]]);
  SC['훈련 개수 +3 부풀림'] = build((w, d, M) => hw(w, d, M).map(([m, n]) => [m, m === 'train' ? n + 3 : n]));
  SC['주 1회 측정 +1 부풀림'] = build((w, d, M) => d === 0 ? [['test', M + 1], ['train', M - 2], ['train', M - 2]] : hw(w, d, M));
  SC['매주 측정을 직전 최고 +3으로 허위(12주)'] = build((w, d, M) => d === 0 ? [['test', 10 + 3 * w], ['train', M - 2], ['train', M - 2]] : hw(w, d, M));
  SC['첫 측정 100개 허위'] = build((w, d, M) => d === 0 ? [['test', w === 0 ? 100 : M], ['train', M - 2], ['train', M - 2]] : hw(w, d, M));
  SC['첫 측정 1개로 낮춰 신고'] = build((w, d, M) => d === 0 ? [['test', w === 0 ? 1 : M], ['train', M - 2], ['train', M - 2]] : hw(w, d, M));
  { const h = build(hw); let c = 10; for (let d = 0; d < 5; d++) { const day = F.kadd(START, 7 + d); h.filter(x => F.kday(x.at) === day).forEach(x => { x.mode = 'test'; x.n = ++c; }); } SC['2주차 매 세트 +1 허위 사다리'] = h; }
  SC['매주 1개짜리 측정으로 적립 받기'] = build((w, d, M) => d === 0 ? [['test', w === 0 ? M : 1], ['train', M - 2], ['train', M - 2]] : hw(w, d, M));
  SC['매일 1개×3'] = build(() => [['train', 1], ['train', 1], ['train', 1]]);
  SC['매일 2개 한 세트'] = build(() => [['train', 2]]);
  SC['매일 2+1+1개'] = build(() => [['train', 2], ['train', 1], ['train', 1]]);
  SC['매일 2개×3'] = build(() => [['train', 2], ['train', 2], ['train', 2]]);
  SC['매일 5개 한 세트'] = build(() => [['train', 5]]);
  SC['매일 5개×3'] = build(() => [['train', 5], ['train', 5], ['train', 5]]);
  SC['주말 포함 주 7일 정직'] = build(hw, 7);
  SC['평일 4일마다 1세트(복귀 보급 노리기)'] = (() => { const h = []; for (let i = 0; i < 60; i++) if (i % 4 === 0) { const day = F.kadd(START, Math.floor(i / 5) * 7 + i % 5); h.push(set(day, 0, i === 0 ? 'test' : 'train', 8)); } return h; })();
  { const fake = []; for (let i = 0; i < 10; i++) { const day = F.kadd('2026-12-14', Math.floor(i / 5) * 7 + i % 5); [0, 1, 2].forEach(k => fake.push(set(day, k, 'train', 8))); } SC['지난 평일 10일 몰아 입력(서버가 닫힌 주로 거부)'] = fake.concat(build(hw)); }
  const sch = { '현행': h => G.scoreHistory(h), '검증 전 최종안': h => R1.scoreFinal(h), '수정안': h => F.scoreFinal(h) };
  const names = Object.keys(sch), bx = {}; names.forEach(n => bx[n] = sch[n](SC['정직(월 측정 + 훈련 최고−2)']).xpTotal);
  P('\n## 꼼수 점검(결정론 12주, 참 최대 10→14개)\n');
  P('| 시나리오 | 총 개수 | ' + names.join(' | ') + ' | 수정안 「확인 권장」 |'); P('|---|---|' + names.map(() => '---').join('|') + '|---|');
  const reps0 = SC['정직(월 측정 + 훈련 최고−2)'].reduce((a, h) => a + h.n, 0);
  for (const [k, h] of Object.entries(SC)) {
    const reps = h.reduce((a, x) => a + x.n, 0), fsc = F.scoreFinal(h);
    P('| ' + k + ' | ' + (k.startsWith('정직') ? reps : (reps / reps0 * 100).toFixed(0) + '%') + ' | ' + names.map(n => { const v = sch[n](h).xpTotal; return k.startsWith('정직') ? String(v) : `${v} (${(v / bx[n] * 100).toFixed(0)}%)`; }).join(' | ') + ` | ${fsc.flags}회 (최고 ${fsc.best[0]}) |`);
  }
  const wk2 = (fn, h) => fn(h).rows.filter(r => { const d = F.kday(r.h.at); return d >= F.kadd(START, 7) && d < F.kadd(START, 14); }).reduce((a, r) => a + r.xp, 0);
  P('\n| 2주차 한 주 XP | ' + names.join(' | ') + ' |'); P('|---|' + names.map(() => '---').join('|') + '|');
  for (const k of ['정직(월 측정 + 훈련 최고−2)', '2주차 매 세트 +1 허위 사다리']) P('| ' + k + ' | ' + names.map(n => wk2(sch[n], SC[k])).join(' | ') + ' |');
  // 첫 측정 100 허위: 몇 주에 걸쳐 얼마 받는가
  { const sc = F.scoreFinal(SC['첫 측정 100개 허위']); P(`\n- 첫 측정 100개 허위(수정안): 적립 인정 18개 → 180, 그 주 「확인 권장」 ${sc.flags}회, 계급 ${G.statusOf(sc).label}, 남은 적립 ${sc.pending}`); }
  // 두 박자 측정(병장 이상): 참 최대 병 16→19, 부사관 0.72배. 월 부사관 측정만 vs 월 부사관 + 화 병 측정
  { const p1 = (w, d, M) => d === 0 ? [['test', Math.round(0.72 * M), 3], ['train', M - 2], ['train', M - 2]] : [['train', M - 2], ['train', M - 2], ['train', M - 2]];
    const p2 = (w, d, M) => d === 1 ? [['test', M], ['train', M - 2], ['train', M - 2]] : p1(w, d, M);
    const pre = [set(F.kadd(START, -7), 0, 'test', 15)];
    const t1 = F.scoreFinal(pre.concat(build(p1, 5, WEEKS, 16, 0.25))), t2 = F.scoreFinal(pre.concat(build(p2, 5, WEEKS, 16, 0.25)));
    const o1 = R1.scoreFinal(pre.concat(build(p1, 5, WEEKS, 16, 0.25))), o2 = R1.scoreFinal(pre.concat(build(p2, 5, WEEKS, 16, 0.25)));
    const wmax = sc => { const m = {}; sc.rows.forEach(r => { if (r.pbx) m[r.wk || F.kweek(F.kday(r.h.at))] = (m[r.wk || F.kweek(F.kday(r.h.at))] || 0) + r.pbx; }); return Math.max(0, ...Object.values(m)); };
    P(`- 두 박자 측정(병장 이상, 12주): 검증 전 최종안 측정 보너스 합 ${o1.rows.reduce((a, r) => a + r.pbx, 0)} → ${o2.rows.reduce((a, r) => a + r.pbx, 0)}(한 주 최대 ${wmax(o2)}) / 수정안 ${t1.rows.reduce((a, r) => a + r.pbx, 0)} → ${t2.rows.reduce((a, r) => a + r.pbx, 0)}(한 주 최대 ${wmax(t2)})`); }
  // 0개 세트로 감봉 피하기, 휴가권 4장 이어 쓰기
  { const days = []; let d = '2027-01-04'; while (days.length < 60) { if (!F.kweekend(d)) days.push(d); d = F.kadd(d, 1); }
    const h = [set(days[0], 0, 'train', 5)]; days.forEach((x, i) => { if (i % 9 === 8) h.push(set(x, 0, 'train', 0)); });
    const now = F.kts(F.kadd(days[59], 1));
    const curPen = G.hobongOf(G.scoreHistory(h), [], now).penalties, newPen = F.hobongFinal(F.scoreFinal(h), [], now).penalties;
    P(`- 0개 세트를 평일 9일마다(60평일): 현행 감봉 ${curPen}회 / 수정안 ${newPen}회(0개 세트는 운동한 날이 아님)`);
    const h2 = [set('2027-01-11', 0, 'train', 5)], leaves = ['2027-01-18', '2027-01-25', '2027-02-01', '2027-02-08'];
    const r1b = R1.badgeOf(R1.scoreFinal(h2), leaves, F.kts('2027-02-12', 20)), nb = F.badgeOf(F.scoreFinal(h2), leaves, F.kts('2027-02-12', 20));
    P(`- 휴가권 4장(1/18·1/25·2/1·2/8) 이어 쓰고 세트 0개: 검증 전 휘장 「${r1b.label}」 / 수정안 「${nb.label}」(분모 ${nb.den}일)`); }
  // 1개짜리 입문자와 0개 입문자
  { const z = build((w, d) => d === 0 && w === 0 ? [['test', 1], ['train', 1], ['train', 1]] : [['train', 1], ['train', 1], ['train', 1]], 5, 4);
    const a = build(() => [['train', 5], ['train', 5], ['train', 5]], 5, 4);
    const r1z = R1.scoreFinal(z).xpTotal, r1a = R1.scoreFinal(a).xpTotal, fz = F.scoreFinal(z).xpTotal, fa = F.scoreFinal(a).xpTotal;
    P(`- 4주, 최고 1개 입문자 1개×3 vs 5개×3: 검증 전 ${r1z}/${r1a} = ${(r1z / r1a * 100).toFixed(0)}% / 수정안 ${fz}/${fa} = ${(fz / fa * 100).toFixed(0)}%`); }
}

/* ---------- 몬테카를로 ---------- */
const XIDS = [...IDS, 'B3', 'G', 'H', 'K', 'Z'];
const KEYS = (process.env.KEYS || 'cur,r1,fin,finfix,noRec,rec20,cap20').split(',');
function mc(keys) {
  const A = {}; keys.forEach(k => { A[k] = { ch6: 0, st6: 0, di6: 0, tie6: 0, ch4: 0, st4: 0, tie4: 0, Atop4: 0, w4: 0, last4: {}, BA: [0, 0], BAfull: [0, 0], B3A: [0, 0], B3Atie: 0, DA: [0, 0], FA: [0, 0], cumBA: 0, cumB3A: 0,
    late: [0, 0], wx: {}, wpb: {}, wlot: {}, top: {}, cum: {}, hob: {}, hobW: {}, lotFlip: 0, lotW: 0, flagSets: 0, testSets: 0, pend: 0, recN: 0 };
    XIDS.forEach(id => { const a = A[k]; a.wx[id] = 0; a.wpb[id] = 0; a.wlot[id] = 0; a.top[id] = 0; a.cum[id] = 0; a.hob[id] = 0; a.last4[id] = 0; }); });
  const sub4 = ['A', 'B', 'C', 'D'];
  for (let s = 1; s <= MC; s++) {
    const { out, raw } = runOnce(1000 + s, false, keys);
    keys.forEach(k => {
      const S = out[k], a = A[k], m6 = metrics(S, IDS), m4 = metrics(S, sub4);
      a.ch6 += m6.changes; a.st6 += m6.strict; a.di6 += m6.distinct; a.tie6 += m6.ties; a.ch4 += m4.changes; a.st4 += m4.strict; a.tie4 += m4.ties;
      for (let w = 1; w <= WEEKS; w++) {
        const b6 = board(S, w, IDS); if (b6.length) topSet(b6).split('=').forEach(x => a.top[x]++);
        const b4 = board(S, w, sub4); if (b4.length) { a.w4++; if (topSet(b4).split('=').includes('A')) a.Atop4++; const lo = b4[b4.length - 1].xp; b4.filter(r => r.xp === lo).forEach(r => a.last4[r.id]++); }
        const sA = S.A[w], sB = S.B[w], sB3 = S.B3[w], sD = S.D[w], sF = S.F[w];
        if (sA.active && sB.active) { a.BA[0]++; if (sB.xp > sA.xp) a.BA[1]++; if (sA.days >= 5) { a.BAfull[0]++; if (sB.xp > sA.xp) a.BAfull[1]++; if (w > 8) { a.late[0]++; if (sB.xp > sA.xp) a.late[1]++; } } }
        if (sA.active && sB3.active) { a.B3A[0]++; if (sB3.xp > sA.xp) a.B3A[1]++; if (sB3.xp === sA.xp) a.B3Atie++; }
        if (sA.active && sD.active) { a.DA[0]++; if (sD.xp > sA.xp) a.DA[1]++; }
        if (sA.active && sF.active) { a.FA[0]++; if (sF.xp > sA.xp) a.FA[1]++; }
        if (out.finfix && k === 'fin') { const b0 = board(out.finfix, w, IDS); a.lotW++; if (b6.length && topSet(b6) !== topSet(b0)) a.lotFlip++; }
        XIDS.forEach(id => { a.wx[id] += S[id][w].xp; a.wpb[id] += S[id][w].pb; a.wlot[id] += S[id][w].lot; });
      }
      XIDS.forEach(id => { a.cum[id] += S[id][WEEKS].cum; a.hob[id] += S[id][WEEKS].hobong; });
      [40, 44, 48, 52].forEach(w => { if (w <= WEEKS) { a.hobW[w] = a.hobW[w] || {}; ['A', 'B', 'C', 'D'].forEach(id => { a.hobW[w][id] = (a.hobW[w][id] || 0) + S[id][w].hobong; }); } });
      if (S.B[WEEKS].cum > S.A[WEEKS].cum) a.cumBA++; if (S.B3[WEEKS].cum > S.A[WEEKS].cum) a.cumB3A++;
      IDS.forEach(id => { const sc = raw[k][id]; sc.rows.forEach(r => { if (G.isTest(r.h) && r.si >= 0 && !r.h.challenge && r.h.n > 0) { a.testSets++; if (r.flag) { a.flagSets++; if (r.prevBest === 0) a.flagFirst = (a.flagFirst || 0) + 1; } if (r.recent) a.recN++; } }); if (sc.pending) a.pend += Array.isArray(sc.pending) ? sc.pending.reduce((x, y) => x + y, 0) : sc.pending; });
    });
  }
  return A;
}
const R = mc(KEYS), N = MC, W = WEEKS;
P(`\n## 몬테카를로 ${MC}회\n`);
P('| 지표 | ' + KEYS.map(k => SCHEMES[k].title).join(' | ') + ' |'); P('|---|' + KEYS.map(() => '---').join('|') + '|');
const row = (label, f) => P(`| ${label} | ${KEYS.map(k => f(R[k])).join(' | ')} |`);
row(`진짜 1위 교체(이전 1위와 겹침 없음), 6명판 (${W - 1}번 중)`, a => (a.st6 / N).toFixed(2));
row('공동 포함 1위 교체, 6명판', a => (a.ch6 / N).toFixed(2));
row('1위 해 본 사람, 6명판', a => (a.di6 / N).toFixed(2));
row('공동 1위 주, 6명판', a => (a.tie6 / N * 100).toFixed(1) + '%');
row('진짜 1위 교체, 4명판 A·B·C·D', a => (a.st4 / N).toFixed(2));
row('4명판 A 1위(공동 포함) 주', a => pct(a.Atop4, a.w4));
row('B 측정파(세트 적음)가 A를 이긴 주', a => pct(a.BA[1], a.BA[0]));
row(' · A가 5일 다 한 주', a => pct(a.BAfull[1], a.BAfull[0]));
row(' · A가 5일 다 한 주, 9주차 이후', a => pct(a.late[1], a.late[0]));
row('B3(같은 출석·매주 측정) > A / 동점', a => pct(a.B3A[1], a.B3A[0]) + ' / ' + pct(a.B3Atie, a.B3A[0]));
row('D 초보 > A', a => pct(a.DA[1], a.DA[0]));
row('F 복귀자 > A', a => pct(a.FA[1], a.FA[0]));
row(`${W}주 누적 B > A`, a => pct(a.cumBA, N));
row(`${W}주 누적 B3 > A`, a => pct(a.cumB3A, N));
row('보급 확률 때문에 1위가 바뀐 주', a => a.lotW ? pct(a.lotFlip, a.lotW) : '-');
row('G 매일 한계측정 / A', a => (a.wx.G / a.wx.A * 100).toFixed(0) + '%');
row('H 경신 쪼개기 / A', a => (a.wx.H / a.wx.A * 100).toFixed(0) + '%');
row('K 1개×3 출석찍기 / A', a => (a.wx.K / a.wx.A * 100).toFixed(0) + '%');
row('Z 입문자(최고 1개에서 시작) / A', a => (a.wx.Z / a.wx.A * 100).toFixed(0) + '%');
row('정직한 측정 중 「확인 권장」', a => a.testSets ? pct(a.flagSets, a.testSets) : '-');
row(' · 그중 첫 측정이 마지막 계급 문턱 이상(고수 E 등)', a => a.testSets ? pct(a.flagFirst || 0, a.testSets) : '-');
row('정직한 측정 중 4주 최고 경신', a => a.testSets ? pct(a.recN, a.testSets) : '-');
row(`${W}주 끝 미지급 적립(1인 평균)`, a => (a.pend / N / IDS.length).toFixed(1));
if (WEEKS >= 40) [40, 44, 48, 52].forEach(w => { if (w <= WEEKS) row(`${w}주 호봉 A/B/C/D`, a => ['A', 'B', 'C', 'D'].map(id => (a.hobW[w][id] / N).toFixed(1)).join('/')); });
const c0 = KEYS.includes('cur') ? 'cur' : KEYS[0];
P(`\n### 유형별 (${W}주 평균, ${SCHEMES[c0].title} → 수정안)\n`);
P('| 유형 | 주당 XP | 그중 측정 보너스 | 그중 보급 | 6명판 1위 주 | 4명판 꼴찌 주 | 누적 | 호봉 |'); P('|---|---|---|---|---|---|---|---|');
XIDS.forEach(id => {
  const c = R[c0], n = R.fin, six = IDS.includes(id), four = ['A', 'B', 'C', 'D'].includes(id);
  P(`| ${id} ${TYPES[id].name} | ${(c.wx[id] / N / W).toFixed(1)} → ${(n.wx[id] / N / W).toFixed(1)} | ${(c.wpb[id] / N / W).toFixed(1)} → ${(n.wpb[id] / N / W).toFixed(1)} | ${(c.wlot[id] / N / W).toFixed(1)} → ${(n.wlot[id] / N / W).toFixed(1)} | ${six ? pct(c.top[id], N * W) + ' → ' + pct(n.top[id], N * W) : '-'} | ${four ? pct(c.last4[id], c.w4) + ' → ' + pct(n.last4[id], n.w4) : '-'} | ${(c.cum[id] / N).toFixed(0)} → ${(n.cum[id] / N).toFixed(0)} | ${(c.hob[id] / N).toFixed(1)} → ${(n.hob[id] / N).toFixed(1)} |`);
});

/* ---------- 1년 결정론 ---------- */
if (DET && WEEKS === 12) {
  let seq = 0; const h = [];
  for (let w = 0; w < 52; w++) for (let d = 0; d < 5; d++) { const day = F.kadd(START, w * 7 + d), M = Math.min(18, Math.round(10 + 0.3 * w));
    [[w % 2 === 0 && d === 0 ? 'test' : 'train', w % 2 === 0 && d === 0 ? M : M - 2], ['train', M - 2], ['train', M - 2]].forEach(([mo, n], k) => h.push({ id: 'y' + (seq++), at: F.kts(day, 12, 30 + 5 * k), mode: mo, up: 1.5, down: 1.5, n })); }
  const end = F.kts(F.kadd(START, 52 * 7 - 1), 23);
  const cur = G.scoreHistory(h), fin = F.scoreFinal(h), hc = G.hobongOf(cur, [], end), hf = F.hobongFinal(fin, [], end);
  P(`\n## 1년(52주, 평일 매일 3세트·격주 측정, 최고 10→18개, 결석 0) 결정론\n`);
  P(`- 현행: ${cur.xpTotal} XP, ${G.statusOf(cur).label} ${hc.hobong}호봉 / 수정안: ${fin.xpTotal} XP(세트 ${fin.rows.reduce((a, r) => a + r.base, 0)} + 보급 ${fin.rows.reduce((a, r) => a + r.lotx, 0)} + 측정 보너스 ${fin.rows.reduce((a, r) => a + r.pbx, 0)}), ${G.statusOf(fin).label} │ 근속 ${hf.hobong}호봉(줄 ${hf.stripes}·별 ${hf.stars}) │ ${F.badgeOf(fin, [], end).label}, 미지급 ${fin.pending}`);
}
fs.writeFileSync(path.join(__dirname, process.env.RES || 'results.md'), lines.join('\n'), 'utf8');
console.log('\n저장: ' + path.join(__dirname, process.env.RES || 'results.md'));
