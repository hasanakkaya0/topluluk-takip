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
