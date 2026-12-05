// Toplantılar: haftalık / YK toplantıları, gündem, notlar, kararlar ve göreve dönüşen aksiyonlar.
// Aksiyon = tasks[] içinde meetingId taşıyan görev; böylece Görevler, Özet ve Takvim'de de görünür.
// app.js'ten gelenler: data, view, render, save, esc, uid, fmt, dayDiff, byDue, hasPerson, personName, peopleOpts,
// taskItem, cfgList, nameOf, optsOf, evOf, addDays.
let mtSel = null; // açık toplantının id'si

const mtOf = id => data.meetings.find(m => m.id === id);
const mtKey = m => (m.date || '9') + (m.time || '');
const mtTime = m => (m.time ? ' · ' + m.time : '');
const mtTitle = m => m.title || nameOf('meetingTypes', m.typeId) || 'Toplantı';
const mtTitleById = id => { const m = mtOf(id); return m ? mtTitle(m) : ''; };
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const mtTasks = m => data.tasks.filter(t => t.meetingId === m.id);

// Bu toplantıdan önceki (aynı tipteki) toplantılardan açık kalan aksiyonlar
function carryOver(m) {
  const earlier = data.meetings.filter(x => x.id !== m.id && x.typeId === m.typeId && (x.date || '') <= (m.date || '9'));
  const ids = new Set(earlier.map(x => x.id));
  return data.tasks.filter(t => t.status !== 'done' && ids.has(t.meetingId));
}

function renderMeetings() {
  $('mType').innerHTML = optsOf('meetingTypes', $('mType').value);
  if (!$('mDate').value) $('mDate').value = localToday();
  const today = localToday();
  const row = m => {
    const open = mtTasks(m).filter(t => t.status !== 'done').length;
    return `<li><button data-open-meeting="${m.id}">
      <span class="ut">${esc(mtTitle(m))}</span>
      <span class="um"><span class="pill ct">${esc(nameOf('meetingTypes', m.typeId))}</span>
        ${m.date ? `<span class="pill nodate">${fmt(m.date)}${m.time ? ' ' + m.time : ''}${m.date === today ? ' · bugün' : ''}</span>` : ''}
        ${(m.decisions || []).length ? `<span class="pill nodate">${m.decisions.length} karar</span>` : ''}
        ${open ? `<span class="pill soon">${open} açık aksiyon</span>` : ''}</span></button></li>`;
  };
  const up = data.meetings.filter(m => !m.date || m.date >= today).sort((a, b) => mtKey(a).localeCompare(mtKey(b)));
  const past = data.meetings.filter(m => m.date && m.date < today).sort((a, b) => mtKey(b).localeCompare(mtKey(a)));
  const group = (title, list, tint) => `<section class="panel ${tint}"><header><h2>${title}</h2><span class="count">${list.length}</span></header>
    <ul class="upc mt">${list.map(row).join('') || '<li class="hint">Yok.</li>'}</ul></section>`;
  $('meetingList').innerHTML = `<div class="stack">${group('Yaklaşan', up, 't-mint')}${group('Geçmiş', past, 't-butter')}</div>`;
}

function renderMeeting() {
  const m = mtOf(mtSel);
  if (!m) { view = 'meetings'; renderMeetings(); $('viewMeetings').hidden = false; $('viewMeeting').hidden = true; return; }
  const present = new Set(m.presentIds || []);
  const acts = mtTasks(m).sort(byDue), carry = carryOver(m);
  const li = (kind, x) => `<li class="mli" data-kind="${kind}" data-mid="${x.id}"><span>${esc(x.text)}</span>
    <button class="mini del" data-mdel aria-label="Sil">✕</button></li>`;
  const listPanel = (kind, title, tint, items, ph) => `<section class="panel ${tint}"><header><h2>${title}</h2><span class="count">${items.length}</span></header>
    <ul class="mlist">${items.map(x => li(kind, x)).join('') || `<li class="hint">${ph}</li>`}</ul>
    <form class="addrow mform" data-mkind="${kind}"><input name="text" type="text" class="grow" placeholder="Ekle…" required><button class="btn">Ekle</button></form></section>`;
  $('mtDetail').innerHTML = `
    <div class="crumb"><button class="btn-ghost back" data-mback><span aria-hidden="true">←</span> Toplantılar</button></div>
    <section class="panel t-lilac evhead"><header><h2>Toplantı bilgisi</h2><span class="count">${data.people.length ? `${present.size}/${data.people.length} katıldı` : ''}</span></header>
      <div class="fgrid">
        <label class="fld"><span>Başlık</span><input type="text" data-mf="title" value="${esc(m.title || '')}" placeholder="${esc(nameOf('meetingTypes', m.typeId))}"></label>
        <label class="fld"><span>Tarih</span>${dateBox('data-mf', 'date', m.date, 'Tarih')}</label>
        <label class="fld"><span>Saat</span><input type="time" data-mf="time" value="${m.time || ''}"></label>
        <label class="fld"><span>Tip</span><select data-mf="typeId">${optsOf('meetingTypes', m.typeId)}</select></label>
        <label class="fld"><span>İlgili etkinlik</span><select data-mf="eventId"><option value="">Yok</option>${data.events.map(e =>
          `<option value="${e.id}"${e.id === m.eventId ? ' selected' : ''}>${esc(e.title)}</option>`).join('')}</select></label>
      </div>
      <div class="fld wide"><span>Katılım</span><div class="mchips">${data.people.map(p =>
        `<button class="chip" aria-pressed="${present.has(p.id)}" data-mpres="${p.id}">${esc(p.name)}</button>`).join('') || '<span class="hint">Önce Ayarlar › Ekip\'ten kişi ekle.</span>'}</div></div>
    </section>
    ${carry.length ? `<section class="panel t-peach"><header><h2>Önceki toplantılardan açık kalanlar</h2><span class="count">${carry.length}</span></header>
      <ul class="tasks">${carry.sort(byDue).map(t => taskItem(t, true)).join('')}</ul></section>` : ''}
    <div class="grid2">
      ${listPanel('agenda', 'Gündem', 't-blue', m.agenda || [], 'Gündem maddesi yok.')}
      ${listPanel('decisions', 'Kararlar', 't-mint', m.decisions || [], 'Henüz karar yok.')}
    </div>
    <section class="panel t-lilac"><header><h2>Notlar</h2></header>
      <textarea class="mnotes" data-mf="notes" rows="6" placeholder="Toplantı notları…">${esc(m.notes || '')}</textarea></section>
    <section class="panel t-butter"><header><h2>Aksiyonlar</h2><span class="count">${acts.filter(t => t.status !== 'done').length} açık</span></header>
      <form class="addrow top" id="mActForm"><input name="title" type="text" class="grow" placeholder="Aksiyon (görev olarak eklenir)…" required>
        <select name="assignee"><option value="">Atanan kişi</option>${peopleOpts()}</select><input name="due" type="date"><button class="btn">Ekle</button></form>
      <ul class="tasks">${acts.map(t => taskItem(t, false)).join('') || '<li class="hint">Aksiyon yok. Eklediğin her aksiyon Görevler\'e de düşer.</li>'}</ul></section>
    <div class="dangerzone"><span class="hint">Toplantıyı silersen aksiyonlar görev olarak kalır.</span>
      <span><button class="btn-ghost" data-mnext>Sonraki toplantıyı oluştur</button>
      <button class="btn-ghost danger" data-mrm="${m.id}">Toplantıyı sil</button></span></div>`;
}

$('meetingForm').onsubmit = e => {
  e.preventDefault();
  const m = { id: uid(), title: $('mTitle').value.trim(), typeId: $('mType').value, date: $('mDate').value, time: $('mTime').value, eventId: '',
    presentIds: [], agenda: [], notes: '', decisions: [] };
  data.meetings.push(m);
  $('mTitle').value = ''; $('mTime').value = '';
  mtSel = m.id; view = 'meeting'; save();
};

mainEl.addEventListener('click', e => {
  const q = s => e.target.closest(s);
  const op = q('[data-open-meeting]');
  if (op) { mtSel = op.dataset.openMeeting; view = 'meeting'; render(); return; }
  if (view !== 'meeting') return;
  const m = mtOf(mtSel);
  if (!m) return;
  if (q('[data-mback]')) { view = 'meetings'; render(); return; }
  const pr = q('[data-mpres]');
  if (pr) {
    const id = pr.dataset.mpres, s = new Set(m.presentIds || []);
    s.has(id) ? s.delete(id) : s.add(id);
    m.presentIds = [...s]; save(); return;
  }
  const del = q('[data-mdel]');
  if (del) { const r = del.closest('li'); m[r.dataset.kind] = m[r.dataset.kind].filter(x => x.id !== r.dataset.mid); save(); return; }
  if (q('[data-mnext]')) {
    const n = { id: uid(), title: '', typeId: m.typeId, date: m.date ? addDays(m.date, 7) : '', time: m.time || '', eventId: m.eventId || '',
      presentIds: [], agenda: [], notes: '', decisions: [] };
    data.meetings.push(n); mtSel = n.id; save(); return;
  }
  if (q('[data-mrm]') && confirm('Toplantı silinsin mi? Aksiyonlar görev olarak kalır.')) {
    data.tasks.forEach(t => { if (t.meetingId === m.id) t.meetingId = ''; });
    data.meetings = data.meetings.filter(x => x.id !== m.id);
    view = 'meetings'; save();
  }
});
mainEl.addEventListener('change', e => {
  if (view !== 'meeting') return;
  const m = mtOf(mtSel), f = e.target.dataset.mf;
  if (!m || !f || halfTyped(e.target)) return;   // yarım yazılmış yıl
  m[f] = f === 'notes' || f === 'title' ? e.target.value.trim() : e.target.value;
  saveFrom(e.target);
});
mainEl.addEventListener('submit', e => {
  if (view !== 'meeting') return;
  const m = mtOf(mtSel), f = e.target;
  if (!m) return;
  if (f.id === 'mActForm') {
    e.preventDefault();
    data.tasks.push({ id: uid(), title: f.elements.title.value.trim(), assignees: f.elements.assignee.value ? [f.elements.assignee.value] : [], due: f.elements.due.value,
      status: 'todo', eventId: m.eventId || '', meetingId: m.id });
    save();
  } else if (f.dataset.mkind) {
    e.preventDefault();
    const k = f.dataset.mkind;
    (m[k] = m[k] || []).push({ id: uid(), text: f.elements.text.value.trim() });
    save();
  }
});
