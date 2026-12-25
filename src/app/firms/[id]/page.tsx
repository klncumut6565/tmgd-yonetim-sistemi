"use client";

// FİRMA DETAY — Sekmeli yapı (ROADMAP T-027)
// YENİ:
//  - "Belge Takip" sekmesi: faaliyet konularına göre şekillenen, akordeon
//    görünümlü belge/görev takip listesi + genel ilerleme yüzdesi
//  - Genel sekmesi: faaliyet konuları (çoklu seçim), sözleşme tarihi, logo

import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabase/client";
import { authFetch } from "@/lib/supabase/authFetch";
import { useUser } from "@/hooks/useUser";
import { TMFB_KAPSAMDISI, atananFirmaIdleri, kapsamdisiTumunuGorur } from "@/lib/firmaGorunurluk";
import { hataCevir } from "@/lib/hataCevir";
import {
  ACTIVITIES,
  ACTIVITY_LABELS,
  buildChecklist,
  ChecklistSection,
  codeLabel,
  codeSection,
} from "@/lib/belgeKatalogu";
import FirmScopedCrud from "@/components/FirmScopedCrud";
import KimyasalEnvanter from "@/components/KimyasalEnvanter";
import TasimaEvraki from "@/components/TasimaEvraki";
import Sevkiyatlar from "@/components/Sevkiyatlar";
import GorevliListesi from "@/components/GorevliListesi";
import PdfSayfaGoruntuleyici from "@/components/PdfSayfaGoruntuleyici";
import SurucuListesi from "@/components/SurucuListesi";
import AracEvraklari from "@/components/AracEvraklari";
import BelgeOlusturForm from "@/components/BelgeOlusturForm";
import DateInput from "@/components/DateInput";
import FirmAuditTab from "@/components/audit/FirmAuditTab";
import FirmNotesTab from "@/components/notes/FirmNotesTab";
import FirmBelgeBildirimleri from "@/components/notes/FirmBelgeBildirimleri";
import { firmaLogoAdresi, logoKucukKopyaYukle } from "@/lib/depoOnbellek";
import {
  VEHICLE_FIELDS,
  DRIVER_FIELDS,
  EMPLOYEE_FIELDS,
  VISIT_FIELDS,
  VISIT_REPORT_TEMPLATE,
} from "@/lib/firmScopedFields";
import { dosyaSikistir } from "@/lib/dosyaSikistir";
import { depoImzaliUrl, depoSil, depoYukle } from "@/lib/depo";

type Firm = {
  id: string;
  name: string;
  tax_number: string | null;
  city: string | null;
  district: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  status: string;
  activities: string[] | null;
  contract_start: string | null;
  logo_url: string | null;
  // Migration 077 — çalıştırılmadıysa undefined gelir.
  tmfb_numarasi?: string | null;
  tmfb_gecerlilik_tarihi?: string | null;
};

type Row = Record<string, unknown> & { id: string };

type BelgeRow = {
  id: string;
  code: string;
  period: string;
  done: boolean;
  file_path: string | null;
  valid_until: string | null;
};

type Attachment = {
  id: string;
  code: string;
  period: string;
  file_path: string;
  file_name: string;
};

const TABS = [
  { key: "belge_takip", label: "Belge Takip" },
  { key: "tasks", label: "Görevler" },
  { key: "documents", label: "Belgeler" },
  { key: "belge_olustur", label: "Belge Oluştur" },
  { key: "vehicles", label: "Araçlar" },
  { key: "drivers", label: "Sürücüler" },
  { key: "employees", label: "Personeller" },
  { key: "visits", label: "Ziyaretler" },
  { key: "adr_transport", label: "Taşıma Evrakı" },
  { key: "genel", label: "Firma Bilgileri" },
  { key: "denetim", label: "🔒 Denetim İzi" },
  { key: "notlar", label: "📝 Notlar" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

// Her sekmenin listede göstereceği kolonlar
// NOT: "documents" artık genel tablo yerine firm_belge_dosyalari'ndan
// birleştirilmiş özel bir görünüm kullanıyor (aşağıda ayrıca render edilir).
const TAB_COLUMNS: Record<string, { key: string; label: string }[]> = {
  tasks: [
    { key: "title", label: "Görev" },
    { key: "status", label: "Durum" },
    { key: "priority", label: "Öncelik" },
    { key: "due_date", label: "Termin" },
  ],
  vehicles: [
    { key: "plate_number", label: "Plaka" },
    { key: "brand", label: "Marka" },
    { key: "adr_valid_until", label: "ADR Geçerlilik" },
    { key: "status", label: "Durum" },
  ],
  drivers: [
    { key: "first_name", label: "Ad" },
    { key: "last_name", label: "Soyad" },
    { key: "adr_certificate_no", label: "ADR Belge No" },
    { key: "adr_valid_until", label: "ADR Geçerlilik" },
  ],
  employees: [
    { key: "first_name", label: "Ad" },
    { key: "last_name", label: "Soyad" },
    { key: "department", label: "Departman" },
    { key: "position", label: "Pozisyon" },
  ],
  visits: [
    { key: "visit_date", label: "Tarih" },
    { key: "visit_type", label: "Tür" },
    { key: "summary", label: "Özet" },
    { key: "next_visit_date", label: "Sonraki Ziyaret" },
  ],
};

const ORDER_BY: Record<string, string> = {
  tasks: "created_at",
  vehicles: "created_at",
  drivers: "created_at",
  employees: "created_at",
  visits: "visit_date",
};

const TR_VALUES: Record<string, string> = {
  todo: "Yapılacak",
  in_progress: "Devam Ediyor",
  review: "Kontrolde",
  completed: "Tamamlandı",
  cancelled: "İptal",
  low: "Düşük",
  medium: "Orta",
  high: "Yüksek",
  critical: "Kritik",
  draft: "Taslak",
  active: "Aktif",
  inactive: "Pasif",
  passive: "Pasif",
  archived: "Arşiv",
  tmfb_kapsamdisi: "TMFB Kapsamdışı",
  sold: "Satıldı",
};

function display(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  const s = String(value);
  return TR_VALUES[s] || s;
}

/**
 * Alt sekmeler (Araç/Sürücü/Personel/ADR gibi ikinci seviye sekmeler)
 * için aynı "küp yüzeyi döner gibi" geçiş animasyonunu üretir. Ana
 * sekme geçişindeki (sekmeDegistir) mantığın tekrar kullanılabilir
 * hâli — CSS class'ları (tab-flip-out/in) FirmDetailPage içindeki
 * <style jsx> bloğundan (aynı component ağacı) miras alınır.
 */
function useAltSekmeGecis<T>(setValue: (v: T) => void) {
  const [asama, setAsama] = useState<"in" | "out">("in");
  const zamanlayici = useRef<ReturnType<typeof setTimeout> | null>(null);
  function degistir(yeni: T, mevcut: T) {
    if (yeni === mevcut) return;
    if (zamanlayici.current) clearTimeout(zamanlayici.current);
    setAsama("out");
    zamanlayici.current = setTimeout(() => {
      setValue(yeni);
      setAsama("in");
    }, 140);
  }
  return { asama, degistir };
}

export default function FirmDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<div className="p-8 text-gray-500">Yükleniyor...</div>}>
      <FirmDetailInner params={params} />
    </Suspense>
  );
}

function FirmDetailInner({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const searchParams = useSearchParams();
  const { canWrite, profile } = useUser();
  // TMFB Kapsamdışı firmalar yalnızca atanmış kullanıcıya açılır
  // (süper yönetici ve yönetici hepsini görür).
  const [atananIdler, setAtananIdler] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!profile?.id) return;
    atananFirmaIdleri(profile.id).then(setAtananIdler);
  }, [profile?.id]);
  const isSuperAdminOnly = profile?.role === "super_admin";
  // Notlar: super_admin + admin + tmgd (RLS: 073_firm_notes_admin_tmgd.sql)
  const notlarYetkili = profile?.role === "super_admin" || profile?.role === "admin" || profile?.role === "tmgd";
  const isCompany = profile?.role === "company";
  // Firma (company) rolünden gizlenen sekmeler: Görevler, Belgeler,
  // Belge Oluştur, Firma Bilgileri (genel).
  const COMPANY_GIZLI_SEKMELER: TabKey[] = ["tasks", "documents", "belge_olustur", "genel"];

  const [firm, setFirm] = useState<Firm | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<TabKey>("belge_takip");
  // Sekmeler arası "küp yüzeyi döner gibi" geçiş animasyonu: sekme
  // değiştiğinde önce mevcut içerik kısa bir dönüşle (rotateY) kaybolur,
  // hemen ardından yeni sekme içeriği ters yönden dönerek belirir.
  // Framer Motion gibi bir kütüphaneye ihtiyaç duymadan, sadece CSS
  // keyframe + React state ile iki aşamalı (çıkış/giriş) bir geçiş.
  const [tabGecisAsamasi, setTabGecisAsamasi] = useState<"in" | "out">("in");
  const tabGecisZamanlayici = useRef<ReturnType<typeof setTimeout> | null>(null);
  function sekmeDegistir(yeniTab: TabKey) {
    if (yeniTab === tab) return;
    if (tabGecisZamanlayici.current) clearTimeout(tabGecisZamanlayici.current);
    setTabGecisAsamasi("out");
    tabGecisZamanlayici.current = setTimeout(() => {
      setTab(yeniTab);
      setTabGecisAsamasi("in");
    }, 140);
  }
  const [adrAltSekme, setAdrAltSekme] = useState<"evrak" | "envanter" | "sevkiyat">("evrak");
  // Sevkiyatlar sekmesinden "Aç" ile Taşıma Evrakı editörüne geçilirken
  // hangi evrağın otomatik yükleneceği.
  const [preselectEvrakId, setPreselectEvrakId] = useState<string | undefined>(undefined);
  const [personelAltSekme, setPersonelAltSekme] = useState<"liste" | "gorevli">("liste");
  const [surucuAltSekme, setSurucuAltSekme] = useState<"liste" | "surucu_listesi">("liste");
  const [aracAltSekme, setAracAltSekme] = useState<"liste" | "arac_evraki">("liste");
  const aracAltGecis = useAltSekmeGecis<typeof aracAltSekme>(setAracAltSekme);
  const surucuAltGecis = useAltSekmeGecis<typeof surucuAltSekme>(setSurucuAltSekme);
  const personelAltGecis = useAltSekmeGecis<typeof personelAltSekme>(setPersonelAltSekme);
  const adrAltGecis = useAltSekmeGecis<typeof adrAltSekme>(setAdrAltSekme);
  // Mobilden Tara dönüşünde Araç Evrakı Oluştur'un hangi aracı seçili
  // göstereceği (bkz. AracEvraklari 'preselectVehicleId' prop'u).
  const [aracEvrakiPreselectId, setAracEvrakiPreselectId] = useState<string | undefined>(undefined);
  const [evrakPrefillUns, setEvrakPrefillUns] = useState<string[]>([]);
  const [evrakPrefillMiktar, setEvrakPrefillMiktar] = useState<number | undefined>(undefined);

  // Firma içinden hızlı görev ekleme (Görevler sekmesi)
  const [yeniGorevBaslik, setYeniGorevBaslik] = useState("");
  const [gorevEkleniyor, setGorevEkleniyor] = useState(false);
  const [gorevHatasi, setGorevHatasi] = useState("");

  async function gorevEkle() {
    const baslik = yeniGorevBaslik.trim();
    if (!baslik) return;
    setGorevEkleniyor(true);
    setGorevHatasi("");

    const { error } = await supabase.from("tasks").insert({
      title: baslik,
      firm_id: id,
      status: "todo",
      priority: "medium",
    });

    setGorevEkleniyor(false);

    if (error) {
      setGorevHatasi(hataCevir(error.message));
      return;
    }
    setYeniGorevBaslik("");
    loadRows("tasks");
  }

  // ADR Asistani veya harici baglantilar icin: /firms/<id>?tab=belge_olustur
  // gibi bir URL, dogrudan o sekmeyi acar. ?evrak_un=1203,1170 ise Tasima
  // Evraki formunda envanterden eslesen ilk kaydi otomatik secer.
  useEffect(() => {
    const tabParam = searchParams.get("tab");
    const validTabs: TabKey[] = [
      "belge_takip", "tasks", "documents", "belge_olustur",
      "vehicles", "drivers", "employees", "visits",
      "adr_transport", "genel", "denetim", "notlar",
    ];
    if (
      tabParam &&
      (validTabs as string[]).includes(tabParam) &&
      !(isCompany && COMPANY_GIZLI_SEKMELER.includes(tabParam as TabKey))
    ) {
      setTab(tabParam as TabKey);
    }

    const evrakUnParam = searchParams.get("evrak_un");
    if (evrakUnParam) {
      setEvrakPrefillUns(evrakUnParam.split(",").map((s) => s.trim()).filter(Boolean));
    }
    const evrakMiktarParam = searchParams.get("evrak_miktar");
    if (evrakMiktarParam) {
      const sayi = Number(evrakMiktarParam);
      if (Number.isFinite(sayi) && sayi > 0) setEvrakPrefillMiktar(sayi);
    }

    // Mobilden Tara dönüşü: hangi alt sekmeye (ve — araç evrakı için —
    // hangi araca) geri dönüleceğini belirtir. Bkz.
    // /api/belge-tarama/baslat route.ts (returnTo üretimi).
    const altParam = searchParams.get("alt");
    if (altParam === "arac_evraki") setAracAltSekme("arac_evraki");
    if (altParam === "surucu_listesi") setSurucuAltSekme("surucu_listesi");
    // Asistan/harici bağlantılar için: ?tab=adr_transport&alt=sevkiyat gibi
    // alt menüyü doğrudan açar ("liste" sekmeye göre çözülür).
    if (tabParam === "adr_transport" && (altParam === "evrak" || altParam === "sevkiyat" || altParam === "envanter")) {
      setAdrAltSekme(altParam);
    }
    if (tabParam === "employees" && (altParam === "liste" || altParam === "gorevli")) setPersonelAltSekme(altParam);
    if (tabParam === "drivers" && altParam === "liste") setSurucuAltSekme("liste");
    if (tabParam === "vehicles" && altParam === "liste") setAracAltSekme("liste");

    const aracIdParam = searchParams.get("arac_id");
    if (aracIdParam) setAracEvrakiPreselectId(aracIdParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Firma Bilgileri sekmesinden ayrılınca düzenleme modu sıfırlanır —
  // sekmeye her dönüşte güvenli (salt okunur) görünümle başlanır.
  useEffect(() => {
    if (tab !== "genel") setEditMode(false);
  }, [tab]);

  // Genel sekmesi form durumu
  const [form, setForm] = useState<Partial<Firm>>({});
  const [editMode, setEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState("");
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoUploading, setLogoUploading] = useState(false);

  // Liste sekmeleri
  const [rows, setRows] = useState<Row[]>([]);
  const [rowsLoading, setRowsLoading] = useState(false);

  // Belge Takip
  const [belgeler, setBelgeler] = useState<BelgeRow[]>([]);
  const [belgeLoading, setBelgeLoading] = useState(false);
  const [openSection, setOpenSection] = useState<string | null>(null);
  // Bildirimden gelinince vurgulanacak kayıt: ?vurgu=bt:AS3 | ae:arac_muayene | vehicles:<id> | drivers:<id>
  const vurgu = searchParams.get("vurgu");
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [fileMsg, setFileMsg] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [visitByPeriod, setVisitByPeriod] = useState<Record<string, string>>({});

  const loadFirm = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from("firms")
      .select("*")
      .eq("id", id)
      .single();

    const f = (data as Firm) || null;
    setFirm(f);
    setForm(f || {});
    setLoading(false);

    // Logo önizlemesi için imzalı URL üret
    if (f?.logo_url) {
      // Küçük kopya + önbellekli imzalı adres (veri tasarrufu)
      setLogoUrl(await firmaLogoAdresi(f.logo_url));
    } else {
      setLogoUrl(null);
    }
  }, [id]);

  const loadRows = useCallback(
    async (table: string) => {
      setRowsLoading(true);
      const { data } = await supabase
        .from(table)
        .select("*")
        .eq("firm_id", id)
        .order(ORDER_BY[table] || "created_at", { ascending: false })
        .limit(100);

      setRows((data as Row[]) || []);
      setRowsLoading(false);
    },
    [id]
  );

  const loadBelgeler = useCallback(async () => {
    setBelgeLoading(true);
    const [belgelerRes, ekRes, visitRes] = await Promise.all([
      supabase
        .from("firm_belgeleri")
        .select("id, code, period, done, file_path, valid_until")
        .eq("firm_id", id),
      supabase
        .from("firm_belge_dosyalari")
        .select("id, code, period, file_path, file_name")
        .eq("firm_id", id)
        .order("uploaded_at", { ascending: true }),
      supabase
        .from("visits")
        .select("id, period, visit_date")
        .eq("firm_id", id)
        .neq("period", ""),
    ]);
    setBelgeler((belgelerRes.data as BelgeRow[]) || []);

    if (ekRes.error) {
      setAttachments([]);
      if (/does not exist|not find the table/i.test(ekRes.error.message || "")) {
        setFileMsg(
          "Çoklu dosya eki özelliği için veritabanı güncellemesi (migration 011) henüz çalıştırılmamış. " +
            "Supabase → SQL Editor'de database/011_belge_dosya_ekleri.sql dosyasını çalıştır."
        );
      }
    } else {
      setAttachments((ekRes.data as Attachment[]) || []);
    }

    if (visitRes.error) {
      setVisitByPeriod({});
      if (/does not exist/i.test(visitRes.error.message || "")) {
        setFileMsg(
          "Ziyaret tarihi bağlantısı için veritabanı güncellemesi (migration 020) henüz çalıştırılmamış. " +
            "Supabase → SQL Editor'de database/020_ziyaret_donem_baglantisi.sql dosyasını çalıştır."
        );
      }
    } else {
      const map: Record<string, string> = {};
      (visitRes.data || []).forEach((v: { period: string; visit_date: string }) => {
        map[v.period] = v.visit_date;
      });
      setVisitByPeriod(map);
    }

    setBelgeLoading(false);
  }, [id]);

  useEffect(() => {
    loadFirm();
  }, [loadFirm]);

  useEffect(() => {
    if (tab === "belge_takip" || tab === "documents") loadBelgeler();
    else if (tab === "tasks") loadRows(tab);
  }, [tab, loadRows, loadBelgeler]);

  // Araçlar / Sürücüler yalnızca Taşımacı faaliyeti olan firmalarda anlamlı —
  // taşımacılık faaliyeti olmayan firmalarda bu sekmeler gizlenir.
  const isTasimaci = (firm?.activities || []).includes("tasimaci");
  const TASIMACI_SEKMELERI: TabKey[] = ["vehicles", "drivers"];
  const visibleTabs = TABS.filter((t) => {
    if (t.key === "denetim") return isSuperAdminOnly;
    if (t.key === "notlar") return notlarYetkili;
    if (isCompany && COMPANY_GIZLI_SEKMELER.includes(t.key)) return false;
    return isTasimaci || !TASIMACI_SEKMELERI.includes(t.key);
  });

  // Firma yüklendiğinde/faaliyeti değiştiğinde, o an gizli bir sekmedeysek
  // (örn. Taşımacı işaretini kaldırdıysak) otomatik olarak Belge Takip'e dön.
  useEffect(() => {
    if (firm && !isTasimaci && TASIMACI_SEKMELERI.includes(tab)) {
      setTab("belge_takip");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firm, isTasimaci]);

  // Firma (company) rolü, gizli sekmelerden birine (örn. eski bir yer
  // imi veya doğrudan URL ile) düşerse Belge Takip'e yönlendirilir.
  useEffect(() => {
    if (isCompany && COMPANY_GIZLI_SEKMELER.includes(tab)) {
      setTab("belge_takip");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCompany, tab]);

  // Takip bölümleri — firma faaliyetlerine göre
  const sections: ChecklistSection[] = useMemo(() => {
    if (!firm) return [];
    return buildChecklist(firm.activities || [], firm.contract_start);
  }, [firm]);

  // ---- Bildirimden gelinen kaydı vurgula -----------------------------------
  // Belge Takip maddesinin bölümü kapalıysa açılır.
  useEffect(() => {
    if (!vurgu || !vurgu.startsWith("bt:") || tab !== "belge_takip") return;
    const kod = vurgu.slice(3);
    const sec = sections.find((sc) => sc.items.some((it) => it.code === kod));
    if (sec) setOpenSection(sec.key);
  }, [vurgu, tab, sections]);

  // Hedef satır/kart ekrana gelince ortalanır ve turuncu çerçeveyle ~6 sn
  // vurgulanır. Satırlar data-vurgu niteliği taşır (Belge Takip, Araç Evrakı,
  // Araçlar ve Sürücüler listeleri). Veri geç yüklenebildiği için kısa süre beklenir.
  useEffect(() => {
    if (!vurgu) return;
    let bitti = false;
    let temizle: (() => void) | null = null;
    const bas = Date.now();
    const ara = setInterval(() => {
      if (bitti) return;
      const sec = `[data-vurgu="${vurgu.replace(/["\\]/g, "")}"]`;
      const el = document.querySelector<HTMLElement>(sec);
      if (!el) {
        if (Date.now() - bas > 10000) clearInterval(ara);
        return;
      }
      bitti = true;
      clearInterval(ara);
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      const eski = { outline: el.style.outline, offset: el.style.outlineOffset, bg: el.style.backgroundColor, tr: el.style.transition };
      el.style.transition = "outline-color 0.6s, background-color 0.6s";
      el.style.outline = "3px solid #f97316";
      el.style.outlineOffset = "2px";
      el.style.backgroundColor = "#fff7ed";
      const t = setTimeout(() => {
        el.style.outline = eski.outline;
        el.style.outlineOffset = eski.offset;
        el.style.backgroundColor = eski.bg;
        el.style.transition = eski.tr;
      }, 6000);
      temizle = () => clearTimeout(t);
    }, 300);
    return () => {
      bitti = true;
      clearInterval(ara);
      temizle?.();
    };
  }, [vurgu, tab, aracAltSekme, surucuAltSekme, openSection]);

  const doneSet = useMemo(() => {
    const s = new Set<string>();
    belgeler.forEach((b) => {
      if (b.done) s.add(`${b.code}|${b.period}`);
    });
    return s;
  }, [belgeler]);

  // Her madde için yüklenmiş dosyalar (birden fazla olabilir)
  const attachmentsByItem = useMemo(() => {
    const m = new Map<string, Attachment[]>();
    attachments.forEach((a) => {
      const key = `${a.code}|${a.period}`;
      const list = m.get(key) || [];
      list.push(a);
      m.set(key, list);
    });
    return m;
  }, [attachments]);

  // Her madde için (varsa) girilmiş geçerlilik tarihi
  const expiryMap = useMemo(() => {
    const m = new Map<string, string>();
    belgeler.forEach((b) => {
      if (b.valid_until) m.set(`${b.code}|${b.period}`, b.valid_until);
    });
    return m;
  }, [belgeler]);

  /**
   * TMGD Hizmet Sözleşmesi (S1) satırındaki başlangıç tarihi.
   *
   * Bu tarih firms.contract_start alanına yazılır — belge takip listesinde
   * ayrı tutulmaz. Sebebi: sistem bu tarihi ziyaret raporu aylarını ve
   * yıllık faaliyet raporlarını üretmek için kullanıyor (belgeKatalogu.ts).
   * İki ayrı yerde tarih tutmak, listenin yanlış üretilmesine yol açardı.
   */
  async function updateContractStart(date: string) {
    if (!canWrite) return;
    // Sözleşme tarihi zorunlu — silinemez (boşaltılırsa Yıllık Faaliyet
    // Raporu / ziyaret listeleri hesaplanamaz).
    if (!date) {
      setFileMsg("Sözleşme başlangıç tarihi zorunludur, boş bırakılamaz.");
      return;
    }
    const { error } = await supabase
      .from("firms")
      .update({ contract_start: date })
      .eq("id", id);
    if (error) {
      setFileMsg("Sözleşme başlangıç tarihi kaydedilemedi: " + hataCevir(error));
      return;
    }
    // Firma bilgisini tazele — checklist (ziyaret ayları / yıllık raporlar)
    // bu tarihe göre yeniden üretilir.
    const { data } = await supabase.from("firms").select("*").eq("id", id).single();
    if (data) setFirm(data as Firm);
  }

  /**
   * Ortam değişkeni NEXT_PUBLIC_TARAYICI_URL ayarlıysa mobil tarama
   * butonu gösterilir. Ayarlı değilse (tarayici_ios henüz deploy
   * edilmemişse) buton hiç görünmez — bozuk bir bağlantı sunulmaz.
   */
  const tarayiciYapilandirilmis = !!process.env.NEXT_PUBLIC_TARAYICI_URL;

  /**
   * Belge Takip satırındaki "📷 Mobilden Tara" butonu.
   *
   * Ayrı bir PWA'ya (klncumut6565/tarayici_ios) yönlendirir; tarama
   * bitince PDF otomatik olarak /api/belge-tarama/callback ucuna
   * gönderilip bu satıra eklenir — kullanıcı manuel dosya seçmez.
   *
   * Pencere ÖNCE (senkron, tıklama olayının içinde) açılır — aradaki
   * authFetch beklemesi yüzünden sonradan window.open çağırmak mobil
   * Safari'de açılır pencere engelleyiciye takılabiliyordu.
   */
  async function mobildenTara(code: string, period: string) {
    const pencere = window.open("", "_blank");
    if (!pencere) {
      setFileMsg("Yeni sekme açılamadı — tarayıcının açılır pencere engelleyicisini kontrol et.");
      return;
    }

    try {
      const res = await authFetch("/api/belge-tarama/baslat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firmId: id, code, period }),
      });
      const json = await res.json();

      if (!res.ok || !json.url) {
        pencere.close();
        setFileMsg(json.error ?? "Tarama başlatılamadı.");
        return;
      }

      pencere.location.href = json.url;
    } catch (e) {
      pencere.close();
      setFileMsg("Tarama başlatılamadı: " + (e instanceof Error ? e.message : String(e)));
    }
  }

  async function updateExpiry(code: string, period: string, date: string) {
    if (!canWrite) return;
    const { error } = await supabase.from("firm_belgeleri").upsert(
      { firm_id: id, code, period, valid_until: date || null },
      { onConflict: "firm_id,code,period" }
    );
    if (error) {
      setFileMsg("Geçerlilik tarihi kaydedilemedi: " + hataCevir(error));
      return;
    }
    loadBelgeler();
  }

  // Ziyaret Raporu (ZR) maddeleri için — Ziyaretler özelliğiyle bağlantılı:
  // tarih seçildiğinde o ay için GERÇEK bir visits kaydı oluşturulur/
  // güncellenir (Ziyaretler sekmesinde görünür, Firmalar listesindeki
  // "Son Ziyaret" rengini de besler). Boş bırakılırsa bağlantı kaldırılır.
  async function updateVisitDate(period: string, date: string) {
    if (!canWrite) return;

    if (!date) {
      const { error } = await supabase
        .from("visits")
        .delete()
        .eq("firm_id", id)
        .eq("period", period);
      if (error) {
        setFileMsg("Ziyaret tarihi kaldırılamadı: " + hataCevir(error));
        return;
      }
      loadBelgeler();
      return;
    }

    // Kısmi index (WHERE period <> '') kullanıldığı için Supabase'in
    // upsert(onConflict:...) kısayolu bunu eşleştiremiyor — önce mevcut
    // kaydı kontrol edip ona göre update/insert yapıyoruz.
    const { data: existing, error: findErr } = await supabase
      .from("visits")
      .select("id")
      .eq("firm_id", id)
      .eq("period", period)
      .maybeSingle();

    if (findErr) {
      setFileMsg("Ziyaret tarihi kaydedilemedi: " + hataCevir(findErr));
      return;
    }

    const { error } = existing
      ? await supabase.from("visits").update({ visit_date: date }).eq("id", existing.id)
      : await supabase
          .from("visits")
          .insert({ firm_id: id, period, visit_date: date, visit_type: "periyodik" });

    if (error) {
      setFileMsg("Ziyaret tarihi kaydedilemedi: " + hataCevir(error));
      return;
    }

    // Ziyaret tarihi girildiyse o ayın raporu fiilen yapılmış demektir —
    // madde otomatik tamamlandı işaretlenir (dosya yüklemedeki gibi).
    await supabase.from("firm_belgeleri").upsert(
      { firm_id: id, code: "ZR", period, done: true },
      { onConflict: "firm_id,code,period" }
    );

    loadBelgeler();
  }

  function expiryBadge(dateStr: string): { label: string; className: string } {
    const days = Math.round(
      (new Date(dateStr).getTime() - new Date(new Date().toDateString()).getTime()) / 86400000
    );
    const label = days < 0 ? `${Math.abs(days)} gün geçti` : days === 0 ? "Bugün doluyor" : `${days} gün kaldı`;
    const className =
      days < 0
        ? "bg-gray-700 text-gray-100"
        : days <= 7
          ? "bg-red-100 text-red-700"
          : days <= 30
            ? "bg-amber-100 text-amber-800"
            : "bg-green-50 text-green-700";
    return { label, className };
  }

  // Excel/CSV, L1 (ADR Envanter Listesi) gibi liste maddelerinin içe
  // aktarılabilir formatta yüklenebilmesi için desteklenir.
  const ALLOWED_EXT = [".pdf", ".doc", ".docx", ".xlsx", ".xls", ".csv", ".jpg", ".jpeg", ".png"];

  // Birden fazla dosya seçilebilir — her biri ayrı bir ek olarak yüklenir.
  async function uploadItemFiles(code: string, period: string, fileList: FileList) {
    if (!canWrite || fileList.length === 0) return;
    const key = `${code}|${period}`;
    const files = Array.from(fileList);

    const invalid = files.find((f) => {
      const ext = "." + (f.name.split(".").pop() || "").toLowerCase();
      return !ALLOWED_EXT.includes(ext);
    });
    if (invalid) {
      setFileMsg(
        `Desteklenmeyen dosya türü: "${invalid.name}". İzin verilenler: PDF, Word, Excel, CSV, JPEG, PNG.`
      );
      return;
    }

    setUploadingKey(key);
    setFileMsg("");

    for (const hamDosya of files) {
      const file = await dosyaSikistir(hamDosya);
      const safeName = file.name.replace(/[^a-zA-Z0-9_.-]/g, "_");
      const path = `${id}/belge-takip/${code}_${period || "genel"}/${Date.now()}_${safeName}`;

      const { error: upErr } = await depoYukle(path, file, { upsert: true });

      if (upErr) {
        setFileMsg(`"${file.name}" yüklenemedi: ` + hataCevir(upErr));
        continue;
      }

      const { error: dbErr } = await supabase.from("firm_belge_dosyalari").insert({
        firm_id: id,
        code,
        period,
        file_path: path,
        file_name: file.name,
      });
      if (dbErr) {
        setFileMsg(`"${file.name}" kaydedilemedi: ` + hataCevir(dbErr));
      }
    }

    // En az bir dosya eklendiyse madde otomatik "tamamlandı" işaretlenir —
    // dosyaların varlığı zaten maddenin karşılandığının kanıtıdır.
    await supabase.from("firm_belgeleri").upsert(
      { firm_id: id, code, period, done: true },
      { onConflict: "firm_id,code,period" }
    );

    setUploadingKey(null);
    loadBelgeler();
  }

  // ---- Belge Takip: sağ taraftaki dosya önizleme paneli -----------------
  // Seçilen dosya için Storage'dan imzalı bir bağlantı alınır ve panelde
  // gösterilir. PDF ve görseller doğrudan gömülür; Word gibi tarayıcıda
  // açılamayan türlerde indirme bağlantısı sunulur.
  const [onizleme, setOnizleme] = useState<{
    id: string;
    ad: string;
    url: string;
    tur: "pdf" | "gorsel" | "diger";
  } | null>(null);
  const [onizlemeYukleniyor, setOnizlemeYukleniyor] = useState(false);
  // Dar ekranda (< xl) PDF iframe yerine sayfa genişliğine sığdırılmış canvas
  // görüntüleyiciyle gösterilir (mobil tarayıcılar iframe PDF'ini aşırı
  // büyütüp kaydırılamaz hale getiriyordu).
  const [genisEkran, setGenisEkran] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const guncelle = () => setGenisEkran(mq.matches);
    guncelle();
    mq.addEventListener("change", guncelle);
    return () => mq.removeEventListener("change", guncelle);
  }, []);
  // Panel yüklenirken kapatılırsa, geç gelen bağlantı paneli yeniden açmasın.
  const onizlemeIstekRef = useRef(0);
  const onizlemeKapat = useCallback(() => {
    onizlemeIstekRef.current += 1;
    setOnizlemeYukleniyor(false);
    setOnizleme(null);
  }, []);

  function dosyaTuru(ad: string): "pdf" | "gorsel" | "diger" {
    const u = ad.toLowerCase();
    if (u.endsWith(".pdf")) return "pdf";
    if (/\.(jpg|jpeg|png|gif|webp)$/.test(u)) return "gorsel";
    return "diger";
  }

  const onizlemeAc = useCallback(
    async (dosya: { id: string; file_path: string; file_name: string }) => {
      const istek = ++onizlemeIstekRef.current;
      setOnizlemeYukleniyor(true);
      setOnizleme(null);
      // 1 saat: paneli açık bırakıp başka maddelere bakan kullanıcıda
      // bağlantının erken düşmemesi için.
      const { data, error } = await depoImzaliUrl(dosya.file_path, 3600);
      if (istek !== onizlemeIstekRef.current) return; // bu arada kapatıldı / başka dosya açıldı
      setOnizlemeYukleniyor(false);
      if (error || !data?.signedUrl) {
        setFileMsg("Önizleme bağlantısı oluşturulamadı: " + hataCevir(error));
        return;
      }
      setOnizleme({
        id: dosya.id,
        ad: dosya.file_name,
        url: data.signedUrl,
        tur: dosyaTuru(dosya.file_name),
      });
    },
    []
  );

  // Esc ile önizleme panelini kapat.
  useEffect(() => {
    if (!onizleme && !onizlemeYukleniyor) return;
    const tus = (e: KeyboardEvent) => {
      if (e.key === "Escape") onizlemeKapat();
    };
    window.addEventListener("keydown", tus);
    return () => window.removeEventListener("keydown", tus);
  }, [onizleme, onizlemeYukleniyor, onizlemeKapat]);

  async function downloadItemFile(path: string) {
    const { data, error } = await depoImzaliUrl(path, 300);
    if (error || !data?.signedUrl) {
      setFileMsg("İndirme bağlantısı oluşturulamadı: " + hataCevir(error));
      return;
    }
    window.open(data.signedUrl, "_blank");
  }

  async function removeAttachment(attachmentId: string, filePath?: string) {
    if (!canWrite) return;
    const ok = window.confirm("Bu dosya KALICI olarak silinecek. Emin misin?");
    if (!ok) return;

    const { error } = await supabase
      .from("firm_belge_dosyalari")
      .delete()
      .eq("id", attachmentId);

    if (error) {
      setFileMsg("Kaldırılamadı: " + hataCevir(error));
      return;
    }
    // Kayıt silindi; dosyanın kendisini de depodan (R2 + Supabase) sil
    if (filePath) {
      const { error: silErr } = await depoSil([filePath]);
      if (silErr) setFileMsg("Kayıt silindi ama dosya depodan silinemedi: " + silErr.message);
    }
    loadBelgeler();
  }

  const totals = useMemo(() => {
    let total = 0;
    let done = 0;
    sections.forEach((sec) =>
      sec.items.forEach((it) => {
        // Genel ilerleme yüzdesine DAHİL EDİLMEYENLER:
        //  - D4 "Diğer": zorunlu olmayan, serbest ek belgeler.
        //  - AS1-AS8 "Araç ve Sürücü Belgeleri" (AS8 = MSDS/SDS Raporu): ADR/TMGD kapsamı dışında,
        //    taşımacılık faaliyetinin kendi mevzuat belgeleri.
        //  - D2 "Güvenlik Bilgi Formları (GBF/SDS) Dosyası": ilerlemeye sayılmaz.
        //  - D5 "Dilekçe": zorunlu olmayan, ilerlemeye sayılmaz.
        //  - D3 "Kaza / Olay Bildirim Raporları": yalnızca olay olursa düzenlenir
        //    ("varsa"), olmaması eksiklik değildir.
        if (it.code === "D2" || it.code === "D3" || it.code === "D4" || it.code === "D5" || it.code.startsWith("AS")) return;
        total++;
        if (doneSet.has(`${it.code}|${it.period}`)) done++;
      })
    );
    return { total, done, pct: total ? Math.round((done / total) * 100) : 0 };
  }, [sections, doneSet]);

  async function toggleItem(code: string, period: string) {
    if (!canWrite) return;
    const key = `${code}|${period}`;
    const isDone = doneSet.has(key);

    const { error } = await supabase.from("firm_belgeleri").upsert(
      { firm_id: id, code, period, done: !isDone },
      { onConflict: "firm_id,code,period" }
    );
    if (!error) loadBelgeler();
  }

  async function saveFirm() {
    setSaving(true);
    setSaveMsg("");

    const temelAlanlar = {
        name: form.name,
        tax_number: form.tax_number,
        city: form.city,
        district: form.district,
        address: form.address,
        phone: form.phone,
        email: form.email,
        notes: form.notes,
        status: form.status,
        activities: form.activities || [],
        contract_start: form.contract_start || null,
    };
    const tmfbAlanlari = {
      tmfb_numarasi: (form.tmfb_numarasi || "").trim() || null,
      tmfb_gecerlilik_tarihi: form.tmfb_gecerlilik_tarihi ? String(form.tmfb_gecerlilik_tarihi).slice(0, 10) : null,
    };
    let { error } = await supabase
      .from("firms")
      .update({ ...temelAlanlar, ...tmfbAlanlari })
      .eq("id", id);

    // Migration 077 henüz çalıştırılmadıysa TMFB sütunları yoktur — diğer
    // alanları yine kaydet, kullanıcıyı uyar.
    let tmfbUyari = "";
    if (error && /tmfb_(numarasi|gecerlilik_tarihi)/i.test(error.message || "")) {
      ({ error } = await supabase.from("firms").update(temelAlanlar).eq("id", id));
      tmfbUyari = " (TMFB alanları kaydedilemedi — migration 077 çalıştırılmalı)";
    }

    setSaving(false);
    setSaveMsg(error ? "Kaydedilemedi: " + hataCevir(error) : "✓ Kaydedildi" + tmfbUyari);
    if (!error) {
      setEditMode(false);
      loadFirm();
    }
  }

  async function uploadLogo(file: File) {
    setLogoUploading(true);
    const safeName = file.name.replace(/[^a-zA-Z0-9_.-]/g, "_");
    const path = `${id}/logo/${Date.now()}_${safeName}`;
    const { error: upErr } = await depoYukle(path, file, { upsert: true });

    if (upErr) {
      setSaveMsg("Logo yüklenemedi: " + hataCevir(upErr));
    } else {
      await supabase.from("firms").update({ logo_url: path }).eq("id", id);
      await logoKucukKopyaYukle(path, file); // listelerde gösterilecek küçük kopya
      await loadFirm();
      setSaveMsg("✓ Logo güncellendi");
    }
    setLogoUploading(false);
  }

  if (loading) {
    return <div className="p-8 text-gray-500">Yükleniyor...</div>;
  }

  if (firm && firm.status === TMFB_KAPSAMDISI && !kapsamdisiTumunuGorur(profile?.role) && atananIdler === null) {
    return <div className="p-8 text-gray-500">Yükleniyor...</div>;
  }

  if (!firm || (firm.status === TMFB_KAPSAMDISI && !kapsamdisiTumunuGorur(profile?.role) && !atananIdler?.has(firm.id))) {
    return (
      <div className="p-8">
        <p className="text-gray-600 mb-4">
          Firma bulunamadı ya da bu firmaya erişim yetkin yok.
        </p>
        <Link href="/firms" className="underline">
          ← Firmalar listesine dön
        </Link>
      </div>
    );
  }

  const set = (key: keyof Firm) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  function toggleFormActivity(key: string) {
    setForm((f) => {
      const cur = (f.activities as string[]) || [];
      return {
        ...f,
        activities: cur.includes(key)
          ? cur.filter((a) => a !== key)
          : [...cur, key],
      };
    });
  }

  return (
    <div className="p-3 sm:p-8">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <div className="flex items-center gap-3 min-w-0">
          {logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="logo" className="h-10 w-10 object-contain rounded" />
          )}
          <h1 className="text-xl sm:text-3xl font-bold break-words">{firm.name}</h1>
        </div>
        <Link href="/firms" className="text-sm text-gray-500 hover:underline">
          ← Firmalar
        </Link>
      </div>
      <p className="text-gray-500 mb-2">
        {[firm.city, firm.district].filter(Boolean).join(" / ") || "Konum girilmemiş"}
        {" · "}
        <span className="text-gray-700">{display(firm.status)}</span>
      </p>
      {(firm.activities || []).length > 0 && (
        <div className="flex flex-wrap items-center gap-1 mb-4">
          <span className="text-xs text-gray-400 mr-1">Faaliyet Rolleri:</span>
          {(firm.activities || []).map((a) => (
            <span key={a} className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded">
              {ACTIVITY_LABELS[a] || a}
            </span>
          ))}
        </div>
      )}

      {/* Sekmeler */}
      <div className="flex gap-1 border-b mb-6 overflow-x-auto">
        {visibleTabs.map((t) => (
          <button
            key={t.key}
            onClick={() => sekmeDegistir(t.key)}
            className={
              "px-4 py-2 rounded-t whitespace-nowrap " +
              (tab === t.key
                ? "bg-black text-white"
                : "hover:bg-gray-100 text-gray-600")
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Sekme geçiş animasyonu stilleri — component ömrü boyunca sabit,
          her sekme değişiminde yeniden mount olmasın diye key'li div'in
          DIŞINDA tanımlanır. */}
      <style jsx global>{`
        @keyframes tabFlipOut {
          from { opacity: 1; transform: perspective(1200px) rotateY(0deg) translateX(0); }
          to   { opacity: 0; transform: perspective(1200px) rotateY(-22deg) translateX(-10px); }
        }
        @keyframes tabFlipIn {
          from { opacity: 0; transform: perspective(1200px) rotateY(22deg) translateX(10px); }
          to   { opacity: 1; transform: perspective(1200px) rotateY(0deg) translateX(0); }
        }
        .tab-flip-out {
          animation: tabFlipOut 140ms ease-in forwards;
          transform-style: preserve-3d;
          transform-origin: center;
        }
        /* "forwards" ve transform-style: preserve-3d BİLİNÇLİ OLARAK YOK:
           animasyon bittikten sonra sekmede transform kalırsa içindeki
           position: fixed öğeler (mobil dosya önizleme penceresi) ekrana göre
           değil sekmeye göre boyutlanıyordu. Son kare zaten varsayılan
           görünümle aynı (opacity 1, dönme 0), görünür fark yok. */
        .tab-flip-in {
          animation: tabFlipIn 180ms ease-out;
          transform-origin: center;
        }
      `}</style>

      {/* Sekme içeriği — "küp yüzeyi döner gibi" 3D geçiş animasyonu.
          key={tab} ile React her sekme değişiminde bu bloğu yeniden
          mount eder, animasyon her seferinde baştan oynar. */}
      <div key={tab} className={tabGecisAsamasi === "out" ? "tab-flip-out" : "tab-flip-in"}>

      {/* GENEL — düzenlenebilir form */}
      {tab === "genel" && !editMode && (
        <div className="max-w-3xl">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-semibold">Firma Bilgileri</h2>
            {canWrite && (
              <button
                onClick={() => setEditMode(true)}
                className="px-4 py-2 rounded border text-sm hover:bg-gray-50"
              >
                ✎ Düzenle
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4 text-sm">
            <Bilgi label="Firma Adı" value={firm.name} />
            <Bilgi label="Vergi No" value={firm.tax_number} />
            <Bilgi label="Şehir" value={firm.city} />
            <Bilgi label="İlçe" value={firm.district} />
            <Bilgi label="Telefon" value={firm.phone} />
            <Bilgi label="E-posta" value={firm.email} />

            <div className="col-span-2">
              <span className="text-gray-500">Faaliyet konuları</span>
              <div className="flex flex-wrap gap-1 mt-1">
                {(firm.activities || []).length === 0 && (
                  <span className="text-gray-400">—</span>
                )}
                {(firm.activities || []).map((a) => (
                  <span key={a} className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded">
                    {ACTIVITY_LABELS[a] || a}
                  </span>
                ))}
              </div>
            </div>

            <Bilgi label="TMFB No" value={firm.tmfb_numarasi} />
            <Bilgi
              label="TMFB Geçerlilik Tarihi"
              value={firm.tmfb_gecerlilik_tarihi ? new Date(firm.tmfb_gecerlilik_tarihi).toLocaleDateString("tr-TR") : null}
            />
            <Bilgi
              label="Sözleşme / Başlangıç Tarihi"
              value={firm.contract_start ? new Date(firm.contract_start).toLocaleDateString("tr-TR") : null}
            />
            <div>
              <span className="text-gray-500">Firma logosu</span>
              <div className="mt-1">
                {logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoUrl} alt="logo" className="h-10 w-10 object-contain rounded border bg-white" />
                ) : (
                  <span className="text-gray-400">—</span>
                )}
              </div>
            </div>

            <div className="col-span-2">
              <span className="text-gray-500">Adres</span>
              <p className="mt-1">{firm.address || "—"}</p>
            </div>
            <div className="col-span-2">
              <span className="text-gray-500">Notlar</span>
              <p className="mt-1 whitespace-pre-wrap">{firm.notes || "—"}</p>
            </div>
            <Bilgi label="Durum" value={display(firm.status)} />
          </div>

          {!canWrite && (
            <p className="mt-6 text-sm text-gray-400">
              Hesabın salt okunur — firma bilgilerini görüntüleyebilir ama değiştiremezsin.
            </p>
          )}
        </div>
      )}

      {tab === "genel" && editMode && (
        <div className="max-w-3xl">
          <div className="grid grid-cols-2 gap-4">
            <label className="block">
              <span className="text-sm text-gray-600">Firma Adı *</span>
              <input className="border p-2 w-full rounded mt-1" value={form.name || ""} onChange={set("name")} />
            </label>
            <label className="block">
              <span className="text-sm text-gray-600">Vergi No</span>
              {/* Uzunluk sınırı yok: bu alana vergi dairesiyle birlikte tam
                  bilgi yazılabiliyor (bkz. migration 026). */}
              <input
                className="border p-2 w-full rounded mt-1"
                placeholder="Örn. Küçükköy Vergi Dairesi / 0790003218"
                value={form.tax_number || ""}
                onChange={set("tax_number")}
              />
            </label>
            <label className="block">
              <span className="text-sm text-gray-600">Şehir</span>
              <input className="border p-2 w-full rounded mt-1" value={form.city || ""} onChange={set("city")} />
            </label>
            <label className="block">
              <span className="text-sm text-gray-600">İlçe</span>
              <input className="border p-2 w-full rounded mt-1" value={form.district || ""} onChange={set("district")} />
            </label>
            <label className="block">
              <span className="text-sm text-gray-600">Telefon</span>
              <input className="border p-2 w-full rounded mt-1" value={form.phone || ""} onChange={set("phone")} />
            </label>
            <label className="block">
              <span className="text-sm text-gray-600">E-posta</span>
              <input className="border p-2 w-full rounded mt-1" value={form.email || ""} onChange={set("email")} />
            </label>

            {/* Faaliyet konuları */}
            <div className="col-span-2">
              <span className="text-sm text-gray-600">
                Faaliyet konuları <span className="text-gray-400">(birden fazla seçebilirsiniz)</span>
              </span>
              <div className="grid grid-cols-4 gap-2 mt-1">
                {ACTIVITIES.map((a) => {
                  const selected = ((form.activities as string[]) || []).includes(a.key);
                  return (
                    <button
                      key={a.key}
                      type="button"
                      disabled={!canWrite}
                      onClick={() => toggleFormActivity(a.key)}
                      className={
                        "border rounded px-2 py-1.5 text-sm transition " +
                        (selected
                          ? "bg-blue-600 text-white border-blue-600"
                          : "hover:bg-gray-50") +
                        (!canWrite ? " opacity-60 cursor-not-allowed" : "")
                      }
                    >
                      {a.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block">
              <span className="text-sm text-gray-600">TMFB No</span>
              <input
                className="border p-2 w-full rounded mt-1"
                placeholder="Örn. İST.U-NET.TMFB.59.2703"
                value={form.tmfb_numarasi || ""}
                onChange={set("tmfb_numarasi")}
              />
            </label>
            <label className="block">
              <span className="text-sm text-gray-600">TMFB Geçerlilik Tarihi</span>
              <DateInput
                value={form.tmfb_gecerlilik_tarihi ? String(form.tmfb_gecerlilik_tarihi).slice(0, 10) : ""}
                onChange={(date) => setForm((f) => ({ ...f, tmfb_gecerlilik_tarihi: date }))}
                className="mt-1"
              />
            </label>

            <label className="block">
              <span className="text-sm text-gray-600">
                Sözleşme / Başlangıç Tarihi
              </span>
              <DateInput
                value={form.contract_start || ""}
                onChange={(date) => setForm((f) => ({ ...f, contract_start: date }))}
                className="mt-1"
              />
            </label>

            <p className="text-xs text-gray-400 md:col-span-2">
              TMGD ataması bu ekrandan yapılmaz — Yönetim → Firma Atamaları
              sekmesinden (yalnızca yönetici) yapılır.
            </p>

            {/* Logo */}
            <label className="block">
              <span className="text-sm text-gray-600">Firma logosu</span>
              {logoUrl && (
                <div className="mt-1 mb-2 flex items-center gap-3">
                  <img
                    src={logoUrl}
                    alt="Mevcut logo"
                    className="h-16 w-16 object-contain rounded border bg-white"
                  />
                  <span className="text-xs text-gray-500">
                    Mevcut logo — değiştirmek için yeni dosya seçin.
                  </span>
                </div>
              )}
              <input
                type="file"
                accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                disabled={!canWrite || logoUploading}
                className="border p-2 w-full rounded mt-1 text-sm"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) uploadLogo(f);
                }}
              />
              {logoUploading && (
                <span className="text-xs text-gray-500">Logo yükleniyor...</span>
              )}
            </label>

            <label className="block col-span-2">
              <span className="text-sm text-gray-600">Adres</span>
              <input className="border p-2 w-full rounded mt-1" value={form.address || ""} onChange={set("address")} />
            </label>
            <label className="block col-span-2">
              <span className="text-sm text-gray-600">Notlar</span>
              <textarea className="border p-2 w-full rounded mt-1" rows={3} value={form.notes || ""} onChange={set("notes")} />
            </label>
            <label className="block">
              <span className="text-sm text-gray-600">Durum</span>
              <select className="border p-2 w-full rounded mt-1" value={form.status || "active"} onChange={set("status")}>
                <option value="active">Aktif</option>
                <option value="passive">Pasif</option>
                <option value="archived">Arşiv</option>
                <option value="tmfb_kapsamdisi">TMFB Kapsamdışı</option>
              </select>
            </label>
          </div>

          <div className="mt-6 flex items-center gap-3">
            <button
              onClick={saveFirm}
              disabled={saving}
              className="px-5 py-2 rounded bg-black text-white disabled:opacity-50"
            >
              {saving ? "Kaydediliyor..." : "Kaydet"}
            </button>
            <button
              onClick={() => {
                setForm(firm || {});
                setEditMode(false);
                setSaveMsg("");
              }}
              disabled={saving}
              className="px-5 py-2 rounded border"
            >
              Vazgeç
            </button>
            {saveMsg && <span className="text-sm text-gray-600">{saveMsg}</span>}
          </div>
        </div>
      )}

      {/* BELGE TAKİP — faaliyete göre şekillenen akordeon liste */}
      {tab === "belge_takip" && (
        <>
        <div className="flex flex-col lg:flex-row gap-6 items-stretch lg:items-start">
          {/* SOL: belge takip listesi */}
          <div className="flex-1 min-w-0 max-w-5xl">
          {/* Genel ilerleme */}
          <div className="flex items-center justify-between border rounded-xl p-4 mb-4">
            <div>
              <p className="font-semibold">Genel İlerleme</p>
              <p className="text-sm text-gray-500">
                {totals.done} / {totals.total} madde tamamlandı
              </p>
            </div>
            <div className="text-right">
              <span
                className={
                  "text-3xl font-bold " +
                  (totals.pct >= 80
                    ? "text-green-600"
                    : totals.pct >= 40
                    ? "text-amber-600"
                    : "text-red-500")
                }
              >
                {totals.pct}%
              </span>
            </div>
          </div>

          {(firm.activities || []).length === 0 && (
            <p className="text-sm text-gray-700 bg-amber-50 border border-amber-200 rounded p-3 mb-4">
              Bu firma için faaliyet konusu seçilmemiş — liste yalnızca ortak
              belgeleri gösteriyor. Genel sekmesinden faaliyet konularını seç.
            </p>
          )}

          {belgeLoading && <p className="text-gray-500 mb-2">Yükleniyor...</p>}

          {fileMsg && (
            <p className="text-sm text-gray-700 bg-amber-50 border border-amber-200 rounded p-3 mb-4">
              {fileMsg}
            </p>
          )}

          {!firm.contract_start && (
            <p className="text-sm text-red-800 bg-red-50 border border-red-200 rounded p-3 mb-4">
              ⚠ Bu firmanın <strong>TMGD Hizmet Sözleşmesi başlangıç tarihi</strong> girilmemiş.
              Yıllık Faaliyet Raporu yılları ve ziyaret raporu ayları bu tarihe göre
              hesaplandığı için liste eksik/boş görünür — lütfen &quot;TMGD Sözleşme ·
              Sertifika · Yetki&quot; bölümündeki S1 satırından tarihi girin.
            </p>
          )}

          <div className="space-y-2">
            {sections.map((sec, idx) => {
              const secDone = sec.items.filter((it) =>
                doneSet.has(`${it.code}|${it.period}`)
              ).length;
              const open = openSection === sec.key;
              return (
                <div key={sec.key} className="border rounded-xl overflow-hidden">
                  <button
                    onClick={() => setOpenSection(open ? null : sec.key)}
                    className="w-full flex items-center justify-between p-3 hover:bg-gray-50"
                  >
                    <span className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-full bg-gray-100 text-gray-600 text-xs flex items-center justify-center font-semibold">
                        {idx + 1}
                      </span>
                      <span className="font-medium text-sm">{sec.title}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span
                        className={
                          "text-xs font-semibold px-2 py-0.5 rounded " +
                          (secDone === sec.items.length
                            ? "bg-green-100 text-green-700"
                            : "bg-red-50 text-red-500")
                        }
                      >
                        {secDone}/{sec.items.length}
                      </span>
                      <span className="text-gray-400">{open ? "▲" : "▼"}</span>
                    </span>
                  </button>

                  {open && (
                    <div className="border-t divide-y">
                      {sec.items.map((it) => {
                        const itemKey = `${it.code}|${it.period}`;
                        const done = doneSet.has(itemKey);
                        const itemFiles = attachmentsByItem.get(itemKey) || [];
                        const uploading = uploadingKey === itemKey;
                        const inputId = `dosya-${sec.key}-${it.code}-${it.period}`;
                        const expiryDate = expiryMap.get(itemKey) || "";
                        const expiryInfo = expiryDate ? expiryBadge(expiryDate) : null;
                        const isZiyaret = it.code === "ZR";
                        const visitDate = isZiyaret ? visitByPeriod[it.period] || "" : "";
                        // Bu kategorilerde "geçerlilik tarihi" kavramı anlamsız —
                        // prosedür/talimat/kontrol formu/liste/yıllık faaliyet
                        // raporu/kaza-olay bildirimi/serbest ek belgeler hep
                        // yeniden üretilen, süreklilik arz eden ya da opsiyonel
                        // belgelerdir, bir bitiş tarihi taşımazlar. Bu maddelerde
                        // geçerlilik girişi/rozeti hiç gösterilmez.
                        const gecerlilikYok =
                          /^[PTKL]\d/.test(it.code) || it.code === "YFR" || it.code === "G4" || it.code === "D3" || it.code === "D4" || it.code === "D5";

                        return (
                          <div key={itemKey} data-vurgu={`bt:${it.code}`} className="px-4 py-2 text-sm hover:bg-gray-50">
                            {/* sm:flex-wrap — dar alanda tarih / dosya alanları üst üste
                                binmek yerine alt satıra geçer. */}
                            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-x-3 sm:gap-y-1.5">
                              <label className={"flex items-center gap-3 flex-1 min-w-0 sm:min-w-[14rem] " + (canWrite ? "cursor-pointer" : "")}>
                                <input
                                  type="checkbox"
                                  checked={done}
                                  disabled={!canWrite}
                                  onChange={() => toggleItem(it.code, it.period)}
                                  className="w-4 h-4 shrink-0"
                                />
                                <span className={"sm:truncate break-words min-w-0 " + (done ? "line-through text-gray-400" : "")}>
                                  {it.label}
                                </span>
                                {itemFiles.length > 0 && (
                                  <span className="text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full shrink-0">
                                    {itemFiles.length} dosya
                                  </span>
                                )}
                                {!isZiyaret && !gecerlilikYok && expiryInfo && (
                                  <span className={"text-[10px] px-1.5 py-0.5 rounded-full shrink-0 " + expiryInfo.className}>
                                    {expiryInfo.label}
                                  </span>
                                )}
                                {isZiyaret && visitDate && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded-full shrink-0 whitespace-nowrap bg-green-100 text-green-700">
                                    ✓ Ziyaretler'de kayıtlı
                                  </span>
                                )}
                              </label>

                              {isZiyaret ? (
                                /* Ziyaret Tarihi — Ziyaretler özelliğiyle bağlantılı: girilen
                                   tarih gerçek bir visits kaydı oluşturur/günceller. */
                                <div className="flex flex-wrap items-center gap-1 sm:shrink-0 text-xs text-gray-400">
                                  <span className="whitespace-nowrap" title="Ziyaret Tarihi — Ziyaretler sekmesiyle bağlantılıdır">📅 Ziyaret Tarihi:</span>
                                  <DateInput
                                    value={visitDate}
                                    disabled={!canWrite}
                                    onChange={(date) => updateVisitDate(it.period, date)}
                                  />
                                </div>
                              ) : it.code === "S1" ? (
                                /* TMGD Hizmet Sözleşmesi — bu belgede anlamlı olan
                                   BAŞLANGIÇ tarihidir (sözleşmenin bitişi değil).
                                   Doğrudan firms.contract_start alanını düzenler:
                                   sistem bu tarihi ziyaret raporu ayları ve yıllık
                                   faaliyet raporu hesaplarında kullandığı için ayrı
                                   bir tarih tutmak tutarsızlık yaratırdı. */
                                <div className="flex flex-wrap items-center gap-1 sm:shrink-0 text-xs text-gray-400">
                                  <span title="Sözleşme Başlangıç Tarihi — ziyaret ve yıllık rapor takvimini belirler">
                                    📅 Başlangıç:
                                  </span>
                                  <DateInput
                                    value={firm?.contract_start ? String(firm.contract_start).slice(0, 10) : ""}
                                    disabled={!canWrite}
                                    onChange={(date) => updateContractStart(date)}
                                  />
                                </div>
                              ) : gecerlilikYok ? null : (
                                /* Geçerlilik tarihi — isteğe bağlı. DateInput hibrit bileşeni:
                                   hem GG.AA.YYYY yazılabilir hem 📅 ikonundan takvim açılır. */
                                <div className="flex flex-wrap items-center gap-1 sm:shrink-0 text-xs text-gray-400">
                                  <span title="Belge Geçerlilik Tarihi (isteğe bağlı)">📅 Geçerlilik:</span>
                                  <DateInput
                                    value={expiryDate}
                                    disabled={!canWrite}
                                    onChange={(date) => updateExpiry(it.code, it.period, date)}
                                  />
                                </div>
                              )}

                              {/* Dosya ekleme — çoklu seçim, PDF/Word/JPEG/PNG */}
                              <div className="flex flex-wrap items-center gap-1 sm:shrink-0">
                                {uploading && (
                                  <span className="text-xs text-gray-400">Yükleniyor...</span>
                                )}

                                {!uploading && canWrite && (
                                  <label
                                    htmlFor={inputId}
                                    title="PDF, Word, JPEG veya PNG yükle (birden fazla dosya seçilebilir)"
                                    className="text-xs px-2 py-1 rounded border text-gray-500 hover:bg-gray-100 cursor-pointer"
                                  >
                                    📎 Dosya Ekle
                                  </label>
                                )}

                                {!uploading && canWrite && tarayiciYapilandirilmis && (
                                  <button
                                    type="button"
                                    onClick={() => mobildenTara(it.code, it.period)}
                                    title="Telefon kamerasıyla tara — belge otomatik PDF olarak buraya eklenir"
                                    className="text-xs px-2 py-1 rounded border text-gray-500 hover:bg-gray-100"
                                  >
                                    📷 Mobilden Tara
                                  </button>
                                )}

                                {!uploading && !canWrite && itemFiles.length === 0 && (
                                  <span className="text-xs text-gray-300">Dosya yok</span>
                                )}

                                {canWrite && (
                                  <input
                                    id={inputId}
                                    type="file"
                                    multiple
                                    accept=".pdf,.doc,.docx,.xlsx,.xls,.csv,.jpg,.jpeg,.png,image/png,image/jpeg,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                                    className="hidden"
                                    onChange={(e) => {
                                      if (e.target.files && e.target.files.length > 0) {
                                        uploadItemFiles(it.code, it.period, e.target.files);
                                      }
                                      e.target.value = "";
                                    }}
                                  />
                                )}
                              </div>
                            </div>

                            {/* Yüklenmiş dosyaların listesi */}
                            {itemFiles.length > 0 && (
                              <div className="mt-1.5 ml-7 space-y-1">
                                {itemFiles.map((f) => (
                                  <div
                                    key={f.id}
                                    className={
                                      "flex items-center gap-2 text-xs rounded px-1 -mx-1 " +
                                      (onizleme?.id === f.id
                                        ? "bg-blue-50 text-blue-700"
                                        : "text-gray-500")
                                    }
                                  >
                                    {/* Dosya adına tıklamak sağdaki önizleme
                                        panelinde içeriği açar. */}
                                    <button
                                      onClick={() => onizlemeAc(f)}
                                      title="Önizle"
                                      className="truncate flex-1 min-w-0 text-left hover:underline"
                                    >
                                      📄 {f.file_name}
                                    </button>
                                    <button
                                      onClick={() => downloadItemFile(f.file_path)}
                                      title="İndir"
                                      className="shrink-0 px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 hover:bg-blue-100"
                                    >
                                      ⬇
                                    </button>
                                    {canWrite && (
                                      <button
                                        onClick={() => removeAttachment(f.id, f.file_path)}
                                        title="Kaldır"
                                        className="shrink-0 px-1.5 py-0.5 rounded text-gray-400 hover:text-red-500 hover:bg-red-50"
                                      >
                                        ✕
                                      </button>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          </div>

          {/* SAĞ: dosya önizleme paneli — YALNIZCA bir dosyaya tıklanınca açılır
              (önceden hep açıktı ve 440px yer kaplayıp soldaki listeyi
              daraltıyordu; Ziyaret Raporları satırlarında yazılar üst üste
              biniyordu). Geniş ekranda listenin yanında, dar ekranda sağdan
              kayan pencere olarak görünür; ✕ / Esc / dışarı tıklama kapatır. */}
          {(onizleme || onizlemeYukleniyor) && (
          <>
          <div
            className="fixed inset-0 z-40 bg-black/30 xl:hidden"
            onClick={onizlemeKapat}
          />
          <aside className="fixed inset-y-0 right-0 z-40 w-full sm:w-[480px] p-2 xl:p-0 xl:static xl:z-auto xl:w-[440px] shrink-0 xl:sticky xl:top-4">
            <div className="border rounded-xl overflow-hidden bg-white shadow-2xl xl:shadow-none h-full xl:h-auto flex flex-col">
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-b bg-gray-50">
                <span className="text-sm font-semibold truncate">
                  {onizleme ? onizleme.ad : "Dosya Önizleme"}
                </span>
                {(onizleme || onizlemeYukleniyor) && (
                  <div className="flex items-center gap-1 shrink-0">
                    {onizleme && (
                    <a
                      href={onizleme.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Yeni sekmede aç"
                      className="text-xs px-2 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100"
                    >
                      ↗
                    </a>
                    )}
                    <button
                      onClick={onizlemeKapat}
                      title="Kapat (Esc)"
                      className="text-xs px-2 py-1 rounded text-gray-400 hover:text-red-500 hover:bg-red-50"
                    >
                      ✕
                    </button>
                  </div>
                )}
              </div>

              <div className="flex-1 min-h-0 xl:flex-none xl:h-[calc(100vh-9rem)] xl:min-h-[420px] bg-gray-50">
                {onizlemeYukleniyor && (
                  <div className="h-full flex items-center justify-center text-sm text-gray-400">
                    Önizleme hazırlanıyor...
                  </div>
                )}

                {!onizlemeYukleniyor && onizleme?.tur === "pdf" && !genisEkran && (
                  <PdfSayfaGoruntuleyici url={onizleme.url} />
                )}

                {!onizlemeYukleniyor && onizleme?.tur === "pdf" && genisEkran && (
                  <iframe
                    src={onizleme.url}
                    title={onizleme.ad}
                    className="w-full h-full border-0"
                  />
                )}

                {!onizlemeYukleniyor && onizleme?.tur === "gorsel" && (
                  <div className="h-full overflow-auto p-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={onizleme.url}
                      alt={onizleme.ad}
                      className="max-w-full mx-auto"
                    />
                  </div>
                )}

                {!onizlemeYukleniyor && onizleme?.tur === "diger" && (
                  <div className="h-full flex flex-col items-center justify-center text-center px-6 text-gray-500">
                    <span className="text-4xl mb-3">📎</span>
                    <p className="text-sm mb-4">
                      Bu dosya türü tarayıcıda önizlenemiyor (Word belgeleri
                      gibi). İndirerek açabilirsin.
                    </p>
                    <a
                      href={onizleme.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm px-3 py-1.5 rounded border bg-white hover:bg-gray-50"
                    >
                      ⬇ İndir
                    </a>
                  </div>
                )}
              </div>
            </div>
          </aside>
          </>
          )}
        </div>
        {/* Belge Bildirimleri (Notlar sekmesinden taşındı): Belge Takip'i
            gören tüm roller görür; veriler RLS ile kendi firmasıyla sınırlı. */}
        <div className="mt-6 max-w-5xl">
          <FirmBelgeBildirimleri firmId={id} />
        </div>
        </>
      )}

      {/* BELGELER — firmanın Belge Takip üzerinden yüklediği TÜM dosyaların
          birleştirilmiş görünümü (firm_belge_dosyalari). Bu, firma için asıl
          belge deposu — buradaki her kayıt Belge Takip'teki bir maddeye bağlı. */}
      {tab === "documents" && (
        <div>
          {belgeLoading && <p className="text-gray-500 mb-2">Yükleniyor...</p>}

          {fileMsg && (
            <p className="text-sm text-gray-700 bg-amber-50 border border-amber-200 rounded p-3 mb-4">
              {fileMsg}
            </p>
          )}

          {!belgeLoading && attachments.length === 0 && !fileMsg && (
            <div className="border rounded-xl p-8 text-center text-gray-400">
              <p>Bu firmaya henüz hiç belge yüklenmemiş.</p>
              <button
                onClick={() => setTab("belge_takip")}
                className="mt-2 text-sm text-blue-600 underline"
              >
                Belge Takip sekmesinden dosya ekle
              </button>
            </div>
          )}

          {attachments.length > 0 && (
            <div className="border rounded-xl overflow-hidden">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="text-left p-3 font-medium text-gray-600">Dosya</th>
                    <th className="text-left p-3 font-medium text-gray-600">İlgili Madde</th>
                    <th className="text-left p-3 font-medium text-gray-600">Kategori</th>
                    {canWrite && <th className="p-3" />}
                  </tr>
                </thead>
                <tbody>
                  {[...attachments]
                    .sort((a, b) => (a.file_name > b.file_name ? 1 : -1))
                    .map((f) => (
                      <tr key={f.id} className="border-t hover:bg-gray-50">
                        <td className="p-3">
                          <button
                            onClick={() => downloadItemFile(f.file_path)}
                            className="text-blue-600 hover:underline text-left"
                          >
                            📄 {f.file_name}
                          </button>
                        </td>
                        <td className="p-3 text-gray-600">{codeLabel(f.code, f.period)}</td>
                        <td className="p-3 text-gray-400 text-xs">{codeSection(f.code)}</td>
                        {canWrite && (
                          <td className="p-3 text-right">
                            <button
                              onClick={() => removeAttachment(f.id, f.file_path)}
                              className="text-xs text-gray-400 hover:text-red-500"
                            >
                              Kaldır
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* GÖREVLER — basit salt okunur liste (görev CRUD'u /tasks Kanban ekranında) */}
      {tab === "tasks" && (
        <div>
          {canWrite && (
            <div className="border rounded-xl p-4 mb-4 bg-gray-50">
              <div className="flex gap-2">
                <input
                  className="flex-1 border p-2 rounded text-sm"
                  placeholder="Yeni görev başlığı (örn. Ziyaret raporu sisteme girilecek)"
                  value={yeniGorevBaslik}
                  onChange={(e) => setYeniGorevBaslik(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && yeniGorevBaslik.trim()) gorevEkle();
                  }}
                />
                <button
                  onClick={gorevEkle}
                  disabled={!yeniGorevBaslik.trim() || gorevEkleniyor}
                  className="px-4 py-2 bg-black text-white rounded text-sm disabled:opacity-40 whitespace-nowrap"
                >
                  {gorevEkleniyor ? "Ekleniyor..." : "+ Görev Ekle"}
                </button>
              </div>
              {gorevHatasi && <p className="text-xs text-red-600 mt-2">{gorevHatasi}</p>}
            </div>
          )}
          <div className="border rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                {TAB_COLUMNS.tasks.map((c) => (
                  <th key={c.key} className="text-left p-3 font-medium text-gray-600">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rowsLoading && (
                <tr>
                  <td colSpan={TAB_COLUMNS.tasks.length} className="p-4 text-gray-500">
                    Yükleniyor...
                  </td>
                </tr>
              )}
              {!rowsLoading && rows.length === 0 && (
                <tr>
                  <td colSpan={TAB_COLUMNS.tasks.length} className="p-4 text-gray-500">
                    Bu firmaya ait kayıt yok.
                  </td>
                </tr>
              )}
              {!rowsLoading &&
                rows.map((row) => (
                  <tr key={row.id} className="border-t">
                    {TAB_COLUMNS.tasks.map((c) => (
                      <td key={c.key} className="p-3">
                        {display(row[c.key])}
                      </td>
                    ))}
                  </tr>
                ))}
            </tbody>
          </table>
          <p className="text-xs text-gray-400 p-3 border-t">
            Görevleri düzenlemek/silmek için{" "}
            <Link href="/tasks" className="text-blue-600 underline">
              Görevler
            </Link>{" "}
            ekranını kullan.
          </p>
          </div>
        </div>
      )}

      {tab === "belge_olustur" && (
        <BelgeOlusturForm fixedFirmId={id} compact />
      )}

      {/* ARAÇLAR / SÜRÜCÜLER / PERSONELLER / ZİYARETLER — bu firmaya sabitlenmiş,
          tam CRUD (ekle/düzenle/sil) destekli gömülü bileşenler. */}
      {tab === "vehicles" && (
        <div>
          <div className="flex gap-2 mb-4">
            {(["liste", "arac_evraki"] as const).map((alt) => (
              <button
                key={alt}
                onClick={() => aracAltGecis.degistir(alt, aracAltSekme)}
                className={
                  "px-3 py-1.5 rounded-lg text-sm border " +
                  (aracAltSekme === alt
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white hover:bg-gray-50")
                }
              >
                {alt === "liste" ? "🚚 Araçlar" : "📁 Araç Evrakı Oluştur"}
              </button>
            ))}
          </div>
          <div key={aracAltSekme} className={aracAltGecis.asama === "out" ? "tab-flip-out" : "tab-flip-in"}>
          {aracAltSekme === "liste" && (
            <FirmScopedCrud
              table="vehicles"
              title="Araçlar"
              fields={VEHICLE_FIELDS}
              searchKeys={["plate_number", "brand", "model", "vehicle_type"]}
              dosyaEki
              fixedFirmId={id}
              compact
            />
          )}
          {aracAltSekme === "arac_evraki" && firm && (
            <AracEvraklari firmId={id} firmaAdi={firm.name} preselectVehicleId={aracEvrakiPreselectId} />
          )}
          </div>
        </div>
      )}

      {tab === "drivers" && (
        <div>
          <div className="flex gap-2 mb-4">
            {(["surucu_listesi", "liste"] as const).map((alt) => (
              <button
                key={alt}
                onClick={() => surucuAltGecis.degistir(alt, surucuAltSekme)}
                className={
                  "px-3 py-1.5 rounded-lg text-sm border " +
                  (surucuAltSekme === alt
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white hover:bg-gray-50")
                }
              >
                {alt === "liste" ? "🚗 Sürücü Kayıtları" : "🚚 Sürücü Listesi"}
              </button>
            ))}
          </div>
          <div key={surucuAltSekme} className={surucuAltGecis.asama === "out" ? "tab-flip-out" : "tab-flip-in"}>
          {surucuAltSekme === "liste" && (
            <FirmScopedCrud
              table="drivers"
              title="Sürücüler"
              fields={DRIVER_FIELDS}
              searchKeys={["first_name", "last_name", "phone", "national_id"]}
              dosyaEki
              fixedFirmId={id}
              compact
              firmaKullanicisiEkleSilebilir
              addButtonLabel="Sürücü Ekle"
            />
          )}
          {surucuAltSekme === "surucu_listesi" && firm && (
            <SurucuListesi firmId={id} firmaAdi={firm.name} />
          )}
          </div>
        </div>
      )}

      {tab === "employees" && (
        <div>
          <div className="flex gap-2 mb-4">
            {(["gorevli", "liste"] as const).map((alt) => (
              <button
                key={alt}
                onClick={() => personelAltGecis.degistir(alt, personelAltSekme)}
                className={
                  "px-3 py-1.5 rounded-lg text-sm border " +
                  (personelAltSekme === alt
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white hover:bg-gray-50")
                }
              >
                {alt === "liste" ? "👤 Personel Listesi" : "📋 Görevli Listesi"}
              </button>
            ))}
          </div>
          <div key={personelAltSekme} className={personelAltGecis.asama === "out" ? "tab-flip-out" : "tab-flip-in"}>
          {personelAltSekme === "liste" && (
            <FirmScopedCrud
              table="employees"
              title="Personeller"
              fields={EMPLOYEE_FIELDS}
              searchKeys={["first_name", "last_name", "department", "position"]}
              dosyaEki
              fixedFirmId={id}
              compact
              firmaKullanicisiEkleSilebilir
            />
          )}
          {personelAltSekme === "gorevli" && firm && (
            <GorevliListesi firmId={id} firmaAdi={firm.name} />
          )}
          </div>
        </div>
      )}

      {tab === "visits" && (
        <FirmScopedCrud
          table="visits"
          title="Ziyaretler"
          fields={VISIT_FIELDS}
          searchKeys={["visit_type", "summary"]}
          orderBy="visit_date"
          fixedFirmId={id}
          compact
          notepadField="report_content"
          notepadLabel="Rapor İçeriği (Planlanan / Gerçekleşen Faaliyet)"
          notepadTemplate={VISIT_REPORT_TEMPLATE}
        />
      )}

      {/* ADR TRANSPORT — Aşama 2: firma bazlı kimyasal envanter.
          Taşıma Evrakı alt sekmesi Aşama 3'te eklenecek; envanter onun
          ürün kaynağı olacak (arama yalnızca bu listeden yapılır). */}
      {tab === "adr_transport" && (
        <div>
          <h2 className="text-lg font-bold mb-1">🚚 Taşıma & Kimyasal Yönetimi</h2>
          <p className="text-sm text-gray-500 mb-3">
            Taşıma evrakları bu firmanın kendi Kimyasal Envanterinden beslenir;
            ADR bilgileri ortak Tablo A&apos;dan (2.939 kayıt) otomatik gelir.
          </p>
          <div className="flex gap-2 mb-4">
            {(["evrak", "sevkiyat", "envanter"] as const).map((alt) => (
              <button
                key={alt}
                onClick={() => adrAltGecis.degistir(alt, adrAltSekme)}
                className={
                  "px-3 py-1.5 rounded-lg text-sm border " +
                  (adrAltSekme === alt
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white hover:bg-gray-50")
                }
              >
                {alt === "evrak" ? "📄 Taşıma Evrakı" : alt === "sevkiyat" ? "🚚 Sevkiyatlar" : "🧪 Kimyasal Envanter"}
              </button>
            ))}
          </div>
          <div key={adrAltSekme} className={adrAltGecis.asama === "out" ? "tab-flip-out" : "tab-flip-in"}>
          {adrAltSekme === "envanter" && (
            <div className="max-w-5xl">
              <KimyasalEnvanter firmId={id} firmaAdi={firm?.name || ""} />
            </div>
          )}
          {adrAltSekme === "sevkiyat" && (
            <Sevkiyatlar
              firmId={id}
              onAc={(evrakId) => {
                setPreselectEvrakId(evrakId);
                setAdrAltSekme("evrak");
              }}
            />
          )}
          {adrAltSekme === "evrak" && firm && (
            <TasimaEvraki
              firmId={id}
              firmaAdi={firm.name}
              prefillUnNumbers={evrakPrefillUns}
              prefillMiktar={evrakPrefillMiktar}
              preselectEvrakId={preselectEvrakId}
            />
          )}
          </div>
        </div>
      )}

      {/* DENETİM İZİ — sadece admin/super_admin. RLS zaten diğer rolleri
          engelliyor; visibleTabs bu sekmeyi onlara hiç göstermez. */}
      {tab === "denetim" && isSuperAdminOnly && (
        <FirmAuditTab firmId={id} />
      )}

      {tab === "notlar" && notlarYetkili && (
        <FirmNotesTab firmId={id} />
      )}
      </div>
    </div>
  );
}

// Firma Bilgileri sekmesinin salt-okunur görünümünde tek bir etiket/değer satırı
function Bilgi({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <span className="text-gray-500">{label}</span>
      <p className="mt-1">{value || "—"}</p>
    </div>
  );
}
