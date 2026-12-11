"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useUser } from "@/hooks/useUser";

const menu = [
  { title: "Gösterge Paneli", href: "/dashboard" },
  // Gösterge Paneli'nin alt sayfası — aylık firma ziyaret takvimi ve
  // o ay ziyaret edilmemiş firmalar listesi.
  { title: "Firma Takvimi", href: "/dashboard/firma-takvimi", alt: true },
  { title: "Firmalar", href: "/firms" },
  // NOT: "Görevler" (/tasks) menüde yalnızca firma (company) rolü DIŞINDAKİ
  // kullanıcılara gösterilir — aşağıdaki visibleMenu filtresine bakınız.
  { title: "Görevler", href: "/tasks", hideForCompany: true },
  // NOT: "Belgeler" (/documents) ve "Belge Oluştur" (/belge-olustur)
  // menüden kaldırıldı — firma bağlamı olmadan kullanışlı değillerdi
  // (her ikisinde de önce firma seçmek gerekiyordu). Aynı işlevler firma
  // detay sayfasında "Belgeler" ve "Belge Oluştur" sekmeleri olarak
  // kullanılmaya devam ediyor. Sayfalar silinmedi; doğrudan URL ile hâlâ
  // erişilebilir.
  { title: "Araçlar", href: "/vehicles" },
  { title: "Sürücüler", href: "/drivers" },
  { title: "Personeller", href: "/employees" },
  { title: "Ziyaretler", href: "/visits" },
  { title: "Raporlar", href: "/reports" },
  { title: "ADR Bilgi Motoru", href: "/adr" },
  { title: "Ayarlar", href: "/settings" },
];

export default function Sidebar() {
  const pathname = usePathname();
  const { isSuperAdmin, profile } = useUser();
  const isAdmin = profile?.role === "admin";
  const isCompany = profile?.role === "company";
  const visibleMenu = menu.filter((item) => !(isCompany && item.hideForCompany));

  return (
    <aside className="w-60 md:w-52 border-r min-h-screen p-4 md:p-3 shrink-0">
      <div className="font-bold text-lg mb-6">TMGD Sistemi</div>

      <nav className="space-y-1">
        {visibleMenu.map((item) => {
          const active = pathname === item.href;
          const alt = "alt" in item && item.alt;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={
                "block rounded " +
                // Alt menü: girintili ve bir tık küçük — üst başlığa bağlı
                // olduğu görsel olarak belli olsun.
                (alt ? "ml-3 pl-3 pr-3 py-1.5 text-sm border-l " : "px-3 py-2 ") +
                (active ? "bg-black text-white" : "hover:bg-gray-100")
              }
            >
              {item.title}
            </Link>
          );
        })}

        {/* Harici Uygulamalar */}
        <div className="mt-4 pt-4 border-t border-gray-200">
          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2 px-3">
            Uygulamalar
          </p>
          {[
            { title: "Sefer Bildirim", href: "https://seferaktarimbosaltmakontroldestekli.streamlit.app", icon: "🚛" },
            { title: "Kimyasal Envanter", href: "https://kimyasal-envanter-xejzjdukscnznm6dgtmvp5.streamlit.app", icon: "🧪" },
            { title: "MSDS Özetleyici", href: "https://msds-ozetleyici-pro.streamlit.app", icon: "📄" },
            { title: "Karışık Yükleme", href: "/adr?tab=karisik", icon: "⚠" },
            { title: "Emniyet Planı Kapsam Taraması", href: "/adr?tab=emniyet", icon: "🛡" },
          ]
            // Firma (company) kullanıcısı harici Streamlit uygulamalarını
            // görmez — bunlar TMGD'nin kendi çalışma araçları. Yalnızca
            // uygulama içi "Karışık Yükleme" kontrolü görünür kalır.
            .filter((app) => !isCompany || !app.href.startsWith("http"))
            .map((app) =>
              app.href.startsWith("http") ? (
                <a
                  key={app.href}
                  href={app.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-100"
                >
                  <span>{app.icon}</span>
                  <span>{app.title}</span>
                  <span className="ml-auto text-gray-300 text-xs">↗</span>
                </a>
              ) : (
                // Uygulama içi bağlantı: Next Link (istemci tarafı geçiş). Düz <a>
                // TAM SAYFA YENİLEMESİ yapıyordu — Canlı Konuşma (WebSocket,
                // mikrofon, ses) ve asistan durumu sıfırlanıyordu.
                <Link
                  key={app.href}
                  href={app.href}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-600 hover:bg-gray-100"
                >
                  <span>{app.icon}</span>
                  <span>{app.title}</span>
                </Link>
              )
            )}
        </div>

        {/* Mevzuat — kanun/yönetmelik/genelge kütüphanesi.
            Herkes görüntüler; yükleme yetkisi sayfa içinde admin ve
            super_admin ile sınırlı. */}
        <div className="mt-4 pt-4 border-t border-gray-200">
          <Link
            href="/mevzuat"
            className={
              "flex items-center gap-2 px-3 py-2 rounded-lg text-sm " +
              (pathname === "/mevzuat"
                ? "bg-black text-white"
                : "text-gray-600 hover:bg-gray-100")
            }
          >
            <span>📚</span>
            <span>Mevzuat</span>
          </Link>
        </div>

        {/* Süper admin veya yönetici görür */}
        {(isSuperAdmin || isAdmin) && (
          <Link
            href="/admin"
            className={
              "block px-3 py-2 rounded mt-4 border-t pt-4 " +
              (pathname === "/admin"
                ? "bg-black text-white"
                : "hover:bg-gray-100")
            }
          >
            ⚙️ Yönetim
          </Link>
        )}

        {/* Teklif Mektubu — yalnızca süper admin ve yönetici (sayfa da aynı
            kontrolü yapar; veri tarafı RLS + is_admin(), migration 084). */}
        {(isSuperAdmin || isAdmin) && (
          <Link
            href="/teklif-mektubu"
            className={
              "block px-3 py-2 rounded " +
              (pathname === "/teklif-mektubu" ? "bg-black text-white" : "hover:bg-gray-100")
            }
          >
            📝 Teklif Mektubu
          </Link>
        )}

        {/* Yalnızca süper admin görür (audit log / workflow motoru) */}
        {isSuperAdmin && (
          <>
            <Link
              href="/audit-log"
              className={
                "block px-3 py-2 rounded " +
                (pathname === "/audit-log"
                  ? "bg-black text-white"
                  : "hover:bg-gray-100")
              }
            >
              🔒 Denetim İzi
            </Link>
            <Link
              href="/workflow-rules"
              className={
                "block px-3 py-2 rounded " +
                (pathname === "/workflow-rules"
                  ? "bg-black text-white"
                  : "hover:bg-gray-100")
              }
            >
              ⚙️ Workflow Kuralları
            </Link>
            <Link
              href="/ai-engine-keys"
              className={
                "block px-3 py-2 rounded " +
                (pathname === "/ai-engine-keys"
                  ? "bg-black text-white"
                  : "hover:bg-gray-100")
              }
            >
              🤖 AI Motor Anahtarları
            </Link>
          </>
        )}
      </nav>
    </aside>
  );
}
