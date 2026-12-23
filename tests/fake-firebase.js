// Firebase Auth + Firestore yerine geçen sahte katman. Senkron testleri bunu kullanır.
//
// Koleksiyonlar fake.col(ad) → Map<id, belge>. Eski düzenin bölüm belgeleri fake.docs'ta
// (= fake.col('topluluk')).
// Belge dinleyicileri abone olunca hemen çağrılır; koleksiyon dinleyicileri yalnız fake.emit() ile
// (fake.autoEmit açıksa her yazmadan sonra da). fake.setOnline(false) iken yazmalar yerelde hemen
// görünür ama commit sözü bağlantı gelene kadar bekler — Firestore'un çevrimdışı önbelleği gibi.
const fs = require('fs');
const path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');

const DEL = { __delete: true };

function fakeFirebase(w) {
  const cols = new Map();
  const col = n => { if (!cols.has(n)) cols.set(n, new Map()); return cols.get(n); };
  const docs = col('topluluk');
  const fake = { cb: null, snapCb: null, errCb: null, docs, cols, col, writes: [], waiting: [], online: true, autoEmit: false };
  const auth = {
    onAuthStateChanged(cb) { fake.cb = cb; },
    signOut() { fake.cb(null); return Promise.resolve(); },
    signInWithEmailAndPassword(mail, pass) { fake.signIn = [mail, pass]; return Promise.resolve(); },
    sendPasswordResetEmail(mail) { fake.reset = mail; return Promise.resolve(); },
    // Yeni hesap: gerçek Firebase gibi giriş dinleyicisi de hemen haber alır
    createUserWithEmailAndPassword(mail, pass) {
      const user = userObj(fake, mail, 'YENI');
      fake.created = [mail, pass];
      if (fake.cb) fake.cb(user);
      return Promise.resolve({ user });
    },
    useEmulator(url) { fake.emu = Object.assign(fake.emu || {}, { auth: url }); }
  };
  // Sorgular (where / orderBy / limit / get) her koleksiyonda çalışır. Zaman damgaları {toMillis}
  // nesnesi, Date ya da 'TS' (sunucu saati: en yeni sayılır) olabilir.
  let autoId = 0;
  const tv = v => (v === 'TS' ? Infinity : v && typeof v.toMillis === 'function' ? v.toMillis() : v instanceof w.Date || v instanceof Date ? v.getTime() : v);
  const query = (name, filters, order, lim) => ({
    where: (f, op, v) => query(name, [...filters, [f, op, v]], order, lim),
    orderBy: (f, dir) => query(name, filters, [f, dir], lim),
    limit: n => query(name, filters, order, n),
    get() {
      let r = [...col(name)].filter(([, v]) => filters.every(([f, op, x]) => (op === '==' ? v[f] === x : op === '<' ? tv(v[f]) < tv(x) : true)));
      if (order) r.sort(([, x], [, y]) => (order[1] === 'desc' ? -1 : 1) * (tv(x[order[0]]) - tv(y[order[0]])));
      const out = r.slice(0, lim).map(([id, v]) => ({ id, ref: ref(name, id), data: () => v }));
      return Promise.resolve({ size: out.length, empty: !out.length, docs: out, forEach: f => out.forEach(f), metadata: { fromCache: false } });
    }
  });
  const colL = [], docL = [];
  let fromCache = false;
  const docSnap = (name, id) => { const v = col(name).get(id); return { id, exists: !!v, data: () => v, metadata: { fromCache } }; };
  const colSnap = name => {
    const list = [...col(name)].map(([id, v]) => ({ id, ref: { _col: name, _id: id }, data: () => v }));
    return { size: list.length, docs: list, forEach: f => list.forEach(f), metadata: { hasPendingWrites: fake.waiting.length > 0, fromCache } };
  };
  // emit({fromCache: true}): yeni cihazda önbellekten gelen ilk (çoğu zaman boş) görüntü
  // Gerçek Firestore gibi (fake.realMeta): includeMetadataChanges istemeyen dinleyici, veri aynı kalıp
  // yalnız fromCache değiştiğinde (önbellekteki görüntüyü sunucu onayladığında) çağrılmaz.
  const keyOf = s => JSON.stringify(s.docs ? s.docs.map(d => [d.id, d.data()]) : [s.exists, s.data()]);
  const deliver = (l, s) => {
    const k = keyOf(s);
    if (fake.realMeta && !l.meta && l.key === k) return;
    l.key = k;
    l.cb(s);
  };
  fake.emit = (o = {}) => {
    fromCache = !!o.fromCache;
    [...colL].forEach(l => { if (!l.off) deliver(l, colSnap(l.name)); });
    [...docL].forEach(l => { if (!l.off) deliver(l, docSnap(l.name, l.id)); });
    fromCache = false;
  };
  // onSnapshot(cb, err) ya da onSnapshot({includeMetadataChanges}, cb, err)
  const args = a => (typeof a[0] === 'function' ? { meta: false, cb: a[0], err: a[1] } : { meta: !!(a[0] && a[0].includeMetadataChanges), cb: a[1], err: a[2] });
  const off = (list, l) => () => { l.off = true; const i = list.indexOf(l); if (i > -1) list.splice(i, 1); };
  const ref = (name, id) => {
    const r = { _col: name, _id: id || 'g' + (++autoId) };
    r.get = () => Promise.resolve(docSnap(name, r._id));
    r.set = (v, opts) => { apply(['set', r, v, opts]); if (fake.autoEmit) Promise.resolve().then(fake.emit); return Promise.resolve(); };
    r.delete = () => { apply(['delete', r]); return Promise.resolve(); };
    r.onSnapshot = (...a) => {
      const l = Object.assign({ name, id: r._id }, args(a));
      docL.push(l);
      // cacheFirst: ilk görüntü önbellekten gelir (fake.cached varsa onun içeriğiyle, yoksa boş)
      if (fake.cacheFirst) {
        const c = fake.cached && fake.cached[name + '/' + r._id];
        deliver(l, { id: r._id, exists: !!c, data: () => c, metadata: { fromCache: true } });
      } else deliver(l, docSnap(name, r._id));
      return off(docL, l);
    };
    return r;
  };
  const apply = ([op, r, v, opts]) => {
    fake.writes.push([op, r._col, r._id, v]);
    const m = col(r._col);
    if (op === 'delete') { m.delete(r._id); return; }
    if (op === 'set' && !(opts && opts.merge) && !Object.values(v).includes(DEL)) { m.set(r._id, v); return; }
    const out = { ...(m.get(r._id) || {}) };
    const plain = x => x && typeof x === 'object' && !Array.isArray(x);
    Object.keys(v).forEach(k => {
      if (v[k] === DEL) delete out[k];
      else if (op === 'set' && plain(v[k]) && plain(out[k])) out[k] = { ...out[k], ...v[k] };   // birleştirerek yazma: iç harita da birleşir
      else out[k] = v[k];
    });
    m.set(r._id, out);
  };
  const db = {
    collection(name) {
      return Object.assign(query(name, [], null, Infinity), {
        onSnapshot(...a) {
          const l = Object.assign({ name }, args(a));
          colL.push(l);
          if (name === 'tasks') { fake.snapCb = l.cb; fake.errCb = l.err; }   // erişim hatası denemeleri için
          return off(colL, l);
        },
        doc: id => ref(name, id)
      });
    },
    batch() {
      const list = [];
      return {
        set: (r, val, opts) => list.push(['set', r, val, opts]),
        update: (r, val) => list.push(['update', r, val]),
        delete: r => list.push(['delete', r]),
        commit() {
          if (fake.failNext) { const e = fake.failNext; fake.failNext = null; return Promise.reject(e); }
          if (fake.loseNext && list.length) {   // bir yazma sessizce kaybolur (göç sayım testi)
            const i = list.findIndex(x => x[1]._col === fake.loseNext);
            if (i > -1) { list.splice(i, 1); fake.loseNext = null; }
          }
          list.forEach(apply);
          if (fake.autoEmit) Promise.resolve().then(fake.emit);
          if (fake.online) return Promise.resolve();
          return new Promise(res => fake.waiting.push(res));
        }
      };
    },
    useEmulator(host, port) { fake.emu = Object.assign(fake.emu || {}, { firestore: [host, port] }); },
    enablePersistence() { fake.persistence = true; return Promise.resolve(); }
  };
  const firestore = () => db;
  firestore.FieldValue = { serverTimestamp: () => 'TS', delete: () => DEL };
  const authFn = () => auth;
  authFn.EmailAuthProvider = { credential: (mail, pass) => ({ mail, pass }) };
  w.firebase = { initializeApp() {}, auth: authFn, firestore };
  fake.setOnline = on => { fake.online = on; if (on) fake.waiting.splice(0).forEach(r => r()); };
  fake.roles = map => docs.set('roles', { byUid: map });
  fake.put = (id, obj, writerId) => docs.set(id, { data: JSON.stringify(obj), writerId: writerId || 'baska-cihaz', updatedAt: 'TS' });
  // yeni düzende bir kayıt (başka cihazdan yazılmış gibi)
  fake.putRec = (name, rec, writerId) => col(name).set(rec.id, { ...rec, updatedAt: 'TS', updatedBy: 'BASKA', writerId: writerId || 'baska-cihaz' });
  fake.schema = v => col('meta').set('schema', { version: v });
  return fake;
}

const SYNC_FILES = ['sync.js', 'sync-v2.js'];
// configured: true = ayarlı, false = ayar boş, 'offline' = ayarlı ama Firebase dosyası inmemiş
function withSync(a, configured = true, before) {
  a.w.TT_ROOT = 'BASKAN';
  a.w.TT_FIREBASE = configured
    ? { apiKey: 'test', authDomain: 'x', projectId: 'x', storageBucket: 'x', messagingSenderId: 'x', appId: 'x' }
    : { apiKey: '' };
  const fake = configured === true ? fakeFirebase(a.w) : null;
  if (fake && before) before(fake);
  SYNC_FILES.forEach(f => a.w.eval(read(f)));
  return fake;
}
// Oturumdaki kullanıcı: şifre işlemleri bu nesne üzerinden yürür
const userObj = (fake, email, uid) => ({
  email, uid,
  reauthenticateWithCredential(cred) {
    fake.cred = cred;
    return cred.pass === fake.realPass ? Promise.resolve() : Promise.reject({ code: 'auth/wrong-password' });
  },
  updatePassword(p) { fake.newPass = p; return Promise.resolve(); },
  delete() { fake.deletedUser = uid; return Promise.resolve(); },
  verifyBeforeUpdateEmail(mail) { fake.verifyMail = mail; return Promise.resolve(); }
});
const signIn = (a, fake) => {
  fake.realPass = fake.realPass || 'ilkSifre123';
  return fake.cb(userObj(fake, 'hasan_baskan@topluluk-takip.local', 'BASKAN'));
};
const signInMember = (a, fake) => {
  fake.realPass = fake.realPass || 'ilkSifre123';
  return fake.cb(userObj(fake, 'ayse@topluluk-takip.local', 'UYE'));
};

module.exports = { fakeFirebase, withSync, userObj, signIn, signInMember, DEL };
