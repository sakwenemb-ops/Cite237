import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { StartForm } from "@/components/protected/start-form";
import { Container } from "@/components/ui/primitives";
import { getPathname, Link, redirect } from "@/i18n/navigation";
import { getSessionUser } from "@/server/dal/session";
import { db } from "@/server/db";
import { listings } from "@/server/db/schema";
import { protectedEligibility } from "@/server/services/protected";

export const metadata: Metadata = { robots: { index: false } };
type P = PageProps<"/[locale]/paiement-protege/nouveau">;

export default async function NewProtectedPage({ params, searchParams }: P) {
  const locale = (await params).locale === "en" ? "en" : "fr";
  const t = await getTranslations({ locale, namespace: "Protected" });
  return (
    <Container className="max-w-xl py-8 sm:py-12">
      <h1 className="font-sign text-[2rem] text-ink sm:text-[2.6rem]">{t("newTitle")}</h1>
      <Suspense fallback={<div className="mt-6 h-96 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Body locale={locale} searchParams={searchParams} />
      </Suspense>
    </Container>
  );
}

async function Body({ locale, searchParams }: { locale: "fr" | "en"; searchParams: P["searchParams"] }) {
  await connection();
  const raw = (await searchParams).annonce;
  const listingId = Array.isArray(raw) ? raw[0] : raw;
  if (!listingId || !/^[0-9a-f-]{36}$/i.test(listingId)) notFound();
  const user = await getSessionUser();
  if (!user) {
    const next = getPathname({ href: { pathname: "/paiement-protege/nouveau", query: { annonce: listingId } }, locale });
    return redirect({ href: { pathname: "/connexion", query: { next } }, locale });
  }
  const [t, el, [l]] = await Promise.all([
    getTranslations("Protected"),
    protectedEligibility(user.id, listingId),
    db.select({ title: listings.title }).from(listings).where(eq(listings.id, listingId)),
  ]);
  if (!l) notFound();
  const steps = ["step1", "step2", "step3"] as const;
  return (
    <div className="mt-6 space-y-6">
      <p className="text-muted">
        {t("forListing")} <Link href={{ pathname: "/logement/[id]", params: { id: listingId } }} className="font-bold text-forest-700 underline">{l.title}</Link>
      </p>
      <ol className="space-y-2 rounded-[var(--radius-card)] bg-forest-50 p-5 text-forest-900">
        {steps.map((s, i) => (
          <li key={s} className="flex gap-3">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-forest-700 text-sm font-bold text-white">{i + 1}</span>
            <span>{t(s)}</span>
          </li>
        ))}
      </ol>
      {el.ok ? (
        <StartForm listingId={listingId} phone={user.phone.replace(/^\+237/, "")} feePercent={el.feePercent} min={el.min} max={el.max} />
      ) : (
        <p role="alert" className="rounded-[var(--radius-card)] bg-mist p-5 text-ink">{t(`notYet.${el.reason}`)}</p>
      )}
    </div>
  );
}
