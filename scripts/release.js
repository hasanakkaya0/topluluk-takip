// Yayın: index.html'deki bütün ?v=... damgalarını şimdiki zamanla değiştirir, böylece tarayıcılar
// yeni dosyaları önbellekten değil sunucudan alır (update.js de "yeni sürüm" şeridini bu damgadan anlar).
// Önce kök hesabın firebase-config.js ile firestore.rules'ta aynı olduğunu denetler: ikisi ayrışırsa
// ya uygulama ya da sunucu başkanı tanımaz.
//
// Kullanım: npm run release   (testleri koşar, sonra bu betiği)
const fs = require('fs');
const path = require('path');

const pad = n => String(n).padStart(2, '0');
const stampNow = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}`;
const bumpStamp = (html, stamp) => html.replace(/\?v=[0-9]+/g, '?v=' + stamp);
const rootOf = text => {
  const m = /TT_ROOT\s*=\s*'([^']+)'/.exec(text) || /function root\(\)\s*\{\s*return\s*'([^']+)'/.exec(text);
  return m ? m[1] : '';
};

function main(dir) {
  const read = f => fs.readFileSync(path.join(dir, f), 'utf8');
  const a = rootOf(read('js/firebase-config.js')), b = rootOf(read('firebase/firestore.rules'));
  if (!a || a !== b) {
    console.error(`Kök hesap uyuşmuyor: firebase-config.js "${a}", firestore.rules "${b}". Yayın yapılmadı.`);
    return 1;
  }
  const stamp = stampNow(new Date());
  const file = path.join(dir, 'index.html');
  fs.writeFileSync(file, bumpStamp(fs.readFileSync(file, 'utf8'), stamp));
  console.log(`Sürüm damgası: ${stamp}`);
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv[2] || path.join(__dirname, '..'));
module.exports = { stampNow, bumpStamp, rootOf, main };
