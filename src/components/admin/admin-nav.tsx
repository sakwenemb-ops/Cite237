import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

const TABS = [
  { href: "/admin", key: "overview" },
  { href: "/admin/annonces", key: "listings" },
  { href: "/admin/verifications", key: "verifications" },
  { href: "/admin/utilisateurs", key: "users" },
  { href: "/admin/paiements", key: "payments" },
  { href: "/admin/identite", key: "kyc" },
  { href: "/admin/reglages", key: "settings" },
] as const;

export async function AdminNav({ current }: { current: (typeof TABS)[number]["href"] }) {
  const t = await getTranslations("Admin");
  return (
    <nav aria-label={t("navLabel")} className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex gap-1 border-b border-line">
        {TABS.map((tab) => (
          <li key={tab.href} className="shrink-0">
            <Link
              href={tab.href}
              aria-current={current === tab.href ? "page" : undefined}
              className={`inline-block border-b-4 px-3 pb-2 pt-1 text-sm font-bold ${
                current === tab.href ? "border-taxi-400 text-ink" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {t(`tabs.${tab.key}`)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
