/* =====================================================================
   Topluluk Takip — ekip içi senkron (Firebase Auth + Firestore)

   Yapılandırılmışsa (js/firebase-config.js dolu) giriş ZORUNLU: sayfa, giriş
   durumu netleşene kadar tam ekran açılış ekranının (#splash) arkasında kalır;
   giriş yoksa yerini — arkası bir an bile görünmeden — giriş formu alır.
   "Girmeden devam et" seçeneği yoktur, bilerek: veri ekibin, herkese açık değil.

   Veriler düz JSON olarak Firestore'da durur (şifreleme yok). Güvenliği yalnızca
   Firestore kuralları sağlar: firebase/firestore.rules içindeki uid listesindeki
   hesaplar dışında kimse okuyup yazamaz. Depo herkese açık olsa da veri açık değildir.

   Çakışma: veri tek bir belgede değil, bölüm bölüm (görevler, etkinlikler, sponsorlar…)
   ayrı belgelerde durur. Böylece biri görevlerle, bir başkası sponsorlarla uğraşırken
   birbirlerinin işini ezmezler. Aynı bölümü aynı anda iki kişi değiştirirse son yazan kazanır.
   ===================================================================== */
(function () {
  'use strict';
  const CFG = window.TT_FIREBASE;
  const COL = 'topluluk';
  const PARTS = ['people', 'tasks', 'events', 'sponsors', 'speakers', 'meetings', 'expenses', 'config'];
  const DEVICE_KEY = 'topluluk-takip-cihaz';
  // Firebase e-posta biçimi ister ama adresin gerçek olmasını aramaz: üyeler kullanıcı adı yazar,
  // arkada bu alan adı eklenir. Hesaplar da konsolda "kullanici@topluluk-takip.local" diye açılır.
  const USER_DOMAIN = 'topluluk-takip.local';
  const BACKUP_KEY = 'topluluk-takip-yerel-yedek'; // buluttan ilk veri gelince yereli buraya kopyalar
  const SPLASH_MAX_MS = 10000;   // bu sürede giriş durumu netleşmezse kullanıcıyı ekranda hapsetme
  const PUSH_WAIT_MS = 2000;     // yazma sıklığını düşürmek için bekleme
  const MAX_PART = 900000;       // bir bölüm için üst sınır (Firestore belge sınırının altında)

  const HIST = 'gecmis';      // her gönderimde bölümün yeni hâli buraya da yazılır (yalnız eklenir)
  const ROLE_DOC = 'roles';   // uid -> rol haritası; güvenlik kuralları da bunu okur
  let auth = null, db = null, user = null;
  let status = 'off', lastError = '', lastAt = 0;
  let unsub = null, pushTimer = null, splashTimer = null, firstCheck = true, firstSnap = true, applying = false;
  const lastSeen = {}; // bölüm -> en son yazılan/okunan JSON metni

  const ready = () => !!(CFG && CFG.apiKey && window.firebase);
  const toMail = v => (v.indexOf('@') > -1 ? v : v + '@' + USER_DOMAIN);
  const toName = m => String(m || '').replace('@' + USER_DOMAIN, '');
  const partText = k => JSON.stringify(data[k] === undefined ? (k === 'config' ? {} : []) : data[k]);
  const changedParts = () => PARTS.filter(k => partText(k) !== lastSeen[k]);

  function deviceId() {
    try {
      let id = localStorage.getItem(DEVICE_KEY);
      if (!id) { id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); localStorage.setItem(DEVICE_KEY, id); }
      return id;
    } catch (e) { return 'd' + Math.random().toString(36).slice(2, 8); }
  }
  const myId = deviceId();

  /* ---------------- açılış ve giriş ekranı ---------------- */
  function hideSplash() {
    const el = document.getElementById('splash');
    if (!el || el.classList.contains('done')) return;
    el.classList.add('done');
    setTimeout(() => el.remove(), 450);
  }
  function hideSplashNow() { const el = document.getElementById('splash'); if (el) el.remove(); }
  function showConnectError() {
    const inner = document.querySelector('#splash .sp-in');
    if (!inner) return;
    inner.innerHTML = '<b>Bağlanılamadı</b><p class="sp-note">İnternet bağlantını kontrol et.</p>' +
      '<button type="button" class="btn" id="spRetry">Yeniden dene</button>';
    const r = document.getElementById('spRetry');
    if (r) r.onclick = () => location.reload();
  }
  function removeAuthScreen() { const el = document.querySelector('.auth-bg'); if (el) el.remove(); }
  function showAuthScreen() {
    hideSplashNow();
    if (document.querySelector('.auth-bg')) return;
    const el = document.createElement('div');
    el.className = 'auth-bg';
    el.innerHTML = `<form class="auth" novalidate>
      <div class="auth-brand"><img src="assets/logo.svg" alt="" width="34" height="34"><b>Topluluk Takip</b></div>
      <p class="auth-sub">Devam etmek için giriş yap.</p>
      <label class="fld"><span>Kullanıcı adı</span><input type="text" id="auE" autocomplete="username"
        autocapitalize="off" autocorrect="off" spellcheck="false" required></label>
      <label class="fld"><span>Şifre</span><input type="password" id="auP" autocomplete="current-password" required></label>
      <p class="auth-err" id="auErr" role="alert"></p>
      <button type="submit" class="btn" id="auGo">Giriş yap</button>
      <button type="button" class="btn-ghost sm" id="auReset">Şifremi unuttum</button>
    </form>`;
    document.body.appendChild(el);
    const q = s => el.querySelector(s);
    const err = (t, ok) => { q('#auErr').textContent = t || ''; q('#auErr').classList.toggle('ok', !!ok); };
    q('#auReset').onclick = () => {
      const v = q('#auE').value.trim();
      if (!v) { err('Önce kullanıcı adını yaz.'); q('#auE').focus(); return; }
      // Kullanıcı adlı hesapların gerçek bir posta kutusu yok: sıfırlamayı yönetim konsoldan yapar.
      if (v.indexOf('@') < 0) { err('Şifreni yönetimden sıfırlamasını iste.'); return; }
      auth.sendPasswordResetEmail(v).then(() => err('Sıfırlama bağlantısı e-postana gönderildi.', true), x => err(friendlyErr(x)));
    };
    q('form').onsubmit = ev => {
      ev.preventDefault();
      const v = q('#auE').value.trim(), pass = q('#auP').value;
      if (!v || !pass) { err('Kullanıcı adı ve şifreyi yaz.'); return; }
      q('#auGo').disabled = true; err('');
      auth.signInWithEmailAndPassword(toMail(v), pass)
        .then(() => el.remove(), x => { q('#auGo').disabled = false; err(friendlyErr(x)); });
    };
    setTimeout(() => q('#auE').focus(), 50);
  }
  function removeNoAccess() { const el = document.querySelector('.noaccess-bg'); if (el) el.remove(); }
  function showNoAccess() {
    hideSplashNow();
    if (document.querySelector('.noaccess-bg')) return;
    const el = document.createElement('div');
    el.className = 'auth-bg noaccess-bg';
    el.innerHTML = `<div class="auth noaccess">
      <div class="auth-brand"><img src="assets/logo.svg" alt="" width="34" height="34"><b>Topluluk Takip</b></div>
      <p class="auth-sub">Bu hesap henüz bir kişiye bağlanmamış. Aşağıdaki kodu yöneticiye ilet;
        Ekip listesinde senin adına eklediğinde açılacak.</p>
      <code id="naUid">${esc((user && user.uid) || '')}</code>
      <button type="button" class="btn-ghost sm" id="naOut">Çıkış yap</button>
    </div>`;
    document.body.appendChild(el);
    el.querySelector('#naOut').onclick = () => { stopListening(); auth.signOut(); };
  }

  function friendlyErr(e) {
    const code = (e && e.code) || '';
    if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found'))
      return 'Kullanıcı adı ya da şifre yanlış.';
    if (code.includes('invalid-email')) return 'Kullanıcı adında boşluk ya da geçersiz karakter var.';
    if (code.includes('too-many-requests')) return 'Çok fazla deneme oldu, biraz sonra tekrar dene.';
    if (code.includes('network')) return 'İnternete ulaşılamadı.';
    if (code.includes('permission-denied')) return 'Bu hesabın erişim izni yok. Hesabı ekleyen kişiye haber ver.';
    if (code.includes('weak-password')) return 'Yeni şifre çok kısa, en az 8 karakter olsun.';
    if (code.includes('requires-recent-login')) return 'Oturum eskidi: çıkıp yeniden gir, sonra tekrar dene.';
    return (e && e.message) || 'Bilinmeyen hata.';
  }

  /* ---------------- rol ---------------- */
  function setRole(r) {
    if (window.TT_ROLE === r) return;
    window.TT_ROLE = r;
    if (typeof applyRole === 'function') applyRole();
    if (typeof render === 'function' && typeof data !== 'undefined') render();
    paint();
  }
  // Kurucu hesap rol belgesi ne derse desin başkandır: kendini kilitleme ihtimali kalmasın.
  function applyRoleDoc(byUid) {
    const map = byUid || {};
    setRole(user && user.uid === window.TT_ROOT ? 'chair' : (map[user && user.uid] || 'member'));
  }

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
    unsub = db.collection(COL).onSnapshot(snap => {
      const incoming = {};
      snap.forEach(doc => {
        if (doc.id === ROLE_DOC) { applyRoleDoc((doc.data() || {}).byUid); return; }
        if (PARTS.indexOf(doc.id) < 0) return;
        const d = doc.data() || {};
        if (typeof d.data !== 'string' || d.data === lastSeen[doc.id]) return;
        if (d.writerId === myId) { lastSeen[doc.id] = d.data; return; } // kendi yazdığımız geri geldi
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
      if (applyParts(incoming)) { lastAt = Date.now(); paint(); }
    }, e => {
      if (e && String(e.code || '').indexOf('permission-denied') > -1) { stopListening(); showNoAccess(); return; }
      status = 'error'; lastError = friendlyErr(e); paint();
    });
  }
  function stopListening() { if (unsub) { unsub(); unsub = null; } firstSnap = true; }

  /* ---------------- buluta gönderen ---------------- */
  function schedulePush() {
    if (!db || !user || applying) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(pushNow, PUSH_WAIT_MS);
  }
  function pushNow() {
    clearTimeout(pushTimer);
    if (!db || !user) return;
    const parts = changedParts();
    if (!parts.length) { if (status !== 'ok') { status = 'ok'; paint(); } return; }
    const big = parts.find(k => partText(k).length > MAX_PART);
    if (big) { status = 'error'; lastError = `“${big}” bölümü tek seferde gönderilemeyecek kadar büyük.`; paint(); return; }
    const batch = db.batch(), sent = {};
    // Rol haritası Ekip listesinden türer: tek doğru kaynak data.people, kurallar da bunu okur.
    if (parts.indexOf('people') > -1 && window.TT_ROLE === 'chair') {
      const byUid = {};
      (data.people || []).forEach(p => { if (p.uid) byUid[p.uid] = p.role || 'member'; });
      if (window.TT_ROOT) byUid[window.TT_ROOT] = 'chair';
      batch.set(db.collection(COL).doc(ROLE_DOC), { byUid });
    }
    parts.forEach(k => {
      const s = partText(k);
      sent[k] = s;
      batch.set(db.collection(COL).doc(k), { data: s, writerId: myId, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
      batch.set(db.collection(HIST).doc(), { bolum: k, data: s, uid: user.uid, writerId: myId, at: firebase.firestore.FieldValue.serverTimestamp() });
    });
    status = 'sending'; paint();
    batch.commit().then(() => {
      Object.assign(lastSeen, sent);
      lastAt = Date.now(); status = 'ok'; lastError = ''; paint();
    }, e => {
      status = 'error';
      // Giriş yapmış bir üyenin yazması reddedildiyse sebep büyük ihtimalle toplu silme freni
      // (firestore.rules › notMassDelete): veri yerelde duruyor, Geri al ile dönülebilir.
      lastError = String((e && e.code) || '').indexOf('permission-denied') > -1
        ? 'Bu değişiklik buluta gönderilemedi: çok sayıda kaydı birden silmek başkanın yetkisinde. Geri al ile önceki hâline dönebilirsin.'
        : friendlyErr(e);
      paint();
    });
  }

  /* ---------------- Store.save kancası ---------------- */
  const origSave = Store.save.bind(Store);
  Store.save = d => { origSave(d); schedulePush(); };

  /* ---------------- Ayarlar kartı ---------------- */
  const WORD = { off: 'Kapalı', ok: 'Güncel', sending: 'Gönderiliyor…', error: 'Hata' };
  function agoText() {
    if (!lastAt) return '';
    const s = Math.round((Date.now() - lastAt) / 1000);
    return s < 60 ? 'az önce' : s < 3600 ? Math.round(s / 60) + ' dk önce' : Math.round(s / 3600) + ' saat önce';
  }
  function html() {
    if (!ready()) {
      return `<p class="set-hint">Senkron kurulmadı: veriler yalnızca bu tarayıcıda duruyor.
        Kurmak için <code>js/firebase-config.js</code> dosyasını doldur.</p>`;
    }
    if (!user) return '<p class="set-hint">Giriş yapılmadı.</p>';
    const pend = changedParts().length;
    return `<div class="set-row"><span class="set-l">Hesap</span><b>${esc(toName(user.email) || '—')}</b></div>
      <div class="set-row"><span class="set-l">Durum</span>
        <b class="sy ${status}">${WORD[status] || status}${pend ? ` · ${pend} bölüm bekliyor` : ''}</b></div>
      ${lastAt ? `<div class="set-row"><span class="set-l">Son alışveriş</span><b>${agoText()}</b></div>` : ''}
      ${lastError ? `<p class="set-hint err">${esc(lastError)}</p>` : ''}
      ${window.TT_ROLE === 'member' ? '<p class="set-hint">Komite üyesisin: kayıt ekleyip düzenleyebilirsin. Listeler, Ekip, yedek ve kalıcı silme yönetim kurulunda.</p>' : ''}
      <p class="set-hint">Değişiklikler kendiliğinden gidip geliyor; onay sorulmuyor. Ekipten biri bir şey
        değiştirdiğinde sende de anında görünür.</p>
      <p class="set-hint">Şifreni sana ilk veren kişi de dahil kimse bilmesin: aşağıdan kendi belirlediğin
        bir şifreye geç. Unutursan hesabını açan kişiden sıfırlamasını istemen gerekir.</p>
      <div class="set-row">
        <button type="button" class="btn-ghost" id="syPw">Şifremi değiştir</button>
        <button type="button" class="btn-ghost" id="syOut">Çıkış yap</button>
      </div>`;
  }
  /* ---------------- geçmiş (yalnız başkan) ----------------
     Kötü bir yazmayı geri almak için: bölümün eski bir hâli seçilir, şifre sorulur, o hâl
     normal bir değişiklik gibi kaydedilir (Geri al ile o da geri alınabilir). Başkan toplu
     silme frenine takılmaz, o yüzden küçük bir eski hâle dönmek de mümkün. */
  const PART_NAMES = { people: 'Ekip', tasks: 'Görevler', events: 'Etkinlikler', sponsors: 'Sponsorlar',
    speakers: 'Konuşmacılar', meetings: 'Toplantılar', expenses: 'Harcamalar', config: 'Listeler' };
  const histCache = {};   // id -> {bolum, data}
  const chairNow = () => (typeof isChair === 'function' ? isChair() : window.TT_ROLE === 'chair');
  const toDate = v => (v && typeof v.toDate === 'function' ? v.toDate() : new Date(v));
  function history(bolum, n = 10) {
    if (!db || !user) return Promise.resolve([]);
    return db.collection(HIST).where('bolum', '==', bolum).orderBy('at', 'desc').limit(n).get().then(snap => snap.docs.map(d => {
      const v = d.data();
      histCache[d.id] = { bolum: v.bolum, data: v.data };
      return { id: d.id, bolum: v.bolum, at: toDate(v.at), uid: v.uid, size: v.data.length };
    }));
  }
  function restore(id) {
    if (!db || !user || !chairNow()) return Promise.resolve(false);
    const got = histCache[id] ? Promise.resolve(histCache[id])
      : db.collection(HIST).doc(id).get().then(d => (d.exists ? d.data() : null));
    return got.then(e => {
      const v = e && safeParse(e.data);
      if (v === undefined || !PART_NAMES[e.bolum]) return false;
      return verify('Geçmişteki bir hâle dönmek için şifreni yaz.').then(ok => {
        if (!ok || !confirm(`${PART_NAMES[e.bolum]} bu hâline dönsün mü? Şu anki hâli Geri al ile geri getirebilirsin.`)) return false;
        data[e.bolum] = v;
        data = Store.normalize(data);
        save();
        return true;
      });
    });
  }
  function pruneHistory(days = 30) {
    if (!db || !user || !chairNow()) return Promise.resolve(0);
    const cutoff = new Date(Date.now() - days * 864e5);
    return db.collection(HIST).where('at', '<', cutoff).get().then(snap => {
      const refs = snap.docs.map(d => d.ref), jobs = [];
      for (let i = 0; i < refs.length; i += 500) {
        const b = db.batch();
        refs.slice(i, i + 500).forEach(r => b.delete(r));
        jobs.push(b.commit());
      }
      return Promise.all(jobs).then(() => refs.length);
    });
  }
  const whoOf = uid => {
    const p = (typeof data !== 'undefined' ? data.people : []).find(x => x.uid && x.uid === uid);
    return p ? p.name : uid === (user && user.uid) ? 'sen' : 'bilinmeyen hesap';
  };
  const whenOf = d => d.toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  function paintHist() {
    const box = document.getElementById('histBox');
    if (!box) return;
    if (!ready() || !user) { box.innerHTML = '<p class="set-hint">Geçmiş yalnız senkron açıkken tutulur.</p>'; return; }
    if (box.querySelector('[data-hpart]')) return;   // liste açıkken silinmesin
    box.innerHTML = `<p class="set-hint">Her değişiklikte bölümün yeni hâli burada saklanır. Yanlış bir silme ya da
        değişiklik olursa bölümü eski bir hâline döndürebilirsin.</p>
      <div class="set-row"><select data-hpart aria-label="Bölüm">${PARTS.map(k => `<option value="${k}">${PART_NAMES[k]}</option>`).join('')}</select>
        <button type="button" class="btn-ghost" data-hload>Geçmişi göster</button></div>
      <ul class="set-list" data-hlist></ul>
      <div class="set-row"><button type="button" class="btn-ghost sm" data-hprune>30 günden eski kayıtları temizle</button></div>`;
  }
  function showHist(box) {
    const list = box.querySelector('[data-hlist]');
    list.innerHTML = '<li class="set-hint">Yükleniyor…</li>';
    return history(box.querySelector('[data-hpart]').value).then(rows => {
      list.innerHTML = rows.map(r => `<li class="prow"><div class="pinfo"><b>${esc(whenOf(r.at))}</b>
          <small>${esc(whoOf(r.uid))} · ${(r.size / 1024).toFixed(1)} KB</small></div>
          <button type="button" class="btn-ghost sm" data-hrestore="${esc(r.id)}">Bu hâle dön</button></li>`).join('')
        || '<li class="set-hint">Bu bölüm için kayıt yok.</li>';
    }, e => { list.innerHTML = `<li class="set-hint err">${esc(friendlyErr(e))}</li>`; });
  }
  const histBoxEl = document.getElementById('histBox');
  if (histBoxEl) histBoxEl.addEventListener('click', e => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-hload')) showHist(histBoxEl);
    else if (t.dataset.hrestore) restore(t.dataset.hrestore);
    else if (t.hasAttribute('data-hprune') && confirm('30 günden eski geçmiş kayıtları silinsin mi?')) {
      pruneHistory(30).then(n => { alert(`${n} eski kayıt silindi.`); showHist(histBoxEl); });
    }
  });

  function paint() {
    paintHist();
    const box = document.getElementById('syncBox');
    if (!box) return;
    box.innerHTML = html();
    const out = document.getElementById('syOut');
    if (out) out.onclick = () => { stopListening(); auth.signOut(); };
    const pw = document.getElementById('syPw');
    if (pw) pw.onclick = changePass;
  }

  /* ---------------- başlangıç ---------------- */
  function init() {
    if (auth) return;
    if (!ready()) { hideSplashNow(); status = 'off'; paint(); return; }
    try {
      firebase.initializeApp(CFG);
      auth = firebase.auth();
      db = firebase.firestore();
      splashTimer = setTimeout(() => { if (firstCheck) showConnectError(); }, SPLASH_MAX_MS);
      auth.onAuthStateChanged(u => {
        if (firstCheck) { clearTimeout(splashTimer); firstCheck = false; }
        user = u || null;
        window.TT_UID = user ? user.uid : '';
        setRole(user && user.uid === window.TT_ROOT ? 'chair' : 'member');
        if (user) { removeNoAccess(); startListening(); removeAuthScreen(); hideSplash(); }
        else { stopListening(); removeNoAccess(); showAuthScreen(); }
        paint();
      }, () => hideSplashNow());
    } catch (e) { lastError = (e && e.message) || ''; status = 'error'; hideSplashNow(); }
  }

  // Tehlikeli işlemden önce hesap şifresini sorar. Senkron kapalıyken hesap da yok: doğrudan geçer.
  function verify(why) {
    return new Promise(resolve => {
      if (!ready() || !user) { resolve(true); return; }
      const dlg = document.getElementById('dlgPass'), inp = document.getElementById('passInput');
      const err = document.getElementById('passErr');
      document.getElementById('passWhy').textContent = why || '';
      inp.value = ''; err.textContent = '';
      const close = ok => { dlg.close(); document.getElementById('passForm').onsubmit = null; resolve(ok); };
      document.getElementById('passCancel').onclick = document.getElementById('passX').onclick = () => close(false);
      document.getElementById('passForm').onsubmit = e => {
        e.preventDefault();
        if (!inp.value) { err.textContent = 'Şifreni yaz.'; return; }
        const cred = firebase.auth.EmailAuthProvider.credential(user.email, inp.value);
        user.reauthenticateWithCredential(cred).then(() => close(true), x => { err.textContent = friendlyErr(x); });
      };
      dlg.showModal();
      setTimeout(() => inp.focus(), 50);
    });
  }

  // Kendi şifresini değiştirir. İlk şifreyi yönetim verdiği için herkesin kendi şifresine
  // geçebilmesi gerekir; sıfırlama postası uydurma alan adında çalışmıyor.
  const PW_MIN = 8;
  function changePass() {
    if (!ready() || !user) return;
    const q = id => document.getElementById(id);
    const dlg = q('dlgPw');
    if (!dlg) return;
    const err = q('pwErr'), ok = q('pwOk');
    const fields = ['pwOld', 'pwNew', 'pwNew2'];
    fields.forEach(id => { q(id).value = ''; });
    err.textContent = ''; ok.textContent = '';
    q('pwGo').disabled = false;
    const close = () => { q('pwForm').onsubmit = null; dlg.close(); };
    q('pwX').onclick = q('pwCancel').onclick = close;
    q('pwForm').onsubmit = e => {
      e.preventDefault();
      const old = q('pwOld').value, yeni = q('pwNew').value, tekrar = q('pwNew2').value;
      err.textContent = ''; ok.textContent = '';
      if (!old || !yeni) { err.textContent = 'Şu anki ve yeni şifreyi yaz.'; return; }
      if (yeni.length < PW_MIN) { err.textContent = `Yeni şifre en az ${PW_MIN} karakter olmalı.`; return; }
      if (yeni !== tekrar) { err.textContent = 'Yeni şifreyi iki kutuya aynı yaz.'; return; }
      if (yeni === old) { err.textContent = 'Yeni şifre eskisinden farklı olsun.'; return; }
      q('pwGo').disabled = true;
      const cred = firebase.auth.EmailAuthProvider.credential(user.email, old);
      user.reauthenticateWithCredential(cred)
        .then(() => user.updatePassword(yeni))
        .then(() => {
          fields.forEach(id => { q(id).value = ''; });
          ok.textContent = 'Şifren değişti. Bundan sonra yenisiyle gir.';
          setTimeout(() => { if (dlg.open) close(); }, 1600);
        }, x => { q('pwGo').disabled = false; err.textContent = friendlyErr(x); });
    };
    dlg.showModal();
    setTimeout(() => q('pwOld').focus(), 50);
  }

  window.Sync = { init, html, paint, verify, changePass, push: pushNow, changedParts, mergePart, history, restore, pruneHistory, PARTS, state: () => ({ status, lastError, lastAt, user: user && user.email }) };
  init();
})();
