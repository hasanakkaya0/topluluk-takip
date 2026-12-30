// Veri şekli ve varsayılanlar. Veri tarayıcıda saklanmaz: buluttan gelir (js/sync*.js), çevrimdışı
// önbelleği Firestore tutar. Store.load() boş veri verir; Store.save(data) senkronun kancasıdır.
// Arayüz yalnızca Store.load() / Store.save(data) / Store.normalize(d) / Store.defaultConfig() çağırır.
//
// Veri şekli:
//   people[]    {id, name, title, role (chair|board|member), committeeId (hangi komitede), color (adının
//                yazdığı kutuların rengi; boşsa addan üretilir),
//                uid (bağlı Firebase hesabı), mail (hatırlatma postasının adresi; girişle ilgisi yok)}
//   tasks[]     {id, title, assignees[] (sorumlular), due, status, eventId, phase, note, blockedBy[] (beklenen görevlerin id'leri),
//                srcId (şablondan açıldıysa kaynağı olan sponsor/konuşmacı kaydı)}
//   events[]    {id, title, date, endDate (çok günlü etkinlikte bitiş), tentative (tarih kesin değilse),
//                program[{id, time, endTime (boş bırakılabilir), title, speakerId, note}] gün akışı,
//                type, status, note, links[{id,title,url}], archived (arşivdeyse true),
//                attendance (katılımcı sayısı), closeGood / closeBad / closeNext (kapanış notları)}
//   sponsors[]  Sponsor = şirket. Etkinliğe ait DEĞİLDİR; dönem boyunca yaşar, etkinliklere bağlanır.
//               {id, company, statusId, ownerId, contact, contactInfo, lastDate, nextDate, note, offer,
//                typeId / areaId / contribIds[] → DÖNEM sponsorluğu (boşsa dönem sponsoru değil),
//                amount → yalnızca etkinliğe BAĞLI OLMAYAN katkı. Etkinliklerin tutarı deals içindedir;
//                         toplam = amount + deals toplamı, hiçbir tutar iki kez sayılmaz,
//                deals[{id, eventId, typeId, amount, areaId, contribIds[]}] → ETKİNLİK bazlı sponsorluklar,
//                weOwe[{id,text,done}] bizim taahhütlerimiz, theyOwe[{id,text,done}] onların taahhütleri}
//   speakers[]  {id, eventId, name, title (ünvan), company, topic, sponsorId (şirket; sponsor olmak zorunda değil),
//                statusId, ownerId, contactInfo, slot, order (kaçıncı oturum), needs, materials, nextDate, note}
//   expenses[]  {id, eventId, title, qty (adet), unit (birim fiyat, KDV hariç), vat (KDV yüzdesi), date,
//                payer ('a:<hesap>' ya da 'p:<kişi>'), invoice (faturalı mı),
//                claimFrom (hangi hesaptan geri istenecek, 'a:<hesap>'), claimState ('' | 'istendi' | 'alindi'), note}
//   incomes[]   {id, eventId, title, amount, account (hesap id), state ('gelecek' | 'geldi'), date, note,
//                dealId (yalnız sponsorluk geliri: kimliği 'deal-<bağ>', tutarı sponsorluktan gelir)}
//   meetings[]  {id, title, typeId, date, time (SS:DD, isteğe bağlı), eventId, presentIds[], agenda[{id,text}], notes, decisions[{id,text}]}  (aksiyonlar: tasks[].meetingId)
//   config      içeriden özelleştirilen listeler (Ayarlar > Listeler). Durum listelerinde kind: open | won | lost
const Store = (() => {
  const KEY = 'topluluk-takip-v1';   // eski yerel kayıt anahtarı; artık yazılmıyor
  const L = (id, name, kind) => (kind ? { id, name, kind } : { id, name });
  const defaultConfig = () => ({
    // Paranın durduğu hesaplar. Topluluk ile vakıf/Teknokent hesabı ayrı tutulur; aralarındaki
    // aktarım iç transferdir, gelir-gider sayılmaz.
    accounts: [L('topluluk', 'Topluluk hesabı'), L('teknokent', 'Teknokent / vakıf hesabı')],
    // Komiteler: kimin nerede çalıştığını gösterir, yetki vermez. Yetkiler rollerden gelir.
    committees: [L('baskanlik', 'Başkanlık'), L('finans', 'Finans'), L('sponsorluk', 'Sponsorluk'),
      L('kariyer', 'Kariyer ve kurumsal ilişkiler'), L('akademik', 'Akademik / eğitim'),
      L('tasarim', 'Tasarım'), L('medya', 'Sosyal medya'), L('organizasyon', 'Organizasyon')],
    meetingTypes: [L('haftalik', 'Haftalık toplantı'), L('yk', 'YK toplantısı'), L('diger', 'Diğer')],
    eventTypes: [L('buyuk', 'Büyük etkinlik'), L('workshop', 'Workshop'), L('seminer', 'Seminer / Panel'), L('sosyal', 'Sosyal etkinlik')],
    eventStatuses: [L('planlama', 'Planlama', 'open'), L('hazirlik', 'Hazırlık', 'open'), L('tanitim', 'Tanıtım', 'open'),
      L('gerceklesti', 'Gerçekleşti', 'won'), L('iptal', 'İptal', 'lost')],
    phases: [L('hazirlik', 'Hazırlık'), L('tanitim', 'Tanıtım'), L('gun', 'Etkinlik günü'), L('sonrasi', 'Sonrası')],
    // Paketler tanıtım dosyalarındaki yapıya uyar: dört ana paket + Datathon'un tek ana sponsoru
    // + ayni destek (ayni katkı tek başına paket haklarını vermez, dosyalarda böyle yazıyor).
    sponsorTypes: [L('bronz', 'Bronz'), L('gumus', 'Gümüş'), L('altin', 'Altın'), L('platin', 'Platin'),
      L('anasponsor', 'Ana sponsor'), L('ayni', 'Ayni destek / aktivasyon')],
    sponsorAreas: [L('paket', 'Paket (genel görünürlük)'), L('fuaye', 'Fuaye standı'), L('ikram', 'İkram ve ürün'),
      L('baski', 'Baskı ve materyal'), L('cekilis', 'Hediye / çekiliş'), L('odul', 'Ödül havuzu'),
      L('butce', 'Organizasyon bütçesi'), L('konusmaci', 'Konuşmacı')],
    sponsorContribs: [L('para', 'Para'), L('urun', 'Ürün'), L('hizmet', 'Hizmet'), L('cekilis', 'Çekiliş ürünü'),
      L('vaka', 'Vaka ve veri seti'), L('juri', 'Jüri'), L('odul', 'Ödül')],
    sponsorStatuses: [L('aday', 'Aday', 'open'), L('gorusme', 'Ön görüşme', 'open'),
      L('paket', 'Paket netleştiriliyor', 'open'), L('teklif', 'Teklif gitti', 'open'),
      L('anlasti', 'Anlaşıldı', 'won'), L('rapor', 'Tamamlandı (rapor gitti)', 'won'),
      L('red', 'Reddetti', 'lost')],
    speakerStatuses: [L('aday', 'Aday', 'open'), L('davet', 'Davet edildi', 'open'), L('onay', 'Onayladı', 'won'),
      L('red', 'Reddetti', 'lost'), L('yanit', 'Yanıt yok', 'lost')],
    // Sponsor taahhüt şablonu: tanıtım dosyalarındaki haklar ve sorumluluklar.
    // Paket başına ayrı değil; sponsora doldurduktan sonra gereksizleri silersin.
    pledgeWe: [L('pw1', 'Duyuru görsellerinde logo'), L('pw2', 'Etkinlik alanında logo görünürlüğü'),
      L('pw3', 'Sosyal medyada sponsor paylaşımı'), L('pw4', 'Açılışta teşekkür'),
      L('pw5', 'Fuaye standı / masa'), L('pw6', 'Kariyer veya staj duyurusu'),
      L('pw7', 'Programda özel sponsor oturumu'), L('pw8', 'Talent Book erişimi'),
      L('pw9', 'Etkinlik sonrası görünürlük raporu')],
    pledgeThey: [L('pt1', 'Sözleşmeyi imzala'), L('pt2', 'Ödemeyi yap'), L('pt3', 'Logo ve tanıtım metnini gönder'),
      L('pt4', 'Stant materyallerini gönder'), L('pt5', 'Vaka ve veri setini paylaş'),
      L('pt6', 'Jüri ekibini bildir'), L('pt7', 'Ödül havuzunu aktar')],
    // Sponsor anlaşınca / konuşmacı onaylayınca açılması önerilen görevler (şablon)
    sponsorTasks: [L('st1', 'Logo ve tanıtım metnini iste'), L('st2', 'Sözleşme / protokolü imzala'),
      L('st3', 'Ödemeyi takip et'), L('st4', 'Duyuru görsellerine logoyu ekle'), L('st5', 'Sosyal medya duyurusunu yap'),
      L('st6', 'Fuaye stant yerini ayarla'), L('st7', 'Kariyer / staj duyurusunu paylaş'),
      L('st8', 'Etkinlik sonrası görünürlük raporunu gönder'), L('st9', 'Teşekkür mesajı gönder')],
    speakerTasks: [L('kt1', 'Biyografi ve fotoğraf iste'), L('kt2', 'Oturum saatini ve konusunu netleştir'), L('kt3', 'Ulaşım / konaklama ihtiyacını sor'), L('kt4', 'Sunum dosyasını iste'), L('kt5', 'Teşekkür mesajı gönder')]
  });
  // Eksik alanları tamamlar: eski veri ya da yedek dosyası hatasız açılır.
  // Eski kayıtları yeni şekle taşır: sponsor bir etkinliğe aitken, etkinliğe bağlanan şirkete dönüştü.
  const rid = () => 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const migrate = out => {
    out.sponsors.forEach(sp => {
      if (!Array.isArray(sp.deals)) sp.deals = [];
      if (sp.eventId) {
        sp.deals.push({ id: rid(), eventId: sp.eventId, typeId: sp.typeId || '', amount: sp.amount || 0,
          areaId: sp.areaId || '', contribIds: sp.contribIds || [] });
        if (sp.scope !== 'season') { sp.typeId = ''; sp.amount = 0; sp.areaId = ''; sp.contribIds = []; }
        delete sp.eventId;
      }
      (sp.eventIds || []).forEach(id => {   // eski "dönem sponsoru" bağları
        if (!sp.deals.some(x => x.eventId === id)) sp.deals.push({ id: rid(), eventId: id, typeId: '', amount: 0, areaId: '', contribIds: [] });
      });
      delete sp.eventIds; delete sp.scope;
    });
    // Bağımlılık tek görevken bir listeye dönüştü: bir iş birden fazla işi bekleyebilir.
    // Sorumlu da öyle: bir işi birkaç kişi birlikte yapabiliyor.
    (out.tasks || []).forEach(t => {
      if (!Array.isArray(t.blockedBy)) t.blockedBy = t.blockedBy ? [t.blockedBy] : [];
      if (!Array.isArray(t.assignees)) t.assignees = t.assignee ? [t.assignee] : [];
      delete t.assignee;
    });
    return out;
  };
  const normalize = d => {
    const out = Object.assign({ people: [], tasks: [], events: [], sponsors: [], speakers: [], meetings: [], expenses: [], incomes: [] }, d && typeof d === 'object' ? d : {});
    migrate(out);
    const def = defaultConfig(), saved = out.config && typeof out.config === 'object' ? out.config : {};
    out.config = {};
    for (const k in def) out.config[k] = Array.isArray(saved[k]) ? saved[k] : def[k];
    return out;
  };
  return {
    KEY, defaultConfig, normalize,
    load() { return normalize(null); },
    save(data) { /* senkron bu işlevi sarar ve buluta yazar */ }
  };
})();
