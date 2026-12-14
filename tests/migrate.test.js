// Göç: eski düzendeki bölüm belgelerinden (topluluk/*) kayıt başına belgelere.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');
const { withSync, signIn, signInMember } = require('./fake-firebase');

const tick = () => new Promise(r => setImmediate(r));
const seed = () => ({
  people: [{ id: 'p1', name: 'Ayşe Yılmaz', uid: 'UYE', role: 'member' }],
  events: [{ id: 'e1', title: 'Zirve', date: iso(20), type: 'buyuk', status: 'planlama', note: '', links: [] }],
  tasks: [{ id: 't1', title: 'Afiş bas', assignees: ['p1'], due: iso(2), status: 'todo', eventId: 'e1', blockedBy: [] },
    { id: 't2', title: 'Salon', assignees: [], status: 'todo', blockedBy: [] }],
  sponsors: [{ id: 's1', company: 'Acme', deals: [] }], speakers: [], meetings: [], expenses: []
});

// Eski düzende açık bir istemci; bulutta bölüm belgeleri var.
async function bootV1(member) {
  const a = boot();
  const fake = withSync(a, true, f => {
    const s = seed();
    Object.keys(s).forEach(k => f.put(k, s[k]));
    f.put('config', {});
  });
  a.w.URL.createObjectURL = () => 'blob:yedek';
  fake.downloads = [];
  a.w.HTMLAnchorElement.prototype.click = function () { fake.downloads.push(this.download); };
  (member ? signInMember : signIn)(a, fake);
  fake.emit(); await tick();
  return { a, fake };
}
const passOk = async (a, fake) => {
  await tick();
  a.$('passInput').value = fake.realPass;
  a.$('passForm').dispatchEvent(new a.w.Event('submit', { cancelable: true }));
};
async function migrate(a, fake) {
  const done = a.w.Sync.migrate();
  await passOk(a, fake);
  return done;
}

test('migration copies every record and flips the schema', async () => {
  const { a, fake } = await bootV1();
  assert.equal(a.get('Sync.mode()'), 'v1');
  const r = await migrate(a, fake);
  assert.equal(r.ok, true);
  assert.deepEqual([...fake.col('tasks').keys()].sort(), ['t1', 't2']);
  assert.equal(fake.col('tasks').get('t1').title, 'Afiş bas');
  assert.equal(fake.col('tasks').get('t1').updatedBy, 'BASKAN');
  assert.equal(fake.col('sponsors').get('s1').company, 'Acme');
  assert.equal(fake.col('people').get('p1').name, 'Ayşe Yılmaz');
  assert.ok(fake.col('meta').get('config').phases.length > 0);
  assert.equal(fake.col('meta').get('schema').version, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(r.counts.tasks)), [2, 2]);
});

test('migration does not flip the schema when counts differ', async () => {
  const { a, fake } = await bootV1();
  fake.loseNext = 'tasks';
  const r = await migrate(a, fake);
  assert.equal(r.ok, false);
  assert.equal(fake.col('meta').get('schema'), undefined);
  assert.match(a.$('migrateBox').textContent, /Görevler: 2 kayıt vardı, 1 taşındı/);
  assert.equal(a.get('Sync.mode()'), 'v1', 'eski düzen çalışmaya devam eder');
});

test('migration stops if someone changed the data meanwhile', async () => {
  const { a, fake } = await bootV1();
  let once = false;
  const db = a.w.firebase.firestore(), orig = db.collection;
  db.collection = name => {
    const c = orig.call(db, name);
    if (name === 'tasks' && !once) {
      const g = c.get;
      c.get = () => { once = true; fake.put('tasks', [{ id: 't1', title: 'Biri değiştirdi', status: 'todo' }]); return g(); };
    }
    return c;
  };
  const r = await migrate(a, fake);
  assert.equal(r.ok, false);
  assert.equal(fake.col('meta').get('schema'), undefined);
  assert.match(a.$('migrateBox').textContent, /değiştirdi/);
});

test('only the chair can migrate', async () => {
  const { a, fake } = await bootV1(true);
  const r = await a.w.Sync.migrate();
  assert.equal(r.ok, false);
  assert.equal(fake.col('tasks').size, 0);
  assert.equal(fake.col('meta').get('schema'), undefined);
});

test('schema flip reloads every open client', async () => {
  const { a, fake } = await bootV1(true);
  fake.schema(2);
  fake.emit(); await tick();
  assert.match(a.w.document.body.textContent, /Veri yeni yapıya taşındı/);
  assert.equal(a.get('Sync.mode()'), '', 'eski motor durur, artık yazmaz');
});

test('a backup file is downloaded before migrating', async () => {
  const { a, fake } = await bootV1();
  await migrate(a, fake);
  assert.equal(fake.downloads.length, 1);
  assert.match(fake.downloads[0], /^topluluk-takip-.*\.json$/);
});

test('the migration card shows only for the chair on the old layout', async () => {
  const { a } = await bootV1();
  assert.equal(a.$('migrateSec').hidden, false);
  assert.ok(a.$('migrateBox').querySelector('#btnMigrate'));
});
