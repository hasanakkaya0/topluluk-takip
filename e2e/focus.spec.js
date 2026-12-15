const { test, expect } = require('@playwright/test');
const { open, remote } = require('./app');

const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const recs = () => ({
  people: [{ id: 'p0', name: 'Hasan', uid: 'BASKAN', role: 'chair' }],
  tasks: [{ id: 't1', title: 'Afiş bas', assignees: ['p0'], due: iso(3), status: 'todo' },
    { id: 't2', title: 'Salon ayarla', assignees: [], due: iso(5), status: 'todo' }],
  meetings: [{ id: 'm1', title: 'YK toplantısı', date: iso(1), notes: '' }]
});

test('a task date is typed as text and read on leaving the box', async ({ page }) => {
  await open(page, recs());
  await page.click('#tabAll');
  await page.locator('#list li.task[data-id="t1"] [data-topen]').click();
  const txt = page.locator('#list li.task[data-id="t1"] .dtext');
  await txt.fill('20.12.2027');
  await txt.press('Tab');
  await expect.poll(() => page.evaluate(() => data.tasks.find(t => t.id === 't1').due)).toBe('2027-12-20');
  await expect(page.locator('#list li.task[data-id="t1"] .dtext')).toHaveValue('20.12.2027');
  expect(await page.evaluate(() => view)).toBe('all');   // rakamlar kısayola dönüşmedi
});

test('the calendar button picks a day with the mouse', async ({ page }) => {
  await open(page, recs());
  await page.click('#tabAll');
  await page.locator('#list li.task[data-id="t1"] [data-topen]').click();
  await page.locator('#list li.task[data-id="t1"] [data-dcal]').click();
  await page.locator('#dpop [data-dset="+1"]').click();
  await expect.poll(() => page.evaluate(() => data.tasks.find(t => t.id === 't1').due)).toBe(iso(1));
  await expect(page.locator('#dpop')).toBeHidden();
});

test('the delete button next to a date box being edited works on the first click', async ({ page }) => {
  await open(page, recs());
  await page.click('#tabAll');
  const row = page.locator('#list li.task[data-id="t1"]');
  await row.locator('[data-topen]').click();
  await row.locator('.dtext').fill('2');
  await row.locator('[data-act="del"]').click();
  await expect(page.locator('#dlgAsk')).toBeVisible();
  await page.locator('#askOk').click();
  await expect.poll(() => page.evaluate(() => data.tasks.map(t => t.id))).toEqual(['t2']);
});

test('meeting notes being typed survive a change arriving from another device', async ({ page }) => {
  await open(page, recs());
  await page.evaluate(() => { mtSel = 'm1'; view = 'meeting'; render(); });
  const notes = page.locator('[data-mf="notes"]');
  await notes.click();
  await page.keyboard.type('Gündem: bütçe');
  await remote(page, 'tasks', { id: 't2', title: 'Salon (başka cihaz)', assignees: [], due: iso(5), status: 'todo' });
  await page.keyboard.type(' ve afiş');
  await expect(notes).toBeFocused();
  await expect(notes).toHaveValue('Gündem: bütçe ve afiş');
});

test('every tab and the settings draw without errors', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await open(page, recs());
  await page.evaluate(() => {
    for (const t of ['tabAll', 'tabEvents', 'tabMeetings', 'tabCal', 'tabSponsors', 'tabDir', 'tabSummary']) document.getElementById(t).click();
    document.getElementById('btnSettings').click();
  });
  await expect(page.locator('#trashBox')).toContainText('boş');
  expect(errors).toEqual([]);
});

