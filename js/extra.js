// Rehber: sponsor ve konuşmacı kayıtlarından türeyen kişi / şirket listesi.
// Diğer dosyalardan gelenler: $, data, view, render, esc, nameOf, stClass, eventTitle, norm (quick.js), VIEWS, VIEW_ID.

// ---------- rehber ----------
let dirQ = '', dirFilter = 'all';
const DIR_KINDS = [['all', 'Tümü'], ['sponsors', 'Sponsorlar'], ['speakers', 'Konuşmacılar']];

// Aynı şirket / kişi birden çok etkinlikte geçebilir: tek satırda toplanır.
function dirEntries() {
  const map = new Map();
  const push = (name, o) => {
    const key = norm(name).trim();
    if (!key) return;
    let e = map.get(key);
    if (!e) { e = { name: String(name).trim(), kinds: [], companies: [], people: [], infos: [], recs: [] }; map.set(key, e); }
    if (!e.kinds.includes(o.kind)) e.kinds.push(o.kind);
    for (const [arr, v] of [[e.companies, o.company], [e.people, o.person], [e.infos, o.info]]) {
      const s = String(v == null ? '' : v).trim();
      if (s && !arr.includes(s)) arr.push(s);
    }
    e.recs.push(o.rec);
  };
  data.sponsors.forEach(r => push(r.company, { kind: 'sponsors', person: r.contact, info: r.contactInfo,
    rec: { kind: 'sponsors', eventId: ((r.deals || [])[0] || {}).eventId || '',
      status: nameOf('sponsorStatuses', r.statusId), cls: stClass('sponsorStatuses', r.statusId) } }));
  data.speakers.forEach(r => push(r.name, { kind: 'speakers', company: r.company, info: r.contactInfo,
    rec: { kind: 'speakers', eventId: r.eventId, status: nameOf('speakerStatuses', r.statusId), cls: stClass('speakerStatuses', r.statusId) } }));
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'tr'));
}
function dirShown(all) {
  const n = norm(dirQ).trim();
  return all.filter(e => (dirFilter === 'all' || e.kinds.includes(dirFilter)) &&
    (!n || [e.name, ...e.companies, ...e.people, ...e.infos].some(v => norm(v).includes(n))));
}
// E-posta ve telefonu tıklanır yapar; tanımadığını düz yazı bırakır.
function infoLink(v) {
  const s = String(v).trim();
  if (s.includes('@') && !/\s/.test(s)) return `<a href="mailto:${esc(s)}">${esc(s)}</a>`;
  const tel = s.replace(/[^\d+]/g, '');
  if (tel.length >= 7 && /^[+\d][\d\s()\-./]*$/.test(s)) return `<a href="tel:${esc(tel)}">${esc(s)}</a>`;
  return esc(s);
}
const KIND_ONE = { sponsors: 'Sponsor', speakers: 'Konuşmacı' };
function renderDir() {
  const all = dirEntries(), shown = dirShown(all);
  if ($('dirQ').value !== dirQ) $('dirQ').value = dirQ;
  const counts = { all: all.length, sponsors: all.filter(e => e.kinds.includes('sponsors')).length,
    speakers: all.filter(e => e.kinds.includes('speakers')).length };
  $('dirChips').html = DIR_KINDS.map(([k, l]) =>
    `<button class="chip" aria-pressed="${dirFilter === k}" data-dfilter="${k}">${l}<span class="n">${counts[k]}</span></button>`).join('');
  $('dirCount').textContent = shown.length === all.length ? `${all.length} kayıt` : `${shown.length} / ${all.length} kayıt`;
  $('dirBox').html = shown.length
    ? `<section class="panel t-blue"><ul class="dirlist">${shown.map(e => `<li class="drow">
        <span class="av">${esc(e.name.charAt(0).toLocaleUpperCase('tr'))}</span>
        <div class="dmain"><b class="dn">${esc(e.name)}</b>
          <div class="meta">${e.kinds.map(k => `<span class="pill ev">${KIND_ONE[k]}</span>`).join('')}
            ${e.companies.concat(e.people).map(c => `<span class="pill nodate">${esc(c)}</span>`).join('')}</div>
          <div class="dinfo${e.infos.length ? '' : ' none'}">${e.infos.length
            ? e.infos.map(infoLink).join(' · ') : 'İletişim bilgisi yok'}</div></div>
        <div class="drecs">${e.recs.map(r => `<button class="btn-ghost sm" data-open-event="${r.eventId}" data-open-tab="${r.kind}">
          ${esc(eventTitle(r.eventId) || 'Etkinliksiz')}${r.status ? ` · ${esc(r.status)}` : ''} →</button>`).join('')}</div></li>`).join('')}</ul></section>`
    : `<section class="panel"><div class="empty"><b>${all.length ? 'Aramaya uyan kayıt yok.' : 'Rehber boş.'}</b>
        <span>${all.length ? 'Aramayı değiştir ya da filtreyi Tümü yap.'
          : 'Rehber, etkinliklerdeki sponsor ve konuşmacı kayıtlarından kendiliğinden dolar.'}</span></div></section>`;
}
VIEW_ID.dir = 'Dir';
VIEWS.dir = () => renderDir();
$('tabDir').onclick = () => { view = 'dir'; render(); };
$('dirQ').oninput = () => { dirQ = $('dirQ').value; renderDir(); };
$('dirChips').onclick = e => {
  const b = e.target.closest('[data-dfilter]');
  if (b) { dirFilter = b.dataset.dfilter; renderDir(); }
};


// ---------- sponsorlar (etkinlikten bağımsız) ----------
let spQ = '', spFilter = '', spEvent = '';
// Bir şirketin geçerli (etkinliği silinmemiş) etkinlik bağları
const spDeals = r => (r.deals || []).filter(d => evOf(d.eventId));
// Liste üç öbeğe ayrılır: dönem boyunca süren, tek etkinliğe bağlı, henüz hiçbir yere bağlanmamış.
const SP_GROUPS = [
  ['season', 'Dönem sponsorları', 'Dönem boyunca sürer; ayrıca etkinliklere de bağlanabilir.'],
  ['event', 'Etkinliğe bağlı sponsorlar', 'Yalnızca bağlandıkları etkinlik için geçerli.'],
  ['none', 'Henüz bağlanmamış', 'Ne döneme ne bir etkinliğe bağlı; görüşme sürüyor olabilir.']
];
const spGroup = r => (isSeason(r) ? 'season' : spDeals(r).length ? 'event' : 'none');
function spShown() {
  const n = norm(spQ).trim();
  return data.sponsors.filter(r => (!spFilter || r.statusId === spFilter)
    && (!spEvent || spDeals(r).some(d => d.eventId === spEvent))
    && (!n || [r.company, r.contact, r.contactInfo, r.offer, r.note].some(v => norm(v).includes(n))))
    .sort((a, b) => String(a.company || '').localeCompare(String(b.company || ''), 'tr'));
}
function spRow(r) {
  const deals = spDeals(r);
  const free = Number(r.amount) || 0;                       // etkinliğe bağlı olmayan katkı
  const evSum = deals.reduce((t, d) => t + (Number(d.amount) || 0), 0);
  const total = free + evSum;                               // her tutar yalnızca bir kez
  const pills = (isSeason(r) ? `<span class="pill ct">dönem sponsoru${nameOf('sponsorTypes', r.typeId) ? ' · ' + esc(nameOf('sponsorTypes', r.typeId)) : ''}</span>` : '')
    + deals.map(d => `<button class="pill ev" type="button" data-open-event="${d.eventId}" data-open-tab="sponsors"
        title="Etkinliği aç">${esc(eventTitle(d.eventId))}${nameOf('sponsorTypes', d.typeId) ? ' · ' + esc(nameOf('sponsorTypes', d.typeId)) : ''}${
        Number(d.amount) ? ' · ' + money(d.amount) : ''}</button>`).join('')
    + (free ? `<span class="pill nodate">etkinlik dışı ${money(free)}</span>` : '')
    + (total ? `<span class="pill fc">toplam ${money(total)}</span>` : '')
    + pledgePill(r);
  return recRow('sponsors', r, [r.contact, r.contactInfo], pills);
}
function renderSponsorList() {
  const all = data.sponsors, shown = spShown();
  if ($('spQ').value !== spQ) $('spQ').value = spQ;
  const chip = (attr, on, id, label, n) => `<button class="chip" aria-pressed="${on}" data-${attr}="${id}">${label}<span class="n">${n}</span></button>`;
  $('spChips').html = chip('spf', !spFilter, '', 'Tümü', all.length) + cfgList('sponsorStatuses')
    .filter(st => all.some(r => r.statusId === st.id) || spFilter === st.id)
    .map(st => chip('spf', spFilter === st.id, st.id, esc(st.name), all.filter(r => r.statusId === st.id).length)).join('');
  // Etkinlik çipleri yalnızca bağ varsa çıkar: boş bir sıra kimseye bir şey anlatmaz.
  const evs = data.events.filter(e => all.some(r => spDeals(r).some(d => d.eventId === e.id)));
  $('spEvChips').html = evs.length
    ? chip('spe', !spEvent, '', 'Tüm etkinlikler', all.length) + evs.map(e =>
      chip('spe', spEvent === e.id, e.id, esc(e.title), all.filter(r => spDeals(r).some(d => d.eventId === e.id)).length)).join('')
    : '';
  $('spCount').textContent = `${shown.length}${shown.length === all.length ? '' : ' / ' + all.length}`;
  const groups = SP_GROUPS.map(([key, title, hint]) => [title, hint, shown.filter(r => spGroup(r) === key)]).filter(g => g[2].length);
  $('spBox').html = groups.length
    ? groups.map(([title, hint, rows]) => `<section class="panel t-mint">
        <header><h2>${title}</h2><span class="count">${rows.length}</span></header>
        <p class="hint">${hint}</p>
        <ul class="tasks recs">${rows.map(spRow).join('')}</ul></section>`).join('')
    : `<section class="panel"><div class="empty"><b>${all.length ? 'Aramaya uyan sponsor yok.' : 'Henüz sponsor yok.'}</b>
        <span>${all.length ? 'Aramayı, durumu ya da etkinlik filtresini değiştir.' : 'Şirketi buraya ekle, sonra etkinliklere bağla.'}</span>
        ${all.length ? '' : '<button type="button" class="btn sm" id="spEmptyAdd">+ Sponsor ekle</button>'}</div></section>`;
  const ea = $('spEmptyAdd');
  if (ea) ea.onclick = () => openRec('sponsors');
}
VIEW_ID.sponsors = 'Sponsors';
VIEWS.sponsors = () => renderSponsorList();
$('tabSponsors').onclick = () => { view = 'sponsors'; render(); };
$('btnSpAdd').onclick = () => openRec('sponsors');
$('spQ').oninput = () => { spQ = $('spQ').value; renderSponsorList(); };
$('spChips').onclick = e => {
  const b = e.target.closest('[data-spf]');
  if (b) { spFilter = spFilter === b.dataset.spf ? '' : b.dataset.spf; renderSponsorList(); }
};
$('spEvChips').onclick = e => {
  const b = e.target.closest('[data-spe]');
  if (b) { spEvent = spEvent === b.dataset.spe ? '' : b.dataset.spe; renderSponsorList(); }
};
// Sponsorlar ekranındaki satır işlemleri (etkinlik içindeki akıştan ayrı)
$('spBox').addEventListener('click', e => {
  if (view !== 'sponsors') return;
  const pl = e.target.closest('[data-pledge]');
  if (pl) { openPledge(pl.dataset.pledge); return; }
  const row = e.target.closest('li.rec');
  if (!row) return;
  if (e.target.closest('[data-rec-edit]')) { openRec('sponsors', row.dataset.rid); return; }
  if (e.target.closest('[data-rec-del]'))
    ask('Sponsor silinsin mi? Etkinliklerdeki bağları da gider.', () => { dropWithTasks('sponsors', row.dataset.rid); save(); },
      { ok: 'Sil', danger: true });
});
$('spBox').addEventListener('change', e => {
  if (view !== 'sponsors') return;
  const row = e.target.closest('li.rec');
  if (!row) return;
  const r = data.sponsors.find(x => x.id === row.dataset.rid);
  if (!r) return;
  if (e.target.hasAttribute('data-rec-status')) r.statusId = e.target.value;
  else if (e.target.hasAttribute('data-rec-owner')) r.ownerId = e.target.value;
  else return;
  save();
});
