"use client";

import DateInput from "@/components/DateInput";
// src/components/AracEvraklari.tsx
//
// ARAÇ EVRAKI OLUŞTUR — Araçlar menüsü altındaki alt sekme.
//
// Kullanıcının paylaştığı örnek belge ("[PLAKA] PLAKALI ARAÇ EVRAKLARI",
// Ek-1..Ek-10) formatında, her araç için TEK bir PDF'te birleştirilmiş
// araç evrakı üretir.
//
// ÇOKLU DOSYA DESTEĞİ (migration 050): her belge türü (Ek-1 TMFB, Ek-2 K1,
// Ek-3..Ek-10 araca özel) BİRDEN FAZLA dosya kabul eder — firm_arac_evrak_
// dosyalari çocuk tablosunda satır başına bir dosya olarak saklanır. PDF
// üretiminde bir türe ait TÜM dosyalar sırayla ayrı sayfa olarak eklenir.
//
// İKİ FARKLI BELGE KATEGORİSİ:
//   - Firma ortak belgeleri (Ek-1 TMFB, Ek-2 K1): vehicle_id NULL, TÜM
//     araçlarda kullanılır.
//   - Araca özel belgeler (Ek-3 Taşıt Kartı, Ek-4 Araç Muayenesi, Ek-5 Araç
//     Ruhsatı, Ek-7 Sigorta-Kasko, Ek-9 SRC5 Belgesi, Ek-10 Taşıma
//     Evrakları): seçilen araca göre ayrı ayrı yüklenir.
//   - Ek-6 (Yazılı Talimat) ve Ek-8 (ADR Çantası İçeriği): TÜM araçlarda
//     ortak, jenerik ADR referans içeriği — hiç yükleme gerektirmez, PDF
//     üretiminde otomatik eklenir (bkz. aracEvrakStatik.ts).

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { authFetch } from "@/lib/supabase/authFetch";
import { hataCevir } from "@/lib/hataCevir";
import { pdfTumSayfalariGorselYap } from "@/lib/pdfSayfaGorseli";
import { useUser } from "@/hooks/useUser";
import { depoDosyasiGetir } from "@/lib/depoOnbellek";
import type { AracEvrakBelgesi, LogoData } from "@/lib/aracEvraklariPdf";
import { dosyaSikistir } from "@/lib/dosyaSikistir";
import { depoImzaliUrl, depoSil, depoYukle } from "@/lib/depo";

type Arac = { id: string; plate_number: string; status?: string | null };

/** Pasif / satılmış araçlar (bildirimlere dahil değil; listede soluk gösterilir). */
const PASIF_DURUM: Record<string, string> = { inactive: "Pasif", passive: "Pasif", sold: "Satıldı" };
const aracPasifMi = (a?: Arac | null) => !!a && !!a.status && a.status in PASIF_DURUM;

type BelgeDosyasi = {
  id: string;
  file_path: string;
  file_name: string;
  /** Belgenin son geçerlilik tarihi (YYYY-MM-DD). null = takip edilmiyor. */
  gecerlilik_tarihi: string | null;
};

/** Veritabanından okunan ham dosya satırı. */
type DosyaSatiri = {
  id: string;
  belge_turu: string;
  file_path: string;
  file_name: string;
  gecerlilik_tarihi: string | null;
};

const ORTAK_BELGE_TURLERI = [
  { anahtar: "tmfb", ekNo: 1, baslik: "Tehlikeli Madde Faaliyet Belgesi (TMFB)" },
  { anahtar: "k1", ekNo: 2, baslik: "K1/K2 Taşıma Yetki Belgesi" },
] as const;
type OrtakBelgeTuru = (typeof ORTAK_BELGE_TURLERI)[number]["anahtar"];

/**
 * MSDS/SDS RAPORU — firma ortak (tüm araçlarda kullanılır, vehicle_id NULL,
 * belge_turu "msds"). Diğer eklerden farkı:
 *   - Ek numarası, kapak listesi satırı ve sayfa başlığı YOKTUR.
 *   - Yüklenen tüm MSDS'lerin TÜM SAYFALARI (PDF ise her sayfa) PDF'in en
 *     sonuna, tam sayfa olarak doğrudan eklenir.
 *   - Belge Takip → "MSDS/SDS Raporu" (AS8) satırına yüklenmiş dosyalar da
 *     otomatik olarak dahil edilir (aynı dosya iki kez basılmaz).
 */
const MSDS_TURU = "msds";
const MSDS_BASLIK = "MSDS/SDS Raporu";
type YuklenebilirOrtakTur = OrtakBelgeTuru | typeof MSDS_TURU;
/** Belge Takip AS8'den gelen (salt okunur) dosya. */
type BelgeTakipDosyasi = { id: string; file_path: string; file_name: string };

const ARAC_BELGE_SLOTLARI = [
  { anahtar: "tasit_karti", ekNo: 3, baslik: "Taşıt Kartı" },
  { anahtar: "arac_muayene", ekNo: 4, baslik: "Araç Muayenesi" },
  { anahtar: "arac_ruhsat", ekNo: 5, baslik: "Araç Ruhsatı" },
  { anahtar: "sigorta_kasko", ekNo: 7, baslik: "Araç Sigorta -KASKO-Tehlikeli Madde Mali Sorumluluk Sigortası(TMMS)" },
  { anahtar: "src5_belgesi", ekNo: 9, baslik: "SRC5 Belgeli Şoför Sertifikası" },
  { anahtar: "tasima_evraklari", ekNo: 10, baslik: "Karayolu İle Atık Taşıma Aracı Uygunluk Belgesi" },
] as const;

/**
 * Ek-10'a hangi belgenin konulduğu firmadan firmaya değişiyor: kimi araçta
 * atık taşıma uygunluk belgesi, kimi araçta ADR uygunluk/muayene belgesi
 * yükleniyor. Başlık bu yüzden seçilebilir; seçim hem kapak sayfasındaki
 * "Doküman İçeriği" listesine hem de Ek-10 sayfa başlığına yansır.
 */
const EK10_SECENEKLERI = [
  { deger: "atik", baslik: "Karayolu İle Atık Taşıma Aracı Uygunluk Belgesi" },
  { deger: "adr", baslik: "ADR Uygunluk - ADR Muayeneleri" },
] as const;
type Ek10Secenek = (typeof EK10_SECENEKLERI)[number]["deger"];
type AracBelgeAnahtari = (typeof ARAC_BELGE_SLOTLARI)[number]["anahtar"];

/** Kalan gün rozetini gösterir (kırmızı: geçmiş, amber: 45 güne kadar). */
function GecerlilikRozeti({ tarih }: { tarih: string }) {
  const bugun = new Date();
  bugun.setHours(0, 0, 0, 0);
  const son = new Date(tarih + "T00:00:00");
  const gun = Math.round((son.getTime() - bugun.getTime()) / 86400000);

  const metin =
    gun < 0 ? `${Math.abs(gun)} gün geçti` : gun === 0 ? "Bugün doluyor" : `${gun} gün kaldı`;
  const sinif =
    gun < 0
      ? "bg-red-100 text-red-700"
      : gun <= 45
        ? "bg-amber-100 text-amber-700"
        : "bg-gray-100 text-gray-500";
  return (
    <span className={`px-1.5 py-0.5 rounded whitespace-nowrap ${sinif}`}>{metin}</span>
  );
}

/**
 * Tek bir belge türünün satırı: başlık, yükleme/tarama düğmeleri ve
 * yüklenmiş dosyaların listesi.
 *
 * ÖNEMLİ: Bu bileşen MODÜL seviyesinde tanımlıdır. Önceden AracEvraklari'nin
 * İÇİNDE tanımlıydı; her render'da yeni bir bileşen türü üretildiği için
 * React alt ağacı söküp yeniden kuruyordu. Bunun görünen sonucu, tarih
 * alanının takvimi açılır açılmaz kapanmasıydı. Dışarı alınınca bileşen
 * kimliği sabitlendi ve sorun ortadan kalktı.
 */
function BelgeSatiri({
  baslik,
  dosyalar,
  onYukle,
  onSil,
  onMobilTara,
  canWrite,
  tarayiciYapilandirilmis,
  belgeGoruntule,
  gecerlilikGuncelle,
  gecerlilikGoster = true,
}: {
  baslik: string;
  dosyalar: BelgeDosyasi[];
  onYukle: (files: FileList) => void;
  onSil: (dosya: BelgeDosyasi) => void;
  /** Verilirse ve tarayici_ios yapılandırılmışsa "📷 Mobilden Tara" butonu gösterilir. */
  onMobilTara?: () => void;
  canWrite: boolean;
  tarayiciYapilandirilmis: boolean;
  belgeGoruntule: (yol: string) => void;
  gecerlilikGuncelle: (dosya: BelgeDosyasi, yeniTarih: string) => void;
  /** false ise "Geçerlilik" tarih alanı gösterilmez (ör. Ek-11 MSDS/SDS Raporu). */
  gecerlilikGoster?: boolean;
}) {
  return (
    <div className="py-2 px-3 border rounded-lg bg-white">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{baslik}</span>
        <div className="flex items-center gap-2 text-xs shrink-0">
          {canWrite && (
            <label className="inline-flex items-center gap-1 text-blue-600 hover:underline cursor-pointer">
              📎 {dosyalar.length > 0 ? "Dosya Ekle" : "Yükle"}
              <input
                type="file"
                accept="image/*,.pdf"
                multiple
                className="hidden"
                onChange={(e) => {
                  const files = e.target.files;
                  if (files && files.length > 0) onYukle(files);
                  e.target.value = "";
                }}
              />
            </label>
          )}
          {onMobilTara && tarayiciYapilandirilmis && canWrite && (
            <button
              type="button"
              onClick={onMobilTara}
              title="Telefon kamerasıyla tara — belge otomatik PDF olarak buraya eklenir"
              className="text-gray-500 hover:underline"
            >
              📷 Mobilden Tara
            </button>
          )}
        </div>
      </div>

      {dosyalar.length > 0 && (
        <div className="mt-2 space-y-1">
          {dosyalar.map((d) => (
            <div key={d.id} className="text-xs bg-gray-50 rounded px-2 py-1">
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => belgeGoruntule(d.file_path)}
                  className="text-blue-600 hover:underline truncate max-w-[220px] text-left"
                  title={d.file_name}
                >
                  📄 {d.file_name}
                </button>
                {canWrite && (
                  <button
                    type="button"
                    onClick={() => onSil(d)}
                    className="text-red-500 hover:text-red-700 ml-2 shrink-0"
                    title="Kaldır"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* GEÇERLİLİK TARİHİ — dolu olduğunda bu belge, gösterge
                  paneli ve bildirim zilindeki süre uyarılarına firma
                  adıyla birlikte girer. Boş bırakılırsa takip edilmez. */}
              {gecerlilikGoster && (
              <div className="mt-1 flex items-center gap-2">
                <span className="text-gray-500 shrink-0">Geçerlilik:</span>
                <DateInput
                  value={d.gecerlilik_tarihi ?? ""}
                  disabled={!canWrite}
                  onChange={(deger) => gecerlilikGuncelle(d, deger)}
                  className="text-xs"
                />
                {d.gecerlilik_tarihi && (
                  <GecerlilikRozeti tarih={d.gecerlilik_tarihi} />
                )}
              </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function bugununTarihi(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

export default function AracEvraklari({
  firmId,
  firmaAdi,
  preselectVehicleId,
}: {
  firmId: string;
  firmaAdi: string;
  /** Mobilden Tara dönüşünde önceden seçili gösterilecek araç ID'si. */
  preselectVehicleId?: string;
}) {
  const [araclar, setAraclar] = useState<Arac[]>([]);
  const [secilenAracId, setSecilenAracId] = useState<string>("");
  // Firma ortak belgeler: anahtar -> dosya listesi (birden fazla olabilir)
  const [ortakDosyalar, setOrtakDosyalar] = useState<Record<OrtakBelgeTuru, BelgeDosyasi[]>>({
    tmfb: [],
    k1: [],
  });
  // Araca özel belgeler: anahtar -> dosya listesi (seçili araca ait)
  const [aracDosyalar, setAracDosyalar] = useState<Record<AracBelgeAnahtari, BelgeDosyasi[]>>({
    tasit_karti: [],
    arac_muayene: [],
    arac_ruhsat: [],
    sigorta_kasko: [],
    src5_belgesi: [],
    tasima_evraklari: [],
  });
  // MSDS/SDS Raporu: bu pencereden yüklenenler + Belge Takip AS8 dosyaları
  const [msdsDosyalar, setMsdsDosyalar] = useState<BelgeDosyasi[]>([]);
  const [belgeTakipMsds, setBelgeTakipMsds] = useState<BelgeTakipDosyasi[]>([]);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [hazirlayanAdi, setHazirlayanAdi] = useState("");
  const { canWrite } = useUser();

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  // Ek-10 başlığı — kullanıcı seçimine göre PDF'e yansır.
  const [ek10Secenek, setEk10Secenek] = useState<Ek10Secenek>("atik");
  const [error, setError] = useState("");
  const [mesaj, setMesaj] = useState("");

  const ortakDosyalariYukle = useCallback(async () => {
    const { data, error: err } = await supabase
      .from("firm_arac_evrak_dosyalari")
      .select("id, belge_turu, file_path, file_name, gecerlilik_tarihi")
      .eq("firm_id", firmId)
      .is("vehicle_id", null)
      .order("created_at");
    if (err) return;
    const gruplu: Record<OrtakBelgeTuru, BelgeDosyasi[]> = { tmfb: [], k1: [] };
    const msds: BelgeDosyasi[] = [];
    for (const row of (data as DosyaSatiri[]) || []) {
      if (row.belge_turu === MSDS_TURU) {
        msds.push({
          id: row.id,
          file_path: row.file_path,
          file_name: row.file_name,
          gecerlilik_tarihi: row.gecerlilik_tarihi ?? null,
        });
      } else if (row.belge_turu === "tmfb" || row.belge_turu === "k1") {
        gruplu[row.belge_turu].push({
          id: row.id,
          file_path: row.file_path,
          file_name: row.file_name,
          gecerlilik_tarihi: row.gecerlilik_tarihi ?? null,
        });
      }
    }
    setOrtakDosyalar(gruplu);
    setMsdsDosyalar(msds);
  }, [firmId]);

  /** Belge Takip → "MSDS/SDS Raporu" (AS8) dosyaları: çoklu ek tablosu
   *  (firm_belge_dosyalari) + eski tek dosya alanı (firm_belgeleri.file_path). */
  const belgeTakipMsdsYukle = useCallback(async () => {
    const [ekRes, eskiRes] = await Promise.all([
      supabase
        .from("firm_belge_dosyalari")
        .select("id, file_path, file_name")
        .eq("firm_id", firmId)
        .eq("code", "AS8")
        .order("uploaded_at", { ascending: true }),
      supabase
        .from("firm_belgeleri")
        .select("id, file_path")
        .eq("firm_id", firmId)
        .eq("code", "AS8")
        .not("file_path", "is", null),
    ]);
    const liste: BelgeTakipDosyasi[] = [];
    const goruldu = new Set<string>();
    for (const r of (ekRes.data as BelgeTakipDosyasi[] | null) || []) {
      if (!goruldu.has(r.file_path)) {
        goruldu.add(r.file_path);
        liste.push(r);
      }
    }
    for (const r of (eskiRes.data as { id: string; file_path: string }[] | null) || []) {
      if (r.file_path && !goruldu.has(r.file_path)) {
        goruldu.add(r.file_path);
        liste.push({ id: r.id, file_path: r.file_path, file_name: r.file_path.split("/").pop() || "MSDS" });
      }
    }
    setBelgeTakipMsds(liste);
  }, [firmId]);

  const aracDosyalariYukle = useCallback(async (vehicleId: string) => {
    const { data, error: err } = await supabase
      .from("firm_arac_evrak_dosyalari")
      .select("id, belge_turu, file_path, file_name, gecerlilik_tarihi")
      .eq("vehicle_id", vehicleId)
      .order("created_at");
    if (err) return;
    const gruplu: Record<AracBelgeAnahtari, BelgeDosyasi[]> = {
      tasit_karti: [], arac_muayene: [], arac_ruhsat: [],
      sigorta_kasko: [], src5_belgesi: [], tasima_evraklari: [],
    };
    for (const row of (data as DosyaSatiri[]) || []) {
      if (row.belge_turu in gruplu) {
        gruplu[row.belge_turu as AracBelgeAnahtari].push({
          id: row.id,
          file_path: row.file_path,
          file_name: row.file_name,
          gecerlilik_tarihi: row.gecerlilik_tarihi ?? null,
        });
      }
    }
    setAracDosyalar(gruplu);
  }, []);

  useEffect(() => {
    let iptal = false;
    async function yukle() {
      setLoading(true);
      setError("");
      try {
        const [aracRes, firmRes, tmgdRes] = await Promise.all([
          supabase.from("vehicles").select("id, plate_number, status").eq("firm_id", firmId).order("plate_number"),
          supabase.from("firms").select("logo_url").eq("id", firmId).single(),
          supabase.rpc("get_firm_tmgd_name", { p_firm_id: firmId }),
        ]);
        if (iptal) return;
        if (aracRes.error) throw aracRes.error;
        // Aktif araçlar önce, pasif / satılmış araçlar en altta
        const liste = [...((aracRes.data as Arac[]) || [])].sort(
          (a, b) => Number(aracPasifMi(a)) - Number(aracPasifMi(b))
        );
        setAraclar(liste);
        if (preselectVehicleId && liste.some((a) => a.id === preselectVehicleId)) {
          setSecilenAracId(preselectVehicleId);
        } else if (liste.length > 0) {
          setSecilenAracId((liste.find((a) => !aracPasifMi(a)) ?? liste[0]).id);
        }

        setLogoUrl((firmRes.data as { logo_url: string | null } | null)?.logo_url ?? null);
        setHazirlayanAdi((tmgdRes.data as string) || "");
        await Promise.all([ortakDosyalariYukle(), belgeTakipMsdsYukle()]);
      } catch (e) {
        if (!iptal) setError(hataCevir(e as { message?: string }));
      } finally {
        if (!iptal) setLoading(false);
      }
    }
    yukle();
    return () => {
      iptal = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firmId]);

  // Seçilen araç değiştiğinde o araca ait dosyaları getir.
  useEffect(() => {
    if (!secilenAracId) {
      setAracDosyalar({
        tasit_karti: [], arac_muayene: [], arac_ruhsat: [],
        sigorta_kasko: [], src5_belgesi: [], tasima_evraklari: [],
      });
      return;
    }
    aracDosyalariYukle(secilenAracId);
  }, [secilenAracId, aracDosyalariYukle]);

  /** Firma ortak belgesi (TMFB/K1) yükler — mevcut dosyaların yanına EKLER,
   *  üzerine yazmaz (birden fazla dosya biriktirilebilir). */
  async function ortakBelgeYukle(tur: YuklenebilirOrtakTur, files: FileList) {
    setBusy(true);
    setError("");
    try {
      for (const hamDosya of Array.from(files)) {
        const file = await dosyaSikistir(hamDosya);
        const uzanti = file.name.includes(".") ? file.name.split(".").pop() : "";
        const yol = `${firmId}/firma-ortak-belgeler/${tur}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${uzanti ? "." + uzanti : ""}`;
        const { error: upErr } = await depoYukle(yol, file, { upsert: false });
        if (upErr) throw upErr;

        const { error: dbErr } = await supabase.from("firm_arac_evrak_dosyalari").insert({
          firm_id: firmId,
          vehicle_id: null,
          belge_turu: tur,
          file_path: yol,
          file_name: file.name,
        });
        if (dbErr) {
          await depoSil([yol]);
          throw dbErr;
        }
      }
      await ortakDosyalariYukle();
      setMesaj(`✓ ${files.length > 1 ? `${files.length} dosya` : "Dosya"} yüklendi.`);
    } catch (e) {
      setError(hataCevir(e as { message?: string }));
    } finally {
      setBusy(false);
    }
  }

  async function ortakBelgeSil(tur: YuklenebilirOrtakTur, dosya: BelgeDosyasi) {
    if (!confirm(`"${dosya.file_name}" silinsin mi? (Tüm araçları etkiler)`)) return;
    setError("");
    try {
      const { error: dbErr } = await supabase.from("firm_arac_evrak_dosyalari").delete().eq("id", dosya.id);
      if (dbErr) throw dbErr;
      await depoSil([dosya.file_path]);
      if (tur === MSDS_TURU) setMsdsDosyalar((prev) => prev.filter((d) => d.id !== dosya.id));
      else setOrtakDosyalar((prev) => ({ ...prev, [tur]: prev[tur].filter((d) => d.id !== dosya.id) }));
    } catch (e) {
      setError(hataCevir(e as { message?: string }));
    }
  }

  /** Araca özel belge yükler — mevcut dosyaların yanına EKLER. */
  async function aracBelgeYukle(anahtar: AracBelgeAnahtari, files: FileList) {
    if (!secilenAracId) return;
    setBusy(true);
    setError("");
    try {
      for (const hamDosya of Array.from(files)) {
        const file = await dosyaSikistir(hamDosya);
        const uzanti = file.name.includes(".") ? file.name.split(".").pop() : "";
        const yol = `${firmId}/firm_arac_evraklari/${secilenAracId}/${anahtar}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${uzanti ? "." + uzanti : ""}`;
        const { error: upErr } = await depoYukle(yol, file, { upsert: false });
        if (upErr) throw upErr;

        const { error: dbErr } = await supabase.from("firm_arac_evrak_dosyalari").insert({
          firm_id: firmId,
          vehicle_id: secilenAracId,
          belge_turu: anahtar,
          file_path: yol,
          file_name: file.name,
        });
        if (dbErr) {
          await depoSil([yol]);
          throw dbErr;
        }
      }
      await aracDosyalariYukle(secilenAracId);
      setMesaj(`✓ ${files.length > 1 ? `${files.length} dosya` : "Dosya"} yüklendi.`);
    } catch (e) {
      setError(hataCevir(e as { message?: string }));
    } finally {
      setBusy(false);
    }
  }

  async function aracBelgeSil(anahtar: AracBelgeAnahtari, dosya: BelgeDosyasi) {
    if (!confirm(`"${dosya.file_name}" silinsin mi?`)) return;
    setError("");
    try {
      const { error: dbErr } = await supabase.from("firm_arac_evrak_dosyalari").delete().eq("id", dosya.id);
      if (dbErr) throw dbErr;
      await depoSil([dosya.file_path]);
      setAracDosyalar((prev) => ({ ...prev, [anahtar]: prev[anahtar].filter((d) => d.id !== dosya.id) }));
    } catch (e) {
      setError(hataCevir(e as { message?: string }));
    }
  }

  /**
   * Ortam değişkeni NEXT_PUBLIC_TARAYICI_URL ayarlıysa mobil tarama
   * butonu gösterilir — Belge Takip'teki "📷 Mobilden Tara" ile aynı
   * mantık (bkz. firms/[id]/page.tsx).
   */
  const tarayiciYapilandirilmis = !!process.env.NEXT_PUBLIC_TARAYICI_URL;

  /**
   * Ortak firma belgesi (TMFB/K1) veya araca özel belge (Ek-3..Ek-10) için
   * mobil tarama oturumu başlatır. Pencere ÖNCE (senkron) açılır — aradaki
   * authFetch beklemesi yüzünden sonradan window.open çağırmak mobil
   * Safari'de açılır pencere engelleyiciye takılabiliyordu.
   */
  async function mobildenTara(
    hedefTipi: "arac_ortak" | "arac_ozel",
    hedefVeri: Record<string, unknown>
  ) {
    const pencere = window.open("", "_blank");
    if (!pencere) {
      setError("Yeni sekme açılamadı — tarayıcının açılır pencere engelleyicisini kontrol et.");
      return;
    }

    try {
      const res = await authFetch("/api/belge-tarama/baslat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firmId, hedefTipi, hedefVeri }),
      });
      const json = await res.json();

      if (!res.ok || !json.url) {
        pencere.close();
        setError(json.error ?? "Tarama başlatılamadı.");
        return;
      }

      pencere.location.href = json.url;
    } catch (e) {
      pencere.close();
      setError("Tarama başlatılamadı: " + (e instanceof Error ? e.message : String(e)));
    }
  }

  async function belgeGoruntule(yol: string) {
    const { data } = await depoImzaliUrl(yol, 600);
    if (data?.signedUrl) window.open(data.signedUrl, "_blank");
  }

  async function logoDataUrl(): Promise<LogoData> {
    if (!logoUrl) return null;
    try {
      // Oturum boyunca bellekte tutulur: önizleme + indirme dosyayı bir kez indirir (veri tasarrufu)
      const blob = await depoDosyasiGetir("firm-files", logoUrl);
      if (!blob) return null;
      const fmt: "PNG" | "JPEG" = blob.type.includes("png") ? "PNG" : "JPEG";
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = reject;
        r.readAsDataURL(blob);
      });
      const enBoyOrani = await new Promise<number>((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img.width / img.height || 1);
        img.onerror = () => resolve(1);
        img.src = dataUrl;
      });
      return { data: dataUrl, fmt, enBoyOrani };
    } catch {
      return null;
    }
  }

  /** Bir depo yolundaki dosyayı (görsel veya PDF) fetch edip PDF'e
   *  gömülebilecek hazır bir JPEG dataURL'e çevirir. */
  /** Bir dosyayı PDF'e basılacak sayfa görsellerine çevirir. PDF ise TÜM
   *  sayfaları (sırayla), görsel ise tek sayfa döner; okunamazsa boş liste. */
  async function belgeSayfalariHazirla(yol: string): Promise<string[]> {
    try {
      // Oturum boyunca bellekte tutulur: önizleme + indirme dosyayı bir kez indirir (veri tasarrufu)
      const blob = await depoDosyasiGetir("firm-files", yol);
      if (!blob) return [];
      if (blob.type === "application/pdf" || yol.toLowerCase().endsWith(".pdf")) {
        return await pdfTumSayfalariGorselYap(await blob.arrayBuffer());
      }
      return [
        await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result as string);
          r.onerror = reject;
          r.readAsDataURL(blob);
        }),
      ];
    } catch {
      return [];
    }
  }

  /** MSDS/SDS Raporu sayfaları: bu pencereden yüklenenler + Belge Takip
   *  AS8 dosyaları (aynı dosya bir kez). PDF'lerin TÜM sayfaları, görseller
   *  tek sayfa olarak alınır. PDF/görsel olmayan dosyalar (Word, Excel)
   *  basılamaz — sayıları döndürülür, kullanıcıya bildirilir. */
  async function msdsSayfalariHazirla(): Promise<{ sayfalar: string[]; atlanan: string[] }> {
    const sayfalar: string[] = [];
    const atlanan: string[] = [];
    const goruldu = new Set<string>();
    const kaynaklar = [...msdsDosyalar, ...belgeTakipMsds];
    for (const d of kaynaklar) {
      if (goruldu.has(d.file_path)) continue;
      goruldu.add(d.file_path);
      try {
        const blob = await depoDosyasiGetir("firm-files", d.file_path);
        if (!blob) {
          atlanan.push(d.file_name);
          continue;
        }
        const ad = d.file_path.toLowerCase();
        if (blob.type === "application/pdf" || ad.endsWith(".pdf")) {
          sayfalar.push(...(await pdfTumSayfalariGorselYap(await blob.arrayBuffer())));
        } else if (blob.type.startsWith("image/") || /\.(jpe?g|png|webp)$/.test(ad)) {
          sayfalar.push(
            await new Promise<string>((resolve, reject) => {
              const r = new FileReader();
              r.onload = () => resolve(r.result as string);
              r.onerror = reject;
              r.readAsDataURL(blob);
            })
          );
        } else {
          atlanan.push(d.file_name);
        }
      } catch {
        atlanan.push(d.file_name);
      }
    }
    return { sayfalar, atlanan };
  }

  /** Atlanan MSDS dosyaları varsa kullanıcıya bildirir. */
  function msdsAtlananUyarisi(atlanan: string[]) {
    if (atlanan.length > 0) {
      setError(
        `MSDS/SDS Raporu: ${atlanan.length} dosya PDF'e eklenemedi (yalnızca PDF ve görsel dosyalar basılabilir): ` +
          atlanan.join(", ")
      );
    }
  }

  /** Ek-1..Ek-10 belge listesini (her türe ait tüm dosyaların dataUrl'leri
   *  dahil) hazırlar — hem indirme hem önizleme AYNI bu fonksiyonu kullanır. */
  async function belgelerHazirla(): Promise<AracEvrakBelgesi[]> {
    const belgeler: AracEvrakBelgesi[] = [];

    for (const ortak of ORTAK_BELGE_TURLERI) {
      const dosyalar = ortakDosyalar[ortak.anahtar];
      const dataUrls: string[] = [];
      for (const d of dosyalar) {
        dataUrls.push(...(await belgeSayfalariHazirla(d.file_path)));
      }
      belgeler.push({ ekNo: ortak.ekNo, baslik: ortak.baslik, dataUrls });
    }

    for (const slot of ARAC_BELGE_SLOTLARI) {
      const dosyalar = aracDosyalar[slot.anahtar];
      const dataUrls: string[] = [];
      for (const d of dosyalar) {
        dataUrls.push(...(await belgeSayfalariHazirla(d.file_path)));
      }
      // Ek-10'un başlığı sabit değil, seçime göre belirlenir.
      const baslik =
        slot.ekNo === 10
          ? EK10_SECENEKLERI.find((o) => o.deger === ek10Secenek)!.baslik
          : slot.baslik;
      belgeler.push({ ekNo: slot.ekNo, baslik, dataUrls });
    }

    return belgeler;
  }

  /**
   * PDF'i indirmeden, tarayıcının kendi PDF görüntüleyicisiyle YENİ
   * SEKMEDE açar — "önizleme". Pencere ÖNCE (senkron) açılır, PDF
   * üretimi (async) bittiğinde blob URL'i o pencereye yüklenir; bu
   * sıra, mobil Safari'nin açılır pencere engelleyicisine takılmayı
   * önler (TasimaEvraki.tsx'teki AYNI teknik).
   */
  /**
   * PDF'i indirmeden yeni sekmede önizler.
   *
   * NEDEN doğrudan `pencere.location.href = blobUrl` DEĞİL:
   * Araç Evrakı PDF'i diğer belgelere göre çok daha uzun sürede üretiliyor
   * (Ek-1..Ek-10 için onlarca dosya indirilip, PDF olanlar görsele
   * çevriliyor) ve sonuç blob'u çok büyük oluyor. Bu uzun sessiz bekleme
   * boyunca açık kalan boş `about:blank` sekmesine sonradan yapılan
   * gezinme bazı tarayıcılarda yok sayılıyor ve sekme BOŞ kalıyordu.
   *
   * Çözüm: pencere açılır açılmaz içine bir "hazırlanıyor" ekranı yazılır
   * (sekme artık gerçek bir belge, boş değil), PDF hazır olunca da blob
   * bir <iframe> içine gömülür — location gezinmesine hiç gerek kalmaz.
   */
  async function pdfOnizle() {
    const secilenArac = araclar.find((a) => a.id === secilenAracId);
    if (!secilenArac) {
      setError("Önce bir araç seçin.");
      return;
    }
    const pencere = window.open("", "_blank");
    if (!pencere) {
      setError("Yeni sekme açılamadı — tarayıcının açılır pencere engelleyicisini kontrol et.");
      return;
    }

    pencere.document.write(
      `<!DOCTYPE html><html><head><meta charset="utf-8">` +
        `<title>Araç Evrakı — hazırlanıyor…</title></head>` +
        `<body style="margin:0;font-family:system-ui,sans-serif;display:flex;` +
        `align-items:center;justify-content:center;height:100vh;color:#475569">` +
        `<p>📄 Araç evrakı hazırlanıyor, lütfen bekleyin…</p></body></html>`
    );
    pencere.document.close();

    setBusy(true);
    setError("");
    try {
      const logo = await logoDataUrl();
      const belgeler = await belgelerHazirla();
      const msds = await msdsSayfalariHazirla();
      const blob = await (await import("@/lib/aracEvraklariPdf")).aracEvraklariPdfOlustur({
        firmaAdi,
        plaka: secilenArac.plate_number,
        hazirlayanAdi,
        bugun: bugununTarihi(),
        logo,
        belgeler,
        msdsSayfalari: msds.sayfalar,
      });
      msdsAtlananUyarisi(msds.atlanan);
      // Kullanıcı bu arada sekmeyi kapatmış olabilir.
      if (pencere.closed) return;

      const url = URL.createObjectURL(blob);
      pencere.document.title = `${secilenArac.plate_number} — Araç Evrakı`;
      pencere.document.body.innerHTML =
        `<iframe src="${url}" style="border:0;width:100%;height:100vh" ` +
        `title="Araç Evrakı"></iframe>`;
      pencere.document.body.style.margin = "0";
    } catch (e) {
      if (!pencere.closed) pencere.close();
      setError(hataCevir(e as { message?: string }));
    } finally {
      setBusy(false);
    }
  }

  async function pdfOlustur() {
    const secilenArac = araclar.find((a) => a.id === secilenAracId);
    if (!secilenArac) {
      setError("Önce bir araç seçin.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const logo = await logoDataUrl();
      const belgeler = await belgelerHazirla();
      const msds = await msdsSayfalariHazirla();
      const blob = await (await import("@/lib/aracEvraklariPdf")).aracEvraklariPdfOlustur({
        firmaAdi,
        plaka: secilenArac.plate_number,
        hazirlayanAdi,
        bugun: bugununTarihi(),
        logo,
        belgeler,
        msdsSayfalari: msds.sayfalar,
      });
      msdsAtlananUyarisi(msds.atlanan);

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${secilenArac.plate_number.replace(/\s+/g, "")}_Arac_Evraklari.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMesaj("✓ Araç evrakı PDF'i indirildi.");
    } catch (e) {
      setError(hataCevir(e as { message?: string }));
    } finally {
      setBusy(false);
    }
  }

  /**
   * Bir araç evrakı dosyasının geçerlilik tarihini kaydeder.
   * Boş bırakılırsa NULL yazılır (takip edilmez). Kayıt sonrası listeler
   * tazelenir ki rozet ve uyarılar anında güncellensin.
   *
   * ÖNEMLİ: Bu useCallback, aşağıdaki "if (loading) return" satırından
   * ÖNCE tanımlı olmak ZORUNDA. React, her render'da AYNI SAYIDA ve AYNI
   * SIRADA hook çağrılmasını şart koşar; loading=true iken erken return
   * bu hook'un atlanmasına, loading=false olunca çağrılmasına (render
   * arası farklı hook sayısına) yol açıyordu — sonucu "Minified React
   * error #310" ile client-side çökme idi.
   */
  const gecerlilikGuncelle = useCallback(async (dosya: BelgeDosyasi, yeniTarih: string) => {
    const deger = yeniTarih.trim() === "" ? null : yeniTarih;
    setError("");
    const { error: err } = await supabase
      .from("firm_arac_evrak_dosyalari")
      .update({ gecerlilik_tarihi: deger })
      .eq("id", dosya.id);
    if (err) {
      setError("Geçerlilik tarihi kaydedilemedi: " + hataCevir(err));
      return;
    }
    await ortakDosyalariYukle();
    if (secilenAracId) await aracDosyalariYukle(secilenAracId);
  }, [ortakDosyalariYukle, aracDosyalariYukle, secilenAracId]);

  if (loading) {
    return <div className="p-4 text-sm text-gray-500">Yükleniyor…</div>;
  }

  /** Bir belge türü için dosya listesini + "birden fazla dosya" yükleme
   *  alanını gösteren satır. Zaten yüklenmiş dosyalar üstte listelenir,
   *  ALTINDA her zaman "📎 Dosya Ekle" alanı durur (multiple attribute
   *  ile tek seferde birden fazla dosya seçilebilir; ayrıca istenildiği
   *  kadar tekrar tekrar dosya eklenebilir — üzerine yazma yok). */

  return (
    <div className="max-w-2xl">
      <div className="mb-3">
        <h2 className="text-lg font-bold">📁 Araç Evrakı Oluştur</h2>
        <p className="text-sm text-gray-500">
          Her araç için Ek-1..Ek-10 sıralı, tek bir PDF halinde birleştirilmiş araç evrakı üretir. Her belge türüne birden fazla dosya eklenebilir.
        </p>
      </div>

      {error && <div className="mb-3 p-2 rounded-lg bg-red-50 text-red-700 text-sm">{error}</div>}
      {mesaj && <div className="mb-3 p-2 rounded-lg bg-green-50 text-green-700 text-sm">{mesaj}</div>}

      <div className="mb-4">
        <h3 className="text-sm font-semibold text-gray-700 mb-2">
          Firma Ortak Belgeleri (tüm araçlarda kullanılır)
        </h3>
        <div className="space-y-2">
          {ORTAK_BELGE_TURLERI.map((ortak) => (
            <div key={ortak.anahtar} data-vurgu={`ae:${ortak.anahtar}`} className="rounded-lg">
            <BelgeSatiri
              baslik={`Ek-${ortak.ekNo} — ${ortak.baslik}`}
              dosyalar={ortakDosyalar[ortak.anahtar]}
              onYukle={(files) => ortakBelgeYukle(ortak.anahtar, files)}
              onSil={(dosya) => ortakBelgeSil(ortak.anahtar, dosya)}
              onMobilTara={() => mobildenTara("arac_ortak", { tur: ortak.anahtar })}
              canWrite={canWrite}
              tarayiciYapilandirilmis={tarayiciYapilandirilmis}
              belgeGoruntule={belgeGoruntule}
              gecerlilikGuncelle={gecerlilikGuncelle}
            />
            </div>
          ))}

        </div>
      </div>

      <div className="mb-4">
        <h3 className="text-sm font-semibold text-gray-700 mb-2">Araç Seçimi</h3>
        {araclar.length === 0 ? (
          <p className="text-xs text-gray-400">
            Bu firmada kayıtlı araç yok. Önce Araçlar listesinden ekleyin.
          </p>
        ) : (
          <select
            value={secilenAracId}
            onChange={(e) => setSecilenAracId(e.target.value)}
            className="border rounded-lg px-2 py-1.5 text-sm w-full max-w-xs"
          >
            {araclar.map((a) => (
              <option
                key={a.id}
                value={a.id}
                style={aracPasifMi(a) ? { color: "#9ca3af" } : undefined}
              >
                {a.plate_number}
                {aracPasifMi(a) ? ` — ${PASIF_DURUM[a.status as string]}` : ""}
              </option>
            ))}
          </select>
        )}
      </div>

      {secilenAracId && (
        <div className="mb-4">
          {(() => {
            const secili = araclar.find((a) => a.id === secilenAracId);
            const pasif = aracPasifMi(secili);
            return (
              <h3 className="text-sm font-semibold text-gray-700 mb-2 flex flex-wrap items-center gap-2">
                <span className={pasif ? "line-through text-gray-400" : ""}>{secili?.plate_number}</span>
                <span className={pasif ? "text-gray-400" : ""}>— Araca Özel Belgeler</span>
                {pasif && (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-gray-100 text-gray-600 border">
                    {PASIF_DURUM[secili!.status as string]} – bildirimlere dahil değil
                  </span>
                )}
              </h3>
            );
          })()}
          <div className="space-y-2">
            {ARAC_BELGE_SLOTLARI.map((slot) => (
              <div key={slot.anahtar} data-vurgu={`ae:${slot.anahtar}`} className="rounded-lg">
              <BelgeSatiri
                baslik={`Ek-${slot.ekNo} — ${
                  slot.ekNo === 10
                    ? EK10_SECENEKLERI.find((o) => o.deger === ek10Secenek)!.baslik
                    : slot.baslik
                }`}
                dosyalar={aracDosyalar[slot.anahtar]}
                onYukle={(files) => aracBelgeYukle(slot.anahtar, files)}
                onSil={(dosya) => aracBelgeSil(slot.anahtar, dosya)}
                onMobilTara={() => mobildenTara("arac_ozel", { vehicleId: secilenAracId, anahtar: slot.anahtar })}
                canWrite={canWrite}
                tarayiciYapilandirilmis={tarayiciYapilandirilmis}
                belgeGoruntule={belgeGoruntule}
                gecerlilikGuncelle={gecerlilikGuncelle}
              />
              </div>
            ))}
            {/* EK-11 MSDS/SDS RAPORU — firma ortak (vehicle_id NULL); PDF'te ek numarası ve kapak/sayfa başlığı yok;
                tüm MSDS'lerin tüm sayfaları PDF'in sonuna doğrudan eklenir. */}
            <BelgeSatiri
              baslik={`Ek-11 — ${MSDS_BASLIK}`}
              dosyalar={msdsDosyalar}
              onYukle={(files) => ortakBelgeYukle(MSDS_TURU, files)}
              onSil={(dosya) => ortakBelgeSil(MSDS_TURU, dosya)}
              onMobilTara={() => mobildenTara("arac_ortak", { tur: MSDS_TURU })}
              canWrite={canWrite}
              tarayiciYapilandirilmis={tarayiciYapilandirilmis}
              belgeGoruntule={belgeGoruntule}
              gecerlilikGuncelle={gecerlilikGuncelle}
              gecerlilikGoster={false}
            />
            <div className="-mt-1 px-3 text-xs text-gray-500 space-y-1">
              {belgeTakipMsds.length > 0 && (
                <div>
                  <p>Belge Takip → MSDS/SDS Raporu&apos;ndan otomatik eklenecek:</p>
                  <ul className="mt-0.5 space-y-0.5">
                    {belgeTakipMsds.map((d) => (
                      <li key={d.id}>
                        <button
                          type="button"
                          onClick={() => belgeGoruntule(d.file_path)}
                          className="text-blue-600 hover:underline truncate max-w-[260px] text-left"
                          title={d.file_name}
                        >
                          📄 {d.file_name}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-gray-400">
                Tüm araçlarda ortaktır (bir kez yüklemek yeter). Kapak sayfasında yer almaz, sayfa başlığı eklenmez — yüklenen tüm MSDS&apos;lerin tüm sayfaları PDF&apos;in sonuna doğrudan eklenir.
              </p>
            </div>
          </div>
          {/* EK-10 BAŞLIK SEÇİMİ — bu ek'e hangi belgenin konulduğu firmaya
              göre değiştiğinden başlık seçilebilir. Seçim hem yukarıdaki
              Ek-10 satırına hem de PDF'e (kapak listesi + sayfa başlığı)
              anında yansır. */}
          <div className="mt-3 border rounded-lg p-3 bg-gray-50">
            <p className="text-sm font-medium text-gray-700 mb-2">
              Ek-10 başlığı
            </p>
            <div className="space-y-1.5">
              {EK10_SECENEKLERI.map((secenek) => (
                <label
                  key={secenek.deger}
                  className="flex items-start gap-2 text-sm cursor-pointer"
                >
                  <input
                    type="radio"
                    name="ek10-baslik"
                    checked={ek10Secenek === secenek.deger}
                    onChange={() => setEk10Secenek(secenek.deger)}
                    className="w-4 h-4 mt-0.5"
                  />
                  <span className="text-gray-700">{secenek.baslik}</span>
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-400 mt-2">
              Seçilen başlık PDF&apos;te hem kapak sayfasındaki içerik listesinde
              hem de Ek-10 sayfasının üstünde kullanılır.
            </p>
          </div>

          <p className="text-xs text-gray-400 mt-2">
            Ek-6 (Yazılı Talimat) ve Ek-8 (ADR Çantası İçeriği) tüm araçlarda ortaktır, otomatik eklenir — yükleme gerekmez.
          </p>
        </div>
      )}

      <div className="flex gap-2">
        <button
          onClick={pdfOnizle}
          disabled={busy || !secilenAracId}
          title="PDF'i yeni sekmede önizle"
          className="px-4 py-2 rounded-lg text-sm font-medium border hover:bg-gray-50 disabled:opacity-50"
        >
          👁️ Önizle
        </button>
        <button
          onClick={pdfOlustur}
          disabled={busy || !secilenAracId}
          className="px-4 py-2 rounded-lg text-sm font-medium bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? "Hazırlanıyor…" : "📄 Araç Evrakı PDF'i Oluştur ve İndir"}
        </button>
      </div>
    </div>
  );
}
