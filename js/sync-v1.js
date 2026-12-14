/* =====================================================================
   Senkron, eski düzen (v1): her bölüm (görevler, etkinlikler…) tek belgede JSON metni olarak
   topluluk/{bölüm}'de durur. Göç bitip meta/schema 2 olunca kullanılmaz; birkaç gün sonra
   bu dosya kaldırılacak. Ortak kısım (giriş, rol, Ayarlar kartı) js/sync.js'te.
   ===================================================================== */
window.SyncV1 = (function () {
  'use strict';
  const COL = 'topluluk', HIST = 'gecmis', ROLE_DOC = 'roles';
  const PARTS = ['people', 'tasks', 'events', 'sponsors', 'speakers', 'meetings', 'expenses', 'config'];
  const BACKUP_KEY = 'topluluk-takip-yerel-yedek'; // buluttan ilk veri gelince yereli buraya kopyalar
  const PUSH_WAIT_MS = 2000;     // yazma sıklığını düşürmek için bekleme
  const MAX_PART = 900000;       // bir bölüm için üst sınır (Firestore belge sınırının altında)
  let core = null, unsub = null, pushTimer = null, firstSnap = true, applying = false;
  const lastSeen = {}; // bölüm -> en son yazılan/okunan JSON metni
  const partText = k => JSON.stringify(data[k] === undefined ? (k === 'config' ? {} : []) : data[k]);
  const changedParts = () => PARTS.filter(k => partText(k) !== lastSeen[k]);

  /* ---------------- buluttan gelen ---------------- */
  const safeParse = s => { try { return JSON.parse(s); } catch (e) { return undefined; } };
  function backupLocal() {
    try {
      const cur = localStorage.getItem(Store.KEY);
      if (cur && cur !== '{}') localStorage.setItem(BACKUP_KEY, cur);
    } catch (e) { /* yoksay */ }
  }
  // Üç yönlü birleştirme: taban = bulutla en son anlaştığımız hâl, yerel = henüz gönderilmemiş
  // değişikliklerimiz, uzak = başka cihazdan gelen. Kayıtlar id'ye göre eşleşir; bir kaydı yalnız
  // bir taraf değiştirdiyse o kazanır, ikisi de değiştirdiyse yerel. Silme, karşı taraf o kaydı
  // değiştirmediyse geçerlidir: düzenlenmiş bir kayıt hiçbir zaman sessizce kaybolmaz.
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const byId = list => (Array.isArray(list) && list.every(r => r && typeof r === 'object' && r.id)
    ? new Map(list.map(r => [r.id, r])) : null);
  function mergePart(key, base, local, remote) {
    if (key === 'config') {
      const b = base || {}, l = local || {}, r = remote || {}, out = {};
      new Set([...Object.keys(r), ...Object.keys(l)]).forEach(k => {
        out[k] = !same(l[k], b[k]) ? l[k] : r[k];
        if (out[k] === undefined) delete out[k];
      });
      return out;
    }
    const B = byId(base || []), L = byId(local), R = byId(remote);
    if (!B || !L || !R) return !same(local, base) ? local : remote;
    const pick = id => {
      const inL = L.has(id), inR = R.has(id), inB = B.has(id);
      const lChanged = inL && (!inB || !same(L.get(id), B.get(id)));
      const rChanged = inR && (!inB || !same(R.get(id), B.get(id)));
      if (inL && inR) return lChanged ? L.get(id) : R.get(id);
      if (inL) return !inB || lChanged ? L.get(id) : undefined;
      if (inR) return !inB || rChanged ? R.get(id) : undefined;
      return undefined;
    };
    const out = [], seen = new Set();
    remote.forEach(r => { seen.add(r.id); const v = pick(r.id); if (v) out.push(v); });
    local.forEach((l, i) => {
      if (seen.has(l.id)) return;
      const v = pick(l.id);
      if (!v) return;
      // yalnız yerelde olanı, yereldeki komşusunun hemen arkasına koy
      const prev = local.slice(0, i).reverse().find(p => out.some(o => o.id === p.id));
      out.splice(prev ? out.findIndex(o => o.id === prev.id) + 1 : 0, 0, v);
    });
    return out;
  }
  // Gelen bölümleri yerele uygular. Dönen değer: gerçekten değişen bölüm sayısı.
  function applyParts(incoming) {
    const keys = Object.keys(incoming);
    if (!keys.length) return 0;
    const merged = [];
    applying = true;
    try {
      keys.forEach(k => {
        const v = safeParse(incoming[k]);
        if (v === undefined) return;
        const base = lastSeen[k] === undefined ? undefined : safeParse(lastSeen[k]);
        if (base !== undefined && partText(k) !== lastSeen[k]) {   // gönderilmemiş yerel değişiklik var
          data[k] = mergePart(k, base, data[k], v);
          merged.push(k);
        } else data[k] = v;
      });
      data = Store.normalize(data);
      if (typeof syncMark === 'function') syncMark();
      // Birleşen bölümde taban, buluttaki hâldir: fark gönderilmeyi bekleyen değişiklik olarak kalır.
      keys.forEach(k => { lastSeen[k] = merged.includes(k) ? incoming[k] : partText(k); });
      Store.save(data);
      if (typeof render === 'function') render();
    } finally { applying = false; }
    if (merged.length) pushNow();
    return keys.length;
  }
  function startListening() {
    if (unsub) return;
    const db = core.db;
    unsub = db.collection(COL).onSnapshot(snap => {
      const incoming = {};
      snap.forEach(doc => {
        if (doc.id === ROLE_DOC) return;               // rolü çekirdek ayrıca dinliyor
        if (PARTS.indexOf(doc.id) < 0) return;
        const d = doc.data() || {};
        if (typeof d.data !== 'string' || d.data === lastSeen[doc.id]) return;
        if (d.writerId === core.myId) { lastSeen[doc.id] = d.data; return; } // kendi yazdığımız geri geldi
        incoming[doc.id] = d.data;
      });
      if (firstSnap) {
        firstSnap = false;
        if (!snap.size) { pushNow(); return; }      // bulut boş: ilk cihaz veriyi yükler
        backupLocal();                               // bulut kazanır; yereli yine de sakla
        applyParts(incoming);
        pushNow();                                   // bulutta olmayan bölümleri tamamla
        return;
      }
      if (applyParts(incoming)) { core.touch(); core.paint(); }
    }, e => {
      if (e && String(e.code || '').indexOf('permission-denied') > -1) { core.noAccess(); return; }
      core.set('error', core.friendlyErr(e));
    });
  }
  function stopListening() { if (unsub) { unsub(); unsub = null; } firstSnap = true; }

  /* ---------------- buluta gönderen ---------------- */
  function schedulePush() {
    if (!core.db || !core.user || applying) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(pushNow, PUSH_WAIT_MS);
  }
  function pushNow() {
    clearTimeout(pushTimer);
    const db = core.db, user = core.user;
    // İlk anlık görüntü gelmeden gönderme: bellekteki veri henüz boş, buluttakini ezerdi.
    if (!db || !user || firstSnap) return;
    const parts = changedParts();
    if (!parts.length) { if (core.status !== 'ok') core.set('ok'); return; }
    const big = parts.find(k => partText(k).length > MAX_PART);
    if (big) { core.set('error', `“${big}” bölümü tek seferde gönderilemeyecek kadar büyük.`); return; }
    const batch = db.batch(), sent = {};
    // Rol haritası Ekip listesinden türer: tek doğru kaynak data.people, kurallar da bunu okur.
    if (parts.indexOf('people') > -1) core.writeRoles(batch);
    parts.forEach(k => {
      const s = partText(k);
      sent[k] = s;
      batch.set(db.collection(COL).doc(k), { data: s, writerId: core.myId, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
      batch.set(db.collection(HIST).doc(), { bolum: k, data: s, uid: user.uid, writerId: core.myId, at: firebase.firestore.FieldValue.serverTimestamp() });
    });
    core.set('sending');
    batch.commit().then(() => {
      Object.assign(lastSeen, sent);
      core.touch(); core.set('ok', '');
    }, e => {
      // Giriş yapmış bir üyenin yazması reddedildiyse sebep büyük ihtimalle toplu silme freni
      // (firestore.rules › notMassDelete): veri yerelde duruyor, Geri al ile dönülebilir.
      core.set('error', String((e && e.code) || '').indexOf('permission-denied') > -1
        ? 'Bu değişiklik buluta gönderilemedi: çok sayıda kaydı birden silmek başkanın yetkisinde. Geri al ile önceki hâline dönebilirsin.'
        : core.friendlyErr(e));
    });
  }



  return {
    name: 'v1',
    start(c) { core = c; startListening(); },
    stop() { clearTimeout(pushTimer); stopListening(); },
    save: schedulePush,
    push: pushNow,
    pending: () => (firstSnap ? 0 : changedParts().length),
    pendingText: n => `${n} bölüm bekliyor`,
    changedParts, mergePart
  };
})();
