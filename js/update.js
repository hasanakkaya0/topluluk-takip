/* Yeni sürüm uyarısı.

   Site GitHub Pages'te duruyor; tarayıcı dosyaları bir süre önbellekte tutuyor. Yeni sürüm
   çıktığında açık duran sekme eskisini göstermeye devam eder ve kimsenin aklına Ctrl+Shift+R
   yapmak gelmez. Burada ara ara index.html'in kendisi (önbelleğe uğramadan) indirilir ve
   dosya adreslerindeki ?v=... damgasına bakılır: damga değiştiyse yukarıda bir şerit çıkar.

   Damgayı ayrıca tutmuyoruz, sayfanın kendi <link> adresinden okuyoruz: sürüm damgasını
   her yayında zaten elle yükseltiyoruz, ikinci bir yerde unutulacak kayıt olmasın. */
(function () {
  'use strict';
  const EVERY = 15 * 60 * 1000;   // arada bir bak
  const FIRST = 60 * 1000;        // açılışta hemen rahatsız etme
  const stampOf = html => {
    const m = /(?:href|src)="[^"]*\?v=([^"&]+)"/.exec(html);
    return m ? m[1] : '';
  };
  const mine = stampOf(document.head.innerHTML);
  let shown = false, timer = null;

  function show() {
    if (shown || document.querySelector('.updbar')) return;
    shown = true;
    const el = document.createElement('div');
    el.className = 'updbar';
    el.innerHTML = '<span>Yeni sürüm hazır.</span><button type="button" class="btn sm" id="updGo">Yenile</button>';
    document.body.insertBefore(el, document.body.firstChild);
    el.querySelector('#updGo').onclick = () => {
      // Adrese bir damga ekleyip gidiyoruz: düz yenilemede tarayıcı eski index.html'i
      // önbellekten verebiliyor, o zaman da sürüm değişmiş gibi olmuyor.
      location.replace(location.pathname + '?y=' + Date.now());
    };
  }

  function check() {
    if (shown || !mine) return;
    fetch(location.pathname + '?v=' + Date.now(), { cache: 'no-store' })
      .then(r => (r.ok ? r.text() : null))
      .then(html => {
        if (!html) return;
        const theirs = stampOf(html);
        if (theirs && theirs !== mine) { show(); clearInterval(timer); }
      }, () => { /* internet yoksa sessizce geç */ });
  }

  setTimeout(check, FIRST);
  timer = setInterval(check, EVERY);
  // Sekmeye geri dönüldüğünde de bak: bilgisayar uykudayken sayaç işlemez.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  window.TT_update = { check, stampOf, mine };
})();
