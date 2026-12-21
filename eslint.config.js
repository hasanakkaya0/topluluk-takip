// Hafif denetim: yazım hatası, tanımsız ad, ulaşılmayan kod gibi gerçek hataları yakalar; biçime karışmaz.
// Uygulama dosyaları derlemesiz <script>'ler: birbirlerinin üst düzey adlarını kullanır. Bu adlar
// dosyalardan okunup ortak tanım sayılır; böylece "no-undef" yalnız gerçekten olmayan adda öter.
const fs = require('fs');
const js = require('@eslint/js');
const globals = require('globals');

const appFiles = fs.readdirSync('js').filter(f => f.endsWith('.js')).map(f => 'js/' + f);
const shared = {};
for (const f of appFiles) {
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/^(?:async\s+)?(?:function\*?\s+|(?:const|let|var|class)\s+)([A-Za-z_$][\w$]*)/gm))
    shared[m[1]] = 'writable';
}

module.exports = [
  { ignores: ['vendor/**', '**/node_modules/**', 'scripts/mail/out/**', 'notlar/**', 'test-results/**', '.superpowers/**'] },
  js.configs.recommended,
  {
    files: ['js/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022, sourceType: 'script',
      globals: { ...globals.browser, ...shared, Sync: 'writable', firebase: 'readonly', morphdom: 'readonly' }
    },
    rules: {
      'no-redeclare': ['error', { builtinGlobals: false }],
      'no-unused-vars': ['error', { vars: 'local', args: 'none', caughtErrors: 'none' }],
      'no-empty': ['error', { allowEmptyCatch: true }]
    }
  },
  {
    files: ['tests/**/*.js', 'rules-tests/**/*.js', 'e2e/**/*.js', 'scripts/**/*.js', '*.config.js', 'eslint.config.js'],
    languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser } },
    rules: { 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }] }
  },
  // Playwright'ta page.evaluate içindeki kod sayfada çalışır: uygulamanın adlarını görür.
  { files: ['e2e/**/*.js'], languageOptions: { globals: { ...shared, Sync: 'readonly' } } }
];
