-- 083 — Atık kodu kataloğu: 18 01 03* (UN 3291) ambalaj grubu düzeltmesi
--
-- SORUN: atik_kodlari_katalogu'nda 18 01 03* için packing_group = 'II'
-- kayıtlıydı. Güncel ADR Tablo A'da UN 3291 (KLİNİK ATIK, TANIMLANMAMIŞ,
-- B.B.B. ...; sınıf 6.2, I3) için ambalaj grubu sütunu BOŞTUR ve
-- adr_un_numbers'ta da boş kayıtlı. Taşıma Evrakı atık kodu seçerken UN +
-- ambalaj grubu ile eşleştirdiği için satır bulunamıyor, atık eklenemiyordu.
--
-- Kataloğun diğer kayıtlarında böyle bir uyumsuzluk yok (kontrol edildi).
-- Sınıf/AG/tünel/kategori her zaman canlı Tablo A'dan alınır; bu yalnızca
-- eşleştirme anahtarını düzeltir.

UPDATE public.atik_kodlari_katalogu
SET packing_group = NULL
WHERE atik_kodu = '18 01 03*'
  AND un_number = '3291';
