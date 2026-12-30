// Pencere (dialog) içindeki tarih kutusunun takvimi pencerenin önünde açılmalı: showModal ile açılan pencere
// en üst katmandadır, gövdeye eklenen takvim arkasında ve tıklanamaz kalıyordu (30 Aralık 2026).
const { test, expect } = require('@playwright/test');
const { open } = require('./app');

const recs = () => ({
  people: [{ id: 'p0', name: 'Hasan', uid: 'BASKAN', role: 'chair' }],
  events: [{ id: 'e1', title: 'Zirve', date: '2027-03-10' }],
  tasks: []
});
for (const [name, viewport] of [['desktop', { width: 1366, height: 850 }], ['phone', { width: 375, height: 812 }]])
  test(`the calendar opens in front of a dialog and picks a day (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page, recs());
    await page.evaluate(() => openEvent('e1', 'expenses'));
    await page.getByRole('button', { name: /Harcama ekle/ }).first().click();
    const dlg = page.locator('dialog[open]');
    await dlg.locator('[data-dcal]').first().click();
    const pop = page.locator('#dpop');
    const box = await pop.boundingBox(), field = await dlg.locator('.dfield').first().boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    expect(Math.abs(box.y - (field.y + field.height))).toBeLessThan(viewport.height / 2);
    await page.screenshot({ path: `test-results/takvim-${name}.png` });
    // Esc yalnız takvimi kapatır, yarım yazılmış kayıt kaybolmaz
    await page.keyboard.press('Escape');
    await expect(pop).toBeHidden();
    await expect(dlg).toBeVisible();
    await dlg.locator('[data-dcal]').first().click();
    await pop.locator('[data-dday$="-15"]').first().click({ timeout: 3000 });
    await expect(dlg.locator('.dtext').first()).toHaveValue(/^15\./);
    // Pencere kapandıktan sonra sayfadaki tarih kutusu yine çalışır
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await page.evaluate(() => { view = 'all'; render(); });
    await page.locator('#viewAll [data-dcal]').first().click();
    await expect(pop).toBeVisible();
    await pop.locator('[data-dset="+1"]').click({ timeout: 3000 });
    await expect(pop).toBeHidden();
  });
