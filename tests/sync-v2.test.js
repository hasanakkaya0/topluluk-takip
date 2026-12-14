// Senkron (v2): her kayıt kendi belgesinde.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');
const { withSync, signIn, signInMember } = require('./fake-firebase');

const tick = () => new Promise(r => setImmediate(r));
const recs = () => ({
  people: [{ id: 'p1', name: 'Ayşe Yılmaz', title: 'Sponsorluk' }],
  events: [{ id: 'e1', title: 'Zirve', date: iso(20), type: 'buyuk', status: 'planlama', note: '', links: [] }],
  tasks: [{ id: 't1', title: 'Afiş bas', assignees: ['p1'], due: iso(2), status: 'todo', eventId: 'e1', blockedBy: [] },
    { id: 't2', title: 'Salon ayarla', assignees: [], due: iso(5), status: 'todo', blockedBy: [] }]
});

// Bulutta kayıtlar var, uygulama boş açılır, giriş yapılır, ilk anlık görüntü gelir.
async function bootV2(opts = {}) {
  const a = boot();
  const fake = withSync(a, true, f => {
    f.schema(2);
    if (opts.roles) f.roles(opts.roles);
    const r = opts.recs || recs();
    Object.keys(r).forEach(col => r[col].forEach(x => f.putRec(col, x)));
    if (opts.config) f.col('meta').set('config', opts.config);
    if (opts.before) opts.before(f);
  });
  (opts.member ? signInMember : signIn)(a, fake);
  fake.emit(opts.cacheOnly ? { fromCache: true } : undefined);
  fake.autoEmit = true;
  fake.writes.length = 0;
  await tick();
  return { a, fake };
}
const writesTo = (fake, col) => fake.writes.filter(w => w[1] === col);

test('v2: records load from the cloud', async () => {
  const { a, fake } = await bootV2();
  assert.equal(a.get('Sync.mode()'), 'v2');
  assert.equal(fake.persistence, true, 'çevrimdışı önbellek açık');
  assert.deepEqual(a.get('data.tasks.map(t => t.id)'), ['t1', 't2']);
  assert.equal(a.get('data.tasks[0].title'), 'Afiş bas');
  assert.equal(a.get('data.tasks[0].updatedAt'), undefined, 'meta alanları veriye girmez');
  assert.equal(a.get('data.config.phases.length') > 0, true, 'ayar belgesi yoksa varsayılanlar');
  assert.deepEqual(a.errors, []);
});

test('v2: an edit writes only the changed field', async () => {
  const { a, fake } = await bootV2();
  a.w.eval("data.tasks[0].status = 'done'; save();");
  const w = writesTo(fake, 'tasks');
  assert.equal(w.length, 1);
  assert.equal(w[0][2], 't1');
  assert.deepEqual(Object.keys(w[0][3]).sort(), ['status', 'updatedAt', 'updatedBy', 'writerId']);
  assert.equal(fake.col('tasks').get('t1').title, 'Afiş bas', 'öteki alanlar yerinde kalır');
  assert.equal(fake.col('tasks').get('t1').status, 'done');
  assert.equal(fake.col('tasks').get('t1').updatedBy, 'BASKAN');
});

test('v2: a deleted task gets deletedAt and leaves the list', async () => {
  const { a, fake } = await bootV2();
  a.w.eval("data.tasks = data.tasks.filter(t => t.id !== 't2'); save();");
  await tick();
  assert.ok(fake.col('tasks').get('t2'), 'belge silinmez');
  assert.equal(fake.col('tasks').get('t2').deletedAt, 'TS');
  assert.deepEqual(a.get('data.tasks.map(t => t.id)'), ['t1']);
  fake.emit(); await tick();
  assert.deepEqual(a.get('data.tasks.map(t => t.id)'), ['t1'], 'silinmiş belge geri gelmez');
});

test('v2: a change from another device shows up and clears undo', async () => {
  const { a, fake } = await bootV2();
  a.w.eval("data.tasks[1].note = 'benim notum'; save();");
  await tick();
  assert.equal(a.$('btnUndo').hidden, false);
  fake.putRec('tasks', { ...recs().tasks[0], title: 'Afiş basıldı' });
  fake.emit(); await tick();
  assert.equal(a.get('data.tasks[0].title'), 'Afiş basıldı');
  assert.equal(a.get('data.tasks[1].note'), 'benim notum', 'benim değişikliğim yerinde');
  assert.equal(a.get('undoStack.length'), 0);
  assert.equal(a.$('btnUndo').hidden, true);
});

test('undo sends only the restored records', async () => {
  const { a, fake } = await bootV2();
  a.w.eval("data.tasks = data.tasks.filter(t => t.id !== 't2'); save();");
  await tick();
  fake.writes.length = 0;
  a.$('btnUndo').click();
  await tick();
  const w = writesTo(fake, 'tasks');
  assert.equal(w.length, 1);
  assert.equal(w[0][2], 't2');
  assert.equal(fake.col('tasks').get('t2').deletedAt, undefined, 'geri alınan kayıt silinmiş değil');
  assert.deepEqual(a.get('data.tasks.map(t => t.id)').sort(), ['t1', 't2']);
});

test('offline edits are queued, not dropped', async () => {
  const { a, fake } = await bootV2();
  fake.setOnline(false);
  a.w.eval("data.tasks[0].status = 'done'; save();");
  await tick();
  assert.equal(a.get('data.tasks[0].status'), 'done');
  assert.match(a.$('syncBox').textContent, /1 değişiklik bekliyor/);
  fake.setOnline(true);
  await tick();
  assert.equal(fake.col('tasks').get('t1').status, 'done');
  assert.doesNotMatch(a.$('syncBox').textContent, /bekliyor/);
  assert.match(a.$('syncBox').textContent, /Güncel/);
});

test('v2: every write appends a log entry with before and after', async () => {
  const { a, fake } = await bootV2();
  a.w.eval("data.tasks[0].status = 'done'; data.tasks = data.tasks.filter(t => t.id !== 't2'); save();");
  const logs = [...fake.col('log').values()];
  assert.equal(logs.length, 2);
  const upd = logs.find(l => l.id === 't1'), rem = logs.find(l => l.id === 't2');
  assert.deepEqual(JSON.parse(JSON.stringify(upd)), { col: 'tasks', id: 't1', kind: 'update', before: { status: 'todo' }, after: { status: 'done' },
    uid: 'BASKAN', writerId: upd.writerId, at: 'TS' });
  assert.equal(rem.kind, 'remove');
  assert.equal(rem.before.title, 'Salon ayarla');
  assert.equal(rem.after, null);
});

test('v2: config edits write meta/config', async () => {
  const { a, fake } = await bootV2();
  a.w.eval("data.config.phases.push({id:'yeni', name:'Yeni aşama'}); save();");
  const cfg = fake.col('meta').get('config');
  assert.ok(cfg && cfg.phases.some(p => p.id === 'yeni'));
  assert.equal(cfg.accounts, undefined, 'yalnız değişen liste gider');
});

test('v2: a new person updates the role map', async () => {
  const { a, fake } = await bootV2();
  a.w.eval("data.people.push({id:'p2', name:'Mert', uid:'UYE2', role:'board', committeeId:'finans'}); save();");
  assert.equal(JSON.stringify(fake.docs.get('roles').byUid.UYE2), JSON.stringify({ role: 'board', pid: 'p2', com: 'finans' }));
});

// Kurallar "bu hesap hangi kişi, hangi komitede" bilgisini rol haritasından okur (yetkiler: Faz 1B).
const team = () => Object.assign(recs(), { people: [{ id: 'p1', name: 'Ayşe Yılmaz', uid: 'UYE', role: 'member', committeeId: 'finans' },
  { id: 'p0', name: 'Hasan', uid: 'BASKAN', role: 'chair' }] });
const roleMap = fake => JSON.parse(JSON.stringify(fake.docs.get('roles').byUid));

test('v2: the chair rewrites an old-format role map on open', async () => {
  const { fake } = await bootV2({ recs: team(), roles: { UYE: 'member', BASKAN: 'chair' } });
  assert.deepEqual(roleMap(fake), {
    UYE: { role: 'member', pid: 'p1', com: 'finans' },
    BASKAN: { role: 'chair', pid: 'p0', com: '' }
  });
});

test('v2: the role map is not rewritten before the team arrives from the server', async () => {
  const { fake } = await bootV2({ recs: team(), roles: { UYE: 'member', BASKAN: 'chair' }, cacheOnly: true });
  assert.deepEqual(roleMap(fake), { UYE: 'member', BASKAN: 'chair' });
  fake.emit(); await tick();
  assert.equal(roleMap(fake).UYE.pid, 'p1');
});

test('v2: an up-to-date role map is left alone', async () => {
  const cur = { UYE: { role: 'member', pid: 'p1', com: 'finans' }, BASKAN: { role: 'chair', pid: 'p0', com: '' } };
  const { fake } = await bootV2({ recs: team(), roles: cur });
  assert.equal(fake.writes.filter(w => w[2] === 'roles').length, 0);
});

test('v2: a member never rewrites the role map', async () => {
  const { a, fake } = await bootV2({ recs: team(), roles: { UYE: 'member', BASKAN: 'chair' }, member: true });
  assert.deepEqual(roleMap(fake), { UYE: 'member', BASKAN: 'chair' });
  assert.equal(a.get('TT_ROLE'), 'member');
});

test('v2: a member reads its role from a new-format map', async () => {
  const { a } = await bootV2({ recs: team(), roles: { UYE: { role: 'board', pid: 'p1', com: 'finans' } }, member: true });
  assert.equal(a.get('TT_ROLE'), 'board');
  assert.deepEqual(a.errors, []);
});

test('v2: a member signing in sees the same records', async () => {
  const { a } = await bootV2({ member: true });
  assert.equal(a.get('data.tasks.length'), 2);
  assert.equal(a.get('TT_ROLE'), 'member');
});

test('v2: the sync card says up to date right after loading', async () => {
  const { a } = await bootV2();
  assert.equal(a.get('Sync.state().status'), 'ok');
  assert.match(a.$('syncBox').textContent, /Güncel/);
});

test('v2: an edit the rules refuse is rolled back with a clear message', async () => {
  const { a, fake } = await bootV2({ member: true });
  fake.failNext = { code: 'permission-denied' };
  a.w.eval("data.tasks[0].title = 'Yetkisiz'; save();");
  await tick();
  assert.equal(a.get('Sync.state().status'), 'ok', 'durum Hata\'da takılı kalmaz');
  assert.match(a.$('syncBox').textContent, /yetkin yok.*geri alındı/);
  fake.emit(); await tick();   // Firestore reddedilen yazmayı geri alıp sunucudaki hâli yollar
  assert.equal(a.get('data.tasks[0].title'), 'Afiş bas');
  assert.deepEqual(a.errors, []);
});

/* ---------------- çöp kutusu, temizlik, son değişiklikler (Faz 1C) ---------------- */
const DAY = 864e5;
const ago = days => ({ toMillis: () => Date.now() - days * DAY });
const settle = async () => { for (let i = 0; i < 20; i++) await tick(); };
const E = a => a.w.eval('Sync.engine()');
const withTrash = () => Object.assign(recs(), {
  sponsors: [{ id: 's1', company: 'Acme', deletedAt: ago(3) }, { id: 's2', company: 'Beta' }]
});

test('trash: a deleted record waits in the trash with who deleted it, out of the lists', async () => {
  const { a } = await bootV2({ recs: withTrash(), member: true });
  assert.deepEqual(a.get("data.sponsors.map(s => s.id)"), ['s2']);
  const t = E(a).trash();
  assert.equal(t.length, 1);
  assert.equal(t[0].col, 'sponsors'); assert.equal(t[0].id, 's1'); assert.equal(t[0].by, 'BASKA');
  assert.equal(t[0].rec.company, 'Acme');
  assert.ok(Math.abs(t[0].at - (Date.now() - 3 * DAY)) < 5000);
});

test('trash: restoring brings the record back without deletedAt', async () => {
  const { a, fake } = await bootV2({ recs: withTrash(), member: true });
  E(a).restore('sponsors', 's1');
  await settle();
  assert.deepEqual(a.get("data.sponsors.map(s => s.id).sort()"), ['s1', 's2']);
  assert.equal(fake.col('sponsors').get('s1').deletedAt, undefined);
  assert.equal(E(a).trash().length, 0);
  assert.ok([...fake.col('log').values()].some(l => l.id === 's1' && l.kind === 'restore'), 'günlükte "geri getirdi"');
});

test('trash: purging deletes the record and its log entries, nothing else', async () => {
  const { a, fake } = await bootV2({ recs: withTrash() });
  fake.col('log').set('l1', { col: 'sponsors', id: 's1', at: ago(3) });
  fake.col('log').set('l2', { col: 'sponsors', id: 's2', at: ago(3) });
  await E(a).purge(E(a).trash());
  await settle();
  assert.equal(fake.col('sponsors').has('s1'), false);
  assert.equal(fake.col('sponsors').has('s2'), true);
  assert.deepEqual([...fake.col('log').keys()].filter(k => k.startsWith('l')), ['l2']);
});

test('clean-up: on the chair\'s open, trash and log older than 30 days go, newer stay', async () => {
  const r = recs();
  r.sponsors = [{ id: 'old', company: 'Eski', deletedAt: ago(31) }, { id: 'new', company: 'Yeni', deletedAt: ago(5) }];
  const b = await bootV2({ recs: r, before: f => {
    f.col('log').set('l-old', { col: 'tasks', id: 't1', at: ago(40) });
    f.col('log').set('l-new', { col: 'tasks', id: 't1', at: ago(2) });
    f.col('log').set('l-gone', { col: 'sponsors', id: 'old', at: ago(10) });
  } });
  await settle();
  assert.equal(b.fake.col('sponsors').has('old'), false);
  assert.equal(b.fake.col('sponsors').has('new'), true);
  assert.deepEqual([...b.fake.col('log').keys()].filter(k => k.startsWith('l-')), ['l-new']);
});

test('clean-up: runs by itself for the chair once the team arrives, never for a member', async () => {
  const r = recs();
  r.sponsors = [{ id: 'old', company: 'Eski', deletedAt: ago(31) }];
  const m = await bootV2({ recs: r, member: true });
  await settle();
  assert.equal(m.fake.col('sponsors').has('old'), true, 'üye silmez');
  const c = await bootV2({ recs: r });
  await settle();
  assert.equal(c.fake.col('sponsors').has('old'), false, 'başkan açınca silinir');
});

test('clean-up: the chair deletes the old section documents and their history once, keeps roles', async () => {
  const b = await bootV2({ roles: { BASKAN: 'chair' } });
  b.fake.put('tasks', []); b.fake.put('events', []);
  b.fake.col('gecmis').set('h1', { bolum: 'tasks' });
  b.a.w.eval('Sync.engine().autoClean()');
  await settle();
  assert.deepEqual([...b.fake.docs.keys()], ['roles']);
  assert.equal(b.fake.col('gecmis').size, 0);
});

test('recent changes: the chair reads the newest log entries first', async () => {
  const { a, fake } = await bootV2();
  fake.col('log').set('a', { col: 'tasks', id: 't1', kind: 'update', at: ago(3) });
  fake.col('log').set('b', { col: 'tasks', id: 't2', kind: 'update', at: ago(1) });
  fake.col('log').set('c', { col: 'tasks', id: 't1', kind: 'update', at: ago(2) });
  const list = await E(a).recent(2);
  assert.deepEqual(list.map(x => x.id), ['t2', 't1']);
  assert.equal(typeof list[0].at, 'number');
});

/* ---------------- Ayarlar: çöp kutusu ve son değişiklikler ekranı ---------------- */
const trashRecs = () => Object.assign(recs(), {
  sponsors: [{ id: 's1', company: 'Acme', deletedAt: ago(3) }],
  tasks: recs().tasks.concat([{ id: 't9', title: 'Silinen görev', assignees: [], due: iso(1), status: 'todo', deletedAt: ago(29) }])
});
const openSettings = a => { a.$('btnSettings').click(); };

test('trash screen: a member sees the trash and restores what they may delete, nothing permanent', async () => {
  const { a } = await bootV2({ recs: trashRecs(), member: true });
  openSettings(a);
  const box = a.$('trashBox');
  assert.match(box.textContent, /Acme/);
  assert.match(box.textContent, /Silinen görev/);
  assert.match(box.textContent, /1 gün/, 'kalıcı silinmesine kalan gün');
  assert.ok(box.querySelector('[data-trash-restore="sponsors/s1"]'), 'sponsoru geri getirir');
  assert.equal(box.querySelector('[data-trash-restore="tasks/t9"]'), null, 'görevi getiremez');
  assert.equal(box.querySelector('[data-trash-purge], #trashAll'), null, 'kalıcı silme yok');
  box.querySelector('[data-trash-restore="sponsors/s1"]').click();
  await settle();
  assert.deepEqual(a.get('data.sponsors.map(s => s.id)'), ['s1']);
  assert.doesNotMatch(a.$('trashBox').textContent, /Acme/);
});

test('trash screen: the chair empties the whole trash only after typing the password', async () => {
  const { a, fake } = await bootV2({ recs: trashRecs() });
  openSettings(a);
  assert.ok(a.$('trashBox').querySelector('[data-trash-restore="tasks/t9"]'), 'başkan görevi getirir');
  a.$('trashAll').click();
  assert.ok(a.$('dlgPass').hasAttribute('open'), 'şifre sorulur');
  a.$('passInput').value = 'yanlis';
  a.$('passForm').dispatchEvent(new a.w.Event('submit', { cancelable: true }));
  await settle();
  assert.equal(fake.col('sponsors').has('s1'), true, 'yanlış şifrede silinmez');
  a.$('passInput').value = fake.realPass;
  a.$('passForm').dispatchEvent(new a.w.Event('submit', { cancelable: true }));
  await settle();
  assert.equal(fake.col('sponsors').has('s1'), false);
  assert.equal(fake.col('tasks').has('t9'), false);
  assert.match(a.$('trashBox').textContent, /boş/);
});

test('recent changes screen: chair only, loads on demand, says who changed what', async () => {
  const m = await bootV2({ member: true });
  openSettings(m.a);
  assert.ok(m.a.$('recentBox').closest('.chair-only'), 'üyede gizli bölüm');
  const { a, fake } = await bootV2({ recs: Object.assign(recs(), { people: [{ id: 'p1', name: 'Ayşe Yılmaz', uid: 'UYE' }] }) });
  fake.col('log').set('x', { col: 'tasks', id: 't1', kind: 'update', before: { status: 'todo' }, after: { status: 'done' }, uid: 'UYE', at: ago(0) });
  openSettings(a);
  assert.doesNotMatch(a.$('recentBox').textContent, /Afiş bas/, 'açınca okunmaz');
  a.$('recentLoad').click();
  await settle();
  const t = a.$('recentBox').textContent;
  assert.match(t, /Ayşe Yılmaz/);
  assert.match(t, /Afiş bas/);
  assert.match(t, /durum/);
  assert.match(t, /todo.*done|Yapılacak.*Bitti/);
  assert.deepEqual(a.errors, []);
});
