// Davet kodu: başkan üretir, yeni üye kendi e-postasıyla hesap açıp Ekip'teki kişisine bağlanır.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');
const { withSync, signIn, userObj } = require('./fake-firebase');

const tick = () => new Promise(r => setImmediate(r));
const seed = () => ({
  people: [{ id: 'p0', name: 'Hasan', uid: 'BASKAN', role: 'chair' },
    { id: 'p1', name: 'Ayşe Yılmaz', role: 'board', committeeId: 'finans', uid: '' },
    { id: 'p2', name: 'Can', uid: 'CANUID' }],
  tasks: [{ id: 't1', title: 'Afiş', assignees: ['p2'], due: iso(2), status: 'todo' }],
  events: [], sponsors: [], speakers: [], meetings: []
});
const cloud = (a, f) => {
  const n = JSON.parse(JSON.stringify(a.w.Store.normalize(seed())));
  n.people.forEach(r => f.putRec('people', r));
  n.tasks.forEach(r => f.putRec('tasks', r));
  f.col('meta').set('config', n.config);
};
const chair = async () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => cloud(a, f));
  signIn(a, fake); fake.emit(); await tick();
  return { a, fake };
};

test('davet: başkan kişinin satırından tek kullanımlık, 7 günlük kod üretir', async () => {
  const { a, fake } = await chair();
  a.$('peopleList').querySelector('[data-pinv="p1"]').click();
  await tick();
  const [[code, inv]] = [...fake.col('davetler')];
  assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.equal(inv.pid, 'p1');
  assert.equal(inv.role, 'board');
  assert.equal(inv.com, 'finans');
  assert.equal(inv.used, false);
  const days = (+inv.exp - Date.now()) / 864e5;
  assert.ok(days > 6.9 && days <= 7, '7 gün');
  assert.equal(a.$('peopleList').querySelector('[data-pinv="p2"]'), null, 'hesabı olana kod yok');
});

test('davet: başkan ayrılan üyenin erişimini kapatır, işleri kalır', async () => {
  const { a } = await chair();
  a.$('peopleList').querySelector('[data-poff="p2"]').click();
  assert.equal(a.get("data.people.find(p => p.id === 'p2').uid"), '');
  assert.deepEqual(a.get("data.tasks[0].assignees"), ['p2']);
  assert.equal(a.$('peopleList').querySelector('[data-poff="p0"]'), null, 'kendi erişimini kapatamaz');
});

const openJoin = (a, fake) => {
  fake.cb(null);
  const scr = a.w.document.querySelector('.auth-bg');
  scr.querySelector('#auJoin').click();
  return (code, mail, pass) => {
    scr.querySelector('#jnC').value = code; scr.querySelector('#jnE').value = mail; scr.querySelector('#jnP').value = pass;
    scr.querySelector('#joinForm').dispatchEvent(new a.w.Event('submit', { cancelable: true }));
  };
};

test('katılım: geçerli kodla hesap açılır; rol haritası, kod ve kişi tek yazmada bağlanır', async () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => { cloud(a, f); f.roles({ BASKAN: 'chair' }); });
  fake.col('davetler').set('ABCD2345', { pid: 'p1', role: 'board', com: 'finans', exp: new Date(Date.now() + 864e5), by: 'BASKAN', used: false });
  const fill = openJoin(a, fake);
  fill('abcd-2345', 'ayse@metu.edu.tr', 'gizli-sifre-1');
  await tick(); await tick();
  assert.deepEqual(fake.created, ['ayse@metu.edu.tr', 'gizli-sifre-1']);
  assert.deepEqual(JSON.parse(JSON.stringify(fake.docs.get('roles').byUid)), { BASKAN: 'chair', YENI: { role: 'board', pid: 'p1', com: 'finans', via: 'ABCD2345' } });
  assert.equal(fake.col('davetler').get('ABCD2345').used, true);
  assert.equal(fake.col('davetler').get('ABCD2345').usedBy, 'YENI');
  assert.equal(fake.col('people').get('p1').uid, 'YENI');
  assert.equal(fake.deletedUser, undefined);
});

test('katılım: kod tutmazsa açılan hesap silinir, anlaşılır hata çıkar', async () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => cloud(a, f));
  fake.col('davetler').set('OLD23456', { pid: 'p1', role: 'member', com: '', exp: new Date(Date.now() - 1000), by: 'BASKAN', used: false });
  const fill = openJoin(a, fake);
  fill('OLD2-3456', 'ayse@metu.edu.tr', 'gizli-sifre-1');
  await tick(); await tick();
  assert.equal(fake.deletedUser, 'YENI');
  assert.equal(fake.col('people').get('p1').uid, '');
  assert.match(a.w.document.querySelector('#jnErr').textContent, /geçersiz, kullanılmış ya da süresi dolmuş/);
});

test('katılım: kısa kod ve kısa şifre hesap açmadan reddedilir', () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => cloud(a, f));
  const fill = openJoin(a, fake);
  fill('ABC', 'ayse@metu.edu.tr', 'gizli-sifre-1');
  assert.match(a.w.document.querySelector('#jnErr').textContent, /8 harf/);
  fill('ABCD2345', 'ayse@metu.edu.tr', 'kisa');
  assert.match(a.w.document.querySelector('#jnErr').textContent, /en az 8/);
  assert.equal(fake.created, undefined);
});

test('hesap: kullanıcı adlı hesap Ayarlar’dan gerçek e-postasını bağlar', async () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => cloud(a, f));
  fake.realPass = 'x';
  fake.cb(userObj(fake, 'can@topluluk-takip.local', 'CANUID'));
  fake.roles({ CANUID: 'member' }); fake.emit(); await tick();
  a.w.eval('Sync.paint()');
  a.$('syMail').value = 'can@metu.edu.tr';
  a.$('syMailGo').click();
  await tick();
  assert.equal(fake.verifyMail, 'can@metu.edu.tr');
  assert.match(a.$('syMailMsg').textContent, /doğrulama postası/);
});

test('hesap: gerçek e-postalı hesapta bağlama kutusu yok, sıfırlama yolu yazar', async () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => cloud(a, f));
  fake.cb(userObj(fake, 'can@metu.edu.tr', 'CANUID'));
  a.w.eval('Sync.paint()');
  assert.equal(a.$('syMail'), null);
  assert.match(a.$('syncBox').textContent, /Şifremi unuttum/);
});

test('bekleyen davet: kişinin satırında kod ve kalan gün görünür, iptal edilince kod silinir', async () => {
  const { a, fake } = await chair();
  a.$('peopleList').querySelector('[data-pinv="p1"]').click();
  await tick(); await tick();
  const [[code]] = [...fake.col('davetler')];
  const row = a.$('peopleList').querySelector('[data-pid="p1"]');
  assert.match(row.textContent, new RegExp(code.slice(0, 4) + '-' + code.slice(4)));
  assert.match(row.textContent, /7 gün/);
  assert.equal(row.querySelector('[data-pinv]'), null, 'bekleyen kod varken yeni kod düğmesi yok');
  row.querySelector(`[data-pcancel="${code}"]`).click();
  await tick(); await tick();
  assert.equal(fake.col('davetler').has(code), false, 'kod silindi');
  assert.ok(a.$('peopleList').querySelector('[data-pinv="p1"]'), 'yeniden kod üretilebilir');
});

test('bekleyen davet: süresi dolmuş ya da kullanılmış kod gösterilmez', async () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => {
    cloud(a, f);
    f.col('davetler').set('ESKIKOD2', { pid: 'p1', role: 'board', com: '', exp: new Date(Date.now() - 1000), by: 'BASKAN', used: false });
    f.col('davetler').set('KULLAN22', { pid: 'p1', role: 'board', com: '', exp: new Date(Date.now() + 864e5), by: 'BASKAN', used: true });
  });
  signIn(a, fake); fake.emit(); await tick(); await tick(); await tick();
  const row = a.$('peopleList').querySelector('[data-pid="p1"]');
  assert.ok(row.querySelector('[data-pinv="p1"]'), 'davet düğmesi duruyor');
  assert.equal(row.querySelector('[data-pcancel]'), null);
});
