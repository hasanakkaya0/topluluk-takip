/* =====================================================================
   Tek tip tarih kutusu (Faz 2B). Uygulamadaki bütün tarih alanları bu:
   - Yazarak: 20.12.2027 · 20.12 (yıl boşsa bu yıl) · 5/1/27 · 201227 · bugün · yarın · +3 (gün) ·
     +2h (hafta) · cuma (gelecek cuma). Kutudan çıkınca ya da Enter'da okunur; okunamazsa kaydedilmez.
   - Takvim düğmesiyle: kısayollar (bugün, yarın, +1 hafta, tarihsiz) ve ay takvimi.
   Görünen kutu metindir; asıl değer yanındaki gizli kutuda YYYY-AA-GG durur. Gizli kutu eski
   tarih kutusunun özniteliklerini (data-act, name, id…) taşır ve değişince change olayı yollar;
   böylece kaydeden kod eskisi gibi çalışır.
   ===================================================================== */
const pad2 = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const fmtDate = v => (v ? `${v.slice(8, 10)}.${v.slice(5, 7)}.${v.slice(0, 4)}` : '');
const DAY_NAMES = [['paz', 'pazar'], ['pzt', 'pazartesi'], ['sal', 'salı'], ['çar', 'çarşamba'], ['per', 'perşembe'], ['cum', 'cuma'], ['cmt', 'cumartesi']];

// Yazılanı YYYY-AA-GG'ye çevirir. '' → '' (tarih yok); okunamazsa null.
function parseDateText(s, now) {
  const t = String(s || '').trim().toLocaleLowerCase('tr-TR');
  if (!t) return '';
  const today = now ? new Date(now) : new Date();
  today.setHours(12, 0, 0, 0);
  const plus = n => { const d = new Date(today); d.setDate(d.getDate() + n); return isoOf(d); };
  if (t === 'bugün' || t === 'bugun') return plus(0);
  if (t === 'yarın' || t === 'yarin') return plus(1);
  let m = /^\+\s*(\d{1,3})\s*(g|gün|h|hafta)?$/.exec(t);
  if (m) return plus(+m[1] * (m[2] && m[2][0] === 'h' ? 7 : 1));
  const dn = DAY_NAMES.findIndex(([short, long]) => t === short || t === long);
  if (dn > -1) { let k = (dn - today.getDay() + 7) % 7; if (!k) k = 7; return plus(k); }
  let d, mo, y;
  if ((m = /^(\d{1,2})[./\-\s]+(\d{1,2})(?:[./\-\s]+(\d{2}|\d{4}))?$/.exec(t))) [, d, mo, y] = m;
  else if ((m = /^(\d{2})(\d{2})(\d{2}|\d{4})?$/.exec(t))) [, d, mo, y] = m;
  else return null;
  y = !y ? today.getFullYear() : y.length === 2 ? 2000 + +y : +y;
  const date = new Date(y, +mo - 1, +d, 12);
  if (date.getFullYear() !== y || date.getMonth() !== +mo - 1 || date.getDate() !== +d) return null;
  return isoOf(date);
}

const CAL_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
// attrs: gizli kutuya yazılacak öznitelikler (ör. 'data-act="due"', 'name="due"', 'id="fDue"')
function dateField(attrs, value, title) {
  const v = value || '';
  return `<span class="dfield"><input type="text" class="dtext" data-dfor="${esc(attrs)}" value="${fmtDate(v)}"
    placeholder="gg.aa.yyyy" autocomplete="off" aria-label="${esc(title || 'Tarih')}"
    title="${esc(title || 'Tarih')} — yazabilirsin: 20.12 · yarın · +3 · cuma"><button type="button" class="dcal"
    data-dcal aria-label="Takvimden seç" title="Takvimden seç">${CAL_ICON}</button><input type="hidden" ${attrs} value="${esc(v)}"></span>`;
}
const dateBox = (attr, field, value, title) => dateField(`${attr}="${field}"`, value, title);
const dateParts = el => { const w = el.closest('.dfield'); return w ? { text: w.querySelector('.dtext'), val: w.querySelector('input[type=hidden]') } : null; };

// Değeri kod içinden koymak (form temizleme, öntanımlı tarih). Olay yollamaz.
function setDate(hidden, v) {
  const p = dateParts(hidden);
  hidden.value = v || '';
  if (p) { p.text.value = p.text.dataset.shown = fmtDate(v || ''); p.text.classList.remove('bad'); }
}
// Kullanıcı seçti/yazdı: değeri koy ve kaydeden koda change yolla.
function chooseDate(hidden, v) {
  const changed = hidden.value !== (v || '');
  setDate(hidden, v);
  if (changed) hidden.dispatchEvent(new Event('change', { bubbles: true }));
}
function commitText(text) {
  const p = dateParts(text);
  if (!p) return true;
  // Yazılan değişmediyse dokunma (gizli değeri kod koymuş olabilir). Son gösterilen: setDate'in koyduğu
  // ya da çizimdeki value özniteliği.
  const shown = text.dataset.shown !== undefined ? text.dataset.shown : text.defaultValue;
  if (text.value.trim() === shown) { text.classList.remove('bad'); return true; }
  const v = parseDateText(text.value);
  if (v === null) { text.classList.add('bad'); return false; }
  chooseDate(p.val, v);
  p.text.value = p.text.dataset.shown = fmtDate(v);
  return true;
}

// Görünen metin kutusunun kendi change olayı kaydeden koda gitmez; okunur, gizli kutudan gider.
document.addEventListener('change', e => {
  if (!e.target.classList || !e.target.classList.contains('dtext')) return;
  e.stopPropagation();
  commitText(e.target);
}, true);
document.addEventListener('input', e => {
  if (e.target.classList && e.target.classList.contains('dtext')) e.target.classList.remove('bad');
}, true);
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !e.target.classList || !e.target.classList.contains('dtext')) return;
  if (!commitText(e.target)) e.preventDefault();       // okunamayan tarihle form gönderilmez
}, true);
// Formda Enter'a basınca change gelmeden gönderilebilir: göndermeden önce yazılanı oku.
document.addEventListener('submit', e => {
  const bad = [...e.target.querySelectorAll('.dtext')].filter(t => !commitText(t));
  if (bad.length) { e.preventDefault(); e.stopImmediatePropagation(); bad[0].focus(); }
}, true);

/* ---------------- takvim açılır kutusu ---------------- */
let dpTarget = null, dpMonth = null;
const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
function dpop() {
  let el = document.getElementById('dpop');
  if (!el) {
    el = document.createElement('div');
    el.id = 'dpop'; el.className = 'dpop'; el.hidden = true;
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Takvim');
    document.body.appendChild(el);
  }
  return el;
}
function paintPop() {
  const el = dpop(), cur = dpTarget.value, today = isoOf(new Date());
  const first = new Date(dpMonth.getFullYear(), dpMonth.getMonth(), 1, 12);
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));   // pazartesiden başla
  let days = '';
  for (let i = 0; i < 42; i++) {
    const d = new Date(start); d.setDate(start.getDate() + i);
    const v = isoOf(d), other = d.getMonth() !== first.getMonth();
    days += `<button type="button" data-dday="${v}" class="${other ? 'oth' : ''}${v === today ? ' tdy' : ''}${v === cur ? ' sel' : ''}">${d.getDate()}</button>`;
  }
  el.innerHTML = `<div class="dpchips"><button type="button" data-dset="+0">Bugün</button><button type="button" data-dset="+1">Yarın</button>
      <button type="button" data-dset="+7">+1 hafta</button><button type="button" data-dset="">Tarihsiz</button></div>
    <div class="dphead"><button type="button" data-dmon="-1" aria-label="Önceki ay">‹</button><b>${MONTHS[first.getMonth()]} ${first.getFullYear()}</b>
      <button type="button" data-dmon="1" aria-label="Sonraki ay">›</button></div>
    <div class="dpgrid">${['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pa'].map(x => `<span>${x}</span>`).join('')}${days}</div>`;
}
function openPop(btn) {
  const p = dateParts(btn);
  dpTarget = p.val;
  const base = p.val.value ? new Date(p.val.value + 'T12:00:00') : new Date();
  dpMonth = new Date(base.getFullYear(), base.getMonth(), 1, 12);
  paintPop();
  const el = dpop(), r = btn.getBoundingClientRect();
  // showModal ile açılan pencere en üst katmandadır, dışındaki her şey arkada ve tıklanamaz kalır:
  // takvim hangi penceredeki kutu için açıldıysa onun içine taşınır.
  (btn.closest('dialog') || document.body).appendChild(el);
  el.hidden = false;
  el.style.top = Math.min(r.bottom + 4, window.innerHeight - 330) + 'px';
  el.style.left = Math.max(8, Math.min(r.right - 280, window.innerWidth - 290)) + 'px';
}
const closePop = () => { const el = document.getElementById('dpop'); if (el) el.hidden = true; dpTarget = null; };
document.addEventListener('click', e => {
  const t = e.target.closest ? e.target : e.target.parentElement;
  const cal = t.closest('[data-dcal]');
  if (cal) { if (dpTarget && dateParts(cal).val === dpTarget) closePop(); else openPop(cal); return; }
  const pop = t.closest('#dpop');
  if (!pop) { if (dpTarget) closePop(); return; }
  const b = t.closest('button');
  if (!b || !dpTarget) return;
  if (b.dataset.dmon) { dpMonth.setMonth(dpMonth.getMonth() + +b.dataset.dmon); paintPop(); return; }
  const target = dpTarget;
  if (b.dataset.dday) { closePop(); chooseDate(target, b.dataset.dday); }
  else if ('dset' in b.dataset) { closePop(); chooseDate(target, b.dataset.dset ? parseDateText(b.dataset.dset) : ''); }
});
// Esc önce yalnız takvimi kapatır; arkasındaki pencere (yarım yazılmış kayıt) açık kalır.
document.addEventListener('keydown', e => { if (e.key === 'Escape' && dpTarget) { e.preventDefault(); closePop(); } });
