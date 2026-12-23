"use client";

// src/components/adr-assistant/ADRAssistantWidget.tsx
//
// Kalıcı, yüzen ADR Asistanı sohbet penceresi. AppShell içinde bir kez
// mount edilir — sayfa/route değişse, üst/sol menüler değişse bile
// pencere ve sohbet geçmişi (aynı oturum içinde) korunur.
//
// Kapalı durumda: sağ altta 1 satırlık bar/pill.
// Açık durumda: sağ tarafta tam yükseklikte mesajlaşma paneli.
//
// Bağlam farkındalığı: usePathname() ile "/firms/[id]" rotası tespit
// edilir — kullanıcı hangi firmanın sayfasındaysa, gönderilen her mesaj
// o firmanın ID'sini taşır (mesaj gönderilirken YENİDEN okunur, yani
// sohbet ortasında firma değiştirilse bile sonraki mesajlar doğru
// firmaya bağlanır).
//
// NOT: Sohbet geçmişi şu an yalnızca bellekte (React state) tutuluyor —
// tam sayfa yenilemesinde (F5) sıfırlanır. Kalıcı geçmiş istenirse ayrı
// bir migration ile eklenebilir (bkz. session notları).

import { hataTurkce } from "@/lib/voice/hatalar";
import { searchFirm } from "@/lib/ai/dataTools";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase/client";
import { authFetch } from "@/lib/supabase/authFetch";
import { useSpeechToText } from "@/hooks/useSpeechToText";
import { useAudioRecorder } from "@/hooks/useAudioRecorder";
import { useTextToSpeech } from "@/hooks/useTextToSpeech";
import { KLASIK_SES_AKTIF } from "@/lib/voice/config";
import { useRealtimeVoice } from "@/hooks/useRealtimeVoice";
import VoiceWaveform from "@/components/adr-assistant/VoiceWaveform";
import VoiceOrbOverlay from "@/components/adr-assistant/VoiceOrbOverlay";
import AiCoreOrb from "@/components/adr-assistant/AiCoreOrb";
import { AnalizOkuyucu } from "@/lib/voice/sesAnalizi";
import type { VoiceState } from "@/lib/voice/types";
import { useUser } from "@/hooks/useUser";
import type { ChatMessage } from "@/lib/ai/multiEngine";
import { actionToUrl } from "@/lib/ai/actions";
import { yerelNiyetCoz } from "@/lib/ai/localIntent";
import { halusinasyonMu, yankiMi } from "@/lib/ai/halusinasyon";

/** Çizgi ikonlar (emoji yerine; AI Core tasarımıyla uyumlu). */
function MikrofonIkonu({ className = "w-[18px] h-[18px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="9" y="2.5" width="6" height="12" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
      <path d="M12 17.5V21" />
    </svg>
  );
}
function GonderIkonu({ className = "w-[18px] h-[18px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 19V5" />
      <path d="M5.5 11.5 12 5l6.5 6.5" />
    </svg>
  );
}

type MevzuatKaynagi = { id: string; baslik: string; sayi_no: string | null; tarih: string | null; sayfa: number; dosya: string | null };
type DisplayMessage = ChatMessage & { id: string; pending?: boolean; error?: boolean; kaynaklar?: MevzuatKaynagi[] };

/** Mevzuat kaynağını yeni sekmede ilgili sayfasında açar (imzalı URL, 1 saat). */
async function kaynakAc(k: MevzuatKaynagi) {
  if (!k.dosya) return;
  const pencere = window.open("", "_blank");
  const { data } = await supabase.storage.from("mevzuat").createSignedUrl(k.dosya, 3600);
  if (!data?.signedUrl) {
    pencere?.close();
    return;
  }
  const url = `${data.signedUrl}#page=${k.sayfa}`;
  if (pencere) pencere.location.href = url;
  else window.open(url, "_blank");
}

function kaynakTarih(t: string | null) {
  return t ? t.slice(0, 10).split("-").reverse().join(".") : "";
}

function useCurrentFirm() {
  const pathname = usePathname();
  const [firmId, setFirmId] = useState<string | null>(null);
  const [firmName, setFirmName] = useState<string | null>(null);

  useEffect(() => {
    const match = pathname?.match(/^\/firms\/([^/]+)/);
    const id = match ? match[1] : null;
    setFirmId(id);

    if (!id) {
      setFirmName(null);
      return;
    }

    let cancelled = false;
    supabase
      .from("firms")
      .select("name")
      .eq("id", id)
      .single()
      .then(({ data }) => {
        if (!cancelled) setFirmName(data?.name ?? null);
      });

    return () => {
      cancelled = true;
    };
  }, [pathname]);

  return { firmId, firmName };
}

export default function ADRAssistantWidget() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  // SOHBET KALICILIĞI: menüler arası geçişte bileşen yeniden kurulsa bile
  // sohbet sıfırlanmasın diye oturum boyunca sessionStorage'da tutulur.
  const sohbetYuklendiRef = useRef(false);
  useEffect(() => {
    try {
      const ham = sessionStorage.getItem("adr-asistan-sohbet");
      if (ham) {
        const k = JSON.parse(ham) as { messages?: DisplayMessage[]; open?: boolean };
        if (Array.isArray(k.messages) && k.messages.length) {
          setMessages(k.messages.filter((m) => !m.pending));
        }
        if (k.open) setOpen(true);
      }
    } catch {}
    sohbetYuklendiRef.current = true;
  }, []);
  useEffect(() => {
    if (!sohbetYuklendiRef.current) return;
    try {
      sessionStorage.setItem(
        "adr-asistan-sohbet",
        JSON.stringify({ messages: messages.filter((m) => !m.pending).slice(-60), open })
      );
    } catch {}
  }, [messages, open]);
  /**
   * Mesaj listesinin GÜNCEL kopyası.
   *
   * Sesli akışta gonder() bir geri çağırma zincirinin içinden çağrılıyor
   * (kayıt bitti → transkripsiyon → gonder). Bu closure kurulduğu andaki
   * `messages` değerini yakalar; sohbet ilerledikçe o değer bayatlar ve
   * API'ye BOŞ/eski geçmiş gider — asistan her seferinde konuşmayı
   * sıfırdan başlamış gibi davranır. Ref her zaman güncel olduğu için
   * geçmiş buradan okunuyor.
   */
  const messagesRef = useRef<DisplayMessage[]>([]);
  /**
   * Asistanın en son seslendirdiği metin — yankı tespiti için.
   * Hoparlörden sızan ses mikrofona girip yazıya döküldüğünde, bu metinle
   * karşılaştırılıp elenir (asistanın kendi kendine konuşmasını önler).
   */
  const sonSeslendirilenRef = useRef<string | null>(null);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const { firmId, firmName } = useCurrentFirm();
  const scrollRef = useRef<HTMLDivElement>(null);

  // Sesli görüşme: mikrofona bir kez basınca başlar, tekrar basana ya da
  // "Görüşmeyi Bitir"e basana kadar devam eder — konuş, otomatik gönderilir,
  // cevap sesli gelir, cevap bitince OTOMATİK tekrar dinlemeye döner.
  // Stale closure sorunlarını önlemek için hem state hem ref tutuluyor.
  const [sesliGorusmeAktif, setSesliGorusmeAktif] = useState(false);
  const sesliGorusmeRef = useRef(false);
  function sesliGorusmeyiAyarla(deger: boolean) {
    sesliGorusmeRef.current = deger;
    setSesliGorusmeAktif(deger);
  }

  // Canlı Konuşma — ANA ses yolu (gerçek zamanlı Gemini Live). Kurulamazsa
  // turn-based klasik "Sesli Görüşme"ye düşülür (sesliBaslatTikla). Ayrı bir hook
  // (bkz. useRealtimeVoice.ts) — ikisi aynı anda mikrofonu paylaşamaz,
  // bu yüzden biri aktifken diğerinin butonu devre dışı bırakılır.
  const { profile: kullanici } = useUser();
  const kullaniciAdiRef = useRef<string | null>(null);
  useEffect(() => {
    kullaniciAdiRef.current = kullanici?.full_name ?? null;
  }, [kullanici?.full_name]);
  const canli = useRealtimeVoice({
    onEndConversation: () => setOpen(false),
    onChatWindow: (gorunur) => setOpen(gorunur),
    // Telefonda panel sayfanın neredeyse tamamını kapatır: sesle kaydırma /
    // tıklama yapıldığında sonucu görebilmek için panel kapanır (görüşme sürer).
    onPageAction: () => {
      if (window.innerWidth < 768) setOpen(false);
    },
    // Live oturumu açılırken/yenilenirken: şu anki firma + panel sohbet geçmişi.
    getContext: () => ({
      userName: kullaniciAdiRef.current,
      firmId,
      firmName,
      history: messagesRef.current
        .filter((m) => !m.pending && !m.error && m.content)
        .map((m) => ({ role: m.role, content: m.content })),
    }),
    // Canlı konuşmada biten her tur panel sohbetine de yazılır; böylece
    // metin asistanı ve sonraki Live oturumları konuşmayı bilir.
    onTurn: ({ user, assistant }) => {
      setMessages((prev) => [
        ...prev,
        ...(user ? [{ id: crypto.randomUUID(), role: "user" as const, content: user }] : []),
        ...(assistant ? [{ id: crypto.randomUUID(), role: "assistant" as const, content: assistant }] : []),
      ]);
    },
  });
  const canliAktif = canli.session.state !== "idle" && canli.session.state !== "error";

  // TAM EKRAN SES KÜRESİ: Canlı Konuşma açıkken arka planda, yarı saydam,
  // tıklamaları engellemeyen animasyon. Kullanıcı kapatabilir; tercih
  // tarayıcıda hatırlanır (yalnızca görsel tercih, ses akışını etkilemez).
  const [kureAcik, setKureAcik] = useState(true);
  // AI Core simgesi: asistanın GERÇEK ses seviyesi (Canlı Konuşma'da konuşurken).
  const simgeOkuyucuRef = useRef<AnalizOkuyucu | null>(null);
  const asistanSesSeviyesi = () => {
    if (!simgeOkuyucuRef.current) simgeOkuyucuRef.current = new AnalizOkuyucu();
    return simgeOkuyucuRef.current.oku(canli.getAssistantAnalyser())?.seviye ?? 0;
  };
  useEffect(() => {
    try {
      if (localStorage.getItem("adr-asistan-kure") === "0") setKureAcik(false);
    } catch {}
  }, []);
  function kureyiDegistir() {
    setKureAcik((v) => {
      try {
        localStorage.setItem("adr-asistan-kure", v ? "0" : "1");
      } catch {}
      return !v;
    });
  }

  const {
    desteklenir: sesDesteklenir,
    dinliyor,
    hata: sesHatasi,
    hataKodu: sesHataKodu,
    tarayiciUyarisi,
    gunluk,
    gunluguTemizle,
    baslat: sesBaslat,
    durdur: sesDurdur,
  } = useSpeechToText();
  const {
    desteklenir: kayitDesteklenir,
    kaydediyor,
    seviye: sesSeviyesi,
    hata: kayitHatasi,
    baslat: kayitBaslat,
    durdur: kayitDurdur,
  } = useAudioRecorder();
  const { desteklenir: ttsDesteklenir, konusuyor, konus, durdur: ttsDurdur, kilidiAc: ttsKilidiAc } = useTextToSpeech();
  const simgeDurumu: VoiceState | null = canliAktif ? canli.session.state : konusuyor ? "speaking" : sending ? "processing" : null;

  // DALGA GÖRSELLEŞTİRMESİ (klasik mod): mevcut kayıt seviyesi ref'e yansıtılır,
  // dalga bileşeni her karede okur. Kayıt eşiği altı (ortam gürültüsü) 0 sayılır.
  const klasikSeviyeRef = useRef(0);
  klasikSeviyeRef.current = kaydediyor ? Math.min(1, Math.max(0, (sesSeviyesi - 0.12) / 0.6)) : 0;

  // Sunucu tarafı transkripsiyon (MediaRecorder + /api/speech-to-text)
  // varsayılan yöntemdir: her tarayıcıda AYNI şekilde çalışır. Web Speech
  // API yalnızca kayıt desteklenmiyorsa yedek olarak kullanılır.
  const sunucuTranskripsiyon = kayitDesteklenir;
  const herhangiSesDestegi = kayitDesteklenir || sesDesteklenir;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, open]);

  /**
   * Panel açıkken kullanıcı bir süre (60 sn) hiçbir şey yapmazsa (yazmaz,
   * mesaj göndermez, tıklamaz) otomatik olarak kapanır — sağ alttaki küçük
   * simgeye geri döner. Sesli görüşme AKTİFKEN kapatılmaz (görüşme sırasında
   * kullanıcı konuşurken "etkileşim" olmayabilir, bu normal).
   */
  const IDLE_KAPANMA_MS = 60_000;
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function idleZamanlayiciyiSifirla() {
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    if (!open || sesliGorusmeRef.current) return;
    idleTimerRef.current = setTimeout(() => setOpen(false), IDLE_KAPANMA_MS);
  }

  useEffect(() => {
    idleZamanlayiciyiSifirla();
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, messages, sesliGorusmeAktif]);

  const [sesizDenemeSayisi, setSesizDenemeSayisi] = useState(0);
  const [teshisAcik, setTeshisAcik] = useState(false);
  const [cevriliyor, setCevriliyor] = useState(false);
  const bosSonucSayisiRef = useRef(0);
  // Klasik modun görsel durumu, mevcut VoiceState değerlerine eşlenir (ikinci
  // bir durum makinesi kurulmaz).
  const klasikDalgaDurumu: VoiceState = konusuyor ? "speaking" : cevriliyor || sending ? "processing" : "listening";

  async function sesiMetneCevir(ses: Blob) {
    setCevriliyor(true);
    try {
      const form = new FormData();
      form.append("audio", ses, "kayit.webm");
      const res = await authFetch("/api/speech-to-text", { method: "POST", body: form });

      // Sunucu zaman aşımına uğrarsa Vercel JSON değil HTML hata sayfası
      // döndürür — doğrudan res.json() çağırmak "Unexpected token 'A'"
      // gibi anlamsız bir hataya yol açar. Önce metni alıp güvenle ayrıştır.
      const hamMetin = await res.text();
      let json: { text?: string; error?: string; details?: string[] };
      try {
        json = JSON.parse(hamMetin);
      } catch {
        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content:
              "Ses işlenirken sunucu yanıt veremedi (muhtemelen zaman aşımı). " +
              "Daha kısa konuşmayı dene ya da soruyu yazarak sor.",
            error: true,
          },
        ]);
        sesliGorusmeyiAyarla(false);
        return;
      }

      if (!res.ok) {
        const detay = Array.isArray(json.details) ? "\n\n" + json.details.join("\n") : "";
        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content: (json.error ?? "Ses metne çevrilemedi.") + detay,
            error: true,
          },
        ]);
        sesliGorusmeyiAyarla(false);
        return;
      }

      const metin = (json.text ?? "").trim();

      // YANKI KONTROLÜ: gelen metin asistanın az önce söylediğine çok
      // benziyorsa bu kullanıcının sesi değil, hoparlörden sızan asistan
      // sesidir — yok say ve dinlemeye devam et.
      if (metin && yankiMi(metin, sonSeslendirilenRef.current)) {
        if (sesliGorusmeRef.current) dinlemeyeBasla();
        return;
      }

      if (!metin) {
        // Ses anlaşılmadı ya da halüsinasyon olarak filtrelendi.
        // Üst üste 3 kez olursa görüşmeyi durdur — aksi halde sessiz bir
        // ortamda sonsuz "dinle → boş sonuç → tekrar dinle" döngüsü olur.
        bosSonucSayisiRef.current += 1;
        if (bosSonucSayisiRef.current >= 3) {
          bosSonucSayisiRef.current = 0;
          sesliGorusmeyiAyarla(false);
          setMessages((prev) => [
            ...prev,
            {
              id: crypto.randomUUID(),
              role: "assistant",
              content:
                "Birkaç kez ses algılayamadım, görüşmeyi durdurdum. Mikrofona biraz daha yakın " +
                "konuşmayı dene ya da soruyu yazabilirsin.",
              error: true,
            },
          ]);
          return;
        }
        if (sesliGorusmeRef.current) dinlemeyeBasla();
        return;
      }
      bosSonucSayisiRef.current = 0;
      gonder(metin);
    } catch (e) {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: "Ses gönderilemedi: " + (e instanceof Error ? e.message : String(e)),
          error: true,
        },
      ]);
      sesliGorusmeyiAyarla(false);
    } finally {
      setCevriliyor(false);
    }
  }

  /**
   * Dinlemeyi başlatır.
   *
   * @param asistanKonusurken true ise "barge-in" modu: asistan konuşurken
   *   mikrofon açık tutulur, kullanıcı araya girdiğinde asistanın sesi
   *   kesilir. Bu modda eşik yükseltilir (2.5x) — hoparlörden sızan
   *   asistan sesi "kullanıcı konuşuyor" sanılmasın diye.
   */
  function dinlemeyeBasla(asistanKonusurken = false) {
    if (sunucuTranskripsiyon) {
      kayitBaslat(
        (ses) => {
          // BARGE-IN KAYDI ATILIR:
          // Bu kayıt, asistan konuşurken açıldığı için hoparlörden sızan
          // asistan sesini de içeriyor. Yazıya dökülürse asistan kendi
          // cümlesini "kullanıcı sordu" sanıp kendine cevap veriyor
          // (kendi kendine konuşma döngüsü). O yüzden içeriği KULLANILMAZ;
          // yalnızca "kullanıcı araya girdi" sinyali olarak iş görür.
          // Asistan sustuktan sonra TEMİZ bir kayıt başlatılır.
          if (asistanKonusurken) {
            if (sesliGorusmeRef.current) {
              setTimeout(() => {
                if (sesliGorusmeRef.current) dinlemeyeBasla(false);
              }, 250);
            }
            return;
          }

          if (!ses) {
            // Hiç konuşma algılanmadı — görüşme aktifse tekrar dinlemeye geç
            if (sesliGorusmeRef.current) {
              setTimeout(() => {
                if (sesliGorusmeRef.current) dinlemeyeBasla();
              }, 300);
            }
            return;
          }
          sesiMetneCevir(ses);
        },
        asistanKonusurken
          ? {
              // Asistan konuşurken çevre gürültüsüne karşı çok daha sıkı ol:
              // eşik 5 katı VE sesin kesintisiz 600ms sürmesi şartı. Rüzgâr,
              // araç, kapı gibi anlık sesler artık sözünü kesemiyor;
              // gerçek bir cümle ise rahatlıkla yakalanıyor.
              esikCarpani: 7,
              minSesSuresiMs: 900,
              onKonusmaBasladi: () => {
                // Asistanı sustur ve bu (kirli) kaydı sonlandır — üstteki
                // geri çağırma temiz bir kayıt başlatacak.
                ttsDurdur();
                kayitDurdur();
              },
            }
          : undefined
      );
      return;
    }
    // Yedek yol: Web Speech API (yalnızca MediaRecorder yoksa).
    // Bu yol da halüsinasyon filtresinden geçirilir — tarayıcının konuşma
    // servisi de sessizlikte uydurma metin üretebiliyor.
    sesBaslat((metin) => {
      setSesizDenemeSayisi(0);
      if (halusinasyonMu(metin)) {
        if (sesliGorusmeRef.current) dinlemeyeBasla();
        return;
      }
      gonder(metin);
    }, false);
  }

  /**
   * Asistanın cevabını seslendirir ve AYNI ANDA mikrofonu açık tutar.
   *
   * "Barge-in": kullanıcı asistan konuşurken araya girerse asistan susar
   * ve kullanıcının yeni cümlesi kaydedilir (ChatGPT sesli modundaki
   * davranış). Konuşma bitince kayıt kapatılır; kayıt akışı zaten boş
   * sonuçta normal dinlemeye geri döner.
   */
  function seslendirVeDinle(metin: string) {
    if (!sesliGorusmeRef.current || !ttsDesteklenir) return;
    sonSeslendirilenRef.current = metin;

    konus(metin, () => {
      // Seslendirme bitti: barge-in kaydını kapat. Kullanıcı bu sırada
      // konuşmadıysa kayıt boş döner ve akış normal dinlemeye geçer.
      if (sesliGorusmeRef.current) kayitDurdur();
    });

    // Seslendirmeyle eş zamanlı dinleme (yalnızca MediaRecorder yolunda;
    // Web Speech API yedeğinde tarayıcı kendi sesini dinleyeceği için
    // barge-in uygulanmaz).
    if (sunucuTranskripsiyon) dinlemeyeBasla(true);
  }

  // Web Speech API yedek yolundaki hata yönetimi (yalnızca o yol aktifse).
  useEffect(() => {
    if (sunucuTranskripsiyon) return; // MediaRecorder kullanılıyorsa geçersiz
    if (sesHataKodu === "no-speech" && sesliGorusmeRef.current) {
      if (sesizDenemeSayisi >= 2) {
        sesliGorusmeyiAyarla(false);
        setSesizDenemeSayisi(0);
        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content:
              "🎤 Mikrofon birkaç kez ses algılayamadı, görüşmeyi durdurdum. Tarayıcı izni açık görünüyorsa " +
              "sorun muhtemelen İŞLETİM SİSTEMİ seviyesinde: Windows'ta Ayarlar → Gizlilik → Mikrofon → " +
              "\"Uygulamaların mikrofona erişmesine izin ver\" açık mı ve tarayıcı listede izinli mi kontrol et.",
            error: true,
          },
        ]);
        return;
      }
      const t = setTimeout(() => {
        setSesizDenemeSayisi((n) => n + 1);
        dinlemeyeBasla();
      }, 500);
      return () => clearTimeout(t);
    }
    if (sesHataKodu && sesHataKodu !== "no-speech" && sesHataKodu !== "aborted") {
      sesliGorusmeyiAyarla(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesHataKodu]);

  /** ANA SES YOLU: Canlı Konuşma (Gemini Live). Bağlantı kurulamazsa
   *  otomatik olarak klasik sesli görüşmeye (MediaRecorder → STT → LLM → TTS)
   *  düşülür. */
  async function sesliBaslatTikla() {
    if (canliAktif) {
      canli.disconnect();
      return;
    }
    // MOBİL FIX: yedek akışta TTS kilidi dokunma olayı İÇİNDE açılmalı.
    if (ttsDesteklenir) ttsKilidiAc();
    const basarili = await canli.connect();
    if (basarili) return;
    if (!KLASIK_SES_AKTIF) return; // klasik mod kapalı: hata mesajı zaten gösteriliyor
    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role: "assistant",
        content: "⚠️ Canlı bağlantı kurulamadı, klasik sesli komut moduna geçtim.",
        error: true,
      },
    ]);
    sesliGorusmeyiAyarla(true);
    dinlemeyeBasla();
  }

  function mikrofonTikla() {
    if (sesliGorusmeAktif) {
      // Görüşme sürüyorken tıklamak = görüşmeyi bitir
      sesliGorusmeyiAyarla(false);
      if (sunucuTranskripsiyon) kayitDurdur();
      else sesDurdur();
      ttsDurdur();
      return;
    }
    // MOBİL FIX: TTS kilidini burada, dokunma olayının İÇİNDE (senkron) aç.
    // Sonraki adımlarda getUserMedia await'i var; ondan sonrası artık
    // "kullanıcı dokunması" sayılmadığı için mobil tarayıcılar o noktadan
    // sonra çağrılan speechSynthesis.speak()'i sessizce yok sayabiliyor.
    if (ttsDesteklenir) ttsKilidiAc();

    sesliGorusmeyiAyarla(true);
    dinlemeyeBasla();
  }

  async function gonder(overrideText?: string) {
    const question = (overrideText ?? input).trim();
    if (!question || sending) return;

    // SON SAVUNMA: Halüsinasyon metni hiçbir yoldan sohbete girmesin.
    // Bir kez geçmişe girerse model onu bağlam sanıp taklit edebiliyor.
    // (Yazıyla girilen mesajlar bu kontrolden muaf — kullanıcı bilerek
    // yazmışsa engellenmemeli.)
    if (overrideText && halusinasyonMu(overrideText)) {
      if (sesliGorusmeRef.current) dinlemeyeBasla();
      return;
    }

    setInput("");

    const userMsg: DisplayMessage = { id: crypto.randomUUID(), role: "user", content: question };
    setMessages((prev) => [...prev, userMsg]);

    // ---- YEREL NİYET ÇÖZÜMLEMESİ (LLM'den ÖNCE) ----
    // Rasa'nın prensibi: net komutları dil modeline hiç gönderme.
    // "görevler ekranını aç" gibi bir istek için API çağrısına gerek yok —
    // anında, ücretsiz ve API kotası tükenmiş olsa bile çalışır.
    const yerel = yerelNiyetCoz(question, !!firmId);
    if (yerel) {
      // Global sayfa (firma bağlamı gerektirmez) — doğrudan git
      if (yerel.url) {
        setMessages((prev) => [
          ...prev,
          { id: crypto.randomUUID(), role: "assistant", content: yerel.cevap },
        ]);
        router.push(yerel.url);
        if (sesliGorusmeRef.current && ttsDesteklenir) {
          seslendirVeDinle(yerel.cevap);
        }
        return;
      }

      // "ABC firmasını aç" — firma ID'si gerekiyor. Bunu da yerel çözebiliriz:
      // Supabase'den doğrudan arayarak (LLM'e gitmeye gerek yok).
      if (yerel.action?.type === "open_firm" && !yerel.action.firm_id) {
        const { matches: eslesenler } = await searchFirm(supabase, yerel.action.firm_name);

        if (eslesenler && eslesenler.length === 1) {
          yerel.action = { ...yerel.action, firm_id: eslesenler[0].id, firm_name: eslesenler[0].name };
        } else if (eslesenler && eslesenler.length > 1) {
          const liste = eslesenler.map((f) => `• ${f.name}`).join("\n");
          const mesaj = `Birden fazla firma eşleşti, hangisini kastettin?\n${liste}`;
          setMessages((prev) => [
            ...prev,
            { id: crypto.randomUUID(), role: "assistant", content: mesaj },
          ]);
          if (sesliGorusmeRef.current && ttsDesteklenir) {
            seslendirVeDinle("Birden fazla firma eşleşti, hangisini kastettiğini belirtir misin?");
          }
          return;
        } else {
          const mesaj = `"${yerel.action.firm_name}" isminde bir firma bulunamadı.`;
          setMessages((prev) => [
            ...prev,
            { id: crypto.randomUUID(), role: "assistant", content: mesaj, error: true },
          ]);
          if (sesliGorusmeRef.current && ttsDesteklenir) {
            seslendirVeDinle(mesaj);
          }
          return;
        }
      }

      const url = yerel.action ? actionToUrl(yerel.action, firmId) : null;
      if (url) {
        setMessages((prev) => [
          ...prev,
          { id: crypto.randomUUID(), role: "assistant", content: yerel.cevap },
        ]);
        router.push(url);
        if (sesliGorusmeRef.current && ttsDesteklenir) {
          seslendirVeDinle(yerel.cevap);
        }
        return;
      }
    }

    setSending(true);

    // Geçmiş — sadece rol/içerik (API'ye giden format).
    // messagesRef kullanılıyor: state doğrudan okunursa sesli akıştaki
    // callback zinciri yüzünden bayat liste gider (bkz. messagesRef notu).
    const history: ChatMessage[] = [...messagesRef.current, userMsg].map((m) => ({
      role: m.role,
      content: m.content,
    }));

    try {
      const res = await authFetch("/api/adr-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firmId, // her gönderimde YENİDEN okunur — sohbet ortasında firma değişmiş olabilir
          question,
          history: history.slice(0, -1), // son mesaj zaten "question" olarak ayrı gidiyor
        }),
      });
      // Zaman aşımında Vercel JSON yerine HTML döner; güvenle ayrıştır.
      const hamYanit = await res.text();
      let json: any;
      try {
        json = JSON.parse(hamYanit);
      } catch {
        throw new Error("did not match the expected pattern");
      }

      if (!res.ok) {
        const detayMetni = Array.isArray(json.details)
          ? json.details.map((d: { provider: string; message: string }) => `• ${d.message}`).join("\n")
          : "";
        const hataMetni = (json.error ?? "Bir hata oluştu.") + (detayMetni ? "\n\n" + detayMetni : "");
        setMessages((prev) => [
          ...prev,
          { id: crypto.randomUUID(), role: "assistant", content: hataMetni, error: true },
        ]);
        if (sesliGorusmeRef.current && ttsDesteklenir) {
          seslendirVeDinle("Bir hata oluştu, lütfen tekrar dener misin.");
        }
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            role: "assistant",
            content: json.answer,
            kaynaklar: Array.isArray(json.kaynaklar) ? (json.kaynaklar as MevzuatKaynagi[]) : undefined,
          },
        ]);
        // Yazılı asistan araç çalıştırmış olabilir (ör. takvime ziyaret ekleme):
        // açık olan Firma Takvimi verisini yenilesin.
        window.dispatchEvent(new CustomEvent("tmgd:ziyaret-degisti"));
        window.dispatchEvent(new CustomEvent("tmgd:not-degisti"));

        if (sesliGorusmeRef.current && ttsDesteklenir) {
          // Cevap seslendirilir; bitince GÖRÜŞME hâlâ aktifse otomatik
          // olarak tekrar dinlemeye geçilir — gerçek karşılıklı konuşma,
          // kullanıcının tekrar mikrofona basmasına gerek kalmaz.
          seslendirVeDinle(json.answer as string);
        }

        if (json.action?.type === "go_back") {
          router.back();
        } else if (json.action) {
          const url = actionToUrl(json.action, firmId);
          if (url) {
            router.push(url);
          } else {
            setMessages((prev) => [
              ...prev,
              {
                id: crypto.randomUUID(),
                role: "assistant",
                content: "Bu işlem için önce bir firma sayfasına gitmen gerekiyor.",
                error: true,
              },
            ]);
          }
        }
      }
    } catch (e) {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: "Bağlantı hatası: " + hataTurkce(e),
          error: true,
        },
      ]);
      if (sesliGorusmeRef.current && ttsDesteklenir) {
        seslendirVeDinle("Bağlantı hatası oluştu.");
      }
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      gonder();
    }
  }

  // ---- KAPALI: sağ altta küçük, yarı saydam simge — üzerine gelince/
  // odaklanınca tam etikete genişler. Öncesinde her zaman geniş, tam opak
  // bir çubuktu; bu, sayfanın o köşesindeki metni seçmeyi zorlaştırıyordu.
  // Panel açıkken sağda kapladığı genişlik (w-[88%] max-w-[420px] ile aynı).
  const panelGenisligi = open && typeof window !== "undefined" ? Math.min(window.innerWidth * 0.88, 420) : 0;
  // Dar ekranda (mobil/tablet) panel kürenin önünü kapatır; bu durumda panel
  // buzlu cam yapılır ki mor küre panelin içinden parlayarak görünsün.
  const kurePanelArkasinda =
    canliAktif && kureAcik && open && typeof window !== "undefined" && window.innerWidth - panelGenisligi < 520;
  const sesKuresi =
    canliAktif && kureAcik ? (
      <VoiceOrbOverlay
        durum={canli.session.state}
        asistanAnalyser={canli.getAssistantAnalyser}
        kullaniciSeviyesi={canli.getUserLevel}
        sagBosluk={panelGenisligi}
        onDurdur={() => canli.disconnect()}
      />
    ) : null;

  if (!open) {
    return (
      <>
      {sesKuresi}
      <button
        data-asistan-ui
        onClick={() => setOpen(true)}
        title="ADR Asistanı"
        aria-label="ADR Asistanı"
        className={
          "group fixed bottom-4 right-4 z-50 flex items-center gap-0 hover:gap-3 focus:gap-3 rounded-full p-1 text-white transition-all duration-300 " +
          "hover:bg-gradient-to-r hover:from-[#0b1026] hover:to-[#1e1b4b] focus:bg-gradient-to-r focus:from-[#0b1026] focus:to-[#1e1b4b] " +
          "hover:pr-4 focus:pr-4 hover:shadow-[0_6px_24px_rgba(79,70,229,.35)] focus:shadow-[0_6px_24px_rgba(79,70,229,.35)] " +
          "hover:ring-1 hover:ring-indigo-300/30 focus:ring-1 focus:ring-indigo-300/30 " +
          (simgeDurumu ? "opacity-100" : "opacity-60 hover:opacity-100 focus:opacity-100")
        }
      >
        <AiCoreOrb boyut={44} durum={simgeDurumu} seviye={asistanSesSeviyesi} />
        <span className="max-w-0 group-hover:max-w-[240px] group-focus:max-w-[240px] opacity-0 group-hover:opacity-100 group-focus:opacity-100 overflow-hidden whitespace-nowrap transition-all duration-300 flex flex-col items-start leading-tight">
          <span className="text-sm font-semibold tracking-tight">ADR Asistanı</span>
          {firmName && (
            <span className="mt-0.5 text-[11px] text-indigo-100/90 bg-white/10 border border-white/10 px-2 py-0.5 rounded-full max-w-[200px] truncate">{firmName}</span>
          )}
        </span>
      </button>
      </>
    );
  }

  // ---- AÇIK: sağ tarafta mesajlaşma paneli ----
  return (
    <>
      {sesKuresi}
      {/* Karartma (backdrop) — mobilde panel dışına dokununca kapansın,
          ayrıca panelin "sayfayı kaplamadığını" görsel olarak belirginleştirir. */}
      <div
        data-asistan-ui
        className="fixed inset-0 bg-black/30 z-40"
        onClick={() => setOpen(false)}
      />
      <div
        data-asistan-ui
        className={
          "fixed right-0 top-0 h-full w-[88%] max-w-[420px] shadow-2xl z-50 flex flex-col border-l transition-colors duration-500 " +
          (kurePanelArkasinda ? "bg-white/70 backdrop-blur-md border-white/40" : "bg-white")
        }
        onClick={idleZamanlayiciyiSifirla}
        onKeyDown={idleZamanlayiciyiSifirla}
      >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-3 bg-gradient-to-br from-[#0b1026] via-[#141a3a] to-[#1e1b4b] text-white shadow-[0_6px_20px_rgba(30,27,75,.25)]">
        <div className="flex items-center gap-3 min-w-0">
          <AiCoreOrb boyut={42} durum={simgeDurumu} seviye={asistanSesSeviyesi} />
          <div className="min-w-0">
          <h2 className="font-semibold text-sm flex items-center gap-2 flex-wrap tracking-tight">
            ADR Asistanı
            {sesliGorusmeAktif && (
              <span className="text-[11px] font-medium bg-rose-500/25 border border-rose-300/30 text-rose-100 px-2 py-0.5 rounded-full">
                📞 Görüşme Aktif
              </span>
            )}
            {canliAktif && (
              <span className="text-[11px] font-medium bg-indigo-500/25 border border-indigo-300/30 text-indigo-100 pl-1.5 pr-2 py-0.5 rounded-full inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-fuchsia-300 animate-pulse motion-reduce:animate-none" />
                {{
                  connecting: "Bağlanıyor...",
                  reconnecting: "Yeniden bağlanıyor...",
                  user_speaking: "Seni duyuyor...",
                  processing: "Düşünüyor...",
                  tool_calling: "Veriye bakıyor...",
                  speaking: "Konuşuyor...",
                }[canli.session.state as string] ?? "Dinliyor..."}
              </span>
            )}
          </h2>
          <p className="text-xs text-indigo-200/80 truncate">
            {firmName ? `Bağlam: ${firmName}` : "Genel sohbet (firma seçili değil)"}
          </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {sesliGorusmeAktif && (
            <button
              onClick={() => {
                sesliGorusmeyiAyarla(false);
                sesDurdur();
                ttsDurdur();
              }}
              title="Sesli görüşmeyi bitir"
              className="px-3 py-1 rounded-full text-xs font-medium bg-rose-600/90 text-white hover:bg-rose-600 inline-flex items-center gap-1.5"
            >
              <span className="h-2 w-2 rounded-[2px] bg-rose-100" />
              Bitir
            </button>
          )}
          {canliAktif && (
            <button
              onClick={kureyiDegistir}
              title={kureAcik ? "Arka plan animasyonunu gizle" : "Arka plan animasyonunu göster"}
              aria-pressed={kureAcik}
              className={
                "w-8 h-8 rounded-full flex items-center justify-center text-sm transition " +
                (kureAcik ? "bg-indigo-400/25 text-white hover:bg-indigo-400/40" : "text-indigo-200/60 hover:bg-white/10")
              }
            >
              ✨
            </button>
          )}
          {canliAktif && (
            <button
              onClick={() => canli.disconnect()}
              title="Canlı konuşmayı bitir"
              className="px-3 py-1 rounded-full text-xs font-medium bg-rose-600/90 text-white hover:bg-rose-600 inline-flex items-center gap-1.5"
            >
              <span className="h-2 w-2 rounded-[2px] bg-rose-100" />
              Bitir
            </button>
          )}
          <button
            onClick={() => setOpen(false)}
            title={canliAktif ? "Pencereyi gizle (sesli sohbet devam eder)" : "Pencereyi gizle"}
            aria-label={canliAktif ? "Pencereyi gizle, sesli sohbet devam eder" : "Pencereyi gizle"}
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-indigo-100"
          >
            {canliAktif ? (
              // Canlı konuşmada "kapat" değil "küçült": pencere gizlenir, sohbet sürer.
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4" aria-hidden="true">
                <path d="M4 14h6v6" />
                <path d="M20 10h-6V4" />
                <path d="M14 10l7-7" />
                <path d="M3 21l7-7" />
              </svg>
            ) : (
              "✕"
            )}
          </button>
        </div>
      </div>

      {/* Mesaj listesi */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
        {messages.length === 0 && (
          <div className="text-center text-gray-400 text-sm mt-8 px-4">
            <p className="mb-2">👋 Merhaba! ADR ile ilgili sorularını buradan sorabilirsin.</p>
            {firmName ? (
              <p>
                Şu an <strong>{firmName}</strong> sayfasındasın — bu firmaya özel sorular
                ("UN 1203 için taşıma evrağı oluştur" gibi) bu bağlamda değerlendirilir.
              </p>
            ) : (
              <p>Bir firma sayfasına gidersen, sorularını o firma bağlamında yanıtlarım.</p>
            )}
          </div>
        )}

        {messages.map((m, i) => (
          <div
            key={m.id}
            className={"flex items-end gap-2 " + (m.role === "user" ? "justify-end" : "justify-start")}
          >
            {/* Asistan avatarı: art arda asistan mesajlarında yalnızca sonuncusunda */}
            {m.role === "assistant" &&
              (messages[i + 1]?.role !== "assistant" ? (
                <AiCoreOrb boyut={28} halkalar={false} durum={m.error ? "error" : null} className="mb-0.5" />
              ) : (
                <span className="w-7 shrink-0" />
              ))}
            <div
              className={
                "max-w-[85%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap " +
                (m.role === "user"
                  ? "bg-black text-white"
                  : m.error
                    ? "bg-red-50 text-red-700 border border-red-200"
                    : "bg-gradient-to-br from-indigo-50 to-violet-50 text-gray-800 border border-indigo-100 shadow-[0_1px_2px_rgba(79,70,229,.06)]")
              }
            >
              {m.content}
              {m.role === "assistant" && m.kaynaklar && m.kaynaklar.length > 0 && (
                <div className="mt-2 pt-2 border-t border-indigo-100 text-xs whitespace-normal">
                  <div className="text-gray-500 mb-1">📚 Yüklü mevzuattan ilgili bölümler:</div>
                  <ul className="space-y-0.5">
                    {m.kaynaklar.map((k, j) => (
                      <li key={`${k.id}-${k.sayfa}-${j}`}>
                        <button
                          type="button"
                          onClick={() => kaynakAc(k)}
                          className="text-left text-indigo-700 hover:underline"
                          title="Belgeyi bu sayfada aç"
                        >
                          [{j + 1}] {k.baslik}
                          {k.sayi_no ? ` (${k.sayi_no})` : ""}
                          {k.tarih ? `, ${kaynakTarih(k.tarih)}` : ""} — sayfa {k.sayfa}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        ))}

        {sending && (
          <div className="flex items-end gap-2 justify-start">
            <AiCoreOrb boyut={28} halkalar={false} durum="processing" className="mb-0.5" />
            <div className="bg-indigo-50 border border-indigo-100 rounded-2xl px-3.5 py-2 text-sm text-gray-500">
              ADR Asistanı yazıyor...
            </div>
          </div>
        )}

        {konusuyor && (
          <div className="flex justify-start">
            <div className="bg-indigo-100 border border-indigo-200 rounded-2xl px-3.5 py-2 text-sm text-indigo-700 flex items-center gap-2">
              <span className="flex gap-0.5">
                <span className="w-1 h-3 bg-indigo-500 rounded-full animate-pulse" />
                <span className="w-1 h-3 bg-indigo-500 rounded-full animate-pulse [animation-delay:150ms]" />
                <span className="w-1 h-3 bg-indigo-500 rounded-full animate-pulse [animation-delay:300ms]" />
              </span>
              🔊 Konuşuyor
              <span className="text-[11px] text-indigo-500">— araya girebilirsin</span>
              <button onClick={ttsDurdur} className="ml-1 text-xs underline text-indigo-500">
                Durdur
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Giriş alanı */}
      <div className="border-t p-3">
        {/* Klasik sesli görüşme dalgası: kullanıcı seviyesi gerçek (kayıt
            analizi), asistan sesi tarayıcı TTS olduğu için temsili. */}
        {sesliGorusmeAktif && (
          <VoiceWaveform
            className="mb-1"
            durum={klasikDalgaDurumu}
            kullaniciSeviyesi={() => klasikSeviyeRef.current}
            sentetikKonusma
          />
        )}
        {(dinliyor || kaydediyor) && (
          <div className="flex items-center gap-2 mb-1">
            <p className="text-xs text-red-500">🔴 Dinliyorum...</p>
            {kaydediyor && (
              // Canlı ses seviyesi göstergesi — mikrofonun gerçekten ses
              // aldığını görsel olarak doğrular
              <div className="flex-1 h-1.5 bg-gray-200 rounded overflow-hidden">
                <div
                  className="h-full bg-red-500 transition-all duration-75"
                  style={{ width: `${Math.round(sesSeviyesi * 100)}%` }}
                />
              </div>
            )}
          </div>
        )}
        {cevriliyor && <p className="text-xs text-indigo-500 mb-1">✍️ Konuşman yazıya çevriliyor...</p>}
        {sesliGorusmeAktif && !dinliyor && !kaydediyor && !konusuyor && !cevriliyor && (
          <p className="text-xs text-indigo-500 mb-1">⏳ Bir sonraki cümlen için hazırlanıyor...</p>
        )}
        {!sesliGorusmeAktif && !canliAktif && !sending && (
          <p className="text-xs text-gray-400 mb-1">
            <MikrofonIkonu className="inline w-3.5 h-3.5 -mt-0.5 mr-1" />
            Bas ve konuş — canlı, kesintisiz sesli sohbet; asistanın sözünü kesebilirsin.
          </p>
        )}
        {KLASIK_SES_AKTIF && !herhangiSesDestegi && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2 mb-1">
            ⚠️ Bu tarayıcı ses kaydını desteklemiyor (MediaRecorder yok). Chrome, Edge veya Firefox
            deneyebilirsin — ya da soruyu yazarak sorabilirsin.
          </p>
        )}
        {tarayiciUyarisi && !sunucuTranskripsiyon && (
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded p-2 mb-1">
            ⚠️ {tarayiciUyarisi}
          </p>
        )}
        {kayitHatasi && <p className="text-xs text-amber-600 mb-1">{kayitHatasi}</p>}
        {!sunucuTranskripsiyon && sesHatasi && (
          <p className="text-xs text-amber-600 mb-1">{sesHatasi}</p>
        )}

        {/* Canlı Konuşma — durum ve transkript göstergesi */}
        {canliAktif && (
          <div className="mb-1.5 p-2.5 rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/90 to-violet-50/90">
            <VoiceWaveform
              className="mb-1"
              durum={canli.session.state}
              asistanAnalyser={canli.getAssistantAnalyser}
              kullaniciSeviyesi={canli.getUserLevel}
            />
            <p className="text-xs text-purple-700 font-medium">
              <MikrofonIkonu className="inline w-3.5 h-3.5 -mt-0.5 mr-1" />
              Canlı Konuşma —{" "}
              {{
                connecting: "bağlanıyor...",
                reconnecting: "oturum yenileniyor, konuşmaya devam edebilirsin...",
                user_speaking: "seni duyuyorum...",
                processing: "cevap hazırlanıyor...",
                tool_calling: "gerçek veriye bakıyorum...",
                speaking: "asistan konuşuyor, araya girebilirsin",
              }[canli.session.state as string] ?? "seni dinliyorum..."}
            </p>
            {canli.session.model && (
              <p className="text-[10px] text-indigo-400">model: {canli.session.model}</p>
            )}
            {canli.session.metrics.sonYanitMs !== null && (
              <p className="text-[10px] text-purple-400">
                ilk ses: {canli.session.metrics.sonYanitMs} ms
                {canli.session.metrics.ortYanitMs !== null && ` (ort. ${canli.session.metrics.ortYanitMs} ms, ${canli.session.metrics.tur} tur)`}
                {canli.session.metrics.sonAracMs !== null && ` · araç: ${canli.session.metrics.sonAracMs} ms`}
              </p>
            )}
            {(canli.session.partialTranscript || canli.session.transcript) && (
              <p className="text-xs text-purple-500 mt-0.5 italic">
                <span className="not-italic mr-1 text-[10px] font-semibold uppercase tracking-wide text-teal-600">Sen</span>
                {canli.session.partialTranscript || canli.session.transcript}
              </p>
            )}
            {canli.session.assistantTranscript && (
              <p className="text-xs text-purple-700 mt-0.5">
                <AiCoreOrb boyut={14} halkalar={false} className="align-[-2px] mr-1" />
                {canli.session.assistantTranscript}
              </p>
            )}
          </div>
        )}
        {canli.session.state === "error" && canli.session.error && (
          <p className="text-xs text-red-600 mb-1">⚠️ Canlı Konuşma: {canli.session.error}</p>
        )}

        {/* Ses teşhis paneli — yalnızca Web Speech API yedek yolu kullanılıyorsa
            anlamlı (MediaRecorder yolunda olay günlüğü üretilmiyor) */}
        {!sunucuTranskripsiyon && sesDesteklenir && (
          <div className="mb-1">
            <button
              onClick={() => setTeshisAcik((v) => !v)}
              className="text-[10px] text-gray-400 hover:text-gray-600 underline"
            >
              {teshisAcik ? "Ses teşhisini gizle" : "🔧 Ses teşhisi"}
            </button>
            {teshisAcik && (
              <div className="mt-1 p-2 bg-gray-900 text-green-300 rounded text-[10px] font-mono max-h-40 overflow-y-auto">
                <div className="flex justify-between items-center mb-1 text-gray-400">
                  <span>Olay günlüğü ({gunluk.length})</span>
                  <button onClick={gunluguTemizle} className="underline hover:text-white">
                    temizle
                  </button>
                </div>
                {gunluk.length === 0 ? (
                  <div className="text-gray-500">Henüz olay yok — mikrofona bas.</div>
                ) : (
                  gunluk.map((satir, i) => <div key={i}>{satir}</div>)
                )}
              </div>
            )}
          </div>
        )}
        <div className="flex items-end gap-2">
          <textarea
            className="flex-1 border border-indigo-100 rounded-2xl px-3 py-2 text-sm resize-none bg-white/90 focus:outline-none focus:ring-2 focus:ring-indigo-300/60 focus:border-indigo-200 placeholder:text-slate-400"
            rows={2}
            placeholder="Soru yaz... (Enter ile gönder)"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          {/* ANA SESLİ BUTON: Canlı Konuşma (gerçek zamanlı). */}
          <button
            type="button"
            onClick={sesliBaslatTikla}
            disabled={sesliGorusmeAktif || dinliyor || kaydediyor}
            title={canliAktif ? "Canlı konuşmayı bitir" : "Sesli konuş (canlı, kesintisiz)"}
            aria-label={canliAktif ? "Canlı konuşmayı bitir" : "Canlı sesli konuşmayı başlat"}
            aria-pressed={canliAktif}
            className={
              "relative w-10 h-10 shrink-0 rounded-full flex items-center justify-center text-white transition duration-200 disabled:opacity-30 disabled:cursor-not-allowed " +
              (canliAktif
                ? "bg-gradient-to-br from-[#0b1026] via-[#1e1b4b] to-[#312e81] ring-1 ring-indigo-300/40 shadow-[0_0_0_4px_rgba(129,140,248,.18),0_6px_18px_rgba(79,70,229,.45)]"
                : "bg-gradient-to-br from-indigo-500 via-violet-600 to-fuchsia-600 ring-1 ring-white/20 shadow-[0_6px_16px_rgba(124,58,237,.35)] hover:shadow-[0_8px_22px_rgba(124,58,237,.5)] hover:scale-105 active:scale-95")
            }
          >
            {canliAktif && (
              <span className="absolute inset-0 rounded-full ring-2 ring-violet-400/50 animate-ping [animation-duration:2.2s] motion-reduce:hidden" aria-hidden="true" />
            )}
            {canliAktif ? (
              <span className="ai-eq" aria-hidden="true"><i /><i /><i /><i /></span>
            ) : (
              <MikrofonIkonu />
            )}
          </button>
          {/* YEDEK: klasik sesli komut (konuş → gönder → sesli cevap). */}
          {KLASIK_SES_AKTIF && herhangiSesDestegi && (
            <button
              type="button"
              onClick={mikrofonTikla}
              disabled={canliAktif}
              title={sesliGorusmeAktif ? "Görüşmeyi bitir" : "Klasik sesli komut (yedek mod)"}
              className={
                "w-9 h-9 shrink-0 rounded-full flex items-center justify-center transition disabled:opacity-30 " +
                (dinliyor || kaydediyor
                  ? "bg-red-500 text-white animate-pulse"
                  : sesliGorusmeAktif
                    ? "bg-indigo-600 text-white"
                    : "bg-gray-100 hover:bg-gray-200")
              }
            >
              {sesliGorusmeAktif ? "📞" : "🎙️"}
            </button>
          )}
          <button
            onClick={() => gonder()}
            disabled={sending || !input.trim()}
            className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center transition duration-200 bg-gradient-to-br from-[#0b1026] to-[#1e1b4b] text-white shadow-[0_4px_12px_rgba(30,27,75,.3)] hover:scale-105 active:scale-95 disabled:bg-none disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none disabled:scale-100"
            title="Gönder"
            aria-label="Gönder"
          >
            <GonderIkonu />
          </button>
        </div>
      </div>
    </div>
    </>
  );
}
