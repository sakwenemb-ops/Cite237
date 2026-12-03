import type { Metadata } from "next";
import { Suspense } from "react";
import { LegalPage } from "@/components/legal-page";
import { legalDoc } from "@/content/legal";

export async function generateMetadata({ params }: PageProps<"/[locale]/conditions">): Promise<Metadata> {
  const locale = (await params).locale === "en" ? "en" : "fr";
  return { title: `${legalDoc(locale, "terms").title} — Cite237` };
}

export default async function Page({ params }: PageProps<"/[locale]/conditions">) {
  const locale = (await params).locale === "en" ? "en" : "fr";
  return (
    <Suspense fallback={<div className="mx-auto my-10 h-96 max-w-3xl animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
      <LegalPage locale={locale} which="terms" />
    </Suspense>
  );
}
