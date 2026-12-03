import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { NotPublisher, isPublisher, requirePublisherPage } from "@/components/publisher/gate";
import { buttonClasses } from "@/components/ui/button";
import { Container } from "@/components/ui/primitives";
import { getPathname, Link } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { listMyListings } from "@/server/services/publishing";

export const metadata: Metadata = { robots: { index: false } };

export default function MyListingsPage({ params }: PageProps<"/[locale]/mes-annonces">) {
  return (
    <Container className="py-8 sm:py-12">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Dashboard params={params} />
      </Suspense>
    </Container>
  );
}

const STATUS_TONE: Record<string, string> = {
  published: "bg-forest-700 text-white",
  draft: "bg-mist text-ink",
  pending_review: "bg-taxi-100 text-ink",
  paused: "bg-line text-ink",
  rented: "bg-forest-100 text-forest-900",
  blocked: "bg-red-50 text-danger",
};

async function Dashboard({ params }: { params: PageProps<"/[locale]/mes-annonces">["params"] }) {
  await connection();
  const { locale: raw } = await params;
  const locale = raw === "en" ? "en" : "fr";
  const user = await requirePublisherPage(locale, getPathname({ href: "/mes-annonces", locale }));
  if (!isPublisher(user)) return <NotPublisher locale={locale} />;

  const [t, tl, format, data] = await Promise.all([getTranslations("Publisher"), getTranslations("Listing"), getFormatter(), listMyListings(user.id)]);
  const date = (d: Date) => format.dateTime(d, { day: "numeric", month: "long" });

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <h1 className="font-sign text-[2.2rem] text-ink sm:text-[2.8rem]">{t("title")}</h1>
          <p className="font-semibold text-muted">
            {data.limit === null
              ? t("quotaUnlimited", { live: data.live })
              : data.limit === 0
                ? t("quotaPaid", { live: data.live })
                : t("quota", { live: data.live, limit: data.limit })}
            {data.limit !== null && data.limit > 0 && data.live >= data.limit && (
              <Link href="/tarifs" className="ml-3 text-forest-500 underline underline-offset-4">{t("upgrade")}</Link>
            )}
          </p>
        </div>
        <Link href="/mes-annonces/nouvelle" className={buttonClasses({ variant: "gold", size: "lg" })}>{t("newListing")}</Link>
      </header>

      {data.items.length === 0 ? (
        <p className="rounded-[var(--radius-card)] bg-mist p-6 text-muted">{t("empty")}</p>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
          {data.items.map((l) => (
            <li key={l.id} className="flex min-w-0 gap-4 rounded-[var(--radius-card)] bg-white p-3 ring-1 ring-line">
              <div className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-[var(--radius-control)] bg-forest-50 sm:size-28">
                {l.coverKey ? (
                  // eslint-disable-next-line @next/next/no-img-element -- served by our own media route
                  <img src={`/api/media/${l.coverKey}`} alt="" width={112} height={112} loading="lazy" className="size-full object-cover" />
                ) : (
                  <span className="px-1 text-center font-sign text-[0.7rem] leading-tight text-forest-700 [overflow-wrap:anywhere]">{tl(`types.${l.propertyType}` as "types.apartment")}</span>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${STATUS_TONE[l.status] ?? "bg-mist text-ink"}`}>{t(`status.${l.status}` as "status.draft")}</span>
                  {l.featuredUntil && <span className="rounded-full bg-taxi-400 px-2.5 py-0.5 text-xs font-bold text-ink">{t("featuredUntil", { date: date(l.featuredUntil) })}</span>}
                </div>
                <h2 className="line-clamp-2 font-bold text-ink">{l.title}</h2>
                <p className="text-sm text-muted">
                  {formatXAF(l.rentMonthly, locale)} {tl("perMonth")} · {l.neighbourhood} · {t("photos", { count: l.photoCount })}
                </p>
                <p className="text-xs text-muted">
                  {l.stats ? t("stats", { views: l.stats.views, unlocks: l.stats.unlocks, whatsapp: l.stats.whatsappClicks }) : t("statsLocked")}
                </p>
                <div className="mt-auto flex flex-wrap gap-3 pt-1 text-sm font-bold">
                  <Link href={{ pathname: "/mes-annonces/[id]", params: { id: l.id } }} className="text-forest-700 underline underline-offset-4">{t("manage")}</Link>
                  {l.status === "published" && (
                    <Link href={{ pathname: "/logement/[id]", params: { id: l.id } }} className="text-muted underline underline-offset-4">{t("view")}</Link>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
