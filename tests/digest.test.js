// Hatırlatma postası: kişiye özel günlük özet (scripts/mail/digest.js). Bugün = 10 Mart 2027 Çarşamba.
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildDigest } = require('../scripts/mail/digest');

const TODAY = '2027-03-10';
const d = n => { const x = new Date(TODAY + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const data = () => ({
  people: [{ id: 'p1', name: 'Arda Kaya' }, { id: 'p2', name: 'Su Eda Çelik' }, { id: 'p3', name: 'Boş Kişi' }],
  events: [{ id: 'e1', title: "Data'Speak <26>", date: d(3) }, { id: 'e2', title: 'Uzak etkinlik', date: d(20) },
    { id: 'e3', title: 'Süren kamp', date: d(-2), endDate: d(1) }],
  meetings: [{ id: 'm1', title: 'YK toplantısı', date: d(1), time: '19:30' }, { id: 'm2', title: 'Geçmiş', date: d(-1) }],
  tasks: [
    { id: 't1', title: 'Ödemeleri iste', assignees: ['p1'], due: d(-2), status: 'todo', eventId: 'e1', note: 'Faturalar Drive’da\nikinci satır' },
    { id: 't2', title: 'Teşekkür mesajı', assignees: ['p1', 'p2'], due: d(0), status: 'doing' },
    { id: 't3', title: 'Salon', assignees: ['p1'], due: d(1), status: 'todo', meetingId: 'm1' },
    { id: 't4', title: 'Afiş', assignees: ['p1'], due: d(5), status: 'todo' },
    { id: 't5', title: 'Çok ileride', assignees: ['p1'], due: d(7), status: 'todo' },
    { id: 't6', title: 'Bitti', assignees: ['p1'], due: d(0), status: 'done' },
    { id: 't7', title: 'Tarihsiz', assignees: ['p1'], status: 'todo' },
    { id: 't8', title: 'Kimsesiz', assignees: [], due: d(-1), status: 'todo' }
  ]
});
const of = (res, pid) => res.find(x => x.pid === pid);

test('posta: kişinin açık işleri gecikmiş / bugün / yarın / bu hafta diye ayrılır', () => {
  const m = of(buildDigest(data(), { today: TODAY }), 'p1');
  assert.deepEqual(m.groups.map(g => [g.key, g.tasks.map(t => t.id)]),
    [['late', ['t1']], ['today', ['t2']], ['tomorrow', ['t3']], ['week', ['t4']]]);
  assert.deepEqual(m.counts, { late: 1, today: 1, tomorrow: 1, week: 1 });
  assert.equal(m.subject, 'Bugün 1 iş · 1 gecikmiş — Topluluk Takip');
});

test('posta: satırda etkinlik / toplantı adı, notun ilk satırı, birlikte çalışılan kişi ve tarih yazar', () => {
  const { html, text } = of(buildDigest(data(), { today: TODAY }), 'p1');
  assert.match(html, /Data&#39;Speak &lt;26&gt;/, 'HTML kaçışlı');
  assert.ok(!html.includes('<26>'));
  assert.match(html, /Faturalar Drive’da/);
  assert.ok(!html.includes('ikinci satır'), 'yalnız ilk satır');
  assert.match(html, /Su Eda Çelik ile birlikte/);
  assert.match(html, /8 Mar · 2 gün gecikti/);
  assert.match(html, /Günaydın Arda/);
  assert.match(text, /GECİKMİŞ\n- Ödemeleri iste/);
});

test('posta: genel bakış bu haftaki etkinlik ve toplantıları, kulübün iş sayılarını verir', () => {
  const p = of(buildDigest(data(), { today: TODAY }), 'p1');
  assert.deepEqual(p.overview.items.map(x => x.title), ['Süren kamp', 'YK toplantısı', "Data'Speak <26>"]);
  assert.deepEqual(p.overview.club, { open: 7, late: 2, unassigned: 1 });
  assert.match(p.html, /YK toplantısı/);
  assert.match(p.html, /11 Mar · 19:30/);
});

test('posta: kendi işi olmayan kişiye yalnız genel bakış gider; o hafta da bir şey yoksa posta yok', () => {
  const p3 = of(buildDigest(data(), { today: TODAY }), 'p3');
  assert.equal(p3.groups.length, 0);
  assert.match(p3.subject, /^Bu hafta: 2 etkinlik, 1 toplantı/);
  const quiet = data(); quiet.events = []; quiet.meetings = [];
  assert.equal(of(buildDigest(quiet, { today: TODAY }), 'p3'), undefined);
  assert.ok(of(buildDigest(quiet, { today: TODAY }), 'p1'), 'işi olan yine alır');
});

test('posta: uygulama bağlantısı düğmede', () => {
  const { html } = of(buildDigest(data(), { today: TODAY, appUrl: 'https://ornek.test/app/' }), 'p1');
  assert.match(html, /href="https:\/\/ornek\.test\/app\/"/);
});

test('posta: iptal edilen etkinlik genel bakışa girmez (listesi değiştirilmiş durumlar dahil)', () => {
  const x = data();
  x.events.push({ id: 'e8', title: 'İptal olan', date: d(2), status: 'iptal' }, { id: 'e9', title: 'Ertelenen', date: d(2), status: 'ozel' });
  const names = () => of(buildDigest(x, { today: TODAY }), 'p1').overview.items.map(i => i.title);
  assert.ok(!names().includes('İptal olan'), 'ayar belgesi yokken de');
  assert.ok(names().includes('Ertelenen'));
  x.config = { eventStatuses: [{ id: 'iptal', name: 'İptal', kind: 'lost' }, { id: 'ozel', name: 'Ertelendi', kind: 'lost' }] };
  assert.ok(!names().includes('Ertelenen'));
});

test('posta: günü gelen duyuru herkese, postanın başında gider; başka gün görünmez', () => {
  const notices = [{ date: TODAY, subject: 'Mutlu yıllar', title: 'Merhaba <b>', lines: ['Birinci satır', 'İkinci satır'] }];
  const quiet = data(); quiet.events = []; quiet.meetings = [];
  const res = buildDigest(quiet, { today: TODAY, notices });
  assert.deepEqual(res.map(m => m.pid), ['p1', 'p2', 'p3'], 'işi olmayana da');
  const m = of(res, 'p1');
  assert.equal(m.subject, 'Mutlu yıllar');
  assert.ok(m.html.includes('Merhaba &lt;b&gt;') && m.html.indexOf('Birinci satır') < m.html.indexOf('Ödemeleri iste'));
  assert.match(m.text, /İkinci satır/);
  const other = buildDigest(quiet, { today: d(1), notices });
  assert.equal(of(other, 'p3'), undefined);
  assert.ok(!of(other, 'p1').html.includes('Birinci satır'));
});
