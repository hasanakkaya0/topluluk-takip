// Telefon genişliğinde yerleşim: jsdom ölçü bilmediği için gerçek tarayıcıda bakılır.
const { test, expect } = require('@playwright/test');
const { open } = require('./app');

const iso = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
test.use({ viewport: { width: 375, height: 812 } });
const recs = () => ({
  people: [{ id: 'p0', name: 'Hasan', uid: 'BASKAN', role: 'chair' }],
  events: [{ id: 'e1', title: 'Veri Bilimi Zirvesi', type: 'workshop', date: iso(0), endDate: iso(1), attendance: '35',
    links: [{ id: 'l1', title: 'Drive klasörü', url: 'https://drive.google.com/x' }],
    program: [{ id: 'g1', time: '10:00', endTime: '10:45', title: 'Açılış konuşması' }] }],
  tasks: [{ id: 't1', title: 'Ödemelerin vakıftan istenmesi ve faturaların toplanması', assignees: ['p0'], due: iso(-3), status: 'todo' }]
});
const width = l => l.evaluate(e => e.getBoundingClientRect().width);
// Yazı kutusuna sığıyor mu (kırpılmamış)
const fits = l => l.evaluate(e => e.scrollWidth <= e.clientWidth + 1);

test('the due date of a task is readable in the list', async ({ page }) => {
  await open(page, recs());
  await page.evaluate(() => { view = 'all'; render(); });
  const due = page.locator('#list li.task[data-id="t1"] .tdue .pill');
  expect(await fits(due)).toBe(true);
  expect(await width(due)).toBeGreaterThan(60);
});

test('programme times and link names are not squeezed', async ({ page }) => {
  await open(page, recs());
  await page.evaluate(() => openEvent('e1', 'program'));
  for (const f of ['time', 'endTime']) expect(await width(page.locator(`li.pg [data-pg="${f}"]`))).toBeGreaterThan(90);
  expect(await width(page.locator('li.pg [data-pg="title"]'))).toBeGreaterThan(200);
  await page.evaluate(() => openEvent('e1', 'links'));
  expect(await width(page.locator('li.lk .tx'))).toBeGreaterThan(200);
});

test('the report table fits the screen without breaking words', async ({ page }) => {
  await open(page, recs());
  await page.evaluate(() => { view = 'report'; render(); });
  for (const t of await page.locator('.rptab').all()) expect(await fits(t)).toBe(true);
  const lines = await page.locator('.rpev tbody td').nth(2).evaluate(e => e.getBoundingClientRect().height);
  expect(lines).toBeLessThan(40);   // "Workshop" tek satırda
});

for (const colorScheme of ['light', 'dark']) test(`the delete button is readable (${colorScheme})`, async ({ page }) => {
  await page.emulateMedia({ colorScheme });
  await open(page, recs());
  await page.evaluate(() => ask('Bu görev silinsin mi?', () => {}, { ok: 'Sil', danger: true }));
  const ratio = await page.locator('#askOk').evaluate(e => {
    const lum = c => { const v = c.match(/\d+/g).slice(0, 3).map(x => x / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
    const s = getComputedStyle(e), [a, b] = [lum(s.color), lum(s.backgroundColor)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  });
  expect(ratio).toBeGreaterThan(4.5);
});

test('password boxes look like the other boxes', async ({ page }) => {
  await open(page, recs());
  const css = await page.evaluate(() => {
    const probe = t => { const i = document.createElement('input'); i.type = t; document.querySelector('#passForm .fld').append(i); const s = getComputedStyle(i); const r = [s.height, s.borderRadius, s.backgroundColor, s.width]; i.remove(); return r; };
    document.getElementById('dlgPass').showModal();
    return [probe('password'), probe('text')];
  });
  expect(css[0]).toEqual(css[1]);
});

test('the closing panel does not stick to the boxes above it', async ({ page }) => {
  await open(page, Object.assign(recs(), { events: [{ id: 'e1', title: 'Geçmiş', date: iso(-5) }] }));
  await page.evaluate(() => openEvent('e1', 'tasks'));
  const gap = await page.evaluate(() => document.querySelector('.evclose').getBoundingClientRect().top - document.querySelector('.hstats').getBoundingClientRect().bottom);
  expect(gap).toBeGreaterThan(10);
});
