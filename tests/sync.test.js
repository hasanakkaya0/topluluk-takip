// Ekip senkronu (Firebase Auth + Firestore). Gerçek Firebase yerine sahte bir katman kullanılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { boot, iso } = require('./helper');

const { withSync, userObj, signIn, signInMember } = require('./fake-firebase');
// Buluta tohum veriyi koyar (başka bir cihaz yazmış gibi); ayarlar varsayılanlarla.
// Bulutta veri zaten normalize edilmiş hâlde durur (uygulama öyle yazar).
const seedCloud = (a, f, s) => {
  const n = JSON.parse(JSON.stringify(a.w.Store.normalize(JSON.parse(JSON.stringify(s)))));
  Object.keys(n).forEach(k => f.put(k, n[k]));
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
  assert.deepEqual([...fake.docs.keys()], [], 'yerel veri buluta yüklenmez');
  assert.deepEqual(a.errors, []);
});

test('a first snapshot from the empty cache neither pushes nor counts', async () => {
  const a = boot();
  const fake = withSync(a);
  fake.roles({ BASKAN: 'chair' });
  fake.put('tasks', [{ id: 't1', title: 'Bulutta', status: 'todo' }]);
  fake.put('people', [{ id: 'p1', name: 'Ayşe' }]);
  const cloud = JSON.stringify([...fake.docs]);
  signIn(a, fake);
  fake.docs.clear();                 // yeni cihaz: önbellek boş
  fake.emit({ fromCache: true });
  a.w.eval('Sync.push()');
  await new Promise(r => setTimeout(r, 2100));
  assert.equal(fake.writes.length, 0, 'önbellekten gelen boş görüntü buluta yazılmaz');
  new Map(JSON.parse(cloud)).forEach((v, k) => fake.docs.set(k, v));
  fake.emit();                       // sunucudan gelen asıl görüntü
  await tick();
  assert.equal(a.get('data.tasks[0].title'), 'Bulutta');
  assert.equal(fake.writes.filter(w => w[1] === 'topluluk').length, 0);
});

test('a schema read from the empty cache waits for the server', async () => {
  const a = boot();
  const fake = withSync(a, true, f => { f.schema(2); f.cacheFirst = true; });
  signIn(a, fake);   // yeni cihaz: belge önce boş önbellekten gelir
  assert.equal(a.get('Sync.mode()'), '', 'önbellekte belge yokken motor seçilmez');
  fake.emit();       // sunucudan
  assert.equal(a.get('Sync.mode()'), 'v2');
});

test('senkron: buluttan gelen değişiklik yerele işlenir ve ekran yenilenir', async () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => seedCloud(a, f, seed()));
  signIn(a, fake);
  fake.emit();
  await tick();
  a.show('all');
  fake.put('tasks', [{ id: 't5', title: 'Başka cihazdan gelen iş', assignee: '', due: '', status: 'todo', eventId: '' }]);
  fake.emit();
  await tick();
  assert.equal(a.get('data').tasks.length, 1);
  assert.equal(a.get('data').tasks[0].title, 'Başka cihazdan gelen iş');
  assert.match(a.$('list').textContent, /Başka cihazdan gelen iş/);
  assert.deepEqual(a.errors, []);
});

test('senkron: başka bölüm uzaktan gelince benim bölümümdeki değişiklik ezilmez', async () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => seedCloud(a, f, seed()));
  signIn(a, fake);
  fake.emit();
  await tick();
  // ben sponsor ekliyorum (henüz gönderilmedi), aynı anda uzaktan görev geliyor
  a.w.eval("data.sponsors.push({id:'s9',company:'Benim sponsorum',statusId:'aday',deals:[]});");
  fake.put('tasks', [{ id: 't5', title: 'Uzak iş', assignee: '', due: '', status: 'todo', eventId: '' }]);
  fake.emit();
  await tick();
  assert.equal(a.get('data').sponsors.length, 1, 'yerel sponsor durmalı');
  assert.equal(a.get('data').sponsors[0].company, 'Benim sponsorum');
  assert.equal(a.get('data').tasks[0].title, 'Uzak iş');
  // bekleyen bölüm yalnızca sponsors
  assert.deepEqual(a.get('Sync.changedParts()'), ['sponsors']);
  a.w.eval('Sync.push()');
  await tick();
  assert.match(fake.docs.get('sponsors').data, /Benim sponsorum/);
  assert.deepEqual(a.get('Sync.changedParts()'), []);
  assert.deepEqual(a.errors, []);
});

test('senkron: yalnızca değişen bölüm gönderilir', async () => {
  const a = boot(seed());
  const fake = withSync(a, true, f => seedCloud(a, f, seed()));
  signIn(a, fake);
  fake.emit();
  await tick();
  const before = fake.docs.get('people');
  a.w.eval("data.tasks[0].title = 'Afiş basıldı'; Sync.push();");
  await tick();
  assert.equal(fake.docs.get('people'), before, 'değişmeyen bölüm yeniden yazılmamalı');
  assert.match(fake.docs.get('tasks').data, /Afiş basıldı/);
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
  const fake = withSync(a);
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
  const fake = withSync(a);
  signInMember(a, fake);
  fake.roles({ UYE: 'member' });
  fake.emit();
  assert.equal(a.get('isChair()'), false);
  assert.equal(a.get('isBoard()'), false);
  assert.equal(a.w.document.body.classList.contains('not-chair'), true);
  assert.equal(a.w.document.body.classList.contains('not-board'), true);
  // Ekip başkana, Listeler ve Kayıt yönetim kuruluna özel; Görünüm herkeste
  assert.deepEqual([...a.w.document.querySelectorAll('#dlgSettings .set-sec.chair-only h3')].map(h => h.textContent),
    ['Ekip', 'Listeler', 'Geçmiş', 'Yeni veri yapısı', 'Ekip gözüyle bak', 'Kayıt']);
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

// ---- gönderilmemiş yerel değişiklik + uzaktan gelen aynı bölüm: kayıt kayıt birleşir ----
// Başlangıç: bulut boş, yerel veri yüklenir; taban = buluttaki hâl.
async function synced() {
  const a = boot(seed());
  const fake = withSync(a, true, f => {
    seedCloud(a, f, seed());
    // bulutun ilk hâli geçmişte de var (onu yazan cihaz eklemişti)
    f.docs.forEach((v, k) => {
      const t = (f.clock += 1000);
      f.hist.push({ id: 'h-' + k, val: { bolum: k, data: v.data, uid: 'BASKAN', writerId: 'baska-cihaz', at: { toDate: () => new Date(t), valueOf: () => t } } });
    });
  });
  signIn(a, fake);
  fake.emit();
  await tick();
  const cloud = k => JSON.parse(fake.docs.get(k).data);
  // başka cihaz: buluttaki bölümü alır, değiştirir, yazar; sonra anlık görüntü bize ulaşır
  const remote = (k, fn) => { const v = cloud(k); fake.put(k, fn(v) || v); fake.emit(); return tick(); };
  const local = js => a.w.eval(js + '; save();');
  const ids = k => a.get('data')[k].map(x => x.id);
  return { a, fake, cloud, remote, local, ids };
}

test('merge: my unsent task survives an incoming change', async () => {
  const { a, cloud, remote, local, ids } = await synced();
  local("data.tasks.push({id:'benim',title:'Benim işim',status:'todo',assignees:[]})");
  await remote('tasks', v => { v.push({ id: 'onun', title: 'Onun işi', status: 'todo', assignees: [] }); });
  assert.deepEqual(ids('tasks').sort(), ['benim', 'onun', 't1']);
  assert.deepEqual(cloud('tasks').map(t => t.id).sort(), ['benim', 'onun', 't1'], 'birleşen hâl buluta gitmeli');
  assert.deepEqual(a.errors, []);
});

test('merge: both edit different tasks, both edits stay', async () => {
  const { a, cloud, remote, local } = await synced();
  local("data.tasks.push({id:'t2',title:'İkinci',status:'todo',assignees:[]})");
  a.w.eval('Sync.push()'); await new Promise(r => setImmediate(r));
  local("data.tasks.find(t=>t.id==='t1').title='Afiş (benim)'");
  await remote('tasks', v => { v.find(t => t.id === 't2').status = 'done'; });
  const ts = a.get('data').tasks;
  assert.equal(ts.find(t => t.id === 't1').title, 'Afiş (benim)');
  assert.equal(ts.find(t => t.id === 't2').status, 'done');
  assert.equal(cloud('tasks').find(t => t.id === 't1').title, 'Afiş (benim)');
});

test('merge: both edit the same task, mine wins', async () => {
  const { a, remote, local } = await synced();
  local("data.tasks[0].title='Benim başlığım'");
  await remote('tasks', v => { v[0].title = 'Onun başlığı'; });
  assert.equal(a.get('data').tasks[0].title, 'Benim başlığım');
});

test('merge: a task deleted elsewhere disappears unless I edited it', async () => {
  const s1 = await synced();
  s1.local("data.tasks.push({id:'yeni',title:'Yeni',status:'todo',assignees:[]})");
  await s1.remote('tasks', () => []);
  assert.deepEqual(s1.ids('tasks'), ['yeni'], 'dokunmadığım t1 silinmiş olmalı');

  const s2 = await synced();
  s2.local("data.tasks[0].title='Düzenledim'");
  await s2.remote('tasks', () => []);
  assert.deepEqual(s2.ids('tasks'), ['t1'], 'düzenlediğim kayıt kaybolmamalı');
});

test('merge: a task I deleted stays deleted unless it was edited elsewhere', async () => {
  const s1 = await synced();
  s1.local('data.tasks = []');
  await s1.remote('tasks', v => { v.push({ id: 'onun', title: 'Onun', status: 'todo', assignees: [] }); });
  assert.deepEqual(s1.ids('tasks'), ['onun']);

  const s2 = await synced();
  s2.local('data.tasks = []');
  await s2.remote('tasks', v => { v[0].status = 'done'; });
  assert.deepEqual(s2.ids('tasks'), ['t1'], 'başkasının değiştirdiği kayıt kaybolmamalı');
});

test('merge: config lists merge per key', async () => {
  const { a, remote, local } = await synced();
  local("data.config.eventTypes.push({id:'yerel',name:'Yerel tip'})");
  await remote('config', v => { v.phases.push({ id: 'uzak', name: 'Uzak evre' }); });
  const c = a.get('data').config;
  assert.ok(c.eventTypes.some(x => x.id === 'yerel'));
  assert.ok(c.phases.some(x => x.id === 'uzak'));
});

test('merge: first snapshot still lets the cloud win', async () => {
  const a = boot(seed());
  const fake = withSync(a);
  fake.put('tasks', [{ id: 'bulut', title: 'Buluttaki', status: 'todo', assignees: [] }]);
  signIn(a, fake);
  fake.emit();
  await tick();
  assert.deepEqual(a.get('data').tasks.map(t => t.id), ['bulut'], 'yereldeki eski t1 geri gelmemeli');
});

test('brake: denied push explains itself and keeps local data', async () => {
  const { a, fake, local } = await synced();
  fake.failNext = { code: 'permission-denied' };
  local('data.tasks = []');
  a.w.eval('Sync.push()');
  await tick();
  assert.equal(a.get('Sync.state().status'), 'error');
  assert.match(a.get('Sync.state().lastError'), /Geri al/);
  assert.deepEqual(a.get('data').tasks, [], 'yerel değişiklik olduğu gibi durmalı');
  assert.equal(a.$('btnUndo').hidden, false);
  assert.match(fake.docs.get('tasks').data, /Afiş bas/, 'bulut değişmemeli');
});

// ---- bulutta geçmiş ----
const passOk = async (a, fake) => {           // şifre penceresini doğru şifreyle onayla
  await tick();
  a.$('passInput').value = fake.realPass;
  a.$('passForm').dispatchEvent(new a.w.Event('submit', { cancelable: true }));
};

test('history: every push also appends a history entry per section', async () => {
  const { fake, local, a } = await synced();
  assert.deepEqual(fake.hist.map(h => h.val.bolum).sort(),
    ['config', 'events', 'expenses', 'meetings', 'people', 'speakers', 'sponsors', 'tasks']);
  local("data.tasks[0].title='Geçmişe yazıldı'");
  a.w.eval('Sync.push()'); await tick();
  const last = fake.hist[fake.hist.length - 1].val;
  assert.equal(last.bolum, 'tasks');
  assert.equal(last.uid, 'BASKAN');
  assert.match(last.data, /Geçmişe yazıldı/);
  assert.equal(fake.hist.length, 9);
});

test('history: the chair sees the latest entries newest first', async () => {
  const { fake, local, a } = await synced();
  local("data.tasks[0].title='İkinci hâl'");
  a.w.eval('Sync.push()'); await tick();
  const list = await a.w.Sync.history('tasks');
  assert.equal(list.length, 2);
  assert.ok(list[0].at > list[1].at, 'en yeni en üstte');
  assert.equal(list[0].size, fake.hist[fake.hist.length - 1].val.data.length);
  // kart: bölüm seç, göster
  const box = a.$('histBox');
  box.querySelector('[data-hpart]').value = 'tasks';
  box.querySelector('[data-hload]').click();
  await tick(); await tick();
  assert.equal(a.$('histBox').querySelectorAll('[data-hrestore]').length, 2);
  assert.match(a.$('histBox').textContent, /KB/);
});

test('history: members do not see the history card', async () => {
  const a = boot(seed());
  const fake = withSync(a);
  signInMember(a, fake);
  fake.roles({ UYE: 'member' });
  fake.emit();
  assert.ok(a.$('histBox').closest('.set-sec').classList.contains('chair-only'));
  assert.equal(a.w.document.body.classList.contains('not-chair'), true);
});

test('restore works even when it shrinks the section', async () => {
  const { fake, local, a, cloud } = await synced();
  local("for (let i = 0; i < 10; i++) data.tasks.push({id:'n'+i,title:'Yeni '+i,status:'todo',assignees:[]})");
  a.w.eval('Sync.push()'); await tick();
  const old = (await a.w.Sync.history('tasks'))[1];   // ilk, tek görevli hâl
  const done = a.w.Sync.restore(old.id);
  await passOk(a, fake);
  assert.equal(await done, true);
  assert.deepEqual(a.get('data').tasks.map(t => t.id), ['t1']);
  a.w.eval('Sync.push()'); await tick();
  assert.deepEqual(cloud('tasks').map(t => t.id), ['t1']);
  assert.equal(a.$('btnUndo').hidden, false, 'geri dönüş de geri alınabilmeli');
});

test('history: prune deletes entries older than 30 days', async () => {
  const { fake, local, a } = await synced();
  const old = Date.now() - 40 * 864e5;            // ilk 8 girdi 40 gün önce yazılmış olsun
  fake.hist.forEach(h => { h.val.at = { toDate: () => new Date(old), valueOf: () => old }; });
  fake.clock = Date.now();
  local("data.tasks[0].title='Yeni'");
  a.w.eval('Sync.push()'); await tick();
  const n = await a.w.Sync.pruneHistory(30);
  assert.equal(n, 8);
  assert.deepEqual(fake.hist.map(h => h.val.bolum), ['tasks']);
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

test('v1: the sync card says up to date right after loading', async () => {
  const a = boot();
  const fake = withSync(a, true, f => seedCloud(a, f, seed()));
  signIn(a, fake);
  fake.emit(); await tick();
  assert.equal(a.get('Sync.state().status'), 'ok');
});

// Canlıda yakalandı: önbellek doluyken sayfa yenilenince ekran boş kaldı. Önbellekteki görüntü
// atlanıyordu, sunucu aynı veriyi onaylayınca da Firestore yeni bir bildirim göndermiyordu.
test('a reload with a warm cache still loads the data', async () => {
  const a = boot();
  const fake = withSync(a, true, f => {
    seedCloud(a, f, seed());
    f.realMeta = true;
    f.cacheFirst = true;          // meta/schema önbellekte "yok" olarak duruyor
  });
  signIn(a, fake);
  fake.emit();                    // sunucu: meta/schema gerçekten yok → eski düzen başlar
  assert.equal(a.get('Sync.mode()'), 'v1');
  fake.emit({ fromCache: true }); // önbellekteki bölümler (atlanır)
  fake.emit();                    // sunucu: aynı veri, yalnız onay
  await tick();
  assert.equal(a.get('data.tasks.length'), 1);
  assert.equal(a.get('data.tasks[0].title'), 'Afiş bas');
});

test('v2: a reload with a warm cache still loads the data', async () => {
  const a = boot();
  const fake = withSync(a, true, f => {
    f.schema(2);
    f.putRec('tasks', { id: 't1', title: 'Afiş bas', status: 'todo', assignees: [], blockedBy: [] });
    f.realMeta = true;
    f.cacheFirst = true;
    f.cached = { 'meta/schema': { version: 2 } };
  });
  signIn(a, fake);
  fake.emit({ fromCache: true });
  fake.emit();
  await tick();
  assert.equal(a.get('Sync.mode()'), 'v2');
  assert.equal(a.get('data.tasks.length'), 1);
});

// Canlıda yakalandı: bu cihazın en son yazdığı bölüm (Ekip) açılışta "kendi yazdığımız" sayılıp
// yüklenmedi; ekran boştu ve ilk kayıtta boş liste buluta gidebilirdi.
test('a section this device wrote last still loads on open', async () => {
  const a = boot();
  const fake = withSync(a, true, f => seedCloud(a, f, seed()));
  const myId = a.w.localStorage.getItem('topluluk-takip-cihaz');
  fake.put('people', [{ id: 'p1', name: 'Ayşe Yılmaz' }], myId);
  signIn(a, fake);
  fake.emit({ fromCache: true });
  fake.emit();
  await tick();
  assert.equal(a.get('data.people.length'), 1);
  assert.deepEqual(a.get('Sync.changedParts()'), [], 'gönderilmeyi bekleyen bölüm olmamalı');
});
