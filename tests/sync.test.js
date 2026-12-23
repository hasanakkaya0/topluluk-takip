// Ekip senkronu (Firebase Auth + Firestore). Gerçek Firebase yerine sahte bir katman kullanılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');

const { withSync, signIn, signInMember } = require('./fake-firebase');
// Buluta tohum veriyi koyar (başka bir cihaz yazmış gibi); ayarlar varsayılanlarla.
// Bulutta veri zaten normalize edilmiş hâlde durur (uygulama öyle yazar).
const seedCloud = (a, f, s) => {
  const n = JSON.parse(JSON.stringify(a.w.Store.normalize(JSON.parse(JSON.stringify(s)))));
  Object.keys(n).forEach(k => (k === 'config' ? f.col('meta').set('config', n.config) : n[k].forEach(r => f.putRec(k, r))));
};
const data0pid = a => a.get('data.people[0].id');
const tick = () => new Promise(r => setImmediate(r));

const seed = () => ({
  people: [{ id: 'p1', name: 'Ayşe Yılmaz', title: 'Sponsorluk' }],
  events: [{ id: 'e1', title: 'Zirve', date: iso(20), type: 'buyuk', status: 'planlama', note: '', links: [] }],
  tasks: [{ id: 't1', title: 'Afiş bas', assignee: 'p1', due: iso(2), status: 'todo', eventId: 'e1' }],
  sponsors: [], speakers: [], meetings: [], expenses: []
});

test('no config means a clear error screen, not a local app', () => {
  const a = boot(seed());
  withSync(a, false);
  assert.equal(a.$('splash'), null);
  const scr = a.w.document.querySelector('.auth-bg');
  assert.ok(scr, 'tam ekran mesaj olmalı');
  assert.match(scr.textContent, /Uygulama ayarı eksik/);
  assert.equal(a.get('Sync.state().status'), 'off');
  assert.deepEqual(a.errors, []);
});

test('Firebase dosyası inmezse "ayar eksik" değil "Bağlanılamadı" denir', () => {
  const a = boot(seed());
  withSync(a, 'offline');
  assert.equal(a.w.document.querySelector('.auth-bg'), null, 'ayar eksik ekranı çıkmaz');
  assert.match(a.$('splash').textContent, /Bağlanılamadı/);
  assert.ok(a.$('spRetry'), 'yeniden dene düğmesi var');
  assert.deepEqual(a.errors, []);
});

test('senkron: giriş yapılmadan giriş ekranı çıkar, sayfa arkada görünmez', () => {
  const a = boot(seed());
  const fake = withSync(a);
  fake.cb(null);
  const scr = a.w.document.querySelector('.auth-bg');
  assert.ok(scr, 'giriş ekranı açılmalı');
  assert.ok(scr.querySelector('#auE') && scr.querySelector('#auP'));
  assert.equal(a.$('splash'), null, 'açılış ekranı giriş ekranına bırakmalı');
  assert.equal(/Girmeden devam/.test(scr.textContent), false, '"girmeden devam" seçeneği olmamalı');
  signIn(a, fake);
  assert.equal(a.w.document.querySelector('.auth-bg'), null);
  assert.deepEqual(a.errors, []);
});

test('empty cloud: nothing is pushed', async () => {
  const a = boot(seed());
  const fake = withSync(a);
  signIn(a, fake);
  fake.emit(); // boş bulut
  await tick();
  assert.equal(fake.writes.length, 0, 'yerel veri buluta yüklenmez');
  assert.deepEqual(a.errors, []);
});

test('senkron: buluttan gelen değişiklik yerele işlenir ve ekran yenilenir', async () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => seedCloud(a, f, seed()));
  signIn(a, fake);
  fake.emit();
  await tick();
  a.show('all');
  fake.putRec('tasks', { id: 't5', title: 'Başka cihazdan gelen iş', assignees: [], due: '', status: 'todo', eventId: '' });
  fake.emit();
  await tick();
  assert.equal(a.get('data').tasks.length, 2);
  assert.equal(a.get('data').tasks[1].title, 'Başka cihazdan gelen iş');
  assert.match(a.$('list').textContent, /Başka cihazdan gelen iş/);
  assert.deepEqual(a.errors, []);
});

test('senkron: çıkış yapınca giriş ekranı geri gelir', async () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => seedCloud(a, f, seed()));
  signIn(a, fake);
  fake.emit();
  await tick();
  assert.match(a.$('syncBox').textContent, /hasan_baskan/);
  assert.equal(/topluluk-takip\.local/.test(a.$('syncBox').textContent), false, 'alan adı kullanıcıya gösterilmez');
  a.$('syncBox').querySelector('#syOut').click();
  await tick();
  assert.ok(a.w.document.querySelector('.auth-bg'));
  assert.deepEqual(a.errors, []);
});

test('giriş: kullanıcı adı yazılır, alan adını uygulama ekler', async () => {
  const a = boot(seed());
  const fake = withSync(a);
  fake.cb(null);
  const scr = a.w.document.querySelector('.auth-bg');
  assert.match(scr.textContent, /Kullanıcı adı/);
  assert.equal(scr.querySelector('#auE').type, 'text');
  scr.querySelector('#auE').value = 'hasan_baskan';
  scr.querySelector('#auP').value = 'sifre123';
  scr.querySelector('form').dispatchEvent(new a.w.Event('submit', { cancelable: true }));
  assert.deepEqual(fake.signIn, ['hasan_baskan@topluluk-takip.local', 'sifre123']);
  // gerçek e-posta yazan olursa olduğu gibi kullanılır
  scr.querySelector('#auE').value = 'biri@metu.edu.tr';
  scr.querySelector('form').dispatchEvent(new a.w.Event('submit', { cancelable: true }));
  assert.equal(fake.signIn[0], 'biri@metu.edu.tr');
  assert.deepEqual(a.errors, []);
});

test('giriş: kullanıcı adlı hesapta şifre sıfırlama e-postası gönderilmez', () => {
  const a = boot(seed());
  const fake = withSync(a);
  fake.cb(null);
  const scr = a.w.document.querySelector('.auth-bg');
  scr.querySelector('#auE').value = 'hasan_baskan';
  scr.querySelector('#auReset').click();
  assert.equal(fake.reset, undefined, 'sahte adrese posta gönderilmemeli');
  assert.match(scr.querySelector('#auErr').textContent, /yönetimden/i);
  assert.deepEqual(a.errors, []);
});

// ---------- yetki ----------
test('yetki: kurucu hesap rol belgesi ne derse desin başkandır', () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => seedCloud(a, f, seed()));
  signIn(a, fake);
  fake.roles({ BASKAN: 'member' });   // yanlış doldurulmuş rol belgesi
  fake.emit();
  assert.equal(a.get('isChair()'), true, 'kurucu kilitlenemez');
  assert.equal(a.w.document.body.classList.contains('not-chair'), false);
  a.w.eval("openEvent('e1')");
  assert.ok(a.$('evDetail').querySelector('[data-edel]'));
  assert.ok(a.$('peopleList').querySelector('[data-pdel]'));
});

test('yetki: komite üyesinde Ayarlar bölümleri ve kalıcı silmeler kapalı', () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => seedCloud(a, f, seed()));
  signInMember(a, fake);
  fake.roles({ UYE: 'member' });
  fake.emit();
  assert.equal(a.get('isChair()'), false);
  assert.equal(a.get('isBoard()'), false);
  assert.equal(a.w.document.body.classList.contains('not-chair'), true);
  assert.equal(a.w.document.body.classList.contains('not-board'), true);
  // Ekip başkana, Listeler ve Kayıt yönetim kuruluna özel; Görünüm herkeste
  assert.deepEqual([...a.w.document.querySelectorAll('#dlgSettings .set-sec.chair-only h3')].map(h => h.textContent),
    ['Ekip', 'Listeler', 'Son değişiklikler', 'Ekip gözüyle bak', 'Kayıt']);
  assert.equal(a.w.document.querySelector('#dlgSettings .set-sec:not(.chair-only) h3').textContent, 'Görünüm');
  // etkinlik silme düğmesi hiç çizilmiyor
  a.w.eval("openEvent('e1')");
  assert.equal(a.$('evDetail').querySelector('[data-edel]'), null);
  assert.equal(a.$('evDetail').querySelector('[data-earchive]'), null, 'arşivleme de başkana özel');
  assert.match(a.$('evDetail').textContent.replace(/\s+/g, ' '), /yalnızca başkan/);
  // kişi silme düğmesi de yok
  assert.equal(a.$('peopleList').querySelector('[data-pdel]'), null);
  assert.deepEqual(a.errors, []);
});

test('yetki: üye silme olayını zorlasa bile etkinlik silinmez', () => {
  const a = boot(seed());
  const fake = withSync(a);
  signInMember(a, fake);
  a.w.eval("openEvent('e1')");
  // düğme yokmuş gibi davranıp olayı elle tetikle
  const fakeBtn = a.w.document.createElement('button');
  fakeBtn.setAttribute('data-edel', 'e1');
  a.$('evDetail').appendChild(fakeBtn);
  fakeBtn.click();
  assert.equal(a.get('data').events.length, 1, 'etkinlik durmalı');
  assert.deepEqual(a.errors, []);
});

test('yetki: YK üyesi de Ayarlar ve silmeye giremez; fark komite modeliyle gelecek', () => {
  const a = boot(seed());
  const fake = withSync(a);
  signInMember(a, fake);
  fake.roles({ UYE: 'board' });
  fake.emit();
  assert.equal(a.get('isBoard()'), true);
  assert.equal(a.get('isChair()'), false);
  assert.equal(a.w.document.body.classList.contains('not-chair'), true);
  a.w.eval("openEvent('e1')");
  assert.equal(a.$('evDetail').querySelector('[data-edel]'), null, 'silme yalnızca başkanda');
  assert.equal(a.$('peopleList').querySelector('[data-prole]'), null, 'rol seçimi yalnızca başkanda');
  assert.deepEqual(a.errors, []);
});

test('yetki: rol belgesinde olmayan hesap erişemez, kodunu görür', () => {
  const a = boot(seed());
  const fake = withSync(a);
  fake.cb({ email: 'yabanci@topluluk-takip.local', uid: 'YABANCI' });
  fake.errCb({ code: 'permission-denied', message: 'Missing or insufficient permissions.' });
  const scr = a.w.document.querySelector('.noaccess-bg');
  assert.ok(scr, 'erişim yok ekranı açılmalı');
  assert.equal(scr.querySelector('#naUid').textContent, 'YABANCI');
  assert.ok(scr.querySelector('#naOut'), 'çıkış düğmesi olmalı');
  assert.deepEqual(a.errors, []);
});

test('yetki: başkan rol verince bulut rol belgesi güncellenir', async () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => seedCloud(a, f, seed()));
  signIn(a, fake);
  fake.emit();
  await tick();
  a.w.eval("data.people[0].uid = 'UYE'; data.people[0].role = 'board'; Sync.push();");
  await tick();
  // jsdom nesnesi başka bir realm'de: karşılaştırmayı metin üzerinden yap
  assert.equal(JSON.stringify(fake.docs.get('roles').byUid), JSON.stringify({ UYE: { role: 'board', pid: data0pid(a), com: '' }, BASKAN: { role: 'chair', pid: '', com: '' } }));
  assert.deepEqual(a.errors, []);
});

test('önizleme: başkan ekibin gözüyle bakar, çıkınca geri döner', () => {
  const a = boot(seed());
  const fake = withSync(a);
  signIn(a, fake);
  assert.equal(a.get('isChair()'), true);
  a.w.eval("setPreview('member')");
  assert.equal(a.get('isChair()'), false, 'görünüm komite üyesi gibi');
  assert.equal(a.w.document.body.classList.contains('not-chair'), true);
  assert.equal(a.$('roleBar').hidden, false);
  assert.match(a.$('roleBarText').textContent, /Komite gözüyle/);
  assert.equal(a.get('realRole()'), 'chair', 'gerçek rol değişmez');
  a.$('roleBarExit').click();
  assert.equal(a.get('isChair()'), true);
  assert.equal(a.$('roleBar').hidden, true);
  assert.deepEqual(a.errors, []);
});

test('önizleme: komite üyesi bunu kullanamaz', () => {
  const a = boot(seed());
  const fake = withSync(a);
  signInMember(a, fake);
  fake.roles({ UYE: 'member' });
  fake.emit();
  a.w.eval("setPreview('chair')");
  assert.equal(a.get('isChair()'), false, 'üye kendini başkan yapamaz');
  assert.equal(a.$('roleBar').hidden, true);
  a.w.eval('renderAppearance()');
  assert.match(a.w.document.querySelector('#sPreview').textContent, /Yalnızca başkan/);
  assert.deepEqual(a.errors, []);
});

// ---------- kendi şifresini değiştirme ----------
const pwFill = (a, old, yeni, tekrar) => {
  a.$('pwOld').value = old;
  a.$('pwNew').value = yeni;
  a.$('pwNew2').value = tekrar === undefined ? yeni : tekrar;
};
const pwSubmit = a => a.$('pwForm').dispatchEvent(new a.w.Event('submit', { cancelable: true }));

test('şifre: Ayarlarda düğmesi var, pencere açılır', () => {
  const a = boot(seed());
  const fake = withSync(a);
  signIn(a, fake);
  a.w.eval('Sync.paint()');
  const btn = a.w.document.querySelector('#syncBox #syPw');
  assert.ok(btn, 'Senkron bölümünde şifre düğmesi olmalı');
  btn.click();
  assert.equal(a.$('dlgPw').open, true);
  assert.deepEqual(a.errors, []);
});

test('şifre: doğru mevcut şifreyle yenisi yazılır', async () => {
  const a = boot(seed());
  const fake = withSync(a);
  signIn(a, fake);
  a.w.eval('Sync.changePass()');
  pwFill(a, 'ilkSifre123', 'yeniSifre456');
  pwSubmit(a);
  await tick(); await tick();
  assert.equal(fake.newPass, 'yeniSifre456');
  assert.equal(fake.cred.mail, 'hasan_baskan@topluluk-takip.local');
  assert.match(a.$('pwOk').textContent, /değişti/);
  assert.equal(a.$('pwErr').textContent, '');
  assert.deepEqual(a.errors, []);
});

test('şifre: mevcut şifre yanlışsa değişmez', async () => {
  const a = boot(seed());
  const fake = withSync(a);
  signIn(a, fake);
  a.w.eval('Sync.changePass()');
  pwFill(a, 'yanlisSifre', 'yeniSifre456');
  pwSubmit(a);
  await tick(); await tick();
  assert.equal(fake.newPass, undefined, 'yeni şifre yazılmamalı');
  assert.match(a.$('pwErr').textContent, /yanlış/);
  assert.equal(a.$('pwGo').disabled, false, 'tekrar denenebilmeli');
  assert.deepEqual(a.errors, []);
});

test('şifre: kısa ya da birbirini tutmayan yeni şifre sunucuya gitmez', async () => {
  const a = boot(seed());
  const fake = withSync(a);
  signIn(a, fake);
  a.w.eval('Sync.changePass()');
  pwFill(a, 'ilkSifre123', 'kisa12');
  pwSubmit(a);
  await tick();
  assert.match(a.$('pwErr').textContent, /8 karakter/);
  assert.equal(fake.cred, undefined, 'doğrulama bile denenmemeli');
  pwFill(a, 'ilkSifre123', 'yeniSifre456', 'yeniSifre457');
  pwSubmit(a);
  await tick();
  assert.match(a.$('pwErr').textContent, /aynı yaz/);
  pwFill(a, 'ilkSifre123', 'ilkSifre123');
  pwSubmit(a);
  await tick();
  assert.match(a.$('pwErr').textContent, /farklı olsun/);
  assert.equal(fake.newPass, undefined);
  assert.deepEqual(a.errors, []);
});

test('şifre: komite üyesi de kendi şifresini değiştirebilir', async () => {
  const a = boot(seed());
  const fake = withSync(a);
  signInMember(a, fake);
  fake.roles({ UYE: 'member' });
  fake.emit();
  a.w.eval('Sync.paint()');
  assert.ok(a.w.document.querySelector('#syncBox #syPw'), 'üyede de düğme olmalı');
  a.w.eval('Sync.changePass()');
  pwFill(a, 'ilkSifre123', 'uyeSifresi99');
  pwSubmit(a);
  await tick(); await tick();
  assert.equal(fake.newPass, 'uyeSifresi99');
  assert.deepEqual(a.errors, []);
});

test('dev switch: ?emu=1 on localhost talks to the local emulators', () => {
  const a = boot(seed());
  a.w.history.replaceState(null, '', '/?emu=1');
  const fake = withSync(a);
  assert.deepEqual(fake.emu, { auth: 'http://127.0.0.1:9099', firestore: ['127.0.0.1', 8080] });
});

test('dev switch: without ?emu=1 the real cloud is used', () => {
  const a = boot(seed());
  const fake = withSync(a);
  assert.equal(fake.emu, undefined);
});

// Canlıda yakalandı (eski düzen): önbellek doluyken sayfa yenilenince ekran boş kaldı. Sunucu aynı
// veriyi onaylayınca Firestore yeni bildirim göndermiyordu. Yeni düzende de korunuyor mu:
test('a reload with a warm cache still loads the data', async () => {
  const a = boot();
  const fake = withSync(a, true, f => {
    seedCloud(a, f, seed());
    f.realMeta = true;
    f.cacheFirst = true;
  });
  signIn(a, fake);
  fake.emit({ fromCache: true });
  fake.emit();
  await tick();
  assert.equal(a.get('Sync.mode()'), 'v2');
  assert.equal(a.get('data.tasks.length'), 1);
  assert.equal(a.get('data.tasks[0].title'), 'Afiş bas');
});

// Canlıda yakalandı (eski düzen): bu cihazın en son yazdığı bölüm açılışta "kendi yazdığımız"
// sayılıp yüklenmedi. Yeni düzende de: bu cihazın yazdığı kayıtlar açılışta gelir.
test('records this device wrote last still load on open', async () => {
  const a = boot();
  const fake = withSync(a, true, f => seedCloud(a, f, seed()));
  const myId = a.w.localStorage.getItem('topluluk-takip-cihaz');
  fake.putRec('people', { id: 'p1', name: 'Ayşe Yılmaz' }, myId);
  signIn(a, fake);
  fake.emit({ fromCache: true });
  fake.emit();
  await tick();
  assert.equal(a.get('data.people.length'), 1);
  assert.equal(a.get('Sync.core.status'), 'ok');
});

test('a new device with an empty cache waits for the server and writes nothing', async () => {
  const a = boot();
  const fake = withSync(a, true, f => seedCloud(a, f, seed()));
  signIn(a, fake);
  const real = new Map([...fake.cols].map(([k, m]) => [k, new Map(m)]));
  fake.cols.forEach(m => m.clear());   // yeni cihaz: önbellek boş
  fake.emit({ fromCache: true });
  real.forEach((m, k) => m.forEach((v, id) => fake.col(k).set(id, v)));
  fake.emit();
  await tick();
  assert.equal(a.get('data.tasks.length'), 1);
  assert.equal(fake.writes.length, 0, 'açılışta buluta hiçbir şey yazılmaz');
});
