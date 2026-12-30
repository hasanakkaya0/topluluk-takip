const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');

// Etkinlik detayını doğrudan aç / kayıt penceresini doldur
const openEv = (a, id = 'e1', tab) => a.w.eval(`openEvent('${id}', ${tab ? `'${tab}'` : 'undefined'})`);
const fillDeal = (a, vals) => {
  for (const [k, v] of Object.entries(vals)) {
    const el = a.w.document.querySelector(`#recBody [data-d="${k}"]`);
    if (el.hasAttribute('data-multi')) el.querySelectorAll('input').forEach(i => { i.checked = v.includes(i.value); });
    else el.value = v;
  }
};
const fill = (a, vals) => {
  for (const [k, v] of Object.entries(vals)) {
    const el = a.w.document.querySelector(`#recBody [data-f="${k}"]`);
    if (el.hasAttribute('data-multi')) el.querySelectorAll('input').forEach(i => { i.checked = v.includes(i.value); });
    else if (el.type === 'checkbox') el.checked = v; else el.value = v;
  }
};
const text = a => a.$('evDetail').textContent.replace(/\s+/g, ' ');

const seed = () => ({
  people: [{ id: 'p1', name: 'Ayşe Yılmaz', title: 'Sponsorluk' }, { id: 'p2', name: 'Mert' }],
  events: [{ id: 'e1', title: 'Zirve', date: iso(20) }],
  tasks: [
    { id: 't1', title: 'Geciken iş', assignee: 'p1', due: iso(-3), status: 'todo', eventId: 'e1' },
    { id: 't2', title: 'Bu hafta', assignee: 'p1', due: iso(2), status: 'doing', eventId: '' },
    { id: 't3', title: 'Bitti', assignee: 'p2', due: iso(1), status: 'done', eventId: 'e1' },
    { id: 't4', title: 'Sahipsiz', assignee: '', due: iso(5), status: 'todo', eventId: '' }
  ]
});

test('hatasız açılır ve varsayılan görünüm Özet', () => {
  const a = boot();
  assert.equal(a.get('view'), 'summary');
  assert.equal(a.$('viewSummary').hidden, false);
  assert.deepEqual(a.errors, []);
});

test('dört sekme de hatasız çizilir', () => {
  const a = boot(seed());
  for (const v of ['summary', 'all', 'events', 'cal']) {
    a.show(v);
    const id = v[0].toUpperCase() + v.slice(1);
    assert.equal(a.$('view' + id).hidden, false, v);
  }
  assert.deepEqual(a.errors, []);
});

test('şablonlu etkinlik: görevler etkinlik gününden geriye doğru tarihlenir', () => {
  const a = boot();
  a.$('eTitle').value = 'Büyük Zirve';
  a.$('eDate').value = '2027-01-30';
  a.$('eTemplate').value = 'buyuk';
  a.fire(a.$('eventForm'), 'submit');
  const tasks = a.get('data.tasks');
  assert.equal(tasks.length, 13);
  assert.equal(tasks.find(t => t.title.startsWith('Bütçe')).due, '2026-12-01'); // 60 gün önce
  assert.equal(tasks.find(t => t.title.startsWith('Geri bildirim')).due, '2027-02-06'); // 7 gün sonra
  assert.ok(tasks.every(t => t.eventId && !t.assignees.length && t.status === 'todo'));
});

test('tarihsiz etkinlik şablonu görevleri tarihsiz bırakır', () => {
  const a = boot();
  a.$('eTitle').value = 'Taslak'; a.$('eTemplate').value = 'workshop';
  a.fire(a.$('eventForm'), 'submit');
  assert.ok(a.get('data.tasks').every(t => t.due === ''));
});

test('görev satırından kişi, tarih ve durum değiştirilir', () => {
  const a = boot(seed());
  a.show('all');
  a.w.eval("openTask = 't4'; render()");   // Görevler'de satır sade; düzenleme açınca
  const li = a.w.document.querySelector('#list li[data-id="t4"]');
  const set = (act, v) => { const el = li.querySelector(`[data-act=${act}]`); el.value = v; a.fire(el, 'change'); };
  set('assignee', 'p2');
  assert.equal(a.get('data.tasks.find(t=>t.id==="t4").assignees[0]'), 'p2');
  a.w.document.querySelector('#list li[data-id="t4"] [data-act=due]').value = iso(9);
  a.fire(a.w.document.querySelector('#list li[data-id="t4"] [data-act=due]'), 'change');
  assert.equal(a.get('data.tasks.find(t=>t.id==="t4").due'), iso(9));
  const row = () => a.w.document.querySelector('#list li[data-id="t4"]');
  row().querySelector('[data-act=doing]').click();
  assert.equal(a.get('data.tasks.find(t=>t.id==="t4").status'), 'doing');
  row().querySelector('[data-act=toggle]').click();
  assert.equal(a.get('data.tasks.find(t=>t.id==="t4").status'), 'done');
  assert.ok(row().classList.contains('done'));
  row().querySelector('[data-act=toggle]').click(); // tekrar tıklayınca geri açılır
  assert.equal(a.get('data.tasks.find(t=>t.id==="t4").status'), 'todo');
});

test('etkinliksiz görev eklenir ve filtre sadece onları gösterir', () => {
  const a = boot(seed());
  a.show('all');
  a.$('fTitle').value = 'Kira öde';
  a.fire(a.$('taskForm'), 'submit');
  a.$('filterEvent').value = 'none';
  a.fire(a.$('filterEvent'), 'change');
  const titles = [...a.w.document.querySelectorAll('#list .tt')].map(n => n.textContent);
  assert.ok(titles.includes('Kira öde') && titles.includes('Sahipsiz'));
  assert.ok(!titles.includes('Geciken iş'));
});

test('etkinlik detayı: görev evreyle birlikte eklenir ve evre başlığı altında görünür', () => {
  const a = boot(seed());
  openEv(a);
  const f = a.$('evTaskForm');
  f.elements.title.value = 'Afiş'; f.elements.assignee.value = 'p2'; f.elements.due.value = iso(7); f.elements.phase.value = 'tanitim';
  a.fire(f, 'submit');
  const t = a.get('data.tasks.find(t=>t.title==="Afiş")');
  assert.equal(t.eventId, 'e1'); assert.equal(t.assignees[0], 'p2'); assert.equal(t.due, iso(7)); assert.equal(t.phase, 'tanitim');
  const heads = [...a.w.document.querySelectorAll('#evDetail .evtab .panel>header h2')].map(n => n.textContent);
  assert.ok(heads.includes('Tanıtım')); assert.ok(heads.includes('Evresiz')); // seed görevlerinin evresi yok
});

test('etkinlik silinince görevleri, sponsorları ve konuşmacıları da silinir; bağımsız görevler kalır', () => {
  const a = boot(seed());
  a.get(`data.sponsors.push({id:'s1',company:'X',statusId:'aday',deals:[{id:'d1',eventId:'e1'}]}); data.speakers.push({id:'k1',eventId:'e1',name:'Y',statusId:'aday'})`);
  openEv(a);
  a.w.document.querySelector('[data-edel]').click();
  assert.equal(a.get('data.events.length'), 0);
  assert.deepEqual(a.get('data.tasks.map(t=>t.id)').sort(), ['t2', 't4']);
  assert.equal(a.get('data.sponsors.length'), 1, 'şirket kaydı kalır'); // yalnızca etkinlik bağı kopar
  assert.deepEqual(a.get('data.sponsors[0].deals'), []);
  assert.equal(a.get('data.speakers.length'), 0);
  assert.equal(a.get('view'), 'events'); // listeye döner
});

test('kişi silinince görevleri atanmamış olur', () => {
  const a = boot(seed());
  a.w.document.querySelector('[data-pdel="p1"]').click();
  assert.equal(a.get('data.people.length'), 1);
  assert.equal(a.get('data.tasks.filter(t=>(t.assignees||[]).includes("p1")).length'), 0);
});

test('ekip: ünvan eklenir, listede isim gibi salt okunur görünür', () => {
  const a = boot();
  a.$('pName').value = 'Deniz'; a.$('pTitle').value = 'Başkan';
  a.fire(a.$('personForm'), 'submit');
  assert.equal(a.get('data.people[0].title'), 'Başkan');
  // isim/ünvan satırda düzenlenmez; yalnızca hesap kodu, posta adresi ve renk kutusu vardır
  assert.equal(a.w.document.querySelectorAll('#peopleList input:not([data-puid]):not([data-pcolor]):not([data-pmail])').length, 0);
  assert.ok(a.$('peopleList').textContent.includes('Deniz') && a.$('peopleList').textContent.includes('Başkan'));
});

test('özet: sayılar doğru ve işler zamana göre bölümlenir', () => {
  const a = boot(seed());
  assert.equal(a.$('dhStat').textContent, 'açık 3 · gecikmiş 1 · bu hafta 2 · atanmamış 1');
  const heads = [...a.w.document.querySelectorAll('.grp>header')].map(n => n.textContent.replace(/\s+/g, ' ').trim());
  assert.deepEqual(heads, ['Gecikenler 1', 'Bu hafta 2']); // boş bölümler gizli
  assert.equal(a.w.document.querySelectorAll('.grp li.task').length, 3);
});

test('özet: kişi çipi filtreler, tekrar tıklayınca kalkar', () => {
  const a = boot(seed());
  const count = () => a.w.document.querySelectorAll('.grp li.task').length;
  a.w.document.querySelector('.chip[data-sperson="p1"]').click();
  assert.equal(count(), 2);
  a.w.document.querySelector('.chip[aria-pressed="true"]').click();
  assert.equal(count(), 3);
  a.w.document.querySelector('.chip[data-sperson="_none"]').click();
  assert.equal(count(), 1);
  assert.equal(a.w.document.querySelector('.grp li.task .tt').textContent, 'Sahipsiz');
});

test('özet: başkana etkinlik kırılımı ve sahipsiz iş uyarısı çıkar', () => {
  const a = boot(seed());
  const box = a.$('summaryBox').textContent.replace(/\s+/g, ' ');
  assert.match(box, /1 iş kimseye verilmedi/);
  assert.match(box, /Etkinlik kırılımı/);
  assert.match(box, /Zirve/);
  assert.equal(/Ekip yükü/.test(box), false, 'kişi kırılımı yerine etkinlik kırılımı');
  // "Dağıt" Görevler'i sahipsizlere filtreler
  a.$('summaryBox').querySelector('[data-filter="_none"]').click();
  assert.equal(a.get('view'), 'all');
  assert.equal(a.$('filterPerson').value, '_none');
  assert.deepEqual([...a.w.document.querySelectorAll('#list li.task .tt')].map(n => n.textContent), ['Sahipsiz']);
  assert.deepEqual(a.errors, []);
});

test('özet: atanmamış işe satırdan kişi atanınca çipler güncellenir', () => {
  const a = boot(seed());
  // Özet'te satırlar sade; atanmamış işe kişi satırın içinden verilir ("Kişi ver")
  const sel = a.w.document.querySelector('li[data-id="t4"] [data-act=assignee]');
  assert.match(sel.options[0].textContent, /Kişi ver/);
  sel.value = 'p2'; a.fire(sel, 'change');
  assert.equal(a.w.document.querySelector('.chip[data-sperson="_none"]'), null); // atanmamış kalmadı
  assert.equal(a.get('data.tasks.find(t=>t.id==="t4").assignees[0]'), 'p2');
});

test('özet: hiç iş yokken boş durum mesajı gösterir', () => {
  const a = boot();
  assert.ok(a.$('summaryBox').textContent.includes('Açık iş yok'));
  assert.deepEqual(a.errors, []);
});

test('takvim: görev doğru güne, kişi filtresi çalışır, telefon listesi dolu', () => {
  const a = boot(seed());
  a.show('cal');
  const today = new Date();
  const target = new Date(today.getFullYear(), today.getMonth(), 15);
  const key = `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-15`;
  a.get(`data.tasks.push({id:'x',title:'Ayın ortası',assignee:'p2',due:'${key}',status:'todo',eventId:''})`);
  a.w.eval('render()');
  const cells = [...a.w.document.querySelectorAll('#calGrid .mo-cell:not(.out)')];
  assert.ok(cells[14].textContent.includes('Ayın ortası'));
  assert.ok(a.$('calAgenda').textContent.includes('Ayın ortası'));
  a.$('calPerson').value = 'p1'; a.fire(a.$('calPerson'), 'change');
  assert.ok(![...a.w.document.querySelectorAll('#calGrid .mo-cell')].some(c => c.textContent.includes('Ayın ortası')));
});

test('takvim: ay ileri/geri gider', () => {
  const a = boot();
  a.show('cal');
  const before = a.$('dhTitle').textContent;
  a.$('calNext').click();
  assert.notEqual(a.$('dhTitle').textContent, before);
  a.$('calPrev').click();
  assert.equal(a.$('dhTitle').textContent, before);
});

test('not: pencere açılır, kaydedilir, silinir; vazgeçince değişmez', () => {
  const a = boot(seed());
  a.show('all');
  a.w.eval("openTask = 't4'; render()");
  const open = () => a.w.document.querySelector('#list li[data-id="t4"] [data-act=note]').click();
  open();
  assert.ok(a.$('dlgNote').hasAttribute('open'));
  assert.equal(a.$('noteText').value, '');
  assert.equal(a.$('noteDel').hidden, true); // henüz not yok
  a.$('noteText').value = '  Drive klasörüne ekle  ';
  a.fire(a.$('noteForm'), 'submit');
  assert.equal(a.get('data.tasks.find(t=>t.id==="t4").note'), 'Drive klasörüne ekle');
  assert.equal(a.$('dlgNote').hasAttribute('open'), false);
  assert.ok(a.$('list').textContent.includes('Drive klasörüne ekle'));
  open();
  assert.equal(a.$('noteText').value, 'Drive klasörüne ekle'); // mevcut not açılır
  a.$('noteText').value = 'başka'; a.$('noteCancel').click();
  assert.equal(a.get('data.tasks.find(t=>t.id==="t4").note'), 'Drive klasörüne ekle'); // vazgeçildi
  open(); a.$('noteDel').click();
  assert.equal(a.get('data.tasks.find(t=>t.id==="t4").note'), '');
});

test('nothing is written to localStorage except appearance and device id', () => {
  const a = boot();
  a.$('fTitle').value = 'Bulutta'; a.fire(a.$('taskForm'), 'submit');
  assert.equal(a.get('data.tasks[0].title'), 'Bulutta');
  const keys = Object.keys(a.w.localStorage).filter(k => !k.startsWith('toplulukTakip.') && k !== 'topluluk-takip-cihaz');
  assert.deepEqual(keys, []);
});

test('XSS: başlıktaki HTML kaçırılır', () => {
  const a = boot();
  a.show('all');
  a.$('fTitle').value = '<img src=x onerror=alert(1)>';
  a.fire(a.$('taskForm'), 'submit');
  assert.equal(a.w.document.querySelectorAll('#list img').length, 0);
  assert.ok(a.$('list').textContent.includes('<img'));
});

test('eski veri (events/title alanı olmayan) hatasız açılır', () => {
  const a = boot({ people: [{ id: 'p', name: 'Eski' }], tasks: [{ id: 't', title: 'x', assignee: 'p', due: '', status: 'todo' }] });
  for (const v of ['summary', 'all', 'events', 'cal']) a.show(v);
  assert.deepEqual(a.errors, []);
});

test('sekme çubuğu seçili görünümü gösterir, ay okları sadece takvimde görünür', () => {
  const a = boot(seed());
  assert.equal(a.$('tabSummary').getAttribute('aria-selected'), 'true');
  assert.equal(a.$('calNavBtns').hidden, true);
  a.$('tabCal').click();
  assert.equal(a.$('tabCal').getAttribute('aria-selected'), 'true');
  assert.equal(a.$('tabSummary').getAttribute('aria-selected'), 'false');
  assert.equal(a.$('calNavBtns').hidden, false);
});

test('özet: yaklaşan etkinliğe tıklayınca etkinlik detayı açılır', () => {
  const a = boot(seed());
  a.w.document.querySelector('[data-open-event="e1"]').click();
  assert.equal(a.get('view'), 'event'); assert.equal(a.get('evSel'), 'e1');
  assert.equal(a.$('dhTitle').textContent, 'Zirve');
});

test('ekip: kişi eklenince isim alanına odaklanır ve ünvan kaydedilir (Enter ile form gönderilir)', () => {
  const a = boot();
  a.$('pName').value = 'Zeynep'; a.$('pTitle').value = 'Koordinatör';
  a.fire(a.$('personForm'), 'submit');
  assert.equal(a.get('data.people[0].title'), 'Koordinatör');
  assert.equal(a.$('pName').value, '');
});

test('ayarlar: pencere açılır, tema / palet / boyut / yerleşim uygulanır ve saklanır', () => {
  const a = boot();
  const root = a.w.document.documentElement;
  a.$('btnSettings').click();
  assert.ok(a.$('dlgSettings').hasAttribute('open'));
  assert.equal(a.w.document.querySelectorAll('#sTheme .opt').length, 3);
  assert.equal(a.w.document.querySelectorAll('#sPal .pal').length, 5);
  a.w.document.querySelector('[data-theme-opt="dark"]').click();
  assert.equal(root.getAttribute('data-theme'), 'dark');
  assert.equal(a.w.document.querySelector('[data-theme-opt="dark"]').getAttribute('aria-pressed'), 'true');
  a.w.document.querySelector('[data-pal-opt="sakiz"]').click();
  assert.equal(root.getAttribute('data-palette'), 'sakiz');
  assert.equal(root.getAttribute('data-theme'), 'dark'); // palet açık/koyu varyantı için tema çözülür
  a.w.document.querySelector('[data-fs-opt="l"]').click();
  a.w.document.querySelector('[data-dens-opt="compact"]').click();
  assert.equal(root.getAttribute('data-fs'), 'l');
  assert.equal(root.getAttribute('data-dens'), 'compact');
  assert.equal(a.w.localStorage.getItem('toplulukTakip.palette'), 'sakiz');
  // varsayılana dönünce öznitelikler ve kayıt temizlenir
  a.w.document.querySelector('[data-pal-opt="default"]').click();
  a.w.document.querySelector('[data-fs-opt="m"]').click();
  a.w.document.querySelector('[data-dens-opt="comfy"]').click();
  a.w.document.querySelector('[data-theme-opt="system"]').click();
  for (const attr of ['data-palette', 'data-fs', 'data-dens', 'data-theme']) assert.equal(root.hasAttribute(attr), false, attr);
  assert.equal(a.w.localStorage.getItem('toplulukTakip.palette'), null);
  a.$('btnCloseSettings').click();
  assert.equal(a.$('dlgSettings').hasAttribute('open'), false);
  assert.deepEqual(a.errors, []);
});

test('ayarlar: üstteki tema düğmesi açık / koyu arasında geçer; kayıtlı tercih yeniden açılışta uygulanır', () => {
  const a = boot();
  const root = a.w.document.documentElement;
  a.$('themeBtn').click();
  assert.equal(root.getAttribute('data-theme'), 'dark');
  a.$('themeBtn').click();
  assert.equal(root.getAttribute('data-theme'), 'light');
  const b = boot(); // aynı localStorage yok: temiz başlangıç, öznitelik yok
  assert.equal(b.w.document.documentElement.hasAttribute('data-theme'), false);
});

test('takvim: güne tıklayınca o günün işleri yan panelde açılır, gün gün gezilir, yoğun gün +N daha der', () => {
  const now = new Date(), y = now.getFullYear(), m = String(now.getMonth() + 1).padStart(2, '0');
  const day = d => `${y}-${m}-${String(d).padStart(2, '0')}`;
  const mk = (id, title, d) => ({ id, title, assignee: 'p1', due: day(d), status: 'todo', eventId: '' });
  const a = boot({ people: [{ id: 'p1', name: 'Ayşe' }], events: [], tasks: [
    mk('a', 'İş A', 10), mk('b', 'İş B', 10), mk('c', 'İş C', 10), mk('d', 'İş D', 10), mk('e', 'İş E', 10), mk('f', 'On birinci', 11)
  ] });
  a.show('cal');
  const cell = d => a.w.document.querySelector(`#calGrid [data-day="${day(d)}"]`);
  assert.ok(cell(10).textContent.includes('+2 daha')); // 5 iş, hücrede 3
  assert.equal(cell(10).querySelectorAll('.mo-it').length, 3);
  cell(10).click();
  assert.ok(cell(10).classList.contains('sel'));
  const titles = () => [...a.w.document.querySelectorAll('#calDayPanel li.task .tt')].map(n => n.textContent);
  assert.deepEqual(titles(), ['İş A', 'İş B', 'İş C', 'İş D', 'İş E']); // hepsi yan panelde
  a.w.document.querySelector('[data-dnav="1"]').click();
  assert.deepEqual(titles(), ['On birinci']);
  a.w.document.querySelector('[data-dnav="-1"]').click();
  a.w.document.querySelector('[data-dnav="-1"]').click();
  assert.deepEqual(titles(), []); // 9'unda iş yok
  assert.ok(a.$('calDayPanel').textContent.includes('tarihli iş yok'));
  // yan paneldeki satırdan düzenleme çalışır
  a.w.document.querySelector(`#calGrid [data-day="${day(11)}"]`).click();
  a.w.document.querySelector('#calDayPanel [data-act=toggle]').click();
  assert.equal(a.get('data.tasks.find(t=>t.id==="f").status'), 'done');
  // seçili güne görev ekleme
  const f = a.$('dayForm');
  f.elements.title.value = 'Hızlı iş'; f.elements.assignee.value = 'p1';
  a.fire(f, 'submit');
  const t = a.get('data.tasks.find(t=>t.title==="Hızlı iş")');
  assert.equal(t.due, day(11)); assert.equal(t.assignees[0], 'p1');
});

test('takvim: gün okları ay sınırını aşar ve ay başlığı güncellenir', () => {
  const a = boot();
  a.show('cal');
  const before = a.$('dhTitle').textContent;
  const first = a.w.document.querySelector('#calGrid .mo-cell[data-day$="-01"]');
  first.click();
  a.w.document.querySelector('[data-dnav="-1"]').click();
  assert.notEqual(a.$('dhTitle').textContent, before); // önceki aya geçti
  a.w.document.querySelector('[data-dnav="1"]').click();
  assert.equal(a.$('dhTitle').textContent, before);
});

// ---------- etkinlik detayı, sponsor / konuşmacı, listeler ----------
test('eski veri (config yok) varsayılan listelerle açılır', () => {
  const a = boot({ people: [], tasks: [] });
  assert.equal(a.get('data.config.sponsorStatuses.length'), 7);
  assert.equal(a.get('data.config.speakerStatuses.length'), 5);
  assert.deepEqual(a.get('data.sponsors'), []);
  const n = a.get('Store.normalize({config:{sponsorTypes:[{id:"x",name:"Özel"}]}}).config');
  assert.equal(n.sponsorTypes.length, 1); assert.equal(n.eventStatuses.length, 5); // kayıtlı liste korunur, eksikler tamamlanır
});

test('etkinlik detayı: listeden açılır, bilgiler düzenlenir, geri dönülür', () => {
  const a = boot(seed());
  a.show('events');
  a.w.document.querySelector('.evlink').click();
  assert.equal(a.get('view'), 'event');
  assert.equal(a.$('tabEvents').getAttribute('aria-selected'), 'true'); // üst sekme seçili kalır
  const f = k => a.w.document.querySelector(`[data-evf="${k}"]`);
  f('status').value = 'gerceklesti'; a.fire(f('status'), 'change');
  assert.equal(a.get('data.events[0].status'), 'gerceklesti');
  f('type').value = 'workshop'; a.fire(f('type'), 'change');
  f('date').value = iso(40); a.fire(f('date'), 'change');
  f('title').value = '  Yeni Ad  '; a.fire(f('title'), 'change');
  assert.deepEqual(a.get('({t:data.events[0].title,y:data.events[0].type,d:data.events[0].date})'), { t: 'Yeni Ad', y: 'workshop', d: iso(40) });
  assert.equal(a.$('dhTitle').textContent, 'Yeni Ad');
  f('title').value = '   '; a.fire(f('title'), 'change'); // boş ad kabul edilmez
  assert.equal(a.get('data.events[0].title'), 'Yeni Ad');
  a.w.document.querySelector('[data-back]').click();
  assert.equal(a.get('view'), 'events');
  a.w.eval("evSel='yok'; view='event'; render()"); // silinmiş etkinlik: listeye düşer
  assert.equal(a.get('view'), 'events');
  assert.deepEqual(a.errors, []);
});

test('etkinlik detayı: sağlık göstergeleri (görev, geciken, atanmamış)', () => {
  const a = boot(seed());
  const h = a.get('evHealth(evOf("e1"))');
  assert.equal(h.total, 2); assert.equal(h.done, 1); assert.equal(h.pct, 50);
  assert.equal(h.late, 1); assert.equal(h.unassigned, 0);
  openEv(a);
  const tiles = [...a.w.document.querySelectorAll('.hstat')].map(n => n.textContent.replace(/\s+/g, ' '));
  assert.ok(tiles[0].includes('1/2')); assert.ok(tiles[1].includes('1'));
});

test('şablonlu etkinlik: görevler gün sayısına göre evrelere yerleşir, yeni etkinlik varsayılan durumla başlar', () => {
  const a = boot();
  a.show('events'); // tip seçenekleri Etkinlikler sekmesi çizilince dolar
  a.$('eTitle').value = 'Zirve'; a.$('eDate').value = '2027-01-30'; a.$('eTemplate').value = 'buyuk'; a.$('eType').value = 'buyuk';
  a.fire(a.$('eventForm'), 'submit');
  const ph = t => a.get(`data.tasks.find(x=>x.title.startsWith("${t}")).phase`);
  assert.equal(ph('Bütçe'), 'hazirlik');           // 60 gün önce
  assert.equal(ph('Hatırlatma'), 'tanitim');       // 3 gün önce
  assert.equal(ph('Ekipman'), 'gun');              // 2 gün önce
  assert.equal(ph('Geri bildirim'), 'sonrasi');    // 7 gün sonra
  assert.deepEqual(a.get('({s:data.events[0].status,t:data.events[0].type,l:data.events[0].links})'), { s: 'planlama', t: 'buyuk', l: [] });
});

test('etkinlik listesi: Süren / Tamamlanan / Tümü filtresi', () => {
  const a = boot({ people: [], tasks: [], events: [
    { id: 'e1', title: 'Süren', date: iso(5), status: 'hazirlik' }, { id: 'e2', title: 'Bitmiş', date: iso(-5), status: 'gerceklesti' }] });
  a.show('events');
  const names = () => [...a.w.document.querySelectorAll('#eventList .evcard h2')].map(n => n.textContent);
  assert.deepEqual(names(), ['Süren']);
  a.w.document.querySelector('[data-efilter="done"]').click();
  assert.deepEqual(names(), ['Bitmiş']);
  a.w.document.querySelector('[data-efilter="all"]').click();
  assert.equal(names().length, 2);
});

test('sponsor: alan, paket ve katkıyla eklenir; durum / sorumlu değişir; düzenlenir; silinir', () => {
  const a = boot(seed());
  openEv(a, 'e1', 'sponsors');
  a.w.document.querySelector('[data-rec-add="sponsors"]').click();
  assert.ok(a.$('dlgRec').hasAttribute('open'));
  fill(a, { company: 'Acme', offer: '50 hediye kartı', ownerId: 'p1', contact: 'Ali', nextDate: iso(2) });
  fillDeal(a, { areaId: 'fuaye', typeId: 'altin', contribIds: ['para', 'cekilis'] });
  a.fire(a.$('recForm'), 'submit');
  const r = a.get('data.sponsors[0]');
  const d = r.deals[0];
  assert.deepEqual([r.company, r.statusId, r.ownerId], ['Acme', 'aday', 'p1']);
  assert.deepEqual([d.eventId, d.areaId, d.typeId], ['e1', 'fuaye', 'altin']);
  assert.deepEqual(d.contribIds, ['para', 'cekilis']);
  assert.equal(a.$('dlgRec').hasAttribute('open'), false);
  const t = text(a);
  assert.ok(t.includes('Acme') && t.includes('Fuaye') && t.includes('Altın') && t.includes('Para') && t.includes('Çekiliş ürünü') && t.includes('50 hediye kartı'));
  assert.equal(a.w.document.querySelector('[data-rec-owner]').value, 'p1');
  const st = a.w.document.querySelector('li.rec [data-rec-status]');
  st.value = 'anlasti'; a.fire(st, 'change');
  assert.equal(a.get('data.sponsors[0].statusId'), 'anlasti');
  assert.ok([...a.w.document.querySelectorAll('.hstat')].some(n => n.textContent.includes('Sponsor') && n.textContent.includes('1/1')));
  a.w.document.querySelector('[data-rec-edit]').click();
  assert.equal(a.w.document.querySelector('#recBody [data-f="company"]').value, 'Acme'); // dolu açılır
  assert.ok(a.w.document.querySelector('#recBody [data-d="contribIds"] input[value="cekilis"]').checked);
  fill(a, { company: 'Acme A.Ş.' });
  fillDeal(a, { contribIds: ['urun'] });
  a.fire(a.$('recForm'), 'submit');
  assert.equal(a.get('data.sponsors.length'), 1); assert.equal(a.get('data.sponsors[0].company'), 'Acme A.Ş.');
  assert.deepEqual(a.get('data.sponsors[0].deals[0].contribIds'), ['urun']);
  a.w.document.querySelector('[data-rec-del]').click();
  assert.equal(a.get('data.sponsors.length'), 0);
});

test('sponsor: alana göre gruplanır; alan ve katkı özetleri reddedilenleri saymaz; durum çipi filtreler', () => {
  const a = boot(seed());
  a.get(`data.sponsors.push(
    {id:'a',company:'A',statusId:'anlasti',deals:[{id:'da',eventId:'e1',areaId:'fuaye',contribIds:['para']}]},
    {id:'b',company:'B',statusId:'red',deals:[{id:'db',eventId:'e1',areaId:'fuaye',contribIds:['para']}]},
    {id:'c',company:'C',statusId:'aday',deals:[{id:'dc',eventId:'e1',areaId:'ikram',contribIds:['urun','cekilis']}]},
    {id:'d',company:'D',statusId:'aday',deals:[{id:'dd',eventId:'e1'}]})`);
  openEv(a, 'e1', 'sponsors');
  const heads = [...a.w.document.querySelectorAll('.evtab .panel>header h2')].map(n => n.textContent);
  assert.deepEqual(heads, ['Sponsorlar', 'Fuaye standı', 'İkram ve ürün', 'Alan belirtilmemiş', 'Bağlanmamış sponsorlar']);
  const t = text(a);
  assert.ok(t.includes('Fuaye standı 1 · İkram ve ürün 1')); // reddedilen B sayılmadı
  assert.ok(t.includes('Para 1') && t.includes('Ürün 1') && t.includes('Çekiliş ürünü 1'));
  assert.deepEqual([...a.w.document.querySelectorAll('li.rec .tt')].map(n => n.textContent), ['A', 'B', 'C', 'D']);
  a.w.document.querySelector('[data-recf="anlasti"]').click();
  assert.equal(a.w.document.querySelectorAll('li.rec').length, 1);
  a.w.document.querySelector('[data-recf="anlasti"]').click(); // tekrar tıklayınca kalkar
  assert.equal(a.w.document.querySelectorAll('li.rec').length, 4);
});

test('konuşmacı: onaylı ve şirket sayısı (aynı şirket tek sayılır), reddedilen sayılmaz', () => {
  const a = boot(seed());
  a.get(`data.speakers.push({id:'s1',eventId:'e1',name:'A',company:'Acme',statusId:'onay'},{id:'s2',eventId:'e1',name:'B',company:'ACME ',statusId:'onay'},{id:'s3',eventId:'e1',name:'C',company:'Beta',statusId:'red'},{id:'s4',eventId:'e1',name:'D',company:'Gama',statusId:'davet'})`);
  const h = a.get('evHealth(evOf("e1"))');
  assert.equal(h.skCount, 3); assert.equal(h.skWon, 2); assert.equal(h.companies, 1);
  openEv(a, 'e1', 'speakers');
  a.w.document.querySelector('[data-rec-add="speakers"]').click();
  fill(a, { name: 'Dr. Veli', company: 'Delta', topic: 'Zaman serileri', slot: '14:00', materials: true });
  a.fire(a.$('recForm'), 'submit');
  assert.equal(a.get('data.speakers.find(r=>r.name==="Dr. Veli").materials'), true);
  assert.ok(text(a).includes('sunum geldi') && text(a).includes('Zaman serileri'));
});

test('özet: takip tarihi yaklaşan kayıtlar listelenir, anlaşılanlar listelenmez, tıklayınca ilgili sekme açılır', () => {
  const a = boot(seed());
  a.get(`data.sponsors.push({id:'x1',company:'Takipçi A.Ş.',statusId:'gorusme',nextDate:'${iso(-2)}'},{id:'x2',company:'Bitti Ltd',statusId:'anlasti',nextDate:'${iso(-2)}'},{id:'x3',company:'Uzak Ltd',statusId:'aday',nextDate:'${iso(30)}'})`);
  a.show('summary');
  const t = a.$('summaryBox').textContent;
  assert.ok(t.includes('Takip bekleyenler') && t.includes('Takipçi A.Ş.'));
  assert.ok(!t.includes('Bitti Ltd') && !t.includes('Uzak Ltd'));
  a.$('summaryBox').querySelector('[data-goto="sponsors"]').click();
  assert.equal(a.get('view'), 'sponsors'); // sponsor artık etkinliğe değil döneme ait
  assert.match(a.$('spBox').textContent, /Takipçi A\.Ş\./);
});

test('linkler: https eklenir, tehlikeli adres reddedilir, silinir; etkinlik notu kaydedilir', () => {
  const a = boot(seed());
  let alerts = 0; a.w.alert = () => { alerts++; };
  openEv(a, 'e1', 'links');
  const add = (title, url) => { const f = a.$('linkForm'); f.elements.title.value = title; f.elements.url.value = url; a.fire(f, 'submit'); };
  add('Drive klasörü', 'drive.google.com/drive/folders/abc');
  assert.equal(a.get('data.events[0].links[0].url'), 'https://drive.google.com/drive/folders/abc');
  add('Kötü', 'javascript:alert(1)');
  assert.equal(a.get('data.events[0].links.length'), 1); assert.equal(alerts, 1);
  const link = a.w.document.querySelector('li.lk a');
  assert.equal(link.getAttribute('target'), '_blank'); assert.ok(link.getAttribute('rel').includes('noopener'));
  const note = a.w.document.querySelector('[data-evf="note"]');
  note.value = 'Salon onayı bekleniyor'; a.fire(note, 'change');
  assert.equal(a.get('data.events[0].note'), 'Salon onayı bekleniyor');
  a.w.document.querySelector('[data-linkdel]').click();
  assert.equal(a.get('data.events[0].links.length'), 0);
});

test('listeler: ad değişir, öğe eklenir, sıra değişir, kullanılan öğe silinince kayıtlarda boşalır, varsayılana dönülür', async () => {
  const a = boot(seed());
  const row = (key, id) => a.w.document.querySelector(`[data-list="${key}"] [data-lid="${id}"]`);
  const inp = row('sponsorTypes', 'altin').querySelector('[data-lname]');
  inp.value = 'Platin'; a.fire(inp, 'change');
  assert.equal(a.get('nameOf("sponsorTypes","altin")'), 'Platin');
  const add = (key, name) => { const f = a.w.document.querySelector(`[data-list="${key}"] .lstadd`); f.querySelector('input').value = name; a.fire(f, 'submit'); };
  add('eventTypes', 'Hackathon');
  assert.equal(a.get('data.config.eventTypes.length'), 5);
  assert.equal(a.get('data.config.eventTypes[4].kind'), undefined); // tipin anlamı yok
  add('sponsorStatuses', 'Sözleşme');
  assert.equal(a.get('data.config.sponsorStatuses[7].kind'), 'open'); // durum varsayılanı: süreçte
  const kind = row('sponsorStatuses', a.get('data.config.sponsorStatuses[7].id')).querySelector('[data-lkind]');
  kind.value = 'won'; a.fire(kind, 'change');
  assert.equal(a.get('kindOf("sponsorStatuses", data.config.sponsorStatuses[7].id)'), 'won');
  row('phases', 'tanitim').querySelector('[data-lmove="-1"]').click();
  assert.equal(a.get('data.config.phases[0].id'), 'tanitim');
  a.get(`data.sponsors.push({id:'z',company:'Z',typeId:'bronz',statusId:'aday'})`);
  row('sponsorTypes', 'bronz').querySelector('[data-ldel]').click();
  assert.equal(a.get('data.sponsors[0].typeId'), ''); // kullanılan öğe silinince kayıtta boşalır
  assert.equal(a.get('data.config.sponsorTypes.some(x=>x.id==="bronz")'), false);
  a.$('btnResetLists').click();
  await new Promise(r => setImmediate(r));   // şifre onayı (bulut yokken hemen evet) sözle gelir
  assert.equal(a.get('nameOf("sponsorTypes","altin")'), 'Altın');
  assert.equal(a.get('data.config.eventTypes.length'), 4);
  assert.deepEqual(a.errors, []);
});

test('listeler: durum anlamı sayıları belirler (özel "olumlu" durum onaylı sayılır)', () => {
  const a = boot(seed());
  a.get(`data.config.sponsorStatuses.push({id:'imza',name:'İmzalandı',kind:'won'}); data.sponsors.push({id:'q',company:'Q',statusId:'imza',deals:[{id:'dq',eventId:'e1'}]})`);
  assert.equal(a.get('evHealth(evOf("e1")).spWon'), 1);
});

test('tüm görünümler yeni verilerle hatasız çizilir', () => {
  const a = boot(seed());
  a.get(`data.sponsors.push({id:'a',company:'A',typeId:'anasponsor',statusId:'aday',ownerId:'p1',deals:[{id:'da2',eventId:'e1'}],nextDate:'${iso(1)}'}); data.speakers.push({id:'b',eventId:'e1',name:'B',statusId:'onay'})`);
  for (const tab of ['tasks', 'sponsors', 'speakers', 'links']) { openEv(a, 'e1', tab); }
  for (const v of ['summary', 'all', 'events', 'cal']) a.show(v);
  a.$('btnSettings').click();
  assert.deepEqual(a.errors, []);
});

test('konuşmacı: sponsorlu / sponsorsuz gruplanır; sponsor silinince bağlantı kalkar', () => {
  const a = boot(seed());
  a.get(`data.sponsors.push({id:'s1',company:'Acme',statusId:'anlasti',deals:[{id:'ds1',eventId:'e1',areaId:'konusmaci'}]});
    data.speakers.push({id:'k1',eventId:'e1',name:'Ece',company:'Google',statusId:'onay',sponsorId:'s1'},
      {id:'k2',eventId:'e1',name:'Can',company:'Getir',statusId:'davet'})`);
  openEv(a, 'e1', 'speakers');
  const heads = [...a.w.document.querySelectorAll('.evtab .panel>header h2')].map(n => n.textContent);
  assert.deepEqual(heads, ['Konuşmacılar', 'Sponsorlu konuşmacılar', 'Sponsorsuz konuşmacılar']);
  assert.ok(text(a).includes('1 sponsorlu · 1 sponsorsuz') && text(a).includes('Acme'));
  openEv(a, 'e1', 'sponsors');
  assert.ok(text(a).includes('Konuşmacı: Ece')); // sponsor satırında bağlı konuşmacı görünür
  const h = a.get('evHealth(evOf("e1"))');
  assert.equal(h.skSponsored, 1);
  // konuşmacı kaydından sponsor seçilir
  openEv(a, 'e1', 'speakers');
  const canRow = [...a.w.document.querySelectorAll('li.rec')].find(li => li.textContent.includes('Can'));
  canRow.querySelector('[data-rec-edit]').click();
  assert.ok([...a.w.document.querySelectorAll('#recBody [data-f="sponsorId"] option')].some(o => o.textContent === 'Acme'));
  fill(a, { sponsorId: 's1' });
  a.fire(a.$('recForm'), 'submit');
  assert.equal(a.get('data.speakers.find(r=>r.id==="k2").sponsorId'), 's1');
  // sponsoru sil: konuşmacılar sponsorsuza döner
  openEv(a, 'e1', 'sponsors');
  a.w.document.querySelector('[data-rec-del]').click();
  assert.equal(a.get('data.speakers.every(r=>!r.sponsorId)'), true);
});

test('etkinlik bölümleri: seçili segment işaretlenir, sayaçlar görünür, tıklayınca içerik değişir', () => {
  const a = boot(seed());
  a.get(`data.sponsors.push({id:'a',company:'A',statusId:'aday',deals:[{id:'da3',eventId:'e1'}]})`);
  openEv(a, 'e1');
  const tabs = [...a.w.document.querySelectorAll('.subseg [data-evtab]')];
  assert.equal(tabs.length, 6);
  assert.equal(tabs.filter(t => t.getAttribute('aria-selected') === 'true').length, 1);
  assert.ok(tabs[1].textContent.includes('Sponsorlar') && tabs[1].querySelector('.n').textContent === '1');
  tabs[1].click();
  assert.equal(a.get('evTab'), 'sponsors');
  assert.ok(a.w.document.querySelector('.subseg [aria-selected=true]').textContent.startsWith('Sponsorlar'));
  assert.equal(a.w.document.querySelector('.evtab').dataset.kind, 'sponsors');
});

test('listeler: alan ve katkı türleri özelleştirilir; silinen katkı kayıtlardan çıkar', () => {
  const a = boot(seed());
  assert.equal(a.get('data.config.sponsorAreas.length'), 8); assert.equal(a.get('data.config.sponsorContribs.length'), 7);
  a.get(`data.sponsors.push({id:'z',company:'Z',statusId:'aday',deals:[{id:'dz',eventId:'e1',areaId:'fuaye',contribIds:['para','urun']}]})`);
  const row = (key, id) => a.w.document.querySelector(`[data-list="${key}"] [data-lid="${id}"]`);
  row('sponsorContribs', 'para').querySelector('[data-ldel]').click();
  assert.deepEqual(a.get('data.sponsors[0].deals[0].contribIds'), ['urun']);
  row('sponsorAreas', 'fuaye').querySelector('[data-ldel]').click();
  assert.equal(a.get('data.sponsors[0].deals[0].areaId'), '');
  const f = a.w.document.querySelector('[data-list="sponsorAreas"] .lstadd');
  f.querySelector('input').value = 'Stant'; a.fire(f, 'submit');
  assert.equal(a.get('nameOf("sponsorAreas", data.config.sponsorAreas[data.config.sponsorAreas.length-1].id)'), 'Stant');
});

// ---------- toplantılar ----------
const mtDoc = a => a.w.document;
const mtOpen = (a, id) => a.w.eval(`mtSel='${id}'; view='meeting'; render();`);
const mtSeed = () => Object.assign(seed(), { meetings: [
  { id: 'm1', title: '', typeId: 'yk', date: iso(-7), eventId: '', presentIds: ['p1'], agenda: [], notes: '', decisions: [] },
  { id: 'm2', title: 'YK Kasım', typeId: 'yk', date: iso(0), eventId: '', presentIds: [], agenda: [], notes: '', decisions: [] }
] });

test('toplantı: sekme açılır, liste yaklaşan/geçmiş gruplar, hatasız', () => {
  const a = boot(mtSeed());
  a.show('meetings');
  assert.equal(a.$('viewMeetings').hidden, false);
  assert.equal(a.$('tabMeetings').getAttribute('aria-selected'), 'true');
  assert.match(a.$('meetingList').textContent, /YK Kasım/);
  assert.match(a.$('meetingList').textContent, /YK toplantısı/); // başlıksız toplantı tip adıyla görünür
  assert.deepEqual(a.errors, []);
});

test('toplantı: yeni toplantı oluşur ve detay açılır; gündem, karar, katılım, not kaydedilir', () => {
  const a = boot(seed());
  a.show('meetings');
  a.$('mDate').value = iso(0);
  a.$('meetingForm').dispatchEvent(new a.w.Event('submit', { cancelable: true }));
  assert.equal(a.get('view'), 'meeting');
  const d = mtDoc(a);
  const sub = (kind, text) => { const f = d.querySelector(`form[data-mkind="${kind}"]`); f.elements.text.value = text; f.dispatchEvent(new a.w.Event('submit', { bubbles: true, cancelable: true })); };
  sub('agenda', 'Bütçe'); sub('decisions', 'Zirve 12 Aralık');
  d.querySelector('[data-mpres="p1"]').click();
  const n = d.querySelector('[data-mf="notes"]'); n.value = 'Toplantı özeti'; n.dispatchEvent(new a.w.Event('change', { bubbles: true }));
  const m = a.get('data').meetings[0];
  assert.equal(m.agenda[0].text, 'Bütçe');
  assert.equal(m.decisions[0].text, 'Zirve 12 Aralık');
  assert.deepEqual(m.presentIds, ['p1']);
  assert.equal(m.notes, 'Toplantı özeti');
  assert.match(a.$('mtDetail').textContent, /1\/2 katıldı/);
  assert.deepEqual(a.errors, []);
});

test('toplantı: aksiyon görev olur, Görevler\'de görünür; silinince görev kalır', () => {
  const a = boot(mtSeed());
  mtOpen(a, 'm2');
  const f = mtDoc(a).querySelector('#mActForm');
  f.elements.title.value = 'Afiş hazırla'; f.elements.assignee.value = 'p2';
  f.dispatchEvent(new a.w.Event('submit', { bubbles: true, cancelable: true }));
  const t = a.get('data').tasks.find(x => x.title === 'Afiş hazırla');
  assert.equal(t.meetingId, 'm2'); assert.equal(t.assignees[0], 'p2');
  a.show('all');
  assert.match(a.$('list').textContent, /Afiş hazırla/);
  assert.match(a.$('list').textContent, /YK Kasım/);
  mtOpen(a, 'm2');
  a.w.confirm = () => true;
  mtDoc(a).querySelector('[data-mrm]').click();
  assert.equal(a.get('view'), 'meetings');
  assert.equal(a.get('data').meetings.length, 1);
  const kept = a.get('data').tasks.find(x => x.title === 'Afiş hazırla');
  assert.ok(kept); assert.equal(kept.meetingId, 'm2', 'bağ kalır: toplantı çöpten dönerse aksiyonları da döner');
});

test('toplantı: açık kalan aksiyonlar sonraki aynı tip toplantıya devredilir', () => {
  const s = mtSeed();
  s.tasks.push({ id: 'ta', title: 'Eski aksiyon', assignee: 'p1', due: '', status: 'todo', eventId: '', meetingId: 'm1' },
    { id: 'tb', title: 'Biten aksiyon', assignee: 'p1', due: '', status: 'done', eventId: '', meetingId: 'm1' });
  const a = boot(s);
  mtOpen(a, 'm2');
  const t = a.$('mtDetail').textContent;
  assert.match(t, /Önceki toplantılardan açık kalanlar/);
  assert.match(t, /Eski aksiyon/);
  assert.doesNotMatch(t, /Biten aksiyon/);
  mtOpen(a, 'm1');
  assert.doesNotMatch(a.$('mtDetail').textContent, /Önceki toplantılardan/); // eskiye devir yok
});

test('toplantı: sonraki toplantı +7 gün, aynı tip; liste ayarı kullanımda ise uyarır', () => {
  const a = boot(mtSeed());
  mtOpen(a, 'm2');
  mtDoc(a).querySelector('[data-mnext]').click();
  const n = a.get('data').meetings[2];
  assert.equal(n.typeId, 'yk'); assert.equal(n.date, iso(7));
  assert.equal(a.get('view'), 'meeting');
  assert.ok(a.get('data').config.meetingTypes.length >= 3);
  assert.deepEqual(a.errors, []);
});

test('toplantı: XSS kaçışı ve eski veride (meetings yok) hatasız açılır', () => {
  const s = mtSeed(); s.meetings[1].title = '<img src=x onerror=alert(1)>';
  const a = boot(s);
  a.show('meetings');
  assert.equal(a.$('meetingList').querySelector('img'), null);
  mtOpen(a, 'm2');
  assert.equal(a.$('mtDetail').querySelector('img'), null);
  const old = boot({ people: [], tasks: [] });
  old.show('meetings');
  assert.deepEqual(old.errors, []);
});

// ---- şablon, bağımlılık, özet/takvimde toplantı, etkinlik kartı ----
test('şablon: sponsor anlaştı → şablon görevleri eklenir, bir kez sorar', () => {
  const a = boot(seed());
  a.w.confirm = () => true;
  a.w.eval(`data.sponsors.push({id:'s1',company:'Acme',statusId:'aday',ownerId:'p1',deals:[{id:'ds2',eventId:'e1'}]})`);
  openEv(a, 'e1', 'sponsors');
  const sel = a.$('evDetail').querySelector('[data-rec-status]');
  sel.value = 'anlasti'; sel.dispatchEvent(new a.w.Event('change', { bubbles: true }));
  const ts = a.get('data').tasks.filter(t => t.title.includes('Acme'));
  assert.equal(ts.length, a.get('data').config.sponsorTasks.length);
  assert.equal(ts[0].assignees[0], 'p1'); assert.equal(ts[0].eventId, 'e1');
  const sel2 = a.$('evDetail').querySelector('[data-rec-status]');
  sel2.value = 'gorusme'; sel2.dispatchEvent(new a.w.Event('change', { bubbles: true }));
  sel2.value = 'anlasti'; sel2.dispatchEvent(new a.w.Event('change', { bubbles: true }));
  assert.equal(a.get('data').tasks.filter(t => t.title.includes('Acme')).length, ts.length); // tekrar eklemez
  assert.deepEqual(a.errors, []);
});

test('şablon: vazgeçilirse görev eklenmez; şablon listesi silinebilir', () => {
  const a = boot(seed());
  a.w.confirm = () => false;
  a.w.eval(`data.speakers.push({id:'k1',eventId:'e1',name:'Dr. X',statusId:'davet'})`);
  openEv(a, 'e1', 'speakers');
  const n = a.get('data').tasks.length;
  const sel = a.$('evDetail').querySelector('[data-rec-status]');
  sel.value = 'onay'; sel.dispatchEvent(new a.w.Event('change', { bubbles: true }));
  assert.equal(a.get('data').tasks.length, n);
  a.w.eval(`renderLists()`);
  a.w.eval(`usedBy('speakerTasks','kt1')`); // hata vermemeli
  assert.deepEqual(a.errors, []);
});

test('bağımlılık: bekleyen görevde rozet çıkar, blokaj bitince kalkar, döngü seçilemez', () => {
  const a = boot(seed());
  a.w.eval(`data.tasks.push({id:'t5',title:'Afiş',assignee:'',due:'',status:'todo',eventId:'e1'})`);
  a.w.eval(`data.tasks.find(t=>t.id==='t5').blockedBy='t1'; render();`);
  openEv(a, 'e1');
  assert.match(text(a), /Geciken iş bekleniyor/);
  a.w.eval(`data.tasks.find(t=>t.id==='t1').status='done'; render();`);
  assert.doesNotMatch(text(a), /bekleniyor/);
  const ids = a.w.eval(`depChoices(data.tasks.find(t=>t.id==='t1')).map(t=>t.id)`);
  assert.ok(!ids.includes('t1'));
  a.w.eval(`data.tasks.find(t=>t.id==='t1').status='todo'`);
  const cyc = a.w.eval(`depChoices(data.tasks.find(t=>t.id==='t1')).map(t=>t.id)`);
  assert.ok(!cyc.includes('t5')); // t5, t1'e bağlı; t1 de t5'e bağlanamaz
  assert.deepEqual(a.errors, []);
});

test('bağımlılık: bir iş birden fazla işi bekler, rozetten tek tek kaldırılır', () => {
  const a = boot(seed());
  a.w.eval("data.tasks.push({id:'t5',title:'Çanta hazırlığı',assignee:'',due:'',status:'todo',eventId:'e1'},"
    + "{id:'t6',title:'Kalemlerin gelişi',assignee:'',due:'',status:'todo',eventId:'e1'})");
  openEv(a, 'e1');
  // Not: satırı başlıkla aramak yanıltır, bağımlılık listesindeki seçenek adları da metne girer.
  const row = () => a.$('evDetail').querySelector('li.task[data-id="t5"]');
  const pick = id => { const s = row().querySelector('[data-act=dep]'); s.value = id; a.fire(s, 'change'); };
  pick('t1'); pick('t6');
  assert.deepEqual(a.get("data.tasks.find(t=>t.id==='t5').blockedBy"), ['t1', 't6'], 'iki iş de beklenir');
  const pills = [...row().querySelectorAll('.pill.blk')].map(p => p.textContent.trim());
  assert.equal(pills.length, 2, 'her bağ için bir rozet');
  assert.ok(pills.some(p => p.includes('Kalemlerin gelişi')));
  // seçili olanlar listeden düşer
  const left = [...row().querySelectorAll('[data-act=dep] option')].map(o => o.value);
  assert.ok(!left.includes('t6'), 'eklenen iş listede tekrar çıkmaz');
  // rozete basınca o bağ kalkar, diğeri kalır
  row().querySelector('.pill.blk[data-dep=t6]').click();
  assert.deepEqual(a.get("data.tasks.find(t=>t.id==='t5').blockedBy"), ['t1']);
  assert.deepEqual(a.errors, []);
});

test('sorumlu: bir göreve iki kişi atanır, rozetten tek tek çıkarılır', () => {
  const a = boot(seed());
  a.show('all');
  a.w.eval("openTask = 't4'; render()");
  const row = () => a.$('list').querySelector('li.task[data-id="t4"]');
  const pick = id => { const s = row().querySelector('[data-act=assignee]'); s.value = id; a.fire(s, 'change'); };
  pick('p1'); pick('p2');
  assert.deepEqual(a.get('data.tasks.find(t=>t.id==="t4").assignees'), ['p1', 'p2']);
  const pills = [...row().querySelectorAll('.pill.who1')].map(p => p.textContent.trim());
  assert.equal(pills.length, 2, 'her sorumlu için bir rozet');
  assert.ok(row().querySelector('.pill.who1').getAttribute('style').includes('--who'), 'rozet kişinin renginde');
  const left = [...row().querySelectorAll('[data-act=assignee] option')].map(o => o.value);
  assert.ok(!left.includes('p1'), 'eklenen kişi listede tekrar çıkmaz');
  row().querySelector('.pill.who1[data-who=p1]').click();
  assert.deepEqual(a.get('data.tasks.find(t=>t.id==="t4").assignees'), ['p2']);
  assert.deepEqual(a.errors, []);
});

test('sorumlu: iki kişinin de çipinde ve süzgecinde çıkar', () => {
  const a = boot(seed());
  a.w.eval("data.tasks.find(t=>t.id==='t4').assignees = ['p1','p2']; render()");
  a.show('summary');
  const chip = n => [...a.w.document.querySelectorAll('#sumChips .chip, .chips .chip')].find(c => c.textContent.includes(n));
  assert.ok(chip('Ayşe') && chip('Mert'), 'iki kişi de çiplerde');
  a.show('all');
  const fp = a.$('filterPerson');
  fp.value = 'p2'; a.fire(fp, 'change');
  assert.ok(a.$('list').textContent.includes('Sahipsiz'), 'ikinci sorumlunun süzgecinde de çıkar');
  assert.deepEqual(a.errors, []);
});

test('esc: etkinlik ayrıntısından geri çıkar', () => {
  const a = boot(seed());
  const esc = () => a.w.document.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  openEv(a, 'e1');
  assert.equal(a.get('view'), 'event');
  esc();
  assert.equal(a.get('view'), 'events');
  esc();
  assert.equal(a.get('view'), 'events', 'listedeyken Esc bir şey bozmaz');
  assert.deepEqual(a.errors, []);
});

test('toplantı: Özet ve takvim gününde görünür', () => {
  const a = boot(Object.assign(seed(), { meetings: [{ id: 'm1', title: 'Hafta 3', typeId: 'haftalik', date: iso(1), eventId: '', presentIds: [], agenda: [], notes: '', decisions: [] }] }));
  assert.match(a.$('summaryBox').textContent, /Yaklaşan toplantılar/);
  assert.match(a.$('summaryBox').textContent, /Hafta 3/);
  a.w.eval(`calSel='${iso(1)}'; cal=new Date(calSel+'T00:00:00'); cal.setDate(1);`);
  a.show('cal');
  assert.match(a.$('calDayPanel').textContent, /Hafta 3/);
  assert.match(a.$('calGrid').textContent, /Hafta 3/);
  a.$('calDayPanel').querySelector('[data-open-meeting]').click();
  assert.equal(a.get('view'), 'meeting');
  assert.deepEqual(a.errors, []);
});

test('etkinlik kartı: yüzde, evre durumu ve geri sayım', () => {
  const s = seed(); s.tasks[0].phase = 'hazirlik'; s.tasks[2].phase = 'hazirlik';
  const a = boot(s); a.show('events');
  const t = a.$('eventList').textContent.replace(/\s+/g, ' ');
  assert.match(t, /%50/); assert.match(t, /Hazırlık 1\/2/); assert.match(t, /20 gün kaldı/);
  assert.deepEqual(a.errors, []);
});

test('toplantı: saat girilir, listede ve detayda görünür, sıralamayı etkiler', () => {
  const a = boot(seed());
  a.show('meetings');
  a.$('mDate').value = iso(0);
  a.$('mTime').value = '18:30';
  a.$('meetingForm').dispatchEvent(new a.w.Event('submit', { cancelable: true }));
  assert.equal(a.get('data').meetings[0].time, '18:30');
  assert.match(a.$('dhSub').textContent, /18:30/);
  const inp = mtDoc(a).querySelector('[data-mf="time"]');
  assert.equal(inp.value, '18:30');
  inp.value = '09:00'; a.fire(inp, 'change');
  assert.equal(a.get('data').meetings[0].time, '09:00');
  a.show('meetings');
  assert.match(a.$('meetingList').textContent, /09:00/);
  assert.deepEqual(a.errors, []);
});

test('geri al: son değişikliği geri alır, düğme yalnızca gerekince çıkar', () => {
  const a = boot(seed());
  assert.equal(a.$('btnUndo').hidden, true);
  a.show('all');
  a.$('fTitle').value = 'Yeni iş';
  a.fire(a.$('taskForm'), 'submit');
  assert.equal(a.get('data.tasks.length'), 5);
  assert.equal(a.$('btnUndo').hidden, false);
  a.$('btnUndo').click();
  assert.equal(a.get('data.tasks.length'), 4);
  assert.equal(/Yeni iş/.test(a.$('list').textContent), false);
  a.$('btnUndo').click(); // yığın boş: bir şey olmamalı
  assert.equal(a.get('data.tasks.length'), 4);
  assert.deepEqual(a.errors, []);
});

test('sıfırlama: başkan değilse çalışmaz, başkansa her şeyi siler', async () => {
  const tick = () => new Promise(r => setImmediate(r));
  const a = boot(seed());
  a.w.TT_ROLE = 'member';
  a.$('btnResetAll').click();
  await tick();
  assert.equal(a.get('data.tasks.length'), 4, 'komite üyesi sıfırlayamaz');
  a.w.TT_ROLE = 'chair';
  a.$('btnResetAll').click();
  await tick();
  assert.equal(a.get('data.tasks.length'), 0);
  assert.equal(a.get('data.people.length'), 0);
  assert.equal(a.get('data.config.eventTypes.length'), 4, 'listeler varsayılana döner');
  assert.deepEqual(a.errors, []);
});

test('etkinlik: çok günlü ve tahmini tarih', () => {
  const a = boot(seed());
  a.w.eval(`Object.assign(data.events[0], { date: '${iso(10)}', endDate: '${iso(11)}', tentative: true }); render()`);
  a.show('events');
  const card = a.$('eventList').textContent.replace(/\s+/g, ' ');
  assert.match(card, /–/, 'iki tarih arası yazılmalı');
  assert.match(card, /tahmini/);
  // takvimde iki güne de düşer
  a.w.eval(`calSel = '${iso(11)}'; cal = new Date('${iso(11)}T00:00:00'); cal.setDate(1); view = 'cal'; render()`);
  assert.match(a.$('calDayPanel').textContent, /Zirve/, 'ikinci günde de görünmeli');
  // bugün başlayıp yarın biten etkinlik Özette "sürüyor" der
  a.w.eval(`Object.assign(data.events[0], { date: '${iso(-1)}', endDate: '${iso(1)}' }); view = 'summary'; render()`);
  assert.match(a.$('summaryBox').textContent, /sürüyor/);
  assert.deepEqual(a.errors, []);
});

test('özet: boş durumdaki düğme hızlı ekle penceresini açar', () => {
  const a = boot();
  const btn = a.$('summaryBox').querySelector('[data-quick="task"]');
  assert.ok(btn, 'boş durumda görev ekle düğmesi olmalı');
  btn.click();
  assert.equal(a.$('dlgQuick').hasAttribute('open'), true);
  assert.deepEqual(a.errors, []);
});

test('sponsor: etkinlikten bağımsız yaşar, etkinliklere bağlanır ve bağı kalkar', () => {
  const a = boot(seed());
  // Sponsorlar sekmesinden şirket eklenir: hiçbir etkinliğe bağlı değildir
  a.show('sponsors');
  a.$('btnSpAdd').click();
  fill(a, { company: 'İş Bankası', typeId: 'anasponsor', amount: '100000' });
  assert.equal(a.w.document.querySelector('#recBody [data-d="typeId"]'), null, 'etkinlik dışında etkinlik alanı sorulmaz');
  a.fire(a.$('recForm'), 'submit');
  const sp = a.get('data.sponsors[0]');
  assert.deepEqual([sp.company, sp.typeId, sp.amount, sp.deals], ['İş Bankası', 'anasponsor', 100000, []]);
  assert.match(a.$('spBox').textContent, /dönem sponsoru/);
  // etkinliğin içinden bağlanır
  openEv(a, 'e1', 'sponsors');
  assert.match(a.$('evDetail').textContent, /Bağlanmamış sponsorlar/);
  a.$('evDetail').querySelector('[data-seasonlink]').click();
  assert.deepEqual(a.get('data.sponsors[0].deals.map(d=>d.eventId)'), ['e1']);
  // dönem tutarı etkinlik gelirine karışmaz
  a.w.eval("data.sponsors[0].statusId='anlasti'; view='events'; render()");
  assert.equal(/gelir/.test(a.$('eventList').textContent), false, 'etkinlik tutarı girilmedikçe gelir sayılmaz');
  // bağ kaldırılır, şirket kalır
  openEv(a, 'e1', 'sponsors');
  a.$('evDetail').querySelector('[data-unlink]').click();
  assert.deepEqual(a.get('data.sponsors[0].deals'), []);
  assert.equal(a.get('data.sponsors.length'), 1);
  assert.deepEqual(a.errors, []);
});

test('konuşmacı: ünvan ve oturum sırası; akış satırları eklenir ve düzenlenir', () => {
  const a = boot(seed());
  a.get(`data.speakers.push(
    {id:'k1',eventId:'e1',name:'Ece',title:'Data Scientist',company:'Google',statusId:'onay',order:2},
    {id:'k2',eventId:'e1',name:'Can',statusId:'onay',order:1})`);
  openEv(a, 'e1', 'speakers');
  const t = text(a);
  assert.match(t, /Data Scientist/);
  assert.match(t, /1\. oturum/);
  assert.deepEqual([...a.w.document.querySelectorAll('li.rec .tt')].map(n => n.textContent), ['Can', 'Ece'],
    'oturum sırası sıralamayı belirler');
  // akış
  openEv(a, 'e1', 'program');
  assert.match(text(a), /Akış yok/);
  const addRow = (time, title, sp) => {
    const f = a.w.document.querySelector('#pgForm');
    f.elements.time.value = time; f.elements.title.value = title; f.elements.speakerId.value = sp;
    a.fire(f, 'submit');
  };
  addRow('10:00', 'Açılış', 'k2');
  addRow('09:30', 'Kayıt', '');
  assert.equal(a.get('data.events[0].program.length'), 2);
  const rows = [...a.w.document.querySelectorAll('li.pg input[data-pg="title"]')].map(i => i.value);
  assert.deepEqual(rows, ['Kayıt', 'Açılış'], 'saate göre sıralanır');
  // yerinde düzenleme
  const inp = a.w.document.querySelector('li.pg input[data-pg="title"]');
  inp.value = 'Kayıt ve karşılama'; a.fire(inp, 'change');
  assert.match(a.get('JSON.stringify(data.events[0].program)'), /Kayıt ve karşılama/);
  a.w.document.querySelector('li.pg [data-pgdel]').click();
  assert.equal(a.get('data.events[0].program.length'), 1);
  assert.deepEqual(a.errors, []);
});

test('akış: saat aralığı girilir, süresi yazar, ters aralık uyarır', () => {
  const a = boot(seed());
  openEv(a, 'e1', 'program');
  const f = a.w.document.querySelector('#pgForm');
  f.elements.time.value = '13:00'; f.elements.endTime.value = '14:30';
  f.elements.title.value = 'Atölye'; f.elements.speakerId.value = '';
  a.fire(f, 'submit');
  assert.equal(a.get('data.events[0].program[0].endTime'), '14:30');
  assert.match(text(a), /1 sa 30 dk/, 'süre satırda yazar');
  const end = a.w.document.querySelectorAll('li.pg input[type=time]')[1];
  end.value = '12:00'; a.fire(end, 'change');
  assert.equal(a.get('data.events[0].program[0].endTime'), '12:00');
  assert.match(text(a), /saatler ters/, 'bitiş başlangıçtan önceyse uyarır');
  const end2 = a.w.document.querySelectorAll('li.pg input[type=time]')[1];
  end2.value = ''; a.fire(end2, 'change');
  assert.equal(a.w.document.querySelectorAll('li.pg .pill').length, 0, 'bitiş boşken süre rozeti çıkmaz');
  assert.deepEqual(a.errors, []);
});

test('sponsor: etkinlik içinden var olan şirket seçilip bağlanır', () => {
  const a = boot(seed());
  a.get(`data.sponsors.push({id:'is',company:'Türkiye İş Bankası',statusId:'anlasti',typeId:'anasponsor',amount:100000,deals:[]})`);
  openEv(a, 'e1', 'sponsors');
  a.w.document.querySelector('[data-rec-add="sponsors"]').click();
  const pick = a.w.document.querySelector('#recPick');
  assert.ok(pick, 'var olan sponsor seçimi çıkmalı');
  assert.match(pick.textContent, /Türkiye İş Bankası · dönem sponsoru/);
  pick.value = 'is'; a.fire(pick, 'change');
  assert.equal(a.w.document.querySelector('#recCo').hidden, true, 'şirket alanları gizlenir');
  fillDeal(a, { typeId: 'platin', amount: '30000' });
  a.fire(a.$('recForm'), 'submit');
  assert.equal(a.get('data.sponsors.length'), 1, 'yeni şirket açılmaz');
  const d = a.get('data.sponsors[0].deals[0]');
  assert.deepEqual([d.eventId, d.typeId, d.amount], ['e1', 'platin', 30000]);
  // dönem bilgisi korunur
  assert.deepEqual(a.get('[data.sponsors[0].typeId, data.sponsors[0].amount]'), ['anasponsor', 100000]);
  assert.match(a.$('evDetail').textContent, /Türkiye İş Bankası/);
  assert.deepEqual(a.errors, []);
});

test('özet: komite üyesi kendi işleriyle açılır, ekip kutuları çıkmaz', () => {
  const a = boot(seed());
  a.w.TT_ROLE = 'member'; a.w.TT_UID = 'U1';
  a.w.eval("data.people[0].uid='U1'; sumPersonSet=false; render()");
  assert.equal(a.get('sumPerson'), 'p1', 'kendi adı seçili gelir');
  const box = a.$('summaryBox').textContent.replace(/\s+/g, ' ');
  assert.equal(/kimseye verilmedi/.test(box), false);
  assert.equal(/Etkinlik kırılımı/.test(box), false);
  assert.equal(/Karar bekleyenler/.test(box), false);
  // başkasının beklediği işi varsa uyarır
  a.w.eval("data.tasks[1].blockedBy='t1'; render()");
  assert.match(a.$('summaryBox').textContent, /Bana bağımlı işler/);
  assert.deepEqual(a.errors, []);
});

test('özet: gruplar beşe kadar gösterir, gerisini Görevler sekmesine yollar', () => {
  const a = boot(seed());
  a.w.eval("for (let i=0;i<8;i++) data.tasks.push({id:'x'+i,title:'İş '+i,assignee:'p1',due:'',status:'todo',eventId:''}); render()");
  const grp = [...a.w.document.querySelectorAll('.grp')].find(g => g.textContent.includes('Tarihsiz'));
  assert.equal(grp.querySelectorAll('li.task').length, 5);
  assert.match(grp.textContent, /3 tane daha/);
  assert.equal(/tarihsiz/.test(grp.querySelector('li.task').textContent), false, 'grup adı zaten söylüyor');
  assert.deepEqual(a.errors, []);
});

// ---------- komiteler ----------
test('komite: başkan kişiye komite seçer, seçim listelerde görünür', () => {
  const a = boot(seed());
  const sel = a.$('peopleList').querySelector('[data-pid="p1"] [data-pcom]');
  assert.ok(sel, 'başkanda komite seçimi olmalı');
  assert.match(sel.textContent, /Finans/, 'varsayılan komiteler gelsin');
  sel.value = 'finans';
  a.fire(sel, 'change');
  assert.equal(a.get('data.people[0].committeeId'), 'finans');
  a.show('all');
  assert.match(a.$('fAssignee').textContent, /Ayşe Yılmaz — Finans/);
  assert.deepEqual(a.errors, []);
});

test('komite: komite üyesi yalnızca okur', () => {
  const a = boot(seed());
  a.w.eval("data.people[0].committeeId = 'tasarim'; TT_ROLE = 'member'; render()");
  assert.equal(a.$('peopleList').querySelector('[data-pcom]'), null, 'seçim yalnızca başkanda');
  assert.match(a.$('peopleList').textContent, /Tasarım/);
  assert.deepEqual(a.errors, []);
});

test('komite: Listelerden silinince kişinin komitesi boşalır', () => {
  const a = boot(seed());
  a.w.eval("data.people[0].committeeId = 'finans'; render(); $('btnSettings').click()");
  const row = a.w.document.querySelector('[data-list="committees"] [data-lid="finans"]');
  assert.ok(row, 'Komiteler listesi Ayarlarda olmalı');
  row.querySelector('[data-ldel]').click();
  assert.equal(a.get('data.people[0].committeeId'), '');
  assert.deepEqual(a.errors, []);
});

test('sponsor listesi: dönem, etkinlik ve bağlanmamış diye öbeklenir', () => {
  const a = boot(seed());
  a.w.eval(`data.sponsors = [
    { id: 's1', company: 'Banka', statusId: 'anlasti', typeId: 'anasponsor', amount: 60000, deals: [{ id: 'd1', eventId: 'e1', amount: 30000 }] },
    { id: 's2', company: 'Sakız', statusId: 'anlasti', deals: [{ id: 'd2', eventId: 'e1' }] },
    { id: 's3', company: 'Aday Ltd', statusId: 'aday', deals: [] }
  ]; view = 'sponsors'; render()`);
  const heads = [...a.$('spBox').querySelectorAll('.panel header h2')].map(h => h.textContent);
  assert.deepEqual(heads, ['Dönem sponsorları', 'Etkinliğe bağlı sponsorlar', 'Henüz bağlanmamış']);
  const panels = a.$('spBox').querySelectorAll('.panel');
  assert.match(panels[0].textContent, /Banka/);
  assert.match(panels[1].textContent, /Sakız/);
  assert.match(panels[2].textContent, /Aday Ltd/);
  assert.deepEqual(a.errors, []);
});

test('sponsor listesi: etkinlik çipi yalnızca o etkinliğe bağlı şirketleri bırakır', () => {
  const a = boot(seed());
  a.w.eval(`data.events.push({ id: 'e2', title: 'Datathon', date: '${iso(40)}' });
    data.sponsors = [
      { id: 's1', company: 'Banka', statusId: 'anlasti', deals: [{ id: 'd1', eventId: 'e1' }] },
      { id: 's2', company: 'Sakız', statusId: 'anlasti', deals: [{ id: 'd2', eventId: 'e2' }] },
      { id: 's3', company: 'Aday Ltd', statusId: 'aday', deals: [] }
    ]; view = 'sponsors'; render()`);
  const chips = [...a.$('spEvChips').querySelectorAll('[data-spe]')].map(c => c.dataset.spe);
  assert.deepEqual(chips, ['', 'e1', 'e2']);
  a.$('spEvChips').querySelector('[data-spe="e2"]').click();
  const t = a.$('spBox').textContent;
  assert.match(t, /Sakız/);
  assert.equal(/Banka/.test(t), false, 'başka etkinliğin sponsoru görünmemeli');
  assert.equal(/Aday Ltd/.test(t), false, 'bağlanmamış şirket de elenmeli');
  a.$('spEvChips').querySelector('[data-spe="e2"]').click(); // ikinci basış filtreyi kaldırır
  assert.match(a.$('spBox').textContent, /Banka/);
  assert.deepEqual(a.errors, []);
});

test('sponsor listesi: hiç bağ yoksa etkinlik çipi sırası çıkmaz', () => {
  const a = boot(seed());
  a.w.eval("data.sponsors = [{ id: 's3', company: 'Aday Ltd', statusId: 'aday', deals: [] }]; view = 'sponsors'; render()");
  assert.equal(a.$('spEvChips').textContent, '');
  assert.match(a.$('spBox').textContent, /Henüz bağlanmamış/);
  assert.deepEqual(a.errors, []);
});

test('özet: iki kişiye atanmış iş ikisinin listesinde de görünür', () => {
  const a = boot({
    people: [{ id: 'p1', name: 'Ayşe' }, { id: 'p2', name: 'Mert' }],
    events: [],
    tasks: [{ id: 'tx', title: 'Ortak afiş', assignees: ['p1', 'p2'], due: iso(2), status: 'todo', eventId: '' }]
  });
  a.w.eval("view='summary'; sumPerson='p2'; sumPersonSet=true; render()");
  const box = a.$('summaryBox');
  assert.match(box.textContent, /Ortak afiş/);
  const chip = box.querySelector('[data-sperson="p2"] .n');
  assert.equal(+chip.textContent, box.querySelectorAll('ul.tasks > li').length);
  assert.deepEqual(a.errors, []);
});

test('listeler: Listeler bölümündeki "varsayılana dön" de şifre sorar', () => {
  const a = boot(seed());
  let why = null;
  a.w.eval('window.Sync = { verify: w => { window.__why = w; return Promise.resolve(false); } }');
  a.get(`data.config.eventTypes.push({id:'ozel',name:'Özel'})`);
  a.$('btnResetLists').click();
  why = a.get('window.__why');
  assert.match(String(why), /Listeler varsayılana dönecek/);
  assert.equal(a.get('data.config.eventTypes.some(x => x.id === "ozel")'), true, 'şifre girilmeden sıfırlanmaz');
});
