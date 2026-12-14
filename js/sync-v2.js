/* =====================================================================
   Senkron, yeni düzen (v2): her kayıt kendi belgesinde durur (tasks/{id}, events/{id}…),
   listeler meta/config'te.

   Uygulama eskisi gibi bellekteki `data`'yı değiştirip save() çağırır. Burada her kayıtta
   `data`, bulutla en son anlaşılan hâlle (base) karşılaştırılır (diffData) ve yalnız fark yazılır:
   yeni kayıt, değişen alanlar, silinen kaydın deletedAt işareti. Yazma beklemeden gider;
   Firestore'un yerel önbelleği internet yokken de yazmayı tutar ve bağlantı gelince gönderir.
   Her yazmanın yanına log/{otomatik} kaydı düşer: kim, hangi kaydın neyini, önce ve sonra.

   Silme yumuşaktır: belge kalır, deletedAt alır, listeye alınmaz; çöp kutusunda (trash) bekler.
   Geri getirme kaydı yeniden yazar (deletedAt'sız). Başkanın uygulaması açılışta çöpte 30 günü
   geçenleri (log girdileriyle birlikte) ve 30 günden eski log girdilerini kalıcı siler.
   ===================================================================== */
window.SyncV2 = (function () {
  'use strict';
  const COLS = DIFF_COLS;
  const META = ['updatedAt', 'updatedBy', 'writerId', 'deletedAt'];
  const OPS_PER_BATCH = 200;   // her işlem iki yazma (belge + günlük); Firestore sınırı 500
  const KEEP_DAYS = 30, DAY = 864e5, DEL_CHUNK = 400;
  let core = null, base = null, unsubs = [], pendingOps = 0, teamFresh = false, cleaned = false;
  let trashBy = {}, restoring = new Set();

  const clone = v => JSON.parse(JSON.stringify(v === undefined ? null : v));
  // Alan sırasından bağımsız karşılaştırma: buluttan gelen belgede alanların sırası farklı olabilir.
  const stable = v => (Array.isArray(v) ? '[' + v.map(stable).join(',') + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).filter(k => v[k] !== undefined).sort()
      .map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}'
    : JSON.stringify(v));
  const byId = (x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
  const sameList = (x, y) => stable([...x].sort(byId)) === stable([...y].sort(byId));
  const clean = v => { const o = {}; Object.keys(v || {}).forEach(k => { if (META.indexOf(k) < 0) o[k] = v[k]; }); return o; };
  // Firestore zaman damgası → ms; bekleyen yerel yazmada damga henüz yoktur: şimdi say.
  const ms = v => (v && typeof v.toMillis === 'function' ? v.toMillis() : typeof v === 'number' ? v : Date.now());
  const snapshotOf = d => { const o = { config: clone(d.config) }; COLS.forEach(c => { o[c] = clone(d[c] || []); }); return o; };

  /* ---------------- buluttan gelen ---------------- */
  function applyRemote() {
    data = Store.normalize(data);
    base = snapshotOf(data);
    if (typeof syncMark === 'function') syncMark();   // başkasının değişikliğinin üstünden geri alınmaz
    if (typeof render === 'function') render();
    core.touch();
    if (core.status === 'off') core.set('ok'); else core.paint();   // ilk yükleme: artık güncel
  }
  function onCol(col, snap) {
    const list = [], gone = [];
    snap.forEach(d => {
      const v = d.data();
      if (!v) return;
      if (!v.deletedAt) list.push(Object.assign(clean(v), { id: d.id }));
      else gone.push({ col, id: d.id, rec: Object.assign(clean(v), { id: d.id }), at: ms(v.deletedAt), by: v.updatedBy || '' });
    });
    list.sort(byId);
    if (stable(gone.map(g => [g.id, g.at])) !== stable((trashBy[col] || []).map(g => [g.id, g.at]))) {
      trashBy[col] = gone;
      if (typeof renderTrash === 'function') renderTrash();
      if (cleaned) expire(gone);   // koleksiyonlar ayrı ayrı gelir: süresi dolan, geldiği an gider
    }
    const teamNow = col === 'people' && !teamFresh && !(snap.metadata && snap.metadata.fromCache);
    if (!sameList(list, base[col])) {   // aynıysa: kendi yazdığımız geri geldi
      data[col] = list;
      applyRemote();
    }
    if (teamNow) { teamFresh = true; core.checkRoles(); maybeClean(); }   // Ekip sunucudan geldi: rol haritası denetlenir
  }
  function onConfig(d) {
    const cfg = Store.normalize({ config: d.exists ? clean(d.data()) : {} }).config;
    if (stable(cfg) === stable(base.config)) return;
    data.config = cfg;
    applyRemote();
  }
  function onErr(e) {
    if (e && String(e.code || '').indexOf('permission-denied') > -1) { core.noAccess(); return; }
    core.set('error', core.friendlyErr(e));
  }

  /* ---------------- buluta giden ---------------- */
  function write(ops, before) {
    const db = core.db, uid = core.user.uid, FV = firebase.firestore.FieldValue;
    const meta = () => ({ updatedAt: FV.serverTimestamp(), updatedBy: uid, writerId: core.myId });
    const val = v => (v === undefined ? FV.delete() : clone(v));
    const prevOf = op => (op.col === 'config' ? before.config : (before[op.col] || []).find(r => r.id === op.id)) || {};
    for (let i = 0; i < ops.length; i += OPS_PER_BATCH) {
      const chunk = ops.slice(i, i + OPS_PER_BATCH), batch = db.batch();
      if (i === 0 && ops.some(o => o.col === 'people')) core.writeRoles(batch);
      chunk.forEach(op => {
        const ref = op.col === 'config' ? db.collection('meta').doc('config') : db.collection(op.col).doc(op.id);
        const prev = prevOf(op);
        let logBefore = null, logAfter = null;
        if (op.kind === 'create') {
          batch.set(ref, Object.assign(clone(op.rec), meta()));
          logAfter = clone(op.rec);
        } else if (op.kind === 'remove') {
          batch.set(ref, Object.assign({ deletedAt: FV.serverTimestamp() }, meta()), { merge: true });
          logBefore = clone(prev);
        } else {
          const v = {};
          Object.keys(op.set).forEach(k => { v[k] = val(op.set[k]); });
          op.unset.forEach(k => { v[k] = FV.delete(); });
          batch.set(ref, Object.assign(v, meta()), { merge: true });
          logBefore = {}; logAfter = {};
          Object.keys(op.set).concat(op.unset).forEach(k => {
            logBefore[k] = clone(prev[k]);
            logAfter[k] = clone(op.set[k]);
          });
        }
        const kind = op.kind === 'create' && restoring.delete(op.col + '/' + op.id) ? 'restore' : op.kind;
        batch.set(db.collection('log').doc(), { col: op.col, id: op.id, kind, before: logBefore, after: logAfter,
          uid, writerId: core.myId, at: FV.serverTimestamp() });
      });
      pendingOps += chunk.length;
      core.set('sending');
      batch.commit().then(() => {
        pendingOps -= chunk.length;
        if (!pendingOps) { core.touch(); core.set('ok', ''); }
      }, e => {
        pendingOps -= chunk.length;
        // Reddedilen yazmayı Firestore yerelde de geri alır; ekran buluttaki hâle döner.
        // Yetki reddinde Firestore yazmayı geri alır, bağlantı sağlamdır: durum "güncel"e döner,
        // açıklama bir sonraki başarılı yazmaya kadar Senkron bölümünde kalır.
        if (String((e && e.code) || '').indexOf('permission-denied') > -1) {
          core.set('ok', 'Bu değişiklik buluta gönderilemedi: bu işlem için yetkin yok. Değişiklik geri alındı.');
        } else core.set('error', core.friendlyErr(e));
      });
    }
  }
  function save() {
    if (!core || !core.db || !core.user) return;
    const ops = diffData(base, data);
    if (!ops.length) return;
    const before = base;
    base = snapshotOf(data);
    write(ops, before);
  }

  /* ---------------- çöp kutusu ve temizlik ---------------- */
  const amChair = () => window.TT_ROLE === 'chair';
  function trash() {
    return Object.keys(trashBy).reduce((all, c) => all.concat(trashBy[c]), []).sort((x, y) => y.at - x.at);
  }
  // Geri getirme sıradan bir kayıt gibi gider: yetkisi olmayanınkini sunucu reddeder ve geri alınır.
  function restore(col, id) {
    const e = (trashBy[col] || []).find(x => x.id === id);
    if (!e) return;
    trashBy[col] = trashBy[col].filter(x => x !== e);
    restoring.add(col + '/' + id);
    data[col] = (data[col] || []).filter(r => r.id !== id).concat([clone(e.rec)]);
    if (typeof window.save === 'function') window.save(); else save();
    if (typeof renderTrash === 'function') renderTrash();
  }
  function delRefs(refs) {
    const db = core.db, jobs = [];
    for (let i = 0; i < refs.length; i += DEL_CHUNK) {
      const b = db.batch();
      refs.slice(i, i + DEL_CHUNK).forEach(r => b.delete(r));
      jobs.push(b.commit());
    }
    return Promise.all(jobs);
  }
  // Kalıcı silme (başkan): kayıt ve o kaydın log girdileri (önce/sonra kopyaları) gider.
  function purge(items) {
    const db = core.db;
    items = (items || []).slice();
    items.forEach(e => { trashBy[e.col] = (trashBy[e.col] || []).filter(x => !(x.id === e.id)); });
    if (typeof renderTrash === 'function') renderTrash();
    return Promise.all(items.map(e => db.collection('log').where('col', '==', e.col).where('id', '==', e.id).get()
      .then(s => delRefs([db.collection(e.col).doc(e.id)].concat(s.docs.map(d => d.ref))))));
  }
  function oldLog(cutoff) {
    return core.db.collection('log').where('at', '<', new Date(cutoff)).limit(DEL_CHUNK).get()
      .then(s => (s.size ? delRefs(s.docs.map(d => d.ref)).then(() => (s.size === DEL_CHUNK ? oldLog(cutoff) : null)) : null));
  }
  // Eski düzenin kopyaları (topluluk/* bölümleri, gecmis/*): roles dışında hepsi bir kez silinir.
  function oldLayout() {
    const db = core.db;
    return Promise.all([db.collection('topluluk').get(), db.collection('gecmis').get()])
      .then(([t, g]) => delRefs(t.docs.filter(d => d.id !== 'roles').map(d => d.ref).concat(g.docs.map(d => d.ref))));
  }
  const cutoffNow = () => Date.now() - KEEP_DAYS * DAY;
  const fail = () => {};   // temizlik bir sonraki açılışta yeniden denenir
  function expire(list) {
    if (!amChair()) return Promise.resolve();
    const cutoff = cutoffNow(), old = list.filter(e => e.at < cutoff);
    return old.length ? purge(old).catch(fail) : Promise.resolve();
  }
  function autoClean() {
    if (!amChair() || !core || !core.db) return Promise.resolve();
    return Promise.all([expire(trash()), oldLog(cutoffNow()).catch(fail), oldLayout().catch(fail)]);
  }
  function maybeClean() {
    if (cleaned || !teamFresh || !amChair()) return;
    cleaned = true;
    autoClean();
  }
  // Son değişiklikler (başkan): en yeni log girdileri önce.
  function recent(n) {
    return core.db.collection('log').orderBy('at', 'desc').limit(n).get()
      .then(s => s.docs.map(d => Object.assign({}, d.data(), { key: d.id, at: ms(d.data().at) })));
  }

  return {
    name: 'v2',
    trash, restore, purge, autoClean, maybeClean, recent, keepDays: KEEP_DAYS,
    start(c) {
      core = c;
      base = snapshotOf(data);
      const db = core.db;
      teamFresh = false; cleaned = false; trashBy = {};
      unsubs = COLS.map(col => (col === 'people'
        ? db.collection(col).onSnapshot({ includeMetadataChanges: true }, s => onCol(col, s), onErr)
        : db.collection(col).onSnapshot(s => onCol(col, s), onErr)));
      unsubs.push(db.collection('meta').doc('config').onSnapshot(onConfig, onErr));
    },
    stop() { unsubs.splice(0).forEach(u => u()); },
    save,
    push: save,
    pending: () => pendingOps,
    teamLoaded: () => teamFresh,
    pendingText: n => `${n} değişiklik bekliyor`
  };
})();
