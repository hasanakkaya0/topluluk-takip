// Firestore güvenlik kuralları, emülatörde. Çalıştırma: npm run test:rules (Java 11+ gerekir).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');

const RULES = fs.readFileSync(path.join(__dirname, '..', 'firebase', 'firestore.rules'), 'utf8');
const ROOT = /function root\(\)\s*\{\s*return\s*'([^']+)'/.exec(RULES)[1];
let env;

const part = (text, writerId = 'cihaz') => ({ data: text, writerId, updatedAt: 1 });
const db = uid => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();
const doc = (uid, p) => db(uid).doc(p);
// Kuralları atlayarak kurulum
const seed = (p, val) => env.withSecurityRulesDisabled(c => c.firestore().doc(p).set(val));

test.before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-topluluk', firestore: { rules: RULES } });
});
test.after(() => env.cleanup());
test.beforeEach(async () => {
  await env.clearFirestore();
  await seed('topluluk/roles', { byUid: { CHAIR: 'chair', BOARD: 'board', MEMBER: 'member' } });
  await seed('topluluk/tasks', part('[]'));
});

test('okuma: girişsiz ve rolsüz hesap okuyamaz, üye okur', async () => {
  await assertFails(doc(null, 'topluluk/tasks').get());
  await assertFails(doc('YABANCI', 'topluluk/tasks').get());
  await assertSucceeds(doc('MEMBER', 'topluluk/tasks').get());
});

test('yazma: üye görevlere yazar; ekip ve ayarlara yalnız başkan', async () => {
  await assertSucceeds(doc('MEMBER', 'topluluk/tasks').set(part('[{"id":"t1"}]')));
  await assertFails(doc('MEMBER', 'topluluk/people').set(part('[]')));
  await assertFails(doc('MEMBER', 'topluluk/config').set(part('{}')));
  await assertFails(doc('BOARD', 'topluluk/people').set(part('[]')));
  await assertSucceeds(doc('CHAIR', 'topluluk/people').set(part('[]')));
});

test('kök hesap: rol belgesi yokken bile başkandır', async () => {
  await env.withSecurityRulesDisabled(c => c.firestore().doc('topluluk/roles').delete());
  await assertSucceeds(doc(ROOT, 'topluluk/people').set(part('[]')));
});

test('silme: yalnız başkan', async () => {
  await assertFails(doc('MEMBER', 'topluluk/tasks').delete());
  await assertSucceeds(doc('CHAIR', 'topluluk/tasks').delete());
});

test('rol belgesi: üye değiştiremez, başkan değiştirir', async () => {
  await assertFails(doc('MEMBER', 'topluluk/roles').set({ byUid: { MEMBER: 'chair' } }));
  await assertSucceeds(doc('CHAIR', 'topluluk/roles').set({ byUid: { MEMBER: 'board' } }));
});

test('role entries: both the old text and the new {role, pid, com} form work', async () => {
  await seed('topluluk/roles', { byUid: { CHAIR: { role: 'chair', pid: 'pc', com: '' }, MEMBER: 'member',
    BOARD: { role: 'board', pid: 'pb', com: 'finans' } } });
  await assertSucceeds(doc('CHAIR', 'topluluk/people').set(part('[]')));
  await assertSucceeds(doc('MEMBER', 'topluluk/tasks').get());
  await assertSucceeds(doc('BOARD', 'topluluk/tasks').get());
  await assertFails(doc('BOARD', 'topluluk/people').set(part('[]')));
  await assertSucceeds(doc('CHAIR', 'topluluk/roles').set({ byUid: { MEMBER: { role: 'member', pid: 'pm', com: '' } } }));
});

test('biçim: fazladan alan, bilinmeyen bölüm ve başka koleksiyon reddedilir', async () => {
  await assertFails(doc('MEMBER', 'topluluk/tasks').set({ ...part('[]'), x: 1 }));
  await assertFails(doc('MEMBER', 'topluluk/foo').set(part('[]')));
  await assertFails(doc('CHAIR', 'baska/belge').set({ a: 1 }));
});

// ---- toplu küçültme freni ----
const big = n => JSON.stringify([{ id: 'x', title: 'a'.repeat(n - 30) }]);

test('fren: üye büyük bir bölümü boşaltamaz, başkan boşaltır', async () => {
  await seed('topluluk/tasks', part(big(6000)));
  await assertFails(doc('MEMBER', 'topluluk/tasks').set(part('[]')));
  await assertFails(doc('BOARD', 'topluluk/tasks').set(part('[]')));
  await assertSucceeds(doc('CHAIR', 'topluluk/tasks').set(part('[]')));
});

test('fren: yarıya kadar küçültme serbest', async () => {
  await seed('topluluk/tasks', part(big(6000)));
  await assertSucceeds(doc('MEMBER', 'topluluk/tasks').set(part(big(4000))));
});

test('fren: small sections are not braked', async () => {
  await seed('topluluk/tasks', part(big(1000)));
  await assertSucceeds(doc('MEMBER', 'topluluk/tasks').set(part('[]')));
});

// ---- bulutta geçmiş: herkes kendi adına ekler, yalnız başkan okur ve siler ----
const entry = (uid, extra = {}) => ({ bolum: 'tasks', data: '[]', uid, writerId: 'cihaz', at: 1, ...extra });

test('geçmiş: üye kendi adına ekler, başkası adına ekleyemez', async () => {
  await assertSucceeds(doc('MEMBER', 'gecmis/g1').set(entry('MEMBER')));
  await assertFails(doc('MEMBER', 'gecmis/g2').set(entry('CHAIR')));
  await assertFails(doc(null, 'gecmis/g3').set(entry('')));
  await assertFails(doc('MEMBER', 'gecmis/g4').set(entry('MEMBER', { bolum: 'roles' })));
  await assertFails(doc('MEMBER', 'gecmis/g5').set(entry('MEMBER', { x: 1 })));
});

test('geçmiş: üye okuyamaz ve silemez, başkan okur ve siler; kimse değiştiremez', async () => {
  await seed('gecmis/g1', entry('MEMBER'));
  await assertFails(doc('MEMBER', 'gecmis/g1').get());
  await assertFails(doc('MEMBER', 'gecmis/g1').delete());
  await assertFails(doc('CHAIR', 'gecmis/g1').update({ data: '[1]' }));
  await assertSucceeds(doc('CHAIR', 'gecmis/g1').get());
  await assertSucceeds(doc('CHAIR', 'gecmis/g1').delete());
});

// ---- yeni düzen: kayıt başına belge ----
const compat = require('firebase/compat/app').default;
require('firebase/compat/firestore');
const serverTimestamp = () => compat.firestore.FieldValue.serverTimestamp();
const deleteField = () => compat.firestore.FieldValue.delete();
const migrated = () => seed('meta/schema', { version: 2 });
const rec = (uid, id, extra = {}) => ({ id, title: 'İş', updatedAt: serverTimestamp(), updatedBy: uid, writerId: 'cihaz', ...extra });
const logOf = (uid, extra = {}) => ({ col: 'tasks', id: 't1', kind: 'update', before: { a: 1 }, after: { a: 2 }, uid, writerId: 'cihaz', at: serverTimestamp(), ...extra });

test('old sections are read-only after migration', async () => {
  await migrated();
  await assertFails(doc('MEMBER', 'topluluk/tasks').set(part('[{"id":"t1"}]')));
  await assertFails(doc('CHAIR', 'topluluk/tasks').set(part('[]')));
  await assertSucceeds(doc('MEMBER', 'topluluk/tasks').get());
  await assertSucceeds(doc('CHAIR', 'topluluk/roles').set({ byUid: { MEMBER: 'board' } }), 'rol haritası yazılmaya devam eder');
});

test('before migration only the chair writes records', async () => {
  await assertFails(doc('MEMBER', 'tasks/t1').set(rec('MEMBER', 't1')));
  await assertSucceeds(doc('CHAIR', 'tasks/t1').set(rec('CHAIR', 't1')));
});

test('records: members read and write after migration; outsiders cannot', async () => {
  await migrated();
  await assertSucceeds(doc('MEMBER', 'tasks/t1').set(rec('MEMBER', 't1')));
  await assertSucceeds(doc('MEMBER', 'tasks/t1').get());
  await assertFails(doc('YABANCI', 'tasks/t1').get());
  await assertFails(doc('YABANCI', 'tasks/t2').set(rec('YABANCI', 't2')));
  await assertFails(doc('MEMBER', 'roles2/x').set(rec('MEMBER', 'x')), 'bilinmeyen koleksiyon');
});

test('records: the write must carry its own uid, server time and matching id', async () => {
  await migrated();
  await assertFails(doc('MEMBER', 'tasks/t1').set(rec('CHAIR', 't1')));
  await assertFails(doc('MEMBER', 'tasks/t1').set(rec('MEMBER', 't1', { updatedAt: 5 })));
  await assertFails(doc('MEMBER', 'tasks/t1').set(rec('MEMBER', 'baska')));
  await assertFails(doc('MEMBER', 'tasks/t1').set(rec('MEMBER', 't1', { writerId: 'x'.repeat(200) })));
});

test('records: only the chair writes the team list', async () => {
  await migrated();
  await assertFails(doc('MEMBER', 'people/p1').set(rec('MEMBER', 'p1')));
  await assertFails(doc('BOARD', 'people/p1').set(rec('BOARD', 'p1')));
  await assertSucceeds(doc('CHAIR', 'people/p1').set(rec('CHAIR', 'p1')));
});

// ---- yetkiler (Faz 1B) ----
// Haritanın yeni biçimi: kişi (pid) ve komite (com). PM komite üyesi (Finans), PB YK (Sponsorluk), PF YK (Finans).
const team = () => seed('topluluk/roles', { byUid: {
  CHAIR: { role: 'chair', pid: 'pc', com: '' }, MEMBER: { role: 'member', pid: 'pm', com: 'finans' },
  BOARD: { role: 'board', pid: 'pb', com: 'sponsorluk' }, FIN: { role: 'board', pid: 'pf', com: 'finans' },
  OTHER: { role: 'member', pid: 'po', com: '' } } });
const putTask = (id, extra) => seed(`tasks/${id}`, { id, title: 'İş', assignees: [], due: '2027-01-10', status: 'todo',
  updatedBy: 'CHAIR', writerId: 'c', updatedAt: 1, ...extra });
const edit = (uid, path, fields) => doc(uid, path).set({ ...fields, updatedAt: serverTimestamp(), updatedBy: uid, writerId: 'cihaz' }, { merge: true });
async function perms() { await migrated(); await team(); }

test('tasks: assignees and the opener edit; others only read', async () => {
  await perms();
  await putTask('t1', { assignees: ['pm'], createdBy: 'pc' });
  await putTask('t2', { assignees: ['pb'], createdBy: 'pm' });
  await assertSucceeds(edit('MEMBER', 'tasks/t1', { status: 'done' }), 'sorumlu');
  await assertSucceeds(edit('MEMBER', 'tasks/t2', { status: 'done' }), 'açan');
  await assertFails(edit('OTHER', 'tasks/t1', { status: 'done' }), 'yabancı');
  await assertFails(edit('FIN', 'tasks/t1', { status: 'done' }), 'başkasının görevi, YK da olsa');
  await assertSucceeds(doc('OTHER', 'tasks/t1').get());
  await assertSucceeds(edit('CHAIR', 'tasks/t1', { title: 'Başkan' }));
});

test('tasks: unassigned ones are open to board members only', async () => {
  await perms();
  await putTask('t1', { createdBy: 'pc' });
  await assertFails(edit('MEMBER', 'tasks/t1', { assignees: ['pm'] }), 'komite kendini de ekleyemez');
  await assertSucceeds(edit('BOARD', 'tasks/t1', { assignees: ['pm'] }));
});

test('tasks: board members add people, members do not, only the chair removes', async () => {
  await perms();
  await putTask('t1', { assignees: ['pm', 'pb'], createdBy: 'pc' });
  await assertFails(edit('MEMBER', 'tasks/t1', { assignees: ['pm', 'pb', 'po'] }));
  await assertSucceeds(edit('BOARD', 'tasks/t1', { assignees: ['pm', 'pb', 'po'] }));
  await assertFails(edit('BOARD', 'tasks/t1', { assignees: ['pb', 'po'] }), 'çıkarmak başkanın');
  await assertFails(edit('MEMBER', 'tasks/t1', { assignees: ['pm'] }));
  await assertSucceeds(edit('CHAIR', 'tasks/t1', { assignees: ['pb'] }));
});

test('tasks: only the chair deletes or restores', async () => {
  await perms();
  await putTask('t1', { assignees: ['pm'], createdBy: 'pm' });
  await assertFails(edit('MEMBER', 'tasks/t1', { deletedAt: serverTimestamp() }));
  await assertSucceeds(edit('CHAIR', 'tasks/t1', { deletedAt: serverTimestamp() }));
  await assertFails(edit('MEMBER', 'tasks/t1', { deletedAt: deleteField() }));
});

test('tasks: a locked date is requested, not changed', async () => {
  await perms();
  await putTask('t1', { assignees: ['pm'], createdBy: 'pc' });
  await putTask('t2', { assignees: ['pm'] });   // açanı bilinmeyen eski görev
  for (const id of ['t1', 't2']) {
    await assertFails(edit('MEMBER', `tasks/${id}`, { due: '2027-02-01', dueWas: { date: '2027-01-10', by: 'pm', at: '2026-12-14' } }), id);
    await assertSucceeds(edit('MEMBER', `tasks/${id}`, { dateRequest: { date: '2027-02-01', reason: 'x', by: 'pm', at: '2026-12-14' } }), id);
  }
  await assertSucceeds(edit('CHAIR', 'tasks/t1', { due: '2027-02-01', dateRequest: deleteField() }));
});

test('tasks: the opener moves the date only with the notice for the chair', async () => {
  await perms();
  await putTask('t1', { assignees: ['pb'], createdBy: 'pm' });
  await assertFails(edit('MEMBER', 'tasks/t1', { due: '2027-02-01' }), 'bildirimsiz');
  await assertSucceeds(edit('MEMBER', 'tasks/t1', { due: '2027-02-01', dueWas: { date: '2027-01-10', by: 'pm', at: '2026-12-14' } }));
  await assertFails(edit('MEMBER', 'tasks/t1', { dueWas: deleteField() }), 'bildirimi yalnız başkan kapatır');
  await assertSucceeds(edit('CHAIR', 'tasks/t1', { dueWas: deleteField() }));
});

test('tasks: the opener is recorded honestly and never changes', async () => {
  await perms();
  const mk = (uid, id, extra) => doc(uid, `tasks/${id}`).set(rec(uid, id, { assignees: [], ...extra }));
  await assertSucceeds(mk('MEMBER', 'n1', { createdBy: 'pm' }));
  await assertFails(mk('MEMBER', 'n2', { createdBy: 'pc' }), 'başkası adına');
  await assertSucceeds(mk('MEMBER', 'n3', {}), 'eski sürüm açanı yazmaz');
  await assertFails(mk('MEMBER', 'n4', { deletedAt: serverTimestamp() }));
  await assertFails(edit('MEMBER', 'tasks/n1', { createdBy: 'po' }));
  await assertFails(edit('CHAIR', 'tasks/n1', { createdBy: 'po' }), 'başkan da değiştiremez');
});

test('expenses: anyone adds; only the chair and finance board change or delete', async () => {
  await perms();
  const mk = (uid, id) => doc(uid, `expenses/${id}`).set(rec(uid, id, { qty: 1, unit: 100, vat: 20 }));
  await assertSucceeds(mk('OTHER', 'x1'));
  await assertFails(edit('MEMBER', 'expenses/x1', { unit: 50 }), 'Finans komite üyesi');
  await assertFails(edit('BOARD', 'expenses/x1', { unit: 50 }), 'başka komitenin YK’sı');
  await assertFails(edit('OTHER', 'expenses/x1', { title: 'Düzeltme' }), 'ekleyen de değiştiremez');
  await assertSucceeds(edit('FIN', 'expenses/x1', { unit: 50 }));
  await assertFails(edit('MEMBER', 'expenses/x1', { deletedAt: serverTimestamp() }));
  await assertSucceeds(edit('FIN', 'expenses/x1', { deletedAt: serverTimestamp() }));
  await assertSucceeds(edit('CHAIR', 'expenses/x1', { deletedAt: deleteField() }));
});

test('other records stay open to every member', async () => {
  await perms();
  await seed('sponsors/s1', { id: 's1', company: 'Acme', updatedBy: 'CHAIR', writerId: 'c', updatedAt: 1 });
  await assertSucceeds(edit('OTHER', 'sponsors/s1', { company: 'Acme A.Ş.' }));
  await assertSucceeds(edit('OTHER', 'sponsors/s1', { deletedAt: serverTimestamp() }));
});

test('a member cannot delete an event', async () => {
  await migrated();
  await seed('events/e1', { id: 'e1', title: 'Zirve', updatedBy: 'CHAIR', writerId: 'c', updatedAt: 1 });
  const del = uid => ({ deletedAt: serverTimestamp(), updatedAt: serverTimestamp(), updatedBy: uid, writerId: 'cihaz' });
  await assertFails(doc('MEMBER', 'events/e1').set(del('MEMBER'), { merge: true }));
  await assertFails(doc('BOARD', 'events/e1').set(del('BOARD'), { merge: true }));
  await assertSucceeds(doc('MEMBER', 'events/e1').set({ title: 'Zirve 2', updatedAt: serverTimestamp(), updatedBy: 'MEMBER', writerId: 'cihaz' }, { merge: true }));
  await assertSucceeds(doc('CHAIR', 'events/e1').set(del('CHAIR'), { merge: true }));
  await assertFails(doc('MEMBER', 'events/e1').set({ deletedAt: deleteField(), updatedAt: serverTimestamp(), updatedBy: 'MEMBER', writerId: 'cihaz' }, { merge: true }), 'geri getirmek de başkanın');
});

test('records: permanent delete is the chair\'s', async () => {
  await migrated();
  await seed('tasks/t1', { id: 't1' });
  await assertFails(doc('MEMBER', 'tasks/t1').delete());
  await assertSucceeds(doc('CHAIR', 'tasks/t1').delete());
});

test('meta: members read config and schema, only the chair writes them', async () => {
  await migrated();
  await assertSucceeds(doc('MEMBER', 'meta/schema').get());
  await assertSucceeds(doc('MEMBER', 'meta/config').get());
  await assertFails(doc('YABANCI', 'meta/schema').get());
  await assertFails(doc('MEMBER', 'meta/config').set({ phases: [] }));
  await assertFails(doc('MEMBER', 'meta/schema').set({ version: 1 }));
  await assertSucceeds(doc('CHAIR', 'meta/config').set({ phases: [] }));
  await assertSucceeds(doc('CHAIR', 'meta/schema').set({ version: 2 }));
});

test('log entries are add-only', async () => {
  await assertSucceeds(doc('MEMBER', 'log/l1').set(logOf('MEMBER')));
  await assertFails(doc('MEMBER', 'log/l2').set(logOf('CHAIR')));
  await assertFails(doc('MEMBER', 'log/l3').set(logOf('MEMBER', { x: 1 })));
  await assertFails(doc('MEMBER', 'log/l4').set(logOf('MEMBER', { at: 5 })));
  await assertFails(doc('MEMBER', 'log/l1').get());
  await assertFails(doc('MEMBER', 'log/l1').update({ uid: 'MEMBER', after: null }));
  await assertFails(doc('CHAIR', 'log/l1').update({ after: null }));
  await assertSucceeds(doc('CHAIR', 'log/l1').get());
  await assertFails(doc('MEMBER', 'log/l1').delete());
  await assertSucceeds(doc('CHAIR', 'log/l1').delete());
});

test('a full batch of records with their log entries passes the rules', async () => {
  await migrated();
  const f = db('MEMBER'), b = f.batch();
  for (let i = 0; i < 200; i++) {
    b.set(f.doc(`tasks/n${i}`), rec('MEMBER', `n${i}`));
    b.set(f.collection('log').doc(), logOf('MEMBER', { id: `n${i}`, kind: 'create', before: null, after: { id: `n${i}` } }));
  }
  await assertSucceeds(b.commit());
});
