const $ = id => document.getElementById(id);
let data = Store.load();
let view = 'summary';
let sumPerson = ''; // Özet'te kişi filtresi ('' = herkes, '_none' = atanmamış)
const VIEW_ID = { summary: 'Summary', all: 'All', events: 'Events', event: 'Event', meetings: 'Meetings', meeting: 'Meeting', cal: 'Cal' };
const TINTS = ['blue', 'lilac', 'mint', 'peach', 'butter'];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
// Geri al: her kayıttan önceki hâli yığına atar. Kayıt kendiliğinden olduğu için (kaydet düğmesi yok)
// yanlış bir değişikliği geri almanın tek yolu bu. Buluttan veri gelince yığın temizlenir:
// başkasının değişikliğinin üstünden geri gidilmez.
const UNDO_MAX = 25;
let undoStack = [], lastSnap = JSON.stringify(data);
const saveQuiet = () => {          // kaydeder ama ekranı yeniden çizmez
  undoStack.push(lastSnap);
  if (undoStack.length > UNDO_MAX) undoStack.shift();
  lastSnap = JSON.stringify(data);
  Store.save(data);
};
const save = () => { saveQuiet(); render(); };

// Saat kutusu değeri parça parça alır; yazarken rakamlar klavye kısayoluna dönüşmesin diye
// yazmanın hemen ardından kısayollar susar. (Tarihler datefield.js'teki metin kutusunda.)
const typingBox = el => !!el && el.tagName === 'INPUT' && el.type === 'time';
let lastDateKey = 0;               // en son ne zaman bir saat kutusuna yazıldı
const saveFrom = el => { if (typingBox(el)) lastDateKey = Date.now(); save(); };
const typingNow = () => Date.now() - lastDateKey < 1500;
function undo() {
  if (!undoStack.length) return;
  data = Store.normalize(JSON.parse(undoStack.pop()));
  lastSnap = JSON.stringify(data);
  Store.save(data);
  render();
}
function syncMark() { lastSnap = JSON.stringify(data); undoStack = []; }
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s).replace(/[&<>"']/g, c => ESC[c]);
const CHECK = '<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6.5l2.5 2.5 4.5-5"/></svg>';

// ---------- yardımcılar ----------
function dayDiff(due) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.round((new Date(due + 'T00:00:00') - t) / 864e5);
}
const fmt = due => new Date(due + 'T00:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
const fmtY = d => new Date(d + 'T00:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
const personName = id => (data.people.find(p => p.id === id) || {}).name || 'Atanmadı';
const hasPerson = id => data.people.some(p => p.id === id);
// Bir işi birkaç kişi birlikte yapabilir. Eski kayıtta tek id yazıyor olabilir (bulutta kalmış
// veri), ikisini de okuruz. Kişisi silinmiş id'leri de ayıklarız.
const whoIds = t => (Array.isArray(t.assignees) ? t.assignees : (t.assignee ? [t.assignee] : [])).filter(hasPerson);
const isOwner = (t, id) => (id === '_none' ? !whoIds(t).length : whoIds(t).includes(id));
const whoNames = t => whoIds(t).map(personName);
// Kişi rengi: isim kutularını boyar, kimin işi olduğu listede bir bakışta görülür. Seçilmemişse
// addan kararlı bir ton üretilir (aynı kişi hep aynı renk), başkan Ayarlar › Ekip'ten değiştirir.
const AUTO_COLORS = ['#5a4bd1', '#2c7451', '#b53a43', '#995c0b', '#0b717e', '#b3237b', '#3b6771', '#7a4bd1', '#2f6ea8', '#8a6d1f'];
function personColor(id) {
  const p = data.people.find(x => x.id === id);
  if (!p) return '';
  if (p.color) return p.color;
  let h = 0; for (const ch of String(p.name || id)) h = (h * 31 + ch.charCodeAt(0)) % 100000;
  return AUTO_COLORS[h % AUTO_COLORS.length];
}
const whoStyle = id => ` style="--who:${personColor(id)}"`;
// Satırın sol kenarındaki şerit. İsimleri boyamak listeyi alacalı gösteriyordu; renk artık
// yazıda değil, kenarda duran ince bir işaret. Birden fazla sorumluda şerit eşit bölünür.
function stripeStyle(ids) {
  if (!ids.length) return '';
  const cs = ids.map(personColor);
  if (cs.length === 1) return ` style="--stripe:${cs[0]}"`;
  const step = 100 / cs.length;
  const stops = cs.map((c, i) => `${c} ${(i * step).toFixed(1)}% ${((i + 1) * step).toFixed(1)}%`).join(',');
  return ` style="--stripe:linear-gradient(${stops})"`;
}
const eventTitle = id => (data.events.find(e => e.id === id) || {}).title;
const byDue = (a, b) => (a.status === 'done') - (b.status === 'done') || (a.due || '9').localeCompare(b.due || '9');
const peopleOpts = () => data.people.map(p => {
  const c = committeeName(p);
  return `<option value="${p.id}">${esc(p.name)}${c ? ' — ' + esc(c) : ''}</option>`;
}).join('');
const isLate = t => t.status !== 'done' && t.due && dayDiff(t.due) < 0;
// Ayarlar > Listeler'den gelen seçenekler
const cfgList = k => (data.config && data.config[k]) || [];
const nameOf = (k, id) => (cfgList(k).find(x => x.id === id) || {}).name || '';
const isCancelled = ev => kindOf('eventStatuses', ev.status) === 'lost';
const kindOf = (k, id) => (cfgList(k).find(x => x.id === id) || {}).kind || 'open';
const optsOf = (k, cur, blank) => (blank !== undefined ? `<option value="">${blank}</option>` : '') +
  cfgList(k).map(x => `<option value="${x.id}"${x.id === cur ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
const evOf = id => data.events.find(e => e.id === id);
// Yetki üç kademe: başkan (chair) > yönetim kurulu (board) > komite (member).
// Senkron kapalıyken (yalnız bu tarayıcı) her şey açıktır. Açıkken rol, Firestore'daki
// topluluk/roles belgesinden gelir ve güvenlik kuralları da aynı belgeye bakar — yani ekranda
// gizlemek süsleme değil, sunucu da aynı kararı veriyor (bkz. firebase/firestore.rules).
const ROLES = [['chair', 'Başkan'], ['board', 'Yönetim kurulu'], ['member', 'Komite']];
const roleName = r => (ROLES.find(x => x[0] === r) || [])[1] || 'Komite';
// Komite yalnızca "kim nerede çalışıyor" bilgisidir; yetkiyi rol belirler.
const committeeName = p => nameOf('committees', p && p.committeeId);
// Rol önizlemesi: başkan, ekranın bir YK ya da komite üyesine nasıl göründüğünü görebilsin diye.
// Yalnızca bu tarayıcıda ve yalnızca görüntü: sunucu kuralları değişmez, kayıtlar yine başkan olarak yazılır.
let previewRole = '';
const realRole = () => window.TT_ROLE || 'chair';          // senkron yoksa tek kullanıcı: tam yetki
const myRole = () => previewRole || realRole();
const isChair = () => myRole() === 'chair';   // Ayarlar'ın tamamı ve kalıcı silmeler
// YK ile komite şu an aynı yetkide; aradaki fark "her YK kendi komitesinden sorumlu" modeliyle gelecek.
const isBoard = () => myRole() === 'chair' || myRole() === 'board';
// Görev ve harcama yetkileri (Faz 1B). Sunucu kuralları aynı kararı verir (firebase/firestore.rules):
// burada gizlemek kolaylık, asıl engel orada. Önizlemede başkan kendi kişisiyle o rolün gözünden bakar.
const myPid = () => (myPerson() || {}).id || '';
const isOnTask = t => !!myPid() && (whoIds(t).includes(myPid()) || t.createdBy === myPid());
// Düzenleyen: başkan; sorumlular; görevi açan; atanmamış görevde YK.
const canEditTask = t => isChair() || isOnTask(t) || (isBoard() && !whoIds(t).length);
// Kişi ekleyen: başkan ya da görevi düzenleyebilen YK. Komite üyesi kimseyi (kendini de) ekleyemez.
const canAddPeople = t => isChair() || (isBoard() && canEditTask(t));
const canRemovePeople = () => isChair();
const canDeleteTask = () => isChair();
// Son tarih: başkan ve görevi kendisi açan değiştirir; diğerleri talep açar. Açanı bilinmeyen eski görev kilitli.
const dueLocked = t => !isChair() && !(myPid() && t.createdBy === myPid());
// Eklenmiş harcamayı yalnız başkan ve Finans komitesindeki YK değiştirir (eklemek herkese açık).
const canEditExpense = () => isChair() || (myRole() === 'board' && (myPerson() || {}).committeeId === 'finans');
// Bütün görev açılışları buradan geçer: kimin açtığı kaydedilir.
function newTask(fields) {
  const t = Object.assign({ id: uid(), title: '', assignees: [], due: '', status: 'todo', eventId: '' }, fields);
  if (myPid()) t.createdBy = myPid();
  return t;
}
function applyRole() {
  document.body.classList.toggle('not-chair', !isChair());
  document.body.classList.toggle('not-board', !isBoard());
  const bar = $('roleBar');
  if (!bar) return;
  bar.hidden = !previewRole;
  if (previewRole) $('roleBarText').textContent = `${roleName(previewRole)} gözüyle bakıyorsun — yalnızca görünüm, yetkilerin değişmedi`;
}
function setPreview(r) {
  previewRole = realRole() === 'chair' && r !== realRole() ? r : '';
  sumPersonSet = false;      // açılış filtresi role göre yeniden belirlensin
  openTask = null;
  render();
}

function duePill(t) {
  if (!t.due) return '<span class="pill nodate">tarihsiz</span>';
  const d = dayDiff(t.due), f = fmt(t.due);
  if (t.status === 'done') return `<span class="pill nodate">${f}</span>`;
  if (d < 0) return `<span class="pill late">${f} · ${-d} gün gecikti</span>`;
  if (d === 0) return `<span class="pill soon">${f} · bugün</span>`;
  return `<span class="pill ${d <= 3 ? 'soon' : 'nodate'}">${f} · ${d} gün kaldı</span>`;
}

// Bağımlılık: görev beklediği işler bitmeden başlayamaz (yumuşak kural: uyarır, engellemez).
// Bir iş birden fazla işi bekleyebilir; eski veride tek id yazıyor olabilir, ikisini de okuruz.
const depIds = t => (Array.isArray(t.blockedBy) ? t.blockedBy : (t.blockedBy ? [t.blockedBy] : []));
const blockersOf = t => depIds(t).map(id => data.tasks.find(x => x.id === id))
  .filter(b => b && b.status !== 'done');
function depChoices(t) {
  // Döngü koruması: A, B'yi beklerken B de A'yı bekleyemesin (dallanan zincirleri de tarar).
  const loops = c => {
    const seen = new Set();
    const walk = x => {
      if (!x || seen.has(x.id)) return false;
      seen.add(x.id);
      if (x.id === t.id) return true;
      return depIds(x).some(id => walk(data.tasks.find(y => y.id === id)));
    };
    return walk(c);
  };
  const mine = depIds(t);
  return data.tasks.filter(c => c.id !== t.id && (c.eventId || '') === (t.eventId || '')
    && (c.status !== 'done' || mine.includes(c.id)) && !loops(c));
}

// Özet'te satırlar sade: başlık, etiketler, kim. Düzenleme kutuları ancak satıra tıklayınca açılır,
// yoksa ekran yüzlerce açılır listeyle doluyor.
let openTask = null;
function taskItem(t, showEvent, slim, hideDue) {
  const done = t.status === 'done';
  // Yetki: düzenleyemediği görevde kişi yalnız okur (sunucu da aynısını uygular).
  const ed = canEditTask(t), addOk = canAddPeople(t), rmOk = ed && canRemovePeople();
  const chk = `<button class="chk" data-act="toggle" aria-label="Tamamlandı olarak işaretle" title="${ed ? 'Tamamla' : 'Bu görevde değişiklik yetkin yok'}"${ed ? '' : ' disabled'}>${CHECK}</button>`;
  const blk = done ? [] : blockersOf(t), dch = depChoices(t);
  const evT = showEvent && (eventTitle(t.eventId) || (t.meetingId && mtTitleById(t.meetingId)));
  // Sorumlu kutusu "kişi ekle" gibi çalışır: seçilen kişi listeden düşer, rozete dönüşür.
  const mine = whoIds(t), free = data.people.filter(p => !mine.includes(p.id));
  const aopts = `<option value="">${mine.length ? '+ Kişi ekle' : 'Atanmadı'}</option>` + free
    .map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  const whoPills = canEdit => mine.map(id => canEdit
    ? `<button type="button" class="pill who1" data-act="unwho" data-who="${id}"${whoStyle(id)}
        title="Sorumlu — çıkarmak için tıkla">${esc(personName(id))} ✕</button>`
    : `<span class="pill who1"${whoStyle(id)}>${esc(personName(id))}</span>`).join('');
  // Beklenen işler rozet olur. Açık satırda rozet tıklanınca o bağ kalkar; sade satırda
  // satırın kendisi bir düğme olduğu için rozet düğme olamaz, yalnızca yazar.
  const blkPills = canEdit => blk.map(b => canEdit
    ? `<button type="button" class="pill blk" data-act="undep" data-dep="${b.id}"
        title="Bu işin bitmesi bekleniyor — bağı kaldırmak için tıkla">⛓ ${esc(b.title)} bekleniyor ✕</button>`
    : `<span class="pill blk" title="Bu işin bitmesi bekleniyor">⛓ ${esc(b.title)} bekleniyor</span>`).join('');
  const req = t.dateRequest && t.dateRequest.date
    ? `<span class="pill soon" title="${esc(personName(t.dateRequest.by))}: ${esc(t.dateRequest.reason || '')}">tarih talebi bekliyor: ${fmt(t.dateRequest.date)}</span>` : '';
  // hideDue === 'col': Görevler listesinde sade satırın tarihi ayrı, hizalı bir sütunda durur.
  const dueCol = hideDue === 'col' && slim && openTask !== t.id;
  const metaHead = `${t.status === 'doing' ? '<span class="pill doing">yapılıyor</span>' : ''}${hideDue && !(hideDue === 'col' && !dueCol) ? '' : duePill(t)}${req}${
    evT ? `<span class="pill ev">${esc(evT)}</span>` : ''}`;
  const meta = metaHead + blkPills(false);
  const fl = t.id === flashTask ? ' flash' : '';
  if (slim && openTask !== t.id) {
    // Atanmamış işe kişi satırın içinden verilir (dağıtmak için satırı açmaya gerek yok).
    const who = !mine.length && addOk && !done
      ? `<select class="who none" data-act="assignee" title="Bu işi birine ver"><option value="">Kişi ver</option>${free
        .map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>`
      : `<span class="whot${mine.length ? '' : ' none'}">${mine.length ? esc(whoNames(t).slice(0, 2).join(', ') + (mine.length > 2 ? ' +' + (mine.length - 2) : '')) : 'Atanmadı'}</span>`;
    return `<li class="task slim${done ? ' done' : ''}${fl}" data-id="${t.id}"${stripeStyle(mine)}>
      ${chk}
      <button type="button" class="tx" data-topen title="Düzenlemek için aç">
        <span class="tt">${esc(t.title)}</span>${meta ? `<span class="meta">${meta}</span>` : ''}
        ${t.note ? `<span class="note">${esc(t.note.split('\n')[0])}</span>` : ''}</button>
      ${dueCol ? `<span class="tdue">${duePill(t)}</span>` : ''}${who}</li>`;
  }
  const tx = `<div class="tx"><span class="tt">${esc(t.title)}</span>
      <div class="meta">${whoPills(rmOk) + metaHead + blkPills(ed)}</div>
      ${t.note ? `<div class="note">${esc(t.note)}</div>` : ''}</div>`;
  if (!ed) return `<li class="task ro${done ? ' done' : ''}${slim ? ' opened' : ''}${fl}" data-id="${t.id}"${stripeStyle(mine)}>
    ${chk}${tx}</li>`;
  return `<li class="task${done ? ' done' : ''}${slim ? ' opened' : ''}${fl}" data-id="${t.id}"${stripeStyle(mine)}>
    ${chk}${tx}
    ${addOk ? `<select class="who${mine.length ? '' : ' none'}" data-act="assignee" title="Sorumlu ekle">${aopts}</select>` : ''}
    <div class="tact">
      ${t.eventId ? `<select data-act="phase" class="ph" title="Evre">${optsOf('phases', t.phase, 'Evresiz')}</select>` : ''}
      ${(() => {   // seçim listesi "ekle" gibi çalışır: seçilen iş rozete döner, listeden düşer
        const mine = depIds(t), free = dch.filter(c => !mine.includes(c.id));
        if (!free.length) return mine.length ? '' : '';
        return `<select data-act="dep" class="ph" title="Bağımlılık: bu görev hangi işlerin bitmesini bekliyor?">
          <option value="">${mine.length ? '⛓ Bir iş daha ekle' : '⛓ Bağımsız'}</option>${
          free.map(c => `<option value="${c.id}">${esc(c.title)}</option>`).join('')}</select>`;
      })()}
      ${!dueLocked(t) ? dateBox('data-act', 'due', t.due, 'Son tarih')
        : req ? '' : '<button type="button" class="dreq" data-act="datereq" title="Son tarihi başkan değiştirir: yeni tarihi ve gerekçeni gönder">Tarih iste</button>'}
      <button data-act="doing" class="${t.status === 'doing' ? 'on' : ''}" title="Yapılıyor">▶</button>
      <button data-act="note" title="Not">✎</button>
      ${canDeleteTask() ? '<button class="del" data-act="del" title="Sil">✕</button>' : ''}
    </div></li>`;
}

// ---------- üst başlık ----------
function renderHead() {
  const now = new Date();
  if (view === 'event' && evOf(evSel)) {
    const ev = evOf(evSel);
    $('dhTitle').textContent = ev.title;
    $('dhSub').textContent = [nameOf('eventTypes', ev.type), nameOf('eventStatuses', ev.status)].filter(Boolean).join(' · ');
  } else if (view === 'meeting' && mtOf(mtSel)) {
    const m = mtOf(mtSel);
    $('dhTitle').textContent = mtTitle(m);
    $('dhSub').textContent = [nameOf('meetingTypes', m.typeId), m.date ? fmt(m.date) + (m.time ? ' ' + m.time : '') : ''].filter(Boolean).join(' · ');
  } else if (view === 'sponsors') {
    $('dhTitle').textContent = 'Sponsorlar';
    $('dhSub').textContent = 'dönem boyunca; etkinliklere bağlanır';
  } else if (view === 'dir') {
    $('dhTitle').textContent = 'Rehber';
    $('dhSub').textContent = 'sponsor ve konuşmacı kayıtlarından';
  } else if (view === 'cal') {
    $('dhTitle').textContent = cal.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
    $('dhSub').textContent = cal.getMonth() === now.getMonth() && cal.getFullYear() === now.getFullYear() ? 'bu ay' : '';
  } else {
    $('dhTitle').textContent = now.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long' });
    $('dhSub').textContent = now.toLocaleDateString('tr-TR', { weekday: 'long' }) + ', ' + now.getFullYear() + ' · bugün';
  }
  $('calNavBtns').hidden = view !== 'cal';
  const open = data.tasks.filter(t => t.status !== 'done');
  const late = open.filter(isLate).length;
  const week = open.filter(t => t.due && dayDiff(t.due) >= 0 && dayDiff(t.due) <= 7).length;
  const none = open.filter(t => isOwner(t, '_none')).length;
  $('dhStat').html = `açık <b>${open.length}</b> · gecikmiş <b${late ? ' class="bad"' : ''}>${late}</b> · bu hafta <b>${week}</b>` +
    (none ? ` · atanmamış <b class="warn">${none}</b>` : '');
}

// ---------- özet ----------
// Hangi kişi kaydı benim: hesap kodu Ayarlar › Ekip'te bağlandıysa bulunur.
const myPerson = () => data.people.find(p => p.uid && p.uid === window.TT_UID);
let sumPersonSet = false, sumPersonFor = '';
function renderSummary() {
  // Başkan ekibin tamamıyla, diğerleri kendi işleriyle açılır. Rol ya da kişi kaydı sonradan
  // gelirse (giriş, ilk yükleme) açılış filtresi bir kez daha belirlenir.
  const me = myPerson(), forWho = myRole() + '|' + (me ? me.id : '');
  if (!sumPersonSet || forWho !== sumPersonFor) {
    sumPerson = isChair() || !me ? '' : me.id;
    sumPersonSet = true; sumPersonFor = forWho;
  }
  if (sumPerson && sumPerson !== '_none' && !hasPerson(sumPerson)) sumPerson = '';
  const open = data.tasks.filter(t => t.status !== 'done');
  const unassigned = open.filter(t => isOwner(t, '_none'));

  const chip = (id, label, n, cls) =>
    `<button class="chip${cls || ''}" aria-pressed="${sumPerson === id}" data-sperson="${id}">${label}<span class="n">${n}</span></button>`;
  const chips = chip('', 'Herkes', open.length) +
    (unassigned.length ? chip('_none', 'Atanmamış', unassigned.length, ' warn') : '') +
    data.people.map(p => {
      const n = open.filter(t => isOwner(t, p.id)).length;
      return chip(p.id, esc(p.name), n, n ? '' : ' zero');
    }).join('');

  const shown = open.filter(t => !sumPerson || isOwner(t, sumPerson));
  const MAXROW = 5;                       // Özet özetler: fazlası Görevler sekmesinde
  const oneEvent = new Set(data.tasks.map(t => t.eventId || '')).size <= 1;
  const groups = [
    ['Gecikenler', 'peach', shown.filter(isLate), false],
    ['Bugün', 'blue', shown.filter(t => t.due && dayDiff(t.due) === 0 && !isLate(t)), true],
    ['Bu hafta', 'blue', shown.filter(t => t.due && dayDiff(t.due) > 0 && dayDiff(t.due) <= 7), false],
    ['Sonra', 'lilac', shown.filter(t => t.due && dayDiff(t.due) > 7), false],
    ['Tarihsiz', 'butter', shown.filter(t => !t.due), true]   // grubun adı zaten "tarihsiz" diyor
  ].filter(g => g[2].length);
  const sections = groups.map(([title, tint, ts, hideDue]) => {
    const list = ts.sort(byDue), more = list.length - MAXROW;
    return `<section class="panel grp t-${tint}"><header>
      <h2>${title}</h2>
      <span class="count">${list.length}</span></header>
      <ul class="tasks">${list.slice(0, MAXROW).map(t => taskItem(t, !oneEvent, true, hideDue)).join('')}</ul>
      ${more > 0 ? `<div class="addrow"><button type="button" class="btn-ghost sm" data-goto="all">${more} tane daha · hepsini gör →</button></div>` : ''}</section>`;
  }).join('') ||
    `<section class="panel t-lilac"><div class="empty"><b>${sumPerson ? 'Bu kişinin açık işi yok.' : 'Açık iş yok.'}</b>
      <span>${sumPerson ? 'Başka bir kişi seç ya da Herkes\'e dön.' : 'İlk görevi buradan ekleyebilirsin.'}</span>${sumPerson ? '' : '<button type="button" class="btn sm" data-quick="task">+ Görev ekle</button>'}</div></section>`;

  const evs = data.events.filter(e => e.date && !e.archived && dayDiff(e.endDate && e.endDate > e.date ? e.endDate : e.date) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
  const evHtml = evs.map(ev => {
    const ts = data.tasks.filter(t => t.eventId === ev.id);
    const done = ts.filter(t => t.status === 'done').length;
    const d = dayDiff(ev.date);
    const dt = new Date(ev.date + 'T00:00:00');
    return `<li><button data-open-event="${ev.id}">
      <span class="ud"><b>${dt.getDate()}</b>${dt.toLocaleDateString('tr-TR', { month: 'short' })}</span>
      <span class="ut"><span class="utt">${esc(ev.title)}</span><span class="pill fc">${done}/${ts.length}</span>
        ${ts.length ? `<span class="bar thin"><i style="width:${Math.round(done / ts.length * 100)}%"></i></span>` : ''}</span>
      <span class="ul${d <= 7 ? ' soon' : ''}">${d < 0 ? 'sürüyor' : d === 0 ? 'bugün' : d + ' gün'}</span></button></li>`;
  }).join('');

  const today = dkey(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
  const mts = data.meetings.filter(m => m.date && m.date >= today).sort((a, b) => mtKey(a).localeCompare(mtKey(b))).slice(0, 3);
  const mtHtml = mts.map(m => {
    const d = dayDiff(m.date), dt = new Date(m.date + 'T00:00:00');
    return `<li><button data-open-meeting="${m.id}">
      <span class="ud"><b>${dt.getDate()}</b>${dt.toLocaleDateString('tr-TR', { month: 'short' })}</span>
      <span class="ut"><span class="utt">${esc(mtTitle(m))}</span><span class="pill ct">${esc(nameOf('meetingTypes', m.typeId))}</span>${m.time ? `<span class="pill nodate">${m.time}</span>` : ''}</span>
      <span class="ul${d <= 1 ? ' soon' : ''}">${d === 0 ? 'bugün' : d === 1 ? 'yarın' : d + ' gün'}</span></button></li>`;
  }).join('');


  // Takip tarihi yaklaşan / geçen sponsor ve konuşmacılar (süreçteki kayıtlar)
  const fu = [
    ...data.sponsors.map(r => ({ r, kind: 'sponsors', label: r.company, what: 'Sponsor', sk: 'sponsorStatuses' })),
    ...data.speakers.map(r => ({ r, kind: 'speakers', label: r.name, what: 'Konuşmacı', sk: 'speakerStatuses' }))
  ].filter(x => x.r.nextDate && kindOf(x.sk, x.r.statusId) === 'open' && dayDiff(x.r.nextDate) <= 7
    && (x.kind === 'sponsors' || (evOf(x.r.eventId) && !evOf(x.r.eventId).archived)))
    .sort((a, b) => a.r.nextDate.localeCompare(b.r.nextDate));
  const fuHtml = fu.length ? `<section class="panel t-peach"><header><h2>Takip bekleyenler</h2><span class="count">${fu.length}</span></header>
    <ul class="upc">${fu.map(x => {
      const d = dayDiff(x.r.nextDate), dt = new Date(x.r.nextDate + 'T00:00:00');
      return `<li><button ${x.kind === 'sponsors' ? 'data-goto="sponsors"' : `data-open-event="${x.r.eventId}" data-open-tab="${x.kind}"`}>
        <span class="ud"><b>${dt.getDate()}</b>${dt.toLocaleDateString('tr-TR', { month: 'short' })}</span>
        <span class="ut"><span class="utt">${esc(x.label || '—')}</span><span class="pill ev">${x.what}</span></span>
        <span class="ul${d <= 0 ? ' soon' : ''}">${d < 0 ? -d + ' gün gecikti' : d === 0 ? 'bugün' : d + ' gün'}</span></button></li>`;
    }).join('')}</ul></section>` : '';
  // Geri alınacak harcamalar: Teknokent'ten ya da topluluktan geri istenecek tutarlar.
  const claims = (data.expenses || []).filter(x => x.claimFrom && x.claimState !== 'alindi'
    && evOf(x.eventId) && !evOf(x.eventId).archived);
  const claimTotal = claims.reduce((t, x) => t + expCalc(x).total, 0);
  const claimHtml = claims.length && isChair() ? `<section class="panel t-butter"><header><h2>Geri alınacaklar</h2>
      <span class="count">${money(claimTotal)}</span></header>
    <ul class="clms">${claims.sort((a, b) => (a.date || '').localeCompare(b.date || '')).map(x => `<li>
      <button class="clm" data-open-event="${x.eventId}" data-open-tab="expenses">
        <span class="ct">${esc(x.title || '—')}</span>
        <span class="pill ${x.claimState === 'istendi' ? 'soon' : 'late'}">${x.claimState === 'istendi' ? 'istendi' : 'istenmedi'}</span>
        <span class="pill ev">${esc(payerName(x.claimFrom))}</span>
        <b class="amt">${money(expCalc(x).total)}</b></button></li>`).join('')}</ul></section>` : '';

  // Başkan için: kimseye verilmemiş işler tek kart hâlinde, en üstte
  const unassignedHtml = isChair() && unassigned.length ? `<section class="panel t-peach warncard">
    <div class="wc"><div><b>${unassigned.length} iş kimseye verilmedi</b>
      <span>Sahibi olmayan iş ilerlemiyor; dağıtılması gerekiyor.</span></div>
      <button type="button" class="btn sm" data-goto="all" data-filter="_none">Dağıt &rarr;</button></div></section>` : '';

  // Başkan için: hangi etkinlik geride
  const liveEvents = data.events.filter(e => !e.archived)
    .sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  const evBreak = isChair() && liveEvents.length ? `<section class="panel t-lilac"><header><h2>Etkinlik kırılımı</h2>
      <span class="count">${liveEvents.length}</span></header>
    <ul class="clms">${liveEvents.map(ev => {
      const ts = data.tasks.filter(t => t.eventId === ev.id), op = ts.filter(t => t.status !== 'done');
      const un = op.filter(t => isOwner(t, '_none')).length, lt = op.filter(isLate).length;
      const pct = ts.length ? Math.round((ts.length - op.length) / ts.length * 100) : 0;
      return `<li><button class="clm" data-open-event="${ev.id}">
        <span class="ct">${esc(ev.title)}</span>
        <span class="pill nodate">${op.length} açık</span>
        ${un ? `<span class="pill soon">${un} sahipsiz</span>` : ''}
        ${lt ? `<span class="pill late">${lt} gecikmiş</span>` : ''}
        <b class="amt">%${pct}</b></button></li>`;
    }).join('')}</ul></section>` : '';

  // Başkan için: karar bekleyen işler (para dışındakiler)
  const tent = liveEvents.filter(e => e.tentative && e.date && dayDiff(e.date) >= 0 && dayDiff(e.date) <= 60);
  const halfPledge = data.sponsors.filter(sp => {
    const all = (sp.weOwe || []).concat(sp.theyOwe || []);
    return all.length && all.some(x => !x.done) && (sp.deals || []).some(d => {
      const ev = evOf(d.eventId);
      return ev && !ev.archived && ev.date && dayDiff(ev.date) >= 0;
    });
  });
  const decideHtml = isChair() && (tent.length || halfPledge.length) ? `<section class="panel t-butter">
    <header><h2>Karar bekleyenler</h2><span class="count">${tent.length + halfPledge.length}</span></header>
    <ul class="clms">${tent.map(e => `<li><button class="clm" data-open-event="${e.id}">
        <span class="ct">${esc(e.title)}</span><span class="pill soon">tarih hâlâ kesin değil</span>
        <b class="amt">${fmt(e.date)}</b></button></li>`).join('')}
      ${halfPledge.map(sp => {
        const all = (sp.weOwe || []).concat(sp.theyOwe || []);
        return `<li><button class="clm" data-goto="sponsors">
          <span class="ct">${esc(sp.company)}</span><span class="pill late">taahhütler yarım</span>
          <b class="amt">${all.filter(x => x.done).length}/${all.length}</b></button></li>`;
      }).join('')}</ul></section>` : '';

  // Başkan için: tarih talepleri ve kendi açtığı işin tarihini değiştirenler
  const reqs = isChair() ? data.tasks.filter(t => t.dateRequest && t.dateRequest.date) : [];
  const approveHtml = reqs.length ? `<section class="panel t-peach"><header><h2>Onayını bekleyenler</h2>
      <span class="count">${reqs.length}</span></header>
    <ul class="clms">${reqs.map(t => `<li class="dreqrow">
      <div class="ct"><b>${esc(t.title)}</b>
        <span class="sub">${esc(personName(t.dateRequest.by))} · ${t.due ? fmt(t.due) : 'tarihsiz'} → <b>${fmt(t.dateRequest.date)}</b></span>
        ${t.dateRequest.reason ? `<span class="note">${esc(t.dateRequest.reason)}</span>` : ''}</div>
      <button class="btn sm" data-dreq-ok="${t.id}">Onayla</button>
      <button class="btn-ghost sm" data-dreq-no="${t.id}">Reddet</button></li>`).join('')}</ul></section>` : '';
  const moved = isChair() ? data.tasks.filter(t => t.dueWas) : [];
  const movedHtml = moved.length ? `<section class="panel t-butter"><header><h2>Tarihi değişen işler</h2>
      <span class="count">${moved.length}</span></header>
    <ul class="clms">${moved.map(t => `<li class="dreqrow">
      <div class="ct"><b>${esc(t.title)}</b>
        <span class="sub">${esc(personName(t.dueWas.by))} · ${t.dueWas.date ? fmt(t.dueWas.date) : 'tarihsiz'} → <b>${t.due ? fmt(t.due) : 'tarihsiz'}</b></span></div>
      <button class="btn-ghost sm" data-duewas-ok="${t.id}">Gördüm</button></li>`).join('')}</ul></section>` : '';

  // Üye için: başkasının beklediği kendi işleri
  const mine = sumPerson && sumPerson !== '_none' ? sumPerson : '';
  const blocking = mine ? open.filter(t => isOwner(t, mine)
    && data.tasks.some(o => depIds(o).includes(t.id) && o.status !== 'done')) : [];
  const blockHtml = !isChair() && blocking.length ? `<section class="panel t-peach"><header><h2>Bana bağımlı işler</h2>
      <span class="count">${blocking.length}</span></header>
    <ul class="clms">${blocking.map(t => {
      const waiting = data.tasks.filter(o => depIds(o).includes(t.id) && o.status !== 'done').length;
      return `<li><button class="clm" data-goto="all">
        <span class="ct">${esc(t.title)}</span><span class="pill blk">${waiting} iş bekliyor</span></button></li>`;
    }).join('')}</ul></section>` : '';

  // KPI şeridi: tek bakışta durum; tıklayınca ilgili yere gider
  const lateN = open.filter(isLate).length, weekN = open.filter(t => t.due && dayDiff(t.due) >= 0 && dayDiff(t.due) <= 7).length;
  const kpi = (go, k, v, s, cls) => `<button class="kpi" ${go}><span class="k">${k}</span><span class="v${cls ? ' ' + cls : ''}">${v}</span><span class="s">${s}</span></button>`;
  const ne = evs[0], nm = mts[0];
  const kpisHtml = `<div class="kpis">
    ${kpi('data-goto="all"', 'Açık görev', open.length, unassigned.length ? `${unassigned.length} atanmamış` : 'hepsi atanmış')}
    ${kpi('data-goto="all"', 'Gecikmiş', lateN, lateN ? 'hemen bakılacak' : 'gecikme yok ✓', lateN ? 'bad' : 'ok')}
    ${kpi('data-goto="cal"', 'Bu hafta', weekN, '7 gün içinde bitecek')}
    ${ne ? kpi(`data-open-event="${ne.id}"`, 'Sıradaki etkinlik', dayDiff(ne.date) === 0 ? 'bugün' : dayDiff(ne.date) + ' gün', esc(ne.title)) : kpi('data-goto="events"', 'Sıradaki etkinlik', '—', 'tarihli etkinlik yok')}
    ${nm ? kpi(`data-open-meeting="${nm.id}"`, 'Sıradaki toplantı', dayDiff(nm.date) === 0 ? 'bugün' : dayDiff(nm.date) === 1 ? 'yarın' : dayDiff(nm.date) + ' gün', esc(mtTitle(nm))) : kpi('data-goto="meetings"', 'Sıradaki toplantı', '—', 'planlı toplantı yok')}
  </div>`;
  $('summaryBox').html = `${kpisHtml}${unassignedHtml}<div class="chips" style="margin-bottom:18px">${chips}</div>
    <div class="grid2">
      <div class="col">${sections}</div>
      <div class="col">
        ${approveHtml}
        ${movedHtml}
        ${evHtml ? `<section class="panel t-butter"><header><h2>Yaklaşan etkinlikler</h2><span class="count">${evs.length}</span></header><ul class="upc">${evHtml}</ul></section>` : ''}
        ${mtHtml ? `<section class="panel t-blue"><header><h2>Yaklaşan toplantılar</h2><span class="count">${mts.length}</span></header><ul class="upc">${mtHtml}</ul></section>` : ''}
        ${blockHtml}
        ${evBreak}
        ${decideHtml}
        ${claimHtml}
        ${fuHtml}
      </div>
    </div>`;
}

// ---------- görevler ----------
let pendingFilter = null;   // Özet'ten gelen "şunu göster" isteği
// Görevler ekranı (Hasan, 15 Aralık): açılışta tarihe göre gruplu; kişiye ya da etkinliğe göre bir tıkla.
// "Daha sonra" ve "Tamamlananlar" kapalı başlar; her grup başlığına tıklayınca açılıp kapanır.
const TG_MODES = [['date', 'Tarihe göre'], ['person', 'Kişiye göre'], ['event', 'Etkinliğe göre']];
const TG_KEY = 'toplulukTakip.taskGroup';
let taskGroup = (() => { try { return localStorage.getItem(TG_KEY) || 'date'; } catch (e) { return 'date'; } })();
const TG_SHUT = ['later', 'done'];
const tgToggled = new Set();     // kullanıcının açıp kapattığı gruplar (mod:anahtar)
const tgClosed = key => TG_SHUT.includes(key) !== tgToggled.has(taskGroup + ':' + key);
let flashTask = null;            // yeni eklenen görev: bir kez parlar, ekran ona kayar
const DATE_GROUPS = [['late', 'Gecikmiş'], ['soon', 'Bugün – yarın'], ['week', 'Bu hafta'], ['next', 'Gelecek hafta'],
  ['later', 'Daha sonra'], ['nodate', 'Tarihsiz']];
const dateGroupOf = t => {
  if (!t.due) return 'nodate';
  const d = dayDiff(t.due);
  return d < 0 ? 'late' : d <= 1 ? 'soon' : d <= 7 ? 'week' : d <= 14 ? 'next' : 'later';
};
function taskGroups(tasks) {
  const open = tasks.filter(t => t.status !== 'done');
  let groups;
  if (taskGroup === 'person') {
    groups = [{ key: '_none', name: 'Atanmamış', warn: true, list: open.filter(t => !whoIds(t).length) }]
      .concat(data.people.map(p => ({ key: p.id, name: p.name, list: open.filter(t => whoIds(t).includes(p.id)) })));
  } else if (taskGroup === 'event') {
    groups = [...data.events].sort((x, y) => (x.date || '9999').localeCompare(y.date || '9999'))
      .map(ev => ({ key: ev.id, name: ev.title, list: open.filter(t => t.eventId === ev.id) }))
      .concat([{ key: '_none', name: 'Etkinliksiz', list: open.filter(t => !t.eventId || !evOf(t.eventId)) }]);
  } else {
    groups = DATE_GROUPS.map(([key, name]) => ({ key, name, bad: key === 'late', list: open.filter(t => dateGroupOf(t) === key) }));
  }
  groups.push({ key: 'done', name: 'Tamamlananlar', list: tasks.filter(t => t.status === 'done') });
  return groups.filter(g => g.list.length);
}
function renderAll() {
  const curA = $('fAssignee').value, curF = $('filterPerson').value, curE = $('fEvent').value, curFE = $('filterEvent').value;
  const evOpts = data.events.map(e => `<option value="${e.id}">${esc(e.title)}</option>`).join('');
  $('fAssignee').html = '<option value="">Atanan kişi</option>' + peopleOpts();
  $('filterPerson').html = '<option value="">Herkes</option><option value="_none">Atanmamış</option>' + peopleOpts();
  $('fEvent').html = '<option value="">Etkinliksiz</option>' + evOpts;
  $('filterEvent').html = '<option value="">Tüm etkinlikler</option><option value="none">Sadece etkinliksiz</option>' + evOpts;
  $('fAssignee').value = curA; $('filterPerson').value = curF; $('fEvent').value = curE; $('filterEvent').value = curFE;
  if (pendingFilter !== null) {
    $('filterPerson').value = pendingFilter; $('filterStatus').value = ''; $('filterEvent').value = '';
    pendingFilter = null;
  }

  const fp = $('filterPerson').value, fs = $('filterStatus').value, fe = $('filterEvent').value;
  const tasks = data.tasks.filter(t => (!fp || isOwner(t, fp)) && (!fs || t.status === fs) &&
    (!fe || (fe === 'none' ? !t.eventId : t.eventId === fe))).sort(byDue);
  $('tGroupOpts').html = TG_MODES.map(([k, l]) =>
    `<button type="button" class="opt" data-tgmode="${k}" aria-pressed="${taskGroup === k}">${l}</button>`).join('');
  const groups = taskGroups(tasks);
  $('list').html = groups.length ? groups.map(g => {
    // Yeni eklenen ya da şu an düzenlenen görev kapalı bir gruba düştüyse (ör. tarihi ileri alındı)
    // gözden kaybolmasın: o grup açılır.
    const closed = tgClosed(g.key) && !g.list.some(t => t.id === flashTask || t.id === openTask);
    if (!closed && tgClosed(g.key)) tgToggled.add(taskGroup + ':' + g.key);
    return `<li class="tgroup${g.bad ? ' bad' : ''}${g.warn ? ' warn' : ''}" data-tgroup="${g.key}"><button type="button" aria-expanded="${!closed}">
      <span class="tgarrow" aria-hidden="true">▸</span><span class="tgname">${esc(g.name)}</span><span class="n">${g.list.length}</span></button></li>` +
      (closed ? '' : g.list.map(t => taskItem(t, taskGroup !== 'event', true, 'col')).join(''));
  }).join('') : '<li class="empty"><b>Görev yok.</b><span>Yukarıdan ekleyebilirsin.</span></li>';
  if (flashTask) {
    const li = $('list').querySelector(`li.task[data-id="${flashTask}"]`);
    if (li && li.scrollIntoView) li.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    flashTask = null;
  }
  const open = data.tasks.filter(t => t.status !== 'done');
  $('summary').textContent = `${open.length} açık · ${open.filter(isLate).length} gecikmiş`;
}

// ---------- takvim ----------
let cal = (() => { const d = new Date(); d.setDate(1); return d; })();
// Çok günlü etkinlik başlangıç ile bitiş arasındaki her günde görünür.
const onDay = (e, k) => !!e.date && k >= e.date && k <= (e.endDate && e.endDate > e.date ? e.endDate : e.date);
const dkey = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
let calSel = null; // takvimde seçili gün (YYYY-MM-DD)
const MAXCHIP = 3;
function renderCal() {
  const y = cal.getFullYear(), m = cal.getMonth(), cur = $('calPerson').value;
  $('calPerson').html = '<option value="">Herkes</option>' + peopleOpts();
  $('calPerson').value = cur;
  const fp = $('calPerson').value;
  const n = new Date(), today = dkey(n.getFullYear(), n.getMonth(), n.getDate());
  const prefix = dkey(y, m, 1).slice(0, 7);
  if (!calSel || !calSel.startsWith(prefix)) calSel = today.startsWith(prefix) ? today : dkey(y, m, 1);
  const first = (new Date(y, m, 1).getDay() + 6) % 7;
  const days = new Date(y, m + 1, 0).getDate();
  const chipOf = t => {
    const cls = t.status === 'done' ? 'done' : isLate(t) ? 'overdue' : '';
    const names = whoNames(t), who = names.length ? names[0].split(' ')[0] + (names.length > 1 ? '+' + (names.length - 1) : '') : 'Atanmadı';
    return `<div class="mo-it ${cls}" title="${esc(t.title)} — ${esc(names.join(', ') || 'Atanmadı')}">${esc(who)}: ${esc(t.title)}</div>`;
  };
  let html = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'].map(d => `<div class="mo-dn">${d}</div>`).join('');
  for (let i = 0; i < first; i++) html += '<div class="mo-cell out"></div>';
  let agenda = '';
  for (let d = 1; d <= days; d++) {
    const k = dkey(y, m, d);
    const chips = [
      ...data.events.filter(e => onDay(e, k)).map(e => `<div class="mo-it ev" title="${esc(e.title)}">★ ${esc(e.title)}</div>`),
      ...data.meetings.filter(x => x.date === k).map(x => `<div class="mo-it mt" title="${esc(mtTitle(x))}">◆ ${x.time ? x.time + ' ' : ''}${esc(mtTitle(x))}</div>`),
      ...data.tasks.filter(t => t.due === k && (!fp || isOwner(t, fp))).map(chipOf)
    ];
    const cls = (k === today ? ' today' : '') + (k === calSel ? ' sel' : '');
    html += `<div class="mo-cell${cls}" data-day="${k}"><span class="mo-num">${d}</span>${chips.slice(0, MAXCHIP).join('')}${
      chips.length > MAXCHIP ? `<div class="mo-more">+${chips.length - MAXCHIP} daha</div>` : ''}</div>`;
    if (chips.length) agenda += `<div class="ag-day${cls}" data-day="${k}"><div class="ag-date"><b>${d}</b><span>${
      new Date(y, m, d).toLocaleDateString('tr-TR', { weekday: 'short' })}</span></div><div>${chips.join('')}</div></div>`;
  }
  for (let i = (first + days) % 7; i && i < 7; i++) html += '<div class="mo-cell out"></div>';
  $('calGrid').html = html;
  $('calAgenda').html = agenda || '<p class="hint">Bu ay için tarihli iş yok.</p>';
  renderDay(fp);
}

// Seçili günün ayrıntısı: yoğun günlerde tüm işler burada okunur ve düzenlenir
function renderDay(fp) {
  const k = calSel, dt = new Date(k + 'T00:00:00');
  const evs = data.events.filter(e => onDay(e, k));
  const ts = data.tasks.filter(t => t.due === k && (!fp || isOwner(t, fp))).sort(byDue);
  const mts = data.meetings.filter(m => m.date === k);
  $('calDayPanel').html = `<header>
      <h2>${dt.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' })}</h2>
      <span class="count">${ts.length} iş</span>
      <div class="navbtns"><button class="nav-ico" data-dnav="-1" aria-label="Önceki gün">‹</button>
        <button class="nav-ico" data-dnav="1" aria-label="Sonraki gün">›</button></div></header>
    ${evs.map(e => `<div class="dayev"><b>★ ${esc(e.title)}</b><span>etkinlik günü</span></div>`).join('')}
    ${mts.map(m => `<button class="dayev mtev" data-open-meeting="${m.id}"><b>◆ ${esc(mtTitle(m))}</b><span>${esc(nameOf('meetingTypes', m.typeId))}${mtTime(m)} · toplantıyı aç →</span></button>`).join('')}
    <ul class="tasks">${ts.map(t => taskItem(t, true)).join('') || '<li class="hint">Bu güne tarihli iş yok.</li>'}</ul>
    <form class="addrow" id="dayForm">
      <input name="title" type="text" class="grow" placeholder="Bu güne görev ekle…" required>
      <select name="assignee"><option value="">Atanan kişi</option>${peopleOpts()}</select>
      <button class="btn">Ekle</button>
    </form>`;
}
function shiftDay(n) {
  const d = new Date(calSel + 'T00:00:00'); d.setDate(d.getDate() + n);
  calSel = dkey(d.getFullYear(), d.getMonth(), d.getDate());
  cal = new Date(d.getFullYear(), d.getMonth(), 1);
  render();
}

// ---------- ana çizim ----------
const VIEWS = { summary: () => renderSummary(), all: () => renderAll(), events: () => renderEvents(), event: () => renderEventDetail(), meetings: () => renderMeetings(), meeting: () => renderMeeting(), cal: () => renderCal() };
let lastView = null;
function pageEnter(sec) {
  if (!sec || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  sec.classList.remove('enter');
  let i = 0;
  sec.querySelectorAll('.kpi,.panel,.card,.evcard,.seg.subseg').forEach(el => {
    if (el.parentElement.closest('.panel,.kpi')) return;
    if (el.getBoundingClientRect().top > window.innerHeight + 40) return;
    el.style.setProperty('--i', Math.min(i++, 14));
  });
  void sec.offsetWidth;
  sec.classList.add('enter');
  clearTimeout(sec._enterT);
  sec._enterT = setTimeout(() => sec.classList.remove('enter'), 2400);
}
function render() {
  const tabView = view === 'event' || view === 'report' ? 'events' : view === 'meeting' ? 'meetings' : view; // etkinlik detayında "Etkinlikler" sekmesi seçili kalır
  for (const v in VIEWS) {
    $('view' + VIEW_ID[v]).hidden = view !== v;
    const tb = $('tab' + VIEW_ID[v]);
    if (tb) tb.setAttribute('aria-selected', String(tabView === v));
  }
  applyRole();
  $('btnUndo').hidden = !undoStack.length;
  renderHead();
  VIEWS[view]();
  if (lastView !== null && lastView !== view) pageEnter($('view' + VIEW_ID[view]));
  lastView = view;
  if (typeof renderLists === 'function') renderLists();
  if (isChair() && window.TT_UID && pendingInv === null) loadInvites();
  $('peopleList').html = data.people.map(p => {
    const me = window.TT_UID && p.uid === window.TT_UID;
    return `<li class="prow" data-pid="${p.id}">
      <div class="pinfo"><b>${esc(p.name)}${me ? ' <span class="pme">sen</span>' : ''}</b>${p.title ? `<small>${esc(p.title)}</small>` : ''}</div>
      ${isChair() ? `<select data-pcom aria-label="Komite" title="Hangi komitede çalışıyor">
        <option value="">Komite yok</option>${cfgList('committees')
          .map(c => `<option value="${c.id}"${p.committeeId === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <select data-prole aria-label="Rol"${me ? ' disabled title="Kendi rolünü değiştiremezsin"' : ''}>${ROLES
        .map(([k, l]) => `<option value="${k}"${(p.role || 'member') === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <input type="color" data-pcolor value="${personColor(p.id)}" aria-label="Renk" title="Bu kişinin rengi: adının yazdığı kutular bu renkte görünür">
        <input type="text" data-puid value="${esc(p.uid || '')}" placeholder="hesap kodu" aria-label="Hesap kodu"
          title="Kişinin Firebase hesap kodu (uid). Boşken bu kişi giriş yapamaz.">
        <input type="text" inputmode="email" name="pmail" data-pmail value="${esc(p.mail || '')}" placeholder="posta adresi" aria-label="Posta adresi"
          autocomplete="off" autocapitalize="off" spellcheck="false" title="Günlük hatırlatma postası buraya gider. Girişi değiştirmez. Boşsa giriş e-postası kullanılır.">
        ${p.uid ? (me ? '' : `<button type="button" class="btn-ghost sm" data-poff="${p.id}" title="Hesabın Ekip'le bağını koparır; kişinin işleri kalır">Erişimi kapat</button>`)
          : pendingInv && pendingInv[p.id] ? invPill(pendingInv[p.id])
          : `<button type="button" class="btn-ghost sm" data-pinv="${p.id}" title="Tek kullanımlık, 7 gün geçerli kod: kişi kendi e-postasıyla hesabını açar">Davet kodu</button>`}
        <button type="button" class="btn-ghost sm danger" data-pdel="${p.id}">Sil</button>`
        : `${committeeName(p) ? `<span class="pill nodate">${esc(committeeName(p))}</span>` : ''}
          <span class="pill ev">${roleName(p.role)}</span>`}</li>`;
  }).join('') || '<li class="set-hint">Henüz kimse eklenmedi.</li>';
}

// Bekleyen davet kodları (yalnız başkan): pid → {code, show, exp}. null = henüz yüklenmedi.
let pendingInv = null;
function loadInvites() {
  if (!window.Sync || !Sync.invites) return;
  pendingInv = pendingInv || {};
  Sync.invites().then(list => { pendingInv = {}; list.forEach(x => { pendingInv[x.pid] = x; }); render(); }, () => {});
}
const invPill = x => `<span class="pill nodate" title="Kişi giriş ekranında “Davet kodum var”a basıp bu kodu girer">Bekleyen kod ${x.show} · ${Math.max(1, Math.ceil((x.exp - Date.now()) / 864e5))} gün</span>
  <button type="button" class="btn-ghost sm" data-pcancel="${x.code}" title="Kod geçersiz olur; istersen yenisini üretirsin">İptal</button>`;

// ---------- olaylar ----------
for (const v in VIEWS) { const tb = $('tab' + VIEW_ID[v]); if (tb) tb.onclick = () => { view = v; render(); }; }
$('calPrev').onclick = () => { cal.setMonth(cal.getMonth() - 1); render(); };
$('calNext').onclick = () => { cal.setMonth(cal.getMonth() + 1); render(); };
$('calToday').onclick = () => { cal = new Date(); cal.setDate(1); calSel = null; render(); };
$('calPerson').onchange = render;

$('eTemplate').html = Object.entries(TEMPLATES).map(([k, t]) => `<option value="${k}">${t.name}</option>`).join('');
function addDays(date, n) {
  const d = new Date(date + 'T00:00:00'); d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
$('taskForm').onsubmit = e => {
  e.preventDefault();
  const t = newTask({ title: $('fTitle').value.trim(), assignees: $('fAssignee').value ? [$('fAssignee').value] : [],
    due: $('fDue').value, eventId: $('fEvent').value });
  data.tasks.push(t);
  flashTask = t.id;
  $('fTitle').value = ''; setDate($('fDue'), '');
  save();
};
$('filterPerson').onchange = $('filterStatus').onchange = $('filterEvent').onchange = render;

const taskOf = el => data.tasks.find(t => t.id === el.closest('li.task').dataset.id);
const main = document.querySelector('main');
main.addEventListener('change', e => {
  const act = e.target.dataset.act;
  if (act !== 'assignee' && act !== 'due' && act !== 'phase' && act !== 'dep') return;
  const t = taskOf(e.target);
  if (!t || !canEditTask(t) || (act === 'assignee' && !canAddPeople(t)) || (act === 'due' && dueLocked(t))) { render(); return; }
  if (act === 'dep') {
    const v = e.target.value;
    if (!v) { e.target.value = ''; return; }          // "Bağımsız" / "bir iş daha ekle" satırı
    const ids = depIds(t);
    t.blockedBy = ids.includes(v) ? ids : ids.concat(v);
  } else if (act === 'assignee') {
    const v = e.target.value;
    if (!v) { e.target.value = ''; return; }        // "Atanmadı" / "+ Kişi ekle" satırı
    const ids = whoIds(t);
    t.assignees = ids.includes(v) ? ids : ids.concat(v);
  } else {
    // Başkan dışında biri (kendi açtığı işte) tarihi değiştirince başkanın Özet'inde görünür.
    if (act === 'due' && !isChair() && e.target.value !== (t.due || ''))
      t.dueWas = { date: t.dueWas ? t.dueWas.date : (t.due || ''), by: myPid(), at: todayKey() };
    t[act] = e.target.value;
  }
  saveFrom(e.target);
});
main.addEventListener('click', e => {
  const dn = e.target.closest('[data-dnav]');
  if (dn) { shiftDay(Number(dn.dataset.dnav)); return; }
  const dc = e.target.closest('[data-day]');
  if (dc) { calSel = dc.dataset.day; render(); return; }
  const dr = e.target.closest('[data-dreq-ok],[data-dreq-no],[data-duewas-ok]');
  if (dr) { decideDate(dr); return; }
  const sp = e.target.closest('[data-sperson]');
  if (sp) { sumPerson = sumPerson === sp.dataset.sperson ? '' : sp.dataset.sperson; render(); return; }
  const tgm = e.target.closest('[data-tgmode]');
  if (tgm) { taskGroup = tgm.dataset.tgmode; try { localStorage.setItem(TG_KEY, taskGroup); } catch (x) { /* özel pencere */ } render(); return; }
  const tgh = e.target.closest('[data-tgroup] > button');
  if (tgh) {
    const k = taskGroup + ':' + tgh.parentElement.dataset.tgroup;
    if (tgToggled.has(k)) tgToggled.delete(k); else tgToggled.add(k);
    render(); return;
  }
  const to = e.target.closest('[data-topen]');
  if (to) { const li = to.closest('li.task'); openTask = openTask === li.dataset.id ? null : li.dataset.id; render(); return; }
  const qa = e.target.closest('[data-quick]');
  if (qa) { openQuick(qa.dataset.quick); return; }
  const go = e.target.closest('[data-goto]');
  if (go) {
    view = go.dataset.goto;
    if (go.dataset.filter) pendingFilter = go.dataset.filter;   // seçenekler çizildikten sonra uygulanır
    render(); return;
  }
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  const bt = btn.closest('li.task') && taskOf(btn);
  if (!bt || !canEditTask(bt) || (act === 'unwho' && !canRemovePeople()) || (act === 'del' && !canDeleteTask())) return;
  if (act === 'toggle') { const t = taskOf(btn); t.status = t.status === 'done' ? 'todo' : 'done'; save(); }
  else if (act === 'doing') { const t = taskOf(btn); t.status = t.status === 'doing' ? 'todo' : 'doing'; save(); }
  else if (act === 'note') openNote(taskOf(btn));
  else if (act === 'datereq') openDateReq(taskOf(btn));
  else if (act === 'unwho') { const t = taskOf(btn); t.assignees = whoIds(t).filter(id => id !== btn.dataset.who); save(); }
  else if (act === 'undep') { const t = taskOf(btn); t.blockedBy = depIds(t).filter(id => id !== btn.dataset.dep); save(); }
  else if (act === 'del') {
    const id = btn.closest('li.task').dataset.id;
    ask('Bu görev silinsin mi?', () => { data.tasks = data.tasks.filter(t => t.id !== id); save(); }, { ok: 'Sil', danger: true });
  }
});

// Ekip
$('personForm').onsubmit = e => {
  e.preventDefault();
  data.people.push({ id: uid(), name: $('pName').value.trim(), title: $('pTitle').value.trim(),
    role: data.people.length ? 'member' : 'chair', committeeId: '', uid: '' });
  $('pName').value = ''; $('pTitle').value = '';
  save();
  $('pName').focus(); // arka arkaya kişi eklemek için
};
// Tek ve yalın bir adres; aynısı scripts/mail/digest.js'te de denetlenir.
const MAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
$('peopleList').addEventListener('change', e => {
  if (!isChair()) return;
  const row = e.target.closest('[data-pid]');
  if (!row) return;
  const p = data.people.find(x => x.id === row.dataset.pid);
  if (!p) return;
  if (e.target.hasAttribute('data-prole')) p.role = e.target.value;
  else if (e.target.hasAttribute('data-pcom')) p.committeeId = e.target.value;
  else if (e.target.hasAttribute('data-pcolor')) p.color = e.target.value;
  else if (e.target.hasAttribute('data-puid')) p.uid = e.target.value.trim();
  else if (e.target.hasAttribute('data-pmail')) {
    const v = e.target.value.trim();
    if (v && !MAIL_RE.test(v)) { e.target.value = p.mail || ''; say(`“${v}” bir e-posta adresine benzemiyor, kaydedilmedi.`); return; }
    p.mail = e.target.value = v;
  }
  else return;
  save();
});
$('peopleList').onclick = e => {
  if (!isChair()) return;
  const inv = e.target.dataset.pinv, offId = e.target.dataset.poff, cancel = e.target.dataset.pcancel;
  if (cancel) {
    ask('Bu davet kodu iptal edilsin mi? Kodla artık hesap açılamaz.', () => Sync.cancelInvite(cancel).then(loadInvites,
      x => say('Kod iptal edilemedi: ' + ((x && x.message) || 'bağlantını kontrol et.'))), { ok: 'İptal et', danger: true });
    return;
  }
  if (inv) {
    const p = data.people.find(x => x.id === inv);
    if (!p || !window.Sync || !Sync.invite) return;
    e.target.disabled = true;
    Sync.invite(p).then(code => {
      e.target.disabled = false;
      loadInvites();
      say(`${p.name} için davet kodu: ${code}\n\nTek kullanımlık, 7 gün geçerli. Kişi giriş ekranında “Davet kodum var”a basar; ` +
        `e-postası, kendi şifresi ve bu kodla hesabını açar. Rolü ve komitesi şu an Ekip'te seçili olan olur.`);
    }, x => { e.target.disabled = false; say('Kod üretilemedi: ' + ((x && x.message) || 'bağlantını kontrol et.')); });
    return;
  }
  if (offId) {
    const p = data.people.find(x => x.id === offId);
    if (p) ask(`${p.name} için erişim kapatılsın mı? Hesabı Ekip'ten kopar, uygulamada hiçbir şey göremez. Hatırlatma postası da almaz. Görevleri ve kayıtları yerinde kalır.`,
      () => { p.uid = ''; p.mail = ''; save(); }, { ok: 'Erişimi kapat', danger: true });
    return;
  }
  const id = e.target.dataset.pdel;
  if (!id) return;
  ask('Kişi silinsin mi? Görevleri "Atanmadı" olur.', () => {
    data.people = data.people.filter(p => p.id !== id);
    data.tasks.forEach(t => { t.assignees = whoIds(t).filter(x => x !== id); });
    save();
  }, { ok: 'Sil', danger: true });
};

// Şifre sorarak onaylanan tehlikeli işlemler. Senkron kapalıyken şifre sorulmaz (hesap yok).
const confirmWithPassword = (why, run) => {
  const ok = window.Sync && window.Sync.verify ? window.Sync.verify(why) : Promise.resolve(true);
  ok.then(y => { if (y) run(); });
};
// Ayarlar'da iki yerde (Listeler ve Tehlikeli işlemler) aynı düğme: ikisi de şifre sorar.
const resetLists = () => {
  if (!isChair()) return;
  ask('Tüm listeler varsayılana dönsün mü? Eklediğin ve değiştirdiğin seçenekler gider.', () =>
    confirmWithPassword('Listeler varsayılana dönecek.', () => { data.config = Store.defaultConfig(); save(); }));
};
$('btnResetLists2').onclick = resetLists;
$('btnResetAll').onclick = () => {
  if (!isChair()) return;
  ask('BÜTÜN veriler silinecek: kişiler, görevler, etkinlikler, sponsorlar, konuşmacılar, toplantılar, harcamalar ve gelirler. Geri alınamaz. Emin misin?', () =>
    confirmWithPassword('Bütün veriler silinecek. Bu işlem geri alınamaz.', () => { data = Store.normalize(null); save(); }),
  { ok: 'Hepsini sil', danger: true });
};

// Yedek: bütün verinin dosya kopyası. Göçten önce de kendiliğinden iner.
function exportData() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = `topluluk-takip-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
}
$('btnExport').onclick = () => exportData();
$('btnImport').onclick = () => $('fileImport').click();
$('fileImport').onchange = async e => {
  try {
    const d = JSON.parse(await e.target.files[0].text());
    if (!Array.isArray(d.people) || !Array.isArray(d.tasks)) throw new Error('format');
    ask('Mevcut veri bu yedekle değiştirilsin mi?', () => { data = Store.normalize(d); save(); }, { ok: 'Değiştir', danger: true });
  } catch (err) { say('Geçersiz yedek dosyası.'); }
  e.target.value = '';
};

// Seçili güne hızlı görev ekleme
$('calDayPanel').addEventListener('submit', e => {
  e.preventDefault();
  const el = e.target.elements;
  data.tasks.push(newTask({ title: el.title.value.trim(), assignees: el.assignee.value ? [el.assignee.value] : [], due: calSel }));
  save();
});

// ---------- not penceresi (tarayıcının prompt kutusu yerine) ----------
let noteId = null;
// Tarih talebi: kilitli görevde sorumlu yeni tarih + gerekçe gönderir; karara kadar eski tarih geçerli.
const todayKey = () => { const n = new Date(); return dkey(n.getFullYear(), n.getMonth(), n.getDate()); };
let dateReqId = null;
function openDateReq(t) {
  dateReqId = t.id;
  $('dateReqTask').textContent = t.title;
  setDate($('dateReqDate'), t.due || '');
  $('dateReqWhy').value = '';
  $('dateReqErr').textContent = '';
  $('dlgDate').showModal();
  $('dateReqDate').focus();
}
$('dateReqForm').onsubmit = e => {
  e.preventDefault();
  const t = data.tasks.find(x => x.id === dateReqId), date = $('dateReqDate').value, reason = $('dateReqWhy').value.trim();
  if (!date || !reason) { $('dateReqErr').textContent = 'Yeni tarihi ve gerekçeyi yaz.'; return; }
  if (t && date === t.due) { $('dateReqErr').textContent = 'Yeni tarih şu ankinden farklı olsun.'; return; }
  $('dlgDate').close();
  if (!t || !canEditTask(t)) return;
  t.dateRequest = { date, reason, by: myPid(), at: todayKey() };
  save();
};
$('dateReqCancel').onclick = $('dateReqX').onclick = () => $('dlgDate').close();
// Başkanın kararı: onay tarihi değiştirir, ret talebi kaldırır; "Gördüm" bildirimi kapatır.
function decideDate(btn) {
  if (!isChair()) return;
  const id = btn.dataset.dreqOk || btn.dataset.dreqNo || btn.dataset.duewasOk;
  const t = data.tasks.find(x => x.id === id);
  if (!t) return;
  if (btn.dataset.dreqOk && t.dateRequest) t.due = t.dateRequest.date;
  if (btn.dataset.duewasOk) delete t.dueWas; else delete t.dateRequest;
  save();
}
function openNote(t) {
  noteId = t.id;
  $('noteTitle').textContent = t.title;
  $('noteText').value = t.note || '';
  $('noteDel').hidden = !t.note;
  $('dlgNote').showModal();
  $('noteText').focus();
}
function closeNote(newText) {
  const t = data.tasks.find(x => x.id === noteId);
  $('dlgNote').close();
  if (t && newText !== undefined) { t.note = newText; save(); }
}
$('noteForm').onsubmit = e => { e.preventDefault(); closeNote($('noteText').value.trim()); };
$('noteDel').onclick = () => closeNote('');
$('noteCancel').onclick = $('noteX').onclick = () => closeNote();
$('noteText').addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); $('noteForm').dispatchEvent(new Event('submit', { cancelable: true })); }
});

// ---------- ayarlar penceresi ----------
const SUN = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="8" cy="8" r="2.8"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/></svg>';
const MOON = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 9.6A5.6 5.6 0 0 1 6.4 2.5a5.6 5.6 0 1 0 7.1 7.1z"/></svg>';
function renderAppearance() {
  const A = Appearance;
  const opts = (items, cur, attr) => items.map(([k, label]) =>
    `<button type="button" class="opt" data-${attr}="${k}" aria-pressed="${cur === k}">${label}</button>`).join('');
  $('sTheme').html = opts(A.THEMES, A.theme(), 'theme-opt');
  $('sFs').html = opts(A.FS, A.fs(), 'fs-opt');
  $('sDens').html = opts(A.DENS, A.dens(), 'dens-opt');
  $('sPal').html = A.PALETTES.map(([k, label, dots]) =>
    `<button type="button" class="pal" data-pal-opt="${k}" aria-pressed="${A.palette() === k}">
      <span class="dots">${dots.map(c => `<i style="background:${c}"></i>`).join('')}</span>${label}</button>`).join('');
  $('themeBtn').html = A.effective() === 'dark' ? SUN : MOON;
  // Rol önizlemesi yalnızca gerçek başkan hesabında anlamlı
  $('sPreview').html = realRole() === 'chair'
    ? ROLES.map(([k, label]) => `<button type="button" class="opt" data-preview-opt="${k}"
        aria-pressed="${myRole() === k}">${label}</button>`).join('')
    : '<span class="set-hint">Yalnızca başkan kullanabilir.</span>';
}
window.addEventListener('appearance', renderAppearance);
$('themeBtn').onclick = () => Appearance.toggle();
$('btnSettings').onclick = () => {
  renderAppearance();
  if (typeof renderTrash === 'function') { renderTrash(); renderRecent(); }
  $('dlgSettings').showModal();
};
$('tabSettings').onclick = () => $('btnSettings').click();
$('roleBarExit').onclick = () => setPreview('');
$('btnCloseSettings').onclick = $('btnDoneSettings').onclick = () => $('dlgSettings').close();
$('dlgSettings').addEventListener('click', e => {
  const d = e.target.closest('button')?.dataset;
  if (!d) return;
  if (d.previewOpt) { $('dlgSettings').close(); setPreview(d.previewOpt); return; }
  if (d.themeOpt) Appearance.setTheme(d.themeOpt);
  else if (d.palOpt) Appearance.setPalette(d.palOpt);
  else if (d.fsOpt) Appearance.setFs(d.fsOpt);
  else if (d.densOpt) Appearance.setDens(d.densOpt);
});
// Pencerenin dışına (karartılmış alana) tıklayınca kapanır
for (const id of ['dlgNote', 'dlgSettings']) $(id).addEventListener('click', e => { if (e.target === $(id)) $(id).close(); });


// Yan menüde kayan seçim vurgusu: seçili sekme değişince gidilen yöndeki kenar önden, arkadaki geriden gelir.
(() => {
  const box = document.querySelector('nav.seg');
  if (!box) return;
  const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: true };
  const pill = document.createElement('span');
  pill.className = 'spill'; pill.setAttribute('aria-hidden', 'true');
  box.prepend(pill);
  const place = animate => {
    const b = box.querySelector('button[aria-selected="true"]');
    if (!b || !b.offsetWidth || getComputedStyle(pill).display === 'none') { box.classList.remove('has-pill'); return; }
    const T = b.offsetTop, B = box.clientHeight - T - b.offsetHeight, pT = parseFloat(pill.style.top);
    if (!animate || reduce.matches || isNaN(pT) || pT === T) pill.style.transition = 'none';
    else {
      const lead = '.32s cubic-bezier(.16,1,.3,1)', trail = '.6s cubic-bezier(.8,0,.2,1) .05s', down = T > pT;
      pill.style.transition = `top ${down ? trail : lead}, bottom ${down ? lead : trail}`;
    }
    pill.style.top = T + 'px'; pill.style.bottom = B + 'px';
    box.classList.add('has-pill');
  };
  new MutationObserver(() => place(true)).observe(box, { subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
  window.addEventListener('resize', () => place(false));
  place(false);
})();
