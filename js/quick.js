// Hızlı ekle penceresi, genel arama ve klavye kısayolları.
// Diğer dosyalardan gelenler: $, data, view, render, save, esc, uid, fmt, personName, eventTitle,
// peopleOpts, optsOf, cfgList, nameOf, TEMPLATES, addTemplateTasks, openEvent, evSel, evTab, mtSel,
// mtTitle, localToday.

// ---------- hızlı ekle ----------
const QKINDS = [['task', 'Görev'], ['meeting', 'Toplantı'], ['event', 'Etkinlik']];
let qKind = 'task';

function qFields() {
  const evOpts = data.events.map(e => `<option value="${e.id}">${esc(e.title)}</option>`).join('');
  if (qKind === 'meeting') return `
    <label class="fld wide"><span>Başlık</span><input type="text" name="title" placeholder="Boş bırakırsan tipi yazılır"></label>
    <label class="fld"><span>Tarih</span>${dateField('name="date"', localToday(), 'Tarih')}</label>
    <label class="fld"><span>Saat</span><input type="time" name="time"></label>
    <label class="fld"><span>Tip</span><select name="typeId">${optsOf('meetingTypes')}</select></label>`;
  if (qKind === 'event') return `
    <label class="fld wide"><span>Etkinlik adı</span><input type="text" name="title" required placeholder="ör. Veri Bilimi Zirvesi"></label>
    <label class="fld"><span>Tarih</span>${dateField('name="date"', '', 'Tarih')}</label>
    <label class="fld"><span>Bitiş (çok günlüyse)</span>${dateField('name="endDate"', '', 'Bitiş')}</label>
    <label class="fld chk2"><input type="checkbox" name="tentative"> Tarih kesin değil</label>
    <label class="fld"><span>Tip</span><select name="type">${optsOf('eventTypes')}</select></label>
    <label class="fld"><span>Şablon</span><select name="tpl">${Object.entries(TEMPLATES)
      .map(([k, t]) => `<option value="${k}">${esc(t.name)}</option>`).join('')}</select></label>`;
  return `
    <label class="fld wide"><span>Ne yapılacak?</span><input type="text" name="title" required placeholder="Görev başlığı"></label>
    <label class="fld"><span>Kim</span><select name="assignee"><option value="">Atanmadı</option>${peopleOpts()}</select></label>
    <label class="fld"><span>Son tarih</span>${dateField('name="due"', '', 'Son tarih')}</label>
    <label class="fld"><span>Etkinlik</span><select name="eventId"><option value="">Etkinliksiz</option>${evOpts}</select></label>`;
}
function openQuick(kind) {
  qKind = kind || 'task';
  $('qKind').html = QKINDS.map(([k, l]) =>
    `<button type="button" data-qk="${k}" aria-selected="${qKind === k}">${l}</button>`).join('');
  if (!$('dlgQuick').open) $('qBody').innerHTML = '';   // yeni açılışta temiz; tür değiştirince yazılan başlık kalır
  $('qBody').html = qFields();
  if (!$('dlgQuick').open) $('dlgQuick').showModal();
  const first = $('qBody').querySelector('input,select');
  if (first) first.focus();
}
$('btnQuick').onclick = () => openQuick('task');
$('qKind').onclick = e => { const b = e.target.closest('[data-qk]'); if (b) openQuick(b.dataset.qk); };
$('qX').onclick = $('qCancel').onclick = () => $('dlgQuick').close();
$('quickForm').onsubmit = e => {
  e.preventDefault();
  const el = e.target.elements, title = el.title.value.trim();
  if (qKind === 'meeting') {
    const m = { id: uid(), title, typeId: el.typeId.value, date: el.date.value, time: el.time.value,
      eventId: '', presentIds: [], agenda: [], notes: '', decisions: [] };
    data.meetings.push(m);
    mtSel = m.id; view = 'meeting';
  } else if (qKind === 'event') {
    const first = cfgList('eventStatuses')[0];
    const ev = { id: uid(), title, date: el.date.value, endDate: el.endDate.value, tentative: el.tentative.checked,
      type: el.type.value, status: first ? first.id : '', note: '', links: [] };
    data.events.push(ev);
    addTemplateTasks(ev, el.tpl.value);
    evSel = ev.id; evTab = 'tasks'; view = 'event';
  } else {
    data.tasks.push(newTask({ title, assignees: el.assignee.value ? [el.assignee.value] : [], due: el.due.value, eventId: el.eventId.value }));
    view = 'all';
  }
  $('dlgQuick').close();
  save();
};

// ---------- genel arama ----------
const norm = s => String(s == null ? '' : s).toLocaleLowerCase('tr');
function findHits(q) {
  const n = norm(q).trim();
  if (!n) return [];
  const has = (...parts) => parts.some(p => norm(p).includes(n));
  const out = [], sub = parts => parts.filter(Boolean).join(' · ');
  data.tasks.forEach(t => {
    if (has(t.title, t.note)) out.push({ k: 'task', id: t.id, lab: 'Görev', t: t.title,
      s: sub([whoNames(t).join(', '), t.due ? fmt(t.due) : '', eventTitle(t.eventId)]) });
  });
  data.events.forEach(ev => {
    if (has(ev.title, ev.note)) out.push({ k: 'event', id: ev.id, lab: 'Etkinlik', t: ev.title,
      s: sub([ev.date ? fmt(ev.date) : '', nameOf('eventTypes', ev.type), nameOf('eventStatuses', ev.status)]) });
  });
  data.meetings.forEach(m => {
    const txt = [(m.decisions || []).map(d => d.text).join(' '), (m.agenda || []).map(a => a.text).join(' ')];
    if (has(mtTitle(m), m.notes, txt[0], txt[1])) out.push({ k: 'meeting', id: m.id, lab: 'Toplantı', t: mtTitle(m),
      s: sub([m.date ? fmt(m.date) : '', m.time, nameOf('meetingTypes', m.typeId)]) });
  });
  data.sponsors.forEach(r => {
    if (has(r.company, r.contact, r.contactInfo, r.offer, r.note)) out.push({ k: 'sponsor', id: r.id,
      lab: 'Sponsor', t: r.company, s: sub([nameOf('sponsorStatuses', r.statusId), r.contact,
        (r.deals || []).map(d => eventTitle(d.eventId)).filter(Boolean).join(', ')]) });
  });
  data.speakers.forEach(r => {
    if (has(r.name, r.company, r.topic, r.contactInfo, r.note)) out.push({ k: 'speaker', id: r.id, ev: r.eventId,
      lab: 'Konuşmacı', t: r.name, s: sub([nameOf('speakerStatuses', r.statusId), r.topic, eventTitle(r.eventId)]) });
  });
  (data.expenses || []).forEach(x => {
    if (has(x.title, x.note)) out.push({ k: 'expense', id: x.id, ev: x.eventId, lab: 'Harcama', t: x.title,
      s: sub([money(expCalc(x).total), eventTitle(x.eventId)]) });
  });
  return out.slice(0, 40);
}
function renderFind() {
  const q = $('findQ').value, hits = findHits(q);
  $('findRes').html = !q.trim()
    ? '<p class="fhint">Görev, etkinlik, toplantı, sponsor ve konuşmacılarda arar.</p>'
    : hits.length
      ? `<ul class="fres">${hits.map((h, i) => `<li><button type="button" data-hit="${i}">
          <span class="fk">${h.lab}</span><span class="ft">${esc(h.t || '(başlıksız)')}</span>
          ${h.s ? `<span class="fs">${esc(h.s)}</span>` : ''}</button></li>`).join('')}</ul>`
      : `<p class="fhint">“${esc(q)}” için sonuç yok.</p>`;
  return hits;
}
function openHit(h) {
  if (!h) return;
  $('dlgFind').close();
  if (h.k === 'event') { openEvent(h.id); return; }
  if (h.k === 'sponsor') { view = 'sponsors'; spQ = h.t || ''; render(); return; }
  if (h.k === 'speaker') { openEvent(h.ev, 'speakers'); return; }
  if (h.k === 'expense') { openEvent(h.ev, 'expenses'); return; }
  if (h.k === 'meeting') { mtSel = h.id; view = 'meeting'; render(); return; }
  // görev: filtreler sıfırlanır ki arananlar listede kesin görünsün, sonra kısa süre vurgulanır
  $('filterPerson').value = ''; $('filterStatus').value = ''; $('filterEvent').value = '';
  view = 'all'; render();
  const li = $('list').querySelector(`li.task[data-id="${h.id}"]`);
  if (!li) return;
  if (li.scrollIntoView) li.scrollIntoView({ block: 'center' });
  li.classList.add('hit');
  setTimeout(() => li.classList.remove('hit'), 1700);
}
function openFind() {
  if (!$('dlgFind').open) $('dlgFind').showModal();
  $('findQ').select();
  renderFind();
}
$('btnFind').onclick = () => openFind();
$('findX').onclick = () => $('dlgFind').close();
$('findQ').oninput = () => renderFind();
$('findForm').onsubmit = e => { e.preventDefault(); openHit(findHits($('findQ').value)[0]); };
$('findRes').onclick = e => {
  const b = e.target.closest('[data-hit]');
  if (b) openHit(findHits($('findQ').value)[Number(b.dataset.hit)]);
};

// ---------- klavye kısayolları ----------
$('btnUndo').onclick = () => undo();
$('btnKeys').onclick = () => $('dlgKeys').showModal();
$('keysX').onclick = $('keysClose').onclick = () => $('dlgKeys').close();
const TABKEY = { 1: 'summary', 2: 'all', 3: 'events', 4: 'meetings', 5: 'cal', 6: 'sponsors', 7: 'dir' };
document.addEventListener('keydown', e => {
  if (e.altKey) return;
  // Esc: nerede olursak olalım bir adım geri. Kutunun içindeyken de çalışmalı, o yüzden
  // "odak bir kutudaysa kısayol yok" kuralının üstünde duruyor. Açık pencereyi tarayıcı
  // kendisi kapatır, ona karışmıyoruz.
  if (e.key === 'Escape') {
    if (document.querySelector('dialog[open]')) return;
    const box = document.activeElement, pop = document.getElementById('dpop');
    if (pop && !pop.hidden) return;                                     // önce takvim kapanır (datefield.js)
    if (box && box.classList && box.classList.contains('dtext')) { e.preventDefault(); box.blur(); return; }
    if (view === 'event') { e.preventDefault(); view = 'events'; render(); return; }
    if (view === 'meeting') { e.preventDefault(); view = 'meetings'; render(); return; }
    if (typeof openTask !== 'undefined' && openTask) { e.preventDefault(); openTask = null; render(); return; }
    return;
  }
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); openFind(); return; }
  if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
    const el = e.target;
    if (el && el.matches && el.matches('input,textarea,[contenteditable]')) return; // yazarken tarayıcıya bırak
    e.preventDefault(); undo(); return;
  }
  if (e.ctrlKey || e.metaKey) return;
  // Kısayol yalnızca hiçbir yazı kutusu seçili değilken çalışır: odak bir kutudaysa tuş oraya
  // aittir. Olayın hedefine değil odağa bakarız; hedef, araya giren bir çizimden sonra gövde olabiliyor.
  const boxed = el => !!el && el.matches && el.matches('input,select,textarea,[contenteditable]');
  if (boxed(e.target) || boxed(document.activeElement)) return;
  if (document.querySelector('dialog[open]')) return;
  // Tarih yazarken araya bir çizim girip odağı düşürürse kalan rakamlar da kısayol olmasın.
  if (typingNow()) return;
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openQuick('task'); }
  else if (e.key === '/') { e.preventDefault(); openFind(); }
  else if (e.key === '?') { e.preventDefault(); $('dlgKeys').showModal(); }
  else if (TABKEY[e.key]) { view = TABKEY[e.key]; render(); }
});
for (const id of ['dlgQuick', 'dlgFind', 'dlgKeys']) {
  $(id).addEventListener('click', e => { if (e.target === $(id)) $(id).close(); });
}
