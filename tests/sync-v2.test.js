// Yeni düzen (v2): her kayıt kendi belgesinde. meta/schema.version = 2 iken çalışır.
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
  assert.equal(a.get('Sync.state().status'), 'error');
  assert.match(a.$('syncBox').textContent, /yetkin yok.*geri alındı/);
  fake.emit(); await tick();   // Firestore reddedilen yazmayı geri alıp sunucudaki hâli yollar
  assert.equal(a.get('data.tasks[0].title'), 'Afiş bas');
  assert.deepEqual(a.errors, []);
});
