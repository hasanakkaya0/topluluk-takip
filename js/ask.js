/* Uygulamanın kendi onay penceresi: tarayıcının confirm/alert'i yerine (mobilde de düzgün görünür).
   ask(soru, evetse, {ok, danger}) — cevap geri çağrıyla gelir; Vazgeç ya da Esc hiçbir şey yapmaz.
   say(bilgi) — yalnız Tamam düğmesi. */
let askYes = null;
function ask(text, onYes, opts) {
  const o = opts || {}, d = document.getElementById('dlgAsk');
  const ok = document.getElementById('askOk'), no = document.getElementById('askNo');
  document.getElementById('askText').textContent = text;
  ok.textContent = o.ok || 'Evet';
  ok.classList.toggle('danger', !!o.danger);
  no.hidden = !!o.info;
  askYes = onYes || null;
  if (!d.open) d.showModal();
  (o.danger ? no : ok).focus();   // silme sorusunda Enter yanlışlıkla silmesin
}
const say = text => ask(text, null, { ok: 'Tamam', info: true });
document.getElementById('askOk').onclick = () => {
  const f = askYes;
  askYes = null;
  document.getElementById('dlgAsk').close();
  if (f) f();
};
document.getElementById('askNo').onclick = () => { askYes = null; document.getElementById('dlgAsk').close(); };
document.getElementById('dlgAsk').addEventListener('close', () => { askYes = null; });
