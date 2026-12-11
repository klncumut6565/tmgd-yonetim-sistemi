// =====================================================================
// TEKLİF MEKTUBU PDF — Sidebar → "Teklif Mektubu" (admin + super_admin)
// ---------------------------------------------------------------------
// Kaynak tasarım: TMGD_Teklif_Mektubu_2026 Word şablonu (4 sayfa).
//   Sayfa 1  : kapak — büyük SİAM logosu, teklif tarihi, altın şeritli
//              başlık, alt başlık, teklif bilgi tablosu.
//   Sayfa 2+ : üstte küçük logo + "Tehlikeli Madde Güvenlik Danışmanlığı
//              Teklif Mektubu", altta "SİAM TMGD-K | bölgeler" + Sayfa x / y.
//              Bölümler 1–8 akışla yerleşir; bölüm başlığı bir sonraki
//              içerikten ayrı sayfaya düşmez, tablolar satır sınırında
//              bölünür, hiçbir öğe üst/alt bilgiye taşmaz.
//
// Baskı / boyut: tüm metin vektör (Liberation Sans, Türkçe karakter);
// görseller teklifMektubuVarliklari.ts'te basılacakları ölçüde ~300 DPI
// olarak bir kez hazırlanmıştır ve yeniden örneklenmeden gömülür.
// =====================================================================

import type { jsPDF as JsPDFType } from "jspdf";
import { LIBERATION_SANS_REGULAR_B64, LIBERATION_SANS_BOLD_B64 } from "./pdfFonts";
import {
  TEKLIF_SIAM_LOGO,
  TEKLIF_SIAM_LOGO_EN_BOY,
  TEKLIF_REFERANSLAR,
  TEKLIF_REFERANSLAR_EN_BOY,
  TEKLIF_HARITA,
  TEKLIF_HARITA_EN_BOY,
} from "./teklifMektubuVarliklari";
import type { GomuluKase } from "./kaseler";

export type TeklifMektubuVerisi = {
  teklifNo: string;
  teklifTarihi: string; // gg.aa.yyyy
  duzenleyen: string; // ör. "YAKUP ATAŞ / TMGD Koordinatörü"
  sayin: string;
  firmaUnvani: string;
  adres: string;
  telefon: string;
  eposta: string;
  hizmetSuresi: string; // ör. "1 gün/ay"
  hizmetBedeli: string; // ör. "15000 TL / ay"
  /** Onay bölümündeki "SİAM TMGD-K İmza / Kaşe" kutusuna basılacak kaşe
   *  (Belge Oluştur'daki "Kaşe ve imzaları ekle" kutusu işaretliyse). */
  kase?: GomuluKase;
  /** true ise belgeye "TASLAK" filigranı basılır (önizleme, numara henüz
   *  ayrılmamışken). */
  taslak?: boolean;
};

export const TEKLIF_VARSAYILAN = {
  hizmetAdi: "Tehlikeli Madde Güvenlik Danışmanlık Hizmeti",
  hizmetSuresi: "1 gün/ay",
  hizmetBedeli: "15000 TL / ay",
  duzenleyen: "YAKUP ATAŞ / TMGD Koordinatörü",
};

const FONT = "LiberationSans";
// Sayfa ve kenar boşlukları (Word: üst 26,5 / alt 22,9 / yanlar 20 mm)
const W = 210;
const H = 297;
const SOL = 20;
const SAG = W - 20;
const GEN = SAG - SOL;
const UST = 27;
const ALT = H - 24; // içerik bu çizgiyi geçmez (alt bilgi 288 mm'de)

// Renkler (Word şablonundan)
const ALTIN: [number, number, number] = [201, 154, 42]; // C99A2A
const METIN: [number, number, number] = [58, 58, 58]; // 3A3A3A
const GRI: [number, number, number] = [122, 122, 122]; // 7A7A7A
const ETIKET_ZEMIN: [number, number, number] = [243, 241, 236]; // F3F1EC
const KENARLIK: [number, number, number] = [217, 212, 199]; // D9D4C7

const GOVDE_PT = 10.5;
const HARITA_ARKA_PLAN_GENISLIK = 170; // mm, sayfa ortasında
const HARITA_ARKA_PLAN_OPAKLIK = 0.15;
const SATIR = 5.0; // 10,5 pt gövde satır aralığı (mm)
const PT = 25.4 / 72;

type Parca = { t: string; kalin?: boolean };

/** Kalın/normal parçalardan oluşan metni genişliğe göre satırlara böler. */
function zenginBol(doc: JsPDFType, parcalar: Parca[], genislik: number, punto: number): Parca[][] {
  doc.setFontSize(punto);
  const birimler: Parca[] = [];
  // "\n" zorunlu satır sonu (ör. birden çok adres alt alta) — ayrı birim
  parcalar.forEach((p) =>
    p.t
      .split(/(\n)/)
      .forEach((par) =>
        par === "\n"
          ? birimler.push({ t: "\n" })
          : par.split(/([^\S\n]+)/).forEach((t) => t && birimler.push({ t, kalin: p.kalin }))
      )
  );
  const satirlar: Parca[][] = [];
  let satir: Parca[] = [];
  let w = 0;
  const olc = (p: Parca) => {
    doc.setFont(FONT, p.kalin ? "bold" : "normal");
    return doc.getTextWidth(p.t);
  };
  const bitir = () => {
    while (satir.length && !satir[satir.length - 1].t.trim()) satir.pop();
    satirlar.push(satir);
    satir = [];
    w = 0;
  };
  for (const b of birimler) {
    if (b.t === "\n") {
      bitir();
      continue;
    }
    const bosluk = !b.t.trim();
    if (bosluk && satir.length === 0) continue;
    const bw = olc(b);
    if (!bosluk && w + bw > genislik && satir.length > 0) bitir();
    if (!bosluk && bw > genislik) {
      // sığmayan tek kelime (ör. uzun e-posta): harf bazında böl
      doc.setFont(FONT, b.kalin ? "bold" : "normal");
      const pp: string[] = doc.splitTextToSize(b.t, genislik);
      pp.forEach((t, k) => {
        satir.push({ t, kalin: b.kalin });
        if (k < pp.length - 1) bitir();
        else w = olc({ t, kalin: b.kalin });
      });
      continue;
    }
    satir.push(b);
    w += bw;
  }
  if (satir.length || satirlar.length === 0) bitir();
  return satirlar;
}

function zenginCiz(doc: JsPDFType, satir: Parca[], x: number, y: number) {
  let kx = x;
  for (const p of satir) {
    doc.setFont(FONT, p.kalin ? "bold" : "normal");
    doc.text(p.t, kx, y);
    kx += doc.getTextWidth(p.t);
  }
}

export async function teklifMektubuPdfOlustur(veri: TeklifMektubuVerisi): Promise<Blob> {
  // Referanslar bölümünün düştüğü sayfa(lar)da arka plan haritası olmaz (logo
  // görseli haritayı kapatıp kötü görünüyordu). Harita içerikten ÖNCE çizildiği
  // için o sayfalar ancak belge bir kez dizildikten sonra bilinir: ilk geçişte
  // bulunur, gerekirse ikinci geçişte o sayfalar haritasız üretilir. Harita
  // dizilişi etkilemez, iki geçişte sayfalar aynıdır.
  const ilk = await teklifPdfUret(veri, new Set());
  if (ilk.referansSayfalari.size === 0) return ilk.blob;
  return (await teklifPdfUret(veri, ilk.referansSayfalari)).blob;
}

async function teklifPdfUret(
  veri: TeklifMektubuVerisi,
  haritasizSayfalar: Set<number>
): Promise<{ blob: Blob; referansSayfalari: Set<number> }> {
  const referansSayfalari = new Set<number>();
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ compress: true, orientation: "portrait", unit: "mm", format: "a4" }) as unknown as JsPDFType;
  doc.addFileToVFS("LiberationSans-Regular.ttf", LIBERATION_SANS_REGULAR_B64);
  doc.addFont("LiberationSans-Regular.ttf", FONT, "normal");
  doc.addFileToVFS("LiberationSans-Bold.ttf", LIBERATION_SANS_BOLD_B64);
  doc.addFont("LiberationSans-Bold.ttf", FONT, "bold");
  doc.setFont(FONT, "normal");
  doc.setTextColor(...METIN);

  // ------------------------------------------------------------------
  // Ortak tablo çizimi: iki kolonlu etiket/değer tablosu
  // ------------------------------------------------------------------
  const KV_ETIKET_G = 52;
  function kvSatirYuksekligi(etiket: string, deger: string): number {
    const e = zenginBol(doc, [{ t: etiket, kalin: true }], KV_ETIKET_G - 5, 9.5);
    const d = zenginBol(doc, [{ t: deger || " " }], GEN - KV_ETIKET_G - 5, 9.5);
    return Math.max(e.length, d.length) * 4.4 + 3.8;
  }
  function kvSatirCiz(etiket: string, deger: string, y: number, link = false): number {
    const h = kvSatirYuksekligi(etiket, deger);
    doc.setFillColor(...ETIKET_ZEMIN);
    doc.rect(SOL, y, KV_ETIKET_G, h, "F");
    doc.setDrawColor(...KENARLIK);
    doc.setLineWidth(0.25);
    doc.rect(SOL, y, GEN, h);
    doc.line(SOL + KV_ETIKET_G, y, SOL + KV_ETIKET_G, y + h);
    doc.setFontSize(9.5);
    doc.setTextColor(...METIN);
    zenginBol(doc, [{ t: etiket, kalin: true }], KV_ETIKET_G - 5, 9.5).forEach((s, k) =>
      zenginCiz(doc, s, SOL + 2.5, y + 5.2 + k * 4.4)
    );
    if (link) doc.setTextColor(17, 85, 204);
    zenginBol(doc, [{ t: deger || "" }], GEN - KV_ETIKET_G - 5, 9.5).forEach((s, k) =>
      zenginCiz(doc, s, SOL + KV_ETIKET_G + 2.5, y + 5.2 + k * 4.4)
    );
    doc.setTextColor(...METIN);
    return y + h;
  }

  // ------------------------------------------------------------------
  // SAYFA 1 — KAPAK
  // ------------------------------------------------------------------
  const kapakLogoG = 52;
  doc.addImage(TEKLIF_SIAM_LOGO, "PNG", SOL + 1, 38, kapakLogoG, kapakLogoG / TEKLIF_SIAM_LOGO_EN_BOY, "siamLogo", "FAST");

  doc.setFontSize(9.5);
  const tarihEtiket = "Teklif Tarihi: ";
  doc.setFont(FONT, "bold");
  const etG = doc.getTextWidth(tarihEtiket);
  doc.setFont(FONT, "normal");
  const tarG = doc.getTextWidth(veri.teklifTarihi);
  doc.setFont(FONT, "bold");
  doc.text(tarihEtiket, SAG - tarG - etG, 65);
  doc.setFont(FONT, "normal");
  doc.text(veri.teklifTarihi, SAG - tarG, 65);

  // Başlık: altın sol şerit + 3 satır
  doc.setFillColor(...ALTIN);
  doc.rect(SOL - 6, 103, 1.6, 44, "F");
  doc.setFontSize(30);
  doc.setFont(FONT, "bold");
  doc.setTextColor(...METIN);
  doc.text("TEHLİKELİ MADDE", SOL, 115.5);
  doc.text("GÜVENLİK DANIŞMANLIĞI", SOL, 129.8);
  doc.setTextColor(...ALTIN);
  doc.text("TEKLİF MEKTUBU", SOL, 144.2);
  doc.setFont(FONT, "normal");
  doc.setFontSize(10.5);
  doc.setTextColor(...GRI);
  doc.text("Tehlikeli Maddelerin Karayoluyla Taşınması Hakkında Yönetmelik ve ADR kapsamında", SOL, 160.8);
  doc.setTextColor(...METIN);

  let ky = 194;
  ky = kvSatirCiz("Teklif No", veri.teklifNo, ky);
  ky = kvSatirCiz("Formu Düzenleyen Kişi/Kişiler", veri.duzenleyen, ky);
  ky = kvSatirCiz("Yetkili TMGDK", "SİAM DANIŞMANLIK SANAYİ VE TİCARET LİMİTED ŞİRKETİ", ky);
  kvSatirCiz("TMGDK Yetki Belgesi No", "BKN.U-NET.TMGDK.59.192", ky);

  // ------------------------------------------------------------------
  // AKIŞ (sayfa 2+)
  // ------------------------------------------------------------------
  let y = UST;
  function yeniSayfa() {
    doc.addPage("a4", "portrait");
    y = UST;
    arkaPlanHaritasi();
  }
  /**
   * Bölge haritası: kapak hariç her sayfada, sayfa ortasında yarı saydam
   * arka plan. İçerikten önce çizilir (metnin altında kalır); aynı görsel
   * takma adıyla bir kez gömülür, sayfa başına dosya boyutu artmaz.
   */
  function arkaPlanHaritasi() {
    if (haritasizSayfalar.has(doc.getNumberOfPages())) return;
    const hg = HARITA_ARKA_PLAN_GENISLIK;
    const hh = hg / TEKLIF_HARITA_EN_BOY;
    doc.saveGraphicsState();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    doc.setGState(new (doc as any).GState({ opacity: HARITA_ARKA_PLAN_OPAKLIK }));
    doc.addImage(TEKLIF_HARITA, "PNG", (W - hg) / 2, (H - hh) / 2, hg, hh, "harita", "FAST");
    doc.restoreGraphicsState();
  }
  yeniSayfa();
  /** h mm yer yoksa yeni sayfaya geç. */
  function yer(h: number) {
    if (y + h > ALT) yeniSayfa();
  }

  function baslik(metin: string) {
    // Başlık + en az ~3 satırlık içerik aynı sayfada kalsın
    yer(9 + 16);
    if (y > UST) y += 4;
    doc.setFontSize(15);
    doc.setFont(FONT, "bold");
    doc.setTextColor(...ALTIN);
    doc.text(metin, SOL, y + 5.5);
    doc.setDrawColor(...ALTIN);
    doc.setLineWidth(0.3);
    doc.line(SOL, y + 7.8, SAG, y + 7.8);
    doc.setTextColor(...METIN);
    y += 12.5;
  }

  function paragraf(parcalar: Parca[], girinti = 0, sonra = 2.5) {
    const satirlar = zenginBol(doc, parcalar, GEN - girinti, GOVDE_PT);
    doc.setFontSize(GOVDE_PT);
    // Paragraf sayfa sonunda bölünmez: sığmıyorsa bütünüyle sonraki sayfaya
    // geçer (tek sayfadan uzun paragraf olursa satır satır devam eder).
    yer(Math.min(satirlar.length * SATIR, ALT - UST));
    satirlar.forEach((s) => {
      yer(SATIR);
      zenginCiz(doc, s, SOL + girinti, y + 3.7);
      y += SATIR;
    });
    y += sonra;
  }

  /** Numaralı (altın numara) ya da madde işaretli (altın nokta) liste öğesi. */
  function listeOgesi(isaret: string, parcalar: Parca[]) {
    const girinti = 7;
    const satirlar = zenginBol(doc, parcalar, GEN - girinti, GOVDE_PT);
    doc.setFontSize(GOVDE_PT);
    // Liste maddesi sayfa sonunda bölünmez (ör. 6. bölüm 5. madde): sığmıyorsa
    // numarasıyla birlikte bütünüyle sonraki sayfaya geçer.
    yer(satirlar.length * SATIR);
    satirlar.forEach((s, k) => {
      yer(SATIR);
      if (k === 0) {
        doc.setFont(FONT, "bold");
        doc.setTextColor(...ALTIN);
        if (isaret === "•") {
          doc.setFillColor(...ALTIN);
          doc.circle(SOL + 2.2, y + 2.5, 0.75, "F");
        } else {
          doc.text(isaret, SOL + 1, y + 3.7);
        }
        doc.setTextColor(...METIN);
      }
      zenginCiz(doc, s, SOL + girinti, y + 3.7);
      y += SATIR;
    });
    y += 1.4;
  }

  // 1. Teklif Verilen Firma Bilgileri
  baslik("1. Teklif Verilen Firma Bilgileri");
  const firmaSatirlari: [string, string, boolean?][] = [
    ["Sayın", veri.sayin],
    ["Firma Unvanı", veri.firmaUnvani],
    ["Teklif Verilen Adres(ler)", veri.adres],
    ["Telefon", veri.telefon],
    ["E-posta", veri.eposta, true],
  ];
  for (const [e, d, link] of firmaSatirlari) {
    const h = kvSatirYuksekligi(e, d);
    yer(h);
    y = kvSatirCiz(e, d, y, !!link && !!d);
  }
  y += 3;

  // 2. Giriş
  baslik("2. Giriş");
  paragraf([
    {
      t:
        "İşbu teklif mektubu, firmanızın tehlikeli maddelerin karayoluyla taşınması, yüklenmesi, doldurulması, " +
        "boşaltılması ve ambalajlanması faaliyetlerinin; Tehlikeli Maddelerin Karayoluyla Taşınması Hakkında " +
        "Yönetmelik, ADR (Tehlikeli Malların Karayolu ile Uluslararası Taşımacılığına İlişkin Avrupa Anlaşması) " +
        "ve ilgili mevzuata uygun yürütülmesini sağlamak amacıyla Tehlikeli Madde Güvenlik Danışmanlığı (TMGD) " +
        "hizmeti verilmesine ilişkin olarak hazırlanmıştır.",
    },
  ]);
  paragraf([
    {
      t:
        "Teklif, 18.06.2022 tarihli ve 31870 sayılı Resmî Gazete'de yayımlanan Tehlikeli Madde Güvenlik " +
        "Danışmanlığı Hizmetleri Hakkında Yönetmelik kapsamında düzenlenmiştir.",
    },
  ]);

  // 3. Hizmet Kapsamı
  baslik("3. Hizmet Kapsamı");
  paragraf([{ t: "SİAM tarafından verilecek TMGD hizmeti kapsamında aşağıdaki çalışmalar yürütülecektir:" }]);
  const kapsam: [string, string][] = [
    ["Yıllık Faaliyet Raporu:", "Firmanın tehlikeli madde faaliyetleri için yıllık faaliyet raporunun hazırlanması."],
    [
      "Aylık Çalışma Ziyareti:",
      "Tehlikeli Madde Faaliyet Belgesi (TMFB) sahibi işletmeye ataması yapılan TMGD'nin işletmeye ayda en az bir " +
        "defa çalışma ziyaretinde bulunması; ziyaretlere ilişkin bilginin e-Devlet üzerinden 15 (on beş) gün içinde " +
        "taraflarca onaylanarak Bakanlığa bildirilmesi zorunludur.",
    ],
    ["Saha Kontrolleri:", "Tehlikeli madde taşımacılığı ve ambalajlamasına ilişkin saha kontrollerinin yapılması."],
    ["Eğitim Planlaması:", "Çalışanlara yönelik ADR ve güvenlik eğitimlerinin planlanması."],
    [
      "Taşıt Doküman ve Teçhizat Talimatları:",
      "Tehlikeli maddenin sınıfına göre taşıtta bulunması gereken doküman ve emniyet teçhizatının bulundurulmasına " +
        "yönelik talimatların oluşturulması.",
    ],
    [
      "Yazılı Doküman Hazırlığı:",
      "TMFB'sinde yer alan faaliyet konusu/konuları ile ilgili Yönetmelik kapsamında belirlenmiş yükümlülüklere ait " +
        "iş ve işlemlere ilişkin yazılı prosedür, plan, talimat, süreç, kontrol formu ve benzeri dokümanların hazırlanması.",
    ],
    ["Uygunluk Kontrolleri:", "Tehlikeli madde uyarı levhaları, dokümantasyon ve sınıflandırma kontrollerinin sağlanması."],
    ["Mevzuat Takibi:", "Yıl boyunca mevzuat değişikliklerinin takibi ve firmanızın düzenli olarak bilgilendirilmesi."],
  ];
  kapsam.forEach(([b, t], i) => listeOgesi(`${i + 1}.`, [{ t: b, kalin: true }, { t: " " + t }]));
  y += 1.5;

  // 4. TMGD Görev ve Yükümlülükleri
  baslik("4. TMGD Görev ve Yükümlülükleri");
  paragraf([
    {
      t:
        "TMGD'nin görev ve yükümlülükleri, başta ADR Bölüm 1.8.3 olmak üzere Tehlikeli Maddelerin Karayoluyla " +
        "Taşınması Hakkında Yönetmelik kapsamında düzenlenmiştir (TMGD hizmeti alınması durumunda geçerlidir). " +
        "Buna göre TMGD:",
    },
  ]);
  [
    "İşletmenin tehlikeli maddelerin karayoluyla taşınmasına ilişkin faaliyetlerini ADR ve ilgili mevzuata uygun yürütmesini sağlar.",
    "Tehlikeli maddelerin taşınması, yüklenmesi, doldurulması, boşaltılması ve paketlenmesi faaliyetlerinde mevzuata uygun prosedürlerin uygulanmasını takip eder.",
    "İşletmede kullanılan taşıma ekipmanlarının, ambalajların, tankların ve araçların ilgili mevzuata uygunluğunu kontrol eder.",
    "Tehlikeli madde faaliyetlerinde görev alan personele yönelik ADR 1.3 eğitimlerini planlar, verilmesini sağlar ve kayıtlarını takip eder.",
    "İşletme yönetimine tehlikeli madde taşımacılığı ile ilgili mevzuat değişiklikleri hakkında bilgi verir.",
    "Tehlikeli madde faaliyetlerinin denetimini yapar; tespit edilen uygunsuzluklar için düzeltici ve önleyici faaliyet önerilerinde bulunur.",
    "Yıllık faaliyet raporunu hazırlar ve mevzuatta belirtilen süre boyunca muhafaza edilmesini sağlar.",
    "Gerekli kayıt ve dokümantasyonun eksiksiz tutulmasını sağlar.",
    "ADR 1.10 kapsamındaki işletmeler için tehlikeli madde güvenlik planının hazırlanmasını ve güncelliğini takip eder.",
    "İşletmenin Bakanlık denetimlerine hazırlıklı olmasını sağlar; gerekli bilgi ve belgelerin düzenli tutulmasını takip eder.",
    "TMFB kapsamındaki faaliyetlerin belgeye uygun yürütülmesini izler.",
    "Görevi sırasında tespit ettiği mevzuata aykırı durumları işletme yetkililerine yazılı olarak bildirir ve alınan tedbirleri takip eder.",
  ].forEach((t) => listeOgesi("•", [{ t }]));
  y += 1.5;

  // 5. Hizmet Bedeli
  baslik("5. Hizmet Bedeli");
  {
    const kol = [GEN * 0.5, GEN * 0.17, GEN * 0.33];
    const basliklar = ["Teklif Verilen Hizmet", "Hizmet Süresi", "Hizmet Bedeli (KDV hariç)"];
    const degerler = [TEKLIF_VARSAYILAN.hizmetAdi, veri.hizmetSuresi, veri.hizmetBedeli];
    const satirH = (metinler: string[], kalin: boolean) =>
      Math.max(...metinler.map((m, i) => zenginBol(doc, [{ t: m, kalin }], kol[i] - 5, 9.5).length)) * 4.4 + 3.8;
    const h1 = satirH(basliklar, true);
    const h2 = satirH(degerler, false);
    yer(h1 + h2);
    const ciz = (metinler: string[], h: number, baslikMi: boolean) => {
      let x = SOL;
      if (baslikMi) {
        doc.setFillColor(...ALTIN);
        doc.rect(SOL, y, GEN, h, "F");
      }
      doc.setDrawColor(...(baslikMi ? ALTIN : KENARLIK));
      doc.setLineWidth(0.25);
      doc.rect(SOL, y, GEN, h);
      metinler.forEach((m, i) => {
        if (i > 0) doc.line(x, y, x, y + h);
        doc.setTextColor(...(baslikMi ? ([255, 255, 255] as [number, number, number]) : METIN));
        const satirlar = zenginBol(doc, [{ t: m, kalin: baslikMi }], kol[i] - 5, 9.5);
        satirlar.forEach((s, k) => {
          // 1. kolon sola, diğerleri ortaya hizalı (Word'deki gibi)
          doc.setFont(FONT, baslikMi ? "bold" : "normal");
          const sw = doc.getTextWidth(s.map((p) => p.t).join(""));
          const sx = i === 0 ? x + 2.5 : x + (kol[i] - sw) / 2;
          zenginCiz(doc, s, sx, y + 5.2 + k * 4.4);
        });
        x += kol[i];
      });
      doc.setTextColor(...METIN);
      y += h;
    };
    ciz(basliklar, h1, true);
    ciz(degerler, h2, false);
    y += 4;
  }

  // 6. Teklif Koşulları
  baslik("6. Teklif Koşulları");
  [
    "Teklif, 18.06.2022 tarihli ve 31870 sayılı Resmî Gazete'de yayımlanan Tehlikeli Madde Güvenlik Danışmanlığı Hizmetleri Hakkında Yönetmelik kapsamında hazırlanmıştır.",
    "Görevlendirilecek Tehlikeli Madde Güvenlik Danışmanı (TMGD) için tüm özlük hakları SİAM'a aittir.",
    "Hizmet bedeline KDV eklenecektir.",
    "Gönderilen TMGD, SİAM'ın iç denetim uygulaması gereği SİAM kadrosunda yer alan denetim ekibince denetlenecektir.",
    "Fatura, hizmet verilen ayın son günü kesilecek; ödeme, 10 iş günü içinde faturada belirtilen banka hesabına yapılacaktır.",
    "Teklifin geçerlilik süresi: teklif tarihinden itibaren 30 gün.",
  ].forEach((t, i) => listeOgesi(`${i + 1}.`, [{ t }]));
  y += 1.5;

  // 7. Referanslarımız
  baslik("7. Referanslarımız");
  referansSayfalari.add(doc.getNumberOfPages());
  paragraf([
    {
      t:
        "PepsiCo · DyStar · Elkon · Trinox Metal · Saruhan Kimya · 4R Çevre & Enerji · Optimed Hastaneleri · Shell · " +
        "Demkim · Ariteks · Dynamo · Deniz Group · Mubea Aviation · Balkan Atık Yönetimi · Örkum Tekstil · Mertül " +
        "Tekstil · Kutes Metal · Titan Traçim · Ekoves Atık Yönetimi · Aerosel Parfümeri · Final Cosmetics · Kumaş " +
        "Tekstil · Bayraktarlar · Çorlu Deri OSB · Fon Boya · Önmetal",
    },
  ]);
  {
    const rg = GEN - 4;
    const rh = rg / TEKLIF_REFERANSLAR_EN_BOY;
    yer(rh + 2);
    doc.addImage(TEKLIF_REFERANSLAR, "JPEG", SOL + 2, y, rg, rh, "referanslar", "FAST");
    referansSayfalari.add(doc.getNumberOfPages());
    y += rh + 4;
  }

  // 8. Onay
  baslik("8. Onay");
  paragraf([{ t: "İşbu teklifin kabulü halinde, imzalı nüshanın SİAM'a iletilmesi rica olunur." }]);
  {
    const kolG = GEN / 2;
    const ustH = 7.5;
    const bilgiH = 12;
    const imzaH = 34;
    const firmaSatir = zenginBol(doc, [{ t: "Firma Unvanı: " + veri.firmaUnvani }], kolG - 5, 9.5);
    const bilgiHGercek = Math.max(bilgiH, (firmaSatir.length + 1) * 4.4 + 3.4);
    yer(ustH + bilgiHGercek + imzaH);
    // başlık satırı
    doc.setFillColor(...ETIKET_ZEMIN);
    doc.rect(SOL, y, GEN, ustH, "F");
    doc.setDrawColor(...KENARLIK);
    doc.setLineWidth(0.25);
    const toplamH = ustH + bilgiHGercek + imzaH;
    doc.rect(SOL, y, GEN, toplamH);
    doc.line(SOL + kolG, y, SOL + kolG, y + toplamH);
    doc.line(SOL, y + ustH, SAG, y + ustH);
    doc.line(SOL, y + ustH + bilgiHGercek, SAG, y + ustH + bilgiHGercek);
    doc.setFontSize(9.5);
    doc.setFont(FONT, "bold");
    doc.text("SİAM TMGD-K", SOL + 2.5, y + 5);
    doc.text("Teklifi Kabul Eden Firma", SOL + kolG + 2.5, y + 5);
    const by = y + ustH;
    const adSoyad = (veri.duzenleyen.split("/")[0] || "").trim();
    doc.setFont(FONT, "normal");
    doc.text("Ad Soyad: " + adSoyad, SOL + 2.5, by + 5);
    doc.text("Tarih: " + veri.teklifTarihi, SOL + 2.5, by + 9.4);
    firmaSatir.forEach((s, k) => zenginCiz(doc, s, SOL + kolG + 2.5, by + 5 + k * 4.4));
    doc.setFont(FONT, "normal");
    doc.text("Tarih: " + veri.teklifTarihi, SOL + kolG + 2.5, by + 5 + firmaSatir.length * 4.4);
    const iy = by + bilgiHGercek;
    doc.setTextColor(...GRI);
    doc.text("İmza / Kaşe", SOL + 2.5, iy + 5);
    doc.text("İmza / Kaşe", SOL + kolG + 2.5, iy + 5);
    doc.setTextColor(...METIN);
    if (veri.kase) {
      // Kaşe gerçek ölçüsünde (varsa hedefGenislikMm), kutuya sığacak şekilde
      const k = veri.kase;
      const kullanG = kolG - 8;
      const kullanY = imzaH - 9;
      let kg = k.hedefGenislikMm ? Math.min(k.hedefGenislikMm, kullanG) : kullanG * 0.8;
      let kh = kg / (k.enBoyOrani || 1);
      if (kh > kullanY) {
        kh = kullanY;
        kg = kh * (k.enBoyOrani || 1);
      }
      try {
        doc.addImage(k.data, k.fmt, SOL + (kolG - kg) / 2, iy + 7 + (kullanY - kh) / 2, kg, kh, undefined, "FAST");
      } catch {
        /* kaşe eklenemezse belge yine üretilsin */
      }
    }
    y += toplamH + 4;
  }

  // ------------------------------------------------------------------
  // Üst / alt bilgi (kapak hariç) ve TASLAK filigranı
  // ------------------------------------------------------------------
  const toplam = doc.getNumberOfPages();
  for (let s = 1; s <= toplam; s++) {
    doc.setPage(s);
    if (s > 1) {
      const lg = 27;
      doc.addImage(TEKLIF_SIAM_LOGO, "PNG", SOL, 10, lg, lg / TEKLIF_SIAM_LOGO_EN_BOY, "siamLogo", "FAST");
      doc.setFontSize(8);
      doc.setFont(FONT, "normal");
      doc.setTextColor(...GRI);
      doc.text("Tehlikeli Madde Güvenlik Danışmanlığı Teklif Mektubu", SAG, 17.5, { align: "right" });
      doc.setDrawColor(...KENARLIK);
      doc.setLineWidth(0.2);
      doc.line(SOL, H - 13.5, SAG, H - 13.5);
      doc.setFont(FONT, "bold");
      doc.text("SİAM TMGD-K", SOL, H - 9);
      const sw = doc.getTextWidth("SİAM TMGD-K");
      doc.setFont(FONT, "normal");
      doc.text("  |  Kırklareli · Edirne · Tekirdağ · İstanbul · Kocaeli", SOL + sw, H - 9);
      doc.text(`Sayfa ${s} / ${toplam}`, SAG, H - 9, { align: "right" });
    }
    if (veri.taslak) {
      doc.saveGraphicsState();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      doc.setGState(new (doc as any).GState({ opacity: 0.08 }));
      doc.setFontSize(90);
      doc.setFont(FONT, "bold");
      doc.setTextColor(120, 120, 120);
      doc.text("TASLAK", W / 2, H / 2 + 20, { align: "center", angle: 35 });
      doc.restoreGraphicsState();
    }
  }
  doc.setTextColor(0, 0, 0);
  return { blob: doc.output("blob"), referansSayfalari };
}
