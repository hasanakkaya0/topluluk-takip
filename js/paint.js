/* =====================================================================
   Yerinde çizim (Faz 2A). Görünümler eskisi gibi HTML metni üretir, ama `el.innerHTML = s` yerine
   `el.html = s` yazılır: morphdom yalnız değişen düğümleri günceller, gerisine dokunmaz. Böylece
   yeniden çizimde (kendi kaydımız ya da buluttan gelen değişiklik) içinde yazdığın kutu yok olmaz,
   imleç ve yazılan yarım değer kalır, tıklanan düğme parmağının altından kaybolmaz.

   Odaktaki kutu yalnız "aynı kutu" olarak kaldıysa korunur (aynı satır, aynı alan). Satırlar
   kaydıysa ve o yere başka bir kaydın kutusu geldiyse eski değeri yanlış kayda taşımamak için
   kutu güncellenir (odak o zaman gider).
   ===================================================================== */
(function () {
  'use strict';
  const FIELD = /^(INPUT|TEXTAREA|SELECT)$/;
  // Kutunun kimliği: hangi kayıt satırında, hangi alan.
  const sig = el => {
    const row = el.closest('[data-id],[data-pgid],[data-pid],[data-lid]');
    const rowKey = row ? ['id', 'pgid', 'pid', 'lid'].map(k => row.dataset[k] || '').join('/') : '';
    const d = el.dataset;
    return [el.tagName, el.type || '', el.id, el.name || '', d.act || d.pg || d.mf || d.evf || '', rowKey].join('|');
  };
  const opts = {
    childrenOnly: true,
    onBeforeElUpdated(from, to) {
      if (from === document.activeElement && FIELD.test(from.tagName) && sig(from) === sig(to)) return false;
      return !from.isEqualNode(to);
    }
  };
  // Satır yer değiştirdiyse (ör. tarihi değişen görev listede aşağı indi) odak eski yerdeki başka
  // kaydın kutusunda kalmasın: aynı kaydın aynı kutusu bulunup odak ona verilir. Türkçe yazının
  // arkasındaki tarih kutusuysa açık hâline getirilir.
  function refocus(root, key) {
    const a = document.activeElement;
    if (a && a !== document.body && root.contains(a) && sig(a) === key) return;
    const el = [...root.querySelectorAll('input,textarea,select')].find(x => sig(x) === key);
    if (!el) return;
    const pick = el.hidden && el.parentElement && el.parentElement.querySelector('[data-dpick]');
    if (pick) { pick.hidden = true; el.hidden = false; }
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
      morphdom(this, to, opts);
      if (had) refocus(this, had);
    }
  });
})();
