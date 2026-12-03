import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { StatusBadge } from "@/components/protected/status-badge";
import { TenantActions } from "@/components/protected/tenant-actions";
import { Waiting } from "@/components/protected/waiting";
import { Container } from "@/components/ui/primitives";
import { getPathname, Link, redirect } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { canDispute } from "@/server/domain/protected";
import { mockPaymentsEnabled } from "@/server/providers/payments/mock-enabled";
import { getSessionUser } from "@/server/dal/session";
import { AppError } from "@/server/errors";
import { protectedForUser, syncProtectedPayment } from "@/server/services/protected";
import { requestTime } from "@/lib/clock";

export const metadata: Metadata = { robots: { index: false } };
type P = PageProps<"/[locale]/paiement-protege/[reference]">;

export default async function ProtectedPage({ params }: P) {
  const t = await getTranslations("Protected");
  return (
    <Container className="max-w-xl py-8 sm:py-12">
      <h1 className="font-sign text-[2rem] text-ink sm:text-[2.6rem]">{t("pageTitle")}</h1>
      <Suspense fallback={<div className="mt-6 h-96 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Body params={params} />
      </Suspense>
    </Container>
  );
}

async function Body({ params }: { params: P["params"] }) {
  await connection();
  const { reference, locale: raw } = await params;
  const locale = raw === "en" ? "en" : "fr";
  const user = await getSessionUser();
  if (!user) {
    const next = getPathname({ href: { pathname: "/paiement-protege/[reference]", params: { reference } }, locale });
    return redirect({ href: { pathname: "/connexion", query: { next } }, locale });
  }
  let p;
  try {
    p = await protectedForUser(user.id, reference);
    // While the prompt is open, ask the provider at most every 5 s (the page refreshes itself).
    if (p.status === "pending_payment" && (!p.lastCheckedAt || requestTime() - p.lastCheckedAt.getTime() > 5000)) {
      await syncProtectedPayment(reference).catch(() => undefined);
      p = await protectedForUser(user.id, reference);
    }
  } catch (err) {
    if (err instanceof AppError && err.code === "not_found") notFound();
    throw err;
  }
  const [t, format] = await Promise.all([getTranslations("Protected"), getFormatter()]);
  const date = (d: Date) => format.dateTime(d, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Douala" });
  const tenantView = p.as === "tenant";
  const now = new Date(requestTime());

  return (
    <div className="mt-6 space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={p.status} />
        <Link href={{ pathname: "/logement/[id]", params: { id: p.listingId } }} className="font-semibold text-forest-700 underline-offset-4 hover:underline">{p.listingTitle}</Link>
      </div>

      <dl className="space-y-1 rounded-[var(--radius-card)] bg-white p-5 ring-1 ring-line">
        <div className="flex justify-between"><dt className="text-muted">{t(`coversOptions.${p.covers}` as "coversOptions.deposit")}</dt><dd className="font-semibold text-ink">{formatXAF(p.rentAmount, locale)}</dd></div>
        {tenantView && <div className="flex justify-between"><dt className="text-muted">{t("feeShort")}</dt><dd className="font-semibold text-ink">{formatXAF(p.feeAmount, locale)}</dd></div>}
        {tenantView && <div className="flex justify-between border-t border-line pt-2"><dt className="font-bold text-ink">{t("totalPaid")}</dt><dd className="font-sign-tight text-[1.3rem] text-ink">{formatXAF(p.totalAmount, locale)}</dd></div>}
        <div className="flex justify-between pt-2 text-sm"><dt className="text-muted">{tenantView ? t("landlord") : t("tenant")}</dt><dd className="text-ink">{(tenantView ? p.landlordName : p.tenantName) ?? "—"}</dd></div>
      </dl>

      {p.status === "pending_payment" && tenantView && <Waiting reference={p.reference} testMode={mockPaymentsEnabled() && p.provider === "mock"} />}
      {p.status === "failed" && (
        <div role="status" className="space-y-3 rounded-[var(--radius-card)] bg-mist p-5">
          <p className="font-bold text-ink">{t("failedTitle")}</p>
          {tenantView && <Link href={{ pathname: "/paiement-protege/nouveau", query: { annonce: p.listingId } }} className="font-bold text-forest-700 underline">{t("tryAgain")}</Link>}
        </div>
      )}
      {p.status === "held" && (
        <div role="status" className="space-y-3 rounded-[var(--radius-card)] bg-forest-50 p-5 text-forest-900">
          <p className="font-bold">{tenantView ? t("heldTenant", { date: date(p.releaseDueAt!) }) : t("heldLandlord", { date: date(p.releaseDueAt!) })}</p>
          {!tenantView && <p className="text-sm">{t("payoutTo", { phone: formatPhone(p.payoutPhone) })}</p>}
        </div>
      )}
      {p.status === "held" && tenantView && canDispute(p.status, p.releaseDueAt, now) && <TenantActions reference={p.reference} />}
      {p.status === "disputed" && (
        <div role="status" className="space-y-2 rounded-[var(--radius-card)] bg-red-50 p-5">
          <p className="font-bold text-danger">{t("disputedTitle")}</p>
          <p className="text-sm text-ink">{t("disputedText")}</p>
          {p.dispute && <p className="text-sm text-muted">« {p.dispute.description} »</p>}
        </div>
      )}
      {(p.status === "settling" || p.status === "settled") && (
        <div role="status" className="space-y-3 rounded-[var(--radius-card)] bg-white p-5 ring-1 ring-line">
          <p className="font-bold text-ink">{t(`outcome.${p.resolution ?? "released"}` as "outcome.released")}</p>
          {p.resolutionNote && <p className="text-sm text-muted">{p.resolutionNote}</p>}
          <ul className="space-y-1 text-sm">
            {p.payouts
              .filter((x) => tenantView || x.kind === "release")
              .map((x) => (
                <li key={x.id} className="flex justify-between gap-2">
                  <span className="text-ink">{t(`payoutKind.${x.kind}`)} · {formatXAF(x.amount, locale)}</span>
                  <span className={x.status === "complete" ? "font-bold text-forest-500" : "text-muted"}>{t(`payoutStatus.${x.status}`)}</span>
                </li>
              ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-muted">{t("reference", { ref: p.reference })}</p>
    </div>
  );
}
