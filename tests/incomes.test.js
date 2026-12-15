// Etkinlik gelirleri: anlaşılan sponsorluklar kendiliğinden, elle eklenen gelirler; hesap ve geldi/gelecek.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');

const seed = () => ({
  people: [{ id: 'p1', name: 'Ayşe Yılmaz' }],
  events: [{ id: 'e1', title: 'Zirve', date: iso(20), type: 'buyuk', status: 'planlama', note: '', links: [] }],
  tasks: [], speakers: [], meetings: [],
  sponsors: [
    { id: 's1', company: 'Acme', statusId: 'anlasti', deals: [{ id: 'd1', eventId: 'e1', amount: 5000, contribIds: ['para'] }] },
    { id: 's2', company: 'Beta', statusId: 'teklif', deals: [{ id: 'd2', eventId: 'e1', amount: 9000, contribIds: ['para'] }] },
    { id: 's3', company: 'Gama', statusId: 'rapor', deals: [{ id: 'd3', eventId: 'e1', amount: 0, contribIds: ['urun'] }] }],
  expenses: [{ id: 'x1', eventId: 'e1', title: 'Çanta', qty: 10, unit: 100, vat: 0, payer: 'a:topluluk', note: '' }],
  incomes: [{ id: 'i1', eventId: 'e1', title: 'Bilet', amount: 2000, account: 'topluluk', state: 'geldi', note: '' }]
});
const openTab = a => a.w.eval("openEvent('e1', 'expenses')");
const flat = a => a.$('evDetail').textContent.replace(/\s+/g, ' ');
const submit = a => a.$('recForm').dispatchEvent(new a.w.Event('submit', { cancelable: true }));

test('gelir: anlaşılan sponsorluk kendiliğinden gelir olur, teklif aşamasındaki olmaz', () => {
  const a = boot(seed());
  openTab(a);
  const t = flat(a);
  assert.match(t, /Acme/);
  assert.doesNotMatch(t, /Beta/);
  assert.match(t, /Gama/, 'ayni sponsorluk da listede');
  assert.match(t, /ayni/);
  assert.match(t, /Bilet/);
  assert.deepEqual(a.errors, []);
});

test('gelir: özet gelen, beklenen, gider ve kalan tutarı ayrı verir', () => {
  const a = boot(seed());
  assert.deepEqual(a.get("JSON.parse(JSON.stringify(incSum(evOf('e1'))))"),
    { got: 2000, due: 5000, byAcc: { topluluk: { got: 2000, due: 0 }, '': { got: 0, due: 5000 } } });
  openTab(a);
  const t = flat(a);
  assert.match(t, /Gelen ₺2\.000,00/);
  assert.match(t, /Beklenen ₺5\.000,00/);
  assert.match(t, /Kalan ₺6\.000,00/, '2.000 + 5.000 − 1.000');
});

test('gelir: elle eklenir; hesap ve durum seçilir', () => {
  const a = boot(Object.assign(seed(), { incomes: [] }));
  openTab(a);
  a.$('evDetail').querySelector('[data-rec-add="incomes"]').click();
  const f = k => a.w.document.querySelector(`#recBody [data-f="${k}"]`);
  f('title').value = 'Bağış'; f('amount').value = '1.500,50'; f('account').value = 'teknokent';
  assert.equal(f('state').value, 'gelecek');
  submit(a);
  const x = a.get('data').incomes[0];
  assert.equal(x.eventId, 'e1');
  assert.equal(x.amount, 1500.5);
  assert.equal(x.account, 'teknokent');
  assert.match(flat(a), /Teknokent/);
});

test('gelir: sponsorluğun hesabı ve durumu etkinlikten işaretlenir, tek kayıt olur', () => {
  const a = boot(seed());
  openTab(a);
  const row = () => a.$('evDetail').querySelector('li[data-deal="d1"]');
  const acc = row().querySelector('select[data-inc="account"]');
  acc.value = 'teknokent'; acc.dispatchEvent(new a.w.Event('change', { bubbles: true }));
  const st = row().querySelector('select[data-inc="state"]');
  st.value = 'geldi'; st.dispatchEvent(new a.w.Event('change', { bubbles: true }));
  const recs = a.get('data').incomes.filter(x => x.dealId === 'd1');
  assert.equal(recs.length, 1);
  assert.equal(recs[0].id, 'deal-d1');
  assert.equal(recs[0].account, 'teknokent');
  assert.equal(recs[0].state, 'geldi');
  assert.equal(a.get("incSum(evOf('e1')).got"), 7000);
});

test('gelir: "geldi" ve eklenmiş geliri değiştirmek yalnız başkan ve Finans YK’da', () => {
  const a = boot(seed());
  a.w.eval("canEditExpense = () => false; render()");
  openTab(a);
  const row = a.$('evDetail').querySelector('li[data-deal="d1"]');
  assert.ok(row.querySelector('select[data-inc="state"]').disabled, 'üye geldi işaretleyemez');
  assert.equal(a.$('evDetail').querySelector('li[data-iid="i1"] [data-rec-edit]'), null);
  a.$('evDetail').querySelector('[data-rec-add="incomes"]').click();
  assert.ok(a.w.document.querySelector('#recBody [data-f="state"]').disabled);
});
