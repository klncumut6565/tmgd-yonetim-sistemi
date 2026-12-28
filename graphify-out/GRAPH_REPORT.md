# Graph Report - tmgd-yonetim-sistemi  (2026-12-28)

## Corpus Check
- 250 files · ~415,686 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 3 file(s) not represented in the graph (top: (none) 2, .example 1)

## Summary
- 1671 nodes · 3715 edges · 98 communities (82 shown, 16 thin omitted)
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 111 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `a31f5334`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- createAdminClient
- VoiceOrbOverlay.tsx
- GorevliListesi.tsx
- dataTools.ts
- ADRAssistantWidget
- FiyatlandirmaPlanlari.tsx
- FirmDetailInner
- SurucuListesi
- sayfaKontrol.ts
- adr-assistant/route.ts
- package.json
- BelgeOlusturForm.tsx
- dashboard/page.tsx
- adrMix.ts
- toolExec.ts
- aracEvraklariPdf.ts
- adrSecurityPlan.ts
- react
- TasimaEvraki.tsx
- TasimaEvraki
- next
- FirmScopedCrud
- emniyetPlaniManuelAlanlar.ts
- RotaHaritasi.tsx
- gorevliListesiPdf.ts
- useRealtimeVoice
- [id]/page.tsx
- adr/page.tsx
- belgeKatalogu.ts
- NotificationBell.tsx
- compilerOptions
- renderYapilandirilmisBelge
- surucuListesiPdf.ts
- authFetch
- FirmaTakvimiIcerik
- audioStream.ts
- dependencies
- mevzuat/page.tsx
- depoImzaliUrl
- AracEvraklari.tsx
- localIntent.ts
- multiEngine.ts
- baslikKutusuCiz
- EmniyetKapsamTaramasi.tsx
- EmniyetKapsamTaramasi
- useUser.ts
- geminiLive.ts
- RealtimeProvider
- depoOnbellek.ts
- [slug]/page.tsx
- teklifMektubuPdf.ts
- AtikFirmalariPage
- BelgeOlusturForm
- ADRAssistantWidget.tsx
- getFirmMissingDocuments
- evrakPdfUret
- settings/page.tsx
- useRealtimeVoice.ts
- xlsx
- hataCevir
- guvenlikPlaniIncelemePdf.ts
- surucuListesiExcel.ts
- kapakSayfasi.ts
- guzergahKrokisiUret
- adrYasakTasima.ts
- AudioPlaybackQueue
- speech.d.ts
- Database Migrations
- Yol Haritası — Henüz Koda Dönüşmemiş Teslimatlar
- tabloYuksekligiHesapla
- Oturum Özeti — 17.11.2026 — Supabase kota sorunu, sıkıştırma, Cloudflare R2
- getAsistanKullanicisiFromRequest
- useUser
- AGENTS.md — tmgd-yonetim-sistemi
- firma-takvimi/page.tsx
- Sevkiyatlar.tsx
- Oturum Özeti — Güvenlik Denetimi — 19.11.2026
- Oturum Özeti — Güvenlik Denetimi 2 — 06.12.2026
- scripts
- next.config.js
- VoiceState
- permissions.ts
- vercel.json
- FirmNotesTab
- getVisitOverview
- GeriIleriButonlari.tsx
- useTextToSpeech.ts
- SearchBoxProps
- Props
- belgeGorselleri.ts
- k2FormGorselleri.ts
- k3FormGorselleri.ts

## God Nodes (most connected - your core abstractions)
1. `hataCevir()` - 127 edges
2. `useUser()` - 71 edges
3. `react` - 54 edges
4. `FirmDetailInner()` - 49 edges
5. `supabase` - 43 edges
6. `next` - 42 edges
7. `authFetch()` - 36 edges
8. `ADRAssistantWidget()` - 34 edges
9. `createAdminClient()` - 34 edges
10. `FirmScopedCrud()` - 31 edges

## Surprising Connections (you probably didn't know these)
- `Bilinen sınırlamalar (kaynaktan miras)` --references--> `useUser()`  [INFERRED]
  README.md → src/hooks/useUser.ts
- `Mobil Belge Tarama Entegrasyonu (tarayici_ios)` --references--> `useUser()`  [INFERRED]
  README.md → src/hooks/useUser.ts
- `Bu sürümde bulunup düzeltilen hatalar` --references--> `login()`  [INFERRED]
  README.md → src/app/login/page.tsx
- `hizliEkle()` --calls--> `hataCevir()`  [EXTRACTED]
  src/app/dashboard/firma-takvimi/page.tsx → src/lib/hataCevir.ts
- `ziyaretSil()` --calls--> `hataCevir()`  [EXTRACTED]
  src/app/dashboard/firma-takvimi/page.tsx → src/lib/hataCevir.ts

## Import Cycles
- None detected.

## Communities (98 total, 16 thin omitted)

### Community 0 - "createAdminClient"
Cohesion: 0.05
Nodes (69): RFC-3339, @supabase/supabase-js, dynamic, GECERLI_ROLLER, POST(), dynamic, gecerliYol(), GET() (+61 more)

### Community 1 - "VoiceOrbOverlay.tsx"
Cohesion: 0.18
Nodes (15): ETIKET, Halka, Kivilcim, PALET, Parcacik, rastgeleUret(), VoiceOrbOverlay(), ETIKET (+7 more)

### Community 2 - "GorevliListesi.tsx"
Cohesion: 0.09
Nodes (31): bosSatir(), bugununTarihi(), DOKUMAN_NO_SECENEKLERI, DOKUMAN_NO_SECIMLERI, ensureTrailingBlank(), etkinMetin(), GOREV_BASLIKLARI, GOREV_SECENEKLERI (+23 more)

### Community 3 - "dataTools.ts"
Cohesion: 0.08
Nodes (31): addVisit(), AY_TR, AY_TR_GOSTER, DANISMAN_DISI_ROLLER, DANISMAN_ROLLER, danismanEslesir(), DanismanOzeti, DURUM_ESLE (+23 more)

### Community 4 - "ADRAssistantWidget"
Cohesion: 0.17
Nodes (18): ADRAssistantWidget(), asistanSesSeviyesi(), dinlemeyeBasla(), gonder(), handleKeyDown(), mikrofonTikla(), sesiMetneCevir(), seslendirVeDinle() (+10 more)

### Community 5 - "FiyatlandirmaPlanlari.tsx"
Cohesion: 0.10
Nodes (21): 1) Veritabanı (Supabase), 2) Next.js projesi, Bilinen sınırlamalar (kaynaktan miras), Bu sürümde bulunup düzeltilen hatalar, Kurulum, Mobil Belge Tarama Entegrasyonu (tarayici_ios), TMGD Yönetim Sistemi, LoginPage() (+13 more)

### Community 6 - "FirmDetailInner"
Cohesion: 0.09
Nodes (25): Bilgi(), display(), FirmDetailInner(), gorevEkle(), removeAttachment(), saveFirm(), updateContractStart(), updateExpiry() (+17 more)

### Community 7 - "SurucuListesi"
Cohesion: 0.18
Nodes (18): bosSatir(), bugununTarihi(), ensureTrailingBlank(), kayittanSatir(), SurucuListesi(), belgeEkiHazirla(), eklerHazirla(), elleTarihler() (+10 more)

### Community 8 - "sayfaKontrol.ts"
Cohesion: 0.14
Nodes (27): Aday, adaylariTopla(), benzerlik(), devreDisiMi(), DOLGU, ekrandaMi(), enIyiEslesme(), Eslesme (+19 more)

### Community 9 - "adr-assistant/route.ts"
Cohesion: 0.13
Nodes (22): dynamic, extractUnNumbers(), maxDuration, POST(), AssistantAction, AY_ADLARI, cipakToolJsonlari(), extractAction() (+14 more)

### Community 10 - "package.json"
Cohesion: 0.11
Nodes (24): devDependencies, autoprefixer@10.4.20, eslint@8.57.1, eslint-config-next@15.5.19, postcss@8.4.49, tailwindcss@3.4.17, @types/js-yaml@^4.0.9, @types/node@20.14.10 (+16 more)

### Community 11 - "BelgeOlusturForm.tsx"
Cohesion: 0.08
Nodes (29): BELGE_GORSELLERI, BelgeTarihleri, CATEGORY_ORDER, dokumanNo(), duzMetneCevir(), Firm, FORM_KIRPMA, italikFontuKaydet() (+21 more)

### Community 12 - "dashboard/page.tsx"
Cohesion: 0.15
Nodes (15): Counts, DashboardPage(), load(), DaysBadge(), daysLeft(), ExpiringItem, PRIORITY_TR, RecentTask (+7 more)

### Community 13 - "adrMix.ts"
Cohesion: 0.12
Nodes (23): CG_NOTES, CG_TABLE, checkFnA(), checkFnB(), checkFnC(), checkFnD(), checkPair(), compatGroup() (+15 more)

### Community 14 - "toolExec.ts"
Cohesion: 0.11
Nodes (18): addFirmNote(), checkMixedLoading(), getDashboardSummary(), getFirmTaskSummary(), getFirmVisits(), getNotifications(), getUnInfo(), gorevGecikmisMi() (+10 more)

### Community 15 - "aracEvraklariPdf.ts"
Cohesion: 0.16
Nodes (21): aracEvraklariPdfOlustur(), AracEvraklariPdfVerisi, ekSayfaBasligiCiz(), fontuKaydet(), gorselEnBoyOraniOku(), gorselliEkSayfasiEkle(), kapakCercevesiCiz(), kapakSayfasiCiz() (+13 more)

### Community 16 - "adrSecurityPlan.ts"
Cohesion: 0.12
Nodes (21): ADR-2023, checkSecurityPlan(), CLASS14_HIGH_CONSEQUENCE, DESENS_3, DESENS_41, evaluateItemScope(), EXCLUDED_FROM_1136, getTableKey() (+13 more)

### Community 17 - "react"
Cohesion: 0.14
Nodes (15): react, Rule, RunResult, AuthGuard(), FirmChemical, UnRow, AuthorMap, Note (+7 more)

### Community 18 - "TasimaEvraki.tsx"
Cohesion: 0.11
Nodes (17): AMBALAJ_TURLERI, Arac, AtikKodu, CAT_MUL, Consignee, Envanter, EvrakOzet, Kalem (+9 more)

### Community 19 - "TasimaEvraki"
Cohesion: 0.13
Nodes (12): evrakNoUret(), hesapla1136(), plakaBicimle(), TasimaEvraki(), aliciyiRehbereKaydet(), atikKoduSec(), evrakSil(), plakayiRehbereKaydet() (+4 more)

### Community 20 - "next"
Cohesion: 0.09
Nodes (22): next, BelgeOlusturPage(), Doc, DocType, expiryBadge(), Firm, STATUS_COLORS, STATUS_TR (+14 more)

### Community 21 - "FirmScopedCrud"
Cohesion: 0.10
Nodes (24): DriversPage(), EmployeesPage(), VehiclesPage(), VisitsPage(), FieldDef, FieldType, Firm, FirmScopedCrud() (+16 more)

### Community 22 - "emniyetPlaniManuelAlanlar.ts"
Cohesion: 0.23
Nodes (16): AnahtarDegerTablosu(), Bolum(), EmniyetPlaniManuelAlanlar(), ListeTablosu(), satirSayisi(), AnahtarDeger, anahtarDegerSatirlari(), bosSatir() (+8 more)

### Community 23 - "RotaHaritasi.tsx"
Cohesion: 0.14
Nodes (19): adresAra(), AramaSonucu, ayristir(), birlestir(), GorunumAyarla(), havadanKm(), ikon(), IKON_A (+11 more)

### Community 24 - "gorevliListesiPdf.ts"
Cohesion: 0.11
Nodes (27): baslikKutusuCiz(), fontuKaydet(), gorevliListesiPdfOlustur(), GorevliListesiPdfSatiri, GorevliListesiPdfVerisi, imzaBlokuCiz(), kapakBaslikTablosuCiz(), kapakBaslikYuksekligiHesapla() (+19 more)

### Community 25 - "useRealtimeVoice"
Cohesion: 0.17
Nodes (3): useRealtimeVoice(), GeminiLiveProvider, TranscriptEvent

### Community 26 - "[id]/page.tsx"
Cohesion: 0.09
Nodes (23): Attachment, BelgeRow, Firm, ORDER_BY, Row, TAB_COLUMNS, TabKey, TABS (+15 more)

### Community 27 - "adr/page.tsx"
Cohesion: 0.11
Nodes (16): AdrPage(), AdrPageInner(), ozelHukumAc(), CLASS_COLOR, SearchBox(), statusBadge(), Tab, ADR-0001 (+8 more)

### Community 28 - "belgeKatalogu.ts"
Cohesion: 0.15
Nodes (18): AY_ADLARI, buildChecklist(), CATALOG, CatalogCategory, catalogForActivities(), CatalogItem, CATEGORY_LABELS, ChecklistItem (+10 more)

### Community 29 - "NotificationBell.tsx"
Cohesion: 0.14
Nodes (16): belgeyiZenginlestir(), birlestir(), daysBadgeClass(), daysLabel(), DEFAULT_SETTINGS, ExpiringDoc, Kaynak, KAYNAK_ADI (+8 more)

### Community 30 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 31 - "renderYapilandirilmisBelge"
Cohesion: 0.14
Nodes (18): altTabloCiz(), baslikTablosuCiz(), baslikYuksekligiHesapla(), belgeGorselleriniYukle(), generate(), cerceveCiz(), fontuKaydet(), gorsellerCiz() (+10 more)

### Community 32 - "surucuListesiPdf.ts"
Cohesion: 0.11
Nodes (23): jspdf-autotable@^5.0.8, jspdf, jspdf-autotable, downloadPdf(), Firm, PRIORITY_TR, STATUS_TR, baslikKutusuCiz() (+15 more)

### Community 33 - "authFetch"
Cohesion: 0.06
Nodes (44): Aday, apiPost(), DepolamaPage(), baslat(), isci(), birDosya(), Kutu(), mb() (+36 more)

### Community 34 - "FirmaTakvimiIcerik"
Cohesion: 0.19
Nodes (12): ayBasiOfset(), FirmaTakvimiIcerik(), ayDegistir(), buAyaDon(), gunSec(), hizliEkle(), panelKapat(), ziyaretleriEkle() (+4 more)

### Community 35 - "audioStream.ts"
Cohesion: 0.18
Nodes (10): BARGE_IN_MS, createNoiseGate(), gate(), done(), silence(), GateStats, MicCapture, PcmResampler (+2 more)

### Community 36 - "dependencies"
Cohesion: 0.11
Nodes (19): dependencies, aws4fetch@^1.0.20, js-yaml@^5.2.2, jspdf@^4.2.1, leaflet@^1.9.4, next@15.5.19, pdf-lib@^1.17.1, react@19.2.3 (+11 more)

### Community 37 - "mevzuat/page.tsx"
Cohesion: 0.18
Nodes (12): boyutYaz(), Mevzuat, MevzuatPage(), kaydet(), metinCikarVeKaydet(), metniCikar(), sil(), tarihYaz() (+4 more)

### Community 38 - "depoImzaliUrl"
Cohesion: 0.27
Nodes (11): DocumentsPage(), getDownloadUrl(), handleDelete(), handleSave(), handleStatusChange(), loadAll(), resetForm(), downloadItemFile() (+3 more)

### Community 39 - "AracEvraklari.tsx"
Cohesion: 0.10
Nodes (30): pdfjs-dist@^3.11.174, pdfjs-dist, Arac, ARAC_BELGE_SLOTLARI, AracBelgeAnahtari, AracEvraklari(), belgelerHazirla(), belgeSayfalariHazirla() (+22 more)

### Community 40 - "localIntent.ts"
Cohesion: 0.21
Nodes (13): acmaNiyetiVarMi(), GLOBAL_SAYFALAR, gurultuTemizle(), kelime(), LocalIntentSonuc, miktarCikar(), normalize(), SEKME_ESLESMELERI (+5 more)

### Community 41 - "multiEngine.ts"
Cohesion: 0.16
Nodes (12): belirginIngilizceMi(), CALLERS, callWithFallback(), ChatMessage, EngineCallResult, MAX_TOKENS, modelCiktisiniTemizle(), motorHatasiTurkce() (+4 more)

### Community 42 - "baslikKutusuCiz"
Cohesion: 0.23
Nodes (13): baslikKutusuCiz(), cerceveCiz(), emniyetHukumleriSayfasiCiz(), guvenlikPlaniIncelemeRaporuUret(), imzaTablosuCiz(), JsPDFType, kapakSayfasiCiz(), kapanisSayfasiCiz() (+5 more)

### Community 43 - "EmniyetKapsamTaramasi.tsx"
Cohesion: 0.14
Nodes (13): KaseCizim, Props, ADR-0001, UnRow, RotaOzeti, ScopeSummary, BELGE_SABLONLARI, BelgeSablonu (+5 more)

### Community 44 - "EmniyetKapsamTaramasi"
Cohesion: 0.18
Nodes (15): EmniyetKapsamTaramasi(), ek1TabloBlogu(), ek7Bloklari(), emniyetPlaniOlustur(), imzaIsimleriGetir(), logoDataUrl(), manuelVeriSifirla(), raporIndir() (+7 more)

### Community 45 - "useUser.ts"
Cohesion: 0.17
Nodes (10): metadata, RootLayout(), AppShell(), UserProvider(), Profile, UserContext, UseUserResult, useUserState() (+2 more)

### Community 46 - "geminiLive.ts"
Cohesion: 0.20
Nodes (10): buildLiveInstruction(), GEMINI_FUNCTION_DECLARATIONS, GEMINI_LIVE_SYSTEM_INSTRUCTION, aracBildirimleri(), GEMINI_LIVE_MODELLERI, LiveModel, modelSirasi(), ToolCallHandler (+2 more)

### Community 48 - "depoOnbellek.ts"
Cohesion: 0.14
Nodes (24): FirmsPage(), createFirm(), loadFirms(), loadLastVisits(), loadLogos(), loadProgress(), satirCiz(), silmeOnayiAc() (+16 more)

### Community 49 - "[slug]/page.tsx"
Cohesion: 0.23
Nodes (11): baglantila(), generateMetadata(), YasalMetinSayfasi(), YASAL_METINLER, YasalBlok, yasalBloklar(), blokIsle(), ekle() (+3 more)

### Community 50 - "teklifMektubuPdf.ts"
Cohesion: 0.06
Nodes (54): bugunIso(), dosyaAdi(), Firma, firmaAdresi(), isoTr(), TeklifKaydi, TeklifMektubuPage(), belgeOlustur() (+46 more)

### Community 51 - "AtikFirmalariPage"
Cohesion: 0.25
Nodes (7): AtikFirmalariPage(), formuKapat(), kaydet(), sil(), boyutYaz(), gecerlilikRozeti(), tarihYaz()

### Community 52 - "BelgeOlusturForm"
Cohesion: 0.24
Nodes (8): BelgeOlusturForm(), changeFirm(), clearTempLogo(), fileToLogoData(), gorselEnBoyOrani(), logoDataUrl(), LOGO_MAKS_PIKSEL, logoyuKucult()

### Community 53 - "ADRAssistantWidget.tsx"
Cohesion: 0.20
Nodes (9): DisplayMessage, kaynakAc(), MevzuatKaynagi, MikrofonIkonu(), useAudioRecorder(), useSpeechToText(), KLASIK_SES_AKTIF, ham() (+1 more)

### Community 54 - "getFirmMissingDocuments"
Cohesion: 0.26
Nodes (12): buildOperationalContext(), firmaIlerlemesi(), getFirmDocuments(), getFirmMissingDocuments(), getFirmProgress(), listFirms(), takipteSayilirMi(), tamamlananBelgeler() (+4 more)

### Community 55 - "evrakPdfUret"
Cohesion: 0.16
Nodes (10): evrakPdfUret(), birKopyaCiz(), k3FormuCiz(), baslikCiz(), yerles(), kaydet(), logoDataUrl(), pdfIndir() (+2 more)

### Community 56 - "settings/page.tsx"
Cohesion: 0.17
Nodes (11): ROLE_TR, TabKey, TABS, Bolum(), DaysBadge(), daysLeft(), FirmBelgeBildirimleri(), load() (+3 more)

### Community 57 - "useRealtimeVoice.ts"
Cohesion: 0.13
Nodes (11): BOS_METRIK, BOS_SESSION, firmTabUrl(), RealtimeVoiceOptions, SAYFA_YOLLARI, LiveContext, LiveMetrics, STTProvider (+3 more)

### Community 58 - "xlsx"
Cohesion: 0.31
Nodes (10): xlsx@^0.18.5, xlsx, fmt(), ReportsPage(), generateAdrCalendarExcel(), generateDocExcel(), generateFirmPdf(), generateTaskExcel() (+2 more)

### Community 59 - "hataCevir"
Cohesion: 0.11
Nodes (29): AssignmentsTab(), addAssignment(), hizliAta(), load(), removeAssignment(), UsersTab(), kullaniciEkle(), load() (+21 more)

### Community 60 - "guvenlikPlaniIncelemePdf.ts"
Cohesion: 0.20
Nodes (11): ADR_TABLO_1_10_3_SATIRLARI, logoAlanaSigdir(), RENK_VURGU, SONUC_ETIKET, SONUC_RENK, ADR-2025, SIAM_LOGO_B64, SIAM_LOGO_EN_BOY (+3 more)

### Community 61 - "surucuListesiExcel.ts"
Cohesion: 0.22
Nodes (7): exceljs@^4.4.0, exceljs, BASLIK_FONT, HUCRE_FONT, INCE_KENARLIK, SurucuListesiExcelVerisi, SurucuListesiSatiri

### Community 62 - "kapakSayfasi.ts"
Cohesion: 0.17
Nodes (8): kapakIndir(), dosyaAdiIcinFirma(), ActivityKey, BelgeTarihleri, FAALIYET_SATIRLARI, kapakSayfasiOlustur(), KapakVerisi, tr()

### Community 63 - "guzergahKrokisiUret"
Cohesion: 0.33
Nodes (8): RotaNoktasi, guzergahKrokisiUret(), projeksiyon(), KrokiYolBilgisi, latToY(), lonToX(), mesafeKm(), tileYukle()

### Community 64 - "adrYasakTasima.ts"
Cohesion: 0.25
Nodes (8): KONTROL_IFADELERI, ADR-0002, YASAK_IFADELER, YASAK_PATLAYICILAR, YasakKontrolGirdi, YasakSonuc, yasakTasimaKontrol(), yasakTasimaKontrolListe()

### Community 66 - "speech.d.ts"
Cohesion: 0.22
Nodes (5): SpeechRecognitionErrorEventLike, SpeechRecognitionEventLike, SpeechRecognitionLike, SpeechRecognitionResultLike, Window

### Community 67 - "Database Migrations"
Cohesion: 0.25
Nodes (7): Baseline (`database/schema.sql`), Database Migrations, İzleme, Konvansiyon, Mevcut projeye ek migration, Nasıl Uygulanır, Yeni bir Supabase projesi

### Community 68 - "Yol Haritası — Henüz Koda Dönüşmemiş Teslimatlar"
Cohesion: 0.25
Nodes (7): ADR Bilgi Motoru & AI, Dashboard & Firma Deneyimi, Entegrasyon & Altyapı, Genel, Otomasyon & Bildirim, Raporlama & Dışa Aktarım, Yol Haritası — Henüz Koda Dönüşmemiş Teslimatlar

### Community 69 - "tabloYuksekligiHesapla"
Cohesion: 0.22
Nodes (13): altbaslikSatirlari(), dinamikGorselYuksekligiHesapla(), gorsellerYuksekligiHesapla(), satirYuksekligi(), sayfalaraBol(), tabloCiz(), satirCiz(), tabloHucreSatirlari() (+5 more)

### Community 70 - "Oturum Özeti — 17.11.2026 — Supabase kota sorunu, sıkıştırma, Cloudflare R2"
Cohesion: 0.33
Nodes (5): Açık işler / sonraki adımlar, Kararlar, Oturum Özeti — 17.11.2026 — Supabase kota sorunu, sıkıştırma, Cloudflare R2, Sorun, Tamamlanan (commit'ler)

### Community 71 - "getAsistanKullanicisiFromRequest"
Cohesion: 0.47
Nodes (5): dynamic, maxDuration, POST(), asistanVeriIstemcisi(), getAsistanKullanicisiFromRequest()

### Community 72 - "useUser"
Cohesion: 0.14
Nodes (15): AdminPage(), Assignment, Firm, Profile, AiEngineKeysPage(), load(), saveProvider(), PROVIDER_LABELS (+7 more)

### Community 73 - "AGENTS.md — tmgd-yonetim-sistemi"
Cohesion: 0.20
Nodes (9): AGENTS.md — tmgd-yonetim-sistemi, DOKUNULMAZLAR, Güvenlik ve tenant izolasyonu, Maliyet (Supabase Pro yalnız TMGD için, Vercel), Migration kuralları, Proje özeti, Push ve rapor, Regresyon kontrol listesi (+1 more)

### Community 74 - "firma-takvimi/page.tsx"
Cohesion: 0.25
Nodes (8): Atama, AY_ADLARI, Firm, GUN_BASLIKLARI, TMGD_RENKLERI, tmgdRenkHaritasi(), umutMu(), Visit

### Community 75 - "Sevkiyatlar.tsx"
Cohesion: 0.36
Nodes (6): ilkSatir(), Sevkiyat, Sevkiyatlar(), sevkiyatSil(), tarihSaatYaz(), tarihYaz()

### Community 76 - "Oturum Özeti — Güvenlik Denetimi — 19.11.2026"
Cohesion: 0.25
Nodes (7): Alınan kararlar, Açık işler, Dokunulmaması gerekenler, Oturum Özeti — Güvenlik Denetimi — 19.11.2026, Tamamlanan işler, Yeni oturum için başlangıç komutu, Öğrenilen dersler

### Community 77 - "Oturum Özeti — Güvenlik Denetimi 2 — 06.12.2026"
Cohesion: 0.29
Nodes (6): Açık işler (önceki özetten), Canlıda doğrulanacaklar (082 sonrası), Denetim sonucu (canlı veritabanı + repo), Oturum Özeti — Güvenlik Denetimi 2 — 06.12.2026, Yeni bulgular ve çözüm, Çalıştırılacak migration

### Community 78 - "scripts"
Cohesion: 0.40
Nodes (5): scripts, build, dev, lint, start

### Community 80 - "VoiceState"
Cohesion: 0.38
Nodes (6): AiCoreOrb(), AiCoreOrbProps, hiz(), VoiceOrbOverlayProps, VoiceWaveformProps, VoiceState

### Community 88 - "FirmNotesTab"
Cohesion: 0.43
Nodes (5): FirmNotesTab(), addNote(), deleteNote(), loadNotes(), saveEdit()

### Community 89 - "getVisitOverview"
Cohesion: 0.33
Nodes (4): ayCoz(), sayfaHedefi(), getVisitOverview(), istanbulAyi()

### Community 90 - "GeriIleriButonlari.tsx"
Cohesion: 0.60
Nodes (4): GeriIleriButonlari(), geri(), NavApi, navApi()

### Community 91 - "useTextToSpeech.ts"
Cohesion: 0.60
Nodes (4): seslendirmeIcinTemizle(), turkceSesiSec(), useTextToSpeech(), sesleriYukle()

## Knowledge Gaps
- **21 isolated node(s):** `ADR-0001`, `ADR-0007`, `ADR-0008`, `ADR-2025`, `RFC-3339` (+16 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 609 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **16 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `next` to `createAdminClient`, `adr-assistant/route.ts`, `package.json`, `BelgeOlusturForm.tsx`, `dashboard/page.tsx`, `react`, `[id]/page.tsx`, `adr/page.tsx`, `NotificationBell.tsx`, `surucuListesiPdf.ts`, `authFetch`, `dependencies`, `EmniyetKapsamTaramasi.tsx`, `useUser.ts`, `[slug]/page.tsx`, `ADRAssistantWidget.tsx`, `settings/page.tsx`, `useRealtimeVoice.ts`, `getAsistanKullanicisiFromRequest`, `useUser`, `firma-takvimi/page.tsx`, `GeriIleriButonlari.tsx`?**
  _High betweenness centrality (0.147) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `useUser()` (e.g. with `Bilinen sınırlamalar (kaynaktan miras)` and `Mobil Belge Tarama Entegrasyonu (tarayici_ios)`) actually correct?**
  _`useUser()` has 2 INFERRED edges - model-reasoned connections that need verification._
- **What connects `ADR-0001`, `ADR-0007`, `ADR-0008` to the rest of the system?**
  _21 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `createAdminClient` be split into smaller, more focused modules?**
  _Cohesion score 0.05355276907001045 - nodes in this community are weakly interconnected._
- **Why does `react` connect `react` to `VoiceOrbOverlay.tsx`, `GorevliListesi.tsx`, `FiyatlandirmaPlanlari.tsx`, `package.json`, `BelgeOlusturForm.tsx`, `dashboard/page.tsx`, `TasimaEvraki.tsx`, `next`, `FirmScopedCrud`, `emniyetPlaniManuelAlanlar.ts`, `RotaHaritasi.tsx`, `[id]/page.tsx`, `adr/page.tsx`, `NotificationBell.tsx`, `surucuListesiPdf.ts`, `authFetch`, `dependencies`, `mevzuat/page.tsx`, `AracEvraklari.tsx`, `EmniyetKapsamTaramasi.tsx`, `useUser.ts`, `[slug]/page.tsx`, `teklifMektubuPdf.ts`, `ADRAssistantWidget.tsx`, `settings/page.tsx`, `useRealtimeVoice.ts`, `useUser`, `firma-takvimi/page.tsx`, `Sevkiyatlar.tsx`, `VoiceState`, `GeriIleriButonlari.tsx`, `useTextToSpeech.ts`?**
  _High betweenness centrality (0.127) - this node is a cross-community bridge._
- **Should `GorevliListesi.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.08708708708708708 - nodes in this community are weakly interconnected._
- **Why does `hataCevir()` connect `hataCevir` to `GorevliListesi.tsx`, `FiyatlandirmaPlanlari.tsx`, `FirmDetailInner`, `SurucuListesi`, `BelgeOlusturForm.tsx`, `react`, `TasimaEvraki.tsx`, `TasimaEvraki`, `next`, `FirmScopedCrud`, `[id]/page.tsx`, `renderYapilandirilmisBelge`, `surucuListesiPdf.ts`, `FirmaTakvimiIcerik`, `mevzuat/page.tsx`, `depoImzaliUrl`, `AracEvraklari.tsx`, `depoOnbellek.ts`, `teklifMektubuPdf.ts`, `AtikFirmalariPage`, `BelgeOlusturForm`, `evrakPdfUret`, `settings/page.tsx`, `xlsx`, `useUser`, `firma-takvimi/page.tsx`, `Sevkiyatlar.tsx`?**
  _High betweenness centrality (0.124) - this node is a cross-community bridge._