// Dönem raporu: seçilen tarih aralığındaki etkinlikler, toplantılar, dönem bütçesi ve yönetim kurulu.
// Bölüme verilecek faaliyet raporu için; "Yazdır / PDF" düz A4 çıktısı verir (css: @media print).
// Diğer dosyalardan gelenler: $, data, view, render, esc, money, nameOf, cfgList, kindOf, evEnd, incSum, expSum,
// expOf, dealOf, dateBox, fmt, localToday, isCancelled, VIEWS, VIEW_ID.
// Tarihi gelmemiş etkinlik ve toplantı yapılmış sayılmaz; iptal edilen etkinlik yalnız parası oynadıysa bütçede görünür.

const CLUB_NAME = 'İstatistik ve Veri Bilimi Topluluğu';
let rpFrom = '', rpTo = '', rpMoney = true;
const rpToday = () => localToday();
// Akademik yıl eylülde başlar: güz 1 Eylül – 31 Ocak, bahar 1 Şubat – 30 Haziran, bütün yıl 1 Eylül – 31 Ağustos.
function rpTerm(k) {
  const t = rpToday(), y = +t.slice(0, 4), s = +t.slice(5, 7) >= 9 ? y : y - 1;
  return { guz: [`${s}-09-01`, `${s + 1}-01-31`], bahar: [`${s + 1}-02-01`, `${s + 1}-06-30`], yil: [`${s}-09-01`, `${s + 1}-08-31`] }[k];
}
const rpLong = d => new Date(d + 'T00:00:00').toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });

function rpCollect() {
  const evs = data.events.filter(e => e.date && e.date <= rpTo && evEnd(e) >= rpFrom).sort((a, b) => a.date.localeCompare(b.date));
  const won = (key, r) => kindOf(key, r.statusId) === 'won';
  const rows = evs.map(ev => {
    const off = isCancelled(ev), inc = incSum(ev), exp = expSum(expOf(ev)).total;
    const sps = data.sponsors.filter(sp => won('sponsorStatuses', sp) && dealOf(sp, ev.id));
    // İptal edilen etkinlikte beklenen gelir artık gelmeyecek: yalnız gerçekten gelen sayılır.
    if (off) { inc.due = 0; Object.values(inc.byAcc).forEach(b => { b.due = 0; }); }
    return { ev, off, held: !off && ev.date <= rpToday(), inc, income: inc.got + inc.due, exp, att: Number(ev.attendance) || 0,
      speakers: data.speakers.filter(s => s.eventId === ev.id && won('speakerStatuses', s)), sponsors: sps,
      inKind: sps.map(sp => ({ sp, d: dealOf(sp, ev.id) })).filter(x => !(Number(x.d.amount) > 0) && (x.d.contribIds || []).length) };
  });
  const meetings = data.meetings.filter(m => m.date && m.date >= rpFrom && m.date <= rpTo && m.date <= rpToday()).sort((a, b) => a.date.localeCompare(b.date));
  const acc = {};
  const budget = rows.filter(r => !r.off || r.income || r.exp), held = rows.filter(r => r.held);
  budget.forEach(r => Object.entries(r.inc.byAcc).forEach(([k, b]) => {
    if (r.off && !b.got) return;
    const t = acc[k] || (acc[k] = { got: 0, due: 0 }); t.got += b.got; t.due += b.due;
  }));
  return { held, planned: rows.filter(r => !r.off && !r.held), budget, meetings, acc, sponsorIds: new Set(held.flatMap(r => r.sponsors.map(s => s.id))) };
}

function rpMoneyHtml(c) {
  const tot = c.budget.reduce((a, r) => ({ inc: a.inc + r.income, exp: a.exp + r.exp }), { inc: 0, exp: 0 });
  const inKind = c.budget.filter(r => !r.off).flatMap(r => r.inKind.map(x => ({ ...x, ev: r.ev })));
  return `<section class="rpsec" data-rp-money><h3>Mali özet</h3>
    <table class="rptab"><thead><tr><th>Etkinlik</th><th class="n">Gelir</th><th class="n">Gider</th><th class="n">Fark</th></tr></thead><tbody>
    ${c.budget.map(r => `<tr><td>${esc(r.ev.title)}${r.off ? '<small>iptal edildi</small>' : ''}${r.inc.due ? `<small>${money(r.inc.due)} henüz gelmedi</small>` : ''}</td>
      <td class="n">${money(r.income)}</td><td class="n">${money(r.exp)}</td><td class="n">${money(r.income - r.exp)}</td></tr>`).join('')}
    </tbody><tfoot><tr><th>Toplam</th><th class="n">${money(tot.inc)}</th><th class="n">${money(tot.exp)}</th><th class="n">${money(tot.inc - tot.exp)}</th></tr></tfoot></table>
    ${Object.keys(c.acc).length ? `<h4>Hesaplara göre gelir</h4><table class="rptab"><thead><tr><th>Hesap</th><th class="n">Gelen</th><th class="n">Beklenen</th></tr></thead><tbody>
      ${Object.entries(c.acc).map(([k, b]) => `<tr><td>${esc(nameOf('accounts', k) || 'Hesap seçilmedi')}</td><td class="n">${money(b.got)}</td><td class="n">${money(b.due)}</td></tr>`).join('')}
      </tbody></table>` : ''}
    ${inKind.length ? `<h4>Para dışı destekler</h4><ul class="rplist">${inKind.map(x => `<li><b>${esc(x.sp.company)}</b> — ${esc(x.ev.title)}:
      ${esc(x.d.contribIds.map(id => nameOf('sponsorContribs', id)).filter(Boolean).join(', '))}</li>`).join('')}</ul>` : ''}</section>`;
}

function renderReport() {
  if (!rpFrom || !rpTo) [rpFrom, rpTo] = rpTerm('yil');
  const c = rpCollect();
  const term = ['guz', 'bahar', 'yil'].find(k => rpTerm(k).join() === [rpFrom, rpTo].join());
  $('rpCtl').html = `<div class="crumb"><button class="btn-ghost back" data-rpback><span aria-hidden="true">←</span> Etkinlikler</button></div>
    <section class="panel t-lilac"><header><h2>Dönem raporu</h2><span class="count">bölüme verilecek faaliyet raporu</span></header>
      <div class="addrow top rpctl">
        ${[['guz', 'Güz'], ['bahar', 'Bahar'], ['yil', 'Bütün yıl']].map(([k, l]) =>
          `<button type="button" class="chip" data-rpterm="${k}" aria-pressed="${term === k}">${l}</button>`).join('')}
        ${dateBox('data-rp', 'from', rpFrom, 'Başlangıç')} ${dateBox('data-rp', 'to', rpTo, 'Bitiş')}
        <label class="chk2"><input type="checkbox" id="rpMoney"${rpMoney ? ' checked' : ''}> Mali özeti rapora ekle</label>
        <button type="button" class="btn" id="btnRpPrint">Yazdır / PDF</button></div></section>`;
  const span = ev => fmt(ev.date) + (evEnd(ev) !== ev.date ? ' – ' + fmt(evEnd(ev)) : '');
  const att = c.held.reduce((a, r) => a + r.att, 0), spk = c.held.reduce((a, r) => a + r.speakers.length, 0);
  const byType = cfgList('meetingTypes').map(t => [t.name, c.meetings.filter(m => m.typeId === t.id).length]).filter(x => x[1]);
  const other = c.meetings.filter(m => !cfgList('meetingTypes').some(t => t.id === m.typeId)).length;
  if (other) byType.push(['Diğer toplantı', other]);
  const board = data.people.filter(p => p.role === 'chair' || p.role === 'board').sort((a, b) => (a.role === 'chair' ? -1 : 0) - (b.role === 'chair' ? -1 : 0));
  const stat = (n, l) => `<div class="rpstat"><b>${n}</b> <span>${l}</span></div>`;
  $('rpBody').html = `<article class="rpdoc">
    <header class="rphead"><p>${esc(CLUB_NAME)}</p><h2>Dönem Faaliyet Raporu</h2><p>${rpLong(rpFrom)} – ${rpLong(rpTo)}</p></header>
    <div class="rpstats">${stat(c.held.length, 'etkinlik')}${stat(att, 'katılımcı')}${stat(spk, 'konuşmacı')}${stat(c.sponsorIds.size, 'sponsor')}${stat(c.meetings.length, 'toplantı')}</div>
    <section class="rpsec"><h3>Etkinlikler</h3>${c.held.length ? `<table class="rptab rpev"><thead><tr><th>Tarih</th><th>Etkinlik</th><th>Tür</th><th class="n">Katılımcı</th><th>Konuşmacılar</th><th>Sponsorlar</th></tr></thead><tbody>
      ${c.held.map(r => `<tr><td class="nw">${span(r.ev)}</td><td><b>${esc(r.ev.title)}</b></td>
        <td>${esc(nameOf('eventTypes', r.ev.type) || '—')}</td><td class="n" data-l="Katılımcı">${r.att || '—'}</td>
        <td data-l="Konuşmacılar">${r.speakers.map(s => esc(s.name) + (s.company ? ` (${esc(s.company)})` : '')).join(', ') || '—'}</td>
        <td data-l="Sponsorlar">${r.sponsors.map(s => esc(s.company)).join(', ') || '—'}</td></tr>`).join('')}</tbody></table>`
      : '<p class="hint">Bu aralıkta yapılmış etkinlik yok.</p>'}
      ${c.planned.length ? `<h4>Planlanan etkinlikler</h4><ul class="rplist">${c.planned.map(r => `<li>${span(r.ev)} — ${esc(r.ev.title)}</li>`).join('')}</ul>` : ''}</section>
    <section class="rpsec"><h3>Toplantılar</h3>${byType.length ? `<p>${byType.map(([l, n]) => `${n} ${esc(l)}`).join(' · ')}</p>
      <p class="rpsmall">${c.meetings.map(m => fmt(m.date)).join(', ')}</p>` : '<p class="hint">Bu aralıkta toplantı yok.</p>'}</section>
    ${rpMoney ? rpMoneyHtml(c) : ''}
    <section class="rpsec"><h3>Yönetim kurulu</h3><ul class="rplist">${board.map(p => `<li><b>${esc(p.name)}</b>${p.title ? ' — ' + esc(p.title) : ''}</li>`).join('') || '<li>—</li>'}</ul></section>
    <footer class="rpfoot">Topluluk Takip ile hazırlandı · ${rpLong(rpToday())}</footer></article>`;
}

VIEWS.report = () => renderReport();
VIEW_ID.report = 'Report';
$('btnReport').onclick = () => { view = 'report'; render(); };
$('viewReport').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.rpterm) { [rpFrom, rpTo] = rpTerm(b.dataset.rpterm); render(); }
  else if (b.hasAttribute('data-rpback')) { view = 'events'; render(); }
  else if (b.id === 'btnRpPrint') window.print();
});
$('viewReport').addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'rpMoney') { rpMoney = t.checked; render(); }
  else if (t.dataset.rp && t.value) { if (t.dataset.rp === 'from') rpFrom = t.value; else rpTo = t.value; render(); }
});
