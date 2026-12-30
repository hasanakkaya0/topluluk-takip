/* =====================================================================
   Ayarlar › Çöp kutusu ve Son değişiklikler (Faz 1C).

   Çöp kutusunu herkes görür; herkes silmeye yetkili olduğu kaydı geri getirir. Kalıcı silme
   (tek tek ya da şifreyle "tümü") başkanda. Çöpte 30 günü geçen kayıt başkanın uygulaması
   açıldığında kendiliğinden kalıcı silinir (sync-v2.js).
   Son değişiklikler yalnız başkanda; okuma maliyeti olmasın diye düğmeye basınca yüklenir.
   ===================================================================== */
const TRASH_KIND = { tasks: 'Görev', events: 'Etkinlik', sponsors: 'Sponsor', speakers: 'Konuşmacı',
  meetings: 'Toplantı', expenses: 'Harcama', incomes: 'Gelir', people: 'Kişi', config: 'Listeler' };
const FIELD_NAME = { title: 'başlık', due: 'tarih', status: 'durum', assignees: 'kişiler', note: 'not',
  dateRequest: 'tarih talebi', dueWas: 'tarih değişikliği', eventId: 'etkinlik', date: 'tarih', company: 'şirket',
  name: 'ad', unit: 'birim fiyat', qty: 'adet', vat: 'KDV', mail: 'posta adresi' };
const trashEngine = () => (window.Sync && Sync.engine && Sync.engine()) || null;
const recTitle = r => (r && (r.title || r.company || r.name)) || '(adsız)';
const whoName = uid => { const p = data.people.find(x => x.uid && x.uid === uid); return p ? p.name : 'bilinmeyen hesap'; };
// Geri getirme yetkisi silme yetkisiyle aynı (sunucu kuralları da böyle).
function canRestore(col) {
  if (col === 'tasks' || col === 'events' || col === 'people') return isChair();
  if (col === 'expenses' || col === 'incomes') return canEditExpense();
  return true;
}

function renderTrash() {
  const box = $('trashBox');
  if (!box) return;
  const E = trashEngine();
  if (!E || !E.trash) { box.html = '<p class="set-hint">Çöp kutusu bulut bağlıyken görünür.</p>'; return; }
  const list = E.trash();
  if (!list.length) { box.html = '<p class="set-hint">Çöp kutusu boş.</p>'; return; }
  const left = e => Math.max(0, Math.ceil(E.keepDays - (Date.now() - e.at) / 864e5));
  box.html = `<p class="set-hint">Silinenler ${E.keepDays} gün burada bekler, sonra kalıcı silinir.</p>
    <ul class="trash">${list.map(e => `<li>
      <div><b>${esc(recTitle(e.rec))}</b> <span class="pill">${TRASH_KIND[e.col] || e.col}</span>
        <small>${esc(whoName(e.by))} sildi · ${left(e)} gün kaldı</small></div>
      <div class="set-row">
        ${canRestore(e.col) ? `<button type="button" class="btn-ghost sm" data-trash-restore="${e.col}/${e.id}">Geri getir</button>` : ''}
        ${isChair() ? `<button type="button" class="btn-ghost sm danger" data-trash-purge="${e.col}/${e.id}">Kalıcı sil</button>` : ''}
      </div></li>`).join('')}</ul>
    ${isChair() ? '<div class="set-row"><button type="button" class="btn-ghost danger" id="trashAll">Tümünü kalıcı sil</button></div>' : ''}`;
}

$('trashBox').addEventListener('click', e => {
  const E = trashEngine();
  if (!E) return;
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.trashRestore) {
    const [col, id] = b.dataset.trashRestore.split('/');
    if (canRestore(col)) E.restore(col, id);
  } else if (b.dataset.trashPurge && isChair()) {
    const [col, id] = b.dataset.trashPurge.split('/');
    const item = E.trash().find(x => x.col === col && x.id === id);
    if (item) ask(`"${recTitle(item.rec)}" kalıcı silinsin mi? Geri alınamaz.`, () => E.purge([item]).then(renderTrash), { ok: 'Kalıcı sil', danger: true });
  } else if (b.id === 'trashAll' && isChair()) {
    Sync.verify('Çöp kutusundakilerin hepsi kalıcı silinecek. Geri alınamaz, yedekte de kalmaz.').then(ok => {
      if (ok) E.purge(E.trash()).then(renderTrash);
    });
  }
});

/* ---------------- Son değişiklikler (başkan) ---------------- */
let recentN = 0;
const RECENT_STEP = 50;
function shortVal(k, v) {
  if (v === null || v === undefined || v === '') return '—';
  if (k === 'assignees' && Array.isArray(v)) return v.map(id => (data.people.find(p => p.id === id) || {}).name || id).join(', ') || '—';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > 40 ? s.slice(0, 39) + '…' : s;
}
function recentLine(x) {
  const rec = x.col === 'config' ? null
    : (data[x.col] || []).find(r => r.id === x.id) || x.after || x.before
      || ((trashEngine() && trashEngine().trash().find(t => t.col === x.col && t.id === x.id)) || {}).rec;
  const when = new Date(x.at).toLocaleString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const what = x.kind === 'create' ? 'ekledi' : x.kind === 'remove' ? 'sildi' : x.kind === 'restore' ? 'geri getirdi'
    : Object.keys(x.after || {}).map(k => `${FIELD_NAME[k] || k}: ${esc(shortVal(k, (x.before || {})[k]))} → ${esc(shortVal(k, x.after[k]))}`).join(' · ');
  return `<li><small>${when} · ${esc(whoName(x.uid))}</small>
    <div><span class="pill">${TRASH_KIND[x.col] || x.col}</span> <b>${esc(x.col === 'config' ? 'Listeler' : recTitle(rec))}</b></div>
    <div class="set-hint">${what}</div></li>`;
}
function renderRecent() {
  const box = $('recentBox');
  if (!box) return;
  const E = trashEngine();
  if (!E || !E.recent || !isChair()) { box.html = ''; recentN = 0; return; }
  if (!recentN) {
    box.html = `<p class="set-hint">Kim neyi ne zaman değiştirdi; son ${E.keepDays} gün saklanır.</p>
      <div class="set-row"><button type="button" class="btn-ghost" id="recentLoad">Son değişiklikleri göster</button></div>`;
    return;
  }
  E.recent(recentN).then(list => {
    box.html = list.length ? `<ul class="recent">${list.map(recentLine).join('')}</ul>
      ${list.length === recentN ? '<div class="set-row"><button type="button" class="btn-ghost sm" id="recentMore">Daha fazla</button></div>' : ''}`
      : '<p class="set-hint">Henüz kayıtlı değişiklik yok.</p>';
  }, err => { box.html = `<p class="set-hint err">Okunamadı: ${esc((err && err.message) || '')}</p>`; });
}
$('recentBox').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.id === 'recentLoad' || b.id === 'recentMore') { recentN += RECENT_STEP; renderRecent(); }
});
