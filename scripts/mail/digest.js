// Hatırlatma postasının içeriği: kişi başına günlük özet. Saf işlev, ağa ya da Firebase'e dokunmaz.
// Tasarım: notlar/taslaklar/hatirlatma-postasi.html (taslak 2, yatay). E-posta istemcileri için tablo + satır içi stil;
// telefonda (≤600 px) satırlar alt alta düşer.

const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const DEFAULT_URL = 'https://hasanakkaya0.github.io/topluluk-takip/';
const C = { ink: '#1d1a33', soft: '#504b74', mute: '#7d789e', line: '#f0eefa', bg: '#efedfa', card: '#fdfcff', brand: '#5a4bd1' };
const GROUPS = [
  { key: 'late', label: 'Gecikmiş', fg: '#b53a43', bg: '#fbe9ea', bar: '#b53a43' },
  { key: 'today', label: 'Bugün', fg: '#8a5a00', bg: '#fdf3d8', bar: '#d79b16' },
  { key: 'tomorrow', label: 'Yarın', fg: '#5a4bd1', bg: '#ecebfb', bar: '#5a4bd1' },
  { key: 'week', label: 'Bu hafta', fg: '#3d6b55', bg: '#e6f3ec', bar: '#4f8a6d' }
];

const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const diff = (iso, today) => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 864e5);
const day = iso => { const [, m, d] = iso.split('-'); return `${+d} ${MONTHS[+m - 1]}`; };
const first = s => String(s || '').split(/\r?\n/).map(x => x.trim()).find(Boolean) || '';
const firstName = n => String(n || '').trim().split(/\s+/)[0] || '';
const open = t => t && t.status !== 'done' && !t.deletedAt;

function when(t, today) {
  const n = diff(t.due, today);
  return day(t.due) + ' · ' + (n < 0 ? `${-n} gün gecikti` : n === 0 ? 'bugün' : n === 1 ? 'yarın' : `${n} gün kaldı`);
}
const groupOf = n => (n < 0 ? 'late' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : n <= 6 ? 'week' : null);

// Uygulamadaki isCancelled ile aynı: durumun türü 'lost' (liste Ayarlar'dan değişebilir). Ayar yoksa varsayılan 'iptal'.
function cancelled(d, e) {
  const list = (d.config && d.config.eventStatuses) || [{ id: 'iptal', kind: 'lost' }];
  return (list.find(x => x.id === e.status) || {}).kind === 'lost';
}

function overviewOf(d, today) {
  const inWeek = (a, b) => diff(a, today) <= 6 && diff(b || a, today) >= 0;
  const items = [
    ...(d.events || []).filter(e => e.date && !e.deletedAt && !e.archived && !cancelled(d, e) && inWeek(e.date, e.endDate))
      .map(e => ({ kind: 'event', title: e.title, date: e.date, endDate: e.endDate, tentative: !!e.tentative })),
    ...(d.meetings || []).filter(m => m.date && !m.deletedAt && inWeek(m.date))
      .map(m => ({ kind: 'meeting', title: m.title || 'Toplantı', date: m.date, time: m.time || '' }))
  ].sort((a, b) => a.date.localeCompare(b.date) || String(a.time || '').localeCompare(String(b.time || '')));
  const ot = (d.tasks || []).filter(open);
  return { items, club: { open: ot.length, late: ot.filter(t => t.due && diff(t.due, today) < 0).length,
    unassigned: ot.filter(t => !(t.assignees || []).length).length } };
}

// d = {people, tasks, events, meetings, config}; opts = {today: 'YYYY-MM-DD' (İstanbul), appUrl, logoUrl, notices}
// notices: duyuru.json — [{date, subject, title, lines[]}]; günü gelen duyuru o günkü postanın başına konur ve herkese gider.
// Dönen: posta gidecek kişiler [{pid, name, subject, html, text, groups, counts, overview}]
function buildDigest(d, opts) {
  const today = opts.today, appUrl = opts.appUrl || DEFAULT_URL;
  const overview = overviewOf(d, today);
  const people = d.people || [], byId = id => people.find(p => p.id === id);
  const evTitle = id => ((d.events || []).find(e => e.id === id) || {}).title;
  const mtTitle = id => ((d.meetings || []).find(m => m.id === id) || {}).title;
  const notice = (opts.notices || []).find(n => n.date === today) || null;
  const out = [];
  for (const p of people) {
    const mine = (d.tasks || []).filter(t => open(t) && t.due && (t.assignees || []).includes(p.id))
      .map(t => ({ t, g: groupOf(diff(t.due, today)) })).filter(x => x.g)
      .sort((a, b) => a.t.due.localeCompare(b.t.due) || String(a.t.title).localeCompare(String(b.t.title), 'tr'));
    if (!mine.length && !overview.items.length && !notice) continue;
    const groups = GROUPS.map(g => ({ key: g.key, tasks: mine.filter(x => x.g === g.key).map(x => {
      const t = x.t, others = (t.assignees || []).filter(id => id !== p.id).map(id => (byId(id) || {}).name).filter(Boolean);
      return { id: t.id, title: t.title, note: first(t.note), with: others, when: when(t, today),
        where: evTitle(t.eventId) || (t.meetingId && mtTitle(t.meetingId) ? 'Toplantı: ' + mtTitle(t.meetingId) : '') };
    }) })).filter(g => g.tasks.length);
    const counts = Object.fromEntries(GROUPS.map(g => [g.key, mine.filter(x => x.g === g.key).length]));
    const nEv = overview.items.filter(x => x.kind === 'event').length, nMt = overview.items.length - nEv;
    const weekLine = [nEv && `${nEv} etkinlik`, nMt && `${nMt} toplantı`].filter(Boolean).join(', ');
    const subject = notice ? notice.subject : mine.length
      ? ((counts.today || counts.late)
        ? [counts.today && `Bugün ${counts.today} iş`, counts.late && `${counts.late} gecikmiş`].filter(Boolean).join(' · ')
        : counts.tomorrow ? `Yarın ${counts.tomorrow} iş` : `Bu hafta ${counts.week} iş`) + ' — Topluluk Takip'
      : `Bu hafta: ${weekLine} — Topluluk Takip`;
    const m = { pid: p.id, name: p.name, subject, groups, counts, overview, notice };
    m.html = renderHtml(m, { today, appUrl, logoUrl: opts.logoUrl || appUrl + 'assets/mail-logo.png' });
    m.text = renderText(m, appUrl);
    out.push(m);
  }
  return out;
}

function summaryLine(c) {
  const parts = [c.today && `bugün ${c.today} işin var`, c.late && `${c.late} işin gecikti`, c.tomorrow && `yarın ${c.tomorrow} iş`,
    c.week && `bu hafta ${c.week} iş daha`].filter(Boolean);
  if (!parts.length) return 'Bu hafta sana atanmış iş yok; kulüpte olanlar aşağıda.';
  const s = parts.join(', ');
  return s[0].toUpperCase() + s.slice(1) + '.';
}

function overviewWhen(x, today) {
  if (x.kind === 'meeting') return day(x.date) + (x.time ? ' · ' + x.time : '');
  if (x.endDate && x.endDate > x.date) return `${day(x.date)} – ${day(x.endDate)}`;
  const n = diff(x.date, today);
  return day(x.date) + (n === 0 ? ' · bugün' : n === 1 ? ' · yarın' : '');
}

function renderHtml(m, { today, appUrl, logoUrl }) {
  const F = "font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;";
  const num = g => {
    const def = GROUPS.find(x => x.key === g);
    return `<td style="padding-left:8px"><table role="presentation" cellpadding="0" cellspacing="0" style="width:78px;background:${def.bg};border-radius:12px">
      <tr><td style="${F}padding:8px 6px;text-align:center;color:${def.fg}"><div style="font-size:22px;font-weight:700;line-height:1.1">${m.counts[g]}</div>
      <div style="font-size:10.5px;font-weight:700;letter-spacing:.04em">${def.label.toLocaleUpperCase('tr')}</div></td></tr></table></td>`;
  };
  const head = (label, color) => `<tr><td colspan="3" style="${F}padding:16px 0 4px;font-size:11.5px;font-weight:700;letter-spacing:.06em;color:${color}">${esc(label.toLocaleUpperCase('tr'))}</td></tr>`;
  const row = (bar, title, sub, mid, right, rightColor) => `<tr class="r">
    <td class="c1" style="${F}padding:9px 10px 9px 12px;border-left:3px solid ${bar};border-bottom:1px solid ${C.line};vertical-align:top">
      <div style="font-size:14.5px;font-weight:650;color:${C.ink}">${title}</div>${sub ? `<div style="font-size:12.5px;color:#6d6890;margin-top:2px">${sub}</div>` : ''}</td>
    <td class="c2" style="${F}width:150px;padding:9px 10px;border-bottom:1px solid ${C.line};font-size:12.5px;color:${C.soft};vertical-align:top">${mid}</td>
    <td class="c3" style="${F}width:130px;padding:9px 0;border-bottom:1px solid ${C.line};font-size:12.5px;font-weight:600;text-align:right;color:${rightColor};vertical-align:top">${right}</td></tr>`;
  const taskRows = m.groups.map(g => {
    const def = GROUPS.find(x => x.key === g.key);
    return head(def.label, def.fg) + g.tasks.map(t => row(def.bar, esc(t.title),
      [esc(t.note), t.with.length ? esc(t.with.join(', ')) + ' ile birlikte' : ''].filter(Boolean).join(' · '),
      esc(t.where || 'Etkinliksiz'), esc(t.when), def.fg)).join('');
  }).join('');
  const ov = m.overview, club = ov.club;
  const ovRows = ov.items.length ? head('Bu hafta kulüpte', C.brand) + ov.items.map(x => row('#c9c4ee', esc(x.title),
    x.tentative ? 'Tarihi kesin değil' : '', x.kind === 'event' ? 'Etkinlik' : 'Toplantı', esc(overviewWhen(x, today)), C.soft)).join('') : '';
  const noticeRow = m.notice ? `<tr><td style="${F}padding:18px 26px;background:#f4f2fd;border-bottom:1px solid #ece9f8">
  <div style="font-size:17px;font-weight:700;color:${C.brand};margin-bottom:6px">${esc(m.notice.title)}</div>
  ${m.notice.lines.map(l => `<div style="font-size:14px;line-height:1.55;color:${C.ink};margin-top:6px">${esc(l)}</div>`).join('')}</td></tr>` : '';
  const clubLine = `Kulüpte ${club.open} açık iş · ${club.late} gecikmiş · ${club.unassigned} kimseye atanmamış`;
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><title>${esc(m.subject)}</title>
<style>@media (max-width:600px){.tc{display:block!important;width:auto!important}.nums{padding-top:12px!important}.r td{display:block!important;width:auto!important;text-align:left!important;border-bottom:0!important;padding-top:2px!important;padding-bottom:2px!important}.r td.c1{padding-top:10px!important}.r td.c3{border-bottom:1px solid #f0eefa!important;padding-bottom:10px!important;padding-left:15px!important}.r td.c2{padding-left:15px!important}.cta td{display:block!important;text-align:left!important;padding-top:8px!important}}</style></head>
<body style="margin:0;padding:0;background:${C.bg}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:760px;background:${C.card};border:1px solid #e1def3;border-radius:16px">
<tr><td style="padding:20px 26px;border-bottom:1px solid #ece9f8">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" ><tr>
    <td class="tc" style="${F}vertical-align:middle">
      <div style="font-size:13px;font-weight:700;color:${C.soft}"><img src="${esc(logoUrl)}" width="20" height="20" alt="" style="vertical-align:-5px;margin-right:6px;border:0">Topluluk Takip</div>
      <div style="font-size:20px;font-weight:700;color:${C.ink};margin:8px 0 2px">Günaydın ${esc(firstName(m.name))} 👋</div>
      <div style="font-size:13.5px;color:${C.soft}">${esc(summaryLine(m.counts))}</div></td>
    <td class="tc nums" style="vertical-align:middle;width:1%;white-space:nowrap"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${num('late')}${num('today')}${num('tomorrow')}</tr></table></td>
  </tr></table></td></tr>
${noticeRow}<tr><td style="padding:4px 26px 6px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${taskRows}${ovRows}</table>
  <div style="${F}font-size:12.5px;color:${C.soft};padding:14px 0 2px">${esc(clubLine)}</div></td></tr>
<tr><td style="padding:16px 26px 22px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="cta"><tr>
  <td style="${F}font-size:12px;color:${C.mute}">Günde en fazla bir kez gelir · o hafta ne sana ne kulübe bir şey yoksa gelmez</td>
  <td align="right" style="white-space:nowrap"><a href="${esc(appUrl)}" style="${F}display:inline-block;background:${C.brand};color:#ffffff;text-decoration:none;font-weight:650;font-size:14.5px;padding:11px 22px;border-radius:10px">Uygulamada aç</a></td>
</tr></table></td></tr>
</table></td></tr></table></body></html>`;
}

function renderText(m, appUrl) {
  const lines = [`Günaydın ${firstName(m.name)},`, summaryLine(m.counts), ''];
  if (m.notice) lines.push(m.notice.title, ...m.notice.lines, '');
  for (const g of m.groups) {
    lines.push(GROUPS.find(x => x.key === g.key).label.toLocaleUpperCase('tr'));
    g.tasks.forEach(t => lines.push(`- ${t.title} (${t.when}${t.where ? ', ' + t.where : ''})`));
    lines.push('');
  }
  if (m.overview.items.length) {
    lines.push('BU HAFTA KULÜPTE');
    m.overview.items.forEach(x => lines.push(`- ${x.title} (${x.kind === 'event' ? 'etkinlik' : 'toplantı'}, ${day(x.date)}${x.time ? ' ' + x.time : ''})`));
    lines.push('');
  }
  const c = m.overview.club;
  lines.push(`Kulüpte ${c.open} açık iş, ${c.late} gecikmiş, ${c.unassigned} kimseye atanmamış.`, '', 'Uygulamada aç: ' + appUrl);
  return lines.join('\n');
}

// Kime nereye: Ekip'e yazılan adres önce gelir, yoksa giriş hesabınınki (byAccount: pid → e-posta).
const MAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
function addresses(people, byAccount) {
  const out = {};
  (people || []).forEach(p => { const m = p.mail || byAccount[p.id]; if (m && MAIL_RE.test(m)) out[p.id] = m; });
  return out;
}

module.exports = { buildDigest, overviewOf, addresses };
