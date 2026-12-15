// Sayfayı sahte Firebase ile açar: gstatic dosyaları yerine tests/fake-firebase.js'teki katman yüklenir,
// bulut kayıtları konur, kurucu (başkan) hesapla giriş yapılır; kayıtlarda 'BASKAN' uid'i o hesaba çevrilir.
const { fakeFirebase, userObj } = require('../tests/fake-firebase');

async function open(page, recs) {
  const fakeSrc = `(function(){ const DEL = { __delete: true }; window.__fake = (${fakeFirebase})(window);
    window.__userObj = ${userObj}; })();`;
  let first = true;
  await page.route('https://www.gstatic.com/**', r => {
    const body = first ? fakeSrc : '';
    first = false;
    return r.fulfill({ contentType: 'text/javascript', body });
  });
  page.on('dialog', d => d.accept());
  await page.goto('/index.html');
  await page.waitForFunction(() => window.__fake && typeof window.__fake.cb === 'function');   // uygulama girişi dinlemeye başladı
  await page.evaluate(recs => {
    const f = window.__fake, root = window.TT_ROOT;   // kurucu hesap: rol belgesi olmadan da başkan
    (recs.people || []).forEach(p => { if (p.uid === 'BASKAN') p.uid = root; });
    Object.keys(recs).forEach(c => recs[c].forEach(x => f.putRec(c, x)));
    f.realPass = 'x';
    f.cb(window.__userObj(f, 'hasan_baskan@topluluk-takip.local', root));
    f.emit();
    f.autoEmit = true;
  }, recs);
  await page.waitForFunction(() => window.Sync && Sync.state().status === 'ok');
}
// Başka cihazdan gelmiş gibi bir kayıt değişikliği
const remote = (page, col, rec) => page.evaluate(([c, r]) => { window.__fake.putRec(c, r); window.__fake.emit(); }, [col, rec]);
module.exports = { open, remote };
