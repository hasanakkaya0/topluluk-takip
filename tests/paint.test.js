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
  const inp = a.$('list').querySelector('[data-id="t1"] [data-act="due"]');
  inp.focus();
  a.w.eval("data.tasks[1].title = 'Salon (başka cihaz)'; render()");
  assert.equal(a.$('list').querySelector('[data-id="t1"] [data-act="due"]'), inp, 'aynı kutu');
  assert.equal(a.w.document.activeElement, inp);
  assert.match(a.$('list').textContent, /başka cihaz/);
});

test('paint: when a date change moves the row, focus follows the same task, not its old slot', () => {
  const a = boot({ people: [{ id: 'p1', name: 'Ayşe' }],
    tasks: [{ id: 't1', title: 'Afiş', assignees: ['p1'], due: iso(2), status: 'todo' },
      { id: 't2', title: 'Salon', assignees: [], due: iso(3), status: 'todo' }] });
  a.show('all');
  const box = () => a.$('list').querySelector('[data-id="t1"] [data-act="due"]');
  const inp = box();
  inp.hidden = false; inp.focus();
  inp.value = iso(30);
  a.fire(inp, 'change');
  const ids = [...a.$('list').querySelectorAll('li.task')].map(li => li.dataset.id);
  assert.deepEqual(ids, ['t2', 't1'], 'satır yer değiştirdi');
  const now = a.w.document.activeElement;
  assert.equal(now, box(), 'odak yine t1\'in kutusunda');
  assert.equal(now.hidden, false, 'kutu açık kalır');
});
