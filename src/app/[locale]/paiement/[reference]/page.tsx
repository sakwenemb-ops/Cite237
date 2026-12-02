import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { PaymentWaiter } from "@/components/commerce/payment-waiter";
import { getPathname, redirect } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { getSessionUser } from "@/server/dal/session";
import { safeNextPath } from "@/server/domain/otp";
import { AppError } from "@/server/errors";
import { mockPaymentsEnabled } from "@/server/providers/payments/mock-enabled";
import { getPaymentForUser } from "@/server/services/payments";

export const metadata: Metadata = { robots: { index: false } };

export default function PaymentStatusPage(props: PageProps<"/[locale]/paiement/[reference]">) {
  const t = useTranslations("Checkout");
  return (
    <AuthShell title={t("title")}>
      <Suspense fallback={<div className="h-72 animate-pulse rounded-[var(--radius-card)] bg-white" />}>
        <Status {...props} />
      </Suspense>
    </AuthShell>
  );
}

async function Status({ params, searchParams }: PageProps<"/[locale]/paiement/[reference]">) {
  await connection();
  const [{ locale: raw, reference }, sp] = await Promise.all([params, searchParams]);
  const locale = raw === "en" ? "en" : "fr";
  if (!/^[0-9a-f-]{36}$/i.test(reference)) notFound();

  const user = await getSessionUser();
  if (!user) return redirect({ href: "/connexion", locale });

  let payment;
  try {
    payment = await getPaymentForUser(user.id, reference);
  } catch (err) {
    if (err instanceof AppError && err.code === "not_found") notFound();
    throw err;
  }

  const next = safeNextPath(typeof sp.next === "string" ? sp.next : null);
  const continueHref = next ?? getPathname({ href: "/compte", locale });
  const retryHref = getPathname({
    href: {
      pathname: "/paiement",
      query: { produit: payment.productCode, ...(payment.targetListingId && { annonce: payment.targetListingId }), ...(next && { next }) },
    },
    locale,
  });

  return (
    <PaymentWaiter
      initial={payment}
      priceLabel={formatXAF(payment.amountXaf, locale)}
      continueHref={continueHref}
      retryHref={retryHref}
      testMode={mockPaymentsEnabled()}
    />
  );
}
