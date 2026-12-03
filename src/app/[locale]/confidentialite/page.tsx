import type { Metadata } from "next";
import { Suspense } from "react";
import { LegalPage } from "@/components/legal-page";
import { legalDoc } from "@/content/legal";

export async function generateMetadata({ params }: PageProps<"/[locale]/confidentialite">): Promise<Metadata> {
  const locale = (await params).locale === "en" ? "en" : "fr";
  return { title: `${legalDoc(locale, "privacy").title} — Cite237` };
}

export default async function Page({ params }: PageProps<"/[locale]/confidentialite">) {
  const locale = (await params).locale === "en" ? "en" : "fr";
  return (
    <Suspense fallback={<div className="mx-auto my-10 h-96 max-w-3xl animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
      <LegalPage locale={locale} which="privacy" />
    </Suspense>
  );
}
