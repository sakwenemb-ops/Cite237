import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { KycForm } from "@/components/kyc/kyc-form";
import { buttonClasses } from "@/components/ui/button";
import { Container } from "@/components/ui/primitives";
import { getPathname, Link, redirect } from "@/i18n/navigation";
import { getSessionUser } from "@/server/dal/session";
import { myKyc } from "@/server/services/kyc";

export const metadata: Metadata = { robots: { index: false } };

export default async function IdentityPage({ params }: PageProps<"/[locale]/compte/identite">) {
  const locale = (await params).locale === "en" ? "en" : "fr";
  const t = await getTranslations({ locale, namespace: "Kyc" });
  return (
    <Container className="max-w-2xl py-8 sm:py-12">
      <h1 className="font-sign text-[2rem] text-ink sm:text-[2.6rem]">{t("title")}</h1>
      <Suspense fallback={<div className="mt-6 h-96 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Body locale={locale} />
      </Suspense>
    </Container>
  );
}

async function Body({ locale }: { locale: "fr" | "en" }) {
  await connection();
  const user = await getSessionUser();
  if (!user) return redirect({ href: { pathname: "/connexion", query: { next: getPathname({ href: "/compte/identite", locale }) } }, locale });
  const t = await getTranslations("Kyc");
  if (user.role !== "agent") {
    return <p className="mt-6 rounded-[var(--radius-card)] bg-mist p-5 text-ink">{t("agentsOnly")}</p>;
  }
  const last = await myKyc(user.id);
  return (
    <div className="mt-6 space-y-6">
      <p className="text-muted">{t("intro")}</p>
      {last?.status === "approved" && (
        <div role="status" className="space-y-3 rounded-[var(--radius-card)] bg-forest-700 p-5 text-white">
          <p className="font-bold">{t("approved")}</p>
          <Link href="/tarifs" className={buttonClasses({ variant: "gold" })}>{t("seePlans")}</Link>
        </div>
      )}
      {last?.status === "pending" && <p role="status" className="rounded-[var(--radius-card)] bg-taxi-100 p-5 font-semibold text-ink">{t("pending")}</p>}
      {last?.status === "rejected" && <p role="alert" className="rounded-[var(--radius-card)] bg-red-50 p-5 text-danger">{t("rejected", { reason: last.rejectionReason ?? "" })}</p>}
      {(!last || last.status === "rejected") && <KycForm />}
    </div>
  );
}
