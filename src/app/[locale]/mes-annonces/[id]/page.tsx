import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { DetailsForm } from "@/components/publisher/details-form";
import { lifeDefaultsFromListing } from "@/components/publisher/life-defaults";
import { NotPublisher, isPublisher, requirePublisherPage } from "@/components/publisher/gate";
import { PhotoUploader } from "@/components/publisher/photo-uploader";
import { StatusPanel } from "@/components/publisher/status-panel";
import { Container } from "@/components/ui/primitives";
import { getPathname, Link } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { photoAction } from "@/server/actions/publisher";
import { MEDIA_POLICY } from "@/server/domain/images";
import { db } from "@/server/db";
import { products } from "@/server/db/schema";
import { AppError } from "@/server/errors";
import { listPhotosForOwner } from "@/server/services/media";
import { getMyListing } from "@/server/services/publishing";
import { verificationForOwner } from "@/server/services/verification";
import { publishNeedsPayment } from "@/server/services/listings";
import { OwnerVerificationPanel } from "@/components/verification/owner-panel";
import { OwnerVisits } from "@/components/visits/owner-visits";

export const metadata: Metadata = { robots: { index: false } };

export default function ManageListingPage({ params }: PageProps<"/[locale]/mes-annonces/[id]">) {
  return (
    <Container className="py-8 sm:py-12">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Manage params={params} />
      </Suspense>
    </Container>
  );
}

async function Manage({ params }: { params: PageProps<"/[locale]/mes-annonces/[id]">["params"] }) {
  await connection();
  const { locale: raw, id } = await params;
  const locale = raw === "en" ? "en" : "fr";
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const user = await requirePublisherPage(locale, getPathname({ href: { pathname: "/mes-annonces/[id]", params: { id } }, locale }));
  if (!isPublisher(user)) return <NotPublisher locale={locale} />;

  let row;
  try {
    row = await getMyListing(user.id, id);
  } catch (err) {
    if (err instanceof AppError && err.code === "not_found") notFound();
    throw err;
  }
  const l = row.listing;
  const [t, tl, tv, tvis, format, photos, verification, needsPayment] = await Promise.all([
    getTranslations("Publisher"),
    getTranslations("Listing"),
    getTranslations("Verify"),
    getTranslations("Visits"),
    getFormatter(),
    listPhotosForOwner(user.id, id),
    verificationForOwner(user.id, id),
    publishNeedsPayment(user.id, l),
  ]);
  const boosts =
    l.status === "published"
      ? await db.select().from(products).where(and(eq(products.kind, "listing_boost"), eq(products.isActive, true))).orderBy(products.sortOrder)
      : [];
  const here = getPathname({ href: { pathname: "/mes-annonces/[id]", params: { id } }, locale });
  const section = "space-y-4 rounded-[var(--radius-card)] bg-white p-5 ring-1 ring-line sm:p-6";

  return (
    <div className="space-y-8">
      <Link href="/mes-annonces" className="text-sm font-bold text-forest-500 underline-offset-4 hover:underline">← {t("title")}</Link>
      <header className="space-y-2">
        <p className="text-sm font-bold text-muted">
          {t(`status.${l.status}` as "status.draft")} · {tl(`types.${row.propertyType}` as "types.apartment")} · {row.neighbourhood}
        </p>
        <h1 className="font-sign text-[1.9rem] text-ink sm:text-[2.4rem]">{l.title}</h1>
        <p className="font-sign-tight text-[1.4rem] text-forest-700">{formatXAF(l.rentMonthly, locale)} {tl("perMonth")}</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem] lg:items-start">
        <div className="space-y-6">
          <section className={section} aria-labelledby="photos-title">
            <h2 id="photos-title" className="text-lg font-bold text-ink">{t("photosTitle")}</h2>
            <p className="text-sm text-muted">{t("photosHint")}</p>
            {photos.length > 0 && (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {photos.map((p, i) => (
                  <li key={p.id} className="space-y-1.5">
                    <div className="relative aspect-[4/3] overflow-hidden rounded-[var(--radius-control)] bg-mist">
                      {/* eslint-disable-next-line @next/next/no-img-element -- served by our own media route */}
                      <img src={p.url} alt="" width={p.width ?? 400} height={p.height ?? 300} loading="lazy" className="size-full object-cover" />
                      {i === 0 && <span className="absolute left-2 top-2 rounded-full bg-taxi-400 px-2 py-0.5 text-xs font-bold text-ink">{t("cover")}</span>}
                      {p.status === "rejected" && <span className="absolute inset-x-0 bottom-0 bg-danger px-2 py-1 text-xs font-bold text-white">{t("rejectedPhoto")}</span>}
                      {(p.status === "pending" || p.status === "flagged") && <span className="absolute inset-x-0 bottom-0 bg-ink/80 px-2 py-1 text-xs font-bold text-white">{t("pendingReview")}</span>}
                    </div>
                    <div className="flex gap-3 text-xs font-bold">
                      {i > 0 && (
                        <form action={photoAction}>
                          <input type="hidden" name="locale" value={locale} />
                          <input type="hidden" name="mediaId" value={p.id} />
                          <input type="hidden" name="op" value="cover" />
                          <button type="submit" className="text-forest-700 underline underline-offset-2">{t("makeCover")}</button>
                        </form>
                      )}
                      <form action={photoAction}>
                        <input type="hidden" name="locale" value={locale} />
                        <input type="hidden" name="mediaId" value={p.id} />
                        <input type="hidden" name="op" value="delete" />
                        <button type="submit" className="text-danger underline underline-offset-2">{t("delete")}</button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <PhotoUploader listingId={id} remaining={MEDIA_POLICY.maxPhotosPerListing - photos.length} />
          </section>

          <section className={section} aria-labelledby="details-title">
            <h2 id="details-title" className="text-lg font-bold text-ink">{t("details")}</h2>
            <DetailsForm listingId={id} title={l.title} description={l.description} rent={l.rentMonthly} whatsapp={!!l.contactWhatsapp} life={lifeDefaultsFromListing(l)} isAgent={user.role === "agent"} />
          </section>
        </div>

        <aside className="space-y-6 lg:sticky lg:top-24">
          <section className={section} aria-labelledby="status-title">
            <h2 id="status-title" className="text-lg font-bold text-ink">{t("actions")}</h2>
            <StatusPanel
              listingId={id}
              status={l.status}
              needsPayment={needsPayment}
              returnTo={getPathname({ href: { pathname: "/mes-annonces/[id]", params: { id } }, locale })}
            />
            {l.status === "published" && (
              <Link href={{ pathname: "/logement/[id]", params: { id } }} className="block text-sm font-bold text-forest-500 underline underline-offset-4">{t("view")}</Link>
            )}
          </section>
          <section className={section} aria-labelledby="visits-title">
            <h2 id="visits-title" className="text-lg font-bold text-ink">{tvis("ownerTitle")}</h2>
            <OwnerVisits ownerId={user.id} listingId={id} live={l.status === "published"} locale={locale} />
          </section>
          <section className={section} aria-labelledby="verify-title">
            <h2 id="verify-title" className="text-lg font-bold text-ink">{tv("ownerTitle")}</h2>
            <OwnerVerificationPanel
              listingId={id}
              isLive={l.status === "published" || l.status === "paused"}
              canRequest={verification.canRequest}
              verifiedUntilLabel={verification.verifiedUntil ? format.dateTime(verification.verifiedUntil, { day: "numeric", month: "long", year: "numeric" }) : null}
              lastTask={verification.lastTask}
            />
          </section>
          {boosts.length > 0 && (
            <section className={`${section} ring-2 ring-taxi-400`} aria-labelledby="boost-title">
              <h2 id="boost-title" className="text-lg font-bold text-ink">{t("boostTitle")}</h2>
              <ul className="space-y-2">
                {boosts.map((b) => (
                  <li key={b.code}>
                    <Link
                      href={{ pathname: "/paiement", query: { produit: b.code, annonce: id, next: here } }}
                      className="flex items-center justify-between rounded-[var(--radius-control)] bg-mist px-4 py-3 font-semibold text-ink hover:bg-forest-50"
                    >
                      <span>{locale === "en" ? b.nameEn : b.nameFr}</span>
                      <span className="font-sign-tight text-forest-700">{formatXAF(b.priceXaf, locale)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
