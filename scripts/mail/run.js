// Her sabah GitHub Actions'ta çalışır (.github/workflows/mail.yml): Firestore'dan okur, kişi başına özet postası
// gönderir; pazartesileri (ya da BACKUP=true ise) başkana verinin yedeğini ek olarak yollar.
// Repo herkese açık, Actions kayıtları da: buraya yalnız SAYI yazılır, ad / e-posta / iş başlığı asla.
//
// Ortam değişkenleri (GitHub secret / variable):
//   FIREBASE_SA  hizmet hesabı anahtarı (JSON metni)       GMAIL_USER, GMAIL_PASS  gönderen adres + uygulama şifresi
//   MAIL_MODE    'all' = herkese; başka her değer = yalnız başkana (deneme)   BACKUP  'true' = bugün de yedek gönder
//   DRY_RUN      '1' = göndermeden scripts/mail/out/ altına yazar (yerelde denemek için)
const fs = require('fs');
const path = require('path');
const { buildDigest, addresses } = require('./digest');

const ROOT = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const COLS = JSON.parse(read('js/diff.js').match(/DIFF_COLS = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
const ROOT_UID = read('js/firebase-config.js').match(/TT_ROOT = '([^']+)'/)[1];
const FAKE_DOMAIN = '@topluluk-takip.local';
const META = ['updatedAt', 'updatedBy', 'writerId', 'deletedAt'];
const APP_URL = 'https://hasanakkaya0.github.io/topluluk-takip/';
const istanbul = () => new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Istanbul' }).slice(0, 10);
const isMonday = iso => new Date(iso + 'T12:00:00Z').getUTCDay() === 1;
const clean = v => { const o = {}; Object.keys(v || {}).forEach(k => { if (!META.includes(k)) o[k] = v[k]; }); return o; };

async function load(db) {
  const data = {};
  for (const c of COLS) {
    const s = await db.collection(c).get();
    data[c] = s.docs.filter(d => !d.data().deletedAt).map(d => Object.assign(clean(d.data()), { id: d.id }));
  }
  const cfg = await db.collection('meta').doc('config').get();
  data.config = cfg.exists ? cfg.data() : {};
  const roles = await db.collection('topluluk').doc('roles').get();
  return { data, byUid: (roles.exists && roles.data().byUid) || {} };
}

// Ekip'te hesabı bağlı, erişimi açık ve giriş e-postası gerçek olan kişiler: pid → e-posta
async function mailsOf(auth, people, byUid) {
  const linked = people.filter(p => p.uid && (byUid[p.uid] || p.uid === ROOT_UID));
  const out = {};
  for (let i = 0; i < linked.length; i += 100) {
    const r = await auth.getUsers(linked.slice(i, i + 100).map(p => ({ uid: p.uid })));
    r.users.forEach(u => {
      const p = linked.find(x => x.uid === u.uid);
      if (p && u.email && !u.email.endsWith(FAKE_DOMAIN) && !u.disabled) out[p.id] = u.email;
    });
  }
  return out;
}

const chairIds = (people, byUid) => people.filter(p => p.uid && (p.uid === ROOT_UID || (byUid[p.uid] || {}).role === 'chair')).map(p => p.id);

async function main() {
  const dry = process.env.DRY_RUN === '1';
  if (!process.env.FIRESTORE_EMULATOR_HOST && (!process.env.FIREBASE_SA || (!dry && !process.env.GMAIL_PASS)))
    return console.log('Kurulum bekleniyor: FIREBASE_SA / GMAIL_USER / GMAIL_PASS secret\'ları yok, posta gönderilmedi.');
  const { initializeApp, cert } = require('firebase-admin/app');
  const { getFirestore } = require('firebase-admin/firestore');
  const { getAuth } = require('firebase-admin/auth');
  // Emülatörde (yerel prova) anahtar gerekmez.
  initializeApp(process.env.FIRESTORE_EMULATOR_HOST ? { projectId: process.env.GCLOUD_PROJECT || 'demo-topluluk' }
    : { credential: cert(JSON.parse(process.env.FIREBASE_SA)) });
  const { data, byUid } = await load(getFirestore());
  const today = istanbul();
  const mails = addresses(data.people, await mailsOf(getAuth(), data.people, byUid));
  const chairs = chairIds(data.people, byUid);
  const everyone = process.env.MAIL_MODE === 'all';
  const digests = buildDigest(data, { today, appUrl: APP_URL, notices: require('./duyuru.json') });
  const send = sender(dry);

  let sent = 0, failed = 0;
  let targets = everyone ? digests : digests.filter(m => chairs.includes(m.pid));
  // Elle çalıştırılan denemede başkanın o gün postası yoksa en dolu kişinin postası örnek olarak başkana gider.
  if (!everyone && !targets.length && digests.length && process.env.GITHUB_EVENT_NAME === 'workflow_dispatch') {
    const s = digests.slice().sort((a, b) => b.groups.length - a.groups.length)[0];
    targets = chairs.map(pid => Object.assign({}, s, { pid, subject: 'Örnek posta (' + s.name + ') — ' + s.subject }));
  }
  for (const m of targets) {
    if (!mails[m.pid]) continue;
    try { await send({ to: mails[m.pid], subject: m.subject, html: m.html, text: m.text }); sent++; } catch (e) { failed++; console.log('Gönderilemedi:', e.code || 'bilinmeyen hata'); }
  }
  const pool = everyone ? data.people.length : chairs.length;
  console.log(`Kip: ${everyone ? 'herkes' : 'yalnız başkan'} · ${sent} posta gönderildi · ${failed} hata · ` +
    `${targets.length - sent - failed} kişinin gerçek e-postası yok · ${pool - targets.length} kişiye bugün gerek yoktu`);

  if (process.env.BACKUP === 'true' || isMonday(today)) {
    const file = { filename: `topluluk-takip-yedek-${today}.json`, content: JSON.stringify(data, null, 2) };
    let n = 0;
    for (const pid of chairs) {
      if (!mails[pid]) continue;
      await send({ to: mails[pid], subject: `Haftalık yedek ${today} — Topluluk Takip`, attachments: [file],
        text: 'Topluluk Takip verisinin haftalık yedeği ektedir. Geri yüklemek için: Ayarlar › Yedek › İçe aktar.' });
      n++;
    }
    console.log(`Yedek: ${n} başkana gönderildi · ${COLS.map(c => data[c].length).reduce((a, b) => a + b, 0)} kayıt`);
  }
  if (failed) process.exitCode = 1;
}

function sender(dry) {
  if (dry) {
    const dir = path.join(__dirname, 'out');
    fs.mkdirSync(dir, { recursive: true });
    let i = 0;
    return async m => fs.writeFileSync(path.join(dir, `${++i}.html`), m.html || `<pre>${m.text}</pre>`);
  }
  const t = require('nodemailer').createTransport({ service: 'gmail', auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_PASS } });
  return m => t.sendMail(Object.assign({ from: `Topluluk Takip <${process.env.GMAIL_USER}>` }, m));
}

main().catch(e => { console.log('Durdu:', e.code || e.name || 'hata'); process.exit(1); });
