import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { AdminNav } from "@/components/admin/admin-nav";
import { DecideForm, RetryPayout } from "@/components/protected/small-forms";
import { StatusBadge } from "@/components/protected/status-badge";
import { Container } from "@/components/ui/primitives";
import { requireStaff } from "@/components/verification/staff-gate";
import { getPathname, Link } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { adminProtectedList, ledgerTotals } from "@/server/services/protected";
import { getSetting } from "@/server/services/settings";
import { db } from "@/server/db";

export const metadata: Metadata = { robots: { index: false } };
type P = PageProps<"/[locale]/admin/proteges">;
const FILTERS = ["attention", "held", "all"] as const;

export default function AdminProtected({ params, searchParams }: P) {
  return (
    <Container className="py-8 sm:py-12">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Body params={params} searchParams={searchParams} />
      </Suspense>
    </Container>
  );
}

async function Body({ params, searchParams }: { params: P["params"]; searchParams: P["searchParams"] }) {
  await connection();
  const locale = (await params).locale === "en" ? "en" : "fr";
  const me = await requireStaff(locale, getPathname({ href: "/admin/proteges", locale }), ["admin"]);
  const raw = (await searchParams).vue;
  const filter = (FILTERS as readonly string[]).includes(String(raw)) ? (raw as (typeof FILTERS)[number]) : "attention";
  const [t, ta, format, rows, totals, enabled] = await Promise.all([
    getTranslations("Protected"),
    getTranslations("Admin"),
    getFormatter(),
    adminProtectedList(me.id, filter),
    ledgerTotals(),
    getSetting(db, "protectedPaymentsEnabled"),
  ]);
  const money = (n: number) => formatXAF(n, locale);
  const stats = [
    { label: t("totals.held"), value: totals.held },
    { label: t("totals.owed"), value: totals.owedToLandlords + totals.owedToTenants },
    { label: t("totals.fees"), value: totals.fees },
    { label: t("totals.cash"), value: totals.cashAtProvider },
  ];

  return (
    <div className="space-y-6">
      <h1 className="font-sign text-[2.2rem] text-ink sm:text-[2.8rem]">{ta("tabs.protected")}</h1>
      <AdminNav current="/admin/proteges" />
      {!enabled && <p className="rounded-[var(--radius-card)] bg-taxi-100 p-4 text-sm font-semibold text-ink">{t("featureOff")}</p>}
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-[var(--radius-card)] bg-white p-4 ring-1 ring-line">
            <dd className="font-sign-tight text-[1.4rem] text-ink">{money(s.value)}</dd>
            <dt className="text-sm text-muted">{s.label}</dt>
          </div>
        ))}
      </dl>
      <nav aria-label={t("filter")} className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link key={f} href={{ pathname: "/admin/proteges", query: { vue: f } }} aria-current={filter === f ? "true" : undefined} className={`rounded-full px-3 py-1.5 text-sm font-bold ${filter === f ? "bg-ink text-white" : "bg-mist text-ink"}`}>
            {t(`filters.${f}`)}
          </Link>
        ))}
      </nav>
      {rows.length === 0 && <p className="rounded-[var(--radius-card)] bg-mist p-5 text-muted">{t("adminEmpty")}</p>}
      <ul className="space-y-4">
        {rows.map((p) => (
          <li key={p.id} className="space-y-3 rounded-[var(--radius-card)] bg-white p-5 ring-1 ring-line">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={p.status} />
              <span className="font-sign-tight text-[1.2rem] text-ink">{money(p.totalAmount)}</span>
              <span className="text-sm text-muted">{format.dateTime(p.createdAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
            </div>
            <p className="font-semibold text-ink">{p.listingTitle}</p>
            <p className="text-sm text-muted">
              {t("tenant")} : {p.tenantName ?? "—"} ({formatPhone(p.payerPhone)}) · {t("landlord")} : {p.landlordName ?? "—"} ({formatPhone(p.payoutPhone)})
            </p>
            {p.releaseDueAt && p.status === "held" && <p className="text-sm text-ink">{t("autoReleaseOn", { date: format.dateTime(p.releaseDueAt, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) })}</p>}
            {p.dispute && (
              <div className="space-y-1 rounded-[var(--radius-control)] bg-red-50 p-3 text-sm">
                <p className="font-bold text-danger">{t(`reasons.${p.dispute.reason}`)}</p>
                <p className="text-ink">« {p.dispute.description} »</p>
              </div>
            )}
            {p.payouts.length > 0 && (
              <ul className="space-y-1 text-sm">
                {p.payouts.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-ink">{t(`payoutKind.${x.kind}`)} {money(x.amount)} → {formatPhone(x.recipientPhone)}</span>
                    <span className={x.status === "failed" ? "font-bold text-danger" : "text-muted"}>{t(`payoutStatus.${x.status}`)}</span>
                    {x.lastError && <span className="text-xs text-muted">({x.lastError})</span>}
                    {x.status === "failed" && <RetryPayout payoutId={x.id} />}
                  </li>
                ))}
              </ul>
            )}
            {(p.status === "held" || p.status === "disputed") && <DecideForm reference={p.reference} rentAmount={p.rentAmount} disputed={p.status === "disputed"} />}
            <details className="text-sm">
              <summary className="cursor-pointer font-bold text-muted">{t("ledger", { count: p.ledger.length })}</summary>
              <table className="mt-2 w-full text-left">
                <tbody>
                  {p.ledger.map((e) => (
                    <tr key={e.id} className="border-t border-line">
                      <td className="py-1 pr-2 text-muted">{t(`accounts.${e.account}`)}</td>
                      <td className={`py-1 pr-2 text-right font-mono ${e.amount < 0 ? "text-danger" : "text-ink"}`}>{e.amount > 0 ? "+" : ""}{e.amount.toLocaleString("fr-FR")}</td>
                      <td className="py-1 text-muted">{e.memo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
