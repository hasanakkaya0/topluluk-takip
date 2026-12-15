// Görevler ekranı (Faz 2B, Hasan 15 Aralık): tarihe göre gruplu, sade satırlar, tamamlananlar kapalı.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');

const T = (id, due, extra = {}) => Object.assign({ id, title: 'İş ' + id, assignees: ['p1'], due, status: 'todo' }, extra);
const seed = () => ({
  people: [{ id: 'p1', name: 'Ayşe' }, { id: 'p2', name: 'Mert' }],
  events: [{ id: 'e1', title: 'Zirve', date: iso(20), type: 'buyuk', status: 'planlama', note: '', links: [] }],
  tasks: [T('late', iso(-2)), T('today', iso(0)), T('free', iso(1), { assignees: [] }), T('week', iso(4), { eventId: 'e1' }),
    T('next', iso(10)), T('later', iso(30), { assignees: ['p2'] }), T('nodate', ''), T('done', iso(-5), { status: 'done' })]
});
const heads = a => [...a.$('list').querySelectorAll('.tgroup')].map(g => g.querySelector('.tgname').textContent);
const rows = a => [...a.$('list').querySelectorAll('li.task')].map(li => li.dataset.id);

test('tasks: grouped by date by default, in a fixed order, empty groups hidden', () => {
  const a = boot(seed());
  a.show('all');
  assert.deepEqual(heads(a), ['Gecikmiş', 'Bugün – yarın', 'Bu hafta', 'Gelecek hafta', 'Daha sonra', 'Tarihsiz', 'Tamamlananlar']);
  a.w.eval("data.tasks = data.tasks.filter(t => t.id !== 'next'); render()");
  assert.ok(!heads(a).includes('Gelecek hafta'), 'boş grup gizli');
  const n = a.$('list').querySelector('.tgroup[data-tgroup="late"] .n');
  assert.equal(n.textContent, '1');
});

test('tasks: later and done start closed and open on a click', () => {
  const a = boot(seed());
  a.show('all');
  assert.ok(!rows(a).includes('later'));
  assert.ok(!rows(a).includes('done'));
  a.$('list').querySelector('.tgroup[data-tgroup="done"] button').click();
  assert.ok(rows(a).includes('done'));
  a.$('list').querySelector('.tgroup[data-tgroup="late"] button').click();
  assert.ok(!rows(a).includes('late'), 'açık grup da kapanır');
});

test('tasks: rows are plain until clicked; then the editing boxes show', () => {
  const a = boot(seed());
  a.show('all');
  const li = () => a.$('list').querySelector('li.task[data-id="today"]');
  assert.ok(li().classList.contains('slim'));
  assert.equal(li().querySelector('.dfield'), null);
  li().querySelector('[data-topen]').click();
  assert.ok(li().querySelector('.dfield'), 'tarih kutusu açıldı');
});

test('tasks: an unassigned row offers "Kişi ver" right in the row', () => {
  const a = boot(seed());
  a.show('all');
  const sel = a.$('list').querySelector('li.task[data-id="free"] select[data-act="assignee"]');
  assert.ok(sel);
  assert.match(sel.options[0].textContent, /Kişi ver/);
  sel.value = 'p2'; a.fire(sel, 'change');
  assert.deepEqual(a.get("data.tasks.find(t => t.id === 'free').assignees"), ['p2']);
});

test('tasks: grouping by person or event is one click and is remembered', () => {
  const a = boot(seed());
  a.show('all');
  a.$('viewAll').querySelector('[data-tgmode="person"]').click();
  assert.deepEqual(heads(a).slice(0, 3), ['Atanmamış', 'Ayşe', 'Mert']);
  assert.equal(a.w.localStorage.getItem('toplulukTakip.taskGroup'), 'person');
  a.$('viewAll').querySelector('[data-tgmode="event"]').click();
  assert.deepEqual(heads(a).filter(h => h !== 'Tamamlananlar'), ['Zirve', 'Etkinliksiz']);
});

test('tasks: a new task lights up, and its group opens if it was closed', () => {
  const a = boot(seed());
  a.show('all');
  a.$('fTitle').value = 'Uzak iş';
  const txt = a.$('taskForm').querySelector('.dtext');
  txt.value = '+40'; a.fire(txt, 'change');
  a.fire(a.$('taskForm'), 'submit');
  const id = a.get("data.tasks.find(t => t.title === 'Uzak iş').id");
  const li = a.$('list').querySelector(`li.task[data-id="${id}"]`);
  assert.ok(li, '"Daha sonra" açıldı');
  assert.ok(li.classList.contains('flash'));
});

test('tasks: a row shows the first line of its note', () => {
  const a = boot(seed());
  a.w.eval("data.tasks.find(t => t.id === 'today').note = 'IXORA - mail planlandı\\nPurest - bekliyor'; render()");
  a.show('all');
  const note = a.$('list').querySelector('li.task[data-id="today"] .note').textContent;
  assert.match(note, /IXORA - mail planlandı/);
  assert.doesNotMatch(note, /Purest/);
});

test('tasks: the task being edited stays in sight when its new date moves it into a closed group', () => {
  const a = boot(seed());
  a.show('all');
  a.w.eval("openTask = 'today'; render()");
  const txt = a.$('list').querySelector('li.task[data-id="today"] .dtext');
  txt.value = '+40'; a.fire(txt, 'change');
  assert.ok(a.$('list').querySelector('li.task[data-id="today"]'), '"Daha sonra" açıldı');
});

test('tasks: in the list the date sits in its own column, apart from the title', () => {
  const a = boot(seed());
  a.show('all');
  const li = a.$('list').querySelector('li.task[data-id="today"]');
  assert.ok(li.querySelector('.tdue .pill'), 'tarih kendi sütununda');
  assert.ok(!li.querySelector('.tx').textContent.includes('bugün'), 'başlığın yanında tekrar yok');
});
