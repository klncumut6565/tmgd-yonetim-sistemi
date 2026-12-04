// src/lib/ai/multiEngine.ts
// Coklu-motor AI cagri motoru — Grok, Gemini, OpenRouter arasinda
// otomatik fallback. Bir saglayici basarisiz olursa (kota, hata, ag
// sorunu — HERHANGI bir sebep) sirali olarak digerine gecilir.
//
// Cok-turlu sohbet destekler: messages dizisi sistem promptu HARIC
// onceki user/assistant mesajlarini icerir, en sonda yeni user mesaji
// bulunur.
//
// SADECE server tarafinda kullanilir (API anahtarlari burada islenir).

export type ProviderKey = 'grok' | 'gemini' | 'openrouter';

/** Motor hatasını kullanıcıya TÜRKÇE ve anlaşılır gösterir (ham metin teşhis için kısa eklenir). */
export function motorHatasiTurkce(provider: string, message: string): string {
  const m = message.toLowerCase()
  const ad = provider === 'grok' ? 'Grok' : provider === 'gemini' ? 'Gemini' : provider === 'openrouter' ? 'OpenRouter' : provider
  let ozet: string
  if (m.includes('429') || m.includes('quota') || m.includes('rate limit') || m.includes('resource_exhausted'))
    ozet = 'kullanım kotası doldu (ücretsiz limit veya faturalandırma kontrol edilmeli)'
  else if (m.includes('credits') || m.includes('licenses') || m.includes('402') || m.includes('insufficient'))
    ozet = 'hesapta kredi yok (kredi satın alınmalı)'
  else if (m.includes('403') || m.includes('permission'))
    ozet = 'erişim izni yok (anahtar yetkisi veya kredi kontrol edilmeli)'
  else if (m.includes('401') || m.includes('api key') || m.includes('unauthorized') || m.includes('invalid'))
    ozet = 'API anahtarı geçersiz'
  else if (m.includes('404') || m.includes('not found'))
    ozet = 'model bulunamadı (model adı kontrol edilmeli)'
  else if (m.includes('500') || m.includes('502') || m.includes('503') || m.includes('overloaded'))
    ozet = 'servis geçici olarak yanıt vermiyor'
  else if (m.includes('boş yanıt') || m.includes('empty'))
    ozet = m.includes('length')
      ? 'model cevabı yazamadan token sınırına takıldı (akıl yürüten ücretsiz model); farklı bir model seç'
      : 'boş yanıt döndü (ücretsiz model yoğun veya içerik üretmedi; farklı bir model dene)'
  else if (m.includes('fetch failed') || m.includes('network') || m.includes('timeout'))
    ozet = 'bağlantı kurulamadı'
  else if (/[çğıöşüÇĞİÖŞÜ]/.test(message)) ozet = message.slice(0, 120)
  else ozet = 'beklenmeyen hata'
  return `${ad}: ${ozet}`
}

/**
 * Yanıt uzunluğu sınırı — sağlayıcıya göre.
 *
 * Daha önce hepsi 400'e düşürülmüştü (OpenRouter'ın biten kredisi
 * yüzünden), ama bu cevapların cümle ortasında kesilmesine yol açıyordu.
 * Artık kredi/kota bakımından cömert olan sağlayıcılarda daha yüksek
 * sınır kullanılıyor; OpenRouter yalnızca son çare olduğu için düşük
 * kalıyor.
 */
const MAX_TOKENS: Record<ProviderKey, number> = {
  grok: 1200,
  gemini: 1200,
  openrouter: 1500, // 1. deneme (akıl yürütme kapalı); boş dönerse callOpenRouter 6000 ile yeniden dener
};

export type ProviderConfig = {
  provider: ProviderKey;
  api_key: string | null;
  model: string;
  priority: number;
};

export type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

export type EngineCallResult = {
  ok: boolean;
  text?: string;
  provider?: ProviderKey;
  errors: { provider: ProviderKey; message: string }[];
};

async function callGrok(apiKey: string, model: string, systemPrompt: string, messages: ChatMessage[]): Promise<string> {
  const res = await fetch('https://api.x.ai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [{ role: 'system', content: systemPrompt }, ...messages],
      max_tokens: MAX_TOKENS.grok,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Grok HTTP ${res.status}: ${body.slice(0, 200)}`);
  }

  const json = await res.json();
  const text = json?.choices?.[0]?.message?.content;
  if (!text) throw new Error('Grok: boş yanıt');
  return text;
}

async function callGemini(apiKey: string, model: string, systemPrompt: string, messages: ChatMessage[]): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const contents = messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: { maxOutputTokens: MAX_TOKENS.gemini },
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Gemini HTTP ${res.status}: ${body.slice(0, 200)}`);
  }

  const json = await res.json();
  const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini: boş yanıt');
  return text;
}

/**
 * OpenRouter çağrısı — akıl yürüten ücretsiz modellere karşı iki deneme.
 *
 * SORUN: "openrouter/free" her istekte rastgele bir ücretsiz model seçer;
 * çoğu akıl yürüten (reasoning) modeldir. Akıl yürütme tokenları da
 * max_tokens'tan düşer — model bütün bütçeyi düşünmeye harcayıp cevabı
 * yazamadan durur (finish_reason "length", boş içerik).
 *
 * ÇÖZÜM (OpenRouter reasoning belgeleri):
 *   1. deneme: reasoning.effort "none" → akıl yürütme tamamen kapalı.
 *   2. deneme: model akıl yürütmeyi zorunlu tutuyorsa "none" reddedilir
 *      (HTTP 400) ya da cevap yine boş/yarım döner → effort "minimal"
 *      (çıktı sınırının ~%10'u) ve çok daha yüksek bir çıktı sınırıyla
 *      bir kez daha denenir. Ücretsiz modellerde ek token ücret doğurmaz.
 */
const OPENROUTER_DENEMELERI: { effort: 'none' | 'minimal'; maxTokens: number }[] = [
  { effort: 'none', maxTokens: MAX_TOKENS.openrouter },
  { effort: 'minimal', maxTokens: 6000 },
];

async function callOpenRouter(apiKey: string, model: string, systemPrompt: string, messages: ChatMessage[]): Promise<string> {
  let sonHata: Error | null = null;
  for (let i = 0; i < OPENROUTER_DENEMELERI.length; i++) {
    const deneme = OPENROUTER_DENEMELERI[i];
    const sonDeneme = i === OPENROUTER_DENEMELERI.length - 1;
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: systemPrompt }, ...messages],
        max_tokens: deneme.maxTokens,
        reasoning: { effort: deneme.effort, exclude: true },
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      sonHata = new Error(`OpenRouter HTTP ${res.status}: ${body.slice(0, 200)}`);
      // "none" reddedildiyse (zorunlu akıl yürütme) bir sonraki denemeye geç;
      // kota/kredi/anahtar gibi diğer hatalarda tekrar denemenin anlamı yok.
      if (res.status === 400 && !sonDeneme) continue;
      throw sonHata;
    }

    const json = await res.json();
    const text = json?.choices?.[0]?.message?.content;
    const bitis = json?.choices?.[0]?.finish_reason;
    if (text && text.trim()) return text;
    sonHata = new Error(`OpenRouter: boş yanıt (${bitis ?? json?.error?.message ?? 'bilinmiyor'})`);
    if (!sonDeneme) continue; // boş/yarım → yüksek sınırla yeniden dene
  }
  throw sonHata ?? new Error('OpenRouter: boş yanıt (bilinmiyor)');
}

const CALLERS: Record<ProviderKey, (apiKey: string, model: string, systemPrompt: string, messages: ChatMessage[]) => Promise<string>> = {
  grok: callGrok,
  gemini: callGemini,
  openrouter: callOpenRouter,
};

/**
 * Model çıktısını kullanıcıya göstermeden önce temizler.
 *
 * NEDEN: Bazı modeller cevabın başına kendi düşünme sürecini ekliyor —
 * çoğu zaman İNGİLİZCE ("We need to follow rules. The user wants...")
 * veya güvenlik meta etiketleri ("User Safety: safe"). Bunlar kullanıcıya
 * ASLA gösterilmemeli.
 */

/**
 * Metin belirgin şekilde İNGİLİZCE mi?
 *
 * Asistanın her zaman Türkçe cevap vermesi gerekiyor. Sistem promptunda
 * bu açıkça belirtiliyor ama bazı modeller yine de İngilizceye kayabiliyor.
 * O durumda cevabı kullanıcıya göstermek yerine bir sonraki motoru
 * denemek daha doğru.
 *
 * YANLIŞ POZİTİF RİSKİ: Kısa cevaplarda ("Tamam.") karar vermek yanıltıcı
 * olur — bu yüzden yalnızca yeterince uzun ve NET İngilizce metinlerde
 * true döner.
 */
/**
 * Bir SATIRIN İngilizce olup olmadığına bakar (kaba ama yeterli sezgisel).
 * Türkçe cevap içinde geçen İngilizce alıntılar tek satırı etkilese de,
 * satırların ÇOĞU İngilizceyse bu bir muhakeme sızıntısıdır.
 */
function satirIngilizceMi(satir: string): boolean {
  const s = satir.trim().toLowerCase();
  if (s.length < 15) return false;
  if (/[ığşçöü]/.test(s)) return false; // Türkçe karakter → Türkçe say
  const ingKelimeler = [
    "\\bthe\\b", "\\bis\\b", "\\bare\\b", "\\bwas\\b", "\\bto\\b",
    "\\bof\\b", "\\band\\b", "\\bthat\\b", "\\bthis\\b", "\\bwe\\b",
    "\\byou\\b", "\\bwith\\b", "\\bfor\\b", "\\bcan\\b", "\\bshould\\b",
    "\\bthey\\b", "\\bwhat\\b", "\\bwhich\\b", "\\bthen\\b", "\\bfrom\\b",
  ];
  return ingKelimeler.filter((k) => new RegExp(k).test(s)).length >= 3;
}

export function belirginIngilizceMi(metin: string): boolean {
  const t = metin.trim();
  if (t.length < 40) return false; // kısa metinde karar verme

  // Satırların çoğu İngilizceyse muhakeme sızıntısıdır — Türkçe alıntılar
  // (kullanıcının mesajının tekrarı gibi) tek başına yanıltmasın diye
  // ORAN'a bakılıyor.
  const satirlar = t.split("\n").filter((x) => x.trim().length >= 15);
  if (satirlar.length >= 3) {
    const ingSayisi = satirlar.filter(satirIngilizceMi).length;
    if (ingSayisi / satirlar.length >= 0.5) return true;
  }

  const kucuk = t.toLowerCase();

  // Türkçe'ye özgü karakterler veya çok yaygın Türkçe kelimeler
  const turkceIsaretleri = /[ığşçöü]|(\bbir\b|\bve\b|\biçin\b|\bbu\b|\bile\b|\bolarak\b|\bgerek)/;
  if (turkceIsaretleri.test(kucuk)) return false;

  // Yaygın İngilizce işlev kelimeleri
  const ingilizceKelimeler = [
    "\\bthe\\b", "\\bis\\b", "\\bare\\b", "\\bto\\b", "\\bof\\b",
    "\\band\\b", "\\bthat\\b", "\\bthis\\b", "\\bwe\\b", "\\byou\\b",
    "\\bwith\\b", "\\bfor\\b", "\\bcan\\b", "\\bshould\\b",
  ];
  const sayac = ingilizceKelimeler.filter((k) => new RegExp(k).test(kucuk)).length;

  return sayac >= 4;
}

export function modelCiktisiniTemizle(metin: string): string {
  let t = metin;

  // 1) Açık düşünme etiketleri
  t = t.replace(/<think>[\s\S]*?<\/think>/gi, "");
  t = t.replace(/<thinking>[\s\S]*?<\/thinking>/gi, "");
  t = t.replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, "");
  t = t.replace(/<think(ing)?>[\s\S]*$/i, ""); // kapanmamış etiket

  // 2) Güvenlik/meta etiket sızıntıları
  t = t.replace(/^\s*(User|Response)\s+Safety\s*:\s*\w+\s*$/gim, "");

  // 3) İngilizce düşünme kalıplarıyla başlayan satırları at
  const dusunmeKaliplari = [
    /^we (need|should|must|have|can|could) to?\b/i,
    /^the user (wants|is asking|asks|said|might|probably|may)\b/i,
    /^let'?s\b/i,
    /^let me\b/i,
    /^okay,? (so|the user|let)\b/i,
    /^first,? (i|we) (need|should)\b/i,
    /^i (should|need to|must|have to|will|can)\b/i,
    /^according to the (rules|instructions|system)\b/i,
    /^based on the (rules|policy|context|history|conversation)\b/i,
    /^in the (context|history|conversation)\b/i,
    /^there'?s (no|a) rule\b/i,
    // Muhakeme anlatısı — bunlar sızıntının en sık görülen başlangıçları
    /^looking back\b/i,
    /^wait,?\b/i,
    /^hmm,?\b/i,
    /^so (the|they|it|my|i)\b/i,
    /^but (wait|the user|let)\b/i,
    /^from the (history|context|conversation)\b/i,
    /^their exact\b/i,
    /^note:? (there|the user|this)\b/i,
    /^therefore,? i\b/i,
    /^my response\b/i,
    /^the (correct|exact) (response|phrase|answer) is\b/i,
    /^which translates to\b/i,
    /^let me (check|reconstruct|confirm|verify)\b/i,
  ];

  const dizi = t.split("\n");
  let bas = 0;
  while (bas < dizi.length) {
    const s = dizi[bas].trim();
    if (s === "") { bas++; continue; }
    if (dusunmeKaliplari.some((k) => k.test(s))) { bas++; continue; }
    break;
  }
  if (bas > 0) t = dizi.slice(bas).join("\n");

  return t.trim();
}


export async function callWithFallback(
  configs: ProviderConfig[],
  systemPrompt: string,
  messages: ChatMessage[]
): Promise<EngineCallResult> {
  const errors: EngineCallResult['errors'] = [];

  const sorted = [...configs]
    // Groq kaydı SES TANIMA (Whisper) içindir, sohbet motoru değildir → atla.
    .filter((c) => !!c.api_key && typeof CALLERS[c.provider] === 'function')
    .sort((a, b) => a.priority - b.priority);

  for (const cfg of sorted) {
    try {
      const ham = await CALLERS[cfg.provider](cfg.api_key as string, cfg.model, systemPrompt, messages);
      const text = modelCiktisiniTemizle(ham);

      // Türkçe zorunluluğu: model İngilizceye kaydıysa bu cevabı kullanma,
      // sıradaki motoru dene.
      if (belirginIngilizceMi(text)) {
        errors.push({
          provider: cfg.provider,
          message: "Model Türkçe yerine İngilizce cevap verdi, sonraki motora geçildi.",
        });
        continue;
      }

      return { ok: true, text, provider: cfg.provider, errors };
    } catch (err) {
      errors.push({
        provider: cfg.provider,
        message: motorHatasiTurkce(cfg.provider, err instanceof Error ? err.message : String(err)),
      });
      continue;
    }
  }

  return { ok: false, errors };
}
