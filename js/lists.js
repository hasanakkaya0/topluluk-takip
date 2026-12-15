// Ayarlar > Listeler: etkinlik tipleri, durumlar, evreler, sponsor türleri… hepsi içeriden özelleştirilir.
// Kayıtlar listedeki öğeyi id ile tutar; ad değişince eski kayıtlar da yeni adla görünür.
const LISTS = [
  ['committees', 'Komiteler', false],
  ['accounts', 'Hesaplar', false],
  ['meetingTypes', 'Toplantı tipleri', false],
  ['eventTypes', 'Etkinlik tipleri', false],
  ['eventStatuses', 'Etkinlik durumları', true],
  ['phases', 'Etkinlik evreleri', false],
  ['sponsorTypes', 'Sponsorluk paketleri', false],
  ['sponsorAreas', 'Sponsorluk alanları', false],
  ['sponsorContribs', 'Katkı türleri (ne veriyor)', false],
  ['sponsorStatuses', 'Sponsor durumları', true],
  ['speakerStatuses', 'Konuşmacı durumları', true],
  ['pledgeWe', 'Sponsora verdiğimiz sözler (şablon)', false],
  ['pledgeThey', 'Sponsordan beklediklerimiz (şablon)', false],
  ['sponsorTasks', 'Sponsor anlaşınca açılacak görevler (şablon)', false],
  ['speakerTasks', 'Konuşmacı onaylayınca açılacak görevler (şablon)', false]
];
const KIND_LABEL = { open: 'Süreçte', won: 'Olumlu sonuç', lost: 'Olumsuz sonuç' };

// Bir liste öğesini kullanan kayıtlar: [dizi, alan]
const USAGE = {
  meetingTypes: ['meetings', 'typeId'],  eventTypes: ['events', 'type'], eventStatuses: ['events', 'status'], phases: ['tasks', 'phase'],
  accounts: ['expenses', 'payer'], committees: ['people', 'committeeId'],
  sponsorTypes: ['sponsors', 'typeId'], sponsorStatuses: ['sponsors', 'statusId'], speakerStatuses: ['speakers', 'statusId']
};
// Katkı türleri bir kayıtta birden fazla seçilebilir (dizi); diğer listeler tek değerdir.
const DEAL_KEYS = { sponsorTypes: 'typeId', sponsorAreas: 'areaId' };
const dealUses = (field, id) => data.sponsors.filter(sp => (sp.deals || []).some(d => d[field] === id));
const usedBy = (key, id) => (key === 'accounts' ? data.expenses.filter(r => r.payer === 'a:' + id)
    .concat((data.incomes || []).filter(r => r.account === id))
  : key === 'sponsorAreas' ? dealUses('areaId', id)
  : key === 'sponsorTypes' ? data.sponsors.filter(sp => sp.typeId === id).concat(dealUses('typeId', id))
  : key === 'sponsorContribs'
  ? data.sponsors.filter(r => (r.contribIds || []).includes(id) || (r.deals || []).some(d => (d.contribIds || []).includes(id)))
  : USAGE[key] ? data[USAGE[key][0]].filter(r => r[USAGE[key][1]] === id) : []); // şablon listeleri hiçbir kayıtta tutulmaz
const clearUsage = (key, id, r) => {
  if (!USAGE[key] && !DEAL_KEYS[key] && key !== 'sponsorContribs') return;
  if (key === 'accounts') { if ('payer' in r) r.payer = ''; else r.account = ''; }
  else if (DEAL_KEYS[key]) {
    const f = DEAL_KEYS[key];
    if (r[f] === id) r[f] = '';
    (r.deals || []).forEach(d => { if (d[f] === id) d[f] = ''; });
  } else if (key === 'sponsorContribs') {
    r.contribIds = (r.contribIds || []).filter(c => c !== id);
    (r.deals || []).forEach(d => { d.contribIds = (d.contribIds || []).filter(c => c !== id); });
  }
  else r[USAGE[key][1]] = '';
};

const openLists = new Set(); // açık bırakılan listeler (yeniden çizimde korunur)
function renderLists() {
  const box = $('listsBox');
  if (!box) return;
  box.html = LISTS.map(([key, label, hasKind]) => {
    const items = cfgList(key);
    return `<details class="lst" data-list="${key}"${openLists.has(key) ? ' open' : ''}><summary class="ln"><span>${label}</span><span class="lcount">${items.length}</span></summary>
      <ul class="set-list">${items.map((x, i) => `<li class="lrw" data-lid="${x.id}">
        <input type="text" data-lname value="${esc(x.name)}" aria-label="Ad">
        ${hasKind ? `<select data-lkind aria-label="Anlamı">${Object.entries(KIND_LABEL).map(([k, v]) =>
          `<option value="${k}"${x.kind === k ? ' selected' : ''}>${v}</option>`).join('')}</select>` : ''}
        <button type="button" class="mini" data-lmove="-1" aria-label="Yukarı"${i === 0 ? ' disabled' : ''}>↑</button>
        <button type="button" class="mini" data-lmove="1" aria-label="Aşağı"${i === items.length - 1 ? ' disabled' : ''}>↓</button>
        <button type="button" class="mini del" data-ldel aria-label="Sil">✕</button></li>`).join('')}</ul>
      <form class="lstadd"><input type="text" placeholder="Yeni ekle…" required aria-label="Yeni öğe"><button class="btn-ghost sm">Ekle</button></form>
      <div class="lreset"><button type="button" class="btn-ghost sm" data-lreset>Bu listeyi varsayılana döndür</button></div></details>`;
  }).join('');
}

$('listsBox').addEventListener('toggle', e => {
  const k = e.target.dataset && e.target.dataset.list;
  if (k) e.target.open ? openLists.add(k) : openLists.delete(k);
}, true);
const listOf = el => { const k = el.closest('[data-list]').dataset.list; return [k, cfgList(k)]; };
$('listsBox').addEventListener('change', e => {
  const [key, list] = listOf(e.target), item = list.find(x => x.id === e.target.closest('li').dataset.lid);
  if (e.target.hasAttribute('data-lname')) {
    const v = e.target.value.trim();
    if (!v) { renderLists(); return; }
    item.name = v;
  } else if (e.target.hasAttribute('data-lkind')) item.kind = e.target.value;
  else return;
  save();
});
$('listsBox').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.hasAttribute('data-lreset')) {
    if (!isChair()) return;
    const k = b.closest('[data-list]').dataset.list;
    ask('Bu liste varsayılana dönsün mü? Eklediğin ve değiştirdiğin seçenekler gider.', () => { data.config[k] = Store.defaultConfig()[k]; save(); });
    return;
  }
  const [key, list] = listOf(b), li = b.closest('li');
  if (!li) return;
  const i = list.findIndex(x => x.id === li.dataset.lid);
  if (b.hasAttribute('data-lmove')) {
    const j = i + Number(b.dataset.lmove);
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    save();
  } else if (b.hasAttribute('data-ldel')) {
    const item = list[i], used = usedBy(key, item.id);
    const drop = () => {
      used.forEach(r => clearUsage(key, item.id, r));
      const at = list.indexOf(item);
      if (at >= 0) list.splice(at, 1);
      save();
    };
    if (used.length) ask(`“${item.name}” ${used.length} kayıtta kullanılıyor. Silersen o kayıtlarda boş kalır. Silinsin mi?`, drop, { ok: 'Sil', danger: true });
    else drop();
  }
});
$('listsBox').addEventListener('submit', e => {
  e.preventDefault();
  const [key, list] = listOf(e.target), hasKind = LISTS.find(l => l[0] === key)[2];
  const input = e.target.querySelector('input');
  list.push(Object.assign({ id: uid(), name: input.value.trim() }, hasKind ? { kind: 'open' } : {}));
  save();
});
$('btnResetLists').onclick = () => {
  ask('Tüm listeler varsayılana dönsün mü? Eklediğin ve değiştirdiğin seçenekler gider.', () => { data.config = Store.defaultConfig(); save(); });
};
