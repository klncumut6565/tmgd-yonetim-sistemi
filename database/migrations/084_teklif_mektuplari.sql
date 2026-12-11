-- ============================================================================
-- Migration 084: Teklif Mektubu — kayıt tablosu ve otomatik teklif numarası
-- ----------------------------------------------------------------------------
-- Sidebar → "Teklif Mektubu" (yalnızca admin + super_admin). Her oluşturulan
-- teklif burada saklanır; teklif numarası yıl bazında otomatik artar:
--     SİAM-TKL-<yıl>-<4 haneli sıra>     ör. SİAM-TKL-2026-0127
--
-- 2026 yılı için numaralar elle düzenlenen son Word teklifinin (SİAM-TKL-
-- 2026-0126, Polifarma) devamından başlar: ilk otomatik numara 0127.
-- Sonraki yıllar 0001'den başlar.
--
-- YETKİ: tablo yalnızca is_admin() (admin onaylı+aktif, super_admin her zaman)
-- için okunabilir. Kayıt YALNIZCA teklif_mektubu_kaydet() ile eklenir (numara
-- çakışmasın diye sunucuda, kilit altında üretilir). Güncelleme/silme yok.
--
-- KULLANIM: Supabase → SQL Editor → tamamını yapıştır → RUN. Idempotent.
-- HİÇBİR MEVCUT VERİ DEĞİŞMEZ.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.teklif_mektuplari (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teklif_no      text NOT NULL UNIQUE,
  yil            int  NOT NULL,
  sira           int  NOT NULL,
  firm_id        uuid REFERENCES public.firms(id) ON DELETE SET NULL,  -- yeni müşteride NULL
  sayin          text,
  firma_unvani   text NOT NULL,
  adres          text,
  telefon        text,
  eposta         text,
  teklif_tarihi  date NOT NULL,
  duzenleyen     text,
  hizmet_suresi  text,
  hizmet_bedeli  text,
  fiyat_elle     boolean NOT NULL DEFAULT false,
  created_by     uuid REFERENCES public.profiles(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (yil, sira)
);

CREATE INDEX IF NOT EXISTS teklif_mektuplari_created_at_idx
  ON public.teklif_mektuplari (created_at DESC);

ALTER TABLE public.teklif_mektuplari ENABLE ROW LEVEL SECURITY;

-- Data API erişimi (30.10.2026 sonrası yeni tablolarda otomatik verilmiyor):
-- yalnızca okuma; satırları RLS süzer. Yazma yalnızca fonksiyonla.
REVOKE ALL ON public.teklif_mektuplari FROM anon;
GRANT SELECT ON public.teklif_mektuplari TO authenticated;

DROP POLICY IF EXISTS teklif_mektuplari_admin_select ON public.teklif_mektuplari;
CREATE POLICY teklif_mektuplari_admin_select ON public.teklif_mektuplari
  FOR SELECT TO authenticated
  USING (public.is_admin());

-- Doğrudan INSERT/UPDATE/DELETE politikası YOK: ekleme yalnızca aşağıdaki
-- fonksiyonla yapılır.

-- 2026 için başlangıç: elle verilen son numara 126.
CREATE OR REPLACE FUNCTION public.teklif_baslangic_sirasi(p_yil int)
RETURNS int
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE WHEN p_yil = 2026 THEN 126 ELSE 0 END;
$$;

-- Sıradaki numarayı (rezerve ETMEDEN) döndürür — önizleme için.
CREATE OR REPLACE FUNCTION public.teklif_sonraki_no(p_yil int)
RETURNS text
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_sira int;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca yöneticiler içindir.' USING ERRCODE = '42501';
  END IF;
  SELECT GREATEST(COALESCE(MAX(sira), 0), public.teklif_baslangic_sirasi(p_yil)) + 1
    INTO v_sira
    FROM public.teklif_mektuplari WHERE yil = p_yil;
  RETURN 'SİAM-TKL-' || p_yil || '-' || lpad(v_sira::text, 4, '0');
END;
$$;

-- Teklifi kaydeder, numarayı kilit altında üretir, kaydı döndürür.
CREATE OR REPLACE FUNCTION public.teklif_mektubu_kaydet(
  p_firm_id       uuid,
  p_sayin         text,
  p_firma_unvani  text,
  p_adres         text,
  p_telefon       text,
  p_eposta        text,
  p_teklif_tarihi date,
  p_duzenleyen    text,
  p_hizmet_suresi text,
  p_hizmet_bedeli text,
  p_fiyat_elle    boolean
)
RETURNS public.teklif_mektuplari
LANGUAGE plpgsql
VOLATILE SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_yil  int;
  v_sira int;
  v_kayit public.teklif_mektuplari;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Bu işlem yalnızca yöneticiler içindir.' USING ERRCODE = '42501';
  END IF;
  IF COALESCE(btrim(p_firma_unvani), '') = '' THEN
    RAISE EXCEPTION 'Firma unvanı boş olamaz.';
  END IF;

  v_yil := EXTRACT(YEAR FROM COALESCE(p_teklif_tarihi, CURRENT_DATE))::int;

  -- Aynı anda iki teklif oluşturulursa numara çakışmasın.
  PERFORM pg_advisory_xact_lock(hashtext('teklif_mektuplari_no'), v_yil);

  SELECT GREATEST(COALESCE(MAX(sira), 0), public.teklif_baslangic_sirasi(v_yil)) + 1
    INTO v_sira
    FROM public.teklif_mektuplari WHERE yil = v_yil;

  INSERT INTO public.teklif_mektuplari (
    teklif_no, yil, sira, firm_id, sayin, firma_unvani, adres, telefon, eposta,
    teklif_tarihi, duzenleyen, hizmet_suresi, hizmet_bedeli, fiyat_elle, created_by
  ) VALUES (
    'SİAM-TKL-' || v_yil || '-' || lpad(v_sira::text, 4, '0'), v_yil, v_sira,
    p_firm_id, p_sayin, btrim(p_firma_unvani), p_adres, p_telefon, p_eposta,
    COALESCE(p_teklif_tarihi, CURRENT_DATE), p_duzenleyen, p_hizmet_suresi,
    p_hizmet_bedeli, COALESCE(p_fiyat_elle, false), auth.uid()
  )
  RETURNING * INTO v_kayit;

  RETURN v_kayit;
END;
$$;

REVOKE ALL ON FUNCTION public.teklif_sonraki_no(int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.teklif_mektubu_kaydet(uuid, text, text, text, text, text, date, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.teklif_sonraki_no(int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.teklif_mektubu_kaydet(uuid, text, text, text, text, text, date, text, text, text, boolean) TO authenticated;

INSERT INTO public._migrations (id) VALUES ('084_teklif_mektuplari')
ON CONFLICT DO NOTHING;
