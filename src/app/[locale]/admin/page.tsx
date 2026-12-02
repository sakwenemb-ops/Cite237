import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { AdminNav } from "@/components/admin/admin-nav";
import { Container } from "@/components/ui/primitives";
import { requireStaff } from "@/components/verification/staff-gate";
import { getPathname, Link } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { adminOverview, recentAudit } from "@/server/services/admin";

export const metadata: Metadata = { robots: { index: false } };

export default function AdminHome({ params }: PageProps<"/[locale]/admin">) {
  return (
    <Container className="py-8 sm:py-12">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Overview params={params} />
      </Suspense>
    </Container>
  );
}

async function Overview({ params }: { params: PageProps<"/[locale]/admin">["params"] }) {
  await connection();
  const locale = (await params).locale === "en" ? "en" : "fr";
  const me = await requireStaff(locale, getPathname({ href: "/admin", locale }), ["admin"]);
  const [t, format, o, log] = await Promise.all([getTranslations("Admin"), getFormatter(), adminOverview(me.id), recentAudit(me.id)]);

  // Work waiting for a person first, then the numbers.
  const todo = [
    { n: o.pendingReview, label: t("todo.held", { count: o.pendingReview }), href: "/admin/annonces" as const },
    { n: o.flaggedPhotos, label: t("todo.photos", { count: o.flaggedPhotos }), href: "/admin/annonces" as const },
    { n: o.toDecide, label: t("todo.reports", { count: o.toDecide }), href: "/admin/verifications" as const },
    { n: o.pendingPayments, label: t("todo.payments", { count: o.pendingPayments }), href: "/admin/paiements" as const },
  ].filter((x) => x.n > 0);
  const stats = [
    { value: formatXAF(o.revenueToday, locale), label: t("stats.revenueToday") },
    { value: formatXAF(o.revenue7d, locale), label: t("stats.revenue7d", { count: o.payments7d }) },
    { value: format.number(o.published), label: t("stats.published") },
    { value: format.number(o.openVerifications), label: t("stats.openVerifications") },
    { value: format.number(o.users), label: t("stats.users", { count: o.newUsers7d }) },
  ];

  return (
    <div className="space-y-8">
      <h1 className="font-sign text-[2.2rem] text-ink sm:text-[2.8rem]">{t("title")}</h1>
      <AdminNav current="/admin" />

      <section aria-labelledby="todo" className="space-y-3">
        <h2 id="todo" className="text-lg font-bold text-ink">{t("todoTitle")}</h2>
        {todo.length === 0 ? (
          <p className="rounded-[var(--radius-card)] bg-forest-50 p-5 font-semibold text-forest-900">{t("todoEmpty")}</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {todo.map((x) => (
              <li key={x.label}>
                <Link href={x.href} className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] bg-taxi-100 p-4 font-bold text-ink ring-1 ring-taxi-400 hover:bg-taxi-400">
                  {x.label} <span aria-hidden>→</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="numbers">
        <h2 id="numbers" className="sr-only">{t("numbers")}</h2>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {stats.map((s) => (
            <div key={s.label} className="rounded-[var(--radius-card)] bg-white p-4 ring-1 ring-line">
              <dd className="font-sign-tight text-[1.6rem] text-ink">{s.value}</dd>
              <dt className="text-sm text-muted">{s.label}</dt>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="log" className="space-y-3">
        <h2 id="log" className="text-lg font-bold text-ink">{t("logTitle")}</h2>
        {log.length === 0 ? (
          <p className="text-muted">{t("logEmpty")}</p>
        ) : (
          <ul className="divide-y divide-line rounded-[var(--radius-card)] bg-white ring-1 ring-line">
            {log.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 px-4 py-3 text-sm">
                <span className="text-ink">
                  <span className="font-bold">{e.actor ?? t("system")}</span> — {t.has(`actions.${e.action}` as "actions.listing_approved") ? t(`actions.${e.action}` as "actions.listing_approved") : e.action}
                </span>
                <time className="text-muted" dateTime={e.createdAt.toISOString()}>{format.dateTime(e.createdAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
