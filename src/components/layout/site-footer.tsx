import { useTranslations } from "next-intl";
import { Container } from "@/components/ui/primitives";
import { Link } from "@/i18n/navigation";
import { Logo } from "./site-header";

export function SiteFooter() {
  const t = useTranslations("Footer");
  const nav = useTranslations("Nav");
  return (
    <footer className="mt-16 border-t border-line bg-surface">
      <Container className="flex flex-col gap-4 py-8 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <Logo />
          <p>{t("tagline")}</p>
        </div>
        <nav className="flex gap-4">
          <Link href="/" className="hover:text-ink">{nav("home")}</Link>
          <Link href="/tarifs" className="hover:text-ink">{nav("pricing")}</Link>
        </nav>
        <p>© 2026 Cite237. {t("rights")}</p>
      </Container>
    </footer>
  );
}
