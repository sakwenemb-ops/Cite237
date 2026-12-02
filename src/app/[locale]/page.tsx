import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { locale as rootLocale } from "next/root-params";
import { Suspense } from "react";
import { ListingCard } from "@/components/listing/listing-card";
import { buttonClasses } from "@/components/ui/button";
import { EyeIcon, KeyIcon, PhoneIcon, SearchIcon } from "@/components/ui/icons";
import { Container, SectionTitle, SkeletonCards } from "@/components/ui/primitives";
import { Link } from "@/i18n/navigation";
import { featuredListings, searchListings } from "@/server/services/listings";
import { listNeighbourhoods } from "@/server/services/places";

type Locale = "fr" | "en";

export default function HomePage({ searchParams }: PageProps<"/[locale]">) {
  const t = useTranslations("Home");
  return (
    <>
      {/* Static shell: renders instantly, even on slow 3G */}
      <section className="bg-gradient-to-b from-brand-50 to-white">
        <Container className="py-10 sm:py-16">
          <h1 className="max-w-2xl text-3xl font-extrabold leading-tight tracking-tight text-ink sm:text-5xl">{t("heroTitle")}</h1>
          <p className="mt-3 max-w-xl text-lg text-muted">{t("heroSubtitle")}</p>
          <Suspense fallback={<div className="mt-6 h-12 max-w-xl animate-pulse rounded-xl bg-white" />}>
            <SearchForm searchParams={searchParams} />
          </Suspense>
        </Container>
      </section>

      <Container className="space-y-12 py-10">
        <Suspense fallback={<SkeletonCards label={t("loading")} />}>
          <Featured />
        </Suspense>

        <section aria-labelledby="latest" className="space-y-4">
          <SectionTitle id="latest">{t("latestTitle")}</SectionTitle>
          <Suspense fallback={<SkeletonCards label={t("loading")} />}>
            <Latest searchParams={searchParams} />
          </Suspense>
        </section>

        <HowItWorks />
        <OwnerCta />
      </Container>
    </>
  );
}

async function SearchForm({ searchParams }: { searchParams: PageProps<"/[locale]">["searchParams"] }) {
  await connection();
  const [t, hoods, sp] = await Promise.all([getTranslations("Home"), listNeighbourhoods("yaounde"), searchParams]);
  const selected = typeof sp.quartier === "string" ? sp.quartier : "";
  return (
    <form method="get" role="search" className="mt-6 flex max-w-xl flex-col gap-2 sm:flex-row">
      <label className="sr-only" htmlFor="quartier">{t("searchLabel")}</label>
      <select
        id="quartier"
        name="quartier"
        defaultValue={selected}
        className="h-12 flex-1 rounded-xl border border-line bg-white px-3 text-base text-ink"
      >
        <option value="">{t("searchPlaceholder")}</option>
        {hoods.map((h) => (
          <option key={h.id} value={h.slug}>{h.name}</option>
        ))}
      </select>
      <button type="submit" className={buttonClasses({ size: "lg" })}>
        <SearchIcon /> {t("searchButton")}
      </button>
    </form>
  );
}

async function Featured() {
  await connection();
  const [t, locale, listings] = await Promise.all([getTranslations("Home"), rootLocale(), featuredListings({ limit: 8 })]);
  if (listings.length === 0) return null;
  return (
    <section aria-labelledby="featured" className="space-y-4">
      <SectionTitle id="featured">{t("featuredTitle")}</SectionTitle>
      {/* Horizontal carousel on phones, grid on larger screens */}
      <ul className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-4">
        {listings.map((l) => (
          <li key={l.id} className="w-72 shrink-0 snap-start sm:w-auto">
            <ListingCard listing={l} locale={locale as Locale} />
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Latest({ searchParams }: { searchParams: PageProps<"/[locale]">["searchParams"] }) {
  await connection();
  const [t, locale, sp, hoods] = await Promise.all([getTranslations("Home"), rootLocale(), searchParams, listNeighbourhoods("yaounde")]);
  const hood = typeof sp.quartier === "string" ? hoods.find((h) => h.slug === sp.quartier) : undefined;
  const listings = await searchListings({ neighbourhoodId: hood?.id, limit: 12 });
  if (listings.length === 0) return <p className="rounded-xl bg-surface p-6 text-muted">{t("emptyListings")}</p>;
  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {listings.map((l) => (
        <li key={l.id}>
          <ListingCard listing={l} locale={locale as Locale} />
        </li>
      ))}
    </ul>
  );
}

function HowItWorks() {
  const t = useTranslations("Home");
  const steps = [
    { icon: <EyeIcon />, title: t("how1Title"), text: t("how1Text") },
    { icon: <PhoneIcon />, title: t("how2Title"), text: t("how2Text") },
    { icon: <KeyIcon />, title: t("how3Title"), text: t("how3Text") },
  ];
  return (
    <section aria-labelledby="how" className="space-y-4">
      <SectionTitle id="how">{t("howTitle")}</SectionTitle>
      <ol className="grid gap-4 sm:grid-cols-3">
        {steps.map((s, i) => (
          <li key={i} className="rounded-[var(--radius-card)] bg-surface p-5">
            <span className="text-brand-600">{s.icon}</span>
            <h3 className="mt-2 font-bold text-ink">{s.title}</h3>
            <p className="mt-1 text-sm text-muted">{s.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

function OwnerCta() {
  const t = useTranslations("Home");
  return (
    <section className="flex flex-col items-start gap-3 rounded-[var(--radius-card)] bg-brand-700 p-6 text-white sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="text-xl font-bold">{t("ownerTitle")}</h2>
        <p className="text-brand-100">{t("ownerText")}</p>
      </div>
      <Link href="/tarifs" className={buttonClasses({ variant: "gold" })}>
        {t("ownerCta")}
      </Link>
    </section>
  );
}
