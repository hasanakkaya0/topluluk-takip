const { test, expect } = require('@playwright/test');
const { open, remote } = require('./app');

const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const recs = () => ({
  people: [{ id: 'p0', name: 'Hasan', uid: 'BASKAN', role: 'chair' }],
  tasks: [{ id: 't1', title: 'Afiş bas', assignees: ['p0'], due: iso(3), status: 'todo' },
    { id: 't2', title: 'Salon ayarla', assignees: [], due: iso(5), status: 'todo' }],
  meetings: [{ id: 'm1', title: 'YK toplantısı', date: iso(1), notes: '' }]
});

test('typing a year digit by digit keeps the box and saves the full year', async ({ page }) => {
  await open(page, recs());
  await page.click('#tabAll');
  const row = page.locator('li.task[data-id="t1"]');
  await row.locator('[data-dpick]').click();
  await page.keyboard.press('Escape');               // takvim penceresi kapansın, kutu odakta kalsın
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');           // yıl her dilde son alan
  await page.keyboard.type('2027');                  // her rakamda change gelir ve ekran yeniden çizilir
  await expect(row.locator('[data-act="due"]')).toBeFocused();
  await page.keyboard.press('Tab');
  const want = '2027' + iso(3).slice(4);
  await expect.poll(() => page.evaluate(() => data.tasks.find(t => t.id === 't1').due)).toBe(want);
  expect(await page.evaluate(() => view)).toBe('all');   // rakamlar kısayola dönüşüp sekme değiştirmedi
});

test('the delete button next to a focused date box works on the first click', async ({ page }) => {
  await open(page, recs());
  await page.click('#tabAll');
  const row = page.locator('li.task[data-id="t1"]');
  await row.locator('[data-dpick]').click();
  await page.keyboard.press('Escape');
  await row.locator('[data-act="del"]').click();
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
