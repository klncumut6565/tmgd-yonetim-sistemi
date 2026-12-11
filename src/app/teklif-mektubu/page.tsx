"use client";

// =====================================================================
// TEKLİF MEKTUBU — Sidebar → "📝 Teklif Mektubu" (yalnızca admin +
// super_admin; menü ve sayfa aynı kontrolü yapar, veri tarafında RLS +
// is_admin() fonksiyon kontrolü — bkz. migration 084).
//
// İki yöntem:
//   1) Kayıtlı firma: listeden seçilen firmanın unvan / adres / telefon /
//      e-posta / yetkili bilgileri forma dolar (belge için düzenlenebilir;
//      firma kaydı DEĞİŞMEZ).
//   2) Yeni müşteri: Sayın, Firma Unvanı, Teklif Verilen Adres(ler),
//      Telefon, E-posta elle girilir.
// Fiyat varsayılanı Word şablonundaki satırdır; "Teklif fiyatını elle
// girmek istiyorum" işaretlenince süre/bedel alanları açılır.
// Önizle: numara AYRILMADAN, TASLAK filigranlı. Belge Oluştur: teklif
// kaydedilir, numara sunucuda otomatik üretilir, PDF indirilir.
// =====================================================================

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { useUser } from "@/hooks/useUser";
import { hataCevir } from "@/lib/hataCevir";
import DateInput from "@/components/DateInput";
import { hazirlayanKaseKodu } from "@/lib/kaseSecici";
import type { TeklifMektubuVerisi } from "@/lib/teklifMektubuPdf";

type Firma = {
  id: string;
  name: string;
  address: string | null;
  district: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  portal_contact_name: string | null;
  approver_name: string | null;
};

type TeklifKaydi = {
  id: string;
  teklif_no: string;
  firm_id: string | null;
  sayin: string | null;
  firma_unvani: string;
  adres: string | null;
  telefon: string | null;
  eposta: string | null;
  teklif_tarihi: string; // yyyy-aa-gg
  duzenleyen: string | null;
  hizmet_suresi: string | null;
  hizmet_bedeli: string | null;
  fiyat_elle: boolean;
  created_at: string;
};

// PDF modülüyle aynı varsayılanlar (modülü sayfa yüklenirken indirmemek için
// burada da tutulur).
const VARSAYILAN_SURE = "1 gün/ay";
const VARSAYILAN_BEDEL = "15000 TL / ay";
const VARSAYILAN_DUZENLEYEN = "YAKUP ATAŞ / TMGD Koordinatörü";

function bugunIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function isoTr(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}
function firmaAdresi(f: Firma): string {
  const adres = (f.address || "").trim();
  const ilIlce = [f.district, f.city].filter(Boolean).join("/");
  if (!ilIlce || adres.toLocaleLowerCase("tr").includes((f.city || "").toLocaleLowerCase("tr"))) return adres;
  return adres ? `${adres} ${ilIlce}` : ilIlce;
}
/** Kısa ad bu sözcüklerden birine gelince biter (unvanın ticari/hukuki kısmı). */
const UNVAN_DURAK = new Set([
  "VE", "SAN", "SANAYİ", "SANAYI", "TİC", "TIC", "TİCARET", "TICARET", "LTD", "LİMİTED", "LIMITED",
  "ŞTİ", "STI", "AŞ", "A.Ş", "A.Ş.", "ANONİM", "ANONIM", "ŞİRKETİ", "SIRKETI", "İTH", "İHR",
  "İTHALAT", "İHRACAT", "İNŞ", "İNŞAAT", "PAZ", "PAZARLAMA", "KOLL", "KOLLEKTİF",
]);
/** Unvanın sonundaki şirket türü sözcükleri; bunlardan sonrası şube/yer bilgisidir. */
const UNVAN_SON = new Set(["ŞİRKETİ", "SIRKETI", "ŞTİ", "ŞTİ.", "STI", "AŞ", "A.Ş", "A.Ş.", "A.S."]);

/**
 * Teklif_Mektubu_<kısa ad>[-<şube>].pdf
 * Örn. "4R ÇEVRE VE ENERJİ SANAYİ VE TİCARET ANONİM ŞİRKETİ LÜLEBURGAZ ŞUBESİ"
 *   → "Teklif_Mektubu_4R_ÇEVRE-LÜLEBURGAZ ŞUBESİ.pdf"
 */
function dosyaAdi(_no: string, firma: string): string {
  const sozcukler = firma
    .replace(/[\\/:*?"<>|]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const buyuk = (w: string) => w.toLocaleUpperCase("tr-TR");

  const kisa: string[] = [];
  for (const w of sozcukler) {
    const b = buyuk(w).replace(/[,;]$/, "");
    // "SAN." ve bitişik "SAN.VE" gibi kısaltmalar da durak sayılır
    if (UNVAN_DURAK.has(b) || UNVAN_DURAK.has(b.split(".")[0])) break;
    kisa.push(w.replace(/[,;]$/, ""));
    if (kisa.length === 3) break;
  }
  if (!kisa.length) kisa.push(...sozcukler.slice(0, 2));

  let sonTur = -1;
  sozcukler.forEach((w, i) => {
    if (UNVAN_SON.has(buyuk(w).replace(/[,;]$/, ""))) sonTur = i;
  });
  const sube = sonTur >= 0 ? sozcukler.slice(sonTur + 1).join(" ").replace(/^[-–,\s]+/, "").trim() : "";

  const ad = kisa.join("_") + (sube ? `-${sube}` : "");
  return `Teklif_Mektubu_${ad || "Firma"}.pdf`;
}

export default function TeklifMektubuPage() {
  const { loading: userLoading, isSuperAdmin, profile } = useUser();
  const isAdmin = profile?.role === "admin";
  const yetkili = isSuperAdmin || isAdmin;

  const [yontem, setYontem] = useState<"kayitli" | "yeni">("kayitli");
  const [firmalar, setFirmalar] = useState<Firma[]>([]);
  const [firmaArama, setFirmaArama] = useState("");
  const [seciliFirmaId, setSeciliFirmaId] = useState<string>("");

  const [sayin, setSayin] = useState("");
  const [firmaUnvani, setFirmaUnvani] = useState("");
  const [adres, setAdres] = useState("");
  const [telefon, setTelefon] = useState("");
  const [eposta, setEposta] = useState("");
  const [teklifTarihiIso, setTeklifTarihiIso] = useState(bugunIso());
  const [duzenleyen, setDuzenleyen] = useState(VARSAYILAN_DUZENLEYEN);

  const [fiyatElle, setFiyatElle] = useState(false);
  const [hizmetSuresi, setHizmetSuresi] = useState(VARSAYILAN_SURE);
  const [hizmetBedeli, setHizmetBedeli] = useState(VARSAYILAN_BEDEL);

  const [kaseEkle, setKaseEkle] = useState(false);
  const [imzaliKase, setImzaliKase] = useState(false);

  const [gecmis, setGecmis] = useState<TeklifKaydi[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mesaj, setMesaj] = useState("");

  // Formu düzenleyen kişinin adı → kaşe (YAKUP ATAŞ: TMGD Koordinatörü kaşesi,
  // diğerleri: kayıtlı TMGD kaşesi varsa o).
  const duzenleyenAdi = (duzenleyen.split("/")[0] || "").trim();
  const yakupMu = /YAKUP\s*ATA/i.test(duzenleyenAdi.toLocaleUpperCase("tr"));
  const kaseVar = yakupMu || !!hazirlayanKaseKodu(duzenleyenAdi);
  const imzaliVar =
    yakupMu || (!!hazirlayanKaseKodu(duzenleyenAdi, true) &&
      hazirlayanKaseKodu(duzenleyenAdi, true) !== hazirlayanKaseKodu(duzenleyenAdi, false));

  useEffect(() => {
    if (!yetkili) return;
    let iptal = false;
    (async () => {
      const [fRes, gRes] = await Promise.all([
        supabase
          .from("firms")
          .select("id, name, address, district, city, phone, email, portal_contact_name, approver_name")
          .order("name"),
        supabase
          .from("teklif_mektuplari")
          .select(
            "id, teklif_no, firm_id, sayin, firma_unvani, adres, telefon, eposta, teklif_tarihi, duzenleyen, hizmet_suresi, hizmet_bedeli, fiyat_elle, created_at"
          )
          .order("created_at", { ascending: false })
          .limit(50),
      ]);
      if (iptal) return;
      if (fRes.error) setError(hataCevir(fRes.error));
      else setFirmalar((fRes.data as Firma[]) || []);
      // Tablo henüz yoksa (migration 084 çalıştırılmadı) geçmiş boş kalır.
      if (!gRes.error) setGecmis((gRes.data as TeklifKaydi[]) || []);
    })();
    return () => {
      iptal = true;
    };
  }, [yetkili]);

  const filtreliFirmalar = useMemo(() => {
    const q = firmaArama.trim().toLocaleLowerCase("tr");
    if (!q) return firmalar;
    return firmalar.filter((f) => f.name.toLocaleLowerCase("tr").includes(q));
  }, [firmalar, firmaArama]);

  function firmaSec(id: string) {
    setSeciliFirmaId(id);
    const f = firmalar.find((x) => x.id === id);
    if (!f) return;
    setFirmaUnvani(f.name || "");
    setAdres(firmaAdresi(f));
    setTelefon(f.phone || "");
    setEposta(f.email || "");
    setSayin(f.portal_contact_name || f.approver_name || "");
  }

  function yontemDegistir(y: "kayitli" | "yeni") {
    setYontem(y);
    setSeciliFirmaId("");
    setFirmaArama("");
    setSayin("");
    setFirmaUnvani("");
    setAdres("");
    setTelefon("");
    setEposta("");
    setError("");
    setMesaj("");
  }

  function fiyatElleDegistir(v: boolean) {
    setFiyatElle(v);
    if (!v) {
      setHizmetSuresi(VARSAYILAN_SURE);
      setHizmetBedeli(VARSAYILAN_BEDEL);
    }
  }

  async function kaseGetir(ad: string, imzali: boolean) {
    const k = await import("@/lib/kaseler");
    return /YAKUP\s*ATA/i.test(ad.toLocaleUpperCase("tr")) ? k.kontrolEdenKasesi(imzali) : k.hazirlayanKasesi(ad, imzali);
  }

  async function pdfUret(veri: Omit<TeklifMektubuVerisi, "kase">, kaseli: boolean, imzali: boolean): Promise<Blob> {
    const ad = (veri.duzenleyen.split("/")[0] || "").trim();
    const [{ teklifMektubuPdfOlustur }, kase] = await Promise.all([
      import("@/lib/teklifMektubuPdf"),
      kaseli ? kaseGetir(ad, imzali) : Promise.resolve(undefined),
    ]);
    return teklifMektubuPdfOlustur({ ...veri, kase });
  }

  function dogrula(): boolean {
    if (yontem === "kayitli" && !seciliFirmaId) {
      setError("Listeden bir firma seçin.");
      return false;
    }
    if (!firmaUnvani.trim()) {
      setError("Firma Unvanı boş olamaz.");
      return false;
    }
    if (!teklifTarihiIso) {
      setError("Teklif tarihi girin.");
      return false;
    }
    if (fiyatElle && !hizmetBedeli.trim()) {
      setError("Hizmet bedelini girin.");
      return false;
    }
    return true;
  }

  function formVerisi(teklifNo: string): Omit<TeklifMektubuVerisi, "kase"> {
    return {
      teklifNo,
      teklifTarihi: isoTr(teklifTarihiIso),
      duzenleyen: duzenleyen.trim(),
      sayin: sayin.trim(),
      firmaUnvani: firmaUnvani.trim(),
      adres: adres.trim(),
      telefon: telefon.trim(),
      eposta: eposta.trim(),
      hizmetSuresi: (fiyatElle ? hizmetSuresi : VARSAYILAN_SURE).trim(),
      hizmetBedeli: (fiyatElle ? hizmetBedeli : VARSAYILAN_BEDEL).trim(),
    };
  }

  async function onizle() {
    setError("");
    setMesaj("");
    if (!dogrula()) return;
    const pencere = window.open("", "_blank");
    if (!pencere) {
      setError("Yeni sekme açılamadı — tarayıcının açılır pencere engelleyicisini kontrol et.");
      return;
    }
    pencere.document.write(
      `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Teklif Mektubu — hazırlanıyor…</title></head>` +
        `<body style="margin:0;font-family:system-ui,sans-serif;display:flex;align-items:center;` +
        `justify-content:center;height:100vh;color:#475569"><p>📄 Teklif mektubu hazırlanıyor, lütfen bekleyin…</p></body></html>`
    );
    pencere.document.close();
    setBusy(true);
    try {
      // Sıradaki numara gösterilir ama AYRILMAZ (belge TASLAK filigranlı).
      const yil = Number(teklifTarihiIso.slice(0, 4));
      const { data: siradaki } = await supabase.rpc("teklif_sonraki_no", { p_yil: yil });
      const blob = await pdfUret(
        { ...formVerisi((siradaki as string) || `SİAM-TKL-${yil}-____`), taslak: true },
        kaseEkle,
        imzaliKase
      );
      if (pencere.closed) return;
      const url = URL.createObjectURL(blob);
      pencere.document.title = "Teklif Mektubu (Önizleme)";
      pencere.document.body.innerHTML = `<iframe src="${url}" style="border:0;width:100%;height:100vh" title="Teklif Mektubu"></iframe>`;
      pencere.document.body.style.margin = "0";
    } catch (e) {
      if (!pencere.closed) pencere.close();
      setError(hataCevir(e as { message?: string }));
    } finally {
      setBusy(false);
    }
  }

  function indir(blob: Blob, ad: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = ad;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function belgeOlustur() {
    setError("");
    setMesaj("");
    if (!dogrula()) return;
    setBusy(true);
    try {
      const v = formVerisi("");
      const { data, error: rpcHata } = await supabase.rpc("teklif_mektubu_kaydet", {
        p_firm_id: yontem === "kayitli" ? seciliFirmaId : null,
        p_sayin: v.sayin || null,
        p_firma_unvani: v.firmaUnvani,
        p_adres: v.adres || null,
        p_telefon: v.telefon || null,
        p_eposta: v.eposta || null,
        p_teklif_tarihi: teklifTarihiIso,
        p_duzenleyen: v.duzenleyen || null,
        p_hizmet_suresi: v.hizmetSuresi,
        p_hizmet_bedeli: v.hizmetBedeli,
        p_fiyat_elle: fiyatElle,
      });
      if (rpcHata) throw rpcHata;
      const kayit = data as TeklifKaydi;
      const blob = await pdfUret({ ...v, teklifNo: kayit.teklif_no }, kaseEkle, imzaliKase);
      indir(blob, dosyaAdi(kayit.teklif_no, kayit.firma_unvani));
      setGecmis((g) => [kayit, ...g]);
      setMesaj(`✓ ${kayit.teklif_no} numaralı teklif kaydedildi ve PDF indirildi.`);
    } catch (e) {
      setError(hataCevir(e as { message?: string }));
    } finally {
      setBusy(false);
    }
  }

  async function yenidenIndir(k: TeklifKaydi) {
    setError("");
    setMesaj("");
    setBusy(true);
    try {
      const blob = await pdfUret(
        {
          teklifNo: k.teklif_no,
          teklifTarihi: isoTr(k.teklif_tarihi),
          duzenleyen: k.duzenleyen || VARSAYILAN_DUZENLEYEN,
          sayin: k.sayin || "",
          firmaUnvani: k.firma_unvani,
          adres: k.adres || "",
          telefon: k.telefon || "",
          eposta: k.eposta || "",
          hizmetSuresi: k.hizmet_suresi || VARSAYILAN_SURE,
          hizmetBedeli: k.hizmet_bedeli || VARSAYILAN_BEDEL,
        },
        kaseEkle,
        imzaliKase
      );
      indir(blob, dosyaAdi(k.teklif_no, k.firma_unvani));
    } catch (e) {
      setError(hataCevir(e as { message?: string }));
    } finally {
      setBusy(false);
    }
  }

  async function teklifSil(k: TeklifKaydi) {
    if (
      !window.confirm(
        `${k.teklif_no} numaralı teklif (${k.firma_unvani}) kalıcı olarak silinecek.\n\nBu işlem geri alınamaz. Devam edilsin mi?`
      )
    )
      return;
    setError("");
    setMesaj("");
    setBusy(true);
    try {
      const { error: e } = await supabase.rpc("teklif_mektubu_sil", { p_id: k.id });
      if (e) throw e;
      setGecmis((g) => g.filter((x) => x.id !== k.id));
      setMesaj(`${k.teklif_no} silindi.`);
    } catch (e) {
      setError(hataCevir(e as { message?: string }));
    } finally {
      setBusy(false);
    }
  }

  if (userLoading) return <div className="p-6 text-gray-500">Yükleniyor...</div>;
  if (!yetkili) {
    return (
      <div className="p-6">
        <div className="max-w-md p-4 rounded bg-amber-50 text-amber-800">Bu sayfa yalnızca yöneticiler içindir.</div>
      </div>
    );
  }

  const girdi = "w-full border rounded-lg px-3 py-2 text-sm";
  const kayitliVeSecimYok = yontem === "kayitli" && !seciliFirmaId;

  return (
    <div className="p-6 max-w-4xl">
      <h1 className="text-3xl font-bold mb-1">📝 Teklif Mektubu</h1>
      <p className="text-sm text-gray-500 mb-5">
        Tehlikeli Madde Güvenlik Danışmanlığı teklif mektubu (PDF). Teklif numarası belge oluşturulurken otomatik verilir.
      </p>

      {/* YÖNTEM */}
      <div className="flex gap-2 mb-4">
        {(
          [
            ["kayitli", "🏢 Kayıtlı Firma"],
            ["yeni", "➕ Yeni Müşteri"],
          ] as const
        ).map(([k, etiket]) => (
          <button
            key={k}
            onClick={() => yontemDegistir(k)}
            className={
              "px-4 py-2 rounded-lg text-sm border " +
              (yontem === k ? "bg-black text-white border-black" : "bg-white hover:bg-gray-50")
            }
          >
            {etiket}
          </button>
        ))}
      </div>

      {yontem === "kayitli" && (
        <div className="mb-4 border rounded-lg p-4 bg-gray-50">
          <label className="block text-sm font-medium text-gray-700 mb-1">Firma seç</label>
          <input
            value={firmaArama}
            onChange={(e) => setFirmaArama(e.target.value)}
            placeholder="Firma adıyla ara…"
            className={girdi + " mb-2 bg-white"}
          />
          <select
            value={seciliFirmaId}
            onChange={(e) => firmaSec(e.target.value)}
            className={girdi + " bg-white"}
            size={Math.min(8, Math.max(3, filtreliFirmalar.length))}
          >
            {filtreliFirmalar.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <p className="text-xs text-gray-500 mt-1.5">
            Seçilen firmanın bilgileri aşağıya dolar; belge için düzenleyebilirsiniz (firma kaydı değişmez).
          </p>
        </div>
      )}

      {/* FİRMA BİLGİLERİ */}
      <fieldset disabled={kayitliVeSecimYok} className={kayitliVeSecimYok ? "opacity-50" : ""}>
        <h2 className="text-sm font-semibold text-gray-700 mb-2">1. Teklif Verilen Firma Bilgileri</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 text-sm">
          <label className="block">
            <span className="block text-gray-600 mb-1">Sayın (Yetkili)</span>
            <input value={sayin} onChange={(e) => setSayin(e.target.value)} placeholder="ör. Serhat Bey" className={girdi} />
          </label>
          <label className="block">
            <span className="block text-gray-600 mb-1">
              Firma Unvanı <span className="text-red-600">*</span>
            </span>
            <input
              value={firmaUnvani}
              onChange={(e) => setFirmaUnvani(e.target.value)}
              className={girdi + (firmaUnvani.trim() ? "" : " border-red-300")}
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="block text-gray-600 mb-1">Teklif Verilen Adres(ler)</span>
            <textarea
              value={adres}
              onChange={(e) => setAdres(e.target.value)}
              rows={2}
              placeholder="Birden çok adres için her birini ayrı satıra yazın"
              className={girdi}
            />
          </label>
          <label className="block">
            <span className="block text-gray-600 mb-1">Telefon</span>
            <input value={telefon} onChange={(e) => setTelefon(e.target.value)} className={girdi} />
          </label>
          <label className="block">
            <span className="block text-gray-600 mb-1">E-posta</span>
            <input type="email" value={eposta} onChange={(e) => setEposta(e.target.value)} className={girdi} />
          </label>
        </div>

        <h2 className="text-sm font-semibold text-gray-700 mb-2">Teklif Bilgileri</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 text-sm">
          <div>
            <span className="block text-gray-600 mb-1">Teklif Tarihi</span>
            <DateInput value={teklifTarihiIso} onChange={setTeklifTarihiIso} />
          </div>
          <label className="block">
            <span className="block text-gray-600 mb-1">Formu Düzenleyen Kişi/Kişiler</span>
            <input value={duzenleyen} onChange={(e) => setDuzenleyen(e.target.value)} className={girdi} />
          </label>
        </div>

        {/* FİYAT */}
        <h2 className="text-sm font-semibold text-gray-700 mb-2">5. Hizmet Bedeli</h2>
        <label className="mb-2 flex items-start gap-2 text-sm border rounded-lg p-3 cursor-pointer hover:bg-gray-50">
          <input
            type="checkbox"
            checked={fiyatElle}
            onChange={(e) => fiyatElleDegistir(e.target.checked)}
            className="w-4 h-4 mt-0.5"
          />
          <span>
            <span className="text-gray-700 font-medium">Teklif fiyatını elle girmek istiyorum</span>
            <span className="block text-xs text-gray-500 mt-0.5">
              İşaretlenmezse şablondaki fiyat basılır: Tehlikeli Madde Güvenlik Danışmanlık Hizmeti — {VARSAYILAN_SURE} —{" "}
              {VARSAYILAN_BEDEL} (KDV hariç).
            </span>
          </span>
        </label>
        <div className={"grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4 ml-6 text-sm " + (fiyatElle ? "" : "opacity-50")}>
          <label className="block">
            <span className="block text-gray-600 mb-1">Hizmet Süresi</span>
            <input
              value={hizmetSuresi}
              onChange={(e) => setHizmetSuresi(e.target.value)}
              disabled={!fiyatElle}
              placeholder="ör. 1 gün/ay"
              className={girdi}
            />
          </label>
          <label className="block">
            <span className="block text-gray-600 mb-1">Hizmet Bedeli (KDV hariç)</span>
            <input
              value={hizmetBedeli}
              onChange={(e) => setHizmetBedeli(e.target.value)}
              disabled={!fiyatElle}
              placeholder="ör. 15000 TL / ay"
              className={girdi + (fiyatElle && !hizmetBedeli.trim() ? " border-red-300" : "")}
            />
          </label>
        </div>

        {/* KAŞE — Belge Oluştur'daki gibi */}
        <label className="mb-2 flex items-start gap-2 text-sm border rounded-lg p-3 cursor-pointer hover:bg-gray-50">
          <input type="checkbox" checked={kaseEkle} onChange={(e) => setKaseEkle(e.target.checked)} className="w-4 h-4 mt-0.5" />
          <span>
            <span className="text-gray-700 font-medium">Kaşe ve imzayı belgeye ekle</span>
            <span className="block text-xs text-gray-500 mt-0.5">
              İşaretlenirse 8. Onay bölümündeki &quot;SİAM TMGD-K İmza / Kaşe&quot; kutusuna formu düzenleyen kişinin kaşesi basılır.
            </span>
            {kaseEkle && (
              <span className={"block text-xs mt-1.5 " + (kaseVar ? "text-green-700" : "text-amber-700")}>
                {kaseVar
                  ? `✓ ${duzenleyenAdi} kaşesi`
                  : `⚠ ${duzenleyenAdi || "Formu düzenleyen"} için kayıtlı kaşe yok — kutu kaşesiz basılır`}
              </span>
            )}
          </span>
        </label>
        {kaseEkle && kaseVar && (
          <label className="mb-4 ml-6 flex items-start gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={imzaliKase}
              onChange={(e) => setImzaliKase(e.target.checked)}
              className="w-4 h-4 mt-0.5"
            />
            <span>
              <span className="text-gray-700">
                İmzalı kaşeyi kullan{!imzaliVar ? " (bu kişi için imzasız sürüm basılır)" : ""}
              </span>
              <span className="block text-xs text-amber-700 mt-0.5">
                Kaşeyle birlikte ıslak imza görüntüsü de basılır. İmzanın belge belge çoğaltılmasını istemiyorsan bu kutuyu işaretleme.
              </span>
            </span>
          </label>
        )}
      </fieldset>

      {error && <div className="mb-3 p-3 rounded bg-red-50 text-red-700 text-sm">{error}</div>}
      {mesaj && <div className="mb-3 p-3 rounded bg-green-50 text-green-700 text-sm">{mesaj}</div>}

      <div className="flex gap-2 mb-8">
        <button
          onClick={onizle}
          disabled={busy || kayitliVeSecimYok}
          className="px-4 py-2 rounded-lg text-sm border bg-white hover:bg-gray-50 disabled:opacity-50"
          title="Numara ayrılmaz; TASLAK filigranlı önizleme"
        >
          👁️ Önizle
        </button>
        <button
          onClick={belgeOlustur}
          disabled={busy || kayitliVeSecimYok}
          className="px-4 py-2 rounded-lg text-sm bg-black text-white hover:bg-gray-800 disabled:opacity-50"
        >
          📄 Belge Oluştur (PDF)
        </button>
        {busy && <span className="self-center text-sm text-gray-500">Hazırlanıyor…</span>}
      </div>

      {/* GEÇMİŞ */}
      <h2 className="text-lg font-semibold mb-2">Oluşturulan Teklifler</h2>
      {gecmis.length === 0 ? (
        <p className="text-sm text-gray-500">Henüz teklif oluşturulmadı.</p>
      ) : (
        <div className="overflow-x-auto border rounded-lg">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="p-2 text-left">Teklif No</th>
                <th className="p-2 text-left">Tarih</th>
                <th className="p-2 text-left">Firma</th>
                <th className="p-2 text-left">Bedel</th>
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {gecmis.map((k) => (
                <tr key={k.id} className="border-t">
                  <td className="p-2 font-mono text-xs">{k.teklif_no}</td>
                  <td className="p-2">{isoTr(k.teklif_tarihi)}</td>
                  <td className="p-2">
                    {k.firma_unvani}
                    {!k.firm_id && <span className="ml-1 text-xs text-blue-600">(yeni müşteri)</span>}
                  </td>
                  <td className="p-2">{k.hizmet_bedeli}</td>
                  <td className="p-2 text-right">
                    <button
                      onClick={() => yenidenIndir(k)}
                      disabled={busy}
                      className="px-2 py-1 rounded border text-xs hover:bg-gray-50 disabled:opacity-50"
                      title="Aynı numara ve bilgilerle yeniden indir (kaşe seçimi yukarıdaki kutuya göre)"
                    >
                      ⬇️ Yeniden İndir
                    </button>
                    <button
                      onClick={() => teklifSil(k)}
                      disabled={busy}
                      className="ml-2 px-2 py-1 rounded border border-red-300 text-red-600 text-xs hover:bg-red-50 disabled:opacity-50"
                      title="Teklifi kalıcı olarak sil"
                    >
                      🗑️ Sil
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
