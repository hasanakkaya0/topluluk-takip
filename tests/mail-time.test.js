// Posta 10:00'da (İstanbul) çıksın: iş akşamdan başlar, sabaha kadar bekler.
const test = require('node:test');
const assert = require('node:assert/strict');
const { waitPlan } = require('../scripts/mail/bekle');
const at = s => new Date(s + '+03:00');
const ten = d => at(d + 'T10:00:00').getTime();

test('posta saati: akşam ya da gece başlayan iş ertesi 10:00\'ı bekler', () => {
  for (const [start, day, hours] of [['2026-12-30T20:00:00', '2026-12-31', 13], ['2026-12-30T23:59:00', '2026-12-31', 9],
    ['2026-12-31T03:00:00', '2026-12-31', 6], ['2026-12-31T09:30:00', '2026-12-31', 0], ['2026-12-31T20:10:00', '2027-01-01', 13]]) {
    const p = waitPlan(at(start));
    assert.equal(p.target, ten(day), start);
    assert.equal(p.hours, hours, start);
    const left = p.target - at(start).getTime() - p.hours * 3600e3;
    assert.ok(left >= 0 && left <= 70 * 60e3, start + ': kalanı son adım bekler');
  }
});

test('posta saati: 10:00 geçtiyse beklemeden gider', () => {
  for (const s of ['2026-12-31T10:00:00', '2026-12-31T10:40:00', '2026-12-31T19:59:00']) {
    const p = waitPlan(at(s));
    assert.deepEqual([p.hours, p.target], [0, at(s).getTime()], s);
  }
});
