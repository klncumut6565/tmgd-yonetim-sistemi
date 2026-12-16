"use client";

// BELGE OLUŞTUR — ortak bileşen
//  - Firma seçilir (ya da fixedFirmId ile sabitlenir) → firmanın faaliyet
//    konularına göre SADECE ilgili P/T/K/L/SA belgeleri listelenir
//    (kaynak: src/lib/belgeKatalogu.ts)
//  - Birden fazla belge seçilebilir, ek not girilebilir
//  - "Belgeyi Oluştur": her seçim için logolu A4 PDF indirir ve
//    firmanın Belge Takip listesinde ilgili maddeyi tamamlandı işaretler
//
// fixedFirmId verilirse (firma detay sayfasındaki "Belge Oluştur" sekmesi
// gibi) firma seçici tamamen gizlenir — kullanıcı yalnızca o firmaya ait
// belge oluşturabilir, başka bir sayfaya/menüye yönlendirilmez.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase/client";
import { useUser } from "@/hooks/useUser";
import { hataCevir } from "@/lib/hataCevir";
import {
  ACTIVITY_LABELS,
  CATALOG,
  CATEGORY_LABELS,
  CatalogCategory,
  CatalogItem,
  catalogForActivities,
  type ActivityKey,
} from "@/lib/belgeKatalogu";
import type { BelgeSablonu } from "@/lib/belgeSablonlari";
import { logoyuKucult } from "@/lib/pdfGorsel";
import { TMFB_KAPSAMDISI, atananFirmaIdleri, kapsamdisiTumunuGorur } from "@/lib/firmaGorunurluk";
import { hazirlayanKaseKodu } from "@/lib/kaseSecici";
import DateInput from "@/components/DateInput";
import {
  SIAM_LOGO_B64,
  SIAM_LOGO_EN_BOY,
  SIAM_QR_B64,
} from "@/lib/kapakVarliklari";
import type { jsPDF as JsPDFType } from "jspdf";

import { depoDosyasiGetir, firmaLogoAdresi } from "@/lib/depoOnbellek";
type Firm = {
  id: string;
  name: string;
  activities: string[] | null;
  contract_start: string | null;
  logo_url: string | null;
  /** Belge alt tablosundaki ONAYLAYAN kutusuna yazılacak tesis sorumlusu.
   *  Firma bazlı hatırlanır (migration 024). */
  approver_name: string | null;
};

const CATEGORY_ORDER: CatalogCategory[] = ["P", "T", "K", "L", "SA"];

type Props = {
  fixedFirmId?: string;   // verilirse firma seçici gizlenir, yalnızca bu firma için belge oluşturulur
  initialFirmId?: string; // verilirse firma seçici görünür ama başlangıçta bu firma seçili gelir
  compact?: boolean;      // true ise başlık (h1) gizlenir — üst sayfa kendi başlığını gösteriyorsa kullan
};

/**
 * Dosya adı için firma adını kısaltır.
 *
 * Firma unvanları ("... SANAYİ VE TİCARET LİMİTED ŞİRKETİ" gibi) dosya
 * adlarını gereksiz uzatıyordu. Burada unvan ekleri atılır; kalan asıl
 * addan en fazla ilk 3 sözcük kullanılır.
 *
 *   "DEMKİM TEKSTİL VE KİMYA SAN. TİC. LTD. ŞTİ." -> "DEMKIM_TEKSTIL_VE"
 *   "AEROSEL FARMÜMERİ SAN. VE TİC. A.Ş."         -> "AEROSEL_FARMUMERI"
 */
function dosyaAdiIcinFirma(ad: string): string {
  // Unvan eki sayılan sözcükler. Ad bunlardan İLKİNDE kesilir; böylece
  // "... SAN. VE TİC. LTD. ŞTİ." kuyruğunun tamamı tek seferde düşer.
  const unvanEkleri = new Set([
    "SAN", "SANAYI", "SANAYİ",
    "TIC", "TİC", "TICARET", "TİCARET",
    "LTD", "LIMITED", "LİMİTED",
    "STI", "ŞTI", "ŞTİ", "SIRKETI", "ŞIRKETI", "ŞİRKETİ",
    "AS", "A.Ş", "AŞ", "ANONIM", "ANONİM",
    "KOLL", "KOM", "İTH", "ITH", "IHR", "İHR",
    "PAZ", "PAZARLAMA", "NAK", "NAKLIYAT", "NAKLİYAT",
  ]);
  const sadeleştir = (k: string) =>
    k.replace(/[.,]/g, "").toLocaleUpperCase("tr");

  const kelimeler = ad.trim().split(/\s+/).filter(Boolean);
  let kesim = kelimeler.length;
  for (let i = 0; i < kelimeler.length; i++) {
    if (unvanEkleri.has(sadeleştir(kelimeler[i]))) {
      kesim = i;
      break;
    }
  }
  // Unvan eki en başta çıkarsa (beklenmedik ad) tüm adı kullan.
  let asil = kesim > 0 ? kelimeler.slice(0, kesim) : kelimeler;
  asil = asil.slice(0, 3);
  // Kırpma sonrası sonda bağlaç kalabiliyor ("DEMKİM TEKSTİL VE"); atılır.
  while (asil.length > 1 && sadeleştir(asil[asil.length - 1]) === "VE") {
    asil = asil.slice(0, -1);
  }

  const temiz = asil
    .join("_")
    .replace(/[^\w\sğüşıöçĞÜŞİÖÇ-]/g, "")
    .replace(/\s+/g, "_");
  return temiz || "Firma";
}

export default function BelgeOlusturForm({ fixedFirmId, initialFirmId, compact = false }: Props) {
  const { canWrite } = useUser();

  const [firms, setFirms] = useState<Firm[]>([]);
  const [firmId, setFirmId] = useState(fixedFirmId || initialFirmId || "");
  const [selected, setSelected] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [onaylayanAdi, setOnaylayanAdi] = useState("");
  const [onaylayanSiliniyor, setOnaylayanSiliniyor] = useState(false);
  // KAŞE / İMZA — işaretlenirse kodda gömülü kaşeler belgeye basılır.
  // Kaşe görselleri src/lib/kaseler.ts içinde saklanır; elle yükleme yok.
  const [kaseEkle, setKaseEkle] = useState(false);
  // Kaşenin ıslak imzalı hali kullanılsın mı. Yalnızca imzalı sürümü kayıtlı
  // olan TMGD'ler için anlamlıdır; varsayılan KAPALI, çünkü imzalı kaşe
  // kişinin imzasını da her belgeye kopyalar.
  const [imzaliKase, setImzaliKase] = useState(false);
  // YAYIN / REVİZYON TARİHİ — işaretlenirse başlık tablosundaki tarihler
  // kullanıcının girdiği değerlerle basılır. Boş bırakılan alan varsayılana
  // döner (yayın: şablondaki sabit tarih, revizyon: belge oluşturma günü).
  const [tarihElle, setTarihElle] = useState(false);
  const [yayinTarihiIso, setYayinTarihiIso] = useState("");
  const [revizyonTarihiIso, setRevizyonTarihiIso] = useState("");
  const [hazirlayanAdi, setHazirlayanAdi] = useState("");
  // Atanmış TMGD'nin kayıtlı bir kaşesi var mı — kutuda bilgilendirme için.
  const hazirlayanKaseVar = !!hazirlayanKaseKodu(hazirlayanAdi);
  // İmzalı sürüm ayrı bir görsel olarak kayıtlıysa seçenek gösterilir.
  const imzaliKaseVar =
    hazirlayanKaseKodu(hazirlayanAdi, true) !== hazirlayanKaseKodu(hazirlayanAdi);
  const [hazirlayanDurum, setHazirlayanDurum] = useState<"yok" | "bulundu" | "yükleniyor">("yok");
  const [kapakUretiliyor, setKapakUretiliyor] = useState(false);
  const [kapakMesaj, setKapakMesaj] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [tempLogoFile, setTempLogoFile] = useState<File | null>(null);
  const [tempLogoPreview, setTempLogoPreview] = useState<string | null>(null);
  const [useTempLogo, setUseTempLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (async () => {
      // fixedFirmId varsa yalnızca o tek firmayı çek (firma seçici zaten yok);
      // yoksa aktif firmaların tamamını çekip seçiciye doldur.
      let query = supabase
        .from("firms")
        .select("id, name, activities, contract_start, logo_url, approver_name, status");

      query = fixedFirmId
        ? query.eq("id", fixedFirmId)
        : query.in("status", ["active", TMFB_KAPSAMDISI]).order("name");

      let { data, error } = await query;

      if (error && /does not exist/i.test(error.message || "")) {
        let retryQuery = supabase.from("firms").select("id, name, logo_url");
        retryQuery = fixedFirmId
          ? retryQuery.eq("id", fixedFirmId)
          : retryQuery.eq("status", "active").order("name");
        const retry = await retryQuery;
        data = (retry.data || []).map((f) => ({
          ...f,
          activities: [],
          contract_start: null,
          approver_name: null,
        })) as typeof data;
        error = retry.error;
        if (!retry.error) {
          setError(
            "Faaliyet konuları görünmüyor — veritabanı güncellemesi (migration 010) henüz çalıştırılmamış."
          );
        }
      } else if (error) {
        setError("Firmalar yüklenemedi: " + hataCevir(error));
      }
      // TMFB Kapsamdışı firmalar yalnızca atanmış kullanıcının seçicisinde görünür
      const tumGelen = (data as (Firm & { status?: string })[]) || [];
      let atanan = new Set<string>();
      let superAdmin = false;
      if (tumGelen.some((f) => f.status === TMFB_KAPSAMDISI)) {
        const uid = (await supabase.auth.getUser()).data.user?.id;
        atanan = await atananFirmaIdleri(uid);
        if (uid) {
          const { data: p } = await supabase.from("profiles").select("role").eq("id", uid).single();
          superAdmin = kapsamdisiTumunuGorur((p as { role?: string } | null)?.role);
        }
      }
      const gelenFirmalar: Firm[] = tumGelen.filter(
        (f) => f.status !== TMFB_KAPSAMDISI || superAdmin || atanan.has(f.id)
      );
      setFirms(gelenFirmalar);
      if (fixedFirmId) setFirmId(fixedFirmId);

      // Açılışta seçili bir firma varsa (tek firma modu ya da bağlantıyla
      // gelinen firma) onun kayıtlı onaylayan ismini alana yerleştir.
      const acilistakiId = fixedFirmId || initialFirmId;
      if (acilistakiId) {
        const f = gelenFirmalar.find((x) => x.id === acilistakiId);
        if (f?.approver_name) setOnaylayanAdi(f.approver_name);
      }
    })();
  }, [fixedFirmId]);

  const firm = useMemo(
    () => firms.find((f) => f.id === firmId) || null,
    [firms, firmId]
  );

  // Seçili firmaya atanmış TMGD'nin adını güvenli bir RPC ile getir
  // (public.get_firm_tmgd_name — yalnızca çağıranın erişimi olan firmalar
  // için isim döner, user_firms/profiles tablolarının RLS'ini genişletmeye
  // gerek kalmadan). Atama, Yönetim → Firma Atamaları'ndan yapılır.
  useEffect(() => {
    if (!firm) {
      setHazirlayanAdi("");
      setHazirlayanDurum("yok");
      return;
    }
    setHazirlayanDurum("yükleniyor");
    (async () => {
      const { data, error } = await supabase.rpc("get_firm_tmgd_name", {
        p_firm_id: firm.id,
      });
      if (error) {
        setHazirlayanAdi("");
        setHazirlayanDurum("yok");
        return;
      }
      setHazirlayanAdi((data as string) || "");
      setHazirlayanDurum(data ? "bulundu" : "yok");
    })();
  }, [firm]);

  // Firma faaliyetlerine göre filtrelenmiş katalog, kategoriye göre gruplu
  const grouped = useMemo(() => {
    if (!firm) return [];
    let items = catalogForActivities(firm.activities || []);
    
    // YFR (Yıllık Faaliyet Raporu) için dinamik yıllar ekle
    const hasYFR = items.some((i) => i.code === "YFR");
    if (hasYFR) {
      // YFR'yi katalogdan çıkar, sonra yıllar için ayrı item'ler ekle
      items = items.filter((i) => i.code !== "YFR");
      
      const now = new Date();
      const currentYear = now.getFullYear();
      const sonRaporYili = currentYear - 1;
      
      let startYear = sonRaporYili;
      if (firm.contract_start) {
        const cs = new Date(firm.contract_start);
        const sozlesmeYili = cs.getFullYear();
        const mayisOncesi = cs.getMonth() < 4; // 0-indeksli: Mayıs = 4
        
        if (sozlesmeYili <= sonRaporYili) {
          startYear = mayisOncesi ? sozlesmeYili : sozlesmeYili + 1;
        } else {
          startYear = mayisOncesi ? sonRaporYili : currentYear;
        }
      }
      
      // Yıllar için YFR item'leri oluştur
      const yfrItems: typeof items = [];
      for (let y = startYear; y <= sonRaporYili; y++) {
        yfrItems.push({
          code: `YFR_${y}`,
          name: `Yıllık Faaliyet Raporu ${y}`,
          category: "L",
          activities: [],
        });
      }
      items = items.concat(yfrItems);
    }
    
    return CATEGORY_ORDER.map((cat) => ({
      cat,
      label: CATEGORY_LABELS[cat],
      items: items.filter((i) => i.category === cat),
    })).filter((g) => g.items.length > 0);
  }, [firm]);

  /**
   * "İçindekiler_TMGD" kapak sayfasını Excel olarak üretir.
   *
   * Tarih alanları firmanın kendi belge takip kayıtlarından (firm_belgeleri)
   * ve sözleşme başlangıcından doldurulur; karşılığı olmayan alanlar BOŞ
   * bırakılır — uydurma tarih yazılmaz.
   */
  async function kapakIndir() {
    if (!firm) return;
    setKapakUretiliyor(true);
    setKapakMesaj("");
    try {
      const { data: belgeler } = await supabase
        .from("firm_belgeleri")
        .select("code, period, valid_until")
        .eq("firm_id", firm.id);

      const belgeTarihleri: Record<string, string | null> = {};
      let yillikRaporTarihi: string | null = null;
      let ziyaretRaporTarihi: string | null = null;

      (belgeler ?? []).forEach(
        (b: { code: string; period: string; valid_until: string | null }) => {
          if (!b.valid_until) return;
          if (!b.period) belgeTarihleri[b.code] = b.valid_until;
          // Dönemli kayıtlarda en güncel tarihi al
          if (b.code === "YFR" && (!yillikRaporTarihi || b.valid_until > yillikRaporTarihi)) {
            yillikRaporTarihi = b.valid_until;
          }
          if (b.code === "ZR" && (!ziyaretRaporTarihi || b.valid_until > ziyaretRaporTarihi)) {
            ziyaretRaporTarihi = b.valid_until;
          }
        }
      );

      const blob = await (await import("@/lib/kapakSayfasi")).kapakSayfasiOlustur({
        firmaAdi: firm.name,
        sozlesmeBaslangic: firm.contract_start,
        faaliyetler: (firm.activities || []) as ActivityKey[],
        belgeTarihleri,
        yillikRaporTarihi,
        ziyaretRaporTarihi,
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const temizAd = dosyaAdiIcinFirma(firm.name);
      a.download = `Icindekiler_TMGD_${temizAd}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setKapakMesaj("✓ Kapak sayfası indirildi.");
    } catch (e) {
      setKapakMesaj("Kapak üretilemedi: " + (e instanceof Error ? e.message : String(e)));
    } finally {
      setKapakUretiliyor(false);
    }
  }

  function toggle(code: string) {
    setSelected((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  }

  function changeFirm(id: string) {
    setFirmId(id);
    setSelected([]);
    setMsg("");
    setError("");
    clearTempLogo();
    // Onaylayan (tesis sorumlusu) firma bazlı hatırlanır: seçilen firmaya
    // en son kaydedilmiş isim alana otomatik gelir.
    const yeniFirma = firms.find((f) => f.id === id);
    setOnaylayanAdi(yeniFirma?.approver_name || "");
  }

  /** Firmaya kayıtlı "Onaylayan — Tesis Sorumlusu" ismini siler (approver_name
   *  = NULL). Bir sonraki belge üretiminde alan boş gelir; "Sorumlu Kişi"
   *  ile devam edilir ya da yeni bir isim yazılıp tekrar kaydedilebilir. */
  async function onaylayanKaydiSil() {
    if (!firm) return;
    if (!window.confirm(`"${firm.name}" için kayıtlı onaylayan ismi silinsin mi?`)) return;
    setOnaylayanSiliniyor(true);
    setError("");
    const { error: silmeHatasi } = await supabase
      .from("firms")
      .update({ approver_name: null })
      .eq("id", firm.id);
    setOnaylayanSiliniyor(false);
    if (silmeHatasi) {
      setError("Onaylayan kaydı silinemedi: " + silmeHatasi.message);
      return;
    }
    setFirms((prev) => prev.map((f) => (f.id === firm.id ? { ...f, approver_name: null } : f)));
    setOnaylayanAdi("");
  }

  // Seçili firmanın KAYITLI logosu için küçük önizleme (imzalı URL) —
  // bu, firma kaydı sırasında yüklenen ve tüm belgelerde varsayılan
  // olarak kullanılan logodur. Bu bileşen bu logoyu DEĞİŞTİRMEZ.
  useEffect(() => {
    (async () => {
      if (!firm?.logo_url) {
        setLogoPreview(null);
        return;
      }
      // Küçük kopya + önbellekli imzalı adres (veri tasarrufu)
      setLogoPreview(await firmaLogoAdresi(firm.logo_url));
    })();
  }, [firm?.logo_url]);

  // Geçici logo seçildiğinde yalnızca ekranda önizleme + oluşturulacak
  // PDF'lerde kullanılır; firma kaydına (firms.logo_url) hiç yazılmaz.
  function selectTempLogo(file: File) {
    setTempLogoFile(file);
    const reader = new FileReader();
    reader.onload = () => setTempLogoPreview(reader.result as string);
    reader.readAsDataURL(file);
    setUseTempLogo(true);
  }

  function clearTempLogo() {
    setTempLogoFile(null);
    setTempLogoPreview(null);
    setUseTempLogo(false);
  }

  // Bir dataURL'in gerçek piksel en/boy oranını okur (tarayıcının Image
  // nesnesi üzerinden) — logo, PDF'teki kare kutuya ORANI KORUNARAK
  // sığdırılabilsin diye (aksi halde geniş/dar logolar kutuya zorlanıp
  // ezilir/gerilir).
  function gorselEnBoyOrani(dataUrl: string): Promise<number> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () =>
        resolve(img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1);
      img.onerror = () => resolve(1);
      img.src = dataUrl;
    });
  }

  // Bir File nesnesini doğrudan (storage'a yüklemeden) jsPDF için dataURL'e çevirir
  async function fileToLogoData(file: File): Promise<{ data: string; fmt: "PNG" | "JPEG"; enBoyOrani: number }> {
    const fmt: "PNG" | "JPEG" = file.type.includes("png") ? "PNG" : "JPEG";
    const data = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = reject;
      r.readAsDataURL(file);
    });
    const kucuk = await logoyuKucult(data, fmt);
    const enBoyOrani = await gorselEnBoyOrani(kucuk.data);
    return { data: kucuk.data, fmt: kucuk.fmt, enBoyOrani };
  }

  // Logo'yu imzalı URL üzerinden dataURL'e çevir (jsPDF için)
  async function logoDataUrl(path: string): Promise<{ data: string; fmt: "PNG" | "JPEG"; enBoyOrani: number } | null> {
    try {
      // Oturum boyunca bellekte tutulur: önizleme + indirme dosyayı bir kez indirir (veri tasarrufu)
      const blob = await depoDosyasiGetir("firm-files", path);
      if (!blob) return null;
      const fmt: "PNG" | "JPEG" = blob.type.includes("png") ? "PNG" : "JPEG";
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = reject;
        r.readAsDataURL(blob);
      });
      const kucuk = await logoyuKucult(dataUrl, fmt);
      const enBoyOrani = await gorselEnBoyOrani(kucuk.data);
      return { data: kucuk.data, fmt: kucuk.fmt, enBoyOrani };
    } catch {
      return null;
    }
  }

  async function generate(mod: "indir" | "onizle" = "indir") {
    if (!firm || selected.length === 0) return;
    setBusy(true);
    setMsg("");
    setError("");

    // Ağır modüller (şablonlar ~500 KB, kaşe görselleri ~600 KB, belge
    // görselleri ~440 KB) sayfa açılışında değil, yalnızca belge üretilirken
    // yüklenir.
    const [{ belgeSablonu }, { hazirlayanKasesi, kontrolEdenKasesi }] = await Promise.all([
      import("@/lib/belgeSablonlari"),
      import("@/lib/kaseler"),
      belgeGorselleriniYukle(),
    ]);

    // Önizlemede: tarayıcının popup engelleyicisini atlatmak için TÜM
    // pencereler, herhangi bir async işlemden ÖNCE (senkron, tıklama
    // olayının içinde) açılır — sonradan blob URL'leri atanır.
    const onizlemePencereleri: (Window | null)[] =
      mod === "onizle" ? selected.map(() => window.open("", "_blank")) : [];

    try {
      const { jsPDF } = await import("jspdf");
      // Öncelik: bu oturum için geçici logo seçildiyse o kullanılır,
      // aksi halde firmanın kayıtlı (varsayılan) logosu kullanılır.
      const logo = useTempLogo && tempLogoFile
        ? await fileToLogoData(tempLogoFile)
        : firm.logo_url
          ? await logoDataUrl(firm.logo_url)
          : null;
      const bugun = new Date().toLocaleDateString("tr-TR");
      // Başlık tablosu tarihleri (elle belirleme kutusu işaretliyse).
      const belgeTarihleri: BelgeTarihleri | undefined = tarihElle
        ? {
            yayin: isoTarihiTr(yayinTarihiIso) || undefined,
            revizyon: isoTarihiTr(revizyonTarihiIso) || undefined,
          }
        : undefined;
      const revizyonMetni = belgeTarihleri?.revizyon || bugun;

      // KAŞELER — yalnızca kutu işaretliyse basılır. Görseller kodda gömülü
      // (src/lib/kaseler.ts); HAZIRLAYAN için atanmış TMGD'nin adına göre
      // seçilir, KONTROL EDEN için koordinatörün kaşesi sabittir.
      const kaseler = kaseEkle
        ? {
            hazirlayan: hazirlayanKasesi(hazirlayanAdi, imzaliKase),
            kontrol: kontrolEdenKasesi(imzaliKase),
          }
        : undefined;

      // Onaylayan (tesis sorumlusu) firma bazlı hatırlanır: bu üretimde
      // yazılan isim, önceki kayıttan farklıysa firmaya işlenir; böylece
      // aynı firma bir daha seçildiğinde alan kendiliğinden dolu gelir.
      // Önizlemede DB'ye yazılmaz (salt okunur kullanıcılar da önizleyebilsin).
      const yeniOnaylayan = onaylayanAdi.trim();
      if (mod === "indir" && yeniOnaylayan && yeniOnaylayan !== (firm.approver_name || "")) {
        const { error: kayitHatasi } = await supabase
          .from("firms")
          .update({ approver_name: yeniOnaylayan })
          .eq("id", firm.id);

        if (kayitHatasi) {
          // Kolon yoksa (migration 024 çalıştırılmamışsa) belge üretimi
          // engellenmez; yalnızca isim hatırlanmaz ve kullanıcı bilgilendirilir.
          if (/approver_name/i.test(kayitHatasi.message || "")) {
            setError(
              "Onaylayan ismi firmaya kaydedilemedi — veritabanı güncellemesi (024_firma_onaylayan_kisi.sql) henüz çalıştırılmamış."
            );
          }
        } else {
          setFirms((prev) =>
            prev.map((f) =>
              f.id === firm.id ? { ...f, approver_name: yeniOnaylayan } : f
            )
          );
        }
      }

      for (let i = 0; i < selected.length; i++) {
        const code = selected[i];
        
        // YFR_2025 gibi dinamik kodları işle
        let actualCode = code;
        let yfrPeriod: string | undefined;
        if (code.startsWith("YFR_")) {
          actualCode = "YFR";
          yfrPeriod = code.substring(4); // "2025" gibi yıl bilgisi
        }
        
        const item = CATALOG.find((c) => c.code === actualCode);
        if (!item) continue;
        
        // K5, K6, K7 kontrol formları için özel işlem:
        // Orijinal form PDF'sini kullan (kapak sayfası olmadan — birebir aynı format)
        if (["K5", "K6", "K7"].includes(actualCode)) {
          try {
            // Bu üç kontrol formunun İÇERİĞİ, Word aslından birebir
            // dönüştürülmüş hazır PDF'ten gelir (public/kontrol-formlar).
            // Ancak kapak sayfası diğer belgelerdeki gibi ÜRETİLİR: firma
            // logosu, belge adı, faaliyet kapsamı ve imza tablosu içerir.
            // İkisi pdf-lib ile birleştirilir: [kapak] + [orijinal form].
            const kapakDoc = new jsPDF({ compress: true,
              orientation: "portrait",
              unit: "mm",
              format: "a4",
            });
            sayfaYonunuAyarla(false);
            await fontuKaydet(kapakDoc);

            // Şablon her zaman tanımlıdır; yine de eksikse kapak, içeriği
            // olmayan asgari bir şablonla üretilir (belge üretimi kapak
            // yüzünden hiç yapılamamasın).
            const kSablon: BelgeSablonu = yayinTarihiUygula(
              belgeSablonu(actualCode) ?? {
                docType: "KONTROL FORMU",
                yayinTarihi: "",
                blocks: [],
              },
              belgeTarihleri
            );
            const firmaFaaliyetleri = firm.activities || [];
            const belgeFaaliyetleri =
              item.activities.length === 0
                ? firmaFaaliyetleri
                : item.activities.filter((a) => firmaFaaliyetleri.includes(a));
            const kFaaliyetKapsami = (
              belgeFaaliyetleri.length > 0 ? belgeFaaliyetleri : item.activities
            )
              .map((a) => ACTIVITY_LABELS[a] || a)
              .join(" · ");

            const { yukseklik: kBaslikYuksekligi, adLines: kAdLines } =
              baslikYuksekligiHesapla(kapakDoc, item.name);

            kapakSayfasiCiz(
              kapakDoc,
              firm.name,
              actualCode,
              item.name,
              kSablon,
              logo,
              revizyonMetni,
              kFaaliyetKapsami,
              hazirlayanAdi,
              onaylayanAdi.trim(),
              kBaslikYuksekligi,
              kAdLines,
              kaseler
            );

            // Orijinal kontrol formunun PDF'sini al
            const pdfRes = await fetch(`/kontrol-formlar/${actualCode}.pdf`);
            if (!pdfRes.ok) throw new Error(`${actualCode}.pdf bulunamadı`);
            const formBytes = await pdfRes.arrayBuffer();

            // Kapak + form birleştirme
            const { PDFDocument } = await import("pdf-lib");
            const birlesik = await PDFDocument.create();
            const formPdf = await PDFDocument.load(formBytes);

            // K5 / K6 / K7: içerik sayfalarına da kapaktaki gibi standart BAŞLIK KUTUSU (sol üst logo, ortada form
            // adı, sağda Doküman No / Yayın / Revizyon Tarihi / Sayfa No) basılır; orijinal formun kendi
            // üst başlığı (form adı, açıklama, Form No / Yayın / Rev satırı) kırpılıp içerik kutunun altına yerleşir.
            const kirpma = FORM_KIRPMA[actualCode];
            if (kirpma) {
              const formSayfa = formPdf.getPageCount();
              for (let p = 0; p < formSayfa; p++) {
                kapakDoc.addPage();
                baslikTablosuCiz(kapakDoc, firm.name, actualCode, item.name, kSablon, logo, revizyonMetni, p + 1, formSayfa, kBaslikYuksekligi, kAdLines);
              }
            }
            const kapakPdf = await PDFDocument.load(
              kapakDoc.output("arraybuffer")
            );
            const kapakSayfalari = await birlesik.copyPages(kapakPdf, kapakPdf.getPageIndices());
            for (const sayfa of kapakSayfalari) birlesik.addPage(sayfa);

            if (kirpma) {
              const PT = 72 / 25.4;
              const ustBosluk = (CERCEVE_KENAR + kBaslikYuksekligi + 4) * PT; // başlık kutusunun altı
              for (let p = 0; p < formPdf.getPageCount(); p++) {
                const kaynak = formPdf.getPage(p);
                const { width: kW, height: kH } = kaynak.getSize();
                const k = kirpma[p] ?? kirpma[kirpma.length - 1];
                // pdftotext koordinatları (üstten) → PDF koordinatları (alttan)
                const kutu = { left: 0, right: kW, top: kH - k.ust, bottom: kH - k.alt };
                const gomulu = await birlesik.embedPage(kaynak, kutu);
                const hedef = kapakSayfalari[p + 1];
                const { width: hW, height: hH } = hedef.getSize();
                const icYuk = kutu.top - kutu.bottom;
                const kullanilabilir = hH - ustBosluk - 9.5 * PT;
                const olcek = Math.min(1, kullanilabilir / icYuk, hW / kW);
                const w = kW * olcek;
                const h = icYuk * olcek;
                hedef.drawPage(gomulu, { x: (hW - w) / 2, y: hH - ustBosluk - h, width: w, height: h });
              }
            } else {
              for (const sayfa of await birlesik.copyPages(
                formPdf,
                formPdf.getPageIndices()
              )) {
                birlesik.addPage(sayfa);
              }
            }
            const birlesikBytes = await birlesik.save();
            const pdfBlob = new Blob([birlesikBytes as unknown as BlobPart], {
              type: "application/pdf",
            });

            if (mod === "onizle") {
              const pencere = onizlemePencereleri[i];
              if (pencere) {
                const blobUrl = URL.createObjectURL(pdfBlob);
                pencere.location.href = blobUrl;
              }
              continue;
            }

            // İndir
            const url = URL.createObjectURL(pdfBlob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `${dosyaAdiIcinFirma(firm.name)}_${actualCode}.pdf`;
            a.click();
            URL.revokeObjectURL(url);

            // Belge Takip'te tamamlandı işaretle
            await supabase.from("firm_belgeleri").upsert(
              {
                firm_id: firm.id,
                code: item.code,
                period: yfrPeriod || "",
                done: true,
                note: notes.trim() || null,
              },
              { onConflict: "firm_id,code,period" }
            );
            continue;
          } catch (e) {
            setError(`${actualCode} PDF hatası: ${hataCevir(e as { message?: string })}`);
            continue;
          }
        }

        // Belge yönü şablondan gelir; yatay şablonlarda (çok sütunlu
        // matrisler) İÇERİK sayfaları 297x210 olur. Kapak sayfası
        // belgenin türünden BAĞIMSIZ olarak her zaman dikeydir (210x297)
        // — bu yüzden doküman her zaman portrait olarak başlatılır;
        // içerik yatay ise renderYapilandirilmisBelge kapaktan SONRA
        // ilk içerik sayfasını manuel olarak landscape'e çevirir.
        const yatayMi = !!belgeSablonu(item.code)?.yatay;
        const doc = new jsPDF({ compress: true,
          orientation: "portrait",
          unit: "mm",
          format: "a4",
        });
        sayfaYonunuAyarla(false);
        const sablon = belgeSablonu(item.code);

        if (sablon) {
          // Kapakta yazacak "TEHLİKELİ MADDE FAALİYET BELGESİ KAPSAMI"
          // bilgisi: belgenin kendi faaliyet konuları, firmanınkilerle
          // kesiştirilerek bulunur. Belge tüm firmalar için ortaksa
          // (activities boş) firmanın tüm faaliyetleri yazılır.
          const firmaFaaliyetleri = firm.activities || [];
          const belgeFaaliyetleri =
            item.activities.length === 0
              ? firmaFaaliyetleri
              : item.activities.filter((a) => firmaFaaliyetleri.includes(a));
          const faaliyetKapsami = (
            belgeFaaliyetleri.length > 0 ? belgeFaaliyetleri : item.activities
          )
            .map((a) => ACTIVITY_LABELS[a] || a)
            .join(" · ");

          await renderYapilandirilmisBelge(
            doc,
            firm.name,
            item.code,
            item.name,
            sablon,
            logo,
            notes,
            hazirlayanAdi,
            onaylayanAdi.trim(),
            faaliyetKapsami,
            yatayMi,
            kaseler,
            belgeTarihleri
          );
        } else {
          await fontuKaydet(doc);
          renderBasitBelge(doc, firm, item, logo, notes, bugun);
        }

        if (mod === "onizle") {
          const pencere = onizlemePencereleri[i];
          if (pencere) {
            const blobUrl = URL.createObjectURL(doc.output("blob"));
            pencere.location.href = blobUrl;
          }
          // Önizlemede Belge Takip'te "tamamlandı" işaretlenmez — bu,
          // yalnızca göz atmak için, henüz gerçek üretim/teslim değildir.
          continue;
        }

        doc.save(`${dosyaAdiIcinFirma(firm.name)}_${item.code}${yfrPeriod ? `_${yfrPeriod}` : ""}.pdf`);

        // Belge Takip'te tamamlandı işaretle.
        // NOT: valid_until'e burada DOKUNULMAZ — geçerlilik tarihi, firmanın
        // Belge Takip sekmesindeki "📅 Geçerlilik" alanından elle girilir.
        // Belge üretilirken otomatik tarih atamak, kullanıcının girdiği
        // gerçek tarihi ezerdi.
        await supabase.from("firm_belgeleri").upsert(
          {
            firm_id: firm.id,
            code: item.code,
            period: yfrPeriod || "",
            done: true,
            note: notes.trim() || null,
          },
          { onConflict: "firm_id,code,period" }
        );
      }

      if (mod === "onizle") {
        setMsg(`✓ ${selected.length} belge önizlendi.`);
      } else {
        setMsg(`✓ ${selected.length} belge oluşturuldu ve Belge Takip listesinde işaretlendi.`);
        setSelected([]);
      }
    } catch (e) {
      setError("Belge oluşturulamadı: " + hataCevir(e as { message?: string }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={compact ? "" : "p-8"}>
      {!compact && <h1 className="text-3xl font-bold mb-6">Belge Oluştur</h1>}

      {error && (
        <p className="text-sm text-gray-700 bg-amber-50 border border-amber-200 rounded p-3 mb-4">
          {error}
        </p>
      )}
      {msg && (
        <p className="text-sm text-green-800 bg-green-50 border border-green-200 rounded p-3 mb-4">
          {msg}
        </p>
      )}

      {/* Yan yana: solda form, sağda belge türleri */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* SOL: firma (yalnızca fixedFirmId yoksa) + notlar + oluştur */}
        <div>
          {!fixedFirmId && (
            <label className="block mb-4">
              <span className="text-sm text-gray-600">Firma adı *</span>
              <select
                className="border p-2 w-full rounded mt-1"
                value={firmId}
                onChange={(e) => changeFirm(e.target.value)}
              >
                <option value="">Firma seçin...</option>
                {firms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {firm && (
            <div className="mb-4">
              <span className="text-sm text-gray-600">Faaliyet konuları</span>
              <div className="flex flex-wrap gap-1 mt-1">
                {(firm.activities || []).length === 0 && (
                  <span className="text-xs text-gray-400">
                    Seçili faaliyet yok — yalnızca ortak belgeler listelenir.
                  </span>
                )}
                {(firm.activities || []).map((a) => (
                  <span
                    key={a}
                    className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded"
                  >
                    {ACTIVITY_LABELS[a] || a}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* İÇİNDEKİLER / KAPAK SAYFASI — Excel çıktısı.
              Genelge kapsamında istenen bilgi-belge listesinin kapak
              sayfası; tarihler firmanın belge takip kayıtlarından gelir. */}
          {firm && (
            <div className="mb-4 border rounded-lg p-3 bg-emerald-50 border-emerald-200">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-emerald-900">
                    📗 İçindekiler (TMGD Kapak Sayfası)
                  </p>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    Genelge kapsamında istenen bilgi/belge listesi. Tarihler Belge Takip
                    kayıtlarından alınır, kaydı olmayan alanlar boş bırakılır.
                  </p>
                </div>
                <button
                  onClick={kapakIndir}
                  disabled={kapakUretiliyor}
                  className="px-4 py-2 bg-emerald-700 text-white rounded text-sm whitespace-nowrap disabled:opacity-50"
                >
                  {kapakUretiliyor ? "Hazırlanıyor..." : "Excel İndir"}
                </button>
              </div>
              {kapakMesaj && (
                <p className="text-xs mt-2 text-emerald-900">{kapakMesaj}</p>
              )}
            </div>
          )}

          {firm && hazirlayanDurum !== "yükleniyor" && (
            <div className="mb-4 text-xs">
              {hazirlayanDurum === "yok" && (
                <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">
                  ⚠ Bu firmaya atanmış bir TMGD bulunamadı (veya bu belgeyi
                  oluşturan hesabın bu firmaya erişimi yok) — belgelerde
                  &quot;HAZIRLAYAN&quot; altında isim yazılmayacak. Atama,
                  Yönetim → Firma Atamaları sekmesinden (yalnızca yönetici)
                  yapılır.
                </p>
              )}
              {hazirlayanDurum === "bulundu" && (
                <p className="text-green-700 bg-green-50 border border-green-200 rounded p-2">
                  ✓ HAZIRLAYAN: {hazirlayanAdi}
                </p>
              )}
            </div>
          )}

          <label className="block mb-4">
            <span className="text-sm text-gray-600">
              Onaylayan — Tesis Sorumlusu (opsiyonel)
            </span>
            <div className="flex gap-2 mt-1">
              <input
                type="text"
                className="border p-2 flex-1 rounded"
                placeholder="Boş bırakılırsa 'Sorumlu Kişi' yazılır"
                value={onaylayanAdi}
                onChange={(e) => setOnaylayanAdi(e.target.value)}
              />
              {canWrite && firm?.approver_name && (
                <button
                  type="button"
                  onClick={onaylayanKaydiSil}
                  disabled={onaylayanSiliniyor}
                  title="Bu firma için kayıtlı ismi sil"
                  className="px-3 rounded border border-red-200 text-red-600 text-sm hover:bg-red-50 disabled:opacity-40"
                >
                  {onaylayanSiliniyor ? "…" : "🗑 Sil"}
                </button>
              )}
            </div>
            <span className="text-xs text-gray-400">
              Belge alt tablosundaki &quot;ONAYLAYAN&quot; kutusuna yazılacak isim.
              Bir kez yazıldığında bu firmaya kaydedilir; firma tekrar
              seçildiğinde kendiliğinden gelir.
              {firm?.approver_name && onaylayanAdi === firm.approver_name && (
                <span className="text-green-600">
                  {" "}
                  ✓ {firm.name} için kayıtlı.
                </span>
              )}
            </span>
          </label>

          {/* KAŞE / İMZA — işaretlenirse kodda gömülü kaşeler basılır.
              HAZIRLAYAN kutusuna firmaya atanmış TMGD'nin kaşesi (tanımlıysa),
              KONTROL EDEN kutusuna koordinatörün kaşesi gelir. */}
          <label className="mb-4 flex items-start gap-2 text-sm border rounded-lg p-3 cursor-pointer hover:bg-gray-50">
            <input
              type="checkbox"
              checked={kaseEkle}
              onChange={(e) => setKaseEkle(e.target.checked)}
              className="w-4 h-4 mt-0.5"
            />
            <span>
              <span className="text-gray-700 font-medium">
                Kaşe ve imzaları belgeye ekle
              </span>
              <span className="block text-xs text-gray-500 mt-0.5">
                İşaretlenirse HAZIRLAYAN ve KONTROL EDEN kutularına, isim ve
                unvanın altındaki imza boşluğuna kaşeler basılır.
              </span>
              {kaseEkle && (
                <span className="block text-xs mt-1.5">
                  <span className={hazirlayanKaseVar ? "text-green-700" : "text-amber-700"}>
                    {hazirlayanKaseVar
                      ? `✓ HAZIRLAYAN: ${hazirlayanAdi} kaşesi`
                      : `⚠ ${hazirlayanAdi || "Atanmış TMGD"} için kayıtlı kaşe yok — o kutu kaşesiz basılır`}
                  </span>
                  <span className="block text-green-700">
                    ✓ KONTROL EDEN: YAKUP ATAŞ kaşesi
                  </span>
                </span>
              )}
            </span>
          </label>

          {/* İMZALI KAŞE — yalnızca ilgili TMGD'nin imzalı sürümü kayıtlıysa
              gösterilir. Ayrı bir seçenek olmasının sebebi: imzalı kaşe,
              kişinin ıslak imzasını da her belgeye kopyalar. */}
          {kaseEkle && (
            <label className="mb-4 -mt-2 ml-6 flex items-start gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={imzaliKase}
                onChange={(e) => setImzaliKase(e.target.checked)}
                className="w-4 h-4 mt-0.5"
              />
              <span>
                <span className="text-gray-700">
                  İmzalı kaşeleri kullan
                  {hazirlayanKaseVar && !imzaliKaseVar
                    ? ` (${hazirlayanAdi} için imzasız sürüm basılır)`
                    : ""}
                </span>
                <span className="block text-xs text-amber-700 mt-0.5">
                  Kaşeyle birlikte ıslak imza görüntüsü de basılır. İmzanın
                  belge belge çoğaltılmasını istemiyorsan bu kutuyu işaretleme.
                </span>
              </span>
            </label>
          )}

          {/* YAYIN / REVİZYON TARİHİ — işaretlenirse PDF başlık tablosundaki
              tarihler buradan basılır. */}
          <label className="mb-4 flex items-start gap-2 text-sm border rounded-lg p-3 cursor-pointer hover:bg-gray-50">
            <input
              type="checkbox"
              checked={tarihElle}
              onChange={(e) => setTarihElle(e.target.checked)}
              className="w-4 h-4 mt-0.5"
            />
            <span>
              <span className="text-gray-700 font-medium">
                Yayın ve revizyon tarihlerini elle belirle
              </span>
              <span className="block text-xs text-gray-500 mt-0.5">
                İşaretlenmezse yayın tarihi şablondaki sabit tarih, revizyon
                tarihi belgenin oluşturulduğu gün olarak basılır.
              </span>
            </span>
          </label>
          {tarihElle && (
            <div className="mb-4 -mt-2 ml-6 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <span className="block text-gray-600 mb-1">Yayın Tarihi</span>
                <DateInput value={yayinTarihiIso} onChange={setYayinTarihiIso} />
                <span className="block text-xs text-gray-400 mt-1">
                  Boş bırakılırsa şablondaki tarih kullanılır.
                </span>
              </div>
              <div>
                <span className="block text-gray-600 mb-1">Revizyon Tarihi</span>
                <DateInput value={revizyonTarihiIso} onChange={setRevizyonTarihiIso} />
                <span className="block text-xs text-gray-400 mt-1">
                  Boş bırakılırsa bugünün tarihi kullanılır.
                </span>
              </div>
            </div>
          )}

          <div className="mb-4 text-sm">
            <span className="text-gray-600">Logo</span>

            {!firm && (
              <p className="mt-1 text-gray-400">
                {fixedFirmId ? "Firma bilgisi yükleniyor..." : "Önce firma seçin."}
              </p>
            )}

            {firm && !useTempLogo && (
              <div className="mt-1 flex items-center gap-3">
                {logoPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={logoPreview}
                    alt="Firma logosu"
                    className="h-10 w-10 object-contain rounded border bg-white shrink-0"
                  />
                ) : (
                  <div className="h-10 w-10 rounded border border-dashed flex items-center justify-center text-gray-300 text-xs shrink-0">
                    Logo
                  </div>
                )}

                <div className="flex-1 min-w-0">
                  {firm.logo_url ? (
                    <p className="text-green-700 text-xs">
                      ✓ Firmanın kayıtlı logosu kullanılacak (varsayılan)
                    </p>
                  ) : (
                    <p className="text-gray-500 text-xs">
                      Bu firma için kayıtlı logo yok — belgeler logosuz oluşturulur.
                      {!fixedFirmId && (
                        <>
                          {" "}
                          <Link href={`/firms/${firm.id}`} className="text-blue-600 underline">
                            Firma kaydına logo ekle
                          </Link>
                        </>
                      )}
                    </p>
                  )}

                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="text-xs text-gray-400 underline hover:text-gray-600"
                    >
                      Bu belge(ler) için farklı/geçici logo kullan
                    </button>
                  )}
                </div>
              </div>
            )}

            {firm && useTempLogo && (
              <div className="mt-1 flex items-center gap-3">
                {tempLogoPreview && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={tempLogoPreview}
                    alt="Geçici logo"
                    className="h-10 w-10 object-contain rounded border bg-white shrink-0"
                  />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-amber-700 text-xs">
                    ⚠ Geçici logo seçildi — yalnızca bu oluşturmada kullanılır, firma
                    kaydına kaydedilmez.
                  </p>
                  <button
                    type="button"
                    onClick={clearTempLogo}
                    className="text-xs text-blue-600 underline"
                  >
                    Vazgeç, firmanın kayıtlı logosunu kullan
                  </button>
                </div>
              </div>
            )}

            {canWrite && (
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) selectTempLogo(f);
                  e.target.value = "";
                }}
              />
            )}
          </div>

          <label className="block mb-4">
            <span className="text-sm text-gray-600">Ek notlar / içerik</span>
            <textarea
              className="border p-2 w-full rounded mt-1"
              rows={5}
              placeholder="Belgeye eklenecek özel bilgiler..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>

          <div className="flex gap-2">
            <button
              onClick={() => generate("onizle")}
              disabled={busy || !firm || selected.length === 0}
              className="flex-1 px-4 py-2 rounded border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              {busy ? "…" : `👁️ Önizle${selected.length ? ` (${selected.length})` : ""}`}
            </button>
            <button
              onClick={() => generate("indir")}
              disabled={!canWrite || busy || !firm || selected.length === 0}
              className="flex-1 px-4 py-2 rounded bg-blue-600 text-white disabled:opacity-50"
            >
              {busy
                ? "Oluşturuluyor..."
                : `✦ Belgeyi Oluştur${selected.length ? ` (${selected.length})` : ""}`}
            </button>
          </div>
          {!canWrite && (
            <p className="text-xs text-gray-400 mt-2">
              Hesabın salt okunur — belge oluşturamazsın.
            </p>
          )}
        </div>

        {/* SAĞ: faaliyete göre filtrelenmiş belge türleri */}
        <div className="lg:col-span-2">
          <span className="text-sm text-gray-600">Belge Türü *</span>

          {!firm && (
            <p className="text-sm text-gray-400 border rounded-xl p-6 mt-2 text-center">
              {fixedFirmId
                ? "Firma bilgisi yükleniyor..."
                : "Belge türlerini görmek için önce firma seçin."}
            </p>
          )}

          {firm &&
            grouped.map((g) => (
              <div key={g.cat} className="mt-4">
                <p className="text-xs font-semibold text-blue-700 uppercase tracking-wider mb-2">
                  {g.label}
                </p>
                <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2">
                  {g.items.map((item) => {
                    const sel = selected.includes(item.code);
                    return (
                      <button
                        key={item.code}
                        type="button"
                        onClick={() => toggle(item.code)}
                        title={item.name}
                        className={
                          "border rounded-lg px-2 py-2 text-center transition " +
                          (sel
                            ? "bg-blue-600 text-white border-blue-600"
                            : "hover:bg-gray-50")
                        }
                      >
                        <span className="block font-bold text-sm">{item.code}</span>
                        <span
                          className={
                            "block text-[10px] leading-tight mt-0.5 " +
                            (sel ? "text-blue-100" : "text-gray-500")
                          }
                        >
                          {item.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}

type LogoData = { data: string; fmt: "PNG" | "JPEG"; enBoyOrani: number } | null;

// İmza kutusuna basılacak kaşe. hedefGenislikMm verilirse kaşe belgede
// gerçek fiziksel ölçüsünde basılır (bkz. src/lib/kaseler.ts).
export type KaseCizim = {
  data: string;
  fmt: "PNG" | "JPEG";
  enBoyOrani: number;
  hedefGenislikMm?: number;
};

// Bir logoyu, verilen kare kutuya en/boy oranını BOZMADAN sığdırır (contain)
// ve kutu içinde ortalar — geniş/dar logoların ezilip/gerilmesini önler.
function logoKutusuHesapla(enBoyOrani: number, kutuX: number, kutuY: number, kutuBoyut: number) {
  const oran = enBoyOrani > 0 ? enBoyOrani : 1;
  let w = kutuBoyut;
  let h = kutuBoyut;
  if (oran > 1) {
    // geniş logo: genişlik kutuyu doldurur, yükseklik oranla küçülür
    h = kutuBoyut / oran;
  } else if (oran < 1) {
    // dar/uzun logo: yükseklik kutuyu doldurur, genişlik oranla küçülür
    w = kutuBoyut * oran;
  }
  return { x: kutuX + (kutuBoyut - w) / 2, y: kutuY + (kutuBoyut - h) / 2, w, h };
}

// Logoyu KARE değil, verilen DİKDÖRTGEN alana en/boy oranını bozmadan
// sığdırır ve ortalar. Başlık kutusunun sol hücresi geniş ama alçak
// olduğundan, kare kutuya sığdırmak logoyu gereksiz küçültüyordu.
// Ölçüler her iki boyutun da sınırından küçük seçildiği için taşma olamaz.
function logoAlanaSigdir(
  enBoyOrani: number,
  alanX: number,
  alanY: number,
  alanGenislik: number,
  alanYukseklik: number
) {
  const oran = enBoyOrani > 0 ? enBoyOrani : 1;
  // Önce yüksekliği doldur, genişlik taşarsa genişliğe göre yeniden ölçekle.
  let h = alanYukseklik;
  let w = h * oran;
  if (w > alanGenislik) {
    w = alanGenislik;
    h = w / oran;
  }
  return {
    x: alanX + (alanGenislik - w) / 2,
    y: alanY + (alanYukseklik - h) / 2,
    w,
    h,
  };
}

// ŞABLONU OLMAYAN kodlar için eski/basit tek sayfalık çerçeve (değişmedi).
function renderBasitBelge(
  doc: JsPDFType,
  firm: { name: string },
  item: CatalogItem,
  logo: LogoData,
  notes: string,
  bugun: string
) {
  const W = 210;

  doc.setFillColor(30, 64, 175);
  doc.rect(0, 0, W, 4, "F");

  if (logo) {
    try {
      const box = logoKutusuHesapla(logo.enBoyOrani, 15, 12, 24);
      doc.addImage(logo.data, logo.fmt, box.x, box.y, box.w, box.h, undefined, "FAST");
    } catch {
      /* logo eklenemezse belge yine üretilsin */
    }
  }

  doc.setFontSize(16);
  doc.setFont(FONT, "bold");
  doc.text(firm.name, logo ? 45 : 15, 20);

  doc.setFontSize(10);
  doc.setFont(FONT, "normal");
  doc.setTextColor(90, 90, 90);
  doc.text(`Doküman No: ${dokumanNo(item.code)}`, logo ? 45 : 15, 27);
  doc.text(`Tarih: ${bugun}`, logo ? 45 : 15, 32);
  doc.setTextColor(0, 0, 0);

  doc.setFontSize(13);
  doc.setFont(FONT, "bold");
  const nameLines = doc.splitTextToSize(`${item.code} — ${item.name}`, W - 30);
  doc.text(nameLines, 15, 48);

  let y = 48 + nameLines.length * 6 + 4;
  doc.setDrawColor(200, 200, 200);
  doc.line(15, y, W - 15, y);
  y += 8;

  doc.setFontSize(9);
  doc.setFont(FONT, "normal");
  doc.setTextColor(90, 90, 90);
  const acts =
    item.activities.length === 0
      ? "Tüm faaliyet konuları"
      : item.activities.map((a) => ACTIVITY_LABELS[a] || a).join(", ");
  doc.text(`Kategori: ${CATEGORY_LABELS[item.category]}   ·   Faaliyet: ${acts}`, 15, y);
  y += 10;
  doc.setTextColor(0, 0, 0);

  if (notes.trim()) {
    doc.setFontSize(11);
    doc.setFont(FONT, "bold");
    doc.text("Notlar / İçerik", 15, y);
    y += 6;
    doc.setFont(FONT, "normal");
    doc.setFontSize(10);
    const noteLines = doc.splitTextToSize(notes.trim(), W - 30);
    doc.text(noteLines, 15, y);
    y += noteLines.length * 5 + 8;
  }

  doc.setDrawColor(220, 220, 220);
  doc.rect(15, y, W - 30, Math.max(40, 240 - y));


}

// ---------------------------------------------------------------------
// ŞABLONU OLAN kodlar için çok sayfalı, gerçek TMGDK belge formatında
// (Doküman No / Yayın-Revizyon Tarihi / Sayfa No başlık tablosu +
// Amaç/Kapsam/Tanımlar/bölümler + Hazırlayan/Kontrol Eden/Onaylayan alt
// tablosu her sayfada tekrarlanır) PDF üretir.
// ---------------------------------------------------------------------

type Satir =
  | { tur: "baslik"; metin: string }
  | { tur: "altbaslik"; metin: string }
  | { tur: "paragraf"; metin: string; parcalar?: Parca[] }
  // Şablondaki "note" bloğu: küçük punto, italik açıklama satırı.
  | { tur: "not"; metin: string; parcalar?: Parca[] }
  | { tur: "madde"; metin: string; numara?: number; parcalar?: Parca[] }
  | { tur: "tablo"; headers?: string[]; rows: string[][]; note?: string; colWidths?: number[] }
  // Tablodan hemen sonra gelen metnin tablo çerçevesine yapışmaması için
  // araya konan dikey boşluk (bkz. tabloSonrasiBosluklariEkle).
  | { tur: "bosluk"; mm: number }
  | { tur: "gorseller"; ids: string[]; sutun: number; yukseklik: number; note?: string }
  // Dinamik olarak (kayıt anında, örn. Emniyet Planı Ek-7 güzergah krokisi)
  // üretilen, statik BELGE_GORSELLERI kaydına ihtiyaç duymayan tek bir
  // görsel. dataUrl doğrudan doc.addImage'e verilir.
  | { tur: "dinamikGorsel"; dataUrl: string; enBoyOrani: number; yukseklikMm?: number; note?: string };

// Sayfa geometrisi — orijinal TMGDK belgelerinden ölçülerek alınmıştır:
// dış çerçeve 8,5 mm, başlık kutusu 12,4 mm'den başlar, içerik alanı
// başlık kutusunun altından imza tablosunun üstüne (244 mm) kadar sürer.
const M = 12.4; // içerik kenar boşluğu (= başlık kutusu sol kenarı)

// Sayfa ölçüleri belge yönüne göre değişir. Dikey (varsayılan) A4 210x297;
// yatay belgelerde (örn. çok sütunlu matris tabloları) 297x210 olur.
// Bir anda tek belge üretildiği için (döngü sıralı ve await'li) bu
// değerlerin render başında ayarlanması güvenlidir.
let W = 210;
let H = 297;
const CERCEVE_KENAR = 8.5; // dış çerçevenin sayfa kenarına uzaklığı
let CERCEVE_ALT = 287.5; // dış çerçevenin alt kenarı

/** Render başında sayfa yönünü uygular; tüm çizim ölçüleri buna dayanır. */
function sayfaYonunuAyarla(yatay: boolean) {
  W = yatay ? 297 : 210;
  H = yatay ? 210 : 297;
  CERCEVE_ALT = H - 9.5;
  ALT_TABLO_UST = yatay ? 157 : 244;
  FOOTER_UST = ALT_TABLO_UST - 2;
}
let ALT_TABLO_UST = 244; // imza tablosu üst kenarı (içerik sayfaları)
// İmza tablosu yüksekliği (içerik sayfaları). Kapak tablosu 42.7 mm.
// NOT: Bir ara kaşenin kapaktakiyle aynı boyda basılabilmesi için 40 mm
// yapılmıştı; satır yüksekliği istenmediği için 35.5'e geri alındı.
// Bu yükseklikte imza boşluğu 17 mm'dir. KONTROL EDEN kaşesi (hedefi
// 49x16.7 mm, bkz. kaseler.ts) bu boşluğa TAŞMADAN sığar ve kapak
// sayfasındaki (imza boşluğu 24.2 mm, çok daha rahat) kaşeyle AYNI boyda
// basılır — 49 mm, içerik sayfalarının 17 mm yüksekliğinde ulaşılabilecek
// pratik üst sınıra (~49.9 mm) çok yakın seçildi.
const ALT_TABLO_YUKSEKLIK = 35.5;
let FOOTER_UST = ALT_TABLO_UST - 2; // içerik bitişi (alt tablo öncesi)

/**
 * Hazır PDF'ten gelen kontrol formlarında (public/kontrol-formlar) içerik sayfalarına standart başlık
 * kutusu basılacaksa: her form sayfasından alınacak dikey aralık (pt, sayfanın ÜSTÜNDEN ölçülür).
 * K5 1. sayfa: üstteki form adı / açıklama / "Form No – Yayın Tarihi – Rev. No" satırı (0–134 pt) atılır.
 */
const FORM_KIRPMA: Record<string, { ust: number; alt: number }[]> = {
  K5: [
    { ust: 134, alt: 805 },
    { ust: 28, alt: 662 },
  ],
  // K6: orijinal başlık tablosu (KONTROL DÖKÜMANI / Doküman No / Yayın /
  // Revizyon / "Sayfa 1 / 1") kesilir; içerik "Bu form; ..." açıklamasından
  // başlar. 2. sayfanın kendi başlığı yok, yalnızca alttaki imza tablosuna
  // kadar alınır.
  K6: [
    { ust: 110, alt: 808 },
    { ust: 30, alt: 512 },
  ],
  // K7 (Letter boyutlu kaynak): sağ üstteki "ADR Taşıt Kontrol Formu"
  // üstbilgisi, form başlığı ve alt başlık ile alttaki "Sayfa x / 2"
  // altbilgisi kesilir — sayfa no artık standart başlık kutusunda.
  K7: [
    { ust: 86, alt: 738 },
    { ust: 46, alt: 738 },
  ],
};

/** Kapak dışındaki içerik sayfalarına da dış çerçeve çizilecek belgeler.
 *  Prosedürler (P1–P8) ve talimatlar (T1–T21), Yönetmelik EK-3 doküman
 *  formatına uygun olarak her
 *  sayfada başlık kutusu, içerik ve HAZIRLAYAN / KONTROL EDEN / ONAYLAYAN
 *  tablosunu tek bir dış çerçeve içinde gösterir. */
function icerikSayfasiCerceveli(code: string): boolean {
  return /^[PT]\d+$/.test(code);
}

/** Her sayfaya orijinal belgedeki dış çerçeveyi çizer. */
function cerceveCiz(doc: JsPDFType) {
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.7);
  doc.rect(
    CERCEVE_KENAR,
    CERCEVE_KENAR,
    W - 2 * CERCEVE_KENAR,
    CERCEVE_ALT - CERCEVE_KENAR
  );
  doc.setLineWidth(0.3);
}
const FONT = "LiberationSans"; // Türkçe karakter destekli gömülü font (bkz. pdfFonts.ts)

// ---- Satır içi vurgu (kalın / italik) --------------------------------
// Şablon metinlerinde Word aslındaki vurgular işaretlerle taşınır:
//   {b}kalın{/b}   {i}italik{/i}   (iç içe: {b}{i}kalın italik{/i}{/b})
// Paragraf, not, madde ve tablo hücrelerinde desteklenir. İşaretler
// basılmaz; ilgili font yüklenemezse o kısım normal/kalın basılır.
type Stil = "normal" | "bold" | "italic" | "bolditalic";
type Parca = { t: string; s: Stil };
const VURGU_ISARETI = /\{(\/?)(b|i)\}/g;
/** Satır içi vurgu işaretlerini siler (düz metin gereken yerler için). */
function vurguIsaretleriniTemizle(metin: string): string {
  return metin.replace(VURGU_ISARETI, "");
}
// Render başında hangi ek font varyantlarının jsPDF'e tanıtıldığı.
const yukluStiller = { italic: false, bolditalic: false };
function yazilabilirStil(st: Stil): Stil {
  if (st === "italic" && !yukluStiller.italic) return "normal";
  if (st === "bolditalic" && !yukluStiller.bolditalic) return "bold";
  return st;
}
function stilBirlestir(temel: Stil, kalin: boolean, italik: boolean): Stil {
  const b = kalin || temel === "bold" || temel === "bolditalic";
  const i = italik || temel === "italic" || temel === "bolditalic";
  return b && i ? "bolditalic" : b ? "bold" : i ? "italic" : "normal";
}
/** İşaretli metni stil parçalarına ayırır. */
function vurguParcalari(metin: string, temel: Stil): Parca[] {
  const parcalar: Parca[] = [];
  let b = 0;
  let i = 0;
  let son = 0;
  const ekle = (t: string) => {
    if (!t) return;
    const st = stilBirlestir(temel, b > 0, i > 0);
    const onceki = parcalar[parcalar.length - 1];
    if (onceki && onceki.s === st) onceki.t += t;
    else parcalar.push({ t, s: st });
  };
  for (const m of metin.matchAll(VURGU_ISARETI)) {
    ekle(metin.slice(son, m.index));
    const kapanis = m[1] === "/";
    if (m[2] === "b") b = Math.max(0, b + (kapanis ? -1 : 1));
    else i = Math.max(0, i + (kapanis ? -1 : 1));
    son = (m.index ?? 0) + m[0].length;
  }
  ekle(metin.slice(son));
  return parcalar;
}
function parcaGenisligi(doc: JsPDFType, p: Parca): number {
  doc.setFont(FONT, yazilabilirStil(p.s));
  return doc.getTextWidth(p.t);
}
/** İşaretli metni (\n ile ayrılmış satırlar dahil) verilen genişliğe
 *  sığacak şekilde, her biri stil parçalarından oluşan satırlara böler.
 *  Çağırmadan önce punto ayarlanmış olmalıdır. */
function vurguluSatirlaraBol(doc: JsPDFType, metin: string, genislik: number, temel: Stil = "normal"): Parca[][] {
  const sonuc: Parca[][] = [];
  for (const paragraf of metin.split("\n")) {
    // parçaları kelime/boşluk birimlerine ayır
    const birimler: Parca[] = [];
    vurguParcalari(paragraf, temel).forEach((p) =>
      p.t.split(/(\s+)/).forEach((t) => t && birimler.push({ t, s: p.s }))
    );
    let satir: Parca[] = [];
    let w = 0;
    const satirEkle = (p: Parca) => {
      const onceki = satir[satir.length - 1];
      if (onceki && onceki.s === p.s) onceki.t += p.t;
      else satir.push({ ...p });
    };
    const satirBitir = () => {
      // sondaki boşlukları at
      while (satir.length && !satir[satir.length - 1].t.trimEnd()) satir.pop();
      if (satir.length) satir[satir.length - 1].t = satir[satir.length - 1].t.trimEnd();
      sonuc.push(satir);
      satir = [];
      w = 0;
    };
    for (const birim of birimler) {
      const bosluk = !birim.t.trim();
      if (bosluk && satir.length === 0) continue; // satır başı boşluğu
      const bw = parcaGenisligi(doc, birim);
      if (!bosluk && bw > genislik) {
        // Tek başına sütuna sığmayan çok uzun kelime: jsPDF splitTextToSize
        // ile aynı şekilde, mevcut satırın kalan boşluğundan başlayarak
        // harf bazında bölünür.
        doc.setFont(FONT, yazilabilirStil(birim.s));
        let kalan = birim.t;
        let n = 0;
        while (n < kalan.length && w + doc.getTextWidth(kalan.slice(0, n + 1)) <= genislik) n++;
        if (n > 0) satirEkle({ t: kalan.slice(0, n), s: birim.s });
        kalan = kalan.slice(n);
        if (satir.length > 0) satirBitir();
        const parcalar: string[] = doc.splitTextToSize(kalan, genislik);
        parcalar.forEach((pt, k) => {
          satirEkle({ t: pt, s: birim.s });
          if (k < parcalar.length - 1) satirBitir();
          else w = parcaGenisligi(doc, { t: pt, s: birim.s });
        });
        continue;
      }
      if (!bosluk && w + bw > genislik && satir.length > 0) satirBitir();
      satirEkle(birim);
      w += bw;
    }
    satirBitir();
  }
  return sonuc;
}
function parcaMetni(parcalar: Parca[]): string {
  return parcalar.map((p) => p.t).join("");
}
/** Stil parçalarından oluşan tek satırı (x, y) noktasından başlayarak basar. */
function vurguluSatirCiz(doc: JsPDFType, parcalar: Parca[], x: number, y: number) {
  let kx = x;
  for (const p of parcalar) {
    doc.setFont(FONT, yazilabilirStil(p.s));
    doc.text(p.t, kx, y);
    kx += doc.getTextWidth(p.t);
  }
  doc.setFont(FONT, "normal");
}
const RENK_VURGU: [number, number, number] = [30, 64, 175]; // kurumsal mavi (subheading, çizgiler)
const SATIR_YUKSEKLIGI: Record<"baslik" | "altbaslik" | "paragraf" | "madde" | "not", number> = {
  baslik: 7,
  altbaslik: 6.5,
  paragraf: 4.6,
  madde: 4.6,
  not: 4.0,
};
/** "note" blokları için punto (paragraf 9.5). */
const NOT_PUNTO = 8.5;

/** Kalın italik fontu (yalnızca {b}{i} birlikte kullanılan belgelerde)
 *  jsPDF'e tanıtır. Yüklenemezse false döner; o kısımlar kalın basılır. */
async function kalinItalikFontuKaydet(doc: JsPDFType): Promise<boolean> {
  try {
    const { LIBERATION_SANS_BOLD_ITALIC_B64 } = await import("@/lib/pdfFontKalinItalik");
    doc.addFileToVFS("LiberationSans-BoldItalic.ttf", LIBERATION_SANS_BOLD_ITALIC_B64);
    doc.addFont("LiberationSans-BoldItalic.ttf", FONT, "bolditalic");
    return true;
  } catch {
    return false;
  }
}

/** İtalik fontu (yalnızca "note" bloğu olan belgelerde) jsPDF'e tanıtır.
 *  Yüklenemezse false döner; not satırları o zaman normal yazıyla basılır. */
async function italikFontuKaydet(doc: JsPDFType): Promise<boolean> {
  try {
    const { LIBERATION_SANS_ITALIC_B64 } = await import("@/lib/pdfFontItalik");
    doc.addFileToVFS("LiberationSans-Italic.ttf", LIBERATION_SANS_ITALIC_B64);
    doc.addFont("LiberationSans-Italic.ttf", FONT, "italic");
    return true;
  } catch {
    return false;
  }
}

// jsPDF'e gömülü TTF fontu bir kez tanıtır. Her doc örneği için ayrı çağrılmalı.
async function fontuKaydet(doc: JsPDFType) {
  const { LIBERATION_SANS_REGULAR_B64, LIBERATION_SANS_BOLD_B64 } = await import(
    "@/lib/pdfFonts"
  );
  doc.addFileToVFS("LiberationSans-Regular.ttf", LIBERATION_SANS_REGULAR_B64);
  doc.addFont("LiberationSans-Regular.ttf", FONT, "normal");
  doc.addFileToVFS("LiberationSans-Bold.ttf", LIBERATION_SANS_BOLD_B64);
  doc.addFont("LiberationSans-Bold.ttf", FONT, "bold");
  doc.setFont(FONT, "normal");
}

function duzMetneCevir(doc: JsPDFType, sablon: BelgeSablonu, belgeAdi: string): Satir[] {
  const genislik = W - 2 * M;
  const satirlar: Satir[] = [];

  satirlar.push({ tur: "baslik", metin: belgeAdi });

  // Amaç / Kapsam / Tanımlar da orijinal belgelerdeki gibi numaralı
  // bölümlerdir; gövde bölümlerinin numaraları bunların ardından devam eder.
  let bolumNo = 0;
  const bolumBasligi = (ad: string) => `${++bolumNo}. ${ad}`;

  if (sablon.amac) {
    satirlar.push({ tur: "altbaslik", metin: bolumBasligi("Amaç") });
    doc.setFontSize(9.5);
    doc.splitTextToSize(sablon.amac, genislik).forEach((t: string) =>
      satirlar.push({ tur: "paragraf", metin: t })
    );
  }
  if (sablon.kapsam) {
    satirlar.push({ tur: "altbaslik", metin: bolumBasligi("Kapsam") });
    doc.setFontSize(9.5);
    doc.splitTextToSize(sablon.kapsam, genislik).forEach((t: string) =>
      satirlar.push({ tur: "paragraf", metin: t })
    );
  }
  if (sablon.tanimlar && sablon.tanimlar.length > 0) {
    satirlar.push({ tur: "altbaslik", metin: bolumBasligi("Tanımlar") });
    doc.setFontSize(9.5);
    sablon.tanimlar.forEach((t) => {
      doc.splitTextToSize(`${t.terim}: ${t.tanim}`, genislik - 4).forEach((line: string) =>
        satirlar.push({ tur: "madde", metin: line })
      );
    });
  }

  sablon.blocks.forEach((b) => {
    if (b.type === "subheading") {
      satirlar.push({ tur: "altbaslik", metin: b.text });
    } else if (b.type === "paragraph") {
      doc.setFontSize(9.5);
      vurguluSatirlaraBol(doc, b.text, genislik).forEach((parcalar) =>
        satirlar.push({ tur: "paragraf", metin: parcaMetni(parcalar), parcalar })
      );
    } else if (b.type === "note") {
      // İtalik font render başında (varsa) tanıtılmış olur; yoksa normal
      // fontla ölçülür — Liberation Sans italik/normal genişlikleri yakındır.
      doc.setFontSize(NOT_PUNTO);
      vurguluSatirlaraBol(doc, b.text, genislik, "italic").forEach((parcalar) =>
        satirlar.push({ tur: "not", metin: parcaMetni(parcalar), parcalar })
      );
    } else if (b.type === "bullet") {
      doc.setFontSize(9.5);
      b.items.forEach((item) => {
        vurguluSatirlaraBol(doc, `•  ${item}`, genislik - 4).forEach((parcalar) =>
          satirlar.push({ tur: "madde", metin: parcaMetni(parcalar), parcalar })
        );
      });
    } else if (b.type === "numbered") {
      doc.setFontSize(9.5);
      b.items.forEach((item, i) => {
        vurguluSatirlaraBol(doc, `${i + 1}.  ${item}`, genislik - 4).forEach((parcalar) =>
          satirlar.push({ tur: "madde", metin: parcaMetni(parcalar), parcalar })
        );
      });
    } else if (b.type === "table") {
      satirlar.push({ tur: "tablo", headers: b.headers, rows: b.rows, note: b.note, colWidths: b.colWidths });
    } else if (b.type === "images") {
      satirlar.push({
        tur: "gorseller",
        ids: b.ids.filter((id) => BELGE_GORSELLERI[id]),
        sutun: b.sutun ?? 4,
        yukseklik: b.yukseklik ?? 22,
        note: b.note,
      });
    } else if (b.type === "dynamicImage") {
      satirlar.push({
        tur: "dinamikGorsel",
        dataUrl: b.dataUrl,
        enBoyOrani: b.enBoyOrani,
        yukseklikMm: b.yukseklikMm,
        note: b.note,
      });
    }
  });

  return satirlar;
}

// Doküman numarası: kurum öneki (TMGDK-P1, TMGDK-L1 ...). Kendi adını
// taşıyan kodlarda (EMNIYET_PLANI) önek eklenmez — "TMGDK-EMNIYET_PLANI"
// gereksiz uzun; yalnızca kod basılır.
const ONEKSIZ_KODLAR = new Set(["EMNIYET_PLANI"]);
function dokumanNo(code: string): string {
  return ONEKSIZ_KODLAR.has(code) ? code : `TMGDK-${code}`;
}

// ---- Tablo ölçümü + çizimi -------------------------------------------
// Sütun genişlikleri: özel oran (colWidths) verilmemişse TÜM sütunlar eşit
// paylaşır — iki sütunlu tablolarda orta çizgi sayfanın tam ortasına düşer.
function tabloKolonGenislikleri(genislik: number, kolonSayisi: number, ozelOranlar?: number[]): number[] {
  if (kolonSayisi <= 1) return [genislik];
  if (ozelOranlar && ozelOranlar.length === kolonSayisi) {
    const toplam = ozelOranlar.reduce((a, b) => a + b, 0);
    return ozelOranlar.map((o) => (genislik * o) / toplam);
  }
  return Array(kolonSayisi).fill(genislik / kolonSayisi);
}

function tabloHucreSatirlari(
  doc: JsPDFType,
  metin: string,
  genislik: number,
  fontSize: number,
  kalin: boolean
): Parca[][] {
  doc.setFontSize(fontSize);
  return vurguluSatirlaraBol(doc, metin, genislik - 3, kalin ? "bold" : "normal");
}

const TABLO_SATIR_YUKSEKLIGI = 4.0;
// Tablo altı notunun taban çizgisi ile tablonun alt çizgisi arası: 7,5 pt
// notun harf üstü taban çizgisinin ~2,4 mm üstünde → ~5 mm net boşluk.
const TABLO_NOTU_BOSLUGU = 7.4;
const TABLO_PADDING = 1.2;

function tabloYuksekligiHesapla(
  doc: JsPDFType,
  tablo: { headers?: string[]; rows: string[][]; note?: string; colWidths?: number[] },
  genislik: number
): number {
  const kolonSayisi = (tablo.headers || tablo.rows[0] || []).length;
  const kolonGenislikleri = tabloKolonGenislikleri(genislik, kolonSayisi, tablo.colWidths);
  let yukseklik = 0;

  if (tablo.headers) {
    const satirSayilari = tablo.headers.map(
      (h, i) => tabloHucreSatirlari(doc, h, kolonGenislikleri[i], 7.5, true).length
    );
    yukseklik += Math.max(...satirSayilari) * TABLO_SATIR_YUKSEKLIGI + TABLO_PADDING * 2;
  }
  tablo.rows.forEach((row) => {
    const satirSayilari = row.map(
      (hucre, i) => tabloHucreSatirlari(doc, hucre, kolonGenislikleri[i], 8, false).length
    );
    yukseklik += Math.max(...satirSayilari) * TABLO_SATIR_YUKSEKLIGI + TABLO_PADDING * 2;
  });
  if (tablo.note) {
    doc.setFontSize(7.5);
    doc.setFont(FONT, "normal");
    yukseklik += doc.splitTextToSize(vurguIsaretleriniTemizle(tablo.note), genislik).length * 3.8 + 0.5 + TABLO_NOTU_BOSLUGU;
  }
  return yukseklik + 2; // alt boşluk
}

function tabloCiz(
  doc: JsPDFType,
  tablo: { headers?: string[]; rows: string[][]; note?: string; colWidths?: number[] },
  x: number,
  yBaslangic: number,
  genislik: number
) {
  const kolonSayisi = (tablo.headers || tablo.rows[0] || []).length;
  const kolonGenislikleri = tabloKolonGenislikleri(genislik, kolonSayisi, tablo.colWidths);
  let y = yBaslangic;

  const satirCiz = (
    hucreler: string[],
    fontSize: number,
    kalin: boolean,
    doluRenk: [number, number, number] | null
  ) => {
    const hucreSatirlari = hucreler.map((h, i) =>
      tabloHucreSatirlari(doc, h, kolonGenislikleri[i], fontSize, kalin)
    );
    const satirYuksekligi =
      Math.max(...hucreSatirlari.map((s) => s.length)) * TABLO_SATIR_YUKSEKLIGI + TABLO_PADDING * 2;

    if (doluRenk) {
      doc.setFillColor(...doluRenk);
      doc.rect(x, y, genislik, satirYuksekligi, "F");
    }
    doc.setDrawColor(190, 190, 190);
    doc.setLineWidth(0.2);

    let kx = x;
    // jsPDF'in çok satırlı doc.text() aralığıyla aynı satır aralığı (mm)
    const satirAraligi = (fontSize * doc.getLineHeightFactor() * 25.4) / 72;
    hucreSatirlari.forEach((satirlar, i) => {
      doc.setFontSize(fontSize);
      doc.setTextColor(kalin && doluRenk ? 255 : 20, kalin && doluRenk ? 255 : 20, kalin && doluRenk ? 255 : 20);
      satirlar.forEach((parcalar, k) =>
        vurguluSatirCiz(
          doc,
          parcalar,
          kx + TABLO_PADDING + 0.5,
          y + TABLO_PADDING + TABLO_SATIR_YUKSEKLIGI * 0.75 + k * satirAraligi
        )
      );
      doc.rect(kx, y, kolonGenislikleri[i], satirYuksekligi);
      kx += kolonGenislikleri[i];
    });
    doc.setTextColor(0, 0, 0);
    y += satirYuksekligi;
  };

  if (tablo.headers) satirCiz(tablo.headers, 7.5, true, RENK_VURGU);
  tablo.rows.forEach((row, i) => satirCiz(row, 8, false, i % 2 === 1 ? [245, 247, 251] : null));

  if (tablo.note) {
    y += TABLO_NOTU_BOSLUGU;
    doc.setFontSize(7.5);
    doc.setFont(FONT, "normal");
    doc.setTextColor(110, 110, 110);
    const noteLines = doc.splitTextToSize(vurguIsaretleriniTemizle(tablo.note), genislik);
    doc.text(noteLines, x, y);
    doc.setTextColor(0, 0, 0);
  }
}

// ---- Sayfalara bölme (dinamik başlık yüksekliğini dikkate alır) ------
// Bölüm başlıklarından önce bırakılan ek boşluk (~1 satır) — bölüm
// başlıklarının bir önceki satırın hemen dibine yapışmasını önler.
const ALTBASLIK_ON_BOSLUK = 4.6;

function gorsellerYuksekligiHesapla(
  doc: JsPDFType,
  satir: { ids: string[]; sutun: number; yukseklik: number; note?: string },
  genislik: number
): number {
  const satirSayisi = Math.ceil(satir.ids.length / satir.sutun);
  let y = satirSayisi * (satir.yukseklik + 4) + 2;
  if (satir.note) {
    doc.setFontSize(7.5);
    doc.setFont(FONT, "normal");
    y += doc.splitTextToSize(satir.note, genislik).length * 3.8 + 2;
  }
  return y;
}

function gorsellerCiz(
  doc: JsPDFType,
  satir: { ids: string[]; sutun: number; yukseklik: number; note?: string },
  x: number,
  yBaslangic: number,
  genislik: number
) {
  const hucreGenislik = genislik / satir.sutun;
  let y = yBaslangic;
  satir.ids.forEach((id, i) => {
    const veri = BELGE_GORSELLERI[id];
    if (!veri) return;
    const sutunNo = i % satir.sutun;
    if (sutunNo === 0 && i > 0) y += satir.yukseklik + 4;
    const ozellik = doc.getImageProperties
      ? doc.getImageProperties(veri)
      : { width: 1, height: 1 };
    const oran = ozellik.width / ozellik.height || 1;
    let h = satir.yukseklik;
    let w = h * oran;
    if (w > hucreGenislik - 4) {
      w = hucreGenislik - 4;
      h = w / oran;
    }
    const gx = x + sutunNo * hucreGenislik + (hucreGenislik - w) / 2;
    const gy = y + (satir.yukseklik - h) / 2;
    try {
      doc.addImage(veri, "JPEG", gx, gy, w, h);
    } catch {
      /* görsel eklenemezse belge yine üretilsin */
    }
  });
  if (satir.note) {
    y += satir.yukseklik + 5;
    doc.setFontSize(7.5);
    doc.setFont(FONT, "normal");
    doc.setTextColor(110, 110, 110);
    doc.text(doc.splitTextToSize(satir.note, genislik), x, y);
    doc.setTextColor(0, 0, 0);
  }
}

// Tablo çerçevesinin alt çizgisi ile altındaki metnin harf üstleri
// arasında en az ~5 mm (yarım santim) boşluk kalacak şekilde ayarlanmıştır.
// Metin satırları taban çizgisinden çizildiği için (9,5 pt'de harf üstü
// taban çizgisinin ~3 mm üstünde) ek boşluk buna göre hesaplanır.
// tabloYuksekligiHesapla tablonun altına zaten 2 mm bırakır.
const TABLO_SONRASI_METIN_BOSLUGU = 6.2; // 2 + 6,2 − ~3,1 (harf üstü) ≈ 5 mm
const TABLO_SONRASI_ALTBASLIK_BOSLUGU = 1.6; // başlık çubuğu y−3,2'den başlar: 2 + 4,6 − 3,2 + 1,6 = 5 mm
/** Tablodan hemen sonra metin (paragraf, not, madde, alt başlık) geliyorsa
 *  araya boşluk satırı ekler. Sayfalama ve çizim aynı satırı kullandığı
 *  için ikisi tutarlı kalır; sayfa başına denk gelen boşluk atılır. */
function tabloSonrasiBosluklariEkle(satirlar: Satir[]): Satir[] {
  const sonuc: Satir[] = [];
  satirlar.forEach((satir, i) => {
    sonuc.push(satir);
    const sonraki = satirlar[i + 1];
    if (satir.tur !== "tablo" || !sonraki) return;
    if (sonraki.tur === "paragraf" || sonraki.tur === "not" || sonraki.tur === "madde") {
      sonuc.push({ tur: "bosluk", mm: TABLO_SONRASI_METIN_BOSLUGU });
    } else if (sonraki.tur === "altbaslik") {
      sonuc.push({ tur: "bosluk", mm: TABLO_SONRASI_ALTBASLIK_BOSLUGU });
    }
  });
  return sonuc;
}

/** Bölüm başlığı satır aralığı (10,5 pt kalın, birden çok satıra kırıldığında). */
const ALTBASLIK_SATIR_ARALIGI = 4.8;
/** Bölüm başlığını sol vurgu çubuğundan sonraki genişliğe sığacak şekilde
 *  satırlara böler — uzun başlıklar sayfa/çerçeve dışına taşmasın. */
function altbaslikSatirlari(doc: JsPDFType, metin: string, genislik: number): string[] {
  doc.setFontSize(10.5);
  doc.setFont(FONT, "bold");
  const satirlar: string[] = doc.splitTextToSize(metin, genislik - 3.5);
  doc.setFont(FONT, "normal");
  return satirlar;
}

function satirYuksekligi(doc: JsPDFType, satir: Satir, genislik: number): number {
  if (satir.tur === "bosluk") return satir.mm;
  if (satir.tur === "gorseller") return gorsellerYuksekligiHesapla(doc, satir, genislik);
  if (satir.tur === "dinamikGorsel") return dinamikGorselYuksekligiHesapla(satir, genislik);
  if (satir.tur === "tablo") return tabloYuksekligiHesapla(doc, satir, genislik);
  if (satir.tur === "altbaslik") {
    const ekSatir = altbaslikSatirlari(doc, satir.metin, genislik).length - 1;
    return SATIR_YUKSEKLIGI.altbaslik + 2 + ALTBASLIK_ON_BOSLUK + ekSatir * ALTBASLIK_SATIR_ARALIGI;
  }
  return SATIR_YUKSEKLIGI[satir.tur];
}

/** Dinamik görselin genişlik sınırına göre (oranı bozmadan) kaplayacağı
 *  yüksekliği hesaplar; satir.yukseklikMm verilmişse ve daha küçükse o
 *  kullanılır (taşma olmaz, sadece küçültme yönünde etkili olur). */
function dinamikGorselYuksekligiHesapla(
  satir: Extract<Satir, { tur: "dinamikGorsel" }>,
  genislik: number
): number {
  const genislikSiniriyleYukseklik = genislik / satir.enBoyOrani;
  const yukseklik = satir.yukseklikMm
    ? Math.min(satir.yukseklikMm, genislikSiniriyleYukseklik)
    : genislikSiniriyleYukseklik;
  return yukseklik + (satir.note ? 9 : 0);
}

/** Bir tablo satırını, mevcut sayfada kalan boşluğa göre ikiye böler:
 *  sığan kadar satır ilk parçada kalır, kalanı (aynı başlıklarla, sayfa
 *  başında tekrar) ikinci parçaya devreder. En az başlık + 1 veri satırı
 *  sığmıyorsa ya da bölmeye gerek yoksa (zaten tamamı sığıyor) null
 *  döner — bu durumda çağıran taraf eski (tabloyu bölmeden bir sonraki
 *  sayfaya atma) davranışına düşer. */
function tabloyuBol(
  doc: JsPDFType,
  tablo: Extract<Satir, { tur: "tablo" }>,
  genislik: number,
  kalanBosluk: number
): { ilkParca: Satir; kalanParca: Satir } | null {
  const kolonSayisi = (tablo.headers || tablo.rows[0] || []).length;
  const kolonGenislikleri = tabloKolonGenislikleri(genislik, kolonSayisi, tablo.colWidths);

  let yukseklik = 0;
  if (tablo.headers) {
    const satirSayilari = tablo.headers.map(
      (h, i) => tabloHucreSatirlari(doc, h, kolonGenislikleri[i], 7.5, true).length
    );
    yukseklik += Math.max(...satirSayilari) * TABLO_SATIR_YUKSEKLIGI + TABLO_PADDING * 2;
  }

  let bolunecekIndex = -1;
  for (let i = 0; i < tablo.rows.length; i++) {
    const satirSayilari = tablo.rows[i].map(
      (hucre, j) => tabloHucreSatirlari(doc, hucre, kolonGenislikleri[j], 8, false).length
    );
    const rowYukseklik = Math.max(...satirSayilari) * TABLO_SATIR_YUKSEKLIGI + TABLO_PADDING * 2;
    // tabloYuksekligiHesapla tablonun altına 2 mm boşluk ekler; ilk parça
    // da bu boşlukla birlikte sığmalı.
    if (yukseklik + rowYukseklik + 2 > kalanBosluk) break;
    yukseklik += rowYukseklik;
    bolunecekIndex = i;
  }

  if (bolunecekIndex < 0) return null; // başlık + 1 satır bile sığmıyor
  if (bolunecekIndex === tablo.rows.length - 1) {
    // Tüm satırlar sığıyor; tablo notu da sığıyorsa bölmeye gerek yok.
    // Not sığmıyorsa son satır notla birlikte sonraki sayfaya devreder
    // (not kalanParca'da kalır), böylece not imza alanına taşmaz.
    if (!tablo.note || tabloYuksekligiHesapla(doc, tablo, genislik) <= kalanBosluk) return null;
    if (bolunecekIndex === 0) return null;
    bolunecekIndex -= 1;
  }

  return {
    ilkParca: {
      tur: "tablo",
      headers: tablo.headers,
      rows: tablo.rows.slice(0, bolunecekIndex + 1),
      colWidths: tablo.colWidths,
    },
    kalanParca: {
      tur: "tablo",
      headers: tablo.headers,
      rows: tablo.rows.slice(bolunecekIndex + 1),
      note: tablo.note,
      colWidths: tablo.colWidths,
    },
  };
}

function sayfalaraBol(
  doc: JsPDFType,
  satirlar: Satir[],
  headerAlt: number
): Satir[][] {
  const genislik = W - 2 * M;
  const kullanilabilirYukseklik = FOOTER_UST - headerAlt;
  const sayfalar: Satir[][] = [];
  let mevcutSayfa: Satir[] = [];
  let mevcutYukseklik = 0;

  // satirlar parametresi değiştirilmez; bölünen tablo parçaları bu
  // kopyaya (kuyruk) eklenir.
  const kuyruk: Satir[] = [...satirlar];

  while (kuyruk.length > 0) {
    const satir = kuyruk.shift()!;
    const kendiYuksekligi = satirYuksekligi(doc, satir, genislik);
    const kalanBoslukBu = kullanilabilirYukseklik - mevcutYukseklik;

    // Tablo sonrası boşluk: sayfa başına düşüyorsa ya da sayfada yer
    // kalmadıysa gereksizdir (sonraki satır zaten yeni sayfada başlar).
    if (satir.tur === "bosluk") {
      if (mevcutSayfa.length > 0 && kendiYuksekligi <= kalanBoslukBu) {
        mevcutSayfa.push(satir);
        mevcutYukseklik += kendiYuksekligi;
      }
      continue;
    }

    // Dul/yetim önleme + boş sayfa önleme: bir altbaşlığın hemen ardından
    // gelen tablo mevcut sayfaya toplu sığmıyorsa, önce tabloyu BÖLMEYİ
    // dene (başlık + sığan kadar satır burada kalsın, kalanı devam
    // sayfasında kendi başlığıyla sürsün). Bu, önceki sayfanın yarı boş
    // kalıp bölümün neredeyse boş bir sayfada başlamasını önler.
    if (satir.tur === "altbaslik") {
      const sonraki = kuyruk[0];
      if (sonraki && sonraki.tur === "tablo") {
        const toplam = kendiYuksekligi + satirYuksekligi(doc, sonraki, genislik);
        if (toplam > kalanBoslukBu && mevcutSayfa.length > 0) {
          const tabloIcinKalanBosluk = kalanBoslukBu - kendiYuksekligi;
          const bolunmus =
            tabloIcinKalanBosluk > 0 ? tabloyuBol(doc, sonraki, genislik, tabloIcinKalanBosluk) : null;
          if (bolunmus) {
            kuyruk.shift(); // orijinal (bölünmemiş) tabloyu kuyruktan çıkar
            mevcutSayfa.push(satir);
            mevcutYukseklik += kendiYuksekligi;
            mevcutSayfa.push(bolunmus.ilkParca);
            sayfalar.push(mevcutSayfa);
            mevcutSayfa = [];
            mevcutYukseklik = 0;
            kuyruk.unshift(bolunmus.kalanParca);
            continue;
          }
          // Bölme mümkün değilse (başlık + 1 satır bile sığmıyor): eski
          // davranışa dön — başlık + tablo birlikte sonraki sayfaya gider.
          sayfalar.push(mevcutSayfa);
          mevcutSayfa = [];
          mevcutYukseklik = 0;
          mevcutSayfa.push(satir);
          mevcutYukseklik += kendiYuksekligi;
          continue;
        }
      }
    }

    // Bağımsız (bir altbaşlığa hemen bağlı olmayan) büyük tablo: kalan
    // boşluğa sığmıyorsa bölmeyi dene. Sayfa BOŞ olsa da denenir: önceki
    // sayfadan devreden tablo parçası (kalanParca) tek sayfadan da uzunsa
    // yeniden bölünmeli — aksi halde imza tablosunun üstüne taşıyordu.
    if (satir.tur === "tablo" && kendiYuksekligi > kalanBoslukBu) {
      const bolunmus = tabloyuBol(doc, satir, genislik, kalanBoslukBu);
      if (bolunmus) {
        mevcutSayfa.push(bolunmus.ilkParca);
        sayfalar.push(mevcutSayfa);
        mevcutSayfa = [];
        mevcutYukseklik = 0;
        kuyruk.unshift(bolunmus.kalanParca);
        continue;
      }
    }

    // Genel kural: dul/yetim başlık önleme (başlık + bir sonraki satırın
    // TOPLAM yüksekliğiyle sığma kontrolü).
    let kontrolYuksekligi = kendiYuksekligi;
    if (satir.tur === "altbaslik") {
      const sonraki = kuyruk[0];
      if (sonraki && sonraki.tur !== "altbaslik") {
        kontrolYuksekligi += satirYuksekligi(doc, sonraki, genislik);
      }
    }

    if (mevcutYukseklik + kontrolYuksekligi > kullanilabilirYukseklik && mevcutSayfa.length > 0) {
      sayfalar.push(mevcutSayfa);
      mevcutSayfa = [];
      mevcutYukseklik = 0;
    }
    mevcutSayfa.push(satir);
    mevcutYukseklik += kendiYuksekligi;
  }
  if (mevcutSayfa.length > 0) sayfalar.push(mevcutSayfa);
  return sayfalar.length > 0 ? sayfalar : [[]];
}

// Belge adının orta sütunda kaç satıra sarılacağını ölçüp başlık kutusunun
// gerçek yüksekliğini (ve dolayısıyla içeriğin başlayacağı Y konumunu)
// hesaplar. Bu, uzun belge adlarının kutu dışına taşmasını önler.
function baslikYuksekligiHesapla(doc: JsPDFType, belgeAdi: string): { yukseklik: number; adLines: string[] } {
  const ortaGenislik = W - 2 * M - 38 - 45 - 6;
  doc.setFontSize(9.5);
  doc.setFont(FONT, "bold");
  const adLines: string[] = doc.splitTextToSize(belgeAdi, ortaGenislik);
  const tabanYukseklik = 24; // logo/sağ blok için asgari
  const adBlokYuksekligi = 9 + adLines.length * 4.8 + 3;
  return { yukseklik: Math.max(tabanYukseklik, adBlokYuksekligi), adLines };
}

function baslikTablosuCiz(
  doc: JsPDFType,
  firmAdi: string,
  code: string,
  belgeAdi: string,
  sablon: BelgeSablonu,
  logo: LogoData,
  bugun: string,
  sayfaNo: number,
  toplamSayfa: number,
  yukseklik: number,
  adLines: string[],
  sayfaEtiketi?: string,
  /** Orta hücrede belge adının altına, ayrı satırda yazılacak bölüm adı (ör. K3 2. sayfa "GÖNDEREN KONTROL DÖKÜMANI"). */
  altSatir?: string
) {
  // Başlık kutusu, dış çerçeveyle BİTİŞİK olmalı (EK-3 şablonu): sol, üst
  // ve sağ kenarları çerçevenin kenarlarıyla çakışır, alt kenarı da içerik
  // alanını ayıran çizgi olur. Önceden M (=12.4) kullanılıyordu; çerçeve
  // 8.5'ten başladığı için başlık kutusu çerçevenin içinde 3.9mm boşlukla
  // yüzüyordu.
  const solKenar = CERCEVE_KENAR;
  const kutuGenislik = W - 2 * CERCEVE_KENAR;
  const ustY = CERCEVE_KENAR;

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(solKenar, ustY, kutuGenislik, yukseklik);
  doc.line(solKenar + 38, ustY, solKenar + 38, ustY + yukseklik);
  doc.line(W - solKenar - 45, ustY, W - solKenar - 45, ustY + yukseklik);

  // Orta hücreyi ikiye ayıran yatay çizgi (EK-3 şablonu):
  // üstte "Doküman Türü", altta "Dokümanın Adı".
  // KONTROL FORMU türünde tür yazısı basılmadığı için (belge adı zaten
  // "... Kontrol Formu" içerir) ayırıcı çizgi de çizilmez.
  const ortaAyirici = ustY + yukseklik / 2;
  if (sablon.docType !== "KONTROL FORMU" || altSatir) {
    doc.line(solKenar + 38, ortaAyirici, W - solKenar - 45, ortaAyirici);
  }

  // Sağ hücre 4 eşit satıra bölünür: Doküman No / Yayın Tarihi /
  // Revizyon No-Tarihi / Sayfa No
  const sagSatirY = yukseklik / 4;
  for (let i = 1; i < 4; i++) {
    doc.line(W - solKenar - 45, ustY + sagSatirY * i, W - solKenar, ustY + sagSatirY * i);
  }

  // Sol: logo / firma adı
  if (logo) {
    try {
      // Sol hücre 38 mm genişliğinde; 2,5 mm kenar boşluğu bırakılır.
      // Yükseklik hücreyle sınırlı, ayrıca 22 mm ile tavanlanır (belge adı
      // uzayıp kutu büyüdüğünde logo orantısız büyümesin).
      const kenar = 2.5;
      const alanG = 38 - 2 * kenar;
      const alanY = Math.min(yukseklik - 2 * kenar, 22);
      const box = logoAlanaSigdir(
        logo.enBoyOrani,
        solKenar + kenar,
        ustY + kenar,
        alanG,
        alanY
      );
      doc.addImage(logo.data, logo.fmt, box.x, box.y, box.w, box.h, undefined, "FAST");
    } catch {
      /* yoksay */
    }
  } else {
    doc.setFontSize(7);
    doc.setFont(FONT, "bold");
    const firmLines = doc.splitTextToSize(firmAdi, 34);
    doc.text(firmLines, solKenar + 2, ustY + yukseklik / 2 - (firmLines.length - 1) * 2);
  }

  // Orta: doküman türü + belge adı (dikey ortalanmış).
  // KONTROL FORMU türünde tür yazısı basılmaz (belge adı zaten "... Kontrol
  // Formu" içerir); belge adı kutu içinde dikey ortalanır.
  const ortaX = solKenar + 38 + (kutuGenislik - 38 - 45) / 2;
  const turuGoster = sablon.docType !== "KONTROL FORMU";
  if (altSatir) {
    // Üst satır: belge adı, alt satır: bölüm adı (her biri kendi yarısında dikey ortalı)
    doc.setFontSize(10);
    doc.setFont(FONT, "bold");
    doc.setTextColor(...RENK_VURGU);
    const ustBlok = adLines.length * 4.2;
    doc.text(adLines, ortaX, ustY + yukseklik / 4 - ustBlok / 2 + 3.2, { align: "center" });
    doc.setTextColor(0, 0, 0);
    doc.setFontSize(10.5);
    const altLines: string[] = doc.splitTextToSize(altSatir, kutuGenislik - 38 - 45 - 6);
    const altBlok = altLines.length * 4.4;
    doc.text(altLines, ortaX, ortaAyirici + yukseklik / 4 - altBlok / 2 + 3.4, { align: "center" });
  } else if (turuGoster) {
    // Üst yarı: doküman türü (yarı yüksekliğin ortasına hizalı)
    doc.setFontSize(12);
    doc.setFont(FONT, "bold");
    doc.setTextColor(...RENK_VURGU);
    doc.text(sablon.docType, ortaX, ustY + yukseklik / 4 + 2, { align: "center" });
    doc.setTextColor(0, 0, 0);

    // Alt yarı: belge adı (çok satırlı olabilir, blok olarak ortalanır)
    doc.setFontSize(9.5);
    doc.setFont(FONT, "bold");
    const adBlok = adLines.length * 4.2;
    const adY = ortaAyirici + yukseklik / 4 - adBlok / 2 + 3;
    doc.text(adLines, ortaX, adY, { align: "center" });
  } else {
    doc.setFontSize(11);
    doc.setFont(FONT, "bold");
    doc.setTextColor(...RENK_VURGU);
    const adBlokYuksekligi = adLines.length * 4.8;
    const adBaslangicY = ustY + yukseklik / 2 - adBlokYuksekligi / 2 + 3.4;
    doc.text(adLines, ortaX, adBaslangicY, { align: "center" });
    doc.setTextColor(0, 0, 0);
  }

  // Sağ: doküman no / tarihler / sayfa no
  doc.setFontSize(7);
  doc.setFont(FONT, "normal");
  const sagX = W - solKenar - 43;
  // Doküman numarası kurum önekiyle yazılır: TMGDK-P1, TMGDK-L1 gibi
  // (referans TMGDK belgelerindeki numaralandırma standardı).
  // Her metin kendi satırının dikey ortasına hizalanır (+1.2 ≈ font yarısı)
  const sagMetinY = (satirIndex: number) =>
    ustY + sagSatirY * satirIndex + sagSatirY / 2 + 1.2;
  doc.text(`Doküman No: ${dokumanNo(code)}`, sagX, sagMetinY(0));
  doc.text(`Yayın Tarihi: ${sablon.yayinTarihi}`, sagX, sagMetinY(1));
  doc.text(`Revizyon Tarihi: ${bugun}`, sagX, sagMetinY(2));
  doc.text(
    sayfaEtiketi ?? `Sayfa No: Sayfa ${sayfaNo} / ${toplamSayfa}`,
    sagX,
    sagMetinY(3)
  );
}

function altTabloCiz(
  doc: JsPDFType,
  hazirlayanAdi: string,
  onaylayanAdi: string,
  ustY?: number,
  ozelYukseklik?: number,
  // DENEME KAŞELERİ — Belge Oluştur ekranından geçici olarak yüklenen kaşe
  // görselleri. Sütun bazında basılır; kalıcı olarak hiçbir yere kaydedilmez.
  //   hazirlayan → HAZIRLAYAN sütunu (firmaya atanmış TMGD)
  //   kontrol    → KONTROL EDEN sütunu (TMGD Koordinatörü)
  kaseler?: { hazirlayan?: KaseCizim; kontrol?: KaseCizim }
) {
  const y = ustY ?? ALT_TABLO_UST;
  const yukseklik = ozelYukseklik ?? ALT_TABLO_YUKSEKLIK;
  const kolonGenislik = (W - 2 * M) / 3;

  // KONTROL EDEN kutusu firma/atamadan bağımsız her zaman sabit TMGD Koordinatörü'dür.
  const isimler = [hazirlayanAdi.trim(), "YAKUP ATAŞ", onaylayanAdi.trim()];

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.rect(M, y, W - 2 * M, yukseklik);
  doc.line(M + kolonGenislik, y, M + kolonGenislik, y + yukseklik);
  doc.line(M + kolonGenislik * 2, y, M + kolonGenislik * 2, y + yukseklik);

  // Kaşeler, ilgili sütunda isim ve unvanın ALTINDA kalan imza boşluğuna
  // basılır. İsim/unvan yazısı silinmez; kaşe yazının üzerine binmeyecek
  // şekilde daha küçük ölçekle, çerçeve çizgilerine değmeden yerleştirilir.
  // Sütun indeksi: 0 = HAZIRLAYAN, 1 = KONTROL EDEN.
  const kaseCiz = (kase: KaseCizim | undefined, kolonIndex: number) => {
    if (!kase) return;
    // İsim (y+9.3) ve unvan (y+12.3) satırlarının bittiği nokta; altında
    // kalan bölüm elle imza/kaşe için ayrılmış boşluktur. Satır aralıkları
    // sıkıştırıldığı için bu değer önceki 16.5'ten 14.5'e indi — kaşeye
    // ~2 mm daha fazla dikey alan kalıyor.
    const yaziAlti = 14.5;
    const kenarPay = 2;
    // Kaşe boşluğu doldurmasın, biraz nefes payı bıraksın diye küçültülür.
    // NOT: Bu katsayı yalnızca gerçek ölçüsü BİLİNMEYEN kaşeler içindir.
    // hedefGenislikMm tanımlıysa ölçü zaten fizikseldir; katsayı onu
    // kırpmamalı, sadece kutu sınırları gözetilmelidir.
    const kucultme = 0.88;
    const gercekOlcu = !!kase.hedefGenislikMm;

    const kullanilabilirG =
      (kolonGenislik - kenarPay * 2) * (gercekOlcu ? 1 : kucultme);
    const kullanilabilirY =
      (yukseklik - yaziAlti - kenarPay) * (gercekOlcu ? 1 : kucultme);
    if (kullanilabilirY <= 3) return;

    // Kaşenin gerçek fiziksel genişliği tanımlıysa o ölçü esas alınır;
    // böylece kaşe belgede aslıyla aynı büyüklükte çıkar. Tanımlı değilse
    // boşluğa sığdığı kadar basılır. Her iki durumda da kutu sınırları
    // aşılmaz.
    let kaseG = kase.hedefGenislikMm
      ? Math.min(kase.hedefGenislikMm, kullanilabilirG)
      : kullanilabilirG;
    let kaseY = kaseG / (kase.enBoyOrani || 1);
    if (kaseY > kullanilabilirY) {
      kaseY = kullanilabilirY;
      kaseG = kaseY * (kase.enBoyOrani || 1);
    }
    // Yatayda ilgili kolonun ortası, dikeyde yazı altındaki boşluğun ortası.
    const kolonSol = M + kolonGenislik * kolonIndex;
    const kaseX = kolonSol + (kolonGenislik - kaseG) / 2;
    const boslukYuksekligi = yukseklik - yaziAlti - kenarPay;
    const kaseYPos = y + yaziAlti + (boslukYuksekligi - kaseY) / 2;
    try {
      doc.addImage(kase.data, kase.fmt, kaseX, kaseYPos, kaseG, kaseY, undefined, "FAST");
    } catch {
      // Görsel bozuksa tablo yine de basılsın — kaşe atlanır.
    }
  };

  kaseCiz(kaseler?.hazirlayan, 0);
  kaseCiz(kaseler?.kontrol, 1);

  const basliklar = ["HAZIRLAYAN", "KONTROL EDEN", "ONAYLAYAN"];
  // ONAYLAYAN sütununda unvan, isim girilip girilmediğine göre değişir:
  // isim varsa altına gerçek unvanı olan "Tesis Sorumlusu" yazılır, isim
  // yoksa kutuda yalnızca "Sorumlu Kişi" yer tutucusu kalır.
  const altBasliklar = [
    "Tehlikeli Madde Güvenlik Danışmanı",
    "Tehlikeli Madde Güvenlik Danışmanı Koordinatörü",
    "Sorumlu Kişi",
  ];
  const isimliUnvanlar = [
    altBasliklar[0],
    altBasliklar[1],
    "Tesis Sorumlusu",
  ];

  basliklar.forEach((b, i) => {
    const x = M + kolonGenislik * i + kolonGenislik / 2;
    const isim = isimler[i];

    doc.setFontSize(7.5);
    doc.setFont(FONT, "bold");
    doc.text(b, x, y + 5, { align: "center" });

    if (isim) {
      // İsim varsa: kalın isim satırı ortada, hemen altında kişinin unvanı.
      // Satır aralıkları (5 → 9.3 → 12.3) kaşeye daha fazla dikey alan
      // bırakmak için sıkıştırıldı (önceki: 5 → 10.5 → 14.3).
      doc.setFontSize(7.5);
      doc.setFont(FONT, "bold");
      doc.text(isim.toLocaleUpperCase("tr-TR"), x, y + 9.3, { align: "center", maxWidth: kolonGenislik - 4 });
      doc.setFontSize(6);
      doc.setFont(FONT, "normal");
      doc.text(isimliUnvanlar[i], x, y + 12.3, { align: "center", maxWidth: kolonGenislik - 4 });
    } else {
      // İsim bilinmiyorsa (ör. firmaya TMGD ataması yapılmamış / onaylayan girilmemiş):
      // yalnızca rol adı gösterilir.
      doc.setFontSize(6.5);
      doc.setFont(FONT, "normal");
      doc.text(altBasliklar[i], x, y + 9.3, { align: "center", maxWidth: kolonGenislik - 4 });
    }
  });
}

// ---------------------------------------------------------------------
// KAPAK SAYFASI
//
// Her belgenin ilk sayfası. Referans TMGDK formatına uygun olarak:
//   • üstte standart başlık kutusu (firma logosu + belge adı + doküman no,
//     sayfa alanında "Kapak Sayfası" yazar),
//   • ortada firma unvanı ve belgenin konusu,
//   • altında faaliyet belgesi kapsamı,
//   • en altta HAZIRLAYAN/KONTROL EDEN/ONAYLAYAN tablosu,
//   • sağ alt köşede TMGDK kurumsal logosu ve karekodu bulunur.
//
// Karekod ve TMGDK logosu firmadan bağımsızdır; başka firmaların logoları
// kapakta yer almaz (yalnızca belgenin düzenlendiği firmanın logosu).
// ---------------------------------------------------------------------
function kapakSayfasiCiz(
  doc: JsPDFType,
  firmAdi: string,
  code: string,
  belgeAdi: string,
  sablon: BelgeSablonu,
  logo: LogoData,
  bugun: string,
  faaliyetKapsami: string,
  hazirlayanAdi: string,
  onaylayanAdi: string,
  baslikYukseklik: number,
  adLines: string[],
  // Deneme kaşeleri — HAZIRLAYAN ve KONTROL EDEN kutularına basılır.
  kaseler?: { hazirlayan?: KaseCizim; kontrol?: KaseCizim }
) {
  cerceveCiz(doc);
  baslikTablosuCiz(
    doc,
    firmAdi,
    code,
    belgeAdi,
    sablon,
    logo,
    bugun,
    1,
    1,
    baslikYukseklik,
    adLines,
    "Sayfa No: Kapak Sayfası"
  );

  const genislik = W - 2 * M;
  const ortaX = W / 2;

  // Firma unvanı — sayfanın üst-orta bölümünde, büyük ve kalın
  doc.setFontSize(15);
  doc.setFont(FONT, "bold");
  const unvanSatirlari: string[] = doc.splitTextToSize(
    firmAdi.toLocaleUpperCase("tr-TR"),
    genislik - 20
  );
  let y = 105;
  unvanSatirlari.forEach((satir) => {
    doc.text(satir, ortaX, y, { align: "center" });
    y += 8;
  });

  // Belgenin konusu — madde işaretli, referans belgedeki gibi
  y += 8;
  doc.setFontSize(10.5);
  doc.setFont(FONT, "bold");
  const konu = `${belgeAdi} (${code})`;
  const konuSatirlari: string[] = doc.splitTextToSize(konu, genislik - 24);
  doc.circle(M + 8, y - 1.4, 0.9, "F");
  konuSatirlari.forEach((satir) => {
    doc.text(satir, M + 13, y);
    y += 5.4;
  });

  // Faaliyet belgesi kapsamı
  if (faaliyetKapsami) {
    doc.setFontSize(11);
    doc.setFont(FONT, "bold");
    const kapsamSatirlari: string[] = doc.splitTextToSize(
      `TEHLİKELİ MADDE FAALİYET BELGESİ KAPSAMI: ${faaliyetKapsami.toLocaleUpperCase("tr-TR")}`,
      genislik - 10
    );
    let ky = 205;
    kapsamSatirlari.forEach((satir) => {
      doc.text(satir, ortaX, ky, { align: "center" });
      ky += 6;
    });
  }

  // İmza tablosu (kapakta içerik sayfalarına göre daha yukarıda)
  altTabloCiz(doc, hazirlayanAdi, onaylayanAdi, 218, 42.7, kaseler);

  // Sağ alt köşe: TMGDK kurumsal logosu + karekod
  const qrBoyut = 22;
  const qrX = W - M - qrBoyut;
  const qrY = 263;
  try {
    doc.addImage(SIAM_QR_B64, "PNG", qrX, qrY, qrBoyut, qrBoyut, undefined, "FAST");
  } catch {
    /* karekod eklenemezse belge yine üretilsin */
  }

  const logoYukseklik = 11;
  const logoGenislik = logoYukseklik * SIAM_LOGO_EN_BOY;
  try {
    doc.addImage(
      SIAM_LOGO_B64,
      "JPEG",
      qrX - logoGenislik - 4,
      qrY + (qrBoyut - logoYukseklik) / 2,
      logoGenislik,
      logoYukseklik
    );
  } catch {
    /* logo eklenemezse belge yine üretilsin */
  }
}

/** Başlık tablosuna basılacak, kullanıcının elle belirlediği tarihler
 *  (GG.AA.YYYY). Boş alan varsayılan davranışa döner. */
export type BelgeTarihleri = { yayin?: string; revizyon?: string };

/** "2026-10-28" → "28.10.2026"; geçersiz/boşsa "". */
function isoTarihiTr(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}

/** Elle yayın tarihi girildiyse şablonun sabit yayın tarihini onunla değiştirir
 *  (şablon nesnesinin kendisi DEĞİŞTİRİLMEZ — kopyası döner). */
function yayinTarihiUygula(sablon: BelgeSablonu, tarihler?: BelgeTarihleri): BelgeSablonu {
  return tarihler?.yayin ? { ...sablon, yayinTarihi: tarihler.yayin } : sablon;
}

/** Belge içerik görselleri (~440 KB) — ilk ihtiyaçta dinamik yüklenir. */
let BELGE_GORSELLERI: Record<string, string> = {};
let belgeGorselleriSozu: Promise<void> | null = null;
function belgeGorselleriniYukle(): Promise<void> {
  belgeGorselleriSozu ??= import("@/lib/belgeGorselleri").then((m) => {
    BELGE_GORSELLERI = m.BELGE_GORSELLERI;
  });
  return belgeGorselleriSozu;
}

export async function renderYapilandirilmisBelge(
  doc: JsPDFType,
  firmAdi: string,
  code: string,
  belgeAdi: string,
  sablon: BelgeSablonu,
  logo: LogoData,
  notlar: string,
  hazirlayanAdi: string,
  onaylayanAdi: string,
  faaliyetKapsami: string,
  yatayMi: boolean,
  // Deneme kaşeleri — HAZIRLAYAN ve KONTROL EDEN kutularına basılır.
  kaseler?: { hazirlayan?: KaseCizim; kontrol?: KaseCizim },
  // Kullanıcının elle belirlediği yayın/revizyon tarihleri (varsa).
  tarihler?: BelgeTarihleri
) {
  sablon = yayinTarihiUygula(sablon, tarihler);
  // Belge görselleri ilk ihtiyaçta yüklenir (EmniyetKapsamTaramasi da bu fonksiyonu çağırır).
  await belgeGorselleriniYukle();
  await fontuKaydet(doc);

  // İçerik satırlarının/tablo genişliklerinin hesaplanması (duzMetneCevir,
  // sayfalaraBol, baslikYuksekligiHesapla) belgenin GERÇEK içerik yönüne
  // (yatay/dikey) göre yapılmalı — bu yüzden W/H burada içerik yönüne göre
  // ayarlanır. Kapak sayfası HER ZAMAN dikeydir; kapak çizilirken W/H
  // geçici olarak portrait'e alınır (aşağıda kapakSayfasiCiz çağrısından
  // hemen önce).
  sayfaYonunuAyarla(yatayMi);

  // Başlık tablosundaki "Revizyon Tarihi": elle girildiyse o, yoksa bugün.
  const bugun = tarihler?.revizyon || new Date().toLocaleDateString("tr-TR");
  // İçerik ana başlığında kod ön eki (SA1 — vb.) kullanılmaz; kod zaten
  // başlık kutusundaki "Doküman No" alanında yer alır.
  const tamBaslik = belgeAdi;

  // K2 (Boşaltma Konulu Kontrol Dökümanı), K3 (Gönderen–Paketleyen–
  // Yükleyen–Dolduran Kontrol Dökümanı) ve K4 (ADR Paketleme Kontrol
  // Formu) ÖZEL DURUM: orijinal docx'lerin tasarımı (kendi başlık
  // kutuları, gömülü görseller, tablo hücre birleşimleri) bir mini-
  // renderer (blocks) ile YENİDEN OLUŞTURULMAYA çalışıldığında tasarım
  // bozuluyordu. Bu yüzden hepsi Taşıma Evrakı'ndaki K3 formuyla AYNI
  // yöntemi kullanır: orijinal docx LibreOffice ile PNG'ye çevrilip
  // (k2/k3/k4 FormGorselleri.ts) arka plan olarak basılır — birebir
  // orijinal görünüm. Kapak sayfası standart Belge Oluştur formatında
  // kalır. İçerik sayfalarında da Belge Oluştur'un standart BAŞLIK
  // KUTUSU (Doküman No/Tarih/logo — logo sol üstte) basılır, ama İMZA
  // TABLOSU basılmaz (PNG'nin kendi imza/onay bölümü zaten var, üst
  // üste binmesin diye). PNG, başlık kutusunun ALTINDA kalan alana,
  // EN-BOY ORANI KORUNARAK (bozulmadan) ortalanmış şekilde yerleştirilir.
  if (code === "K2" || code === "K3" || code === "K4") {
    sayfaYonunuAyarla(false); // hepsi her zaman dikey
    const { yukseklik: baslikYukseklik, adLines } = baslikYuksekligiHesapla(doc, belgeAdi);
    kapakSayfasiCiz(
      doc,
      firmAdi,
      code,
      belgeAdi,
      sablon,
      logo,
      bugun,
      faaliyetKapsami,
      hazirlayanAdi,
      onaylayanAdi,
      baslikYukseklik,
      adLines,
      kaseler
    );

    const gorseller: string[] =
      code === "K2"
        ? await import("@/lib/k2FormGorselleri").then((m) => [m.K2_FORM_SAYFA1, m.K2_FORM_SAYFA2])
        : code === "K3"
        ? await import("@/lib/k3FormGorselleri").then((m) => [m.K3_FORM_SAYFA1, m.K3_FORM_SAYFA2])
        : await import("@/lib/k4FormGorselleri").then((m) => [m.K4_FORM_SAYFA1]);

    const toplamSayfa = gorseller.length; // yalnız içerik sayfaları (kapak "Kapak Sayfası"; K1 ve P/T ile aynı)
    const headerAlt = CERCEVE_KENAR + baslikYukseklik + 6;
    const kalanYukseklik = CERCEVE_ALT - headerAlt;
    const kalanGenislik = W - 2 * M;
    // Görselin GERÇEK en-boy oranı kullanılır (K2 görsellerinin üstündeki orijinal başlık kutusu
    // kırpıldığı için artık A4 oranında değil). Bozulmadan sığdırılır; K2 üste, diğerleri ortaya hizalanır.
    const yerlesim = (gorsel: string) => {
      let oran = 210 / 297;
      try {
        const p = doc.getImageProperties(gorsel);
        if (p.width > 0 && p.height > 0) oran = p.width / p.height;
      } catch {
        /* varsayılan A4 oranı */
      }
      if (kalanGenislik / oran <= kalanYukseklik) {
        // genişlik sınırlayıcı — tam genişlik
        const yuk = kalanGenislik / oran;
        return { x: M, y: code === "K2" || code === "K3" || code === "K4" ? headerAlt : headerAlt + (kalanYukseklik - yuk) / 2, w: kalanGenislik, h: yuk };
      }
      // yükseklik sınırlayıcı — tam yükseklik, yatayda ortalı
      const gen = kalanYukseklik * oran;
      return { x: M + (kalanGenislik - gen) / 2, y: headerAlt, w: gen, h: kalanYukseklik };
    };

    gorseller.forEach((gorsel, i) => {
      doc.addPage();
      // K3 / K4 tüm içerik sayfaları: görselden kırpılan alt başlık (K3 "GÖNDEREN KONTROL DÖKÜMANI",
      // K4 "PAKETLEME KAPSAMINDA KONTROLLER") standart başlık kutusunun alt satırına
      const altSatir = code === "K3" ? "GÖNDEREN KONTROL DÖKÜMANI" : code === "K4" ? "PAKETLEME KAPSAMINDA KONTROLLER" : undefined;
      baslikTablosuCiz(doc, firmAdi, code, belgeAdi, sablon, logo, bugun, i + 1, toplamSayfa, baslikYukseklik, adLines, undefined, altSatir);
      const y = yerlesim(gorsel);
      doc.addImage(gorsel, "PNG", y.x, y.y, y.w, y.h, undefined, "FAST");
    });
    return;
  }

  // Ek font varyantları, satırlar ÖLÇÜLMEDEN önce tanıtılır ki kalın/italik
  // kısımların genişliği doğru hesaplansın. Yalnızca gereken varyant yüklenir.
  const blokMetni = JSON.stringify(sablon.blocks);
  const italikGerekli = sablon.blocks.some((b) => b.type === "note") || blokMetni.includes("{i}");
  const italikVar = italikGerekli ? await italikFontuKaydet(doc) : false;
  yukluStiller.italic = italikVar;
  // Kalın italik: {b} ile {i} birlikte ya da italik "note" bloğu içinde {b}
  const kalinItalikGerekli =
    (blokMetni.includes("{i}") && blokMetni.includes("{b}")) ||
    sablon.blocks.some((b) => b.type === "note" && b.text.includes("{b}"));
  yukluStiller.bolditalic = italikVar && kalinItalikGerekli ? await kalinItalikFontuKaydet(doc) : false;
  const satirlar = duzMetneCevir(doc, sablon, tamBaslik);
  if (notlar.trim()) {
    satirlar.push({ tur: "altbaslik", metin: "Ek Notlar" });
    doc.setFontSize(9.5);
    doc.splitTextToSize(notlar.trim(), W - 2 * M).forEach((t: string) =>
      satirlar.push({ tur: "paragraf", metin: t })
    );
  }

  // Başlık kutusu yüksekliği belge adına göre değişir (uzun adlarda taşmayı önler);
  // içerik başlangıç Y'si buna göre dinamik olarak ayarlanır.
  const { yukseklik: baslikYukseklik, adLines } = baslikYuksekligiHesapla(doc, belgeAdi);
  // Başlık kutusu artık CERCEVE_KENAR (8.5) hizasından başlıyor; içerik
  // kutunun alt kenarından sonra makul bir nefes payıyla devam eder.
  const headerAlt = CERCEVE_KENAR + baslikYukseklik + 8;

  const sayfalar = sayfalaraBol(doc, tabloSonrasiBosluklariEkle(satirlar), headerAlt);
  const genislik = W - 2 * M;

  // Orijinal Word belgesindeki tam sayfa özet poster (varsa) önceden
  // getirilir; böylece toplam sayfa sayısı (ve dolayısıyla "Sayfa X/Y"
  // numaralandırması) poster dahil doğru hesaplanır.
  const posterVeri = sablon.posterYolu ? await posterGorseliGetir(sablon.posterYolu) : null;
  const toplamSayfa = sayfalar.length + (posterVeri ? 1 : 0);

  // Kapak sayfası her belgenin ilk sayfasıdır ve HER ZAMAN dikeydir —
  // belge içeriği yatay olsa bile. jsPDF dokümanı zaten portrait
  // başlatıldığı için burada ekstra addPage gerekmez, sadece W/H'yi
  // (içerik hesaplaması için yukarıda yatay ayarlanmışsa) geçici olarak
  // portrait'e geri alıyoruz.
  sayfaYonunuAyarla(false);
  kapakSayfasiCiz(
    doc,
    firmAdi,
    code,
    belgeAdi,
    sablon,
    logo,
    bugun,
    faaliyetKapsami,
    hazirlayanAdi,
    onaylayanAdi,
    baslikYukseklik,
    adLines,
    kaseler
  );

  sayfalar.forEach((sayfaSatirlari, idx) => {
    if (idx === 0 && yatayMi) {
      // İlk içerik sayfasına geçerken belge yataysa sayfa boyutunu da
      // (a4, landscape) fiilen değiştiriyoruz — jsPDF'te sayfa yönü
      // addPage() ile açıkça belirtilmelidir, aksi halde önceki (kapak)
      // sayfanın portrait boyutu korunur.
      doc.addPage("a4", "landscape");
      sayfaYonunuAyarla(true);
    } else {
      doc.addPage(); // sonraki sayfalar mevcut yönü korur
    }

    if (icerikSayfasiCerceveli(code)) cerceveCiz(doc);
    baslikTablosuCiz(doc, firmAdi, code, belgeAdi, sablon, logo, bugun, idx + 1, toplamSayfa, baslikYukseklik, adLines);
    // KONTROL FORMU türünde belgeler kendi içinde (blocks) zaten bir
    // "Onay / Kontrolü Yapan" imza bölümü içerir — sistemin otomatik
    // HAZIRLAYAN/ONAYLAYAN tablosu bu yüzden yalnızca kapak sayfasında
    // basılır, içerik sayfalarında tekrarlanmaz (çift imza alanı olmasın).
    if (sablon.docType !== "KONTROL FORMU") {
      altTabloCiz(doc, hazirlayanAdi, onaylayanAdi, undefined, undefined, kaseler);
    }

    let y = headerAlt;
    for (const satir of sayfaSatirlari) {
      if (satir.tur === "baslik") {
        doc.setFontSize(13);
        doc.setFont(FONT, "bold");
        doc.setTextColor(0, 0, 0);
        doc.text(satir.metin, M, y);
        // başlığın altına ince vurgu çizgisi — sayfaya "tasarlanmış belge" hissi katar
        doc.setDrawColor(...RENK_VURGU);
        doc.setLineWidth(0.6);
        doc.line(M, y + 1.8, M + genislik, y + 1.8);
        y += SATIR_YUKSEKLIGI.baslik + 1;
      } else if (satir.tur === "altbaslik") {
        y += ALTBASLIK_ON_BOSLUK; // bölüm başlığı öncesi ~1 satır nefes boşluğu
        const baslikSatirlari = altbaslikSatirlari(doc, satir.metin, genislik);
        const ekYukseklik = (baslikSatirlari.length - 1) * ALTBASLIK_SATIR_ARALIGI;
        doc.setFillColor(...RENK_VURGU);
        doc.rect(M, y - 3.2, 1.3, 5.4 + ekYukseklik, "F"); // sol vurgu çubuğu
        doc.setFontSize(10.5);
        doc.setFont(FONT, "bold");
        doc.setTextColor(...RENK_VURGU);
        baslikSatirlari.forEach((t, k) => doc.text(t, M + 3.5, y + 1.2 + k * ALTBASLIK_SATIR_ARALIGI));
        doc.setTextColor(0, 0, 0);
        y += SATIR_YUKSEKLIGI.altbaslik + 2 + ekYukseklik;
      } else if (satir.tur === "paragraf") {
        doc.setFontSize(9.5);
        doc.setFont(FONT, "normal");
        if (satir.parcalar) vurguluSatirCiz(doc, satir.parcalar, M, y);
        else doc.text(satir.metin, M, y);
        y += SATIR_YUKSEKLIGI.paragraf;
      } else if (satir.tur === "not") {
        doc.setFontSize(NOT_PUNTO);
        if (satir.parcalar) vurguluSatirCiz(doc, satir.parcalar, M, y);
        else {
          doc.setFont(FONT, italikVar ? "italic" : "normal");
          doc.text(satir.metin, M, y);
        }
        doc.setFont(FONT, "normal");
        y += SATIR_YUKSEKLIGI.not;
      } else if (satir.tur === "bosluk") {
        y += satir.mm;
      } else if (satir.tur === "tablo") {
        tabloCiz(doc, satir, M, y, genislik);
        y += tabloYuksekligiHesapla(doc, satir, genislik);
      } else if (satir.tur === "gorseller") {
        gorsellerCiz(doc, satir, M, y, genislik);
        y += gorsellerYuksekligiHesapla(doc, satir, genislik);
      } else if (satir.tur === "dinamikGorsel") {
        const gy = y;
        const gYukseklik = dinamikGorselYuksekligiHesapla(satir, genislik) - (satir.note ? 9 : 0);
        const gGenislik = gYukseklik * satir.enBoyOrani;
        const gx = M + (genislik - gGenislik) / 2; // ortalanmış
        try {
          doc.addImage(satir.dataUrl, "PNG", gx, gy, gGenislik, gYukseklik, undefined, "FAST");
        } catch {
          /* görsel eklenemezse belge yine üretilsin */
        }
        if (satir.note) {
          doc.setFontSize(7.5);
          doc.setFont(FONT, "normal");
          doc.setTextColor(110, 110, 110);
          doc.text(doc.splitTextToSize(satir.note, genislik), M, gy + gYukseklik + 4);
          doc.setTextColor(0, 0, 0);
        }
        y += dinamikGorselYuksekligiHesapla(satir, genislik);
      } else {
        doc.setFontSize(9.5);
        doc.setFont(FONT, "normal");
        if (satir.parcalar) vurguluSatirCiz(doc, satir.parcalar, M + 2, y);
        else doc.text(satir.metin, M + 2, y);
        y += SATIR_YUKSEKLIGI.madde;
      }
    }
  });

  // Orijinal Word belgesinin sonundaki tam sayfa özet poster (varsa), diğer
  // içerik sayfalarıyla AYNI çerçeve/başlık/imza tablosuyla son sayfa olarak
  // eklenir — böylece Hazırlayan/Onaylayan bilgisi ve sayfa numarası burada
  // da görünür kalır. Görsel, içerik kutusuna ORANI KORUNARAK (taşmadan)
  // sığdırılır.
  if (posterVeri) {
    if (sayfalar.length === 0 && yatayMi) {
      // İçerik hiç yoksa (yalnızca kapak + poster), yukarıdaki forEach hiç
      // çalışmadığı için sayfa hâlâ kapağın portrait boyutunda kalmış
      // olabilir — poster yataysa burada da açıkça landscape'e geçilir.
      doc.addPage("a4", "landscape");
      sayfaYonunuAyarla(true);
    } else {
      doc.addPage(); // önceki (içerik) sayfayla aynı yönü korur
    }
    if (icerikSayfasiCerceveli(code)) cerceveCiz(doc);
    baslikTablosuCiz(doc, firmAdi, code, belgeAdi, sablon, logo, bugun, toplamSayfa, toplamSayfa, baslikYukseklik, adLines);
    if (sablon.docType !== "KONTROL FORMU") {
      altTabloCiz(doc, hazirlayanAdi, onaylayanAdi, undefined, undefined, kaseler);
    }

    const kutuG = genislik;
    const kutuY = FOOTER_UST - headerAlt;
    const oran = posterVeri.width / posterVeri.height;
    let cizimG = kutuG;
    let cizimY = kutuG / oran;
    if (cizimY > kutuY) {
      // Yükseklik kutuya sığmıyor — yüksekliğe göre yeniden ölçekle.
      cizimY = kutuY;
      cizimG = kutuY * oran;
    }
    const x = M + (kutuG - cizimG) / 2;
    const y = headerAlt + (kutuY - cizimY) / 2;
    doc.addImage(posterVeri.dataUrl, "JPEG", x, y, cizimG, cizimY);
  }
}

/** Orijinal belgedeki tam sayfa özet posterini (varsa) getirir ve dataURL +
 *  gerçek piksel boyutlarını döndürür. Poster yüklenemezse null döner —
 *  belge bu durumda posteri olmadan, hatasız üretilmeye devam eder. */
async function posterGorseliGetir(
  yol: string
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  try {
    const res = await fetch(yol);
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
    const { width, height } = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image();
      img.onload = () =>
        resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
      img.onerror = () => resolve({ width: 1, height: 1 });
      img.src = dataUrl;
    });
    return { dataUrl, width, height };
  } catch {
    return null;
  }
}
