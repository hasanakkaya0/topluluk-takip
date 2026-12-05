// Hızlı ekle, genel arama ve klavye kısayolları.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');

const seed = () => ({
  people: [{ id: 'p1', name: 'Ayşe Yılmaz', title: 'Sponsorluk' }],
  events: [{ id: 'e1', title: 'Veri Zirvesi', date: iso(20), type: 'buyuk', status: 'planlama', note: '', links: [] }],
  tasks: [
    { id: 't1', title: 'Afiş bas', assignee: 'p1', due: iso(2), status: 'todo', eventId: 'e1' },
    { id: 't2', title: 'Salon ayarla', assignee: '', due: '', status: 'done', eventId: '' }
  ],
  sponsors: [{ id: 's1', eventId: 'e1', company: 'Veri A.Ş.', statusId: 'aday', contact: 'Deniz' }],
  speakers: [{ id: 'k1', eventId: 'e1', name: 'Prof. Kaya', topic: 'Makine öğrenmesi', statusId: 'davet' }],
  meetings: [{ id: 'm1', title: 'Sponsor değerlendirme', typeId: 'yk', date: iso(1), time: '18:30', eventId: '', presentIds: [], agenda: [], notes: '', decisions: [] }]
});

// Hızlı ekle penceresini aç ve alanları doldur
const qOpen = (a, kind) => a.w.eval(`openQuick('${kind}')`);
const qFill = (a, vals) => {
  for (const [k, v] of Object.entries(vals)) a.$('qBody').querySelector(`[name="${k}"]`).value = v;
};
const qSubmit = a => a.$('quickForm').dispatchEvent(new a.w.Event('submit', { cancelable: true }));
const key = (a, k, opts = {}) => a.w.document.dispatchEvent(
  new a.w.KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, opts)));

test('hızlı ekle: görev eklenir ve Görevler sekmesi açılır', () => {
  const a = boot(seed());
  qOpen(a, 'task');
  qFill(a, { title: 'Yeni iş', assignee: 'p1', due: iso(3), eventId: 'e1' });
  qSubmit(a);
  const t = a.get('data').tasks.find(x => x.title === 'Yeni iş');
  assert.equal(t.assignees[0], 'p1');
  assert.equal(t.eventId, 'e1');
  assert.equal(t.status, 'todo');
  assert.equal(a.get('view'), 'all');
  assert.equal(a.$('dlgQuick').hasAttribute('open'), false);
  assert.deepEqual(a.errors, []);
});

test('hızlı ekle: toplantı saatiyle eklenir ve detayı açılır', () => {
  const a = boot(seed());
  qOpen(a, 'meeting');
  qFill(a, { title: 'Bütçe', date: iso(4), time: '19:00' });
  qSubmit(a);
  const m = a.get('data').meetings.find(x => x.title === 'Bütçe');
  assert.equal(m.time, '19:00');
  assert.deepEqual(m.agenda, []);
  assert.equal(a.get('view'), 'meeting');
  assert.equal(a.get('mtSel'), m.id);
  assert.deepEqual(a.errors, []);
});

test('hızlı ekle: etkinlik şablon görevleriyle birlikte açılır', () => {
  const a = boot(seed());
  qOpen(a, 'event');
  qFill(a, { title: 'Workshop günü', date: iso(40), tpl: 'workshop' });
  qSubmit(a);
  const ev = a.get('data').events.find(x => x.title === 'Workshop günü');
  const tasks = a.get('data').tasks.filter(t => t.eventId === ev.id);
  assert.ok(tasks.length > 3, 'şablon görevleri açılmalı');
  assert.ok(tasks.every(t => t.due), 'tarihli etkinlikte görevler tarihlenir');
  assert.equal(a.get('view'), 'event');
  assert.equal(a.get('evSel'), ev.id);
  assert.deepEqual(a.errors, []);
});

test('arama: beş kayıt türünü de bulur, büyük/küçük harf ayırmaz', () => {
  const a = boot(seed());
  const kinds = q => a.get(`findHits(${JSON.stringify(q)}).map(h => h.k)`);
  assert.deepEqual(kinds('afiş'), ['task']);
  assert.deepEqual(kinds('ZİRVE'), ['event']);
  assert.deepEqual(kinds('prof'), ['speaker']);
  assert.deepEqual(kinds('veri a.ş.'), ['sponsor']);
  // "Sponsor değerlendirme" toplantısı ve "Veri A.Ş." sponsoru aynı sözcüğü taşır
  assert.deepEqual(kinds('sponsor'), ['meeting']);
  assert.deepEqual(kinds('yokböylebirşey'), []);
  assert.deepEqual(a.errors, []);
});

test('arama: sonuç listelenir, tıklayınca kaydı açar', () => {
  const a = boot(seed());
  a.w.eval("openFind()");
  a.$('findQ').value = 'prof';
  a.fire(a.$('findQ'), 'input');
  const btn = a.$('findRes').querySelector('[data-hit]');
  assert.match(btn.textContent, /Prof\. Kaya/);
  assert.match(btn.textContent, /Konuşmacı/);
  btn.click();
  assert.equal(a.get('view'), 'event');
  assert.equal(a.get('evSel'), 'e1');
  assert.equal(a.get('evTab'), 'speakers');
  assert.equal(a.$('dlgFind').hasAttribute('open'), false);
  assert.deepEqual(a.errors, []);
});

test('arama: görev sonucu filtreleri sıfırlar ve görevi listede vurgular', () => {
  const a = boot(seed());
  a.show('all');
  a.$('filterStatus').value = 'done'; // "Afiş bas" bu filtrede görünmez
  a.fire(a.$('filterStatus'), 'change');
  assert.equal(a.$('list').querySelector('li.task[data-id="t1"]'), null);
  a.w.eval("openFind()");
  a.$('findQ').value = 'afiş';
  a.fire(a.$('findQ'), 'input');
  a.$('findRes').querySelector('[data-hit]').click();
  assert.equal(a.$('filterStatus').value, '');
  const li = a.$('list').querySelector('li.task[data-id="t1"]');
  assert.ok(li, 'görev listede olmalı');
  assert.equal(li.classList.contains('hit'), true);
  assert.deepEqual(a.errors, []);
});

test('kısayollar: N hızlı ekle, / arama, ? liste, rakamlar sekme', () => {
  const a = boot(seed());
  key(a, 'n');
  assert.equal(a.$('dlgQuick').hasAttribute('open'), true);
  a.$('dlgQuick').close();
  key(a, '/');
  assert.equal(a.$('dlgFind').hasAttribute('open'), true);
  a.$('dlgFind').close();
  key(a, 'k', { ctrlKey: true });
  assert.equal(a.$('dlgFind').hasAttribute('open'), true);
  a.$('dlgFind').close();
  key(a, '?');
  assert.equal(a.$('dlgKeys').hasAttribute('open'), true);
  a.$('dlgKeys').close();
  key(a, '4');
  assert.equal(a.get('view'), 'meetings');
  key(a, '1');
  assert.equal(a.get('view'), 'summary');
  assert.deepEqual(a.errors, []);
});

test('kısayollar: yazı yazarken ve pencere açıkken çalışmaz', () => {
  const a = boot(seed());
  a.show('all');
  const inp = a.$('fTitle');
  inp.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'n', bubbles: true, cancelable: true }));
  assert.equal(a.$('dlgQuick').hasAttribute('open'), false);
  a.$('dlgKeys').showModal();
  key(a, 'n');
  assert.equal(a.$('dlgQuick').hasAttribute('open'), false);
  a.$('dlgKeys').close();
  assert.deepEqual(a.errors, []);
});
