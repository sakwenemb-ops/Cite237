import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { ListingCard } from "@/components/listing/listing-card";
import { buttonClasses } from "@/components/ui/button";
import { Container } from "@/components/ui/primitives";
import { getPathname, Link, redirect } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { toggleFavoriteAction } from "@/server/actions/favorites";
import { getSessionUser } from "@/server/dal/session";
import { myFavorites } from "@/server/services/favorites";

export const metadata: Metadata = { robots: { index: false } };

export default async function FavoritesPage({ params }: PageProps<"/[locale]/favoris">) {
  const locale = (await params).locale === "en" ? "en" : "fr";
  const t = await getTranslations({ locale, namespace: "Favorites" });
  return (
    <Container className="py-8 sm:py-12">
      <h1 className="font-sign text-[2.2rem] text-ink sm:text-[2.8rem]">{t("title")}</h1>
      <Suspense fallback={<div className="mt-6 h-64 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <List locale={locale} />
      </Suspense>
    </Container>
  );
}

async function List({ locale }: { locale: "fr" | "en" }) {
  await connection();
  const user = await getSessionUser();
  const here = getPathname({ href: "/favoris", locale });
  if (!user) return redirect({ href: { pathname: "/connexion", query: { next: here } }, locale });
  const [t, items] = await Promise.all([getTranslations("Favorites"), myFavorites(user.id)]);

  if (items.length === 0) {
    return (
      <div className="mt-6 space-y-4 rounded-[var(--radius-card)] bg-mist p-6">
        <p className="text-muted">{t("empty")}</p>
        <Link href="/recherche" className={buttonClasses({ variant: "gold" })}>{t("browse")}</Link>
      </div>
    );
  }

  return (
    <>
      <p className="mt-2 font-semibold text-muted">{t("count", { count: items.length })}</p>
      <ul className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((l) => (
          <li key={l.id} className="flex min-w-0 flex-col gap-2">
            {l.available ? (
              <ListingCard listing={l} locale={locale} />
            ) : (
              <div className="flex h-full flex-col gap-1 rounded-[var(--radius-card)] bg-mist p-5 ring-1 ring-line">
                <span className="w-fit rounded-full bg-white px-3 py-1 text-xs font-bold text-muted">{t("unavailable")}</span>
                <p className="mt-2 font-bold text-ink/70 line-through decoration-1">{l.title}</p>
                <p className="text-sm text-muted">{formatXAF(l.rentMonthly, locale)} · {l.neighbourhood}</p>
                <p className="text-sm text-muted">{t("unavailableHint")}</p>
              </div>
            )}
            <form action={toggleFavoriteAction}>
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="listingId" value={l.id} />
              <input type="hidden" name="returnTo" value={here} />
              <button type="submit" className="text-sm font-bold text-muted underline underline-offset-4 hover:text-ink">
                {t("remove")}<span className="sr-only"> : {l.title}</span>
              </button>
            </form>
          </li>
        ))}
      </ul>
    </>
  );
}
