/* =====================================================================
   Topluluk Takip — ekip içi senkron (Firebase Auth + Firestore)

   Yapılandırılmışsa (js/firebase-config.js dolu) giriş ZORUNLU: sayfa, giriş
   durumu netleşene kadar tam ekran açılış ekranının (#splash) arkasında kalır;
   giriş yoksa yerini — arkası bir an bile görünmeden — giriş formu alır.
   "Girmeden devam et" seçeneği yoktur, bilerek: veri ekibin, herkese açık değil.

   Veriler düz JSON olarak Firestore'da durur (şifreleme yok). Güvenliği yalnızca
   Firestore kuralları sağlar: firebase/firestore.rules içindeki uid listesindeki
   hesaplar dışında kimse okuyup yazamaz. Depo herkese açık olsa da veri açık değildir.

   Bu dosya ortak kısımdır: giriş, rol, Ayarlar kartı, şifre. Verinin kendisini js/sync-v2.js
   taşır (kayıt başına belge, yalnız fark yazılır). Eski düzen (bölüm başına tek belge) Aralık
   2026'da taşındı; topluluk/ altında yalnız rol haritası kullanılıyor.
   ===================================================================== */
(function () {
  'use strict';
  const CFG = window.TT_FIREBASE;
  const COL = 'topluluk';
  const DEVICE_KEY = 'topluluk-takip-cihaz';
  // Firebase e-posta biçimi ister ama adresin gerçek olmasını aramaz: üyeler kullanıcı adı yazar,
  // arkada bu alan adı eklenir. Hesaplar da konsolda "kullanici@topluluk-takip.local" diye açılır.
  const USER_DOMAIN = 'topluluk-takip.local';
  const SPLASH_MAX_MS = 10000;   // bu sürede giriş durumu netleşmezse kullanıcıyı ekranda hapsetme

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
  let roleDoc = null;   // buluttaki harita (sunucudan geldiyse ve belge varsa)
  function applyRoleDoc(byUid, fromServer) {
    const map = byUid || {};
    if (fromServer) roleDoc = byUid ? map : null;
    const e = map[user && user.uid];
    const r = typeof e === 'string' ? e : (e && e.role) || '';
    setRole(user && user.uid === window.TT_ROOT ? 'chair' : (r || 'member'));
    checkRoles();
    if (engine && engine.maybeClean) engine.maybeClean();   // rol ekipten sonra gelirse temizlik burada başlar
  }

  /* ---------------- dinleme ----------------
     Rol belgesi burada, kayıtlar js/sync-v2.js'te dinlenir. */
  let engine = null;
  const metaUnsubs = [];
  function startListening() {
    if (engine || metaUnsubs.length) return;
    metaUnsubs.push(db.collection(COL).doc(ROLE_DOC).onSnapshot({ includeMetadataChanges: true },
      d => applyRoleDoc(((d.exists && d.data()) || {}).byUid, !(d.metadata && d.metadata.fromCache)), () => {}));
    engine = window.SyncV2 || null;
    if (engine) engine.start(core);
    paint();
  }
  function stopListening() {
    metaUnsubs.splice(0).forEach(u => u());
    if (engine) engine.stop();
    engine = null;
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
      ${window.TT_ROLE === 'member' ? '<p class="set-hint">Komite üyesisin: atandığın ve kendi açtığın görevleri düzenlersin; başkanın verdiği işin tarihini değiştirmek için talep açarsın. Listeler, Ekip ve silmeler başkanda.</p>' : ''}
      <p class="set-hint">Değişiklikler kendiliğinden gidip geliyor; onay sorulmuyor. Ekipten biri bir şey
        değiştirdiğinde sende de anında görünür.</p>
      <p class="set-hint">Şifreni sana ilk veren kişi de dahil kimse bilmesin: aşağıdan kendi belirlediğin
        bir şifreye geç. Unutursan hesabını açan kişiden sıfırlamasını istemen gerekir.</p>
      <div class="set-row">
        <button type="button" class="btn-ghost" id="syPw">Şifremi değiştir</button>
        <button type="button" class="btn-ghost" id="syOut">Çıkış yap</button>
      </div>`;
  }
  function paint() {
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

  window.Sync = { init, html, paint, verify, changePass, engine: () => engine, push: () => engine && engine.push(), mode: () => (engine ? engine.name : ''), core, state: () => ({ status, lastError, lastAt, user: user && user.email }) };
  init();
})();
