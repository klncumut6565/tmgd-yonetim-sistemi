-- ============================================================================
-- Migration 086: Mevzuat araması — esnek (doğal dil) arama
-- ----------------------------------------------------------------------------
-- SORUN: mevzuat_ara() plainto_tsquery kullanıyordu; sorudaki TÜM kelimeler
-- (ne, kadar, ekli halleri...) aynı sayfada aranıyordu. Örn. canlıda:
--   "idari para cezası"                                         → 5 sayfa
--   "Tehlikeli madde taşımacılığında idari para cezaları ne kadar" → 0 sayfa
-- Sonuç boş gelince asistan yüklü belgeyi (ör. 7590 sayılı Kanun) göremiyor,
-- eski bilgisinden kaynaksız cevap veriyordu.
--
-- ÇÖZÜM (aynı imza, aynı dönüş kolonları — çağıran kod değişmeden kazanır):
--  - Soru kelimelere ayrılır, soru/bağlaç kelimeleri atılır.
--  - Türkçe ekler için kelime KÖKÜ ön ekiyle aranır (cezaları → ceza*,
--    taşımacılığında → taşım*); sayılar (7590, 33326) aynen aranır.
--  - Kelimeler VEYA ile bağlanır; sıralama: eşleşen farklı kelime sayısı,
--    başlık/sayı eşleşmesi, daha YENİ yayım tarihi, ts_rank, hiyerarşi.
--  - Tek kelimelik/kısa sorularda eski davranışla aynı sonuçları verir.
--
-- Yetki: 082'deki gibi yalnız authenticated + service_role.
-- ÖNKOŞUL: 038 ve 082 çalıştırılmış olmalı.
-- KULLANIM: Supabase → SQL Editor → tamamını yapıştır → RUN. Idempotent.
-- HİÇBİR VERİ DEĞİŞMEZ (yalnız fonksiyon gövdesi).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.mevzuat_ara(
  p_sorgu TEXT,
  p_limit INTEGER DEFAULT 5
)
RETURNS TABLE (
  mevzuat_id   UUID,
  baslik       TEXT,
  tur          TEXT,
  sayi_no      TEXT,
  sayfa_no     INTEGER,
  icerik       TEXT,
  skor         REAL
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  WITH kelime AS (
    SELECT DISTINCT
      CASE
        WHEN w ~ '^[0-9]+$' THEN w                  -- sayı: aynen
        WHEN length(w) >= 9 THEN left(w, 5)          -- uzun kelime: 5 harf kök
        WHEN length(w) >= 5 THEN left(w, 4)          -- orta kelime: 4 harf kök
        ELSE w
      END AS kok
    FROM regexp_split_to_table(lower(coalesce(p_sorgu, '')), '[^[:alnum:]]+') AS w
    WHERE length(w) >= 2
      AND w NOT IN (
        'ne','neler','nedir','nelerdir','nasil','nasıl','hangi','hangisi','kaç','kac',
        'mi','mı','mu','mü','midir','mıdır','mudur','müdür','var','yok','neyi','neye','nelere','nerede',
        've','veya','ile','ya','da','de','ki','bu','şu','su','o','bir','için','icin',
        'gibi','göre','gore','kadar','olan','olarak','olur','olmalı','olmali',
        'hakkında','hakkinda','bilgi','ver','verir','misin','misiniz',
        'bana','benim','bizim','acaba','lütfen','lutfen','söyle','soyle','anlat',
        'en','çok','cok','daha','her','tüm','tum','şey','sey','mevcut','güncel','guncel'
      )
  ),
  sorgu AS (
    SELECT
      to_tsquery('simple', string_agg(kok || ':*', ' | ')) AS q,
      count(*) AS kelime_sayisi
    FROM kelime
  ),
  aday AS (
    SELECT
      m.id, m.baslik, m.tur, m.sayi_no, m.hiyerarsi, m.yayim_tarihi,
      mm.sayfa_no, mm.icerik, mm.arama,
      ts_rank_cd(mm.arama, s.q) AS rank
    FROM public.mevzuat_metin mm
    JOIN public.mevzuat m ON m.id = mm.mevzuat_id
    CROSS JOIN sorgu s
    WHERE s.q IS NOT NULL
      AND mm.arama @@ s.q
  ),
  puan AS (
    SELECT
      a.*,
      (SELECT count(*) FROM kelime k
         WHERE a.arama @@ to_tsquery('simple', k.kok || ':*')) AS eslesen,
      (SELECT count(*) FROM kelime k
         WHERE to_tsvector('simple', coalesce(a.baslik, '') || ' ' || coalesce(a.sayi_no, ''))
               @@ to_tsquery('simple', k.kok || ':*')) AS baslik_eslesen
    FROM aday a
  )
  SELECT
    p.id,
    p.baslik,
    p.tur,
    p.sayi_no,
    p.sayfa_no,
    LEFT(p.icerik, 1500) AS icerik,
    (p.eslesen + 0.5 * p.baslik_eslesen + p.rank)::REAL AS skor
  FROM puan p
  ORDER BY
    (p.eslesen + 0.5 * p.baslik_eslesen) DESC,
    p.yayim_tarihi DESC NULLS LAST,
    p.rank DESC,
    p.hiyerarsi ASC,
    p.sayfa_no ASC
  LIMIT GREATEST(1, LEAST(coalesce(p_limit, 5), 10));
$$;

REVOKE EXECUTE ON FUNCTION public.mevzuat_ara(text, integer) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.mevzuat_ara(text, integer) TO authenticated, service_role;

INSERT INTO public._migrations (id) VALUES ('086_mevzuat_ara_esnek')
ON CONFLICT DO NOTHING;
