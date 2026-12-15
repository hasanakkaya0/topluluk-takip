// Uygulamanın kendi onay penceresi.
const test = require('node:test');
const assert = require('node:assert/strict');
const { boot, iso } = require('./helper');

const seed = () => ({ people: [{ id: 'p1', name: 'Ayşe' }], events: [], sponsors: [], speakers: [], meetings: [],
  tasks: [{ id: 't1', title: 'Afiş', assignees: ['p1'], due: iso(2), status: 'todo' }] });
const delTask = a => { a.w.eval("openTask='t1'; view='all'; render()"); a.$('list').querySelector('li[data-id="t1"] [data-act="del"]').click(); };

test('onay: silme sorusu uygulamanın penceresinde sorulur; Vazgeç hiçbir şey silmez', () => {
  const a = boot(seed(), { realAsk: true });
  let native = 0; a.w.confirm = () => { native++; return true; };
  delTask(a);
  assert.equal(native, 0, 'tarayıcının confirm’i kullanılmaz');
  assert.ok(a.$('dlgAsk').hasAttribute('open'));
  assert.match(a.$('askText').textContent, /görev silinsin/);
  assert.equal(a.$('askOk').textContent, 'Sil');
  a.$('askNo').click();
  assert.ok(!a.$('dlgAsk').hasAttribute('open'));
  assert.equal(a.get('data.tasks.length'), 1);
});

test('onay: Evet işi yapar, pencere kapanır', () => {
  const a = boot(seed(), { realAsk: true });
  delTask(a);
  a.$('askOk').click();
  assert.equal(a.get('data.tasks.length'), 0);
  assert.ok(!a.$('dlgAsk').hasAttribute('open'));
  assert.deepEqual(a.errors, []);
});

test('bilgi: say yalnız Tamam gösterir', () => {
  const a = boot(seed(), { realAsk: true });
  a.w.eval("say('Geçersiz yedek dosyası.')");
  assert.ok(a.$('askNo').hidden);
  assert.equal(a.$('askOk').textContent, 'Tamam');
  a.$('askOk').click();
  assert.ok(!a.$('dlgAsk').hasAttribute('open'));
});
