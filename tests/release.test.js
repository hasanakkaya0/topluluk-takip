// Yayın betiği: sürüm damgasını basar, kök hesabın iki dosyada aynı olduğunu denetler.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const script = path.join(root, 'scripts', 'release.js');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('yayın: bumpStamp bütün damgaları değiştirir, başka hiçbir şeye dokunmaz', () => {
  const { bumpStamp } = require(script);
  const html = read('index.html');
  const out = bumpStamp(html, '202612140905');
  // yerel dosyaların hepsi (js + css + vendor) damgalı
  const local = (html.match(/(?:src|href)="(?:js|css|vendor)\/[^"]+"/g) || []).length;
  assert.ok(local >= 14);
  assert.equal((out.match(/\?v=202612140905"/g) || []).length, local);
  assert.equal(out.replace(/\?v=202612140905/g, '?v=X'), html.replace(/\?v=[0-9]+/g, '?v=X'));
});

test('yayın: stampNow yerel saatle YYYYMMDDHHmm üretir', () => {
  const { stampNow } = require(script);
  assert.equal(stampNow(new Date(2026, 11, 14, 9, 5)), '202612140905');
});

test('yayın: rootOf iki dosyadan da kök hesabı okur', () => {
  const { rootOf } = require(script);
  assert.equal(rootOf(read('js/firebase-config.js')), 'gWjvNr6FLIW0jeuH3YxCLx1q8cv2');
  assert.equal(rootOf(read('firebase/firestore.rules')), 'gWjvNr6FLIW0jeuH3YxCLx1q8cv2');
});

test('yayın: kökler farklıysa betik durur ve index.html değişmez', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tt-release-'));
  fs.mkdirSync(path.join(dir, 'js')); fs.mkdirSync(path.join(dir, 'firebase'));
  const html = '<script src="js/a.js?v=1"></script>';
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  fs.writeFileSync(path.join(dir, 'js', 'firebase-config.js'), "window.TT_ROOT = 'AAA';");
  fs.writeFileSync(path.join(dir, 'firebase', 'firestore.rules'), "function root() { return 'BBB'; }");
  const r = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /kök hesap/i);
  assert.equal(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), html);

  fs.writeFileSync(path.join(dir, 'firebase', 'firestore.rules'), "function root() { return 'AAA'; }");
  const ok = spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });
  assert.equal(ok.status, 0);
  assert.match(fs.readFileSync(path.join(dir, 'index.html'), 'utf8'), /\?v=\d{12}"/);
});
