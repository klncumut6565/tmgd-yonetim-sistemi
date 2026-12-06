# Oturum Özeti — Güvenlik Denetimi 2 — 06.12.2026

## Denetim sonucu (canlı veritabanı + repo)
- KRİTİK bulgu yok.
- 19.11 denetiminde düzeltilenler doğrulandı: profil yetki tetikleyicisi, `/api/depo` firma klasörü kontrolü (yaz + sil), firm-files yükleme politikası (081), user_firms yalnız admin.
- Gizli anahtar repoda yok; `.env*` git dışında. Tüm public tablolarda RLS açık (politikasız 37 tablo tamamen kapalı). View'lar `security_invoker`. Bucket'lar private. 13 API ucunun hepsi oturum/token kontrolü yapıyor. Yeni kayıt `tmgd` + `pending` başlıyor.

## Yeni bulgular ve çözüm
- YÜKSEK — Pasif/onayı kaldırılmış kullanıcı RLS'te yetkisini koruyordu (`is_admin`, `is_assigned`, `yazabilir` aktiflik bakmıyordu). → 082.
- ORTA — `mevzuat_ara` giriş yapmamış kullanıcıya açıktı. → 082 (anon'a kapatıldı).
- Süper admin bilerek muaf tutuldu (kullanıcı isteği: yönetici/süper admin yetkisi kısıtlanmasın; kilitlenme riski yok).

## Çalıştırılacak migration
- [ ] `database/migrations/082_pasif_kullanici_erisimi.sql` — Supabase SQL Editor'de ELLE çalıştırılacak.
  - Etki analizi (06.12): tüm profiller onaylı + aktif; etkilenecek kullanıcı–firma ataması 0.

## Canlıda doğrulanacaklar (082 sonrası)
- [ ] Süper admin ve admin ile giriş, firmalar listesi, Yönetim sayfası.
- [ ] TMGD hesabıyla atandığı firmayı görme, dosya yükleme/açma.
- [ ] ADR asistanı / sesli asistan mevzuat araması çalışıyor.

## Açık işler (önceki özetten)
- [ ] Supabase → Authentication → Leaked password protection (panelden).
- [ ] Düşük: imzalı indirme bağlantısı üst sınırı 7 gün → kısaltılabilir.
- [ ] Sanal market ayrı denetlenecek (Supabase bağlantısı eski hesapta, proje yeni organizasyonda).
