// Takvim dosyası (.ics): etkinlikler ve toplantılar telefonun / Google'ın takvimine eklenir.
// UID kayıt id'sinden gelir; dosya yeniden içe aktarılınca aynı kayıt çoğalmaz, güncellenir.
// İptal edilen etkinlik yazılmaz. app.js'ten gelenler: $, data, isCancelled.

const icsText = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDay = (iso, add = 0) => {
  const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + add);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
};
// 75 baytlık satır sınırı: Türkçe harfler 2 bayt, 60 karakterde katlamak güvenli.
const icsFold = line => line.match(/.{1,60}/gu).join('\r\n ');

function icsEvent(id, title, start, end, timed, extra) {
  const dt = (k, v) => (timed ? `${k}:${v}` : `${k};VALUE=DATE:${v}`);
  return ['BEGIN:VEVENT', `UID:${id}@topluluk-takip`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    dt('DTSTART', start), dt('DTEND', end), 'SUMMARY:' + icsText(title), ...extra, 'END:VEVENT'];
}

function toIcs(d) {
  const live = r => r && r.date && !r.deletedAt;
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Topluluk Takip//TR', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Topluluk Takip'];
  (d.events || []).filter(e => live(e) && !isCancelled(e)).forEach(e => out.push(...icsEvent(e.id, e.title, icsDay(e.date), icsDay(e.endDate && e.endDate > e.date ? e.endDate : e.date, 1), false,
    [e.tentative ? 'STATUS:TENTATIVE' : 'STATUS:CONFIRMED', ...(e.note ? ['DESCRIPTION:' + icsText(e.note)] : [])])));
  (d.meetings || []).filter(live).forEach(m => {
    const t = /^\d\d:\d\d$/.test(m.time || '') ? m.time : '';
    if (!t) return out.push(...icsEvent(m.id, m.title, icsDay(m.date), icsDay(m.date, 1), false, []));
    const h = +t.slice(0, 2), mm = t.slice(3), day = icsDay(m.date);
    // Saat yerel (yüzen) yazılır: telefon kendi saat dilimiyle gösterir. 23:xx toplantıda bitiş gece yarısında kesilir.
    const end = h < 23 ? `${day}T${String(h + 1).padStart(2, '0')}${mm}00` : `${day}T235900`;
    out.push(...icsEvent(m.id, m.title, `${day}T${t.replace(':', '')}00`, end, true, []));
  });
  out.push('END:VCALENDAR');
  return out.map(icsFold).join('\r\n') + '\r\n';
}

$('btnIcs').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toIcs(data)], { type: 'text/calendar;charset=utf-8' }));
  a.download = 'topluluk-takip-takvim.ics';
  a.click();
};
