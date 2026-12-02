import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { requestTime } from "@/lib/clock";
import { connection } from "next/server";
import { Suspense } from "react";
import { Container } from "@/components/ui/primitives";
import { VisitAction } from "@/components/visits/visit-action";
import { dayLabel, timeLabel } from "@/components/visits/when";
import { getPathname, Link, redirect } from "@/i18n/navigation";
import { viewingAction } from "@/server/actions/viewings";
import { getSessionUser } from "@/server/dal/session";
import { myViewings } from "@/server/services/viewings";

export const metadata: Metadata = { robots: { index: false } };
type P = PageProps<"/[locale]/mes-visites">;

export default async function MyVisitsPage({ params }: P) {
  const locale = (await params).locale === "en" ? "en" : "fr";
  const t = await getTranslations({ locale, namespace: "Visits" });
  return (
    <Container className="max-w-3xl py-8 sm:py-12">
      <h1 className="font-sign text-[2.2rem] text-ink sm:text-[2.8rem]">{t("myTitle")}</h1>
      <Suspense fallback={<div className="mt-6 h-64 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <List locale={locale} />
      </Suspense>
    </Container>
  );
}

const TONE: Record<string, string> = {
  requested: "bg-taxi-400 text-ink",
  confirmed: "bg-forest-700 text-white",
  declined: "bg-red-50 text-danger",
  cancelled: "bg-mist text-muted",
  completed: "bg-mist text-ink",
  no_show: "bg-mist text-muted",
};

async function List({ locale }: { locale: "fr" | "en" }) {
  await connection();
  const user = await getSessionUser();
  if (!user) return redirect({ href: { pathname: "/connexion", query: { next: getPathname({ href: "/mes-visites", locale }) } }, locale });
  const [t, visits] = await Promise.all([getTranslations("Visits"), myViewings(user.id)]);
  const now = requestTime();
  const upcoming = visits.filter((v) => v.endsAt.getTime() > now && (v.status === "requested" || v.status === "confirmed")).reverse();
  const past = visits.filter((v) => !upcoming.includes(v));

  if (visits.length === 0) {
    return (
      <div className="mt-6 space-y-3 rounded-[var(--radius-card)] bg-mist p-6">
        <p className="text-ink">{t("myEmpty")}</p>
        <Link href="/recherche" className="font-bold text-forest-700 underline underline-offset-4">{t("findHome")}</Link>
      </div>
    );
  }
  const card = (v: (typeof visits)[number], actions: boolean) => (
    <li key={v.id} className="space-y-2 rounded-[var(--radius-card)] bg-white p-5 ring-1 ring-line">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${TONE[v.status]}`}>{t(`status.${v.status}`)}</span>
        <span className="inline-block font-bold text-ink first-letter:uppercase">{dayLabel(v.startsAt, locale)} · {timeLabel(v.startsAt)}</span>
      </div>
      <Link href={{ pathname: "/logement/[id]", params: { id: v.listingId } }} className="block font-semibold text-forest-700 underline-offset-4 hover:underline">{v.title}</Link>
      {v.place ? (
        <div className="space-y-1 rounded-[var(--radius-control)] bg-forest-50 p-3 text-forest-900">
          <p><span className="font-bold">{t("place")} :</span> {v.place}</p>
          <p><span className="font-bold">{t("owner")} :</span> <a className="font-bold underline" href={`tel:${v.ownerPhone!.replace(/\s/g, "")}`}>{v.ownerPhone}</a></p>
          <p className="text-sm">{t("safetyTip")}</p>
        </div>
      ) : v.status === "requested" ? (
        <p className="text-sm text-muted">{t("waitingOwner", { neighbourhood: v.neighbourhood })}</p>
      ) : v.closeReason ? (
        <p className="text-sm text-muted">{t("reason", { reason: v.closeReason === "no_answer" ? t("noAnswer") : v.closeReason })}</p>
      ) : null}
      {actions && <VisitAction action={viewingAction} fields={{ viewingId: v.id }} buttons={[{ label: t("cancelMine"), value: "cancel", variant: "ghost" }]} />}
    </li>
  );
  return (
    <div className="mt-6 space-y-8">
      {upcoming.length > 0 && (
        <section aria-labelledby="up" className="space-y-3">
          <h2 id="up" className="text-lg font-bold text-ink">{t("upcoming")}</h2>
          <ul className="space-y-3">{upcoming.map((v) => card(v, v.startsAt.getTime() > now))}</ul>
        </section>
      )}
      {past.length > 0 && (
        <section aria-labelledby="past" className="space-y-3">
          <h2 id="past" className="text-lg font-bold text-ink">{t("past")}</h2>
          <ul className="space-y-3">{past.map((v) => card(v, false))}</ul>
        </section>
      )}
    </div>
  );
}
