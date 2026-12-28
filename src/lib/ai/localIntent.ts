// src/lib/ai/localIntent.ts
//
// YEREL NİYET SINIFLANDIRICI (Rasa'nın temel prensibinden uyarlandı)
//
// Rasa gibi konuşma çerçeveleri her mesajı bir dil modeline göndermez —
// önce kullanıcının niyetini kendi sınıflandırıcısıyla çözmeye çalışır,
// sadece belirsiz durumlarda daha ağır katmanlara gider.
//
// Bizde de aynı mantık: "görevler ekranını aç" gibi NET komutlar için
// LLM'e hiç gitmeye gerek yok. Bu:
//   - API kotası tükendiğinde bile çalışır (çevrimdışı dayanıklılık)
//   - Anında yanıt verir (ağ gecikmesi yok)
//   - Hiçbir maliyet doğurmaz
//   - Deterministiktir — aynı komut her zaman aynı sonucu verir
//
// TASARIM KURALI: Burada YALNIZCA çok net eşleşmeler yakalanır. En ufak
// bir belirsizlikte null döndürülür ve normal LLM akışına devam edilir.
// Yanlış bir tahmin, LLM'e gitmekten daha kötüdür.

import type { AssistantAction, FirmTabKey } from "./actions";

export type LocalIntentSonuc = {
  /** Beyaz listedeki bir eylem (firma bağlamı gerektirenler) */
  action?: AssistantAction;
  /** Doğrudan gidilecek global sayfa (firma bağlamı gerektirmez) */
  url?: string;
  /** Kullanıcıya gösterilecek kısa onay cümlesi */
  cevap: string;
};

/**
 * Sol menüdeki global sayfalar — firma seçili olmasa da açılabilir.
 * Sidebar.tsx'teki menü ile aynı tutulmalı.
 */
const GLOBAL_SAYFALAR: { anahtarlar: string[]; url: string; ad: string }[] = [
  { anahtarlar: ["gosterge paneli", "dashboard", "ana sayfa", "anasayfa"], url: "/dashboard", ad: "Gösterge Paneli" },
  { anahtarlar: ["firmalar", "firma listesi", "musteriler"], url: "/firms", ad: "Firmalar" },
  { anahtarlar: ["gorev", "gorevler", "is listesi"], url: "/tasks", ad: "Görevler" },
  // NOT: "Belge Oluştur" ve "Belgeler" global sayfaları menüden kaldırıldı
  // (firma bağlamı olmadan kullanışlı değillerdi). Bu istekler artık firma
  // içi sekmeye yönlendiriliyor — bkz. SEKME_ESLESMELERI.
  { anahtarlar: ["mevzuat", "yonetmelik", "genelge", "kanun", "teblig"], url: "/mevzuat", ad: "Mevzuat" },
  { anahtarlar: ["arac", "araclar", "tasit", "tasitlar"], url: "/vehicles", ad: "Araçlar" },
  { anahtarlar: ["surucu", "surucular", "sofor", "soforler"], url: "/drivers", ad: "Sürücüler" },
  { anahtarlar: ["personel", "personeller", "calisan", "calisanlar"], url: "/employees", ad: "Personeller" },
  { anahtarlar: ["ziyaret", "ziyaretler"], url: "/visits", ad: "Ziyaretler" },
  { anahtarlar: ["rapor", "raporlar"], url: "/reports", ad: "Raporlar" },
  { anahtarlar: ["adr bilgi motoru", "un sorgula", "tablo a"], url: "/adr", ad: "ADR Bilgi Motoru" },
  { anahtarlar: ["ayarlar", "ayar"], url: "/settings", ad: "Ayarlar" },
];

/** Türkçe karakterleri sadeleştirip küçük harfe çevirir (eşleştirme için). */
function normalize(metin: string): string {
  return metin
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .replace(/\s+/g, " ")
    .trim();
}

/** "bana", "lütfen" gibi dolgu kelimeleri ve ekran/pencere/sayfa gürültüsünü atar. */
function gurultuTemizle(metin: string): string {
  let s = metin;
  ["bana", "lutfen", "rica etsem", "hemen", "sen"].forEach((k) => {
    s = s.replace(new RegExp(`\\b${k}\\b`, "g"), " ");
  });
  return s.replace(/\s+/g, " ").trim();
}

/** Sekme adı eş anlamlıları — kullanıcı farklı kelimeler kullanabilir. */
const SEKME_ESLESMELERI: { anahtarlar: string[]; tab: FirmTabKey; ad: string }[] = [
  { anahtarlar: ["gorev", "gorevler", "is listesi"], tab: "tasks", ad: "Görevler" },
  { anahtarlar: ["belge takip", "belge takibi"], tab: "belge_takip", ad: "Belge Takip" },
  { anahtarlar: ["belge olustur", "belge olusturma", "yeni belge"], tab: "belge_olustur", ad: "Belge Oluştur" },
  { anahtarlar: ["belgeler", "dokuman", "dokumanlar"], tab: "documents", ad: "Belgeler" },
  { anahtarlar: ["arac", "araclar", "tasit", "tasitlar"], tab: "vehicles", ad: "Araçlar" },
  { anahtarlar: ["surucu", "surucular", "sofor", "soforler"], tab: "drivers", ad: "Sürücüler" },
  { anahtarlar: ["personel", "personeller", "calisan", "calisanlar"], tab: "employees", ad: "Personeller" },
  { anahtarlar: ["ziyaret", "ziyaretler"], tab: "visits", ad: "Ziyaretler" },
  { anahtarlar: ["tasima evraki", "tasima evragi", "adr transport", "sevkiyat evraki"], tab: "adr_transport", ad: "Taşıma Evrakı" },
  { anahtarlar: ["firma bilgileri", "firma bilgisi", "genel bilgiler"], tab: "genel", ad: "Firma Bilgileri" },
  { anahtarlar: ["denetim izi", "denetim kaydi", "audit"], tab: "denetim", ad: "Denetim İzi" },
  { anahtarlar: ["not", "notlar"], tab: "notlar", ad: "Notlar" },
];

/**
 * "aç/git/göster" gibi navigasyon fiilleri — TAM KELİME. Önek araması yapılmaz:
 * "acil", "açık", "geçen", "geciken" birer fiil değildir.
 */
const ACMA_FIILI =
  "(?:(?:ac|gec|git|goster|getir)(?:sene|sana|in|iniz)?|(?:ac|gec|gid|goster|getir)[ae]lim|" +
  "(?:ac[ai]r|gecer|gider|gosterir|getirir|(?:ac|gec|gid|goster|getir)[ae]bilir)\\s*mis[iu]n(?:iz)?|acilsin|gosterilsin)";

// Türkçe çekim ekleri (sadeleştirilmiş metin): -ler, -i, -ini, -sine, -na, -nin, -imiz...
const EK = "(?:['’]?(?:l[ae]r)?(?:[iu]m(?:[iu]z)?)?(?:s?[iu])?(?:[ny]?[iuae]|n[iu]n)?)";

// "ekran", "pencere", "sayfa", "sekme", "bolum" — hepsi aynı şeyi kasteder,
// eşleştirmede gürültü yaratmasın diye temizlenir.
const EKRAN_KELIMESI = `(?:ekran|pencere|sayfa|sekme|bolum|liste|menu)${EK}`;

/** Anlamı değiştirmeyen kelimeler. */
const DOLGU = "(?:bir|bu|su|simdi|hadi|haydi|tamam|artik|tekrar|tum|butun)";

const kelime = (desen: string) => new RegExp(`\\b${desen}\\b`, "g");

function acmaNiyetiVarMi(metin: string): boolean {
  return kelime(ACMA_FIILI).test(metin);
}

/**
 * Listeden, cümleyi TAMAMEN açıklayan kaydı bulur: anahtar + açma fiili + ekran
 * kelimesi + dolgu çıkarılınca geriye kelime kalıyorsa ("geçen ay...", "Yıldız
 * Kimya'nın...") istek süzgeç ya da başka bir firma içeriyordur → eşleşme yok, LLM çözer.
 */
function tamEslesme<T extends { anahtarlar: string[] }>(
  metin: string,
  liste: T[],
  izinli?: (kayit: T) => string | null
): T | undefined {
  return liste.find((kayit) =>
    kayit.anahtarlar.some((anahtar) => {
      const desen = kelime(anahtar + EK);
      if (!desen.test(metin)) return false;
      let kalan = metin.replace(desen, " ");
      for (const d of [ACMA_FIILI, EKRAN_KELIMESI, DOLGU, izinli?.(kayit)]) {
        if (d) kalan = kalan.replace(kelime(d), " ");
      }
      return !/[a-z0-9]/.test(kalan);
    })
  );
}

/** Soru kelimeleri: cümle komut değil, veri/bilgi sorusudur. */
const SORU_KELIMESI =
  /\b(kac|kactir|kaci|ne var|neler|nedir|nasil|neden|nicin|nerede|hangi|hangisi|kimler|kimdir|kim|ne kadar|kadar|durumu|listele|say)\b/;

/** "ABC firmasının...", "Yıldız Kimya'nın..." — açık olan değil, adı söylenen firma kastediliyor. */
const ADI_GECEN_FIRMA = /\b(?:firmasi|sirketi)[a-z]*|[a-z]['’]n?[iu]n\b/;

/** Metinden UN numaralarını çıkarır (4 haneli sayılar). */
function unNumaralariniCikar(metin: string): string[] {
  // ÖNCELİK: açıkça "UN 1203" / "un1203" biçiminde yazılmışsa yalnızca
  // onları al. Aksi halde miktar gibi başka 4 haneli sayılar (örn.
  // "3000 litre") yanlışlıkla UN numarası sanılıyordu.
  const acikUn = Array.from(metin.matchAll(/\bun\s*(\d{4})\b/gi)).map((m) => m[1]);
  if (acikUn.length > 0) return Array.from(new Set(acikUn)).slice(0, 10);

  // "UN" öneki yoksa: 4 haneli sayıları al ama BİRİM takip edenleri
  // (miktar) dışla — "3000 litre", "1500 kg" gibi.
  const adaylar: string[] = [];
  for (const m of metin.matchAll(/\b(\d{4})\b(\s*(litre|lt|kg|kilo|ton|adet|paket|varil|m3))?/gi)) {
    if (!m[2]) adaylar.push(m[1]); // birim yoksa UN adayı
  }
  return Array.from(new Set(adaylar)).slice(0, 10);
}

/** Metinden miktar bilgisini çıkarır (örn. "3000 litre" -> 3000). */
function miktarCikar(metin: string): number | null {
  const m = metin.match(/\b(\d{1,7})(?:[.,](\d{1,3}))?\s*(litre|lt|kg|kilo|ton|adet|paket|varil|m3)\b/i);
  if (!m) return null;
  const tam = m[1];
  const ondalik = m[2] ?? "";
  const sayi = Number(ondalik ? `${tam}.${ondalik}` : tam);
  return Number.isFinite(sayi) && sayi > 0 ? sayi : null;
}

/**
 * Kullanıcı mesajını yerel olarak sınıflandırmayı dener.
 * Net bir eşleşme yoksa null döner → normal LLM akışı devreye girer.
 *
 * @param mesaj Kullanıcının yazdığı/söylediği metin
 * @param firmaBagalamiVar Şu an bir firma sayfasında mıyız?
 */
export function yerelNiyetCoz(mesaj: string, firmaBagalamiVar: boolean): LocalIntentSonuc | null {
  const m = gurultuTemizle(normalize(mesaj));

  // Çok uzun mesajlar genelde soru/sohbettir, komut değil — LLM'e bırak
  if (m.length > 90) return null;

  // ---- 1) Karışık yükleme kontrolü -------------------------------------
  // "UN 1203 ile UN 1170 taşınabilir mi", "1203 1170 karışık yükleme"
  const unNumaralari = unNumaralariniCikar(m);
  const miktar = miktarCikar(m);

  // "taşıma evrakı" açıkça geçiyorsa bu bir BELGE isteğidir, karışık
  // yükleme sorgusu değil — "taşıma" kelimesindeki "taşı" kökü yüzünden
  // yanlışlıkla karışık yükleme sanılıyordu.
  const tasimaEvrakiIstegi = /tasima evrak|tasima evrag|sevkiyat evrak/.test(m);

  const karisikIfadeleri = ["karisik yukleme", "birlikte tasi", "beraber tasi", "ayni araca", "birlikte yukle"];
  const karisikNiyeti =
    !tasimaEvrakiIstegi &&
    (karisikIfadeleri.some((k) => m.includes(k)) ||
      (unNumaralari.length >= 2 && /(birlikte|beraber|olur mu|uygun mu|mumkun mu|tasinabilir)/.test(m)));

  if (karisikNiyeti && unNumaralari.length >= 2) {
    return {
      action: { type: "open_karisik_yukleme", un_numbers: unNumaralari },
      cevap: `Karışık yükleme kontrolünü UN ${unNumaralari.join(", ")} için açıyorum.`,
    };
  }

  // ---- 1b) Taşıma Evrakı isteği (UN + miktar) --------------------------
  // "Taşıma evrakı penceresine UN 1203 eklensin, miktar 3000 litre"
  if (tasimaEvrakiIstegi && firmaBagalamiVar && !SORU_KELIMESI.test(m) && !ADI_GECEN_FIRMA.test(m)) {
    const parcalar: string[] = ["Taşıma Evrakı ekranını açıyorum"];
    if (unNumaralari.length > 0) parcalar.push(`UN ${unNumaralari.join(", ")} envanterde aranacak`);
    if (miktar) parcalar.push(`miktar ${miktar} olarak dolduruldu`);
    return {
      action: {
        type: "open_firm_tab",
        tab: "adr_transport",
        ...(unNumaralari.length > 0 ? { un_numbers: unNumaralari } : {}),
        ...(miktar ? { quantity: miktar } : {}),
      },
      cevap: parcalar.join(", ") + ". Kontrol edip \"Kalem Ekle\"ye basman yeterli.",
    };
  }

  // ---- 1c) SORU ise komut değildir -------------------------------------
  // "kaç aktif TMGD var ve gösterge panelinde ne var?" gibi veri soruları
  // sayfa açma niyeti sayılmaz; araçlı LLM akışına gitmeli.
  const soruMu = SORU_KELIMESI.test(m) || /\?/.test(mesaj);
  if (soruMu) return null;

  // ---- 2) İsimle firma açma --------------------------------------------
  // "ABC firmasını aç", "XYZ Ltd firmasına git"
  const firmaEslesme = m.match(/(?:^|\s)(.+?)\s*(?:firmasin[ıi]|firmasina|firmasi|sirketini|sirketine)\s*(?:\w+\s*)?$/);
  if (firmaEslesme && acmaNiyetiVarMi(m)) {
    // Fiil kelimelerini isimden ayıkla
    let firmaAdi = firmaEslesme[1];
    [ACMA_FIILI, EKRAN_KELIMESI].forEach((d) => {
      firmaAdi = firmaAdi.replace(kelime(d), " ");
    });
    firmaAdi = firmaAdi.replace(/\s+/g, " ").trim();

    if (firmaAdi.length >= 2) {
      // Sekme de belirtilmiş olabilir: "ABC firmasının görevlerini aç"
      // Firma adının içindeki kelimeler ("Araç Kiralama", "Notya") sekme sayılmaz.
      const adDisi = m.replace(firmaEslesme[1], " ");
      const sekme = SEKME_ESLESMELERI.find((s) => s.anahtarlar.some((a) => kelime(a + EK).test(adDisi)));
      return {
        action: {
          type: "open_firm",
          firm_name: firmaAdi,
          ...(sekme ? { tab: sekme.tab } : {}),
          ...(unNumaralari.length > 0 ? { un_numbers: unNumaralari } : {}),
        },
        cevap: sekme
          ? `"${firmaAdi}" firmasının ${sekme.ad} ekranını açıyorum.`
          : `"${firmaAdi}" firmasını açıyorum.`,
      };
    }
  }

  // ---- 3) Mevcut firma içinde sekme geçişi ------------------------------
  // "görevler ekranını aç", "taşıma evrakına geç"
  if (firmaBagalamiVar && acmaNiyetiVarMi(m)) {
    // "firmanın görevleri" açık olan firmadır; Taşıma Evrakı'nda UN numarası da söylenebilir.
    const sekme = tamEslesme(m, SEKME_ESLESMELERI, (s) =>
      s.tab === "adr_transport" ? "(?:firmanin|un|(?:un)?\\d{4})" : "firmanin"
    );
    if (sekme) {
      return {
        action: {
          type: "open_firm_tab",
          tab: sekme.tab,
          ...(unNumaralari.length > 0 && sekme.tab === "adr_transport"
            ? { un_numbers: unNumaralari }
            : {}),
        },
        cevap:
          unNumaralari.length > 0 && sekme.tab === "adr_transport"
            ? `${sekme.ad} ekranını açıyorum, UN ${unNumaralari.join(", ")} envanterde aranacak. Miktarı sen girip "Kalem Ekle"ye basmalısın.`
            : `${sekme.ad} ekranını açıyorum.`,
      };
    }
  }

  // ---- 4) Görev ekleme ---------------------------------------------------
  // "şu görevi ekle: ziyaret raporu girilecek", "görev oluştur ..."
  const gorevEkleEslesme = m.match(
    /(?:^|\s)(?:su\s+)?gorev(?:i|ini)?\s*(?:ekle|olustur|yaz|tanimla)\s*:?\s*(.+)$/
  );
  if (gorevEkleEslesme) {
    const baslikHam = gorevEkleEslesme[1].trim();
    if (baslikHam.length >= 3) {
      // Orijinal metinden başlığı al (normalize edilmiş halden değil) —
      // Türkçe karakterler korunsun.
      const orijinal = mesaj.trim();
      const idx = orijinal.toLocaleLowerCase("tr-TR").search(/(?:ekle|oluştur|olustur|yaz|tanımla|tanimla)\s*:?\s*\S/);
      let baslik = baslikHam;
      if (idx !== -1) {
        const sonrasi = orijinal.slice(idx).replace(/^\S+\s*:?\s*/, "").trim();
        if (sonrasi.length >= 3) baslik = sonrasi;
      }
      // İlk harfi büyüt
      baslik = baslik.charAt(0).toLocaleUpperCase("tr-TR") + baslik.slice(1);
      return {
        action: { type: "prefill_task", title: baslik.slice(0, 200) },
        cevap: `Görevler sayfasını açıyorum, başlığı "${baslik}" olarak doldurdum. Firmayı seçip "Ekle" butonuna basman yeterli.`,
      };
    }
  }

  // ---- 5) Global sayfa açma (firma bağlamı GEREKTİRMEZ) -----------------
  // "görevler penceresini aç", "raporlara git" — sol menüdeki sayfalar.
  // Firma içi sekme eşleşmesi bulunamadıysa (ya da firma bağlamı yoksa)
  // buraya düşer.
  if (acmaNiyetiVarMi(m)) {
    const sayfa = tamEslesme(m, GLOBAL_SAYFALAR);
    if (sayfa) {
      return {
        url: sayfa.url,
        cevap: `${sayfa.ad} sayfasını açıyorum.`,
      };
    }
  }

  // Net bir eşleşme yok — LLM'e bırak
  return null;
}
