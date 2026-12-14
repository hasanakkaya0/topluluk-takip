// Firebase Auth + Firestore yerine geçen sahte katman. Senkron testleri bunu kullanır.
//
// Koleksiyonlar fake.col(ad) → Map<id, belge>. Eski düzenin bölüm belgeleri fake.docs'ta
// (= fake.col('topluluk')); geçmiş koleksiyonu (gecmis) fake.hist dizisinde.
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
    useEmulator(url) { fake.emu = Object.assign(fake.emu || {}, { auth: url }); }
  };
  // Sunucu saati fake.clock'tan gelir; her geçmiş yazmasında bir saniye ilerler.
  const hist = [];
  let autoId = 0;
  fake.hist = hist;
  fake.clock = Date.parse('2026-12-01T10:00:00Z');
  const stamp = () => { const t = (fake.clock += 1000); return { toDate: () => new Date(t), valueOf: () => t }; };
  const histQuery = (filters, order, lim) => ({
    where: (f, op, v) => histQuery([...filters, [f, op, v]], order, lim),
    orderBy: (f, dir) => histQuery(filters, [f, dir], lim),
    limit: n => histQuery(filters, order, n),
    get() {
      let r = hist.filter(h => filters.every(([f, op, v]) => (op === '==' ? h.val[f] === v : op === '<' ? h.val[f] < v : true)));
      if (order) r = [...r].sort((x, y) => (order[1] === 'desc' ? -1 : 1) * (x.val[order[0]] - y.val[order[0]]));
      r = r.slice(0, lim);
      const out = r.map(h => ({ id: h.id, ref: { _col: 'gecmis', _id: h.id }, data: () => h.val }));
      return Promise.resolve({ size: out.length, docs: out, forEach: f => out.forEach(f) });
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
    r.get = () => {
      if (name === 'gecmis') { const h = hist.find(x => x.id === r._id); return Promise.resolve({ exists: !!h, data: () => h && h.val }); }
      return Promise.resolve(docSnap(name, r._id));
    };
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
    if (r._col === 'gecmis') {
      if (op === 'delete') { const i = hist.findIndex(h => h.id === r._id); if (i > -1) hist.splice(i, 1); return; }
      hist.push({ id: r._id, val: { ...v, at: v.at === 'TS' ? stamp() : v.at } });
      return;
    }
    const m = col(r._col);
    if (op === 'delete') { m.delete(r._id); return; }
    if (op === 'set' && !(opts && opts.merge) && !Object.values(v).includes(DEL)) { m.set(r._id, v); return; }
    const out = { ...(m.get(r._id) || {}) };
    Object.keys(v).forEach(k => { if (v[k] === DEL) delete out[k]; else out[k] = v[k]; });
    m.set(r._id, out);
  };
  const db = {
    collection(name) {
      const c = {
        onSnapshot(...a) {
          const l = Object.assign({ name }, args(a));
          colL.push(l);
          if (name === 'topluluk') { fake.snapCb = l.cb; fake.errCb = l.err; }
          return off(colL, l);
        },
        doc: id => ref(name, id),
        get: () => Promise.resolve(colSnap(name))
      };
      return name === 'gecmis' ? Object.assign(histQuery([], null, Infinity), c) : c;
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

const SYNC_FILES = ['sync.js', 'sync-v1.js', 'sync-v2.js'].filter(f => fs.existsSync(path.join(__dirname, '..', 'js', f)));
function withSync(a, configured = true, before) {
  a.w.TT_ROOT = 'BASKAN';
  a.w.TT_FIREBASE = configured
    ? { apiKey: 'test', authDomain: 'x', projectId: 'x', storageBucket: 'x', messagingSenderId: 'x', appId: 'x' }
    : { apiKey: '' };
  const fake = configured ? fakeFirebase(a.w) : null;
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
  updatePassword(p) { fake.newPass = p; return Promise.resolve(); }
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
