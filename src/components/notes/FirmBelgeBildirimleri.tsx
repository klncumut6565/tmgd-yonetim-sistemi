"use client";

// Firma detay → Notlar sekmesinin SAĞ panelinde gösterilen, YALNIZCA bu
// firmaya ait belge geçerlilik bildirimleri.
//
// Gösterge panelindeki "Yaklaşan Belge Süreleri" alanının firma bazlı
// karşılığıdır ve AYNI eşikleri kullanır:
//   - Genel pencere: BELGE_UYARI_GUN (uyariEsikleri.ts, şu an 45 gün)
//   - TMFB: 150 gün
//   - TMGD Sertifikası (S2): 120 gün
// Süresi bu eşiklerden uzak olan belgeler GÖSTERİLMEZ.
//
// Sürücü/araç view'ları (adr_expiring_*) firm_id döndürmediği için burada
// doğrudan drivers / vehicles tabloları firm_id ile sorgulanır — ek
// migration gerekmez. Belge Takip / Araç Evrakı belgeleri expiring_documents
// view'ından firm_id ile süzülür.
//
// DİKKAT ÇEKME: Notlar sekmesi her açıldığında (bileşen her yüklendiğinde)
// bildirim satırları 5 saniye yanıp söner — süresi geçmiş olanlar kırmızı,
// yaklaşanlar turuncu. Süre sonunda normal görünüme döner.

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { BELGE_UYARI_GUN } from "@/lib/uyariEsikleri";

const GENEL_UYARI_GUN = BELGE_UYARI_GUN;
const TMFB_UYARI_GUN = 150;
const TMGD_UYARI_GUN = 120;

type Kalem = {
  id: string;
  label: string;
  docType: string;
  valid_until: string;
  days_left: number;
  /** Satırın altında gösterilen ek not (ör. "Belge Takip'te de kayıtlı"). */
  not?: string;
  /** Belge Takip'ten gelen araç belgesi türü (araç satırıyla eşleştirme için). */
  aracTuru?: string;
};

/** Araç belgesi türü: Belge Takip maddesi ile araç satırını eşlemek için. */
function aracBelgeTuru(baslik: string): string | null {
  const t = baslik.toLocaleLowerCase("tr-TR");
  if (t.includes("muayene")) return "muayene";
  if (t.includes("taşıt kartı")) return "tasit_karti";
  if (t.includes("ruhsat")) return "ruhsat";
  if (t.includes("sigorta") || t.includes("kasko") || t.includes("tmms")) return "sigorta";
  if (t.includes("yetki belgesi")) return "k1";
  if (t.includes("adr belgesi") || t.includes("adr uygunluk") || t.includes("atık taşıma uygunluk")) return "adr_uygunluk";
  if (t.includes("src-5") || t.includes("src5")) return "src5";
  return null;
}

function daysLeft(dateStr: string): number {
  const target = new Date(dateStr.slice(0, 10) + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

function trTarih(d: string): string {
  const [y, m, g] = d.slice(0, 10).split("-");
  return `${g}.${m}.${y}`;
}

function DaysBadge({ d }: { d: number }) {
  const label = d < 0 ? `${Math.abs(d)} gün geçti` : d === 0 ? "Bugün" : `${d} gün kaldı`;
  const cls =
    d < 0
      ? "bg-gray-800 text-white"
      : d <= 7
        ? "bg-amber-100 text-amber-800"
        : "bg-gray-100 text-gray-700";
  return <span className={"px-2 py-0.5 rounded text-xs whitespace-nowrap " + cls}>{label}</span>;
}

const YANIP_SONME_MS = 5000;

// Satır arka planını yanıp söndüren animasyon (5 sn = 5 tur × 1 sn).
// Hareket azaltma tercihi açık kullanıcılarda yanıp sönme yerine sabit vurgu.
const YANIP_SONME_CSS = `
@keyframes belgeYanipGecmis { 0%,100% { background:#fee2e2; box-shadow: inset 4px 0 0 #dc2626; } 50% { background:#ffffff; box-shadow: inset 4px 0 0 transparent; } }
@keyframes belgeYanipYaklasan { 0%,100% { background:#fef3c7; box-shadow: inset 4px 0 0 #f59e0b; } 50% { background:#ffffff; box-shadow: inset 4px 0 0 transparent; } }
.belge-yanip-gecmis { animation: belgeYanipGecmis 1s ease-in-out 5; }
.belge-yanip-yaklasan { animation: belgeYanipYaklasan 1s ease-in-out 5; }
@media (prefers-reduced-motion: reduce) {
  .belge-yanip-gecmis { animation: none; background:#fee2e2; box-shadow: inset 4px 0 0 #dc2626; }
  .belge-yanip-yaklasan { animation: none; background:#fef3c7; box-shadow: inset 4px 0 0 #f59e0b; }
}`;

function Bolum({
  baslik,
  kalemler,
  bosMetin,
  yanip,
}: {
  baslik: string;
  kalemler: Kalem[];
  bosMetin: string;
  yanip: boolean;
}) {
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1.5">
        {baslik} {kalemler.length > 0 && <span className="text-gray-400">({kalemler.length})</span>}
      </h4>
      {kalemler.length === 0 ? (
        <p className="text-xs text-gray-400">{bosMetin}</p>
      ) : (
        <ul className="space-y-1.5">
          {kalemler.map((k) => (
            <li
              key={k.id}
              className={
                "flex items-start justify-between gap-2 text-sm border-b last:border-0 py-1 px-2 -mx-2 rounded" +
                (yanip ? (k.days_left < 0 ? " belge-yanip-gecmis" : " belge-yanip-yaklasan") : "")
              }
            >
              <div className="min-w-0">
                <div className="font-medium truncate">{k.label}</div>
                <div className="text-xs text-gray-500">
                  {k.docType} · {trTarih(k.valid_until)}
                </div>
                {k.not && <div className="text-[11px] text-orange-700">{k.not}</div>}
              </div>
              <DaysBadge d={k.days_left} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function FirmBelgeBildirimleri({ firmId }: { firmId: string }) {
  const [suruculer, setSuruculer] = useState<Kalem[]>([]);
  const [araclar, setAraclar] = useState<Kalem[]>([]);
  const [belgeler, setBelgeler] = useState<Kalem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Yükleme bitince 5 sn yanıp sönme; sekme her açıldığında bileşen yeniden
  // yüklendiği için her açılışta tekrarlanır.
  const [yanip, setYanip] = useState(false);

  useEffect(() => {
    let iptal = false;
    async function load(sessiz = false) {
      // Sessiz yenilemede (odak dönüşü) yükleniyor göstergesi ve yanıp sönme yok
      if (!sessiz) setLoading(true);
      setError("");

      const [drvRes, vehRes, docRes, s2Res, ek4Res] = await Promise.all([
        supabase
          .from("drivers")
          .select("id, first_name, last_name, adr_valid_until, driving_license_valid_until")
          .eq("firm_id", firmId)
          .eq("status", "active"),
        supabase
          .from("vehicles")
          .select("id, plate_number, adr_valid_until, inspection_valid_until")
          .eq("firm_id", firmId)
          .eq("status", "active"),
        // Genel pencere ile TMFB (150) birlikte çekilir, istemcide süzülür.
        supabase
          .from("expiring_documents")
          .select("id, title, expiry_date, days_left")
          .eq("firm_id", firmId)
          .lte("days_left", Math.max(GENEL_UYARI_GUN, TMFB_UYARI_GUN))
          .order("days_left"),
        supabase
          .from("firm_belgeleri")
          .select("id, valid_until")
          .eq("firm_id", firmId)
          .eq("code", "S2")
          .not("valid_until", "is", null),
        // Ek-4 (Araç Muayenesi) yüklemelerinin TÜM tarihleri: yeni yüklenen
        // muayene uzak tarihli olsa bile araç kartındaki eski tarihi geçersiz kılar.
        supabase
          .from("firm_arac_evrak_dosyalari")
          .select("vehicle_id, gecerlilik_tarihi")
          .eq("firm_id", firmId)
          .eq("belge_turu", "arac_muayene")
          .not("gecerlilik_tarihi", "is", null),
      ]);
      if (iptal) return;

      const hata = [drvRes, vehRes, docRes, s2Res, ek4Res].find((r) => r.error)?.error;

      // Araç başına en yeni Ek-4 muayene tarihi
      const sonEk4 = new Map<string, string>();
      for (const r of (ek4Res.data as Record<string, any>[]) || []) {
        const vid = String(r.vehicle_id ?? "");
        const t = String(r.gecerlilik_tarihi ?? "");
        if (!vid || !t) continue;
        const onceki = sonEk4.get(vid);
        if (!onceki || t > onceki) sonEk4.set(vid, t);
      }
      if (hata) setError("Bildirimler kısmen yüklenemedi: " + hata.message);

      // ---- Sürücüler: SRC-5 (ADR) + Ehliyet --------------------------------
      const drv: Kalem[] = [];
      for (const d of (drvRes.data as Record<string, any>[]) || []) {
        const ad = `${d.first_name ?? ""} ${d.last_name ?? ""}`.trim() || "(isimsiz)";
        if (d.adr_valid_until) {
          const g = daysLeft(String(d.adr_valid_until));
          if (g <= GENEL_UYARI_GUN)
            drv.push({ id: `drv-adr-${d.id}`, label: ad, docType: "SRC-5", valid_until: String(d.adr_valid_until), days_left: g });
        }
        if (d.driving_license_valid_until) {
          const g = daysLeft(String(d.driving_license_valid_until));
          if (g <= GENEL_UYARI_GUN)
            drv.push({ id: `drv-lic-${d.id}`, label: ad, docType: "Ehliyet", valid_until: String(d.driving_license_valid_until), days_left: g });
        }
      }

      // ---- Araçlar: ADR Belgesi + Muayene ------------------------------------
      const veh: Kalem[] = [];
      for (const v of (vehRes.data as Record<string, any>[]) || []) {
        const plaka = String(v.plate_number ?? "");
        if (v.adr_valid_until) {
          const g = daysLeft(String(v.adr_valid_until));
          if (g <= GENEL_UYARI_GUN)
            veh.push({ id: `veh-adr-${v.id}`, label: plaka, docType: "ADR Belgesi", valid_until: String(v.adr_valid_until), days_left: g });
        }
        if (v.inspection_valid_until) {
          // Geçerli muayene tarihi: araç kartı ile Ek-4 yüklemelerinin en yenisi
          const ek4 = sonEk4.get(String(v.id));
          const kart = String(v.inspection_valid_until);
          const gecerli = ek4 && ek4 > kart ? ek4 : kart;
          const g = daysLeft(gecerli);
          if (g <= GENEL_UYARI_GUN)
            veh.push({ id: `veh-insp-${v.id}`, label: plaka, docType: "Muayene", valid_until: gecerli, days_left: g });
        }
      }

      // ---- Belge Takip / Araç Evrakı (dashboard ile aynı ayrıştırma) ---------
      const blg: Kalem[] = [];
      const muayeneMi = (t: string) => /muayene/i.test(t);
      for (const b of (docRes.data as Record<string, any>[]) || []) {
        const ham = String(b.title ?? "");
        if (/TMGD Sertifika/i.test(ham)) continue; // aşağıda S2'den gelir
        const g = Number(b.days_left);
        const esik = /TMFB/i.test(ham) ? TMFB_UYARI_GUN : GENEL_UYARI_GUN;
        if (g > esik) continue;
        const baslik = ham.replace(/^(Belge Takip|Araç Evrakı):\s*/, "");
        const plakali = /^Araç Evrakı:/.test(ham) ? /^(.*?)\s+—\s+(.+)$/.exec(baslik) : null;
        if (plakali) {
          const k: Kalem = { id: `arac-evrak-${b.id}`, label: plakali[2], docType: plakali[1], valid_until: String(b.expiry_date), days_left: g };
          if (muayeneMi(k.docType)) {
            // Aynı plakaya daha yeni tarihli Ek-4 yüklenmişse eski dosya uyarı üretmez
            const plakaAraclari = ((vehRes.data as Record<string, any>[]) || []).filter((v) => String(v.plate_number ?? "") === k.label);
            if (plakaAraclari.some((v) => (sonEk4.get(String(v.id)) ?? "") > k.valid_until.slice(0, 10))) continue;
            const i = veh.findIndex((v) => v.label === k.label && muayeneMi(v.docType));
            if (i >= 0) {
              if (new Date(k.valid_until) > new Date(veh[i].valid_until)) veh[i] = k;
              continue;
            }
          }
          veh.push(k);
          continue;
        }
        blg.push({
          id: `doc-${b.id}`,
          label: baslik,
          docType: "Belge",
          valid_until: String(b.expiry_date),
          days_left: g,
          aracTuru: /^Belge Takip:/.test(ham) ? aracBelgeTuru(baslik) ?? undefined : undefined,
        });
      }

      // ---- Tekilleştirme: Belge Takip'teki araç belgesi (ör. AS3 Araç
      // Muayenesi) aynı tür ve aynı bitiş tarihli bir araç satırıyla eşleşirse
      // Firma Belgeleri'nden çıkar, araç satırına not düşülür. Eşleşmeyen
      // maddeler gözden kaçmasın diye Firma Belgeleri'nde kalır.
      const blgTekil = blg.filter((b) => {
        if (!b.aracTuru) return true;
        const es = veh.find(
          (v) => aracBelgeTuru(v.docType) === b.aracTuru && v.valid_until.slice(0, 10) === b.valid_until.slice(0, 10)
        );
        if (!es) return true;
        es.not = "Belge Takip'te de kayıtlı";
        return false;
      });
      blg.length = 0;
      blg.push(...blgTekil);

      // ---- TMGD Sertifikası (S2) — 120 gün -----------------------------------
      for (const s of (s2Res.data as Record<string, any>[]) || []) {
        const g = daysLeft(String(s.valid_until));
        if (g > TMGD_UYARI_GUN) continue;
        blg.push({ id: `s2-${s.id}`, label: "TMGD Sertifikası", docType: "S2", valid_until: String(s.valid_until), days_left: g });
      }

      const sirala = (a: Kalem, b: Kalem) => a.days_left - b.days_left;
      setSuruculer(drv.sort(sirala));
      setAraclar(veh.sort(sirala));
      setBelgeler(blg.sort(sirala));
      setLoading(false);
      if (!sessiz && drv.length + veh.length + blg.length > 0) setYanip(true);
    }
    load();
    // Anlık güncelleme: sekmeye/pencereye geri dönülünce yeniden yüklenir
    // (başka sekmede/menüde belge güncellendiyse eski uyarı kalmasın).
    const yenile = () => {
      if (document.visibilityState === "visible") load(true);
    };
    window.addEventListener("focus", yenile);
    document.addEventListener("visibilitychange", yenile);
    return () => {
      iptal = true;
      window.removeEventListener("focus", yenile);
      document.removeEventListener("visibilitychange", yenile);
    };
  }, [firmId]);

  useEffect(() => {
    if (!yanip) return;
    const t = setTimeout(() => setYanip(false), YANIP_SONME_MS);
    return () => clearTimeout(t);
  }, [yanip]);

  const toplam = suruculer.length + araclar.length + belgeler.length;
  const gecmis = [...suruculer, ...araclar, ...belgeler].filter((k) => k.days_left < 0).length;

  return (
    <aside className="border rounded-xl p-4 bg-white">
      <style>{YANIP_SONME_CSS}</style>
      <div className="flex items-center justify-between mb-1">
        <h3 className="font-bold">🔔 Belge Bildirimleri</h3>
        {!loading && toplam > 0 && (
          <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">{toplam}</span>
        )}
      </div>
      <p className="text-xs text-gray-500 mb-3">
        Yalnızca bu firmaya ait, süresi yaklaşan belgeler. Eşikler gösterge paneliyle aynı:{" "}
        {GENEL_UYARI_GUN} gün · TMFB {TMFB_UYARI_GUN} gün · TMGD sertifikası {TMGD_UYARI_GUN} gün.
      </p>

      {error && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2 mb-3">{error}</p>}

      {loading ? (
        <p className="text-sm text-gray-500">Yükleniyor...</p>
      ) : (
        <div className="space-y-4">
          {gecmis > 0 && (
            <p className="text-xs bg-gray-800 text-white rounded px-2 py-1">⚠️ {gecmis} belgenin süresi GEÇMİŞ.</p>
          )}
          <Bolum baslik="Firma Belgeleri" kalemler={belgeler} yanip={yanip} bosMetin="Yaklaşan firma belgesi yok. ✓" />
          <Bolum baslik="Sürücü Belgeleri" kalemler={suruculer} yanip={yanip} bosMetin={`${GENEL_UYARI_GUN} gün içinde süresi dolan sürücü belgesi yok. ✓`} />
          <Bolum baslik="Araç Belgeleri" kalemler={araclar} yanip={yanip} bosMetin={`${GENEL_UYARI_GUN} gün içinde süresi dolan araç belgesi yok. ✓`} />
        </div>
      )}
    </aside>
  );
}
