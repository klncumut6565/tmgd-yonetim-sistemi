-- ============================================================================
-- Migration 085: Teklif Mektubu — teklif silme
-- ----------------------------------------------------------------------------
-- "Oluşturulan Teklifler" listesinden teklif silinebilir. Yetki: is_admin()
-- (admin onaylı+aktif, super_admin her zaman) — menüyü gören herkes.
--
-- Kayıt tamamen silinir. Numara: sıradaki no "en büyük sıra + 1" olduğundan
-- yılın SON teklifi silinirse onun numarası bir sonraki teklife yeniden verilir
-- (kullanıcı tercihi). Aradaki bir teklif silinirse numara boş kalır.
--
-- Silme YALNIZCA bu fonksiyonla yapılır (tabloda DELETE izni/politikası yok).
--
-- ÖNKOŞUL: 084_teklif_mektuplari.sql çalıştırılmış olmalı.
-- KULLANIM: Supabase → SQL Editor → tamamını yapıştır → RUN. Idempotent.
-- HİÇBİR MEVCUT VERİ DEĞİŞMEZ.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.teklif_mektubu_sil(p_id uuid)
RETURNS void
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_yil int;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca yöneticiler içindir.' USING ERRCODE = '42501';
  END IF;

  SELECT yil INTO v_yil FROM public.teklif_mektuplari WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Teklif bulunamadı (daha önce silinmiş olabilir).';
  END IF;

  -- Numara üretimiyle aynı kilit: silme ile yeni teklif çakışmasın.
  PERFORM pg_advisory_xact_lock(hashtext('teklif_mektuplari_no'), v_yil);

  DELETE FROM public.teklif_mektuplari WHERE id = p_id;
END;
$$;

REVOKE ALL ON FUNCTION public.teklif_mektubu_sil(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.teklif_mektubu_sil(uuid) TO authenticated;

INSERT INTO public._migrations (id) VALUES ('085_teklif_mektubu_sil')
ON CONFLICT DO NOTHING;
