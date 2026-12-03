import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { ListingCard } from "@/components/listing/listing-card";
import { FiltersForm } from "@/components/search/filters-form";
import { Container, SkeletonCards } from "@/components/ui/primitives";
import { getPathname, Link } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { activeFilterCount, PAGE_SIZE, pageCount, parseSearchParams, SORTS, toSearchQuery, type SearchFilters } from "@/server/domain/search";
import { countListings, searchListings } from "@/server/services/listings";
import { neighbourhoodsWithCounts } from "@/server/services/places";

type Props = PageProps<"/[locale]/recherche">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = (await params).locale === "en" ? "en" : "fr";
  const t = await getTranslations({ locale, namespace: "Search" });
  return { title: t("metaTitle"), description: t("metaDescription") };
}

export default async function SearchPage({ params, searchParams }: Props) {
  const locale = (await params).locale === "en" ? "en" : "fr";
  const t = await getTranslations({ locale, namespace: "Search" });
  return (
    <Container className="py-8 sm:py-10">
      <h1 className="font-sign text-[2.1rem] text-ink sm:text-[2.8rem]">{t("title")}</h1>
      <Suspense fallback={<div className="mt-6"><SkeletonCards label={t("loading")} /></div>}>
        <Results locale={locale} searchParams={searchParams} />
      </Suspense>
    </Container>
  );
}

async function Results({ locale, searchParams }: { locale: "fr" | "en"; searchParams: Props["searchParams"] }) {
  await connection();
  const [t, tl, raw, hoods] = await Promise.all([getTranslations("Search"), getTranslations("Listing"), searchParams, neighbourhoodsWithCounts("yaounde")]);
  const filters = parseSearchParams(raw);
  const hood = filters.neighbourhood ? hoods.find((h) => h.slug === filters.neighbourhood) : undefined;
  const query = {
    neighbourhoodId: hood?.id,
    types: filters.types,
    minRent: filters.minRent,
    maxRent: filters.maxRent,
    minBedrooms: filters.minBedrooms,
    verifiedOnly: filters.verifiedOnly,
    maxAdvance: filters.maxAdvance,
    waterOk: filters.waterOk,
    ownMeter: filters.ownMeter,
    paved: filters.paved,
    sort: filters.sort,
  };
  // An unknown neighbourhood in an old link: show nothing rather than all of Yaoundé.
  const unknownHood = Boolean(filters.neighbourhood && !hood);
  const [total, listings] = unknownHood
    ? [0, []]
    : await Promise.all([countListings(query), searchListings({ ...query, limit: PAGE_SIZE, offset: (filters.page - 1) * PAGE_SIZE })]);
  const pages = pageCount(total);
  const active = activeFilterCount(filters);
  const href = (f: Partial<SearchFilters>) => ({ pathname: "/recherche" as const, query: toSearchQuery({ ...filters, page: 1, ...f }) });

  const chips: { label: string; remove: Partial<SearchFilters> }[] = [];
  if (hood) chips.push({ label: hood.name, remove: { neighbourhood: undefined } });
  for (const ty of filters.types) chips.push({ label: tl(`types.${ty}`), remove: { types: filters.types.filter((x) => x !== ty) } });
  if (filters.minRent) chips.push({ label: t("fromRent", { amount: formatXAF(filters.minRent, locale) }), remove: { minRent: undefined } });
  if (filters.maxRent) chips.push({ label: t("upToRent", { amount: formatXAF(filters.maxRent, locale) }), remove: { maxRent: undefined } });
  if (filters.minBedrooms) chips.push({ label: t("bedroomsMin", { count: filters.minBedrooms }), remove: { minBedrooms: undefined } });
  if (filters.verifiedOnly) chips.push({ label: tl("verified"), remove: { verifiedOnly: false } });
  if (filters.maxAdvance) chips.push({ label: t("chipAdvance", { count: filters.maxAdvance }), remove: { maxAdvance: undefined } });
  if (filters.waterOk) chips.push({ label: t("waterOk"), remove: { waterOk: false } });
  if (filters.ownMeter) chips.push({ label: t("ownMeter"), remove: { ownMeter: false } });
  if (filters.paved) chips.push({ label: t("paved"), remove: { paved: false } });

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[300px_1fr] lg:items-start lg:gap-10">
      <aside className="lg:sticky lg:top-24">
        <FiltersForm action={getPathname({ href: "/recherche", locale })} filters={filters} hoods={hoods} activeCount={active} locale={locale} />
      </aside>

      <section aria-labelledby="results" className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="results" role="status" className="text-lg font-bold text-ink">{t("resultCount", { count: total })}</h2>
          <nav aria-label={t("sortBy")} className="flex flex-wrap items-center gap-1 text-sm">
            <span className="mr-1 text-muted">{t("sortBy")}</span>
            {SORTS.map((s) => (
              <Link
                key={s}
                href={href({ sort: s })}
                aria-current={filters.sort === s ? "true" : undefined}
                className={`rounded-full px-3 py-1.5 font-bold ${filters.sort === s ? "bg-ink text-white" : "text-forest-700 hover:bg-mist"}`}
              >
                {t(`sort.${s}`)}
              </Link>
            ))}
          </nav>
        </div>

        {chips.length > 0 && (
          <ul aria-label={t("activeFilters")} className="flex flex-wrap gap-2">
            {chips.map((c) => (
              <li key={c.label}>
                <Link href={href(c.remove)} className="inline-flex h-9 items-center gap-2 rounded-full bg-taxi-100 px-3 text-sm font-bold text-ink hover:bg-taxi-400">
                  {c.label}
                  <span aria-hidden>×</span>
                  <span className="sr-only">{t("remove")}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        {listings.length === 0 ? (
          <div className="space-y-3 rounded-[var(--radius-card)] bg-mist p-6">
            <p className="font-bold text-ink">{t("emptyTitle")}</p>
            <p className="text-muted">{filters.page > 1 && total > 0 ? t("pastLastPage") : t("emptyHint")}</p>
            {active > 0 && <Link href="/recherche" className="inline-block font-bold text-forest-700 underline underline-offset-4">{t("clearAll")}</Link>}
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {listings.map((l) => (
              <li key={l.id}>
                <ListingCard listing={l} locale={locale} />
              </li>
            ))}
          </ul>
        )}

        {pages > 1 && (
          <nav aria-label={t("pagination")} className="flex items-center justify-between gap-3 pt-2">
            {filters.page > 1 ? (
              <Link href={{ ...href({}), query: toSearchQuery({ ...filters, page: filters.page - 1 }) }} rel="prev" className="font-bold text-forest-700 underline underline-offset-4">← {t("prev")}</Link>
            ) : <span />}
            <span className="text-sm text-muted">{t("pageOf", { page: Math.min(filters.page, pages), pages })}</span>
            {filters.page < pages ? (
              <Link href={{ ...href({}), query: toSearchQuery({ ...filters, page: filters.page + 1 }) }} rel="next" className="font-bold text-forest-700 underline underline-offset-4">{t("next")} →</Link>
            ) : <span />}
          </nav>
        )}
      </section>
    </div>
  );
}
