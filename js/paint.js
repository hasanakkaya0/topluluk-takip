/* =====================================================================
   Yerinde çizim (Faz 2A). Görünümler eskisi gibi HTML metni üretir, ama `el.innerHTML = s` yerine
   `el.html = s` yazılır: morphdom yalnız değişen düğümleri günceller, gerisine dokunmaz. Böylece
   yeniden çizimde (kendi kaydımız ya da buluttan gelen değişiklik) içinde yazdığın kutu yok olmaz,
   imleç ve yazılan yarım değer kalır, tıklanan düğme parmağının altından kaybolmaz.

   Odaktaki kutu yalnız "aynı kutu" olarak kaldıysa korunur (aynı satır, aynı alan). Satırlar
   kaydıysa ve o yere başka bir kaydın kutusu geldiyse eski değeri yanlış kayda taşımamak için
   kutu güncellenir (odak o zaman gider).

   HTML yalnız başlangıç değerini söyler; kullanıcının seçtiği/yazdığı değer ayrı durur ve morphdom onu
   görmez. Kutu başka kayda geçtiyse ya da HTML'deki değeri değiştiyse ekrandaki değer de yeni HTML'e
   eşitlenir. Konusu tamamen değişen kutular (pencere, etkinlik sayfası) freshFor ile sıfırdan çizilir.
   ===================================================================== */
(function () {
  'use strict';
  const FIELD = /^(INPUT|TEXTAREA|SELECT)$/;
  // Kutunun kimliği: hangi kayıt satırında, hangi alan.
  const sig = el => {
    const row = el.closest('[data-id],[data-pgid],[data-pid],[data-lid],[data-rid]');
    const rowKey = row ? ['id', 'pgid', 'pid', 'lid', 'rid'].map(k => row.dataset[k] || '').join('/') : '';
    const d = el.dataset;
    return [el.tagName, el.type || '', el.id, el.name || '', d.act || d.pg || d.mf || d.evf || d.dfor || '', rowKey].join('|');
  };
  const FIELDS = 'input,textarea,select';
  // Kutunun yeni HTML'e göre olması gereken hâlini şimdi oku (morphdom alt düğümleri taşıyabilir), sonra uygula.
  function valueOf(from, to) {
    if (to.tagName === 'SELECT') { const i = to.selectedIndex; return () => { from.selectedIndex = i; }; }
    if (to.type === 'checkbox' || to.type === 'radio') { const c = to.checked; return () => { from.checked = c; }; }
    const v = to.value;
    return () => { if (from.value !== v) from.value = v; };
  }
  function morph(root, to) {
    // Kimlikler çizimden önce okunur: satırın data-id'si, içindeki kutulardan önce güncelleniyor.
    const was = new Map([...root.querySelectorAll(FIELDS)].map(el => [el, sig(el)])), after = [];
    morphdom(root, to, {
      childrenOnly: true,
      onBeforeElUpdated(from, next) {
        const equal = from.isEqualNode(next);
        if (!FIELD.test(from.tagName)) return !equal || !!from.querySelector(FIELDS);
        const same = was.get(from) === sig(next);
        if (same && (equal || from === document.activeElement)) return false;
        after.push(valueOf(from, next));
        return !equal;
      }
    });
    after.forEach(f => f());
  }
  // Satır yer değiştirdiyse (ör. tarihi değişen görev listede aşağı indi) odak eski yerdeki başka
  // kaydın kutusunda kalmasın: aynı kaydın aynı kutusu bulunup odak ona verilir.
  function refocus(root, key) {
    const a = document.activeElement;
    if (a && a !== document.body && root.contains(a) && sig(a) === key) return;
    const el = [...root.querySelectorAll('input,textarea,select')].find(x => sig(x) === key);
    if (!el) return;
    el.focus();
  }
  Object.defineProperty(Element.prototype, 'html', {
    configurable: true,
    get() { return this.innerHTML; },
    set(s) {
      if (typeof morphdom !== 'function' || !this.firstChild) { this.innerHTML = s; return; }
      const act = document.activeElement;
      const had = act && act !== this && this.contains(act) && FIELD.test(act.tagName) ? sig(act) : null;
      const to = this.cloneNode(false);
      to.innerHTML = s;
      morph(this, to);
      if (had) refocus(this, had);
    }
  });
  // Kutu artık başka bir şeyi (kaydı, etkinliği) gösterecekse içini boşalt: yarım değer yenisine taşınmasın.
  window.freshFor = (el, key) => { if (el.dataset.fresh !== String(key)) { el.innerHTML = ''; el.dataset.fresh = key; } };
})();
