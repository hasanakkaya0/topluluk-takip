// İki veri hâli arasındaki fark, kayıt ve alan düzeyinde. Senkron yalnız bu farkı buluta yazar.
// Op: {col, id, kind:'create', rec} | {col, id, kind:'update', set, unset} | {col, id, kind:'remove'}
// Ayarlar (config) tek belge: değişen her liste bütün olarak gider. İç diziler (deals, program…) de
// bütün olarak gider; karşılaştırma üst düzey alan bazındadır.
const DIFF_COLS = ['people', 'tasks', 'events', 'sponsors', 'speakers', 'meetings', 'expenses', 'incomes'];
function diffData(prev, next) {
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const fields = (a, b) => {
    const set = {}, unset = [];
    Object.keys(b).forEach(k => { if (!same(a[k], b[k])) set[k] = b[k]; });
    Object.keys(a).forEach(k => { if (!(k in b)) unset.push(k); });
    return { set, unset };
  };
  const ops = [];
  DIFF_COLS.forEach(col => {
    const before = new Map(((prev || {})[col] || []).map(r => [r.id, r]));
    const after = new Map(((next || {})[col] || []).map(r => [r.id, r]));
    after.forEach((r, id) => {
      if (!before.has(id)) { ops.push({ col, id, kind: 'create', rec: r }); return; }
      const f = fields(before.get(id), r);
      if (Object.keys(f.set).length || f.unset.length) ops.push({ col, id, kind: 'update', set: f.set, unset: f.unset });
    });
    before.forEach((r, id) => { if (!after.has(id)) ops.push({ col, id, kind: 'remove' }); });
  });
  const f = fields((prev || {}).config || {}, (next || {}).config || {});
  if (Object.keys(f.set).length || f.unset.length) ops.push({ col: 'config', id: 'config', kind: 'update', set: f.set, unset: f.unset });
  return ops;
}
