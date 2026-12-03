import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { CheckoutForm } from "@/components/commerce/checkout-form";
import { getPathname, redirect } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { getSessionUser } from "@/server/dal/session";
import { safeNextPath } from "@/server/domain/otp";
import { db } from "@/server/db";
import { listings, products } from "@/server/db/schema";

export const metadata: Metadata = { robots: { index: false } };

export default function CheckoutPage({ params, searchParams }: PageProps<"/[locale]/paiement">) {
  const t = useTranslations("Checkout");
  return (
    <AuthShell title={t("title")}>
      <Suspense fallback={<div className="h-80 animate-pulse rounded-[var(--radius-card)] bg-white" />}>
        <Checkout params={params} searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function Checkout({ params, searchParams }: Pick<PageProps<"/[locale]/paiement">, "params" | "searchParams">) {
  await connection();
  const [{ locale: raw }, sp] = await Promise.all([params, searchParams]);
  const locale = raw === "en" ? "en" : "fr";
  const code = typeof sp.produit === "string" ? sp.produit : "";
  const listingId = typeof sp.annonce === "string" && /^[0-9a-f-]{36}$/i.test(sp.annonce) ? sp.annonce : undefined;
  const next = safeNextPath(typeof sp.next === "string" ? sp.next : null) ?? undefined;

  const user = await getSessionUser();
  if (!user) {
    const self = getPathname({ href: { pathname: "/paiement", query: { produit: code, ...(listingId && { annonce: listingId }), ...(next && { next }) } }, locale });
    return redirect({ href: { pathname: "/connexion", query: { next: self } }, locale });
  }

  const [product] = await db.select().from(products).where(and(eq(products.code, code), eq(products.isActive, true))).limit(1);
  if (!product) notFound();

  let listingTitle: string | null = null;
  if (product.kind === "listing_boost" || product.kind === "listing_publish") {
    if (!listingId) notFound();
    const [l] = await db.select({ title: listings.title, publisherId: listings.publisherId }).from(listings).where(eq(listings.id, listingId)).limit(1);
    if (!l || l.publisherId !== user.id) notFound();
    listingTitle = l.title;
  }

  const t = await getTranslations("Checkout");
  const price = formatXAF(product.priceXaf, locale);

  return (
    <div className="space-y-6">
      <section className="rounded-[var(--radius-card)] bg-white p-5 ring-1 ring-line">
        <p className="text-sm font-semibold text-muted">{t("summary")}</p>
        <div className="mt-1 flex items-baseline justify-between gap-4">
          <h2 className="text-lg font-bold text-ink">{locale === "en" ? product.nameEn : product.nameFr}</h2>
          <p className="font-sign-tight shrink-0 text-[1.6rem] text-forest-700">{price}</p>
        </div>
        {listingTitle && <p className="mt-1 text-sm text-muted">{t("forListing", { title: listingTitle })}</p>}
      </section>
      <CheckoutForm productCode={product.code} listingId={listingId} next={next} defaultPhone={user.phone} priceLabel={price} />
    </div>
  );
}
