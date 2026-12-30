-- ============================================================================
-- Migration 089: 14 06 02* / 14 06 03* atık adları düzeltmesi
-- ----------------------------------------------------------------------------
-- SORUN: 064'te iki kodun adları yer değiştirmişti:
--   14 06 02*  "Halojensiz solvent"  → doğrusu halojenli
--   14 06 03*  "Halojenli solvent"   → doğrusu halojensiz (diğer)
-- DOĞRUSU (Atık Yönetimi Yönetmeliği Ek-4):
--   14 06 02*  Diğer halojenli solventler ve solvent karışımları
--   14 06 03*  Diğer solventler ve solvent karışımları
--
-- Yalnız atik_adi değişir. UN numarası ve ambalaj grubu DEĞİŞMEZ (kullanıcı
-- teyidi olmadan ADR verisine dokunulmaz). Bu kodlarla oluşturulmuş taşıma
-- evrakı yok (kontrol edildi); geçmiş evraklar etkilenmez.
--
-- KULLANIM: Supabase → SQL Editor → tamamını yapıştır → RUN. Idempotent.
-- ============================================================================

UPDATE public.atik_kodlari_katalogu
   SET atik_adi = 'Diğer halojenli solventler ve solvent karışımları'
 WHERE atik_kodu = '14 06 02*';

UPDATE public.atik_kodlari_katalogu
   SET atik_adi = 'Diğer solventler ve solvent karışımları'
 WHERE atik_kodu = '14 06 03*';

INSERT INTO public._migrations (id) VALUES ('089_atik_14_06_02_03_ad_duzeltme')
ON CONFLICT DO NOTHING;
