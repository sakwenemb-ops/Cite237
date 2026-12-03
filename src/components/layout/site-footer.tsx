import { useTranslations } from "next-intl";
import { Container } from "@/components/ui/primitives";
import { Link } from "@/i18n/navigation";
import { Logo } from "./site-header";

export function SiteFooter() {
  const t = useTranslations("Footer");
  const nav = useTranslations("Nav");
  return (
    <footer className="mt-20 bg-forest-900 text-forest-100">
      <Container className="grid gap-6 py-10 text-sm sm:grid-cols-[1fr_auto] sm:items-end">
        <div className="space-y-3">
          <Logo inverted />
          <p className="max-w-xs text-forest-300">{t("tagline")}</p>
        </div>
        <nav className="flex flex-wrap gap-x-5 gap-y-2 font-semibold">
          <Link href="/" className="hover:text-white">{nav("home")}</Link>
          <Link href="/tarifs" className="hover:text-white">{nav("pricing")}</Link>
          <Link href="/conditions" className="hover:text-white">{t("terms")}</Link>
          <Link href="/confidentialite" className="hover:text-white">{t("privacy")}</Link>
        </nav>
        <p className="text-forest-300 sm:col-span-2">© 2026 Cite237. {t("rights")}</p>
      </Container>
    </footer>
  );
}
