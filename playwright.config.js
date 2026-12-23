// Gerçek tarayıcı testleri (Faz 2A): jsdom'un taklit edemediği tarih kutusu ve odak. Çalıştırma: npm run test:e2e
// Testin "bugün"ü de tarayıcınınkiyle aynı olsun: CI UTC'de çalışır, 00:00-03:00 arası gün farkı çıkıyordu.
process.env.TZ = 'Europe/Istanbul';
const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir: 'e2e',
  workers: 1,   // python http.server eşzamanlı istekleri düşürüyor (CONNECTION_REFUSED), betikler eksik yükleniyordu
  reporter: 'line',
  use: { baseURL: 'http://127.0.0.1:8799', locale: 'tr-TR', timezoneId: 'Europe/Istanbul' },
  webServer: { command: 'python -m http.server 8799 --bind 127.0.0.1', url: 'http://127.0.0.1:8799/index.html', reuseExistingServer: true }
});
