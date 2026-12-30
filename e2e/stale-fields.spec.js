// Bir kaydın kutusunda kalan değer başka kaydın kutusuna geçmemeli (30 Aralık 2026: harcama penceresi
// önceki harcamanın ödeyeniyle açılıyordu; Kaydet'e basılsa yanlış bilgi yazılacaktı).
const { test, expect } = require('@playwright/test');
const { open } = require('./app');

const exp = (id, x) => Object.assign({ id, eventId: 'e1', title: id, qty: 1, unit: 100, vat: 0, date: '2026-12-13' }, x);
const recs = () => ({
  people: [{ id: 'p0', name: 'Hasan', uid: 'BASKAN', role: 'chair' }, { id: 'p1', name: 'Dide' }, { id: 'p2', name: 'Arda' }],
  events: [{ id: 'e1', title: 'Zirve', date: '2026-10-10' }, { id: 'e2', title: 'Atölye', date: '2026-10-12' }],
  tasks: [{ id: 't1', title: 'Bir', assignees: ['p1'], due: '2027-01-02', status: 'todo', phase: 'tanitim', eventId: 'e1' },
    { id: 't2', title: 'İki', assignees: ['p2'], due: '2027-01-03', status: 'todo', phase: '', eventId: 'e1' }],
  expenses: [exp('x1', { payer: 'p:p1', claimFrom: 'a:topluluk', claimState: 'alindi', invoice: true, note: 'pizza' }),
    exp('x2', { payer: 'a:topluluk' }), exp('x3', {}), exp('x4', { payer: 'p:p2', claimState: 'istendi', invoice: true })],
  meetings: [{ id: 'm1', title: 'A', date: '2026-12-01', notes: '' }, { id: 'm2', title: 'B', date: '2026-12-02', notes: '' }]
});
// Penceredeki değerler ile temiz çizilmiş hâlinin farkı ([] olmalı)
const diffs = page => page.evaluate(() => {
  const read = root => [...root.querySelectorAll('[data-f]')].map(e => [e.dataset.f, e.type === 'checkbox' ? e.checked : e.value]);
  const c = document.createElement('div'); c.innerHTML = document.getElementById('recBody').innerHTML;
  const r = data.expenses.find(x => x.id === window.__x), live = Object.fromEntries(read(document.getElementById('recBody')));
  const want = { title: r.title, payer: r.payer || '', claimFrom: r.claimFrom || '', claimState: r.claimState || '', invoice: !!r.invoice, note: r.note || '', date: r.date };
  return Object.keys(want).filter(k => live[k] !== want[k]).map(k => `${r.id}.${k}: ${live[k]} (doğrusu ${want[k]})`);
});
const openX = (page, id) => page.evaluate(id => { window.__x = id; openRec('expenses', id); }, id);
const closeX = page => page.evaluate(() => document.getElementById('dlgRec').close());

test('every expense opens with its own values, whatever was open or typed before', async ({ page }) => {
  await open(page, recs());
  await page.evaluate(() => openEvent('e1', 'expenses'));
  const bad = [];
  for (const a of ['x1', 'x2', 'x3', 'x4']) for (const b of ['x1', 'x2', 'x3', 'x4']) for (const touch of [false, true]) {
    await openX(page, a);
    if (touch) {   // değiştirip vazgeç
      const f = k => page.locator(`#recBody [data-f="${k}"]`);
      await f('payer').selectOption('p:p2'); await f('claimState').selectOption('alindi'); await f('invoice').click(); await f('note').fill('yarım');
    }
    await closeX(page); await openX(page, b); bad.push(...(await diffs(page)).map(d => `${a}→${b}${touch ? ' (yazıp vazgeç)' : ''} ${d}`)); await closeX(page);
  }
  expect(bad).toEqual([]);
});

test('a closing note typed for one event does not show up in another', async ({ page }) => {
  await open(page, recs());
  await page.evaluate(() => openEvent('e1', 'tasks'));
  const note = page.locator('#evDetail [data-evf="closeGood"]');
  await note.fill('Salon doluydu'); await note.blur();
  await page.evaluate(() => openEvent('e2', 'tasks'));
  await expect(note).toHaveValue('');
  await page.evaluate(() => { mtSel = 'm1'; view = 'meeting'; render(); });
  const mn = page.locator('#mtDetail [data-mf="notes"]');
  await mn.fill('karar'); await mn.blur();
  await page.evaluate(() => { mtSel = 'm2'; render(); });
  await expect(mn).toHaveValue('');
});

test('when a row disappears the row that takes its place shows its own choices', async ({ page }) => {
  await open(page, recs());
  await page.evaluate(() => openEvent('e1', 'tasks'));
  const phase = id => page.locator(`#evDetail li.task[data-id="${id}"] [data-act="phase"]`);
  await phase('t1').selectOption({ index: 2 });
  await page.evaluate(() => { data.tasks.find(t => t.id === 't1').phase = ''; data.tasks = data.tasks.filter(t => t.id !== 't1'); render(); });
  await expect(phase('t2')).toHaveValue('');
});

test('quick add starts clean but keeps the title while switching kinds', async ({ page }) => {
  await open(page, recs());
  const title = page.locator('#qBody [name="title"]');
  await page.evaluate(() => openQuick('task'));
  await title.fill('Afiş');
  await page.evaluate(() => openQuick('event'));
  await expect(title).toHaveValue('Afiş');
  await page.evaluate(() => { document.getElementById('dlgQuick').close(); openQuick('event'); });
  await expect(title).toHaveValue('');
});
