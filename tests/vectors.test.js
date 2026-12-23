// 클라이언트·서버 공용 시험 벡터: tests/vectors/*.json의 기록을 game.js로 계산해 기대값과 맞춰 본다.
// 서버 함수(rescore)도 같은 파일로 시험한다(Task 6).
// 형식: { name, hist, supply:{날짜:값}, holidays:[날짜], leaves:[날짜], sick:[{start,end}], now,
//         expect:{ xpBySet:{id:xp}, xpTotal, pending, hobong, [penalties, missed, badge, supplyDays] } }
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PU = require('../game.js');

const dir = path.join(__dirname, 'vectors');
for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
  const vectors = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
  vectors.forEach((v, i) => test(`벡터 ${file}#${i + 1}: ${v.name}`, () => {
    const holidays = new Set(v.holidays || []), supply = v.supply || {};
    const opts = { supplyOf: d => supply[d], holidays, sick: v.sick || [] };
    const sc = PU.scoreHistory(v.hist, opts);
    const e = v.expect;
    assert.deepEqual(Object.fromEntries(sc.rows.map(r => [r.h.id, r.xp])), e.xpBySet);
    assert.equal(sc.xpTotal, e.xpTotal);
    assert.equal(sc.pending, e.pending);
    sc.rows.forEach(r => assert.ok(r.xp >= 0 && r.xp <= PU.XP_CAP, `세트 XP 범위: ${r.h.id}`));
    if (e.supplyDays !== undefined) { // 서버가 supply_of를 부를 날짜(보급 문턱을 넘은 평일)
      assert.deepEqual(PU.scoreHistory(v.hist, Object.assign({}, opts, { collectSupplyDays: true })).supplyDays, e.supplyDays);
    }
    if (e.hobong !== undefined) {
      const hb = PU.hobongOf(sc, v.leaves || [], v.now, opts);
      assert.equal(hb.hobong, e.hobong);
      if (e.penalties !== undefined) assert.equal(hb.penalties, e.penalties);
      if (e.missed !== undefined) assert.equal(hb.missed, e.missed);
      if (e.badge !== undefined) assert.equal(PU.badgeOf(sc, v.leaves || [], v.now, opts).label, e.badge);
    }
  }));
}
