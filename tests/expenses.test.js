// Etkinlik harcamaları: adet × birim fiyat + KDV.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');

const seed = () => ({
  people: [{ id: 'p1', name: 'Ayşe Yılmaz', title: 'Sponsorluk' }],
  events: [{ id: 'e1', title: 'Zirve', date: iso(20), type: 'buyuk', status: 'planlama', note: '', links: [] }],
  tasks: [], sponsors: [], speakers: [], meetings: [],
  expenses: [{ id: 'x1', eventId: 'e1', title: 'Çanta', qty: 100, unit: 150, vat: 20, date: iso(-2), payer: 'a:topluluk', note: '' }]
});

const openExp = a => a.w.eval("openEvent('e1', 'expenses')");
const fill = (a, vals) => {
  for (const [k, v] of Object.entries(vals)) a.w.document.querySelector(`#recBody [data-f="${k}"]`).value = v;
};
const submit = a => a.$('recForm').dispatchEvent(new a.w.Event('submit', { cancelable: true }));
const flat = a => a.$('evDetail').textContent.replace(/\s+/g, ' ');

test('harcama: adet × birim fiyat ve KDV doğru hesaplanır', () => {
  const a = boot(seed());
  assert.deepEqual(a.get("expSum(expOf(evOf('e1')))"), { net: 15000, vat: 3000, total: 18000 });
  openExp(a);
  const t = flat(a);
  assert.match(t, /100 × ₺150,00 \+ KDV %20/);
  assert.match(t, /₺18\.000,00/);
  assert.match(t, /Topluluk hesabı/);
  assert.deepEqual(a.errors, []);
});

test('harcama: pencereden eklenir, varsayılan 1 adet ve %20 KDV gelir', () => {
  const a = boot(Object.assign(seed(), { expenses: [] }));
  openExp(a);
  a.$('evDetail').querySelector('[data-rec-add="expenses"]').click();
  assert.equal(a.w.document.querySelector('#recBody [data-f="qty"]').value, '1');
  assert.equal(a.w.document.querySelector('#recBody [data-f="vat"]').value, '20');
  fill(a, { title: 'Afiş', qty: '25', unit: '40', vat: '10' });
  submit(a);
  const x = a.get('data').expenses[0];
  assert.equal(x.eventId, 'e1');
  assert.equal(x.qty, 25);
  assert.equal(x.unit, 40);
  assert.equal(x.vat, 10);
  assert.equal(typeof x.qty, 'number');
  assert.match(flat(a), /₺1\.100,00/); // 25 × 40 = 1000 + %10
  assert.deepEqual(a.errors, []);
});

test('harcama: "1.250,50" gibi Türkçe sayı da okunur', () => {
  const a = boot(Object.assign(seed(), { expenses: [] }));
  openExp(a);
  a.$('evDetail').querySelector('[data-rec-add="expenses"]').click();
  fill(a, { title: 'Ses sistemi', qty: '2', unit: '1.250,50', vat: '0' });
  submit(a);
  assert.equal(a.get('data').expenses[0].unit, 1250.5);
  assert.equal(a.get("expSum(expOf(evOf('e1'))).total"), 2501);
  assert.deepEqual(a.errors, []);
});

test('harcama: düzenlenir ve silinir', () => {
  const a = boot(seed());
  openExp(a);
  a.$('evDetail').querySelector('li.rec [data-rec-edit]').click();
  assert.equal(a.w.document.querySelector('#recBody [data-f="title"]').value, 'Çanta');
  fill(a, { qty: '120' });
  submit(a);
  assert.equal(a.get('data').expenses[0].qty, 120);
  a.$('evDetail').querySelector('li.rec [data-rec-del]').click(); // helper'da confirm hep evet
  assert.equal(a.get('data').expenses.length, 0);
  assert.match(flat(a), /Harcama yok/);
  assert.deepEqual(a.errors, []);
});

test('harcama: etkinlik kartında ve etkinlik silininceki temizlikte yerini alır', () => {
  const a = boot(seed());
  a.show('events');
  assert.match(a.$('eventList').textContent.replace(/\s+/g, ' '), /₺18\.000,00 harcama/);
  a.w.eval("openEvent('e1')");
  a.$('evDetail').querySelector('[data-edel]').click();
  assert.deepEqual(a.get('data').expenses, []);
  assert.deepEqual(a.errors, []);
});

test('harcama: aramada bulunur ve harcamalar sekmesini açar', () => {
  const a = boot(seed());
  a.w.eval("openFind()");
  a.$('findQ').value = 'çanta';
  a.fire(a.$('findQ'), 'input');
  const btn = a.$('findRes').querySelector('[data-hit]');
  assert.match(btn.textContent, /Harcama/);
  btn.click();
  assert.equal(a.get('view'), 'event');
  assert.equal(a.get('evTab'), 'expenses');
  assert.deepEqual(a.errors, []);
});

test('harcama: eski veride (expenses yok) hatasız açılır', () => {
  const a = boot({ people: [], tasks: [], events: [{ id: 'e1', title: 'Zirve', date: iso(5), type: '', status: '', note: '', links: [] }] });
  openExp(a);
  assert.match(flat(a), /Harcama yok/);
  a.show('summary');
  assert.deepEqual(a.errors, []);
});

test('harcama: geri alma zinciri (istenecek → istendi → alındı) izlenir', () => {
  const a = boot(seed());
  // topluluk hesabından ödendi, faturası Teknokent'ten geri istenecek
  a.w.eval("Object.assign(data.expenses[0], {payer:'a:topluluk', invoice:true, claimFrom:'a:teknokent'}); openEvent('e1','expenses')");
  let t = flat(a);
  assert.match(t, /faturalı/);
  assert.match(t, /Teknokent \/ vakıf hesabı: geri istenecek/);
  assert.match(t, /Geri alınacak ₺18\.000,00/, 'bekleyen tutar özet satırında');
  a.w.eval("data.expenses[0].claimState = 'istendi'; render()");
  assert.match(flat(a), /istendi, bekliyor/);
  a.w.eval("data.expenses[0].claimState = 'alindi'; render()");
  t = flat(a);
  assert.match(t, /geri alındı/);
  assert.equal(/Geri alınacak/.test(t), false);
  assert.deepEqual(a.errors, []);
});

test('hesap: Ayarlar listesinden silinince harcamada boşalır', () => {
  const a = boot(seed());
  a.w.eval("$('btnSettings').click()");
  const row = a.w.document.querySelector('[data-list="accounts"] [data-lid="topluluk"]');
  assert.ok(row, 'Hesaplar listesi Ayarlarda olmalı');
  row.querySelector('[data-ldel]').click();
  assert.equal(a.get('data.expenses[0].payer'), '');
  assert.deepEqual(a.errors, []);
});

test('özet: geri alınacak harcamalar listelenir, tıklayınca harcamalar sekmesi açılır', () => {
  const a = boot(seed());
  a.w.eval("Object.assign(data.expenses[0], {payer:'a:topluluk', claimFrom:'a:teknokent', claimState:'istendi'}); view='summary'; render()");
  const box = a.$('summaryBox').textContent.replace(/\s+/g, ' ');
  assert.match(box, /Geri alınacaklar/);
  assert.match(box, /₺18\.000,00/);
  assert.match(box, /istendi, bekliyor/);
  a.$('summaryBox').querySelector('[data-open-tab="expenses"]').click();
  assert.equal(a.get('evTab'), 'expenses');
  // geri alınınca listeden düşer
  a.w.eval("data.expenses[0].claimState='alindi'; view='summary'; render()");
  assert.equal(/Geri alınacaklar/.test(a.$('summaryBox').textContent), false);
  assert.deepEqual(a.errors, []);
});

test('sponsor: anlaşılan tutar etkinlik kartında gelir olarak görünür', () => {
  const a = boot(seed());
  a.w.eval("data.sponsors.push({id:'s9',company:'Acme',statusId:'anlasti',deals:[{id:'d9',eventId:'e1',amount:20000}]}); view='events'; render()");
  assert.match(a.$('eventList').textContent.replace(/\s+/g, ' '), /₺20\.000,00 gelir/);
  // anlaşılmamış sponsor sayılmaz
  a.w.eval("data.sponsors[0].statusId='teklif'; render()");
  assert.equal(/gelir/.test(a.$('eventList').textContent), false);
  assert.deepEqual(a.errors, []);
});

test('taahhüt: şablondan doldurur, tekrar basınca kopyalamaz', () => {
  const a = boot(seed());
  a.w.eval("data.sponsors.push({id:'s9',company:'Acme',statusId:'anlasti',deals:[{id:'d9',eventId:'e1'}]}); openEvent('e1','sponsors'); openPledge('s9')");
  const fill = () => a.w.document.querySelector('[data-pfill="weOwe"]').click();
  fill();
  const n = a.get('data.sponsors[0].weOwe.length');
  assert.ok(n > 5, 'şablon maddeleri eklenmeli');
  fill();
  assert.equal(a.get('data.sponsors[0].weOwe.length'), n, 'ikinci basışta kopya olmamalı');
  assert.deepEqual(a.errors, []);
});
