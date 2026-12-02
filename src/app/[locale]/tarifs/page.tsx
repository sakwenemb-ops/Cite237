import { asc, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { locale as rootLocale } from "next/root-params";
import { Suspense } from "react";
import { CheckIcon } from "@/components/ui/icons";
import { Badge, Card, Container, SectionTitle, SkeletonCards } from "@/components/ui/primitives";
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
    <Container className="space-y-10 py-10">
      <header className="space-y-2">
        <h1 className="text-3xl font-extrabold tracking-tight text-ink">{t("title")}</h1>
        <p className="text-muted">{t("subtitle")}</p>
        <p className="inline-flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-700">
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

  return (
    <div className="space-y-10">
      {groups.map((g) => (
        <section key={g.title} className="space-y-4">
          <SectionTitle>{g.title}</SectionTitle>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {g.items.map((p) => (
              <li key={p.code}>
                <Card className="flex h-full flex-col gap-3 p-5">
                  <h3 className="font-bold text-ink">{lang === "en" ? p.nameEn : p.nameFr}</h3>
                  <div>
                    {p.regularPriceXaf && p.regularPriceXaf > p.priceXaf && (
                      <div className="flex items-center gap-2">
                        <s className="text-sm text-muted">{formatXAF(p.regularPriceXaf, lang)}</s>
                        <Badge tone="gold">{t("launchOffer")}</Badge>
                      </div>
                    )}
                    <p className="text-2xl font-extrabold text-brand-700">{formatXAF(p.priceXaf, lang)}</p>
                  </div>
                  <ul className="space-y-1 text-sm text-muted">
                    {details(p).map((d) => (
                      <li key={d} className="flex items-start gap-1.5">
                        <CheckIcon className="mt-0.5 size-4 shrink-0 text-brand-600" /> {d}
                      </li>
                    ))}
                  </ul>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
