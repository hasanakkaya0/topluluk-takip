/* =====================================================================
   Topluluk Takip — ekip içi senkron (Firebase Auth + Firestore)

   Yapılandırılmışsa (js/firebase-config.js dolu) giriş ZORUNLU: sayfa, giriş
   durumu netleşene kadar tam ekran açılış ekranının (#splash) arkasında kalır;
   giriş yoksa yerini — arkası bir an bile görünmeden — giriş formu alır.
   "Girmeden devam et" seçeneği yoktur, bilerek: veri ekibin, herkese açık değil.

   Veriler düz JSON olarak Firestore'da durur (şifreleme yok). Güvenliği yalnızca
   Firestore kuralları sağlar: firebase/firestore.rules içindeki uid listesindeki
   hesaplar dışında kimse okuyup yazamaz. Depo herkese açık olsa da veri açık değildir.

   Bu dosya ortak kısımdır: giriş, rol, Ayarlar kartı, şifre. Verinin kendisini meta/schema
   sürümüne göre iki motordan biri taşır: js/sync-v1.js (eski düzen, bölüm başına tek belge) ya da
   js/sync-v2.js (kayıt başına belge, yalnız fark yazılır).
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
  const SPLASH_MAX_MS = 10000;   // bu sürede giriş durumu netleşmezse kullanıcıyı ekranda hapsetme

  const HIST = 'gecmis';      // her gönderimde bölümün yeni hâli buraya da yazılır (yalnız eklenir)
  const ROLE_DOC = 'roles';   // uid -> rol haritası; güvenlik kuralları da bunu okur
  let auth = null, db = null, user = null;
  let status = 'off', lastError = '', lastAt = 0;
  let splashTimer = null, firstCheck = true;

  const ready = () => !!(CFG && CFG.apiKey && window.firebase);
  const toMail = v => (v.indexOf('@') > -1 ? v : v + '@' + USER_DOMAIN);
  const toName = m => String(m || '').replace('@' + USER_DOMAIN, '');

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
  // Firebase ayarı yoksa uygulama açılmaz: veri yalnız ekibin bulutunda durur, yerel kip yok.
  function showConfigMissing() {
    hideSplashNow();
    const el = document.createElement('div');
    el.className = 'auth-bg';
    el.innerHTML = `<div class="auth">
      <div class="auth-brand"><img src="assets/logo.svg" alt="" width="34" height="34"><b>Topluluk Takip</b></div>
      <p class="auth-sub"><b>Uygulama ayarı eksik.</b> Bağlanılacak bulut tanımlı değil
        (<code>js/firebase-config.js</code>). Sayfayı yayınlayan kişiye haber ver.</p>
    </div>`;
    document.body.appendChild(el);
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
  // Haritada her hesap {role, pid (Ekip'teki kişi), com (komite)} taşır; eski biçimde yalnız rol metni.
  let roleDoc = null;   // buluttaki harita (sunucudan geldiyse)
  function applyRoleDoc(byUid, fromServer) {
    const map = byUid || {};
    if (fromServer) roleDoc = map;
    const e = map[user && user.uid];
    const r = typeof e === 'string' ? e : (e && e.role) || '';
    setRole(user && user.uid === window.TT_ROOT ? 'chair' : (r || 'member'));
    checkRoles();
  }

  /* ---------------- dinleme ----------------
     Rol belgesi ve şema sürümü burada dinlenir. Şema sürümü hangi senkron motorunun çalışacağını
     seçer: 1 (ya da belge yok) → js/sync-v1.js, 2 → js/sync-v2.js. */
  const safeParse = s => { try { return JSON.parse(s); } catch (e) { return undefined; } };
  let engine = null, schemaVer = 0;
  const metaUnsubs = [];
  function startListening() {
    if (engine || metaUnsubs.length) return;
    metaUnsubs.push(db.collection(COL).doc(ROLE_DOC).onSnapshot({ includeMetadataChanges: true },
      d => applyRoleDoc(((d.exists && d.data()) || {}).byUid, !(d.metadata && d.metadata.fromCache)), () => {}));
    metaUnsubs.push(db.collection('meta').doc('schema').onSnapshot({ includeMetadataChanges: true }, d => {
      // Yeni cihazda belge önce boş önbellekten gelir: sürüm sunucudan öğrenilir.
      if (!d.exists && d.metadata && d.metadata.fromCache) return;
      const v = d.exists && d.data() && d.data().version >= 2 ? 2 : 1;
      if (!engine) startEngine(v);
      else if (v !== schemaVer) schemaChanged();
    }, () => { if (!engine) startEngine(1); }));   // eski kurallar meta'yı okutmuyorsa: eski düzen
  }
  function startEngine(v) {
    schemaVer = v;
    engine = (v === 2 ? window.SyncV2 : window.SyncV1) || null;
    if (engine) engine.start(core);
    paint();
  }
  function stopListening() {
    metaUnsubs.splice(0).forEach(u => u());
    if (engine) engine.stop();
    engine = null; schemaVer = 0;
  }
  // Başka bir sekmede göç bitti: bu sayfa eski düzende yazmayı bırakır ve yenilenir.
  function schemaChanged() {
    stopListening();
    hideSplashNow();
    const el = document.createElement('div');
    el.className = 'auth-bg';
    el.innerHTML = `<div class="auth"><div class="auth-brand"><img src="assets/logo.svg" alt="" width="34" height="34"><b>Topluluk Takip</b></div>
      <p class="auth-sub">Veri yeni yapıya taşındı, sayfa yenileniyor…</p></div>`;
    document.body.appendChild(el);
    setTimeout(() => location.reload(), 1500);
  }
  // Rol haritası Ekip listesinden türer: tek doğru kaynak data.people, kurallar da bunu okur.
  // Kurallar görev ve harcama yetkisinde kişiyi ve komiteyi de bilmeli: {role, pid, com}.
  function rolesFromTeam() {
    const byUid = {};
    const entry = (p, role) => ({ role, pid: p.id || '', com: p.committeeId || '' });
    (data.people || []).forEach(p => { if (p.uid) byUid[p.uid] = entry(p, p.role || 'member'); });
    if (window.TT_ROOT) byUid[window.TT_ROOT] = entry((data.people || []).find(p => p.uid === window.TT_ROOT) || {}, 'chair');
    return byUid;
  }
  function writeRoles(batch) {
    if (window.TT_ROLE !== 'chair') return;
    roleDoc = rolesFromTeam();
    batch.set(db.collection(COL).doc(ROLE_DOC), { byUid: roleDoc });
  }
  // Başkan açınca harita Ekip'le uyuşmuyorsa (ör. eski biçim) yeniden yazılır. Ekip sunucudan
  // gelmeden yazılmaz: önbellekteki boş liste haritayı silip herkesi kilitlemesin.
  const sortedJSON = v => (v && typeof v === 'object' && !Array.isArray(v)
    ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + sortedJSON(v[k])).join(',') + '}' : JSON.stringify(v));
  function checkRoles() {
    if (window.TT_ROLE !== 'chair' || !roleDoc || !engine || !engine.teamLoaded || !engine.teamLoaded()) return;
    if (sortedJSON(roleDoc) === sortedJSON(rolesFromTeam())) return;
    const batch = db.batch();
    writeRoles(batch);
    batch.commit().catch(() => {});
  }
  // Motorların kullandığı ortak yüzey
  const core = {
    get db() { return db; }, get user() { return user; }, myId,
    get status() { return status; },
    set(s, err) { status = s; if (err !== undefined) lastError = err; paint(); },
    touch() { lastAt = Date.now(); },
    paint: () => paint(), friendlyErr, writeRoles, checkRoles,
    noAccess() { stopListening(); showNoAccess(); }
  };

  /* ---------------- Store.save kancası ---------------- */
  const origSave = Store.save.bind(Store);
  Store.save = d => { origSave(d); if (engine) engine.save(); };

  /* ---------------- Ayarlar kartı ---------------- */
  const WORD = { off: 'Kapalı', ok: 'Güncel', sending: 'Gönderiliyor…', error: 'Hata' };
  function agoText() {
    if (!lastAt) return '';
    const s = Math.round((Date.now() - lastAt) / 1000);
    return s < 60 ? 'az önce' : s < 3600 ? Math.round(s / 60) + ' dk önce' : Math.round(s / 3600) + ' saat önce';
  }
  function html() {
    if (!ready()) return '<p class="set-hint">Uygulama ayarı eksik.</p>';
    if (!user) return '<p class="set-hint">Giriş yapılmadı.</p>';
    const pend = engine ? engine.pending() : 0;
    return `<div class="set-row"><span class="set-l">Hesap</span><b>${esc(toName(user.email) || '—')}</b></div>
      <div class="set-row"><span class="set-l">Durum</span>
        <b class="sy ${status}">${WORD[status] || status}${pend ? ` · ${engine.pendingText(pend)}` : ''}</b></div>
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

  // Göç kartı: yalnız eski düzende ve başkana görünür.
  function paintMigrate() {
    const sec = document.getElementById('migrateSec'), box = document.getElementById('migrateBox');
    if (!sec || !box) return;
    sec.hidden = !(engine && engine.name === 'v1' && chairNow());
    if (sec.hidden || box.querySelector('#btnMigrate')) return;
    box.innerHTML = `<p class="set-hint">Veriyi, her kayıt ayrı belgede duracak şekilde yeni yapıya taşır. Böylece yalnız
        değişen kayıt gönderilir, silinen kayıt geri getirilebilir. Önce bütün verinin yedeği iner. Taşıma birkaç
        saniye sürer; o sırada kimse bir şey değiştirmesin. Bitince herkesin sayfası kendiliğinden yenilenir.</p>
      <div class="set-row"><button type="button" class="btn-ghost" id="btnMigrate">Veriyi yeni yapıya taşı</button></div>
      <p class="set-hint" id="migrateMsg" role="status"></p>`;
    box.querySelector('#btnMigrate').onclick = () => {
      if (confirm('Veri yeni yapıya taşınsın mı? Önce yedek dosyası iner.')) migrate();
    };
  }
  function showMigrateMsg(t, isErr) {
    const m = document.getElementById('migrateMsg');
    if (!m) return;
    m.textContent = t;
    m.classList.toggle('err', !!isErr);
  }
  function migrate() {
    if (!engine || !engine.migrate) return Promise.resolve({ ok: false, counts: {} });
    return engine.migrate(verify, showMigrateMsg);
  }

  function paint() {
    paintHist();
    paintMigrate();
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
    if (!ready()) { status = 'off'; showConfigMissing(); paint(); return; }
    try {
      firebase.initializeApp(CFG);
      auth = firebase.auth();
      db = firebase.firestore();
      // Geliştirme: yalnız bu bilgisayarda (localhost) ve adreste ?emu=1 varken gerçek bulut yerine
      // yerel Firebase emülatörlerine bağlanır. Yayındaki sayfada hiçbir etkisi yoktur.
      if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && /[?&]emu=1\b/.test(location.search)) {
        auth.useEmulator('http://127.0.0.1:9099');
        db.useEmulator('127.0.0.1', 8080);
      }
      // Çevrimdışı önbellek: internet yokken yapılan değişiklik kaybolmaz, bağlantı gelince gider.
      // Desteklenmezse (ör. gizli pencere) önbelleksiz devam edilir.
      try { const p = db.enablePersistence({ synchronizeTabs: true }); if (p && p.catch) p.catch(() => {}); } catch (e) { /* yoksay */ }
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

  window.Sync = { init, html, paint, verify, changePass, push: () => engine && engine.push(), changedParts: () => (window.SyncV1 ? SyncV1.changedParts() : []), mergePart: (...x) => SyncV1.mergePart(...x), mode: () => (engine ? engine.name : ''), migrate, core, history, restore, pruneHistory, PARTS, state: () => ({ status, lastError, lastAt, user: user && user.email }) };
  init();
})();
