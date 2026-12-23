// RULE_V2 수정판 단위 시험 — 실행: node tests.js (기기 시간대를 바꿔 같은 결과인지 자식 프로세스로 확인)
'use strict';
const { execFileSync } = require('child_process');
const F = require('./rules_final.js');
const G = require('../../../game.js');
let seq = 0; const S = (d, n, mode = 'train', o = {}) => Object.assign({ id: 't' + String(seq++).padStart(5, '0'), at: F.kts(d, o.hh ?? 12, o.mm ?? (30 + seq % 20)), n, up: 1.5, down: 1.5, mode }, o);
function sample() { // 자정 근처·월요일 아침·주말 세트가 섞인 8주 기록
  seq = 0; const h = []; let d = '2027-01-04';
  for (let i = 0; i < 56; i++, d = F.kadd(d, 1)) {
    if (i % 7 === 0) h.push(S(d, 10 + Math.floor(i / 14), 'test', { hh: 0, mm: 20 }));   // 월 00:20 KST 측정
    h.push(S(d, 7, 'train', { hh: 23, mm: 50 }));                                            // 매일 23:50 KST
    if (i % 3 === 0) h.push(S(d, 4, 'train', { hh: 7, mm: 5 }));
  }
  return h;
}
if (process.argv[2] === 'child') { const sc = F.scoreFinal(sample()); const now = F.kts('2027-03-01', 9); const hb = F.hobongFinal(sc, ['2027-02-15'], now);
  console.log(JSON.stringify({ xp: sc.xpTotal, sig: sc.rows.map(r => r.xp).join(','), hob: hb.hobong, pen: hb.penalties, badge: F.badgeOf(sc, [], now).label })); process.exit(0); }
const out = {};
for (const tz of ['Asia/Seoul', 'America/Los_Angeles', 'Europe/London', 'Pacific/Kiritimati', 'UTC']) out[tz] = JSON.parse(execFileSync(process.execPath, [__filename, 'child'], { env: { ...process.env, TZ: tz } }).toString());
const vals = Object.values(out), same = vals.every(v => v.sig === vals[0].sig && v.hob === vals[0].hob && v.badge === vals[0].badge);
console.log('1) 기기 시간대 5곳:', Object.entries(out).map(([k, v]) => `${k} ${v.xp}XP/${v.hob}호봉/${v.badge}`).join(' · '), same ? '→ 모두 같음' : '→ 다름!');
// 현행 game.js 같은 기록을 시간대별로(참고)
// 2) 박자 도전 검사
seq = 0;
const base = [S('2027-01-04', 12, 'test')];
const c1 = F.scoreFinal(base.concat([S('2027-01-05', 1, 'test', { challenge: true, target: 1, up: 0.5, down: 0.5 })])).rows.pop().chx;
const c2 = F.scoreFinal(base.concat([S('2027-01-05', 12, 'test', { challenge: true, target: 12, up: 2, down: 2 })])).rows.pop().chx;
const c3 = F.scoreFinal(base.concat([S('2027-01-05', 11, 'test', { challenge: true, target: 3, up: 2, down: 2 })])).rows.pop().chx;
console.log(`2) 박자 도전: 0.5/0.5초·목표 1(자기 신고) → ${c1} / 2.0/2.0초 12개(상병 문턱) → ${c2} / 2.0/2.0초 11개·저장 목표 3 → ${c3}(목표는 다시 계산)`);
// 3) 측정 보너스 주 한도 사람 단위
seq = 0;
const two = [S('2027-01-04', 15, 'test'), S('2027-01-11', 10, 'test', { down: 3 }), S('2027-01-12', 16, 'test')];
const r = F.scoreFinal(two).rows; console.log('3) 같은 주 부사관 10 + 병 16 측정: 지급', r.filter(x => x.wk === '2027-01-11').map(x => x.pbx).join('+'), '(한 주 30까지)');
// 4) 4번째 세트 경신·6번째 날
seq = 0;
const h4 = [S('2027-01-04', 5), S('2027-01-04', 5), S('2027-01-04', 5), S('2027-01-04', 12, 'test'), S('2027-01-05', 10, 'test')];
const r4 = F.scoreFinal(h4).rows; console.log(`4) 4번째 세트 12개 측정: 그 세트 ${r4[3].xp} XP, 적립 ${r4[3].gain} / 다음 날 10개 측정(최고−2) 지급 ${r4[4].pbx}`);
seq = 0; const h6 = []; let d = '2027-01-04'; for (let i = 0; i < 7; i++, d = F.kadd(d, 1)) h6.push(S(d, 8));
console.log('5) 한 주 7일 운동: 날별 XP', F.scoreFinal(h6).rows.map(x => x.xp).join(','), '(6·7번째 날은 0)');
// 6) 보급 문턱: 최고 1개 입문자 1개 / 최고 10개 사람 5개 한 세트 / 2·2·2
seq = 0; const z = F.scoreFinal([S('2027-01-04', 1, 'test'), S('2027-01-05', 1)]).rows[1];
const t5 = F.scoreFinal([S('2027-01-04', 10, 'test'), S('2027-01-05', 5)]).rows[1], t222 = F.scoreFinal([S('2027-01-04', 10, 'test'), S('2027-01-05', 2), S('2027-01-05', 2), S('2027-01-05', 2)]).rows;
console.log(`6) 보급 문턱: 최고 1 → 1개 세트 보급 ${z.lotx} / 최고 10 → 5개 한 세트 보급 ${t5.lotx} / 2·2·2 → 셋째 세트에 보급 ${t222[3].lotx}`);
