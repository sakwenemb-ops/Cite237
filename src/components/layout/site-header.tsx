import { useTranslations } from "next-intl";
import { buttonClasses } from "@/components/ui/button";
import { Container } from "@/components/ui/primitives";
import { Link } from "@/i18n/navigation";
import { LanguageSwitcher } from "./language-switcher";

export function Logo() {
  return (
    <span className="flex items-center gap-1.5 text-lg font-extrabold tracking-tight text-brand-700">
      <span aria-hidden className="grid size-8 place-items-center rounded-lg bg-brand-600 text-sm text-white">
        C
      </span>
      Cite<span className="text-gold-700">237</span>
    </span>
  );
}

export function SiteHeader() {
  const t = useTranslations("Nav");
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded focus:bg-white focus:p-2">
        {t("skip")}
      </a>
      <Container className="flex h-16 items-center justify-between gap-3">
        <Link href="/" aria-label="Cite237 — accueil">
          <Logo />
        </Link>
        <nav className="flex items-center gap-2">
          <Link href="/tarifs" className="hidden rounded-lg px-3 py-2 text-sm font-semibold text-muted hover:text-ink sm:block">
            {t("pricing")}
          </Link>
          <LanguageSwitcher />
          <span className="hidden sm:block">
            <Link href="/tarifs" className={buttonClasses({ variant: "primary" })}>
              {t("publish")}
            </Link>
          </span>
        </nav>
      </Container>
    </header>
  );
}
