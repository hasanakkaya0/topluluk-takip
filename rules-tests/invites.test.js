// Davet kodları: başkan üretir; yeni hesap kodla kendini Ekip'teki kişisine bağlar.
const test = require('node:test');
const fs = require('fs');
const path = require('path');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const compat = require('firebase/compat/app').default;
require('firebase/compat/firestore');

const RULES = fs.readFileSync(path.join(__dirname, '..', 'firebase', 'firestore.rules'), 'utf8');
let env;
const db = uid => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();
const seed = (p, val) => env.withSecurityRulesDisabled(c => c.firestore().doc(p).set(val));
const TS = () => compat.firestore.FieldValue.serverTimestamp();
const Timestamp = compat.firestore.Timestamp;
const inDays = n => Timestamp.fromMillis(Date.now() + n * 864e5);

test.before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-topluluk-inv', firestore: { rules: RULES } }); });
test.after(() => env.cleanup());
test.beforeEach(async () => {
  await env.clearFirestore();
  await seed('topluluk/roles', { byUid: { CHAIR: 'chair', MEMBER: { role: 'member', pid: 'pm', com: '' } } });
  await seed('people/p1', { id: 'p1', name: 'Yeni Üye', uid: '', updatedBy: 'CHAIR', writerId: 'c', updatedAt: 1 });
  await seed('people/p2', { id: 'p2', name: 'Başkası', uid: '', updatedBy: 'CHAIR', writerId: 'c', updatedAt: 1 });
});
const invite = (extra = {}) => ({ pid: 'p1', role: 'member', com: 'finans', exp: inDays(7), by: 'CHAIR', used: false, ...extra });

// Yeni hesabın tek seferde yaptığı üç yazma
function join(uid, code, o = {}) {
  const d = db(uid), b = d.batch();
  const e = Object.assign({ role: 'member', pid: 'p1', com: 'finans', via: code }, o.entry);
  b.set(d.doc('topluluk/roles'), { byUid: { [uid]: e, ...(o.extraRoles || {}) } }, { merge: true });
  if (!o.skipInvite) b.update(d.doc('davetler/' + code), { used: true, usedBy: uid });
  if (!o.skipPerson) b.update(d.doc('people/' + (o.pid || 'p1')), { uid, updatedBy: uid, updatedAt: TS(), writerId: 'katilim' });
  return b.commit();
}

test('invites: only the chair makes them; a signed-in account reads one by its code, nobody lists them', async () => {
  await assertFails(db('MEMBER').doc('davetler/ABCD2345').set(invite({ by: 'MEMBER' })));
  await assertSucceeds(db('CHAIR').doc('davetler/ABCD2345').set(invite()));
  await assertFails(db('CHAIR').doc('davetler/LONG0001').set(invite({ exp: inDays(30) })), 'en çok 7 gün');
  await assertFails(db(null).doc('davetler/ABCD2345').get());
  await assertSucceeds(db('NEW').doc('davetler/ABCD2345').get());
  await assertFails(db('NEW').collection('davetler').get());
  await assertSucceeds(db('CHAIR').collection('davetler').get());
});

test('join: a valid code ties the new account to its person with the role in the code', async () => {
  await seed('davetler/ABCD2345', invite());
  await assertSucceeds(join('NEW', 'ABCD2345'));
  await assertSucceeds(db('NEW').doc('people/p1').get(), 'artık ekipte');
  await assertFails(join('NEW2', 'ABCD2345'), 'kod tek kullanımlık');
});

test('join: the account cannot raise its role, pick another person, or touch others', async () => {
  await seed('davetler/ABCD2345', invite());
  await assertFails(join('NEW', 'ABCD2345', { entry: { role: 'chair' } }), 'rolünü yükseltemez');
  await assertFails(join('NEW', 'ABCD2345', { entry: { com: '' } }), 'komitesini değiştiremez');
  await assertFails(join('NEW', 'ABCD2345', { entry: { pid: 'p2' }, pid: 'p2' }), 'başka kişiye bağlanamaz');
  await assertFails(join('NEW', 'ABCD2345', { extraRoles: { FRIEND: 'member' } }), 'başkasını ekleyemez');
  await assertFails(join('NEW', 'ABCD2345', { skipInvite: true }), 'kodu kullanmadan olmaz');
  await assertFails(join('NEW', 'ABCD2345', { skipPerson: true }), 'kişiye bağlanmadan olmaz');
});

test('join: an expired or unknown code does nothing; a member cannot re-join', async () => {
  await seed('davetler/OLD23456', invite({ exp: inDays(-1) }));
  await assertFails(join('NEW', 'OLD23456'));
  await assertFails(join('NEW', 'NONE2345'));
  await seed('davetler/ABCD2345', invite());
  await assertFails(join('MEMBER', 'ABCD2345'), 'zaten üye');
});

test('a person already tied to an account cannot be taken over by a code', async () => {
  await seed('people/p1', { id: 'p1', name: 'Yeni Üye', uid: 'OLDUID', updatedBy: 'CHAIR', writerId: 'c', updatedAt: 1 });
  await seed('davetler/ABCD2345', invite());
  await assertFails(join('NEW', 'ABCD2345'));
});
