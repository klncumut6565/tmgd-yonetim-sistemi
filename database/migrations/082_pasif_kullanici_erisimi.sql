-- 082_pasif_kullanici_erisimi.sql
-- 06.12.2026 güvenlik denetimi. 081'den SONRA çalıştırılır.
--
-- SORUN: Bir kullanıcı "pasif" yapıldığında (is_active = false) veya onayı
-- kaldırıldığında bu yalnız arayüzde engelleniyordu. RLS'in kullandığı yardımcı
-- fonksiyonlar aktiflik/onaya bakmadığından, oturumu açık kalan pasif kullanıcı
-- atandığı firmaların verisine doğrudan (API ile) erişmeye devam edebiliyordu.
--
-- ÇÖZÜM:
--  1) is_admin()    : admin rolü için onaylı + aktif şartı.
--                     SÜPER ADMİN HER ZAMAN TAM YETKİLİ KALIR (kilitlenme riski yok).
--  2) yazabilir()   : aktiflik şartı eklendi (onay şartı zaten vardı). Süper admin hariç.
--  3) is_assigned() : firmaya atanmış kullanıcı onaylı + aktif olmalı.
--  4) mevzuat_ara() : giriş yapmamış (anon) kullanıcıya kapatıldı. Giriş yapmış
--                     kullanıcı ve sunucu (service_role) için değişiklik yok.
--
-- ETKİ: Bugün (06.12.2026) tüm profiller onaylı + aktif → hiçbir mevcut kullanıcının
-- erişimi DEĞİŞMEZ. is_super_admin() ve firma_kullanicisi() DEĞİŞMEDİ.
-- HİÇBİR VERİ VE DOSYA SİLİNMEZ.

-- 1) is_admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND (
        role = 'super_admin'
        OR (role = 'admin' AND approval_status = 'approved' AND is_active = true)
      )
  );
$$;

-- 2) yazabilir
CREATE OR REPLACE FUNCTION public.yazabilir()
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND (
        role = 'super_admin'
        OR (
          role IN ('admin', 'tmgd', 'assistant')
          AND approval_status = 'approved'
          AND is_active = true
        )
      )
  );
$$;

-- 3) is_assigned
CREATE OR REPLACE FUNCTION public.is_assigned(p_firm_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_firms uf
    JOIN public.profiles p ON p.id = uf.user_id
    WHERE uf.firm_id = p_firm_id
      AND uf.user_id = auth.uid()
      AND (
        p.role = 'super_admin'
        OR (p.approval_status = 'approved' AND p.is_active = true)
      )
  );
$$;

-- 4) mevzuat_ara: anon'a kapat
REVOKE EXECUTE ON FUNCTION public.mevzuat_ara(text, integer) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.mevzuat_ara(text, integer) TO authenticated, service_role;

INSERT INTO public._migrations (id) VALUES ('082_pasif_kullanici_erisimi');
