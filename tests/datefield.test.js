// Tek tip tarih kutusu (Faz 2B): yazarak (gg.aa.yyyy, yıl boşsa bu yıl), kısayolla ya da takvimden.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const year = new Date().getFullYear();

test('date: typed forms are understood', () => {
  const { w } = boot();
  const p = s => w.eval(`parseDateText(${JSON.stringify(s)})`);
  assert.equal(p('20.12.2027'), '2027-12-20');
  assert.equal(p('20.12'), `${year}-12-20`, 'yıl boşsa bu yıl');
  assert.equal(p('5/1/27'), '2027-01-05');
  assert.equal(p('5 1 2027'), '2027-01-05');
  assert.equal(p('201227'), '2027-12-20');
  assert.equal(p('20122027'), '2027-12-20');
  assert.equal(p('bugün'), iso(0));
  assert.equal(p('Yarın'), iso(1));
  assert.equal(p('+3'), iso(3));
  assert.equal(p('+2h'), iso(14), '+2 hafta');
  assert.equal(p(''), '', 'boş = tarih yok');
  assert.equal(p('31.02.2027'), null, 'olmayan gün');
  assert.equal(p('abc'), null);
});

test('date: a day name means its next occurrence', () => {
  const { w } = boot();
  const fri = w.eval("parseDateText('cuma')");
  const d = new Date(fri + 'T12:00:00'), today = new Date(iso(0) + 'T12:00:00');
  assert.equal(d.getDay(), 5);
  const ahead = Math.round((d - today) / 864e5);
  assert.ok(ahead >= 1 && ahead <= 7, String(ahead));
});

const seed = () => ({ people: [{ id: 'p1', name: 'Ayşe' }],
  tasks: [{ id: 't1', title: 'Afiş', assignees: ['p1'], due: iso(2), status: 'todo' }] });
const typeDate = (a, field, text) => { field.value = text; a.fire(field, 'change'); };

test('date field: typing a date in a task row saves it and shows it as gg.aa.yyyy', () => {
  const a = boot(seed());
  a.show('all');
  a.w.eval("openTask = 't1'; render()");
  const txt = () => a.$('list').querySelector('[data-id="t1"] .dtext');
  typeDate(a, txt(), '20.12.2027');
  assert.equal(a.get("data.tasks[0].due"), '2027-12-20');
  assert.equal(txt().value, '20.12.2027');
});

test('date field: a date that cannot be read is not saved and is marked', () => {
  const a = boot(seed());
  a.show('all');
  a.w.eval("openTask = 't1'; render()");
  const txt = a.$('list').querySelector('[data-id="t1"] .dtext');
  typeDate(a, txt, '31.02');
  assert.equal(a.get("data.tasks[0].due"), iso(2));
  assert.ok(txt.classList.contains('bad'));
});

test('date field: the calendar button offers shortcuts and days', () => {
  const a = boot(seed());
  a.show('all');
  a.w.eval("openTask = 't1'; render()");
  a.$('list').querySelector('[data-id="t1"] [data-dcal]').click();
  assert.equal(a.$('dpop').hidden, false);
  a.$('dpop').querySelector('[data-dset="+7"]').click();
  assert.equal(a.get("data.tasks[0].due"), iso(7));
  assert.equal(a.$('dpop').hidden, true);
  a.$('list').querySelector('[data-id="t1"] [data-dcal]').click();
  a.$('dpop').querySelector(`[data-dday="${iso(9)}"]`).click();
  assert.equal(a.get("data.tasks[0].due"), iso(9));
});

test('date field: the add-task form reads the typed date', () => {
  const a = boot(seed());
  a.show('all');
  a.$('fTitle').value = 'Yeni iş';
  typeDate(a, a.$('taskForm').querySelector('.dtext'), 'yarın');
  a.fire(a.$('taskForm'), 'submit');
  assert.equal(a.get("data.tasks.find(t => t.title === 'Yeni iş').due"), iso(1));
  assert.equal(a.$('taskForm').querySelector('.dtext').value, '', 'form temizlenir');
});

test('date field: no native date boxes are left anywhere', () => {
  const a = boot(seed());
  for (const v of ['all', 'events', 'meetings']) a.show(v);
  assert.equal(a.w.document.querySelectorAll('input[type=date]').length, 0);
  assert.ok(!/type="date"/.test(a.w.eval('qFields ? QKINDS.map(k => (qKind = k[0], qFields())).join("") : ""')), 'hızlı ekle');
});
