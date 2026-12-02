import type { Metadata } from "next";
import Form from "next/form";
import { getFormatter, getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { ActionForm } from "@/components/admin/action-form";
import { AdminNav } from "@/components/admin/admin-nav";
import { buttonClasses } from "@/components/ui/button";
import { Container } from "@/components/ui/primitives";
import { requireStaff } from "@/components/verification/staff-gate";
import { getPathname, Link } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { recheckPaymentAction } from "@/server/actions/admin";
import { PAYMENT_FILTERS, recentPayments, type PaymentFilter } from "@/server/services/admin";

export const metadata: Metadata = { robots: { index: false } };
type P = PageProps<"/[locale]/admin/paiements">;

const TONE: Record<string, string> = {
  successful: "bg-forest-700 text-white",
  pending: "bg-taxi-400 text-ink",
  failed: "bg-danger text-white",
  expired: "bg-mist text-muted",
};

export default function AdminPayments({ params, searchParams }: P) {
  return (
    <Container className="py-8 sm:py-12">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Payments params={params} searchParams={searchParams} />
      </Suspense>
    </Container>
  );
}

async function Payments({ params, searchParams }: { params: P["params"]; searchParams: P["searchParams"] }) {
  await connection();
  const locale = (await params).locale === "en" ? "en" : "fr";
  const self = getPathname({ href: "/admin/paiements", locale });
  const me = await requireStaff(locale, self, ["admin"]);
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const filter: PaymentFilter = (PAYMENT_FILTERS as readonly string[]).includes(one(sp.statut)) ? (one(sp.statut) as PaymentFilter) : "all";
  const q = one(sp.q).slice(0, 60);
  const [t, format, rows] = await Promise.all([getTranslations("Admin"), getFormatter(), recentPayments(me.id, filter, q)]);

  return (
    <div className="space-y-6">
      <h1 className="font-sign text-[2.2rem] text-ink sm:text-[2.8rem]">{t("tabs.payments")}</h1>
      <AdminNav current="/admin/paiements" />
      <nav aria-label={t("filterStatus")} className="flex flex-wrap gap-2">
        {PAYMENT_FILTERS.map((f) => (
          <Link
            key={f}
            href={{ pathname: "/admin/paiements", query: { ...(f === "all" ? {} : { statut: f }), ...(q ? { q } : {}) } }}
            aria-current={filter === f ? "true" : undefined}
            className={`rounded-full px-3 py-1.5 text-sm font-bold ${filter === f ? "bg-ink text-white" : "bg-mist text-ink hover:bg-line"}`}
          >
            {t(`payStatus.${f}`)}
          </Link>
        ))}
      </nav>
      <Form action={self} className="flex gap-2" role="search">
        {filter !== "all" && <input type="hidden" name="statut" value={filter} />}
        <label htmlFor="pq" className="sr-only">{t("paySearch")}</label>
        <input id="pq" name="q" defaultValue={q} placeholder={t("paySearch")} className="h-12 min-w-0 flex-1 rounded-[var(--radius-control)] bg-white px-4 ring-2 ring-line outline-none focus:ring-forest-500" />
        <button type="submit" className={buttonClasses({ variant: "primary" })}>{t("find")}</button>
      </Form>

      {rows.length === 0 ? (
        <p className="rounded-[var(--radius-card)] bg-mist p-5 text-muted">{t("noPayments")}</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((p) => (
            <li key={p.reference} className="grid gap-3 rounded-[var(--radius-card)] bg-white p-4 ring-1 ring-line sm:grid-cols-[1fr_auto] sm:items-center">
              <div className="space-y-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-sign-tight text-[1.2rem] text-ink">{formatXAF(p.amount, locale)}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${TONE[p.status]}`}>{t(`payStatus.${p.status}`)}</span>
                  <span className="text-sm font-semibold text-ink">{p.product}</span>
                </p>
                <p className="text-sm text-muted">
                  {p.userName ?? "—"} · {p.payerPhone} ({p.network.toUpperCase()}) · {p.provider} · {format.dateTime(p.createdAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                </p>
                <p className="break-all font-mono text-xs text-muted">{p.reference}</p>
              </div>
              {p.status === "pending" && (
                <ActionForm action={recheckPaymentAction} fields={{ reference: p.reference }} buttons={[{ label: t("recheck") }]} />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
