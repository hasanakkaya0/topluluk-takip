// Takvim dosyası (.ics): etkinlik ve toplantılar telefon / Google takvimine eklenebilsin.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./helper');

const seed = () => ({
  people: [], tasks: [], sponsors: [], speakers: [],
  events: [{ id: 'e1', title: 'Kariyer Günü, Bahar; 2027', date: '2027-03-10', endDate: '2027-03-11', tentative: true, note: 'Salon A\nkayıt formu' },
    { id: 'e2', title: 'Silinmiş', date: '2027-03-12', deletedAt: 5 }],
  meetings: [{ id: 'm1', title: 'YK toplantısı', date: '2027-03-01', time: '19:30' },
    { id: 'm2', title: 'Haftalık', date: '2027-03-08' }, { id: 'm3', title: 'Tarihsiz' }]
});
const ics = () => { const a = boot(seed()); return a.w.eval('toIcs(data)'); };
const block = (s, uid) => s.split('BEGIN:VEVENT').find(b => b.includes('UID:' + uid)) || '';

test('ics: geçerli takvim dosyası, satırlar CRLF ile biter', () => {
  const s = ics();
  assert.ok(s.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(s.trimEnd().endsWith('END:VCALENDAR'));
  assert.equal(s.split('\r\n').length, s.split('\n').length, 'çıplak \\n yok');
});

test('ics: etkinlik tüm gün; bitiş günü dahil (DTEND bir gün sonrası), tarihi kesin değilse TENTATIVE', () => {
  const b = block(ics(), 'e1@topluluk-takip');
  assert.match(b, /DTSTART;VALUE=DATE:20270310/);
  assert.match(b, /DTEND;VALUE=DATE:20270312/);
  assert.match(b, /STATUS:TENTATIVE/);
  assert.match(b, /SUMMARY:Kariyer Günü\\, Bahar\\; 2027/);
  assert.match(b, /DESCRIPTION:Salon A\\nkayıt formu/);
});

test('ics: saatli toplantı 1 saat, saatsiz toplantı tüm gün; tarihsiz ve silinmiş kayıt yok', () => {
  const s = ics();
  const m1 = block(s, 'm1@topluluk-takip');
  assert.match(m1, /DTSTART:20270301T193000/);
  assert.match(m1, /DTEND:20270301T203000/);
  assert.match(block(s, 'm2@topluluk-takip'), /DTSTART;VALUE=DATE:20270308\r\nDTEND;VALUE=DATE:20270309/);
  assert.equal(block(s, 'm3@topluluk-takip'), '');
  assert.equal(block(s, 'e2@topluluk-takip'), '');
});

test('ics: Takvim ekranındaki düğme .ics dosyasını indirir', () => {
  const a = boot(seed());
  let file = null;
  a.w.URL.createObjectURL = b => { file = b; return 'blob:x'; };
  a.w.HTMLAnchorElement.prototype.click = function () { file.name = this.download; };
  a.show('cal');
  a.$('btnIcs').click();
  assert.match(file.name, /^topluluk-takip-takvim\.ics$/);
  assert.equal(file.type, 'text/calendar;charset=utf-8');
});

test('ics: iptal edilen etkinlik takvim dosyasına girmez', () => {
  const s = seed();
  s.events.push({ id: 'e9', title: 'Vazgeçilen', date: '2027-03-20', status: 'iptal' });
  const a = boot(s);
  assert.equal(block(a.w.eval('toIcs(data)'), 'e9@topluluk-takip'), '');
});
