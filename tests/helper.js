// Test yardımcısı: index.html'i jsdom'da açar, betikleri yükler.
const { JSDOM } = require('jsdom');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

// seed: başlangıç verisi. Uygulama tarayıcı deposundan okumaz (veri buluttan gelir); testte
// betikler yüklendikten sonra doğrudan belleğe konur.
function boot(seed, opts = {}) {
  const html = read('index.html').replace(/<script src="[^"]+"><\/script>/g, '');
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'http://localhost/' });
  const w = dom.window;
  // jsdom <dialog>.showModal / close desteklemez: basit karşılık
  const D = w.HTMLDialogElement && w.HTMLDialogElement.prototype;
  if (D && !D.showModal) { D.showModal = function () { this.setAttribute('open', ''); }; D.close = function () { this.removeAttribute('open'); const a = w.document.activeElement; if (a && this.contains(a) && a.blur) a.blur(); }; }
  w.confirm = () => true;
  w.prompt = () => 'deneme notu';
  w.alert = () => {};
  const errors = [];
  w.addEventListener('error', e => errors.push(e.message));
  // let/const üst düzey tanımlarını eval'lar arasında paylaşmak için var'a çevir
  w.eval(read('vendor/morphdom.min.js'));
  for (const f of ['js/paint.js', 'js/datefield.js', 'js/ask.js', 'js/appearance.js', 'js/store.js', 'js/diff.js', 'js/templates.js', 'js/app.js', 'js/events.js', 'js/meetings.js', 'js/lists.js', 'js/quick.js', 'js/extra.js', 'js/trash.js', 'js/ics.js', 'js/report.js', 'js/boot.js'])
    w.eval(read(f).replace(/^(let|const) /gm, 'var '));
  // Testlerde onay penceresi tarayıcınınki gibi hemen cevaplanır (w.confirm/w.alert ile yönetilir).
  // Pencerenin kendisini sınayan test { realAsk: true } verir.
  if (!opts.realAsk) w.eval('ask = (t, yes) => { if (confirm(t) && yes) yes(); }; say = t => alert(t);');
  if (seed) { w.__seed = JSON.stringify(seed); w.eval('data = Store.normalize(JSON.parse(__seed)); lastSnap = JSON.stringify(data); render();'); }
  const $ = id => w.document.getElementById(id);
  const fire = (el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true, cancelable: true }));
  const show = v => w.eval(`view='${v}'; render()`);
  // jsdom nesnelerini düz JS'e çevirir (deepEqual için)
  const get = expr => { const v = w.eval(expr); return v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v; };
  return { w, $, fire, show, errors, get };
}

// Bugüne göre gün ofsetli YYYY-MM-DD
function iso(offset = 0) {
  const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

module.exports = { boot, iso };
