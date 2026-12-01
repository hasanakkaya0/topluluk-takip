/* Firebase web ayarı (Firebase konsolu → Proje ayarları → Uygulamalar → Web).
   Bu değerler GİZLİ DEĞİL; herkese açık depoda durmaları sorun değil. Veriyi koruyan tek şey
   Firestore güvenlik kurallarıdır (firebase/firestore.rules): yalnızca listedeki hesaplar okuyup yazabilir.

   Alanlar doluyken giriş zorunludur. Boşaltılırsa uygulama eskisi gibi yalnızca bu tarayıcıda
   (localStorage) çalışır ve giriş ekranı çıkmaz. */
// Yönetim kurulu hesapları: Ayarlar (Listeler, Ekip, yedek) ve kalıcı silmeler yalnızca bunlarda.
// Listede olmayan her hesap komite üyesidir: kayıt ekler, düzenler; ayarlara ve kalıcı silmeye giremez.
// Buradaki uid'ler gizli değil; asıl kilit firebase/firestore.rules dosyasında.
window.TT_ADMINS = [
  'gWjvNr6FLIW0jeuH3YxCLx1q8cv2'   // hasan_baskan
];

window.TT_FIREBASE = {
  apiKey: 'AIzaSyC7QnOPaFm-XpsXpTPw9coSGTYtz4-lCaM',
  authDomain: 'topluluk-takip.firebaseapp.com',
  projectId: 'topluluk-takip',
  storageBucket: 'topluluk-takip.firebasestorage.app',
  messagingSenderId: '665169880',
  appId: '1:665169880:web:8641c16fe8f7b98ef2ccad'
};
