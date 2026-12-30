// Etkinlik listesi, etkinlik detay sayfası (görevler / sponsorlar / konuşmacılar / linkler) ve kayıt penceresi.
// app.js'ten gelenler: data, view, render, save, esc, uid, fmt, dayDiff, byDue, isLate, hasPerson, personName,
// peopleOpts, taskItem, cfgList, nameOf, kindOf, optsOf, evOf, TINTS, addDays.
let evSel = null;       // açık etkinliğin id'si
let evTab = 'tasks';    // tasks | sponsors | speakers | links
let evFilter = 'open';  // liste filtresi: open | done | all
const recFilter = { sponsors: '', speakers: '' };

// Kayıt türleri: alanlar [anahtar, etiket, tür, zorunlu].
// Tür: text | date | area | check | sel:<liste> | multi:<liste> | person | sponsor
const REC = {
  // Sponsor = şirket. Dönem boyunca yaşar; etkinliklere "deal" ile bağlanır.
  sponsors: {
    one: 'Sponsor', statusKey: 'sponsorStatuses', title: r => r.company,
    fields: [['company', 'Şirket', 'text', true], ['statusId', 'Durum', 'sel:sponsorStatuses'],
      ['ownerId', 'Sorumlu', 'person'], ['contact', 'Yetkili kişi', 'text'],
      ['contactInfo', 'İletişim (e-posta / telefon)', 'text'],
      ['typeId', 'Dönem paketi (dönem sponsoruysa)', 'sel:sponsorTypes'],
      ['amount', 'Etkinliğe bağlı olmayan katkı (₺)', 'num'],
      ['offer', 'Ayrıntı (ör. 50 hediye kartı, stant)', 'text'],
      ['lastDate', 'Son görüşme', 'date'], ['nextDate', 'Takip tarihi', 'date'], ['note', 'Not', 'area']],
    // Bir etkinliğin içinden açıldığında ek olarak sorulanlar (o etkinliğe özel sponsorluk)
    dealFields: [['typeId', 'Bu etkinlikteki paket', 'sel:sponsorTypes'], ['amount', 'Bu etkinlikteki tutar (₺)', 'num'],
      ['areaId', 'Sponsorluk alanı', 'sel:sponsorAreas'], ['contribIds', 'Ne veriyor?', 'multi:sponsorContribs']]
  },
  speakers: {
    one: 'Konuşmacı', statusKey: 'speakerStatuses', title: r => r.name,
    fields: [['name', 'İsim', 'text', true], ['title', 'Ünvan (ör. Data Scientist)', 'text'],
      ['company', 'Şirket', 'text'], ['topic', 'Konu / oturum başlığı', 'text'], ['order', 'Kaçıncı oturum', 'num'],
      ['sponsorId', 'Sponsoru (varsa)', 'sponsor'], ['statusId', 'Durum', 'sel:speakerStatuses'], ['ownerId', 'Sorumlu', 'person'],
      ['contactInfo', 'İletişim', 'text'], ['slot', 'Oturum saati', 'text'], ['needs', 'İhtiyaçlar (ekipman, ulaşım…)', 'text'],
      ['materials', 'Sunum dosyası geldi', 'check'], ['nextDate', 'Takip tarihi', 'date'], ['note', 'Not', 'area']]
  },
  expenses: {
    one: 'Harcama', title: r => r.title, defaults: { qty: 1, vat: 20 },
    fields: [['title', 'Ne alındı (ör. çanta, afiş, ikram)', 'text', true], ['qty', 'Adet', 'num'],
      ['unit', 'Birim fiyat (KDV hariç, ₺)', 'num'], ['vat', 'KDV (%)', 'num'],
      ['date', 'Tarih', 'date'], ['payer', 'Ödeyen', 'payer'], ['invoice', 'Faturalı', 'check'],
      ['claimFrom', 'Geri istenecek', 'account'], ['claimState', 'Geri alma durumu', 'claim'],
      ['note', 'Not', 'area']]
  },
  incomes: {
    one: 'Gelir', title: r => r.title, defaults: { state: 'gelecek' },
    fields: [['title', 'Ne geliri (ör. bilet, bağış)', 'text', true], ['amount', 'Tutar (₺)', 'num'],
      ['account', 'Hangi hesaba', 'acct'], ['state', 'Durum', 'istate'], ['date', 'Tarih', 'date'], ['note', 'Not', 'area']]
  }
};

// ---------- harcama hesabı ----------
const TRY_FMT = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
const NUM_FMT = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
const money = n => TRY_FMT.format(Number(n) || 0);
const num = n => NUM_FMT.format(Number(n) || 0);
// "1.234,56" da "1234.56" da kabul edilir
function parseNum(v) {
  let s = String(v == null ? '' : v).replace(/\s|₺/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return isFinite(n) ? n : 0;
}
// Ödeyen ya bir hesap ('a:<id>') ya da cebinden ödeyen bir kişi ('p:<id>').
const payerName = v => {
  const s = String(v || '');
  return s.slice(0, 2) === 'a:' ? nameOf('accounts', s.slice(2))
    : s.slice(0, 2) === 'p:' ? personName(s.slice(2)) : '';
};
// Faturalı işte tercih: topluluk hesabından ödenir, sonra Teknokent'ten geri istenip
// topluluk hesabına aktarılır. Kişi cebinden ödediğinde de aynı zincir işler.
const CLAIM = { '': 'İstenmedi', istendi: 'İstendi, bekliyor', alindi: 'Geri alındı' };
// Gelir: hangi hesaba yatacağı (Ayarlar › Hesaplar) ve durumu. "Geldi" işareti başkan + Finans YK'da.
const INC_STATE = { gelecek: 'Gelecek', geldi: 'Geldi' };
const accOpts = v => `<option value="">Hesap seçilmedi</option>${cfgList('accounts')
  .map(o => `<option value="${o.id}"${v === o.id ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}`;
const stateOpts = v => Object.entries(INC_STATE)
  .map(([k, l]) => `<option value="${k}"${(v || 'gelecek') === k ? ' selected' : ''}>${l}</option>`).join('');
const claimPill = x => {
  if (!x.claimFrom) return '';
  const who = payerName(x.claimFrom);
  if (x.claimState === 'alindi') return `<span class="pill st-won">${esc(who)}: geri alındı</span>`;
  return `<span class="pill ${x.claimState === 'istendi' ? 'soon' : 'late'}">${esc(who)}: ${x.claimState === 'istendi' ? 'istendi, bekliyor' : 'geri istenecek'}</span>`;
};
const claimOpen = x => x.claimFrom && x.claimState !== 'alindi';
const expOf = ev => (data.expenses || []).filter(x => x.eventId === ev.id);
const incOf = ev => (data.incomes || []).filter(x => x.eventId === ev.id && !x.dealId);
// Etkinliğe bağlı, anlaşılmış ve tutarı olan sponsorluklar kendiliğinden gelirdir (ayni destek para değil, girmez). Hesabı ve durumu
// 'deal-<bağ>' kimlikli bir gelir kaydında tutulur (aynı anda iki kişi işaretlese de tek kayıt).
const sponsorIncomes = ev => data.sponsors.filter(sp => kindOf('sponsorStatuses', sp.statusId) === 'won')
  .flatMap(sp => (sp.deals || []).filter(d => d.eventId === ev.id).map(d => {
    const rec = (data.incomes || []).find(x => x.id === 'deal-' + d.id) || {};
    const amount = Number(d.amount) || 0;
    return { sp, deal: d, rec, amount, account: rec.account || '', state: rec.state || 'gelecek' };
  })).filter(x => x.amount > 0);
// Para gelirleri: gelen / beklenen, hesap başına. Ayni destek toplama girmez.
function incSum(ev) {
  const out = { got: 0, due: 0, byAcc: {} };
  const add = (acc, amount, state) => {
    const b = out.byAcc[acc] || (out.byAcc[acc] = { got: 0, due: 0 });
    const k = state === 'geldi' ? 'got' : 'due';
    out[k] += amount; b[k] += amount;
  };
  incOf(ev).forEach(x => add(x.account || '', Number(x.amount) || 0, x.state));
  sponsorIncomes(ev).forEach(s => add(s.account, s.amount, s.state));
  return out;
}
const expCalc = x => {
  const net = (Number(x.qty) || 0) * (Number(x.unit) || 0), vat = net * (Number(x.vat) || 0) / 100;
  return { net, vat, total: net + vat };
};
const expSum = list => list.reduce((a, x) => {
  const c = expCalc(x);
  return { net: a.net + c.net, vat: a.vat + c.vat, total: a.total + c.total };
}, { net: 0, vat: 0, total: 0 });

const stClass = (key, id) => ({ won: ' st-won', lost: ' st-lost' }[kindOf(key, id)] || '');
const statusPill = (key, id) => (nameOf(key, id)
  ? `<span class="pill st${stClass(key, id) || ' st-open'}">${esc(nameOf(key, id))}</span>` : '');
// Çok günlü etkinlikte bitiş tarihi de yazılır; tarih kesin değilse "tahmini" diye işaretlenir.
const evEnd = ev => (ev.endDate && ev.endDate > ev.date ? ev.endDate : ev.date);
const evDays = ev => (ev.date ? Math.round((new Date(evEnd(ev) + 'T00:00:00') - new Date(ev.date + 'T00:00:00')) / 864e5) + 1 : 0);
const dateText = ev => (!ev.date ? 'Tarih yok'
  : (evDays(ev) > 1 ? `${fmt(ev.date)} – ${fmt(evEnd(ev))}` : fmt(ev.date)) + (ev.tentative ? ' (tahmini)' : ''));
function whenText(ev) {
  if (!ev.date) return 'Tarih yok';
  const d = dayDiff(ev.date);
  return `${dateText(ev)} · ` + (d < 0 ? (dayDiff(evEnd(ev)) < 0 ? 'geçti' : 'sürüyor')
    : d === 0 ? 'bugün' : `${d} gün kaldı`);
}
const liveRecs = (list, key, ev) => data[list].filter(r => r.eventId === ev.id && kindOf(key, r.statusId) !== 'lost');

// Bir etkinliğin sağlık göstergeleri
function evHealth(ev) {
  const ts = data.tasks.filter(t => t.eventId === ev.id);
  const done = ts.filter(t => t.status === 'done').length;
  const open = ts.filter(t => t.status !== 'done');
  const won = (rs, key) => rs.filter(r => kindOf(key, r.statusId) === 'won');
  const sp = sponsorsOf(ev.id).filter(r => kindOf('sponsorStatuses', r.statusId) !== 'lost');
  const sk = liveRecs('speakers', 'speakerStatuses', ev);
  const skWon = won(sk, 'speakerStatuses');
  const companies = new Set(skWon.map(r => (r.company || '').trim().toLowerCase()).filter(Boolean));
  const spIds = new Set(sp.map(s => s.id));
  return {
    total: ts.length, done, pct: ts.length ? Math.round(done / ts.length * 100) : 0,
    late: open.filter(isLate).length, unassigned: open.filter(t => !whoIds(t).length).length,
    spCount: sp.length, spWon: won(sp, 'sponsorStatuses').length,
    skCount: sk.length, skWon: skWon.length, companies: companies.size,
    skSponsored: sk.filter(r => spIds.has(r.sponsorId)).length,
    spend: expSum(expOf(ev)).total,
    // Anlaşılan sponsor geliri: yalnızca olumlu sonuçlanan kayıtlar sayılır.
    income: won(sp, 'sponsorStatuses').reduce((t, r) => t + dealAmount(r, ev.id), 0)
  };
}

// Sponsor "anlaştı" / konuşmacı "onayladı" olunca şablondaki görevleri ister (kayıt başına bir kez sorar)
function offerFollowTasks(kind, r, wasWon) {
  const R = REC[kind], items = cfgList(kind === 'sponsors' ? 'sponsorTasks' : 'speakerTasks');
  if (!R.statusKey) return; // harcama gibi durumsuz kayıtlar
  if (wasWon || r.tplDone || kindOf(R.statusKey, r.statusId) !== 'won' || !items.length) return;
  r.tplDone = true;
  ask(`${R.one} olumlu sonuçlandı. “${R.title(r)}” için ${items.length} şablon görevi eklensin mi?\n(Şablonu Ayarlar › Listeler’den düzenlersin.)`,
    () => { addFollowTasks(kind, r, R, items); save(); }, { ok: 'Ekle' });
}
function addFollowTasks(kind, r, R, items) {
  const ph = cfgList('phases').some(p => p.id === 'hazirlik') ? 'hazirlik' : '';
  // Sahipsiz ve tarihsiz dökülmesin: kaydın sorumlusuna atanır, etkinlik gününe tarihlenir.
  const evId = kind === 'sponsors' ? (view === 'event' ? evSel : '') : r.eventId;
  const due = (evOf(evId) || {}).date || '';
  items.forEach(it => data.tasks.push(newTask({ srcId: r.id, title: `${it.name} — ${R.title(r)}`,
    assignees: hasPerson(r.ownerId) ? [r.ownerId] : [], due, eventId: evId, phase: ph })));
}
// Geri sayım rozeti: etkinliğe 30 gün ve altı kala görünür, 7 günde vurgulanır
function countdown(ev) {
  if (!ev.date) return '';
  const d = dayDiff(ev.date);
  if (d < 0 || d > 30) return '';
  return `<span class="cdown${d <= 7 ? ' soon' : ''}">${d === 0 ? 'bugün' : d + ' gün kaldı'}${ev.tentative ? ' (tahmini)' : ''}</span>`;
}
// Evre durumu: her evrede biten/toplam görev
function phaseLine(ev) {
  const ts = data.tasks.filter(t => t.eventId === ev.id);
  const ph = cfgList('phases').map(p => [p.name, ts.filter(t => t.phase === p.id)]).filter(x => x[1].length);
  return ph.length ? `<div class="phline">${ph.map(([n, g]) => {
    const d = g.filter(t => t.status === 'done').length;
    return `<span class="phs${d === g.length ? ' ok' : ''}">${esc(n)} <b>${d}/${g.length}</b></span>`;
  }).join('')}</div>` : '';
}

function openEvent(id, tab) { evSel = id; if (tab) evTab = tab; view = 'event'; render(); }

// ---------- etkinlik listesi ----------
function renderEvents() {
  const cur = $('eType').value;
  $('eType').html = optsOf('eventTypes', '', 'Etkinlik tipi'); $('eType').value = cur;
  const kindOfEv = e => kindOf('eventStatuses', e.status);
  // Arşivdekiler ayrı bir filtrede durur; diğer filtrelerde hiç görünmezler.
  const live = data.events.filter(e => !e.archived);
  const counts = { open: live.filter(e => kindOfEv(e) === 'open').length,
    done: live.filter(e => kindOfEv(e) !== 'open').length, all: live.length,
    arsiv: data.events.length - live.length };
  $('evChips').html = [['open', 'Süren'], ['done', 'Tamamlanan / kapanan'], ['all', 'Tümü'], ['arsiv', 'Arşiv']].map(([k, l]) =>
    `<button class="chip" aria-pressed="${evFilter === k}" data-efilter="${k}">${l}<span class="n">${counts[k]}</span></button>`).join('');
  const evs = (evFilter === 'arsiv' ? data.events.filter(e => e.archived)
    : live.filter(e => evFilter === 'all' || (evFilter === 'open') === (kindOfEv(e) === 'open')))
    .sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  $('eventList').html = evs.length ? evs.map((ev, i) => {
    const h = evHealth(ev);
    return `<section class="panel evcard t-${TINTS[i % TINTS.length]}${ev.archived ? ' arch' : ''}" data-eid="${ev.id}">
      <header><h2><button class="evlink" data-open-event="${ev.id}">${esc(ev.title)}</button></h2>
        ${statusPill('eventStatuses', ev.status)}<span class="count">${esc(nameOf('eventTypes', ev.type))}</span></header>
      <div class="evbody"><div class="evmeta">${countdown(ev) ? dateText(ev) + countdown(ev) : whenText(ev)}</div>
        <div class="barrow"><div class="bar"><i style="width:${h.pct}%"></i></div><b class="pct">%${h.pct}</b></div>
        ${phaseLine(ev)}
        <div class="hmini"><span class="pill ev">${h.done}/${h.total} görev</span>
          ${h.late ? `<span class="pill late">${h.late} gecikmiş</span>` : ''}
          ${h.unassigned ? `<span class="pill soon">${h.unassigned} atanmamış</span>` : ''}
          ${h.spCount ? `<span class="pill ev">Sponsor ${h.spWon}/${h.spCount}</span>` : ''}
          ${h.skCount ? `<span class="pill ev">Konuşmacı ${h.skWon}/${h.skCount}</span>` : ''}
          ${h.income ? `<span class="pill fc">${money(h.income)} gelir</span>` : ''}
          ${h.spend ? `<span class="pill ev">${money(h.spend)} harcama</span>` : ''}</div></div>
      <div class="addrow"><button class="btn-ghost sm" data-open-event="${ev.id}">Ayrıntıyı aç →</button></div></section>`;
  }).join('') : `<section class="panel"><div class="empty"><b>${evFilter === 'arsiv' ? 'Arşiv boş.' : data.events.length ? 'Bu filtrede etkinlik yok.' : 'Henüz etkinlik yok.'}</b>
    <span>${evFilter === 'arsiv' ? 'Biten bir etkinliği ayrıntı sayfasından arşivleyebilirsin.' : data.events.length ? 'Yukarıdan filtreyi değiştir.' : 'Yukarıdan bir etkinlik ekle, şablon seçersen görevleri hazır gelir.'}</span></div></section>`;
}

// ---------- etkinlik detayı ----------
function renderEventDetail() {
  const ev = evOf(evSel);
  if (!ev) { view = 'events'; render(); return; }
  const h = evHealth(ev);
  const fld = (label, inner) => `<label class="fld"><span>${label}</span>${inner}</label>`;
  const tile = (label, val, sub, cls) => `<div class="hstat ${cls || ''}"><span>${label}</span><b>${val}</b>${sub || ''}</div>`;
  const counts = { tasks: h.total, sponsors: sponsorsOf(ev.id).length,
    speakers: data.speakers.filter(r => r.eventId === ev.id).length,
    expenses: expOf(ev).length + incOf(ev).length + sponsorIncomes(ev).length,
    program: (ev.program || []).length, links: (ev.links || []).length };
  const tabs = [['tasks', 'Görevler'], ['sponsors', 'Sponsorlar'], ['speakers', 'Konuşmacılar'],
    ['program', 'Akış'], ['expenses', 'Gelir & gider'], ['links', 'Linkler & Notlar']];
  const body = evTab === 'sponsors' ? renderSponsors(ev) : evTab === 'speakers' ? renderSpeakers(ev)
    : evTab === 'program' ? renderProgram(ev) : evTab === 'expenses' ? renderExpenses(ev)
    : evTab === 'links' ? renderLinks(ev) : renderEvTasks(ev);
  window.freshFor($('evDetail'), ev.id);
  $('evDetail').html = `
    <div class="crumb"><button class="btn-ghost back" data-back><span aria-hidden="true">←</span> Etkinlikler</button></div>
    <section class="panel t-lilac evhead"><header>
      <h2>Etkinlik bilgisi</h2><span class="count">${whenText(ev)}</span></header>
      <div class="fgrid">
        ${fld('Ad', `<input type="text" data-evf="title" value="${esc(ev.title)}">`)}
        ${fld('Tür', `<select data-evf="type">${optsOf('eventTypes', ev.type, '—')}</select>`)}
        ${fld('Durum', `<select data-evf="status">${optsOf('eventStatuses', ev.status)}</select>`)}
        ${fld('Tarih', dateBox('data-evf', 'date', ev.date, 'Tarih'))}
        ${fld('Bitiş tarihi (çok günlüyse)', dateBox('data-evf', 'endDate', ev.endDate, 'Bitiş tarihi'))}
        <label class="fld chk2"><input type="checkbox" data-evf="tentative"${ev.tentative ? ' checked' : ''}> Tarih kesin değil</label>
      </div></section>
    <div class="hstats">
      ${tile('Görevler', `${h.done}/${h.total}`, `<div class="bar"><i style="width:${h.pct}%"></i></div>`)}
      ${tile('Geciken', h.late, '', h.late ? 'bad' : '')}
      ${tile('Atanmamış', h.unassigned, '', h.unassigned ? 'warn' : '')}
      ${tile('Sponsor', `${h.spWon}/${h.spCount}`, `<small>${h.income ? money(h.income) + ' anlaşıldı' : 'anlaşılan / aday dışı toplam'}</small>`)}
      ${tile('Konuşmacı', `${h.skWon}/${h.skCount}`, `<small>${h.companies} şirket · ${h.skSponsored} sponsorlu</small>`)}
      ${tile('Harcama', money(h.spend), '<small>KDV dahil toplam</small>')}
    </div>
    ${ev.date && dayDiff(evEnd(ev)) < 0 ? closingPanel(ev, fld) : ''}
    <nav class="seg subseg" aria-label="Etkinlik bölümleri">${tabs.map(([k, l]) =>
      `<button data-evtab="${k}" aria-selected="${evTab === k}">${l}${counts[k] ? ` <span class="n">${counts[k]}</span>` : ''}</button>`).join('')}</nav>
    <div class="evtab" data-kind="${evTab}">${body}</div>
    <div class="dangerzone"><span class="hint">${ev.archived
      ? 'Bu etkinlik arşivde: etkinlik listesinde ve Özet sayfasında görünmez.'
      : isChair()
        ? 'Biten etkinliği arşivle: kayıtları durur ama listeleri karıştırmaz. Silersen görevleri, sponsorları, konuşmacıları ve harcamaları da gider.'
        : 'Biten etkinliği arşivlemeyi ve silmeyi yalnızca başkan yapabilir.'}</span>
      ${isChair() ? `<button class="btn-ghost" data-earchive="${ev.id}">${ev.archived ? 'Arşivden çıkar' : 'Arşivle'}</button>` : ''}
      ${isChair() ? `<button class="btn-ghost danger" data-edel="${ev.id}">Etkinliği sil</button>` : ''}</div>`;
}

// Etkinlik bitince: katılımcı sayısı dönem raporuna gider; notları seneye aynı etkinliği açan görür.
function closingPanel(ev, fld) {
  const area = (k, l, ph) => fld(l, `<textarea data-evf="${k}" rows="3" placeholder="${ph}">${esc(ev[k] || '')}</textarea>`);
  return `<section class="panel t-mint evclose"><header><h2>Kapanış</h2><span class="count">katılımcı sayısı dönem raporuna girer</span></header>
    <div class="fgrid">${fld('Katılımcı sayısı', `<input type="number" min="0" inputmode="numeric" data-evf="attendance" value="${esc(ev.attendance || '')}">`)}</div>
    <div class="fgrid cl3">${area('closeGood', 'İyi giden', 'Salon doluydu, kayıt formu işe yaradı…')}
      ${area('closeBad', 'Geliştirilecek', 'Afiş geç çıktı, ikram yetmedi…')}
      ${area('closeNext', 'Seneye için not', 'Sponsor görüşmelerine eylülde başla…')}</div></section>`;
}

function renderEvTasks(ev) {
  const ts = data.tasks.filter(t => t.eventId === ev.id);
  const phases = cfgList('phases');
  const phOf = t => (phases.some(p => p.id === t.phase) ? t.phase : '');
  const groups = [...phases.map(p => [p.name, p.id]), ['Evresiz', '']];
  const panels = groups.map(([name, id], i) => {
    const g = ts.filter(t => phOf(t) === id).sort(byDue);
    if (!g.length) return '';
    return `<section class="panel t-${TINTS[i % TINTS.length]}"><header><h2>${esc(name)}</h2>
      <span class="count">${g.filter(t => t.status === 'done').length}/${g.length}</span></header>
      <ul class="tasks">${g.map(t => taskItem(t, false)).join('')}</ul></section>`;
  }).join('');
  return `<section class="panel t-lilac"><header><h2>Yeni görev</h2><span class="count">${ts.length} görev</span></header>
    <form class="addrow top" id="evTaskForm" style="border-bottom:0">
      <input name="title" type="text" class="grow" placeholder="Görev ekle…" required>
      <select name="assignee"><option value="">Atanan kişi</option>${peopleOpts()}</select>
      ${dateField('name="due"', '', 'Son tarih')}
      <select name="phase">${optsOf('phases', '', 'Evresiz')}</select>
      <button class="btn">Ekle</button></form></section>
    ${panels || '<section class="panel"><div class="empty"><b>Henüz görev yok.</b><span>Yukarıdan ekle.</span></div></section>'}`;
}

// ---------- sponsor / konuşmacı ----------
function nextPill(r, statusKey) {
  if (!r.nextDate || kindOf(statusKey, r.statusId) !== 'open') return '';
  const d = dayDiff(r.nextDate), f = fmt(r.nextDate);
  const cls = d < 0 ? 'late' : d <= 3 ? 'soon' : 'nodate';
  return `<span class="pill ${cls}">takip: ${f}${d < 0 ? ` · ${-d} gün gecikti` : d === 0 ? ' · bugün' : ''}</span>`;
}
// Ortak satır: avatar, başlık + etiketler, durum, sorumlu, düzenle / sil
function recRow(kind, r, sub, pills) {
  const R = REC[kind];
  const people = ('<option value="">Sorumlu</option>' + peopleOpts()).replace(`value="${r.ownerId}"`, `value="${r.ownerId}" selected`);
  return `<li class="task rec" data-rid="${r.id}">
    <span class="av">${esc(String(R.title(r) || '?').charAt(0).toUpperCase())}</span>
    <div class="tx"><span class="tt">${esc(R.title(r))}</span>
      <div class="meta">${pills || ''}${sub.filter(Boolean).map(x => `<span class="sub">${esc(x)}</span>`).join('<span class="dot">·</span>')}${nextPill(r, R.statusKey)}</div>
      ${r.note ? `<div class="note">${esc(r.note)}</div>` : ''}</div>
    <select class="who${stClass(R.statusKey, r.statusId)}" data-rec-status title="Durum">${optsOf(R.statusKey, r.statusId)}</select>
    <select class="who${hasPerson(r.ownerId) ? '' : ' none'}" data-rec-owner title="Sorumlu">${people}</select>
    <div class="tact"><button data-rec-edit title="Düzenle">✎</button><button class="del" data-rec-del title="Sil">✕</button></div></li>`;
}
// Üst panel: başlık, ekle düğmesi, durum çipleri, özet satırları
function recTop(kind, all, hints) {
  const R = REC[kind], sf = recFilter[kind], statuses = cfgList(R.statusKey);
  const chip = (id, label, n) => `<button class="chip" aria-pressed="${sf === id}" data-recf="${id}">${label}<span class="n">${n}</span></button>`;
  const chips = chip('', 'Tümü', all.length) + statuses.filter(s => all.some(r => r.statusId === s.id) || sf === s.id)
    .map(s => chip(s.id, esc(s.name), all.filter(r => r.statusId === s.id).length)).join('');
  return `<section class="panel t-mint"><header><h2>${kind === 'sponsors' ? 'Sponsorlar' : 'Konuşmacılar'}</h2>
      <span class="count">${all.length}</span><button class="btn sm" data-rec-add="${kind}">+ ${R.one} ekle</button></header>
    ${all.length ? `<div class="chips pad">${chips}</div>${hints}` : `<p class="hint">Henüz ${R.one.toLowerCase()} eklenmedi.</p>`}</section>`;
}
const countParts = (items, count) => items.map(i => [i.name, count(i)]).filter(x => x[1])
  .map(([n, c]) => `${esc(n)} <b>${c}</b>`).join(' · ');
const recOrder = (kind, shown) => {
  const R = REC[kind], st = cfgList(R.statusKey);
  const o = r => { const i = st.findIndex(s => s.id === r.statusId); return i < 0 ? 99 : i; };
  // Konuşmacılarda oturum sırası verilmişse önce ona bakılır.
  const seq = r => (kind === 'speakers' && Number(r.order) ? Number(r.order) : 999);
  return shown.sort((a, b) => o(a) - o(b) || seq(a) - seq(b) || String(R.title(a)).localeCompare(String(R.title(b)), 'tr'));
};
const groupPanel = (title, tint, count, rows) => `<section class="panel t-${tint}"><header><h2>${esc(title)}</h2>
  <span class="count">${count}</span></header><ul class="tasks recs">${rows}</ul></section>`;

// Etkinlik bağları
const dealOf = (sp, evId) => (sp.deals || []).find(d => d.eventId === evId);
const sponsorsOf = evId => data.sponsors.filter(sp => dealOf(sp, evId));
const isSeason = sp => !!(sp.typeId || Number(sp.amount));
const dealAmount = (sp, evId) => { const d = dealOf(sp, evId); return Number(d && d.amount) || 0; };
const amountPill = r => (Number(r.amount) ? `<span class="pill fc">${money(r.amount)}</span>` : '');
const pledges = (r, side) => (r[side] || []);
const pledgeCount = r => {
  const all = pledges(r, 'weOwe').concat(pledges(r, 'theyOwe'));
  return all.length ? [all.filter(x => x.done).length, all.length] : null;
};
const pledgePill = r => {
  const c = pledgeCount(r);
  return `<button class="pill pledge${c && c[0] === c[1] ? ' ok' : ''}" data-pledge="${r.id}" type="button"
    title="Haklar ve sorumluluklar">⇄ ${c ? `${c[0]}/${c[1]}` : 'taahhüt'}</button>`;
};

// Dönem sponsoru: tek bir etkinliğe ait değil, istenen etkinliklere bağlanır.
// Bu etkinliğe henüz bağlanmamış sponsorlar: tek tıkla bağlanır.
function seasonPanel(ev) {
  const free = data.sponsors.filter(r => !dealOf(r, ev.id))
    .sort((a, b) => (isSeason(b) - isSeason(a)) || String(a.company || '').localeCompare(String(b.company || ''), 'tr'));
  const rows = free.map(r => {
    const pills = (isSeason(r) ? `<span class="pill ct">dönem sponsoru${nameOf('sponsorTypes', r.typeId) ? ' · ' + esc(nameOf('sponsorTypes', r.typeId)) : ''}</span>` : '') +
      amountPill(r) +
      `<button class="pill link" type="button" data-seasonlink="${r.id}">+ bu etkinliğe bağla</button>`;
    return recRow('sponsors', r, [r.contact], pills);
  }).join('');
  return `<section class="panel t-butter"><header><h2>Bağlanmamış sponsorlar</h2><span class="count">${free.length}</span>
      <button class="btn-ghost sm" data-goto="sponsors">Sponsorlar sekmesi →</button></header>
    ${free.length ? `<ul class="tasks recs">${rows}</ul>`
      : `<p class="hint">${data.sponsors.length ? 'Kayıtlı bütün sponsorlar bu etkinliğe bağlı.'
        : 'Henüz hiç sponsor şirketi yok. Yukarıdaki “+ Sponsor ekle” ile ilkini ekleyebilir ya da Sponsorlar sekmesinden şirketleri girebilirsin.'}</p>`}</section>`;
}

function renderSponsors(ev) {
  const all = sponsorsOf(ev.id), sf = recFilter.sponsors;
  const shown = recOrder('sponsors', all.filter(r => !sf || r.statusId === sf));
  const live = all.filter(r => kindOf('sponsorStatuses', r.statusId) !== 'lost');
  const dl = r => dealOf(r, ev.id) || {};
  const areaLine = countParts(cfgList('sponsorAreas'), a => live.filter(r => dl(r).areaId === a.id).length);
  const contribLine = countParts(cfgList('sponsorContribs'), c => live.filter(r => (dl(r).contribIds || []).includes(c.id)).length);
  const hints = (areaLine ? `<p class="hint"><b>Alan:</b> ${areaLine}</p>` : '') + (contribLine ? `<p class="hint"><b>Katkı:</b> ${contribLine}</p>` : '');
  const areas = cfgList('sponsorAreas');
  const areaOf = r => { const d = dealOf(r, ev.id) || {}; return areas.some(a => a.id === d.areaId) ? d.areaId : ''; };
  const groups = [...areas.map(a => [a.name, a.id]), ['Alan belirtilmemiş', '']];
  const panels = groups.map(([name, id], i) => {
    const g = shown.filter(r => areaOf(r) === id);
    if (!g.length) return '';
    return groupPanel(name, TINTS[(i + 1) % TINTS.length], g.length, g.map(r => {
      const d = dealOf(r, ev.id) || {};
      const pills = (nameOf('sponsorTypes', d.typeId) ? `<span class="pill ev">${esc(nameOf('sponsorTypes', d.typeId))}</span>` : '') +
        (isSeason(r) ? '<span class="pill ct">dönem sponsoru</span>' : '') +
        (d.contribIds || []).map(c => nameOf('sponsorContribs', c)).filter(Boolean).map(n => `<span class="pill ct">${esc(n)}</span>`).join('') +
        data.speakers.filter(k => k.sponsorId === r.id && k.eventId === ev.id).map(k => `<span class="pill fc">Konuşmacı: ${esc(k.name)}</span>`).join('');
      const amt = Number(d.amount) ? `<span class="pill fc">${money(d.amount)}</span>` : '';
      return recRow('sponsors', r, [r.contact, r.offer], pills + amt + pledgePill(r) +
        `<button class="pill link" type="button" data-unlink="${r.id}" title="Bu etkinlikten çıkar">✕ bağı kaldır</button>`);
    }).join(''));
  }).join('');
  return recTop('sponsors', all, hints) + (panels || (all.length ? '<p class="hint">Bu durumda kayıt yok.</p>' : '')) + seasonPanel(ev);
}

function renderSpeakers(ev) {
  const all = data.speakers.filter(r => r.eventId === ev.id), sf = recFilter.speakers;
  const shown = recOrder('speakers', all.filter(r => !sf || r.statusId === sf));
  const sponsorOf = r => data.sponsors.find(sp => sp.id === r.sponsorId);
  const live = liveRecs('speakers', 'speakerStatuses', ev);
  const withSp = live.filter(sponsorOf).length;
  const companies = new Set(live.map(r => (r.company || '').trim().toLowerCase()).filter(Boolean)).size;
  const hints = `<p class="hint">${live.length} konuşmacı · ${withSp} sponsorlu · ${live.length - withSp} sponsorsuz · ${companies} şirket</p>`;
  const row = r => {
    const s = sponsorOf(r);
    return recRow('speakers', r, [r.title, r.company, r.topic, r.slot],
      (Number(r.order) ? `<span class="pill ev">${num(r.order)}. oturum</span>` : '') +
      (s ? `<span class="pill ct">${esc(s.company)}</span>` : '') + (r.materials ? '<span class="pill doing">sunum geldi</span>' : ''));
  };
  const a = shown.filter(sponsorOf), b = shown.filter(r => !sponsorOf(r));
  return recTop('speakers', all, hints) +
    (a.length ? groupPanel('Sponsorlu konuşmacılar', 'butter', a.length, a.map(row).join('')) : '') +
    (b.length ? groupPanel('Sponsorsuz konuşmacılar', 'blue', b.length, b.map(row).join('')) : '') +
    (all.length && !shown.length ? '<p class="hint">Bu durumda kayıt yok.</p>' : '');
}

// ---------- linkler ve not ----------
const cleanUrl = u => {
  u = u.trim(); if (!u) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
  return /^https?:\/\//i.test(u) ? u : '';
};
// ---------- gün akışı (program) ----------
// Büyük etkinliklerde saat saat program: kayıt, açılış, oturumlar, ara. Satırlar yerinde düzenlenir.
const pgList = ev => (ev.program || []).slice()
  .sort((a, b) => String(a.time || '99').localeCompare(String(b.time || '99')));
// Saat aralığı: bitiş boş bırakılabilir (tek anlık maddeler için). Doluysa süre dakikaya çevrilir;
// bitiş başlangıçtan önceyse yanlış yazılmıştır, hesaplamak yerine uyarırız.
const pgMin = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? +m[1] * 60 + +m[2] : null; };
function pgSpan(x) {
  const a = pgMin(x && x.time), b = pgMin(x && x.endTime);
  if (a === null || b === null) return null;
  return b - a;
}
function pgSpanLabel(x) {
  const d = pgSpan(x);
  if (d === null) return '';
  if (d <= 0) return '<span class="pill late">saatler ters</span>';
  const h = Math.floor(d / 60), m = d % 60;
  return `<span class="pill nodate">${h ? h + ' sa' : ''}${h && m ? ' ' : ''}${m ? m + ' dk' : ''}</span>`;
}
function renderProgram(ev) {
  const spk = data.speakers.filter(k => k.eventId === ev.id);
  const opts = (cur) => '<option value="">Konuşmacısız</option>' + spk
    .map(k => `<option value="${k.id}"${k.id === cur ? ' selected' : ''}>${esc(k.name)}${k.title ? ' — ' + esc(k.title) : ''}</option>`).join('');
  const rows = pgList(ev).map(x => `<li class="task pg" data-pgid="${x.id}">
    <input type="time" data-pg="time" value="${esc(x.time || '')}" aria-label="Başlangıç saati">
    <span class="pgsep" aria-hidden="true">–</span>
    <input type="time" data-pg="endTime" value="${esc(x.endTime || '')}" aria-label="Bitiş saati">
    <input type="text" data-pg="title" class="grow" value="${esc(x.title || '')}" aria-label="Başlık">
    ${pgSpanLabel(x)}
    <select data-pg="speakerId" class="who" aria-label="Konuşmacı">${opts(x.speakerId)}</select>
    <div class="tact"><button type="button" class="del" data-pgdel title="Sil">✕</button></div></li>`).join('');
  return `<section class="panel t-blue"><header><h2>Gün akışı</h2><span class="count">${(ev.program || []).length}</span></header>
    ${rows ? `<ul class="tasks">${rows}</ul>` : '<div class="empty"><b>Akış yok.</b><span>Kayıt, açılış, oturumlar ve aralar saatleriyle buraya girilir.</span></div>'}
    <form class="addrow" id="pgForm">
      <input type="time" name="time" aria-label="Başlangıç saati">
      <span class="pgsep" aria-hidden="true">–</span>
      <input type="time" name="endTime" aria-label="Bitiş saati">
      <input type="text" name="title" class="grow" placeholder="Oturum, açılış, ara…" required aria-label="Başlık">
      <select name="speakerId" aria-label="Konuşmacı">${opts('')}</select>
      <button class="btn sm">Ekle</button></form></section>`;
}

// ---------- gelirler ----------
function renderIncomes(ev) {
  const fin = canEditExpense(), s = incSum(ev), spent = expSum(expOf(ev)).total;
  const pill = st => `<span class="pill ${st === 'geldi' ? 'st-won' : 'soon'}">${INC_STATE[st] || INC_STATE.gelecek}</span>`;
  const sp = sponsorIncomes(ev).map(x => `<li class="task inc" data-deal="${x.deal.id}">
      <div class="tx"><span class="tt">${esc(x.sp.company || '—')}</span>
        <div class="meta"><span class="sub">sponsorluk</span></div></div>
      <select data-inc="account" aria-label="Hesap"${x.rec.id && !fin ? ' disabled' : ''}>${accOpts(x.account)}</select>
      <select data-inc="state" aria-label="Durum"${fin ? '' : ' disabled'}>${stateOpts(x.state)}</select>
      <b class="etot">${money(x.amount)}</b></li>`).join('');
  const own = incOf(ev).slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(x => `<li class="task rec inc" data-kind="incomes" data-iid="${x.id}" data-rid="${x.id}">
      <div class="tx"><span class="tt">${esc(x.title || '—')}</span>
        <div class="meta">${x.date ? `<span class="sub">${fmt(x.date)}</span><span class="dot">·</span>` : ''}
          <span class="sub">${esc(nameOf('accounts', x.account) || 'hesap seçilmedi')}</span>${pill(x.state)}</div>
        ${x.note ? `<div class="note">${esc(x.note)}</div>` : ''}</div>
      <b class="etot">${money(x.amount)}</b>
      ${fin ? '<div class="tact"><button data-rec-edit title="Düzenle">✎</button><button class="del" data-rec-del title="Sil">✕</button></div>' : ''}</li>`).join('');
  const accs = Object.entries(s.byAcc).filter(([, b]) => b.got || b.due).map(([k, b]) =>
    `<span>${esc(nameOf('accounts', k) || 'Hesap seçilmedi')}: <b>${money(b.got)}</b>${b.due ? ` + ${money(b.due)} bekleniyor` : ''}</span>`).join('');
  return `<section class="panel t-blue"><header><h2>Gelirler</h2><span class="count">${sp ? sponsorIncomes(ev).length + incOf(ev).length : incOf(ev).length}</span>
      <button class="btn sm" data-rec-add="incomes">+ Gelir ekle</button></header>
    ${sp || own ? `<ul class="tasks">${sp}${own}</ul>` : `<div class="empty"><b>Gelir yok.</b><span>Anlaşılan sponsorluklar buraya kendiliğinden gelir; bilet, bağış gibi gelirleri elle ekle.</span></div>`}
    <div class="esum">${accs}<span>Gelen <b>${money(s.got)}</b></span><span>Beklenen <b>${money(s.due)}</b></span>
      <span class="big">Kalan <b>${money(s.got + s.due - spent)}</b></span></div></section>`;
}

// ---------- harcamalar ----------
function renderExpenses(ev) {
  return renderIncomes(ev) + renderExpenseList(ev);
}
function renderExpenseList(ev) {
  const list = expOf(ev).slice().sort((a, b) =>
    (b.date || '').localeCompare(a.date || '') || String(a.title || '').localeCompare(String(b.title || ''), 'tr'));
  const s = expSum(list), wait = expSum(list.filter(claimOpen)).total;
  const rows = list.map(x => {
    const c = expCalc(x);
    return `<li class="task rec exp" data-rid="${x.id}">
      <div class="tx"><span class="tt">${esc(x.title || '—')}</span>
        <div class="meta"><span class="sub">${num(x.qty)} × ${money(x.unit)} + KDV %${num(x.vat)}</span>
          ${x.date ? `<span class="dot">·</span><span class="sub">${fmt(x.date)}</span>` : ''}
          ${payerName(x.payer) ? `<span class="dot">·</span><span class="sub">${esc(payerName(x.payer))}</span>` : ''}
          ${x.invoice ? '<span class="pill nodate">faturalı</span>' : ''}${claimPill(x)}</div>
        ${x.note ? `<div class="note">${esc(x.note)}</div>` : ''}</div>
      <b class="etot">${money(c.total)}</b>
      ${canEditExpense() ? '<div class="tact"><button data-rec-edit title="Düzenle">✎</button><button class="del" data-rec-del title="Sil">✕</button></div>' : ''}</li>`;
  }).join('');
  return `<section class="panel t-mint"><header><h2>Harcamalar</h2><span class="count">${list.length}</span>
      <button class="btn sm" data-rec-add="expenses">+ Harcama ekle</button></header>
    ${list.length ? `<ul class="tasks">${rows}</ul>
      <div class="esum">${wait ? `<span class="warn">Geri alınacak <b>${money(wait)}</b></span>` : ''}
        <span>KDV hariç <b>${money(s.net)}</b></span><span>KDV <b>${money(s.vat)}</b></span>
        <span class="big">Toplam <b>${money(s.total)}</b></span></div>`
      : `<div class="empty"><b>Harcama yok.</b><span>Çanta, afiş, ikram… ne aldıysanız adedi, birim fiyatı ve KDV’siyle buraya yaz.</span></div>`}</section>`;
}

function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }
function renderLinks(ev) {
  const links = ev.links || [];
  return `<section class="panel t-butter"><header><h2>Linkler</h2><span class="count">${links.length}</span></header>
    <form class="addrow top" id="linkForm">
      <input name="title" type="text" placeholder="Ad (ör. Drive klasörü)">
      <input name="url" type="text" class="grow" placeholder="Bağlantı (Drive, form, tasarım…)" required>
      <button class="btn">Ekle</button></form>
    <ul class="tasks lks">${links.map(l => `<li class="task lk"><div class="tx"><a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.title || hostOf(l.url) || l.url)}</a>
      <div class="meta"><span class="sub">${esc(hostOf(l.url))}</span></div></div>
      <div class="tact"><button class="del" data-linkdel="${l.id}" title="Sil">✕</button></div></li>`).join('') ||
      '<li class="hint">Drive klasörü, kayıt formu, afiş dosyası gibi linkleri buraya ekle.</li>'}</ul></section>
    <section class="panel t-lilac"><header><h2>Etkinlik notu</h2></header>
      <div class="evbody"><textarea data-evf="note" placeholder="Bu etkinlik için serbest notlar…">${esc(ev.note || '')}</textarea></div></section>`;
}

// ---------- kayıt penceresi (sponsor / konuşmacı ekle-düzenle) ----------
let recCtx = null;
function openRec(kind, id, scope) {
  const R = REC[kind], cur = id ? data[kind].find(r => r.id === id) : null;
  recCtx = { kind, id, scope };
  $('recTitle').textContent = scope === 'season' ? 'Dönem sponsoru ekle' : `${R.one} ${cur ? 'düzenle' : 'ekle'}`;
  const val = k => {
    const v = cur ? cur[k] : (R.defaults && k in R.defaults ? R.defaults[k]
      : (k === 'statusId' ? (cfgList(R.statusKey)[0] || {}).id : ''));
    return v === undefined || v === null ? '' : v;
  };
  const field = ([k, label, type, req], v, attr) => {
    if (type === 'check') return `<label class="fld chk2"><input type="checkbox" ${attr}="${k}"${v ? ' checked' : ''}> ${label}</label>`;
    if (type.startsWith('multi:')) {
      const opts = cfgList(type.slice(6)), chosen = Array.isArray(v) ? v : [];
      return `<div class="fld wide"><span>${label}</span><div class="mchips" ${attr}="${k}" data-multi>${opts.map(o =>
        `<label class="mchip"><input type="checkbox" value="${o.id}"${chosen.includes(o.id) ? ' checked' : ''}><span>${esc(o.name)}</span></label>`).join('') ||
        '<small class="hint">Ayarlar › Listeler’den seçenek ekleyebilirsin.</small>'}</div></div>`;
    }
    let input;
    if (type === 'account') input = `<select ${attr}="${k}"><option value="">Geri istenmeyecek</option>${cfgList('accounts')
      .map(o => `<option value="a:${o.id}"${v === 'a:' + o.id ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</select>`;
    else if (type === 'acct') input = `<select ${attr}="${k}">${accOpts(v)}</select>`;
    else if (type === 'istate') input = `<select ${attr}="${k}"${canEditExpense() ? '' : ' disabled'}>${stateOpts(v)}</select>`;
    else if (type === 'claim') input = `<select ${attr}="${k}">${Object.entries(CLAIM)
      .map(([ck, cl]) => `<option value="${ck}"${v === ck ? ' selected' : ''}>${cl}</option>`).join('')}</select>`;
    else if (type === 'payer') input = `<select ${attr}="${k}"><option value="">—</option>
      <optgroup label="Hesaptan">${cfgList('accounts').map(o =>
        `<option value="a:${o.id}"${v === 'a:' + o.id ? ' selected' : ''}>${esc(o.name)}</option>`).join('')}</optgroup>
      <optgroup label="Kişi cebinden">${data.people.map(pp =>
        `<option value="p:${pp.id}"${v === 'p:' + pp.id ? ' selected' : ''}>${esc(pp.name)}</option>`).join('')}</optgroup></select>`;
    else if (type === 'num') input = `<input type="text" inputmode="decimal" ${attr}="${k}" value="${esc(v)}">`;
    else if (type === 'area') input = `<textarea ${attr}="${k}">${esc(v)}</textarea>`;
    else if (type === 'date') input = dateBox(attr, k, v, label || 'Tarih');
    else if (type === 'person') input = `<select ${attr}="${k}"><option value="">—</option>${peopleOpts().replace(`value="${v}"`, `value="${v}" selected`)}</select>`;
    else if (type === 'sponsor') input = `<select ${attr}="${k}"><option value="">Şirket yok</option>${data.sponsors
      .slice().sort((x, y) => String(x.company || '').localeCompare(String(y.company || ''), 'tr'))
      .map(sp => `<option value="${sp.id}"${sp.id === v ? ' selected' : ''}>${esc(sp.company)}</option>`).join('')}</select>`;
    else if (type.startsWith('sel:')) { const key = type.slice(4); input = `<select ${attr}="${k}">${optsOf(key, v, key === R.statusKey ? undefined : '—')}</select>`; }
    else input = `<input type="text" ${attr}="${k}" value="${esc(v)}"${req ? ' required' : ''}>`;
    return `<label class="fld${type === 'area' ? ' wide' : ''}"><span>${label}</span>${input}</label>`;
  };
  // Etkinlik içinden açıldıysa o etkinliğe özel sponsorluk alanları da sorulur.
  const dealEv = kind === 'sponsors' && view === 'event' && evSel ? evSel : '';
  const deal = dealEv && cur ? (dealOf(cur, dealEv) || {}) : {};
  // Etkinliğe sponsor eklerken çoğu zaman şirket zaten kayıtlıdır: önce onu seçtir.
  const pickable = dealEv && !cur ? data.sponsors.filter(sp => !dealOf(sp, dealEv))
    .sort((x, y) => String(x.company || '').localeCompare(String(y.company || ''), 'tr')) : [];
  const picker = pickable.length ? `<label class="fld wide"><span>Var olan sponsoru bağla</span>
    <select id="recPick"><option value="">— yeni şirket ekleyeceğim —</option>${pickable.map(sp =>
      `<option value="${sp.id}">${esc(sp.company)}${isSeason(sp) ? ' · dönem sponsoru' : ''}</option>`).join('')}</select></label>
    <p class="set-hint">Birini seçersen aşağıdaki şirket bilgileri o kayıttan gelir; yalnızca bu etkinlikteki sponsorluğu doldurursun.</p>` : '';
  // Pencere her açılışta sıfırdan: önceki kayıttan ya da vazgeçilen düzenlemeden hiçbir değer kalmasın.
  $('recBody').innerHTML = `<div class="fgrid">${picker}</div><div class="fgrid" id="recCo">${R.fields.map(f => field(f, val(f[0]), 'data-f')).join('')}</div>` +
    (dealEv ? `<p class="set-hint">Bu etkinlikteki sponsorluk</p><div class="fgrid">${(R.dealFields || [])
      .map(f => field(f, deal[f[0]] === undefined ? (f[2] === 'num' ? 0 : '') : deal[f[0]], 'data-d')).join('')}</div>` : '');
  const pick = $('recPick');
  if (pick) pick.onchange = () => {
    // Var olan seçilince şirket alanları gizlenir; kayıt o şirkete bağlanır.
    $('recCo').hidden = !!pick.value;
    const co = $('recBody').querySelector('[data-f="company"]');
    if (co) co.required = !pick.value;
  };
  $('dlgRec').showModal();
  const first = $('recBody').querySelector('input[type=text]'); if (first) first.focus();
}
$('recForm').onsubmit = e => {
  e.preventDefault();
  if (!recCtx) return;
  const { kind, id } = recCtx, vals = {};
  const read = (el, into, key) => {
    into[key] = el.hasAttribute('data-multi') ? [...el.querySelectorAll('input:checked')].map(i => i.value)
      : el.type === 'checkbox' ? el.checked : el.value.trim();
  };
  $('recBody').querySelectorAll('[data-f]').forEach(el => read(el, vals, el.dataset.f));
  const dealVals = {};
  $('recBody').querySelectorAll('[data-d]').forEach(el => read(el, dealVals, el.dataset.d));
  REC[kind].fields.forEach(([k, , type]) => { if (type === 'num') vals[k] = parseNum(vals[k]); });
  (REC[kind].dealFields || []).forEach(([k, , type]) => { if (type === 'num' && k in dealVals) dealVals[k] = parseNum(dealVals[k]); });
  let rec, wasWon = false;
  if (id) { rec = data[kind].find(r => r.id === id); wasWon = kindOf(REC[kind].statusKey, rec.statusId) === 'won'; Object.assign(rec, vals); }
  else if (kind === 'sponsors') {
    const pickEl = document.getElementById('recPick'), picked = pickEl && pickEl.value;
    if (picked) rec = data.sponsors.find(x => x.id === picked);   // var olan şirkete bağlanıyoruz
    else { rec = Object.assign({ id: uid(), deals: [] }, vals); data[kind].push(rec); }
  }
  else { rec = Object.assign({ id: uid(), eventId: evSel }, vals); data[kind].push(rec); }
  // Etkinlik bazlı sponsorluk: o etkinliğin bağı güncellenir ya da açılır.
  if (kind === 'sponsors' && Object.keys(dealVals).length && evSel && view === 'event') {
    const deals = rec.deals || (rec.deals = []);
    let d = deals.find(x => x.eventId === evSel);
    if (!d) { d = { id: uid(), eventId: evSel }; deals.push(d); }
    Object.assign(d, dealVals);
  }
  $('dlgRec').close(); recCtx = null;
  offerFollowTasks(kind, rec, wasWon);
  save();
};
$('recCancel').onclick = $('recX').onclick = () => { $('dlgRec').close(); recCtx = null; };
$('dlgRec').addEventListener('click', e => { if (e.target === $('dlgRec')) $('dlgRec').close(); });

// ---------- olaylar ----------
// Şablon görevleri: etkinliğe kaç gün kala olduğuna göre evreye de yerleşir
function addTemplateTasks(ev, key) {
  const tpl = TEMPLATES[key] || TEMPLATES.bos;
  const phaseFor = b => { const id = b >= 15 ? 'hazirlik' : b >= 3 ? 'tanitim' : b >= 0 ? 'gun' : 'sonrasi'; return cfgList('phases').some(p => p.id === id) ? id : ''; };
  tpl.items.forEach(([title, before]) => data.tasks.push(newTask({
    title, due: ev.date ? addDays(ev.date, -before) : '', eventId: ev.id, phase: phaseFor(before) })));
}
$('eventForm').onsubmit = e => {
  e.preventDefault();
  const first = cfgList('eventStatuses')[0];
  const ev = { id: uid(), title: $('eTitle').value.trim(), date: $('eDate').value, endDate: $('eDateEnd').value,
    type: $('eType').value, status: first ? first.id : '', note: '', links: [] };
  data.events.push(ev);
  addTemplateTasks(ev, $('eTemplate').value);
  $('eTitle').value = ''; setDate($('eDate'), ''); setDate($('eDateEnd'), '');
  save();
};

const mainEl = document.querySelector('main');
mainEl.addEventListener('click', e => {
  const op = e.target.closest('[data-open-event]');
  if (op) { const t = e.target.closest('[data-open-tab]'); openEvent(op.dataset.openEvent, t ? t.dataset.openTab : 'tasks'); return; }
  const ef = e.target.closest('[data-efilter]');
  if (ef) { evFilter = ef.dataset.efilter; render(); return; }
  if (view !== 'event') return;
  const q = s => e.target.closest(s);
  if (q('[data-back]')) { view = 'events'; render(); return; }
  const tab = q('[data-evtab]');
  if (tab) { evTab = tab.dataset.evtab; render(); return; }
  const arc = isChair() && q('[data-earchive]');
  if (arc) {
    const ev = evOf(arc.dataset.earchive);
    ask(ev.archived ? 'Etkinlik arşivden çıkarılsın mı?'
      : 'Etkinlik arşive kaldırılsın mı? Listelerde ve Özet sayfasında görünmez olacak.', () => {
      ev.archived = !ev.archived;
      if (ev.archived) { evFilter = 'arsiv'; view = 'events'; }
      save();
    }, { ok: ev.archived ? 'Arşivden çıkar' : 'Arşive kaldır' });
    return;
  }
  const del = isChair() && q('[data-edel]');
  if (del) {
    const id = del.dataset.edel;
    ask('Etkinlik; görevleri, konuşmacıları, harcamaları ve gelirleriyle birlikte silinsin mi? Sponsor şirketleri kalır, yalnızca bu etkinlikle bağları kopar.', () => {
    data.events = data.events.filter(x => x.id !== id);
    data.tasks = data.tasks.filter(t => t.eventId !== id);
    data.sponsors.forEach(sp => { sp.deals = (sp.deals || []).filter(d => d.eventId !== id); }); // şirket kalır, bağı gider
    data.speakers = data.speakers.filter(r => r.eventId !== id);
    data.expenses = (data.expenses || []).filter(r => r.eventId !== id);
    data.incomes = (data.incomes || []).filter(r => r.eventId !== id);
    data.meetings.forEach(m => { if (m.eventId === id) m.eventId = ''; });
    view = 'events'; save();
    }, { ok: 'Sil', danger: true });
    return;
  }
  const pd = q('[data-pgdel]');
  if (pd) {
    const ev2 = evOf(evSel), id = pd.closest('[data-pgid]').dataset.pgid;
    ev2.program = (ev2.program || []).filter(x => x.id !== id);
    save(); return;
  }
  const sl = q('[data-seasonlink]');
  if (sl) {
    const r = data.sponsors.find(x => x.id === sl.dataset.seasonlink);
    if (r && !dealOf(r, evSel)) (r.deals || (r.deals = [])).push({ id: uid(), eventId: evSel, typeId: '', amount: 0, areaId: '', contribIds: [] });
    save(); return;
  }
  const ul = q('[data-unlink]');
  if (ul) {
    ask('Bu sponsorun etkinlikle bağı kaldırılsın mı? Şirket kaydı Sponsorlar sekmesinde kalır.', () => {
      const r = data.sponsors.find(x => x.id === ul.dataset.unlink);
      if (r) r.deals = (r.deals || []).filter(d => d.eventId !== evSel);
      save();
    }, { ok: 'Bağı kaldır', danger: true });
    return;
  }
  const pl = q('[data-pledge]');
  if (pl) { openPledge(pl.dataset.pledge); return; }
  const add = q('[data-rec-add]');
  if (add) { openRec(add.dataset.recAdd, null, add.dataset.recScope); return; }
  const host = q('.evtab');
  let kind = host && host.dataset.kind;
  const row = q('li.rec');
  if (row && row.dataset.kind) kind = row.dataset.kind;           // aynı sekmede gelir ve harcama
  if (row && (kind === 'expenses' || kind === 'incomes') && !canEditExpense()) return;   // başkan + Finans YK
  if (row && q('[data-rec-edit]')) { openRec(kind, row.dataset.rid); return; }
  if (row && q('[data-rec-del]')) {
    const rid = row.dataset.rid;
    ask('Kayıt silinsin mi?', () => { dropWithTasks(kind, rid); save(); }, { ok: 'Sil', danger: true });
    return;
  }
  const rf = q('[data-recf]');
  if (rf) { recFilter[kind] = recFilter[kind] === rf.dataset.recf ? '' : rf.dataset.recf; render(); return; }
  const ld = q('[data-linkdel]');
  if (ld) { const ev = evOf(evSel); ev.links = (ev.links || []).filter(l => l.id !== ld.dataset.linkdel); save(); }
});
mainEl.addEventListener('change', e => {
  if (view !== 'event') return;
  const t = e.target, ev = evOf(evSel), host = t.closest('.evtab');
  const pgRow = t.closest('[data-pgid]');
  if (pgRow && t.dataset.pg && ev) {
    const x = (ev.program || []).find(y => y.id === pgRow.dataset.pgid);
    if (x) { x[t.dataset.pg] = t.value; saveFrom(t); }
    return;
  }
  if (t.dataset.evf && ev) {
    const f = t.dataset.evf; let v = t.type === 'checkbox' ? t.checked : t.value;
    if (f === 'title') { v = String(v).trim(); if (!v) { render(); return; } }
    ev[f] = v; saveFrom(t); return;
  }
  const incRow = t.dataset.inc && t.closest('li[data-deal]');
  if (incRow && ev) {
    const id = 'deal-' + incRow.dataset.deal, list = data.incomes || (data.incomes = []);
    let r = list.find(x => x.id === id);
    if (!r) { r = { id, eventId: ev.id, dealId: incRow.dataset.deal, title: 'Sponsorluk', account: '', state: 'gelecek' }; list.push(r); }
    r[t.dataset.inc] = t.value; saveFrom(t); return;
  }
  const row = t.closest('li.rec');
  if (row && host) {
    const r = data[host.dataset.kind].find(x => x.id === row.dataset.rid);
    if (t.hasAttribute('data-rec-status')) {
      const wasWon = kindOf(REC[host.dataset.kind].statusKey, r.statusId) === 'won';
      r.statusId = t.value;
      offerFollowTasks(host.dataset.kind, r, wasWon);
    }
    else if (t.hasAttribute('data-rec-owner')) r.ownerId = t.value;
    else return;
    save();
  }
});
mainEl.addEventListener('submit', e => {
  if (view !== 'event') return;
  const f = e.target, el = f.elements, ev = evOf(evSel);
  if (f.id === 'pgForm') {
    e.preventDefault();
    (ev.program || (ev.program = [])).push({ id: uid(), time: el.time.value, endTime: el.endTime.value,
      title: el.title.value.trim(), speakerId: el.speakerId.value, note: '' });
    save();
  } else if (f.id === 'evTaskForm') {
    e.preventDefault();
    data.tasks.push(newTask({ title: el.title.value.trim(), assignees: el.assignee.value ? [el.assignee.value] : [], due: el.due.value,
      eventId: ev.id, phase: el.phase.value }));
    save();
  } else if (f.id === 'linkForm') {
    e.preventDefault();
    const url = cleanUrl(el.url.value);
    if (!url) { say('Geçerli bir web adresi yaz (https://…).'); return; }
    (ev.links = ev.links || []).push({ id: uid(), title: el.title.value.trim(), url });
    save();
  }
});

// Kayıt silinince ondan açılmış şablon görevleri ortada kalmasın: sayısıyla birlikte sorulur.
function dropWithTasks(kind, rid) {
  data[kind] = data[kind].filter(r => r.id !== rid);
  if (kind === 'sponsors') data.speakers.forEach(k => { if (k.sponsorId === rid) k.sponsorId = ''; });
  const own = data.tasks.filter(t => t.srcId === rid);
  if (own.length && canDeleteTask())
    ask(`Bu kayıttan açılmış ${own.length} görev var. Onlar da silinsin mi?`,
      () => { data.tasks = data.tasks.filter(t => t.srcId !== rid); save(); }, { ok: 'Görevleri de sil', danger: true });
}

// ---------- haklar ve sorumluluklar ----------
// Tanıtım dosyalarında iki taraflı taahhüt var: biz görünürlük, stant, rapor veriyoruz;
// sponsor ödeme, logo, vaka, jüri veriyor. Maddeler elle eklenip silinir; şablon dayatılmaz.
// [kayıttaki alan, başlık, Ayarlar'daki şablon listesi]
const PSIDES = [['weOwe', 'Biz ne söz verdik', 'pledgeWe'], ['theyOwe', 'Onlar ne söz verdi', 'pledgeThey']];
const pledgeTpl = side => (PSIDES.find(x => x[0] === side) || [])[2];
let pledgeId = null;
const pledgeRec = () => data.sponsors.find(x => x.id === pledgeId);
function openPledge(id) { pledgeId = id; $('pledgeBody').innerHTML = ''; if (renderPledge()) $('dlgPledge').showModal(); }
function renderPledge() {
  const r = pledgeRec();
  if (!r) { $('dlgPledge').close(); return false; }
  $('pledgeTitle').textContent = r.company || 'Sponsor';
  $('pledgeBody').html = PSIDES.map(([k, label, tpl]) => {
    const list = r[k] || [];
    return `<section class="panel t-lilac"><header><h2>${label}</h2>
      <span class="count">${list.filter(x => x.done).length}/${list.length}</span></header>
      <ul>${list.map(x => `<li class="pl${x.done ? ' done' : ''}" data-pside="${k}" data-pid="${x.id}">
        <button class="chk" type="button" data-pdone aria-label="Tamamlandı">${CHECK}</button>
        <span class="tt">${esc(x.text)}</span>
        <button class="del" type="button" data-prm title="Sil">✕</button></li>`).join('')
        || '<li class="hint" style="padding:10px 16px">Henüz madde yok.</li>'}</ul>
      <form class="addrow" data-pside="${k}"><input type="text" name="text" class="grow" placeholder="Madde ekle…" required
        aria-label="${label}"><button class="btn sm">Ekle</button>
        ${cfgList(tpl).length ? `<button type="button" class="btn-ghost sm" data-pfill="${k}">Şablondan doldur</button>` : ''}
        </form></section>`;
  }).join('');
  return true;
}
$('dlgPledge').addEventListener('click', e => {
  if (e.target === $('dlgPledge')) { $('dlgPledge').close(); return; }
  const fill = e.target.closest('[data-pfill]');
  if (fill) {
    // Şablondaki maddelerden listede olmayanları ekler; var olanlara dokunmaz.
    const r0 = pledgeRec(), side = fill.dataset.pfill, list = r0[side] || (r0[side] = []);
    cfgList(pledgeTpl(side)).forEach(t => { if (!list.some(y => y.text === t.name)) list.push({ id: uid(), text: t.name, done: false }); });
    save(); renderPledge(); return;
  }
  const r = pledgeRec(), li = e.target.closest('[data-pid]');
  if (!r || !li) return;
  const list = r[li.dataset.pside] || [], x = list.find(y => y.id === li.dataset.pid);
  if (!x) return;
  if (e.target.closest('[data-pdone]')) x.done = !x.done;
  else if (e.target.closest('[data-prm]')) r[li.dataset.pside] = list.filter(y => y.id !== x.id);
  else return;
  save(); renderPledge();
});
$('dlgPledge').addEventListener('submit', e => {
  e.preventDefault();
  const r = pledgeRec(), side = e.target.dataset.pside;
  if (!r || !side) return;
  (r[side] || (r[side] = [])).push({ id: uid(), text: e.target.elements.text.value.trim(), done: false });
  save(); renderPledge();
});
$('pledgeX').onclick = $('pledgeClose').onclick = () => $('dlgPledge').close();
