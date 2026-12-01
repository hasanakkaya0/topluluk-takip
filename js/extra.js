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
    rec: { kind: 'sponsors', eventId: r.eventId, status: nameOf('sponsorStatuses', r.statusId), cls: stClass('sponsorStatuses', r.statusId) } }));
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
  $('dirChips').innerHTML = DIR_KINDS.map(([k, l]) =>
    `<button class="chip" aria-pressed="${dirFilter === k}" data-dfilter="${k}">${l}<span class="n">${counts[k]}</span></button>`).join('');
  $('dirCount').textContent = shown.length === all.length ? `${all.length} kayıt` : `${shown.length} / ${all.length} kayıt`;
  $('dirBox').innerHTML = shown.length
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
