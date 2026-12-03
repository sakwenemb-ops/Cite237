import { useTranslations } from "next-intl";
import { buttonClasses } from "@/components/ui/button";
import { Container } from "@/components/ui/primitives";
import { Link } from "@/i18n/navigation";
import { Suspense } from "react";
import { AccountButton } from "./account-button";
import { LanguageSwitcher } from "./language-switcher";

/** Mark: a taxi-yellow sign with a house outline. Wordmark set in the signage face. */
export function Logo({ inverted = false }: { inverted?: boolean }) {
  return (
    <span className={`flex items-center gap-2 ${inverted ? "text-white" : "text-forest-700"}`}>
      <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
        <rect width="32" height="32" rx="9" fill="#ffc629" />
        <path d="M8 15.5 16 9l8 6.5V24H8z" fill="none" stroke="#13211c" strokeWidth="2.6" strokeLinejoin="round" />
        <rect x="14" y="18" width="4" height="6" rx="1" fill="#13211c" />
      </svg>
      <span className="font-sign text-[1.35rem] leading-none">
        cite<span className={inverted ? "text-taxi-400" : "text-forest-500"}>237</span>
      </span>
    </span>
  );
}

export function SiteHeader() {
  const t = useTranslations("Nav");
  return (
    <header className="sticky top-0 z-30 border-b border-forest-900/10 bg-white/90 backdrop-blur-md">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded focus:bg-white focus:p-2">
        {t("skip")}
      </a>
      <Container className="flex h-16 items-center justify-between gap-3">
        <Link href="/" aria-label="Cite237" className="shrink-0">
          <Logo />
        </Link>
        <nav className="flex min-w-0 items-center gap-1.5 sm:gap-3">
          <Link href="/recherche" className="hidden rounded-lg px-2.5 py-2 text-sm font-semibold text-muted hover:text-ink sm:block">
            {t("search")}
          </Link>
          <Link href="/tarifs" className="hidden rounded-lg px-2.5 py-2 text-sm font-semibold text-muted hover:text-ink sm:block">
            {t("pricing")}
          </Link>
          {/* Reads the current URL, so it streams in; the fallback has the same size. */}
          <Suspense fallback={<span aria-hidden className="h-10 w-[5.25rem] rounded-full bg-mist" />}>
            <LanguageSwitcher />
          </Suspense>
          <span className="hidden md:block">
            <Link href="/mes-annonces/nouvelle" className={buttonClasses({ variant: "gold" })}>
              {t("publish")}
            </Link>
          </span>
          <Suspense fallback={<span aria-hidden className="size-10 animate-pulse rounded-full bg-mist" />}>
            <AccountButton />
          </Suspense>
        </nav>
      </Container>
    </header>
  );
}
