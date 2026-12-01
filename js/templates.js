// Etkinlik şablonları. [alt görev, etkinlikten kaç gün ÖNCE] (negatif = etkinlikten sonra)
// Yeni şablon eklemek için aşağıya bir satır eklemen yeter.
const TEMPLATES = {
  bos: { name: 'Boş etkinlik', items: [] },
  workshop: { name: 'Workshop / Seminer', items: [
    ['Konuşmacıyı kesinleştir', 30], ['Mekân / salon ayarla', 28], ['Afiş ve duyuru metnini hazırla', 21],
    ['Kayıt formunu aç', 21], ['Sosyal medya duyurusu', 14], ['Hatırlatma paylaşımı', 3],
    ['Ekipman ve ikram kontrolü', 2], ['Geri bildirim formu gönder', -1]
  ] },
  buyuk: { name: 'Büyük etkinlik (zirve vb.)', items: [
    ['Bütçe taslağı çıkar', 60], ['Sponsor listesi ve ilk görüşmeler', 55], ['Konuşmacı davetleri', 50],
    ['Mekân rezervasyonu', 45], ['Program akışını netleştir', 35], ['Afiş / tanıtım materyalleri', 30],
    ['Kayıt sistemini aç', 28], ['Sosyal medya takvimi', 21], ['Gönüllü / görevli dağılımı', 14],
    ['Hatırlatma ve son duyuru', 3], ['Ekipman, ikram, yaka kartı kontrolü', 2],
    ['Sponsorlara teşekkür', -3], ['Geri bildirim ve raporlama', -7]
  ] }
};
