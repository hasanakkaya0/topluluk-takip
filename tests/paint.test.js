// Yerinde çizim (Faz 2A): yeniden çizim DOM'u baştan kurmaz; odaktaki kutu ve içine yazılan kalır.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');

test('paint: el.html updates in place and keeps unchanged nodes', () => {
  const { w } = boot();
  const box = w.document.createElement('div');
  w.document.body.appendChild(box);
  box.html = '<ul><li id="a">A</li><li id="b">B</li></ul>';
  const a = box.querySelector('#a');
  box.html = '<ul><li id="a">A</li><li id="b">B2</li><li id="c">C</li></ul>';
  assert.equal(box.querySelector('#a'), a, 'değişmeyen öğe aynı kalır');
  assert.equal(box.textContent, 'AB2C');
  box.html = '<p>boş</p>';
  assert.equal(box.textContent, 'boş');
});

test('paint: the focused input keeps its element and typed value', () => {
  const { w } = boot();
  const box = w.document.createElement('div');
  w.document.body.appendChild(box);
  box.html = '<input id="t" value="eski"><span>1</span>';
  const inp = box.querySelector('#t');
  inp.focus(); inp.value = 'yazıyorum';
  box.html = '<input id="t" value="buluttan"><span>2</span>';
  assert.equal(box.querySelector('#t'), inp);
  assert.equal(w.document.activeElement, inp);
  assert.equal(inp.value, 'yazıyorum');
  assert.equal(box.querySelector('span').textContent, '2', 'yanındakiler güncellenir');
  inp.blur();
  box.html = '<input id="t" value="buluttan"><span>3</span>';
  assert.equal(inp.value, 'buluttan', 'odak gidince bulut değeri gelir');
});

test('paint: a remote change while a row date box has focus keeps that box', () => {
  const a = boot({ people: [{ id: 'p1', name: 'Ayşe' }],
    tasks: [{ id: 't1', title: 'Afiş', assignees: ['p1'], due: iso(2), status: 'todo' },
      { id: 't2', title: 'Salon', assignees: [], due: iso(3), status: 'todo' }] });
  a.show('all');
  a.w.eval("openTask = 't1'; render()");
  const inp = a.$('list').querySelector('[data-id="t1"] .dtext');
  inp.focus(); inp.value = '20.1';
  a.w.eval("data.tasks[1].title = 'Salon (başka cihaz)'; render()");
  assert.equal(a.$('list').querySelector('[data-id="t1"] .dtext'), inp, 'aynı kutu');
  assert.equal(inp.value, '20.1', 'yarım yazılan kalır');
  assert.equal(a.w.document.activeElement, inp);
  assert.match(a.$('list').textContent, /başka cihaz/);
});

test('paint: when a date change moves the row, focus follows the same task, not its old slot', () => {
  const a = boot({ people: [{ id: 'p1', name: 'Ayşe' }],
    tasks: [{ id: 't1', title: 'Afiş', assignees: ['p1'], due: iso(2), status: 'todo' },
      { id: 't2', title: 'Salon', assignees: [], due: iso(3), status: 'todo' }] });
  a.show('all');
  a.w.eval("openTask = 't1'; render()");
  const box = () => a.$('list').querySelector('[data-id="t1"] .dtext');
  const inp = box();
  inp.focus();
  inp.value = '+30';
  a.fire(inp, 'change');
  const ids = [...a.$('list').querySelectorAll('li.task')].map(li => li.dataset.id);
  assert.deepEqual(ids, ['t2', 't1'], 'satır yer değiştirdi');
  const now = a.w.document.activeElement;
  assert.equal(now, box(), 'odak yine t1\'in kutusunda');
});

test('paint: a box that now belongs to another row shows that row’s value, also inside a wrapper', () => {
  const { w } = boot();
  const box = w.document.createElement('div');
  w.document.body.appendChild(box);
  const row = (id, sel) => `<li data-id="${id}"><span><select data-act="x"><option value="">—</option><option value="a"${sel ? ' selected' : ''}>A</option></select>
    <input type="text" data-act="y" value=""></span></li>`;
  box.html = row('1') + row('2');
  const [s1, s2] = box.querySelectorAll('select'), t1 = box.querySelector('input');
  s1.value = 'a'; t1.value = 'yarım';
  box.html = row('1') + row('2');
  assert.deepEqual([s1.value, t1.value], ['a', 'yarım'], 'aynı satırda yarım kalan değer korunur');
  t1.focus();
  box.html = row('2');
  assert.equal(box.querySelector('select').value, '');
  assert.equal(box.querySelector('input').value, '', 'odakta bile olsa başka kayda taşınmaz');
  assert.ok(s2);
});
