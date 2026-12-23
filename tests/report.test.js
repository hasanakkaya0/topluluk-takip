// Faz 8: etkinlik kapanış notu ve dönem raporu (dönem bütçesi dahil).
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');

const seed = () => ({
  people: [{ id: 'p1', name: 'Hasan Akkaya', title: 'Başkan', role: 'chair', uid: 'U1' },
    { id: 'p2', name: 'Ayşe Yılmaz', title: 'Sponsorluk', role: 'board' }, { id: 'p3', name: 'Can', role: 'member' }],
  tasks: [],
  events: [
    { id: 'e1', title: 'Kariyer Günü', type: 'buyuk', date: '2027-03-10', attendance: '120' },
    { id: 'e2', title: 'Python Atölyesi', type: 'workshop', date: '2027-04-02', attendance: '35' },
    { id: 'e3', title: 'Geçen yıl', date: '2026-05-01', attendance: '999' },
    { id: 'e4', title: 'Gelecek', date: iso(30) }],
  speakers: [{ id: 's1', eventId: 'e1', name: 'Dr. Ece Ak', company: 'Veri AŞ', statusId: 'onay' },
    { id: 's2', eventId: 'e1', name: 'Aday Kişi', statusId: 'aday' }],
  sponsors: [{ id: 'sp1', company: 'Propia', statusId: 'anlasildi', deals: [{ id: 'd1', eventId: 'e1', amount: 5000, contribIds: [] }] },
    { id: 'sp2', company: 'Kahveci', statusId: 'anlasildi', deals: [{ id: 'd2', eventId: 'e2', amount: 0, contribIds: ['urun'] }] }],
  expenses: [{ id: 'x1', eventId: 'e1', title: 'Afiş', qty: 2, unit: 500, vat: 20 }],
  incomes: [{ id: 'deal-d1', eventId: 'e1', dealId: 'd1', account: 'teknokent', state: 'geldi' },
    { id: 'i1', eventId: 'e2', title: 'Bilet', amount: 700, account: 'topluluk', state: 'gelecek' }],
  meetings: [{ id: 'm1', typeId: 'yk', date: '2027-03-01' }, { id: 'm2', typeId: 'yk', date: '2027-03-15' },
    { id: 'm3', typeId: 'haftalik', date: '2027-03-20' }, { id: 'm4', typeId: 'yk', date: '2026-01-01' }]
});
const open = () => {
  const a = boot(seed());
  const won = a.w.eval("cfgList('sponsorStatuses').find(s => s.kind === 'won').id");
  a.w.eval(`data.sponsors.forEach(s => { s.statusId = '${won}'; }); render();`);
  a.w.eval("rpToday = () => '2027-06-15'; rpFrom = '2027-02-01'; rpTo = '2027-06-30';");
  a.show('report');
  return a;
};
const text = a => a.$('rpBody').textContent.replace(/\s+/g, ' ');

test('kapanış: tarihi geçmiş etkinlikte kapanış bölümü çıkar, katılımcı sayısı kaydedilir', () => {
  const a = boot(seed());
  a.w.eval("openEvent('e3')");
  const box = a.$('evDetail').querySelector('[data-evf="attendance"]');
  assert.ok(box, 'kapanış kutusu var');
  box.value = '42'; a.fire(box, 'change');
  assert.equal(a.get("evOf('e3').attendance"), '42');
  const good = a.$('evDetail').querySelector('[data-evf="closeGood"]');
  good.value = 'Salon doluydu'; a.fire(good, 'change');
  assert.equal(a.get("evOf('e3').closeGood"), 'Salon doluydu');
  a.w.eval("openEvent('e4')");
  assert.equal(a.$('evDetail').querySelector('[data-evf="attendance"]'), null, 'gelecek etkinlikte yok');
});

test('rapor: Etkinlikler ekranındaki düğme rapor sayfasını açar', () => {
  const a = boot(seed());
  a.show('events');
  a.$('btnReport').click();
  assert.equal(a.get('view'), 'report');
  assert.equal(a.$('viewReport').hidden, false);
});

test('rapor: seçilen aralıktaki etkinlikler, özet sayılar ve yönetim kurulu', () => {
  const s = text(open());
  assert.match(s, /İstatistik ve Veri Bilimi Topluluğu/);
  assert.match(s, /2 etkinlik/);
  assert.match(s, /155 katılımcı/);
  assert.match(s, /1 konuşmacı/);
  assert.match(s, /2 sponsor/);
  assert.match(s, /2 YK toplantısı/);
  assert.match(s, /Kariyer Günü/);
  assert.match(s, /Dr\. Ece Ak \(Veri AŞ\)/);
  assert.ok(!s.includes('Aday Kişi'), 'onaylamayan konuşmacı yok');
  assert.ok(!s.includes('Geçen yıl'), 'aralık dışı etkinlik yok');
  assert.match(s, /Hasan Akkaya/);
  assert.match(s, /Ayşe Yılmaz/);
  assert.ok(!/Yönetim kurulu.*Can\b/.test(s), 'üye YK listesinde yok');
});

test('rapor: dönem bütçesi etkinlik başına gelir / gider / fark, hesap başına toplam, para dışı destekler', () => {
  const a = open();
  const m = a.$('rpBody').querySelector('[data-rp-money]');
  assert.ok(m, 'mali özet var');
  const s = m.textContent.replace(/\s+/g, ' ');
  assert.match(s, /Kariyer Günü.*5\.000,00.*1\.200,00.*3\.800,00/);
  assert.match(s, /Python Atölyesi.*700,00/);
  assert.match(s, /Teknokent \/ vakıf hesabı.*5\.000,00/);
  assert.match(s, /Topluluk hesabı.*700,00/);
  assert.match(s, /Kahveci.*Python Atölyesi/);
  const box = a.$('rpMoney');
  box.checked = false; a.fire(box, 'change');
  assert.equal(a.$('rpBody').querySelector('[data-rp-money]'), null, 'kutu kapalıyken mali özet çıkmaz');
});

test('rapor: hazır aralıklar akademik yıla göre güz / bahar / bütün yıl', () => {
  const a = open();
  a.w.eval("rpToday = () => '2027-03-05'");
  a.$('viewReport').querySelector('[data-rpterm="guz"]').click();
  assert.deepEqual([a.get('rpFrom'), a.get('rpTo')], ['2026-09-01', '2027-01-31']);
  a.$('viewReport').querySelector('[data-rpterm="bahar"]').click();
  assert.deepEqual([a.get('rpFrom'), a.get('rpTo')], ['2027-02-01', '2027-06-30']);
  a.$('viewReport').querySelector('[data-rpterm="yil"]').click();
  assert.deepEqual([a.get('rpFrom'), a.get('rpTo')], ['2026-09-01', '2027-08-31']);
});

test('rapor: Yazdır düğmesi tarayıcının yazdırma penceresini açar', () => {
  const a = open();
  let printed = 0;
  a.w.print = () => { printed++; };
  a.$('btnRpPrint').click();
  assert.equal(printed, 1);
});

test('rapor: gelecek etkinlik ve toplantı yapılmış sayılmaz, planlanan diye ayrı yazılır', () => {
  const a = open();
  a.w.eval("rpToday = () => '2027-03-16'; render();");
  const s = text(a);
  assert.match(s, /1 etkinlik/);
  assert.match(s, /120 katılımcı/);
  assert.match(s, /1 sponsor/);
  assert.match(s, /2 toplantı/, '20 Mart toplantısı daha olmadı');
  assert.match(s, /Planlanan etkinlikler.*2 Nis.*Python Atölyesi/);
  assert.ok(!a.$('rpBody').querySelector('.rpev').textContent.includes('Python'), 'yapılanlar tablosunda yok');
});

test('rapor: iptal edilen etkinlik listelenmez; parası oynadıysa bütçede iptal diye kalır', () => {
  const a = open();
  a.w.eval("evOf('e1').status = 'iptal'; evOf('e2').status = 'iptal'; data.expenses = []; data.incomes = data.incomes.filter(i => i.id !== 'i1'); render();");
  const s = text(a);
  assert.match(s, /0 etkinlik/);
  assert.match(s, /0 sponsor/);
  assert.ok(!a.$('rpBody').querySelector('.rpev'), 'etkinlik tablosu yok');
  const m = a.$('rpBody').querySelector('[data-rp-money]').textContent.replace(/\s+/g, ' ');
  assert.match(m, /Kariyer Günü ?iptal edildi.*5\.000,00/);
  assert.ok(!m.includes('Python Atölyesi'), 'parası olmayan iptal bütçede de yok');
});
