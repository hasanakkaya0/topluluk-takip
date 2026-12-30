// GitHub zamanlı işleri 7-10,5 saat geç başlatıyor (Aralık 2026). İş bu yüzden akşam 20:00'ye kurulu;
// burası 10:00'a (İstanbul) ne kadar kaldığını hesaplar. Tam saatleri GitHub'daki bekle-1 … bekle-13
// ortamlarının bekleme süresi (wait timer) geçirir, kalan dakikaları son iş uyuyarak doldurur.
const HOUR = 3600e3, TR = 3 * HOUR, DAY = 24 * HOUR;

function waitPlan(now) {
  const t = now.getTime(), midnight = Math.floor((t + TR) / DAY) * DAY - TR;
  const h = (t - midnight) / HOUR;
  if (h >= 10 && h < 20) return { hours: 0, target: t };   // çok geç başladı: beklemeden gönder
  const target = midnight + (h < 10 ? 10 : 34) * HOUR;
  return { hours: Math.max(0, Math.floor((target - t - 5 * 60e3) / HOUR)), target };   // 5 dk pay: iş sırası
}

module.exports = { waitPlan };

// GitHub Actions çıktısı: ortam (boşsa bekleme yok) ve hedef (saniye). Elle çalıştırmada BEKLE=true değilse hemen.
if (require.main === module) {
  const p = process.env.BEKLE === 'false' ? { hours: 0, target: Date.now() } : waitPlan(new Date());
  console.log(`ortam=${p.hours ? 'bekle-' + p.hours : ''}\nhedef=${Math.floor(p.target / 1000)}`);
}
