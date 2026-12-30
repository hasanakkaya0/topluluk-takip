// Ekip'teki posta adresi: başkan yazar, günlük posta oraya gider; kişinin giriş hesabı değişmez.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./helper');
const { addresses } = require('../scripts/mail/digest');

const start = () => {
  const a = boot({ people: [{ id: 'p0', name: 'Hasan', role: 'chair', uid: 'U0' }, { id: 'p1', name: 'Ayşe', role: 'board', uid: 'U1' }], tasks: [], events: [] });
  a.w.eval("TT_UID = 'U0'; TT_ROLE = 'chair'; applyRole(); render()");
  return a;
};
const box = (a, id) => a.$('peopleList').querySelector(`[data-pid="${id}"] [data-pmail]`);

test('ekip: başkan kişinin posta adresini yazar; hesap kodu değişmez', () => {
  const a = start();
  const b = box(a, 'p1');
  b.value = ' Ayse@Example.com '; a.fire(b, 'change');
  assert.equal(a.get('data.people[1].mail'), 'Ayse@Example.com');
  assert.equal(a.get('data.people[1].uid'), 'U1');
  assert.equal(box(a, 'p1').value, 'Ayse@Example.com');
  const c = box(a, 'p1'); c.value = ''; a.fire(c, 'change');
  assert.equal(a.get('data.people[1].mail'), '');
});

test('ekip: adrese benzemeyen yazı kaydedilmez, kutu eski hâline döner', () => {
  const a = start();
  let msg = ''; a.w.alert = t => { msg = t; };
  for (const bad of ['ayse', 'ayse@', 'a b@example.com', 'a@example.com, b@example.com', '<a@example.com>']) {
    const b = box(a, 'p1'); b.value = bad; a.fire(b, 'change');
    assert.equal(a.get('data.people[1].mail || ""'), '', bad);
    assert.equal(box(a, 'p1').value, '');
    assert.match(msg, /adres/i);
  }
});

test('ekip: erişimi kapatılan kişiye posta da gitmesin diye adresi silinir', () => {
  const a = start();
  a.w.eval("data.people[1].mail = 'ayse@example.com'; render()");
  a.$('peopleList').querySelector('[data-poff="p1"]').click();
  assert.equal(a.get('data.people[1].uid'), '');
  assert.equal(a.get('data.people[1].mail'), '');
});

test('posta: yazılan adres hesabınkinden önce gelir, yazılmamışsa hesabın adresi kullanılır', () => {
  const people = [{ id: 'a', mail: 'yazilan@example.com' }, { id: 'b' }, { id: 'c' }, { id: 'd', mail: 'bozuk' }];
  assert.deepEqual(addresses(people, { a: 'hesap@example.com', b: 'b@example.com' }),
    { a: 'yazilan@example.com', b: 'b@example.com' });
});
