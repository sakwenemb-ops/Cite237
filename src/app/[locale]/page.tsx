import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { locale as rootLocale } from "next/root-params";
import { Suspense } from "react";
import { ListingCard } from "@/components/listing/listing-card";
import { buttonClasses } from "@/components/ui/button";
import { Container, SkeletonCards } from "@/components/ui/primitives";
import { Link } from "@/i18n/navigation";
import { featuredListings, searchListings } from "@/server/services/listings";
import { neighbourhoodsWithCounts } from "@/server/services/places";

type Locale = "fr" | "en";
type SP = PageProps<"/[locale]">["searchParams"];

export default function HomePage({ searchParams }: PageProps<"/[locale]">) {
  const t = useTranslations("Home");
  return (
    <>
      <section className="relative overflow-hidden bg-forest-700 text-white">
        {/* Hills on the horizon: Yaoundé, "la ville aux sept collines" */}
        <svg aria-hidden viewBox="0 0 1440 160" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-24 w-full text-forest-900/45 sm:h-32">
          <path fill="currentColor" d="M0 160V96c80-30 150-58 240-40s160 52 260 30 170-78 280-70 170 58 270 52 170-60 250-52 100 30 140 40v104Z" />
        </svg>
        <Container className="relative pb-14 pt-10 sm:pb-20 sm:pt-16">
          <h1 className="hero-sign font-sign text-balance max-w-[14ch] text-[2.6rem] sm:text-[4.25rem] lg:max-w-[20ch] lg:text-[5rem]">{t("heroTitle")}</h1>
          <p className="mt-4 max-w-[46ch] text-lg text-forest-100 sm:text-xl">{t("heroSubtitle")}</p>
          <Suspense fallback={<ChipsSkeleton label={t("pickNeighbourhood")} />}>
            <Suspense fallback={null}>
              <DeletedNotice searchParams={searchParams} />
            </Suspense>
            <NeighbourhoodChips searchParams={searchParams} />
          </Suspense>
        </Container>
      </section>

      <Container className="space-y-16 pt-10">
        <Suspense fallback={<SkeletonCards label={t("loading")} />}>
          <Featured />
        </Suspense>
        <Suspense fallback={<SkeletonCards label={t("loading")} />}>
          <Latest searchParams={searchParams} />
        </Suspense>
        <HowItWorks />
        <OwnerCta />
      </Container>
    </>
  );
}

/* ───────── Hero: tap a neighbourhood instead of typing ───────── */

function ChipsSkeleton({ label }: { label: string }) {
  return (
    <div className="mt-8" role="status" aria-label={label}>
      <p className="mb-3 text-sm font-semibold text-forest-100">{label}</p>
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: 8 }, (_, i) => (
          <span key={i} className="h-11 w-28 animate-pulse rounded-full bg-white/10" />
        ))}
      </div>
    </div>
  );
}

async function NeighbourhoodChips({ searchParams }: { searchParams: SP }) {
  await connection();
  const [t, hoods, sp] = await Promise.all([getTranslations("Home"), neighbourhoodsWithCounts("yaounde"), searchParams]);
  const selected = typeof sp.quartier === "string" ? sp.quartier : null;
  return (
    <nav aria-label={t("pickNeighbourhood")} className="mt-8">
      <p className="mb-3 text-sm font-semibold text-forest-100">{t("pickNeighbourhood")}</p>
      <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        <li className="shrink-0">
          <Chip href="/" active={!selected} label={t("allNeighbourhoods")} />
        </li>
        {hoods.map((h) => (
          <li key={h.slug} className="shrink-0">
            <Chip
              href={{ pathname: "/", query: { quartier: h.slug } }}
              active={selected === h.slug}
              label={h.name}
              meta={t("listingsCount", { count: h.count })}
              dim={h.count === 0}
            />
          </li>
        ))}
      </ul>
      <Link
        href={{ pathname: "/recherche", query: selected ? { quartier: selected } : {} }}
        className="mt-4 inline-flex items-center gap-2 font-bold text-taxi-400 underline-offset-4 hover:underline"
      >
        {t("moreFilters")} →
      </Link>
    </nav>
  );
}

function Chip({
  href,
  label,
  meta,
  active,
  dim,
}: {
  href: "/" | { pathname: "/"; query: Record<string, string> };
  label: string;
  meta?: string;
  active: boolean;
  dim?: boolean;
}) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={`inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-bold transition-colors ${
        active
          ? "bg-taxi-400 text-ink"
          : dim
            ? "bg-white/5 text-forest-100/70 ring-1 ring-inset ring-white/15 hover:bg-white/10"
            : "bg-white/10 text-white ring-1 ring-inset ring-white/25 hover:bg-white/20"
      }`}
    >
      {label}
      {meta && <span className={`text-xs font-semibold ${active ? "text-ink/70" : "text-forest-100/80"}`}>{meta}</span>}
    </Link>
  );
}

/* ───────── Listings ───────── */

async function Featured() {
  await connection();
  const [t, locale, listings] = await Promise.all([getTranslations("Home"), rootLocale(), featuredListings({ limit: 8 })]);
  if (listings.length === 0) return null;
  return (
    <section aria-labelledby="featured" className="space-y-5">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h2 id="featured" className="font-sign text-[1.75rem] text-ink sm:text-[2.1rem]">{t("featuredTitle")}</h2>
          <p className="mt-1 text-sm text-muted">{t("featuredHint")}</p>
        </div>
        <div aria-hidden className="taxi-stripe hidden h-3 w-24 rounded-full sm:block" />
      </header>
      <ul className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4">
        {listings.map((l) => (
          <li key={l.id} className="w-[78%] shrink-0 snap-start sm:w-auto">
            <ListingCard listing={l} locale={locale as Locale} />
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Latest({ searchParams }: { searchParams: SP }) {
  await connection();
  const [t, locale, sp, hoods] = await Promise.all([getTranslations("Home"), rootLocale(), searchParams, neighbourhoodsWithCounts("yaounde")]);
  const hood = typeof sp.quartier === "string" ? hoods.find((h) => h.slug === sp.quartier) : undefined;
  // In a neighbourhood: featured listings pinned first. On the home page: featured ones already have their own rail.
  const listings = hood
    ? await searchListings({ neighbourhoodId: hood.id, limit: 24 })
    : (await searchListings({ limit: 24 })).filter((l) => !l.featured);
  const title = hood ? t("resultsIn", { name: hood.name }) : t("latestTitle");

  return (
    <section aria-labelledby="latest" className="space-y-5">
      <header className="flex items-end justify-between gap-4">
        <h2 id="latest" className="font-sign text-[1.75rem] text-ink sm:text-[2.1rem]">{title}</h2>
        <Link
          href={{ pathname: "/recherche", query: hood ? { quartier: hood.slug } : {} }}
          className="text-sm font-bold text-forest-500 underline-offset-4 hover:underline"
        >
          {t("seeAll")}
        </Link>
      </header>
      {listings.length === 0 ? (
        <p className="rounded-[var(--radius-card)] bg-mist p-6 text-muted">{t("emptyListings")}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {listings.map((l) => (
            <li key={l.id}>
              <ListingCard listing={l} locale={locale as Locale} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ───────── Explainers ───────── */

function HowItWorks() {
  const t = useTranslations("Home");
  // A real sequence, so numbers carry meaning here.
  const steps = [
    { title: t("how1Title"), text: t("how1Text") },
    { title: t("how2Title"), text: t("how2Text") },
    { title: t("how3Title"), text: t("how3Text") },
  ];
  return (
    <section aria-labelledby="how" className="rounded-[var(--radius-panel)] bg-mist p-6 sm:p-10">
      <h2 id="how" className="font-sign text-[1.75rem] text-ink sm:text-[2.1rem]">{t("howTitle")}</h2>
      <ol className="mt-6 grid gap-6 sm:grid-cols-3 sm:gap-8">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-4 sm:block">
            <span aria-hidden className="font-sign shrink-0 text-[3rem] text-forest-500 sm:text-[3.5rem]">{i + 1}</span>
            <div className="sm:mt-2">
              <h3 className="text-lg font-bold text-ink">{s.title}</h3>
              <p className="mt-1 text-muted">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function OwnerCta() {
  const t = useTranslations("Home");
  return (
    <section className="relative overflow-hidden rounded-[var(--radius-panel)] bg-taxi-400 p-6 text-ink sm:p-10">
      <div aria-hidden className="taxi-stripe absolute inset-x-0 top-0 h-3" />
      <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-sign text-[1.9rem] sm:text-[2.4rem]">{t("ownerTitle")}</h2>
          <p className="mt-2 max-w-[40ch] text-lg font-medium text-ink/80">{t("ownerText")}</p>
        </div>
        <Link href="/mes-annonces/nouvelle" className={buttonClasses({ variant: "primary", size: "lg" })}>
          {t("ownerCta")}
        </Link>
      </div>
    </section>
  );
}

/** Shown once after someone deletes their account. */
async function DeletedNotice({ searchParams }: { searchParams: SP }) {
  if ((await searchParams).compte !== "supprime") return null;
  const t = await getTranslations("DeleteAccount");
  return <p role="status" className="mb-4 rounded-[var(--radius-control)] bg-white/10 px-4 py-3 font-semibold text-white">{t("done")}</p>;
}
