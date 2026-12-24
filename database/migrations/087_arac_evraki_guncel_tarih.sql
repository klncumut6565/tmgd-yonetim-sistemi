-- ============================================================================
-- Migration 087: Araç muayenesi / araç evrakı uyarılarında GÜNCEL tarih
-- ----------------------------------------------------------------------------
-- SORUN: Araç Evrakı'na yeni Ek-4 (Araç Muayenesi) yüklense de eski tarihli
-- uyarı kalıyordu. Örn. 39 SG 358: araç kartı muayene 27.10.2026 (eski),
-- yüklenen Ek-4 18.10.2027. Uyarılar araç kartındaki tarihi okuyordu; aynı
-- araç/belge türü için eski dosyanın tarihi de uyarı üretmeye devam ediyordu.
--
-- ÇÖZÜM (yalnız görünümler; HİÇBİR VERİ DEĞİŞMEZ / SİLİNMEZ):
--  1. expiring_vehicle_inspections: inspection_valid_until = araç kartı ile
--     Ek-4 (belge_turu = 'arac_muayene') tarihlerinin EN YENİSİ. Listelenen
--     araçlar aynı (kartında muayene tarihi olanlar); Ek-4'ü olup kart tarihi
--     olmayanlar zaten Araç Evrakı kısmından gelir (çift uyarı olmasın).
--  2. expiring_documents (Araç Evrakı kısmı): her araç + belge türü için
--     yalnız EN YENİ geçerlilik tarihi. Diğer iki kısım (documents,
--     firm_belgeleri) aynen.
-- Kolon adları, türleri ve sırası aynı → pano, bildirim zili, asistan ve
-- iş akışı kodu değişmeden düzelir. security_invoker korunur (RLS geçerli).
--
-- KULLANIM: Supabase → SQL Editor → tamamını yapıştır → RUN. Idempotent.
-- ============================================================================

CREATE OR REPLACE VIEW public.expiring_vehicle_inspections
WITH (security_invoker = true) AS
SELECT
  v.id,
  v.plate_number,
  GREATEST(v.inspection_valid_until, ek4.son_tarih) AS inspection_valid_until,
  f.name AS firm_name,
  GREATEST(v.inspection_valid_until, ek4.son_tarih) - CURRENT_DATE AS days_left
FROM public.vehicles v
JOIN public.firms f ON f.id = v.firm_id
LEFT JOIN LATERAL (
  SELECT max(ae.gecerlilik_tarihi) AS son_tarih
  FROM public.firm_arac_evrak_dosyalari ae
  WHERE ae.vehicle_id = v.id
    AND ae.belge_turu = 'arac_muayene'
    AND ae.gecerlilik_tarihi IS NOT NULL
) ek4 ON true
WHERE v.inspection_valid_until IS NOT NULL
  AND v.status = 'active'::text;

CREATE OR REPLACE VIEW public.expiring_documents
WITH (security_invoker = true) AS
SELECT d.id,
  d.title,
  d.expiry_date,
  d.firm_id,
  f.name AS firm_name,
  d.expiry_date - CURRENT_DATE AS days_left
FROM public.documents d
JOIN public.firms f ON f.id = d.firm_id
WHERE d.expiry_date IS NOT NULL AND d.status <> 'archived'::text
UNION ALL
SELECT fb.id,
  'Belge Takip: '::text || COALESCE(
    CASE fb.code
      WHEN 'AS1'::text THEN 'K1/K2 Taşıma Yetki Belgesi'::text
      WHEN 'AS2'::text THEN 'Taşıt Kartı'::text
      WHEN 'AS3'::text THEN 'Araç Muayenesi'::text
      WHEN 'AS4'::text THEN 'Araç Ruhsatı'::text
      WHEN 'AS5'::text THEN 'Araç Sigorta/Kasko veya Tehlikeli Madde Mali Sorumluluk Sigortası'::text
      WHEN 'AS6'::text THEN 'Karayolu ile Atık Taşıma Uygunluk Belgesi'::text
      WHEN 'AS7'::text THEN 'SRC-5 Belgeli Şoför Sertifikası'::text
      WHEN 'G1'::text THEN 'Tehlikeli Madde Faaliyet Belgesi (TMFB)'::text
      WHEN 'G2'::text THEN 'Tehlikeli Madde Faaliyet Tespit Raporu (Ek-3)'::text
      WHEN 'G3'::text THEN 'Görevli Personel Listesi'::text
      WHEN 'S1'::text THEN 'TMGD Hizmet Sözleşmesi'::text
      WHEN 'S2'::text THEN 'TMGD Sertifikası'::text
      WHEN 'S3'::text THEN 'U-Net Yetkilendirme Kaydı'::text
      WHEN 'E1'::text THEN 'ADR 1.3 Genel Bilinçlendirme Eğitimi Kayıtları'::text
      WHEN 'E2'::text THEN 'Göreve Özgü ve Emniyet Eğitimi Kayıtları'::text
      WHEN 'D1'::text THEN 'Emniyet Planı / Değerlendirme Kaydı'::text
      WHEN 'D2'::text THEN 'Güvenlik Bilgi Formları (GBF/SDS) Dosyası'::text
      WHEN 'D3'::text THEN 'Kaza / Olay Bildirim Raporları'::text
      WHEN 'D4'::text THEN 'Diğer'::text
      ELSE NULL::text
    END, fb.code) AS title,
  fb.valid_until AS expiry_date,
  fb.firm_id,
  f.name AS firm_name,
  fb.valid_until - CURRENT_DATE AS days_left
FROM public.firm_belgeleri fb
JOIN public.firms f ON f.id = fb.firm_id
WHERE fb.valid_until IS NOT NULL
UNION ALL
SELECT ae.id,
  ('Araç Evrakı: '::text || COALESCE(
    CASE ae.belge_turu
      WHEN 'tmfb'::text THEN 'Tehlikeli Madde Faaliyet Belgesi (TMFB)'::text
      WHEN 'k1'::text THEN 'K1 Taşıma Yetki Belgesi'::text
      WHEN 'tasit_karti'::text THEN 'Taşıt Kartı'::text
      WHEN 'arac_muayene'::text THEN 'Araç Muayenesi'::text
      WHEN 'arac_ruhsat'::text THEN 'Araç Ruhsatı'::text
      WHEN 'sigorta_kasko'::text THEN 'Araç Sigorta / Kasko / TMMS'::text
      WHEN 'src5_belgesi'::text THEN 'SRC-5 Belgeli Şoför Sertifikası'::text
      WHEN 'tasima_evraklari'::text THEN 'Atık Taşıma Uygunluk / ADR Uygunluk Belgesi'::text
      ELSE NULL::text
    END, ae.belge_turu)) || COALESCE(' — '::text || v.plate_number::text, ''::text) AS title,
  ae.gecerlilik_tarihi AS expiry_date,
  ae.firm_id,
  f.name AS firm_name,
  ae.gecerlilik_tarihi - CURRENT_DATE AS days_left
FROM (
  -- Her araç (aracı yoksa firma) + belge türü için yalnız EN YENİ tarihli kayıt
  SELECT DISTINCT ON (x.firm_id, x.vehicle_id, x.belge_turu)
    x.id, x.firm_id, x.vehicle_id, x.belge_turu, x.gecerlilik_tarihi
  FROM public.firm_arac_evrak_dosyalari x
  WHERE x.gecerlilik_tarihi IS NOT NULL
  ORDER BY x.firm_id, x.vehicle_id, x.belge_turu, x.gecerlilik_tarihi DESC, x.created_at DESC
) ae
JOIN public.firms f ON f.id = ae.firm_id
LEFT JOIN public.vehicles v ON v.id = ae.vehicle_id
ORDER BY 3;

INSERT INTO public._migrations (id) VALUES ('087_arac_evraki_guncel_tarih')
ON CONFLICT DO NOTHING;
