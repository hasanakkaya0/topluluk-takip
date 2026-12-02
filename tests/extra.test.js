// Rehber ve etkinlik arşivi.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');

const seed = () => ({
  people: [{ id: 'p1', name: 'Ayşe Yılmaz', title: 'Sponsorluk' }],
  events: [
    { id: 'e1', title: 'Zirve', date: iso(20), type: 'buyuk', status: 'planlama', note: '', links: [] },
    { id: 'e2', title: 'Geçen yılki zirve', date: iso(-300), type: 'buyuk', status: 'gerceklesti', note: '', links: [] }
  ],
  tasks: [
    { id: 't1', title: 'Afiş bas', assignee: 'p1', due: iso(2), status: 'todo', eventId: 'e1' },
    { id: 't2', title: 'Biten iş', assignee: '', due: iso(1), status: 'done', eventId: 'e1' }
  ],
  sponsors: [
    { id: 's1', eventId: 'e1', company: 'Veri A.Ş.', statusId: 'gorusme', contact: 'Deniz Ak', contactInfo: 'deniz@veri.com', nextDate: iso(1) },
    { id: 's2', eventId: 'e2', company: 'Veri A.Ş.', statusId: 'red', contact: 'Deniz Ak', contactInfo: '0212 555 11 22' }
  ],
  speakers: [{ id: 'k1', eventId: 'e1', name: 'Prof. Kaya', company: 'ODTÜ', topic: 'Makine öğrenmesi', statusId: 'onay', contactInfo: 'kaya@odtu.edu.tr' }],
  meetings: [{ id: 'm1', title: 'YK', typeId: 'yk', date: iso(1), time: '18:30', eventId: '', presentIds: [], agenda: [], notes: '', decisions: [] }]
});

// ---------- rehber ----------
test('rehber: aynı şirket tek satırda toplanır, iki etkinliğe de bağlanır', () => {
  const a = boot(seed());
  a.show('dir');
  assert.equal(a.$('viewDir').hidden, false);
  assert.equal(a.$('tabDir').getAttribute('aria-selected'), 'true');
  const rows = a.$('dirBox').querySelectorAll('.drow');
  assert.equal(rows.length, 2); // Veri A.Ş. (iki kayıt) + Prof. Kaya
  const sponsor = [...rows].find(r => r.textContent.includes('Veri A.Ş.'));
  assert.equal(sponsor.querySelectorAll('[data-open-event]').length, 2);
  assert.match(sponsor.textContent, /Deniz Ak/);
  assert.match(sponsor.textContent, /deniz@veri\.com/);
  assert.match(sponsor.textContent, /0212 555 11 22/);
  assert.equal(sponsor.querySelector('a[href="mailto:deniz@veri.com"]') !== null, true);
  assert.equal(sponsor.querySelector('a[href="tel:02125551122"]') !== null, true);
  assert.deepEqual(a.errors, []);
});

test('rehber: arama ve tür filtresi süzer, kayıt tıklanınca etkinlik sekmesi açılır', () => {
  const a = boot(seed());
  a.show('dir');
  a.w.eval("dirFilter = 'speakers'; renderDir();");
  assert.equal(a.$('dirBox').querySelectorAll('.drow').length, 1);
  a.w.eval("dirFilter = 'all'; dirQ = 'odtü'; renderDir();"); // konuşmacının şirketi
  const rows = a.$('dirBox').querySelectorAll('.drow');
  assert.equal(rows.length, 1);
  assert.match(rows[0].textContent, /Prof\. Kaya/);
  assert.match(a.$('dirCount').textContent, /1 \/ 2/);
  rows[0].querySelector('[data-open-event]').click();
  assert.equal(a.get('view'), 'event');
  assert.equal(a.get('evSel'), 'e1');
  assert.equal(a.get('evTab'), 'speakers');
  assert.deepEqual(a.errors, []);
});

test('rehber: iletişimi olmayan kayıt da listelenir', () => {
  const a = boot(Object.assign(seed(), { sponsors: [{ id: 's1', eventId: 'e1', company: 'Boş Ltd.', statusId: 'aday' }], speakers: [] }));
  a.show('dir');
  assert.match(a.$('dirBox').textContent, /Boş Ltd\./);
  assert.match(a.$('dirBox').textContent, /İletişim bilgisi yok/);
  assert.deepEqual(a.errors, []);
});

// ---------- arşiv ----------
const archive = (a, id) => {
  a.w.eval(`openEvent('${id}')`);
  a.$('evDetail').querySelector(`[data-earchive="${id}"]`).click();
};

test('arşiv: etkinlik arşivlenir, normal filtrelerden çıkar, arşiv filtresinde görünür', () => {
  const a = boot(seed());
  archive(a, 'e2');
  assert.equal(a.get('data').events.find(e => e.id === 'e2').archived, true);
  assert.equal(a.get('view'), 'events');
  assert.equal(a.get('evFilter'), 'arsiv');
  assert.match(a.$('eventList').textContent, /Geçen yılki zirve/);
  a.w.eval("evFilter = 'all'; render();");
  assert.equal(/Geçen yılki zirve/.test(a.$('eventList').textContent), false);
  assert.match(a.$('eventList').textContent, /Zirve/); // arşivde olmayan duruyor
  assert.deepEqual(a.errors, []);
});

test('arşiv: Özet yaklaşan etkinliklerden ve takip listesinden düşer, geri alınabilir', () => {
  const a = boot(seed());
  a.show('summary');
  assert.match(a.$('summaryBox').textContent, /Takip bekleyenler/);
  archive(a, 'e1');
  a.show('summary');
  assert.equal(/Yaklaşan etkinlikler/.test(a.$('summaryBox').textContent), false);
  // sponsor artık etkinliğe değil döneme ait: arşiv onu takip listesinden düşürmez
  assert.match(a.$('summaryBox').textContent, /Takip bekleyenler/);
  // geri alma
  a.w.eval("openEvent('e1')");
  a.$('evDetail').querySelector('[data-earchive="e1"]').click();
  assert.equal(a.get('data').events.find(e => e.id === 'e1').archived, false);
  a.show('summary');
  assert.match(a.$('summaryBox').textContent, /Yaklaşan etkinlikler/);
  assert.deepEqual(a.errors, []);
});
