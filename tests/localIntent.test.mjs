// Yerel niyet çözücü testleri (API çağrısı yok).
// Çalıştırma (Node 22.6+): node --experimental-strip-types --test tests/localIntent.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { yerelNiyetCoz } from "../src/lib/ai/localIntent.ts";

/** Kısa sonuç: "/tasks" | "sekme:tasks" | "firma:abc" | "firma:abc:tasks" | eylem türü | null */
function coz(mesaj, firmada) {
  const s = yerelNiyetCoz(mesaj, firmada);
  if (!s) return null;
  if (s.url) return s.url;
  const a = s.action;
  if (a.type === "open_firm_tab") return `sekme:${a.tab}`;
  if (a.type === "open_firm") return `firma:${a.firm_name}${a.tab ? `:${a.tab}` : ""}`;
  return a.type;
}

function tablo(ad, firmada, satirlar) {
  for (const [mesaj, beklenen] of satirlar) {
    test(`${ad}: ${mesaj}`, () => assert.equal(coz(mesaj, firmada), beklenen));
  }
}

tablo("yapay zekâya bırakılır (genel)", false, [
  ["acil görevler neler", null],
  ["açık görevleri anlat", null],
  ["geçen ay ziyaret edilmeyen firmaları göster", null],
  ["süresi geçen araç belgeleri", null],
  ["geciken görevleri getir", null],
  ["ABC firmasının sürücülerini aç", null],
  ["Aylin'in ziyaretlerini getir", null],
  ["UN 1203 bilgisini getir", null],
  ["firma takvimini aç", null],
]);

tablo("yapay zekâya bırakılır (firma sayfasında)", true, [
  ["Yıldız Kimya'nın notlarını aç", null],
  ["Yıldız Kimya'nın görevlerini aç", null],
  ["ABC firmasının taşıma evrakını aç", null],
  ["Yıldız Kimya'nın taşıma evrakını aç", null],
  ["taşıma evrakı nasıl doldurulur", null],
  ["araç muayene uyarılarını göster", null],
  ["geçerlilik süresi dolan sürücüler", null],
  ["araç evrakını aç", null],
]);

tablo("net komut (genel)", false, [
  ["görevler sayfasını aç", "/tasks"],
  ["Görevler ekranına geç", "/tasks"],
  ["görevler penceresini açar mısın", "/tasks"],
  ["lütfen bana araçları göster", "/vehicles"],
  ["raporlara git", "/reports"],
  ["raporlara gidelim", "/reports"],
  ["gösterge panelini aç", "/dashboard"],
  ["ana sayfaya git", "/dashboard"],
  ["ADR bilgi motorunu aç", "/adr"],
  ["firmaları aç.", "/firms"],
  ["firma listesini getir", "/firms"],
  ["mevzuat sayfasına git", "/mevzuat"],
  ["şoförleri göster", "/drivers"],
  ["çalışanlar sayfasını açabilir misin", "/employees"],
  ["AYARLARI AÇ", "/settings"],
  ["ABC firmasını aç", "firma:abc"],
  ["Acar Kimya firmasını aç", "firma:acar kimya"],
  ["Notya Kimya firmasına git", "firma:notya kimya"],
  ["Araç Kiralama firmasını aç", "firma:arac kiralama"],
  ["görev ekle: açık evraklar toplanacak", "prefill_task"],
  ["UN 1203 ile UN 1170 birlikte taşınabilir mi", "open_karisik_yukleme"],
]);

tablo("net komut (firma sayfasında)", true, [
  ["görevler ekranını aç", "sekme:tasks"],
  ["firmanın ziyaretlerini göster", "sekme:visits"],
  ["bu firmanın notlarını aç", "sekme:notlar"],
  ["belge takibini aç", "sekme:belge_takip"],
  ["belge oluştur ekranını aç", "sekme:belge_olustur"],
  ["firma bilgilerini göster", "sekme:genel"],
  ["denetim izine geç", "sekme:denetim"],
  ["taşıma evrakına geç", "sekme:adr_transport"],
  ["adr transport ekranını aç UN 1203", "sekme:adr_transport"],
  ["Taşıma evrakı penceresine UN 1203 eklensin, miktar 3000 litre", "sekme:adr_transport"],
  ["raporlar sayfasını aç", "/reports"],
]);
