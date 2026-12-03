import { LifeSummary } from "@/components/listing/life-summary";
import { ShareButtons } from "@/components/listing/share-buttons";
import { FavoriteButton } from "@/components/listing/favorite-button";
import { isFavorite } from "@/server/services/favorites";
import { and, eq, inArray } from "drizzle-orm";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { BookVisitBox } from "@/components/visits/book-visit-box";
import { UnlockButton } from "@/components/commerce/unlock-button";
import { buttonClasses } from "@/components/ui/button";
import { PinIcon, ShieldIcon } from "@/components/ui/icons";
import { Container } from "@/components/ui/primitives";
import { getPathname, Link } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { env } from "@/lib/env";
import { getSessionUser } from "@/server/dal/session";
import { db } from "@/server/db";
import { listings, products } from "@/server/db/schema";
import { AppError } from "@/server/errors";
import { getContactBalance, getListingForViewer, type ListingDetail } from "@/server/services/contact";

type Locale = "fr" | "en";
const UUID = /^[0-9a-f-]{36}$/i;

export async function generateMetadata({ params }: PageProps<"/[locale]/logement/[id]">): Promise<Metadata> {
  const { id, locale } = await params;
  if (!UUID.test(id)) return {};
  // Public fields only — never contact details.
  const [l] = await db
    .select({ title: listings.title, description: listings.description, rent: listings.rentMonthly })
    .from(listings)
    .where(and(eq(listings.id, id), eq(listings.status, "published")))
    .limit(1);
  if (!l) return {};
  const lang = locale === "en" ? "en" : "fr";
  const description = `${formatXAF(l.rent, lang)} ${lang === "en" ? "/ month" : "/ mois"} · ${l.description.slice(0, 130)}`;
  const image = { url: `/api/og/listing/${id}${lang === "en" ? "?lang=en" : ""}`, width: 1200, height: 630, alt: l.title };
  // Shared on WhatsApp/Facebook, the link shows this picture, title and price (DECISIONS 027).
  return {
    metadataBase: new URL(env().APP_URL),
    title: l.title,
    description,
    openGraph: { type: "website", siteName: "Cite237", title: l.title, description, images: [image], locale: lang === "en" ? "en_CM" : "fr_CM" },
    twitter: { card: "summary_large_image", title: l.title, description, images: [image.url] },
  };
}

export default function ListingPage({ params }: PageProps<"/[locale]/logement/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <ListingView params={params} />
    </Suspense>
  );
}

function DetailSkeleton() {
  return (
    <Container className="space-y-6 py-8" aria-busy>
      <div className="aspect-[16/9] animate-pulse rounded-[var(--radius-panel)] bg-mist sm:aspect-[21/9]" />
      <div className="h-10 w-2/3 animate-pulse rounded-lg bg-mist" />
      <div className="h-40 animate-pulse rounded-[var(--radius-card)] bg-mist" />
    </Container>
  );
}

const TYPE_TONE: Record<string, string> = {
  room: "bg-mist text-forest-700",
  studio: "bg-forest-50 text-forest-700",
  apartment: "bg-forest-100 text-forest-900",
  house: "bg-forest-700 text-forest-50",
  duplex: "bg-forest-900 text-taxi-400",
  shop: "bg-taxi-100 text-ink",
};

async function ListingView({ params }: { params: PageProps<"/[locale]/logement/[id]">["params"] }) {
  await connection();
  const { id, locale: rawLocale } = await params;
  const locale = (rawLocale === "en" ? "en" : "fr") as Locale;
  if (!UUID.test(id)) notFound();

  const viewer = await getSessionUser();
  let listing: ListingDetail;
  try {
    listing = await getListingForViewer(id, viewer ? { id: viewer.id, role: viewer.role } : null);
  } catch (err) {
    if (err instanceof AppError && err.code === "not_found") notFound();
    throw err;
  }

  const [t, tl, tShare, format] = await Promise.all([getTranslations("Detail"), getTranslations("Listing"), getTranslations("Share"), getFormatter()]);
  const here = getPathname({ href: { pathname: "/logement/[id]", params: { id: listing.id } }, locale });
  const saved = viewer ? await isFavorite(viewer.id, listing.id) : false;
  const type = listing.propertyType in TYPE_TONE ? listing.propertyType : "apartment";
  const showBedrooms = listing.bedrooms > 0 && type !== "room" && type !== "studio";

  return (
    <Container className="py-6 sm:py-10">
      <Link href="/" className="text-sm font-bold text-forest-500 underline-offset-4 hover:underline">
        ← {t("back")}
      </Link>

      {listing.media.length > 0 ? (
        <Gallery listing={listing} typeLabel={tl(`types.${type}` as "types.apartment")} featuredLabel={tl("featured")} verifiedLabel={tl("verifiedAgent")} verifiedText={tl("verified")} />
      ) : (
        <div className={`relative mt-4 flex aspect-[16/10] flex-col justify-end overflow-hidden rounded-[var(--radius-panel)] p-6 sm:aspect-[21/8] sm:p-10 ${TYPE_TONE[type]}`}>
          {listing.featured && <div aria-hidden className="taxi-stripe absolute inset-x-0 top-0 h-2.5" />}
          <Badges listing={listing} featuredLabel={tl("featured")} verifiedLabel={tl("verifiedAgent")} verifiedText={tl("verified")} />
          <p className="font-sign text-[clamp(2.4rem,9vw,5.5rem)]">{tl(`types.${type}` as "types.apartment")}</p>
          {showBedrooms && <p className="mt-1 text-lg font-semibold opacity-80">{tl("bedrooms", { count: listing.bedrooms })}</p>}
        </div>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_24rem] lg:items-start">
        <article className="space-y-5">
          <p className="text-ink">
            <span className="font-sign-tight text-[2.2rem]">{formatXAF(listing.rentMonthly, locale)}</span>
            <span className="text-lg text-muted"> {tl("perMonth")}</span>
          </p>
          <h1 className="text-2xl font-bold leading-snug text-ink sm:text-3xl">{listing.title}</h1>
          {listing.verified && listing.verifiedAt && (
            <p className="inline-flex items-center gap-2 rounded-[var(--radius-control)] bg-forest-50 px-3 py-2 font-semibold text-forest-900">
              <ShieldIcon className="size-5 text-forest-700" />
              {t("verifiedOn", { date: format.dateTime(listing.verifiedAt, { day: "numeric", month: "long", year: "numeric" }) })}
            </p>
          )}
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted">
            <span className="flex items-center gap-1 font-semibold text-forest-500">
              <PinIcon /> {listing.neighbourhood}, Yaoundé
            </span>
            {listing.publishedAt && <span>{t("published", { date: format.dateTime(listing.publishedAt, { day: "numeric", month: "long" }) })}</span>}
          </p>
          {listing.isPublic && (
            <div className="flex flex-wrap items-center gap-2">
              {!listing.isOwner && <FavoriteButton listingId={listing.id} saved={saved} locale={locale} returnTo={here} />}
              <ShareButtons url={new URL(here, env().APP_URL).toString()} text={tShare("message", { title: listing.title, price: formatXAF(listing.rentMonthly, locale), hood: listing.neighbourhood })} />
            </div>
          )}
          <LifeSummary rent={listing.rentMonthly} life={listing.life} locale={locale} />
          <section className="space-y-2 border-t border-line pt-5">
            <h2 className="text-lg font-bold text-ink">{t("description")}</h2>
            <p className="max-w-[65ch] whitespace-pre-line text-ink/90">{listing.description}</p>
          </section>
        </article>

        <aside className="lg:sticky lg:top-24">
          <ContactBox listing={listing} viewerId={viewer?.id ?? null} locale={locale} />
          <BookVisitBox listing={listing} viewerId={viewer?.id ?? null} locale={locale} />
        </aside>
      </div>
    </Container>
  );
}

async function ContactBox({ listing, viewerId, locale }: { listing: ListingDetail; viewerId: string | null; locale: Locale }) {
  const [t, tc, format] = await Promise.all([getTranslations("Detail"), getTranslations("Checkout"), getFormatter()]);
  const here = getPathname({ href: { pathname: "/logement/[id]", params: { id: listing.id } }, locale });
  const title = listing.publisherRole === "agent" ? t("contactAgentTitle") : t("contactTitle");
  const box = "space-y-4 rounded-[var(--radius-card)] bg-white p-6 ring-1 ring-line";

  if (listing.isOwner) {
    const boosts = await db.select().from(products).where(and(eq(products.kind, "listing_boost"), eq(products.isActive, true))).orderBy(products.sortOrder);
    return (
      <section className={`${box} ring-2 ring-taxi-400`}>
        <h2 className="font-sign text-[1.5rem] text-ink">{t("ownerTitle")}</h2>
        <p className="text-muted">{t("ownerText")}</p>
        <ul className="space-y-2">
          {boosts.map((b) => (
            <li key={b.code}>
              <Link
                href={{ pathname: "/paiement", query: { produit: b.code, annonce: listing.id, next: here } }}
                className="flex items-center justify-between rounded-[var(--radius-control)] bg-mist px-4 py-3 font-semibold text-ink hover:bg-forest-50"
              >
                <span>{locale === "en" ? b.nameEn : b.nameFr}</span>
                <span className="font-sign-tight text-forest-700">{formatXAF(b.priceXaf, locale)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  if (!listing.contact.locked) {
    const phone = listing.contact.phone;
    const display = `+237 ${phone.slice(4, 5)} ${phone.slice(5, 7)} ${phone.slice(7, 9)} ${phone.slice(9, 11)} ${phone.slice(11, 13)}`;
    return (
      <section className={box}>
        <p className="text-sm font-bold text-forest-500">{t("unlocked")}</p>
        <h2 className="text-lg font-bold text-ink">{title}</h2>
        <p className="font-sign-tight text-[1.8rem] text-ink" data-testid="contact-phone">{display}</p>
        <div className="grid gap-2">
          <a href={`tel:${phone}`} className={buttonClasses({ variant: "primary", size: "lg" })}>{t("call")}</a>
          {listing.contact.whatsappUrl && (
            <a href={listing.contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: "secondary", size: "lg" })}>
              {t("whatsapp")}
            </a>
          )}
        </div>
        <p className="rounded-[var(--radius-control)] bg-taxi-100 px-3 py-2 text-sm text-ink">{t("safety")}</p>
      </section>
    );
  }

  if (listing.contact.reason === "login_required" || !viewerId) {
    return (
      <section className={box}>
        <h2 className="text-lg font-bold text-ink">{title}</h2>
        <p className="font-sign-tight text-[1.6rem] tracking-wider text-muted" aria-label={t("loginToContact")}>{listing.contact.maskedPhone}</p>
        <Link href={{ pathname: "/connexion", query: { next: here } }} className={buttonClasses({ variant: "gold", size: "lg", className: "w-full" })}>
          {t("loginToContact")}
        </Link>
        <p className="text-sm text-muted">{t("loginHint")}</p>
      </section>
    );
  }

  // Logged in, not unlocked yet.
  const balance = await getContactBalance(viewerId);
  const hasPass = balance.passEndsAt !== null;
  if (hasPass || balance.credits > 0) {
    return (
      <section className={box}>
        <h2 className="text-lg font-bold text-ink">{title}</h2>
        <p className="font-sign-tight text-[1.6rem] tracking-wider text-muted">{listing.contact.maskedPhone}</p>
        <UnlockButton listingId={listing.id} label={hasPass ? t("usePass") : t("useCredit")} />
        <p className="text-sm text-muted">
          {hasPass
            ? t("passActive", { date: format.dateTime(balance.passEndsAt!, { day: "numeric", month: "long" }) })
            : t("creditsLeft", { count: balance.credits })}
        </p>
      </section>
    );
  }

  const offers = await db
    .select()
    .from(products)
    .where(and(inArray(products.kind, ["contact_single", "contact_pass"]), eq(products.isActive, true)))
    .orderBy(products.sortOrder);

  return (
    <section className={box} aria-labelledby="paywall-title">
      <h2 id="paywall-title" className="text-lg font-bold text-ink">{title}</h2>
      <p className="font-sign-tight text-[1.6rem] tracking-wider text-muted">{listing.contact.maskedPhone}</p>
      <p className="text-sm text-muted">{t("lockedHint")}</p>
      <h3 className="pt-1 font-bold text-ink">{t("chooseOffer")}</h3>
      <ul className="space-y-2">
        {offers.map((o) => (
          <li key={o.code}>
            <Link
              href={{ pathname: "/paiement", query: { produit: o.code, next: here } }}
              className={`flex items-center justify-between gap-3 rounded-[var(--radius-control)] px-4 py-3 ring-1 ${
                o.code === "CONTACTS_7D" ? "bg-taxi-100 ring-taxi-400" : "bg-white ring-line hover:bg-mist"
              }`}
            >
              <span className="font-semibold text-ink">{locale === "en" ? o.nameEn : o.nameFr}</span>
              <span className="font-sign-tight shrink-0 text-forest-700">{formatXAF(o.priceXaf, locale)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">{tc("secure")}</p>
    </section>
  );
}

function Badges({ listing, featuredLabel, verifiedLabel, verifiedText }: { listing: ListingDetail; featuredLabel: string; verifiedLabel: string; verifiedText: string }) {
  return (
    <div className="absolute left-4 top-5 z-10 flex flex-wrap gap-2 sm:left-8 sm:top-7">
      {listing.verified && (
        <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-sm font-bold text-forest-700 shadow-sm">
          <ShieldIcon /> {verifiedText}
        </span>
      )}
      {listing.featured && <span className="rounded-full bg-taxi-400 px-3 py-1 text-sm font-bold text-ink">{featuredLabel}</span>}
      {listing.verifiedAgent && (
        <span className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-sm font-bold text-forest-700">
          <ShieldIcon /> {verifiedLabel}
        </span>
      )}
    </div>
  );
}

/** Main photo + swipeable strip (native scroll-snap: no JS, light on low-end phones). */
function Gallery({ listing, typeLabel, featuredLabel, verifiedLabel, verifiedText }: { listing: ListingDetail; typeLabel: string; featuredLabel: string; verifiedLabel: string; verifiedText: string }) {
  return (
    <div className="relative mt-4">
      {listing.featured && <div aria-hidden className="taxi-stripe absolute inset-x-0 top-0 z-10 h-2.5 rounded-t-[var(--radius-panel)]" />}
      <Badges listing={listing} featuredLabel={featuredLabel} verifiedLabel={verifiedLabel} verifiedText={verifiedText} />
      <ul className="flex snap-x snap-mandatory gap-2 overflow-x-auto rounded-[var(--radius-panel)]" aria-label={typeLabel}>
        {listing.media.map((m, i) => (
          <li key={m.id} className="w-full shrink-0 snap-center sm:w-[85%] lg:w-[70%]">
            {/* eslint-disable-next-line @next/next/no-img-element -- moderated WebP from our media route */}
            <img
              src={`/api/media/${m.storageKey}`}
              alt={`${typeLabel} — photo ${i + 1} / ${listing.media.length}`}
              width={m.width ?? 1600}
              height={m.height ?? 1200}
              loading={i === 0 ? "eager" : "lazy"}
              decoding="async"
              className="aspect-[4/3] w-full rounded-[var(--radius-card)] bg-mist object-cover sm:aspect-[16/10]"
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
