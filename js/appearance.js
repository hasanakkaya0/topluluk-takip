// Görünüm tercihleri (tema, palet, yazı boyutu, yerleşim). Bu cihaza özeldir, localStorage'da tutulur.
// <head> içinde yüklenir ki sayfa ilk çizilmeden uygulansın (renk titremesi olmasın).
// Palet renkleri css/style.css içindeki :root[data-palette][data-theme] blokları, kaynağı Planner.
const Appearance = (() => {
  const K = 'toplulukTakip.';
  const THEMES = [['system', 'Cihaza göre'], ['light', 'Açık'], ['dark', 'Koyu']];
  const FS = [['s', 'Küçük'], ['m', 'Normal'], ['l', 'Büyük'], ['xl', 'Çok büyük']];
  const DENS = [['comfy', 'Rahat'], ['compact', 'Sıkı']];
  // [id, ad, önizleme noktaları]
  const PALETTES = [
    ['default', 'Mor', ['#5a4bd1', '#e9e5fd', '#fdfcff']],
    ['mandalina', 'Mandalina', ['#21232E', '#105BFF', '#FE8500']],
    ['sakiz', 'Sakız', ['#F0F0F0', '#5841FF', '#FF6AD2']],
    ['akuamarin', 'Akuamarin', ['#171F44', '#74FFED', '#FE81D1']],
    ['sakin', 'Sakin', ['#ECE7DD', '#3D6B75', '#D4B27A']]
  ];
  const ids = list => list.map(x => x[0]);
  function read(key, list, dflt) {
    try { const v = localStorage.getItem(K + key); return ids(list).includes(v) ? v : dflt; } catch (e) { return dflt; }
  }
  function write(key, value, dflt) {
    try { if (value === dflt) localStorage.removeItem(K + key); else localStorage.setItem(K + key, value); } catch (e) { /* yok */ }
  }
  const theme = () => read('theme', THEMES, 'system');
  const palette = () => read('palette', PALETTES, 'default');
  const fs = () => read('fs', FS, 'm');
  const dens = () => read('dens', DENS, 'comfy');
  const sysDark = () => !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  const effective = () => (theme() === 'system' ? (sysDark() ? 'dark' : 'light') : theme());

  function apply() {
    const root = document.documentElement, p = palette(), t = theme();
    if (p !== 'default') { root.setAttribute('data-palette', p); root.setAttribute('data-theme', effective()); }
    else {
      root.removeAttribute('data-palette');
      if (t === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
    }
    if (fs() === 'm') root.removeAttribute('data-fs'); else root.setAttribute('data-fs', fs());
    if (dens() === 'comfy') root.removeAttribute('data-dens'); else root.setAttribute('data-dens', dens());
    window.dispatchEvent(new Event('appearance'));
  }
  const api = {
    THEMES, FS, DENS, PALETTES, theme, palette, fs, dens, effective, apply,
    setTheme(v) { write('theme', v, 'system'); apply(); },
    setPalette(v) { write('palette', v, 'default'); apply(); },
    setFs(v) { write('fs', v, 'm'); apply(); },
    setDens(v) { write('dens', v, 'comfy'); apply(); },
    toggle() { api.setTheme(effective() === 'dark' ? 'light' : 'dark'); }
  };
  // Cihaz açık/koyu değiştirince, palet seçiliyken ve tema "Cihaza göre" ise yeniden uygula
  if (window.matchMedia) {
    const mq = matchMedia('(prefers-color-scheme: dark)'), on = () => { if (theme() === 'system' && palette() !== 'default') apply(); };
    if (mq.addEventListener) mq.addEventListener('change', on);
  }
  apply();
  return api;
})();
