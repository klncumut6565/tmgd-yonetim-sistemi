"use client";

// BİLDİRİM ZİLİ — tüm kullanıcılar görür
//
// super_admin → onay bekleyen kullanıcılar + belge geçerlilik uyarıları
// diğerleri   → yalnızca belge geçerlilik uyarıları (kendi firmalarından)
//
// Uyarı eşiği: kullanıcının kendi ayarladığı gün sayısı (Ayarlar → Bildirimler)
// 30 sn'de bir ve sekmeye dönüldüğünde yenilenir.

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { useUser } from "@/hooks/useUser";
import { BELGE_UYARI_GUN } from "@/lib/uyariEsikleri";

type PendingUser = {
  id: string;
  full_name: string | null;
  email: string | null;
};

type ExpiringDoc = {
  id: string;
  title: string;
  firm_name: string;
  days_left: number;
  expiry_date: string;
  firm_id?: string;
};

type NotifSettings = {
  doc_expiry_days: number;
  adr_expiry_days: number;
};

const DEFAULT_SETTINGS: NotifSettings = {
  doc_expiry_days: BELGE_UYARI_GUN,
  adr_expiry_days: BELGE_UYARI_GUN,
};

/** TMFB (Tehlikeli Madde Faaliyet Belgesi) için ÖZEL uyarı eşiği.
 *  Yenileme süreci uzun sürdüğü için genel belge eşiğinden (doc_expiry_days)
 *  bağımsız olarak, son 150 gün kala uyarı verilir. */
const TMFB_UYARI_GUN = 150;

/** TMGD SERTİFİKASI (S2) için ÖZEL uyarı eşiği.
 *  Genel belge eşiğinden (doc_expiry_days) bağımsız olarak,
 *  son 120 gün kala uyarı verilir. */
const TMGD_UYARI_GUN = 120;

/** Bildirim kaldırma doğrulama kodu — firma silmedeki (firms/page.tsx,
 *  SILME_KODU) ile AYNI desen: yanlışlıkla kapatmayı önlemek için, güvenlik
 *  önlemi olarak değil. Bildirim kaldırmak, altta yatan sorunu ÇÖZMEZ —
 *  yalnızca zilden gizler; bu yüzden yönetici tamamlanmamış bir işi
 *  yanlışlıkla kapatmasın diye aynı önlem burada da uygulanır. */
const KALDIRMA_KODU = "0000";

function daysLabel(d: number): string {
  if (d < 0) return `${Math.abs(d)} gün geçti`;
  if (d === 0) return "Bugün doluyor";
  return `${d} gün kaldı`;
}

function daysBadgeClass(d: number): string {
  if (d < 0) return "bg-gray-700 text-gray-100";
  if (d <= 7) return "bg-amber-100 text-amber-800";
  if (d <= 14) return "bg-yellow-50 text-yellow-700";
  return "bg-gray-100 text-gray-600";
}

export default function NotificationBell() {
  const router = useRouter();
  const { isSuperAdmin, profile } = useUser();

  const [settings, setSettings] = useState<NotifSettings>(DEFAULT_SETTINGS);
  const [pendingUsers, setPendingUsers] = useState<PendingUser[]>([]);
  const [expiringDocs, setExpiringDocs] = useState<ExpiringDoc[]>([]);
  const [expiringAdrs, setExpiringAdrs] = useState<ExpiringDoc[]>([]);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
  const [kaldirilacak, setKaldirilacak] = useState<ExpiringDoc | null>(null);
  const [kaldirmaKodu, setKaldirmaKodu] = useState("");
  const [kaldirmaHatasi, setKaldirmaHatasi] = useState("");
  const [kaldiriliyor, setKaldiriliyor] = useState(false);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!profile) return;

    // 0) Bu kullanıcının zilden kaldırdığı (dismiss ettiği) bildirimler —
    // aşağıda hesaplanan listeden bu anahtarlar elenir.
    const { data: dismissedData } = await supabase
      .from("dismissed_notifications")
      .select("notification_key")
      .eq("user_id", profile.id);
    setDismissedIds(
      new Set(((dismissedData as { notification_key: string }[]) || []).map((r) => r.notification_key))
    );

    // 1) Uyarı eşikleri — gösterge paneliyle ORTAK sabit sınır
    // (src/lib/uyariEsikleri.ts). Kişisel ayar artık okunmuyor.
    const s: NotifSettings = {
      doc_expiry_days: BELGE_UYARI_GUN,
      adr_expiry_days: BELGE_UYARI_GUN,
    };
    setSettings(s);

    // 2) Onay bekleyenler (yalnızca super_admin)
    if (isSuperAdmin) {
      const { data } = await supabase
        .from("profiles")
        .select("id, full_name, email")
        .eq("approval_status", "pending")
        .limit(10);
      setPendingUsers((data as PendingUser[]) || []);
    }

    // 3) Belge geçerlilik uyarıları (ayara göre) — expiring_documents view'ı
    // artık firm_belgeleri (Belge Takip) maddelerini de UNION ile içeriyor
    // (migration 019), ayrı bir sorguya gerek yok.
    //
    // ÖZEL DURUM — TMFB (G1): Tehlikeli Madde Faaliyet Belgesi'nin yenileme
    // süreci uzun sürdüğü için, genel eşikten (doc_expiry_days, varsayılan
    // 45 gün) BAĞIMSIZ olarak SON 150 GÜN kala uyarı verilir. Bu yüzden
    // TMFB için ayrı bir sorgu yapılır ve sonuçlar birleştirilir.
    const belgeSonuclari: ExpiringDoc[] = [];

    if (s.doc_expiry_days > 0) {
      const { data } = await supabase
        .from("expiring_documents")
        .select("id, title, firm_name, days_left, expiry_date")
        .lte("days_left", s.doc_expiry_days)
        .order("days_left");
      // TMGD Sertifikası aşağıda kendi (120 günlük) kuralıyla ve atanmış
      // TMGD'nin adıyla ekleniyor — burada elenerek çift gösterim önlenir.
      // Başlıktaki "Belge Takip: " ön eki kaldırılır — zil menüsünde belge
      // zaten bağlamdan (Belge Takip uyarısı olduğu) belli (bkz. dashboard/
      // page.tsx'teki aynı düzeltme).
      belgeSonuclari.push(
        ...(((data as ExpiringDoc[]) || [])
          .filter((d) => !/TMGD Sertifika/i.test(d.title))
          .map((d) => ({ ...d, title: d.title.replace(/^(Belge Takip|Araç Evrakı):\s*/, "") })))
      );
    }

    // TMFB — genel eşik kapalı olsa bile her zaman kontrol edilir.
    // Başlık, migration 067 ile 'Belge Takip: Tehlikeli Madde Faaliyet
    // Belgesi (TMFB)' şeklinde üretiliyor; ayrıca documents tablosundaki
    // (Belge Takip dışı) TMFB kayıtları da yakalansın diye 'TMFB' geçen
    // tüm başlıklar taranıyor.
    const { data: tmfbData } = await supabase
      .from("expiring_documents")
      .select("id, title, firm_name, days_left, expiry_date")
      .ilike("title", "%TMFB%")
      .lte("days_left", TMFB_UYARI_GUN)
      .order("days_left");

    // TMGD SERTİFİKASI (S2) — Belge Takip'teki geçerlilik tarihinden
    // doğrudan okunur (expiring_documents view'ına bağımlı değil).
    // Sadece firms embed edilir — firm_belgeleri.firm_id → firms.id gerçek
    // bir foreign key. user_firms ile arasında FK olmadığı için o AYRI
    // sorgulanır.
    const { data: tmgdData, error: tmgdError } = await supabase
      .from("firm_belgeleri")
      .select("id, firm_id, valid_until, firms ( name )")
      .eq("code", "S2")
      .not("valid_until", "is", null)
      .order("valid_until");

    if (tmgdError) {
      console.error("TMGD Sertifikası sorgu hatası:", tmgdError);
    }

    const tmgdHam = (tmgdData as Record<string, any>[]) || [];

    // Firma → atanmış TMGD eşlemesi (roller kısmı: user_firms → profiles).
    // NOT: profiles tablosunda ad alanı 'full_name'dir.
    const tmgdFirmIds = Array.from(
      new Set(tmgdHam.map((r) => r.firm_id).filter(Boolean))
    );
    const firmaTmgd = new Map<string, { userId: string; ad: string }>();
    if (tmgdFirmIds.length > 0) {
      const { data: atamalar } = await supabase
        .from("user_firms")
        .select("firm_id, user_id, profiles ( full_name, role )")
        .in("firm_id", tmgdFirmIds);
      // Yalnızca FİRMA TARAFI rolleri (company, viewer) dışlanır; geri kalan
      // herkes danışman sayılır. Önceden sadece role === "tmgd" alınıyordu,
      // bu yüzden rolü admin/assistant/super_admin olan danışmanların
      // firmaları "atama yapılmamış" görünüyordu — dashboard/page.tsx'te
      // düzeltilen aynı hata burada da vardı (bkz. commit 6c4ae7f).
      const rolOnceligi: Record<string, number> = {
        tmgd: 0,
        assistant: 1,
        admin: 2,
        super_admin: 3,
      };
      const haricRoller = new Set(["company", "viewer"]);
      const seciliOncelik = new Map<string, number>();
      for (const a of (atamalar as Record<string, any>[]) || []) {
        const p = a.profiles;
        if (!p) continue;
        const rol = String(p.role || "");
        if (haricRoller.has(rol)) continue;
        const ad = String(p.full_name || "").trim() || "(isim girilmemiş)";
        const oncelik = rolOnceligi[rol] ?? 4;
        const mevcut = seciliOncelik.get(a.firm_id);
        if (mevcut === undefined || oncelik < mevcut) {
          firmaTmgd.set(a.firm_id, { userId: String(a.user_id), ad });
          seciliOncelik.set(a.firm_id, oncelik);
        }
      }
    }

    // Genel sorgu TMFB'yi zaten getirmiş olabilir (eşik yeterince büyükse)
    // — id bazlı tekilleştirme ile aynı uyarının iki kez görünmesi önlenir.
    const gorulenIdler = new Set(belgeSonuclari.map((d) => d.id));
    for (const d of (tmfbData as ExpiringDoc[]) || []) {
      if (!gorulenIdler.has(d.id)) {
        belgeSonuclari.push({ ...d, title: d.title.replace(/^(Belge Takip|Araç Evrakı):\s*/, "") });
      }
    }
    
    // TMGD Sertifikası (S2) — TMGD (kişi) bazında TEKİLLEŞTİRİLİR.
    // Sertifika kişiye aittir; bir TMGD birden çok firmaya atanmışsa aynı
    // sertifika için her firmada ayrı bildirim çıkması yanlış olurdu.
    const tmgdBenzersiz = new Map<string, ExpiringDoc>();
    for (const r of tmgdHam) {
      const expiry = new Date(String(r.valid_until));
      const bugun = new Date();
      const gun = Math.ceil(
        (expiry.getTime() - bugun.getTime()) / (1000 * 60 * 60 * 24)
      );
      if (gun > TMGD_UYARI_GUN) continue;
      const atama = firmaTmgd.get(String(r.firm_id));
      const anahtar = atama ? `u:${atama.userId}` : `f:${r.firm_id}`;
      const mevcut = tmgdBenzersiz.get(anahtar);
      if (mevcut && mevcut.days_left <= gun) continue;
      const firmaAdi = String(r.firms?.name || "").trim();
      tmgdBenzersiz.set(anahtar, {
        id: `tmgd-${anahtar}`,
        title: atama ? `TMGD Sertifikası — ${atama.ad}` : "TMGD atanmamış",
        // Sertifika kişiye ait olduğundan normalde firma adı gösterilmez.
        // ANCAK atama yoksa hangi firmanın kaydı olduğu ancak firma adıyla
        // anlaşılıyor — bu durumda firma adı gösterilir (bkz. commit 6c4ae7f,
        // dashboard/page.tsx'teki eşdeğer düzeltme).
        firm_name: atama ? "" : firmaAdi ? `${firmaAdi} — bu firmaya TMGD atanmamış` : "",
        days_left: gun,
        expiry_date: String(r.valid_until),
      });
    }
    belgeSonuclari.push(...Array.from(tmgdBenzersiz.values()));

    belgeSonuclari.sort((a, b) => a.days_left - b.days_left);
    setExpiringDocs(belgeSonuclari);

    // 4) Sürücü + araç belge uyarıları (ayara göre): ADR/SRC-5, Muayene, Ehliyet
    if (s.adr_expiry_days > 0) {
      const [drvAdrRes, vehAdrRes, vehInspRes, drvLicRes] = await Promise.all([
        supabase
          .from("adr_expiring_drivers")
          .select("id, first_name, last_name, firm_name, days_left, adr_valid_until")
          .lte("days_left", s.adr_expiry_days)
          .order("days_left"),
        supabase
          .from("adr_expiring_vehicles")
          .select("id, plate_number, firm_name, days_left, adr_valid_until")
          .lte("days_left", s.adr_expiry_days)
          .order("days_left"),
        supabase
          .from("expiring_vehicle_inspections")
          .select("id, plate_number, firm_name, days_left, inspection_valid_until")
          .lte("days_left", s.adr_expiry_days)
          .order("days_left"),
        supabase
          .from("expiring_driver_licenses")
          .select("id, first_name, last_name, firm_name, days_left, driving_license_valid_until")
          .lte("days_left", s.adr_expiry_days)
          .order("days_left"),
      ]);

      const drvDocs: ExpiringDoc[] = (drvAdrRes.data || []).map((d: Record<string, unknown>) => ({
        id: `drv-adr-${d.id}`,
        title: `${d.first_name} ${d.last_name} — SRC-5`,
        firm_name: String(d.firm_name),
        days_left: Number(d.days_left),
        expiry_date: String(d.adr_valid_until),
      }));

      const vehDocs: ExpiringDoc[] = (vehAdrRes.data || []).map((v: Record<string, unknown>) => ({
        id: `veh-adr-${v.id}`,
        title: `${v.plate_number} — ADR Belgesi`,
        firm_name: String(v.firm_name),
        days_left: Number(v.days_left),
        expiry_date: String(v.adr_valid_until),
      }));

      const vehInspDocs: ExpiringDoc[] = (vehInspRes.data || []).map((v: Record<string, unknown>) => ({
        id: `veh-insp-${v.id}`,
        title: `${v.plate_number} — Muayene`,
        firm_name: String(v.firm_name),
        days_left: Number(v.days_left),
        expiry_date: String(v.inspection_valid_until),
      }));

      const drvLicDocs: ExpiringDoc[] = (drvLicRes.data || []).map((d: Record<string, unknown>) => ({
        id: `drv-lic-${d.id}`,
        title: `${d.first_name} ${d.last_name} — Ehliyet`,
        firm_name: String(d.firm_name),
        days_left: Number(d.days_left),
        expiry_date: String(d.driving_license_valid_until),
      }));

      setExpiringAdrs(
        [...drvDocs, ...vehDocs, ...vehInspDocs, ...drvLicDocs].sort(
          (a, b) => a.days_left - b.days_left
        )
      );
    } else {
      setExpiringAdrs([]);
    }
  }, [profile, isSuperAdmin]);

  useEffect(() => {
    load();
    // Veri tasarrufu: uyarılar gün bazında değiştiği için 5 dakikada bir ve yalnızca sekme
    // görünürken yoklanır (önce 30 sn'de bir, arka planda da). Sekmeye dönünce hemen yenilenir.
    const t = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 5 * 60_000);
    // Mobilde ekran açılışı da "focus" sayılır; art arda sorgu atılmaması
    // için son tazelemeden sonra 20 saniyelik bir bekleme uygulanır.
    let sonTazeleme = Date.now();
    const onFocus = () => {
      if (Date.now() - sonTazeleme < 20000) return;
      sonTazeleme = Date.now();
      load();
    };
    window.addEventListener("focus", onFocus);
    const onVisible = () => document.visibilityState === "visible" && onFocus();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  // Dışarı tıklayınca kapat
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  function kaldirmayiAc(d: ExpiringDoc) {
    setKaldirilacak(d);
    setKaldirmaKodu("");
    setKaldirmaHatasi("");
  }
  function kaldirmayiKapat() {
    setKaldirilacak(null);
    setKaldirmaKodu("");
    setKaldirmaHatasi("");
  }
  async function kaldirmayiOnayla() {
    if (!kaldirilacak || !profile) return;
    if (kaldirmaKodu !== KALDIRMA_KODU) {
      setKaldirmaHatasi("Kod hatalı — 4 adet sıfır (0000) girin.");
      return;
    }
    setKaldiriliyor(true);
    const { error: err } = await supabase.from("dismissed_notifications").insert({
      user_id: profile.id,
      notification_key: kaldirilacak.id,
    });
    setKaldiriliyor(false);
    if (err) {
      setKaldirmaHatasi("Kaldırılamadı: " + err.message);
      return;
    }
    setDismissedIds((prev) => new Set(prev).add(kaldirilacak.id));
    kaldirmayiKapat();
  }

  const expiringDocsGorunur = expiringDocs.filter((d) => !dismissedIds.has(d.id));
  const expiringAdrsGorunur = expiringAdrs.filter((d) => !dismissedIds.has(d.id));

  const total =
    pendingUsers.length + expiringDocsGorunur.length + expiringAdrsGorunur.length;

  const allDocs = [...expiringDocsGorunur, ...expiringAdrsGorunur].sort(
    (a, b) => a.days_left - b.days_left
  );

  return (
    <div className="sm:relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative p-2 rounded hover:bg-gray-100"
        title={total > 0 ? `${total} bildirim` : "Bildirim yok"}
      >
        <span className="text-lg">🔔</span>
        {total > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[11px] font-bold flex items-center justify-center leading-none">
            {total > 99 ? "99+" : total}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed left-2 right-2 top-14 sm:absolute sm:left-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96 bg-white border rounded-xl shadow-xl z-50 overflow-hidden max-h-[80vh] flex flex-col">
          {/* Başlık */}
          <div className="p-3 border-b font-medium text-sm flex items-center justify-between">
            <span>Bildirimler {total > 0 && `(${total})`}</span>
            <button
              onClick={() => { setOpen(false); router.push("/settings?tab=bildirimler"); }}
              className="text-xs text-gray-400 hover:text-gray-700"
            >
              ⚙ Ayarlar
            </button>
          </div>

          <div className="overflow-y-auto flex-1">
            {total === 0 && (
              <p className="p-4 text-sm text-gray-500 text-center">
                Tüm belgeler güncel. ✓
              </p>
            )}

            {/* Onay bekleyenler — sadece super_admin */}
            {pendingUsers.length > 0 && (
              <div>
                <div className="px-3 py-1.5 bg-gray-50 text-xs font-medium text-gray-500 border-b">
                  Onay bekleyen kullanıcılar
                </div>
                {pendingUsers.map((u) => (
                  <div key={u.id} className="px-3 py-2.5 border-b text-sm">
                    <div className="font-medium">{u.full_name || "İsimsiz"}</div>
                    <div className="text-gray-400 text-xs">{u.email}</div>
                  </div>
                ))}
                <button
                  onClick={() => { setOpen(false); router.push("/admin"); }}
                  className="w-full py-2 text-xs font-medium text-center bg-black text-white hover:bg-gray-800"
                >
                  Yönetim → Onayla
                </button>
              </div>
            )}

            {/* Belge + ADR uyarıları */}
            {allDocs.length > 0 && (
              <div>
                <div className="px-3 py-1.5 bg-gray-50 text-xs font-medium text-gray-500 border-b">
                  Süre uyarıları
                  <span className="ml-1 text-gray-400">
                    (son {settings.doc_expiry_days} gün)
                  </span>
                </div>
                {allDocs.map((d, i) => (
                  <div key={`${d.id}-${i}`} className="px-3 py-2.5 border-b text-sm flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{d.title}</div>
                      {d.firm_name && (
                        <div className="text-gray-400 text-xs">{d.firm_name}</div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className={`text-[11px] px-2 py-0.5 rounded whitespace-nowrap ${daysBadgeClass(d.days_left)}`}>
                        {daysLabel(d.days_left)}
                      </span>
                      <button
                        onClick={() => kaldirmayiAc(d)}
                        title="Bildirimi kaldır"
                        className="text-gray-300 hover:text-red-600 text-sm leading-none px-1"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* BİLDİRİM KALDIRMA ONAYI — firma silmedeki ile aynı "4 adet sıfır"
          deseni: yönetici tamamlanmamış bir işi yanlışlıkla kapatmasın. */}
      {kaldirilacak && (
        <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-sm w-full p-5">
            <h2 className="text-lg font-bold text-red-700 mb-1">⚠ Bildirimi Kaldır</h2>
            <p className="text-sm mb-3 truncate">
              <strong>{kaldirilacak.title}</strong>
            </p>

            <div className="bg-red-50 border border-red-200 rounded p-3 text-sm text-red-900 mb-4">
              Bu, yalnızca uyarıyı zilinden gizler — belgenin/tarihin kendisi
              değişmez, sorun hâlâ çözülmemiş olabilir.
            </div>

            <label className="block mb-3">
              <span className="text-sm font-medium">
                Onaylamak için <strong>4 adet sıfır</strong> tuşlayın
              </span>
              <input
                autoFocus
                inputMode="numeric"
                maxLength={4}
                placeholder="0000"
                className="border-2 p-3 w-full rounded mt-1 text-center text-2xl tracking-[0.5em] font-mono"
                value={kaldirmaKodu}
                onChange={(e) => {
                  setKaldirmaKodu(e.target.value.replace(/\D/g, "").slice(0, 4));
                  setKaldirmaHatasi("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && kaldirmaKodu === KALDIRMA_KODU) kaldirmayiOnayla();
                  if (e.key === "Escape") kaldirmayiKapat();
                }}
              />
            </label>

            {kaldirmaHatasi && (
              <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded p-2 mb-3">
                {kaldirmaHatasi}
              </p>
            )}

            <div className="flex gap-2 justify-end">
              <button
                onClick={kaldirmayiKapat}
                disabled={kaldiriliyor}
                className="px-4 py-2 border rounded text-sm"
              >
                Vazgeç
              </button>
              <button
                onClick={kaldirmayiOnayla}
                disabled={kaldiriliyor || kaldirmaKodu !== KALDIRMA_KODU}
                className="px-4 py-2 bg-red-600 text-white rounded text-sm disabled:opacity-40"
              >
                {kaldiriliyor ? "Kaldırılıyor..." : "Bildirimi Kaldır"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
