import { asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { locale as rootLocale } from "next/root-params";
import { Suspense } from "react";
import { CheckIcon } from "@/components/ui/icons";
import { buttonClasses } from "@/components/ui/button";
import { Container, SkeletonCards } from "@/components/ui/primitives";
import { Link } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { db } from "@/server/db";
import { products } from "@/server/db/schema";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations({ locale: (await rootLocale()) as "fr" | "en", namespace: "Pricing" });
  return { title: t("title") };
}

export default function PricingPage() {
  const t = useTranslations("Pricing");
  return (
    <Container className="space-y-12 pt-10 sm:pt-14">
      <header className="space-y-4">
        <h1 className="font-sign max-w-[16ch] text-[2.3rem] text-ink sm:text-[3.4rem]">{t("title")}</h1>
        <p className="max-w-[52ch] text-lg text-muted">{t("subtitle")}</p>
        <p className="inline-flex items-center gap-2 rounded-full bg-forest-50 px-4 py-2 text-sm font-bold text-forest-700">
          <CheckIcon /> {t("free")}
        </p>
      </header>
      <Suspense fallback={<SkeletonCards label={t("loading")} />}>
        <PriceList />
      </Suspense>
    </Container>
  );
}

type Product = typeof products.$inferSelect;

async function PriceList() {
  await connection();
  const [t, locale, rows] = await Promise.all([
    getTranslations("Pricing"),
    rootLocale(),
    db.select().from(products).where(eq(products.isActive, true)).orderBy(asc(products.sortOrder)),
  ]);
  const lang = locale === "en" ? "en" : "fr";
  const groups: { title: string; items: Product[] }[] = [
    { title: t("tenants"), items: rows.filter((p) => p.kind === "contact_single" || p.kind === "contact_pass") },
    { title: t("publishing"), items: rows.filter((p) => p.kind === "listing_publish") },
    { title: t("boosts"), items: rows.filter((p) => p.kind === "listing_boost") },
    { title: t("plans"), items: rows.filter((p) => p.kind === "subscription") },
  ];

  const details = (p: Product): string[] => {
    const out: string[] = [];
    if (p.creditQuantity) out.push(t("contacts", { count: p.creditQuantity }));
    if (p.durationDays) out.push(t("days", { count: p.durationDays }));
    const f = p.features;
    if (p.kind === "subscription") {
      out.push(f.maxActiveListings == null ? t("unlimitedListings") : t("maxListings", { count: f.maxActiveListings }));
      if (f.verifiedBadge) out.push(t("verifiedBadge"));
      if (f.analytics) out.push(t("analytics"));
      if (f.prioritySupport) out.push(t("prioritySupport"));
    }
    return out;
  };

  const perUnit = (p: Product): string | null => {
    if (p.creditQuantity && p.creditQuantity > 1) return t("perContact", { price: formatXAF(Math.round(p.priceXaf / p.creditQuantity), lang) });
    if (p.durationDays && p.kind !== "subscription") return t("perDay", { price: formatXAF(Math.round(p.priceXaf / p.durationDays), lang) });
    return null;
  };

  return (
    <div className="space-y-14">
      {groups.map((g) => (
        <section key={g.title} className="space-y-5">
          <h2 className="font-sign text-[1.6rem] text-ink sm:text-[2rem]">{g.title}</h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {g.items.map((p) => {
              const top = p.features.verifiedBadge === true; // Pro Agent tier gets the dark card
              return (
                <li key={p.code}>
                  <article
                    className={`flex h-full flex-col gap-4 rounded-[var(--radius-card)] p-5 ${
                      top ? "bg-forest-900 text-white" : "bg-white ring-1 ring-line"
                    }`}
                  >
                    <h3 className={`text-base font-bold ${top ? "text-white" : "text-ink"}`}>{lang === "en" ? p.nameEn : p.nameFr}</h3>
                    <div>
                      {p.regularPriceXaf && p.regularPriceXaf > p.priceXaf && (
                        <p className="flex flex-wrap items-center gap-2 text-sm">
                          <s className={top ? "text-forest-300" : "text-muted"}>{formatXAF(p.regularPriceXaf, lang)}</s>
                          <span className="rounded-full bg-taxi-400 px-2 py-0.5 text-xs font-bold text-ink">{t("launchOffer")}</span>
                        </p>
                      )}
                      <p className={`font-sign-tight mt-1 text-[2rem] leading-tight ${top ? "text-taxi-400" : "text-forest-700"}`}>
                        {formatXAF(p.priceXaf, lang)}
                      </p>
                      {perUnit(p) && <p className={`text-sm ${top ? "text-forest-100" : "text-muted"}`}>{perUnit(p)}</p>}
                    </div>
                    <ul className={`mt-auto space-y-1.5 border-t pt-4 text-sm ${top ? "border-white/15 text-forest-100" : "border-line text-muted"}`}>
                      {details(p).map((d) => (
                        <li key={d} className="flex items-start gap-2">
                          <CheckIcon className={`mt-0.5 size-4 shrink-0 ${top ? "text-taxi-400" : "text-forest-500"}`} /> {d}
                        </li>
                      ))}
                    </ul>
                    {p.kind === "listing_boost" || p.kind === "listing_publish" ? (
                      <p className="text-xs font-semibold text-muted">{p.kind === "listing_boost" ? t("boostFromListing") : t("publishFromListing")}</p>
                    ) : (
                      <Link
                        href={{ pathname: "/paiement", query: { produit: p.code } }}
                        className={buttonClasses({ variant: top ? "gold" : "secondary", className: "w-full" })}
                      >
                        {t("buy")}
                      </Link>
                    )}
                  </article>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <p className="text-sm text-muted">{t("pay")}</p>
    </div>
  );
}
