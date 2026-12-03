import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import { connection } from "next/server";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { NotPublisher, isPublisher, requirePublisherPage } from "@/components/publisher/gate";
import { ListingWizard } from "@/components/publisher/listing-wizard";
import { getPathname } from "@/i18n/navigation";
import { yaoundeNeighbourhoods } from "@/server/services/publishing";

export const metadata: Metadata = { robots: { index: false } };

export default function NewListingPage({ params }: PageProps<"/[locale]/mes-annonces/nouvelle">) {
  const t = useTranslations("Publisher");
  return (
    <AuthShell title={t("wizardTitle")} subtitle={t("wizardSubtitle")}>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-[var(--radius-card)] bg-white" />}>
        <Wizard params={params} />
      </Suspense>
    </AuthShell>
  );
}

async function Wizard({ params }: { params: PageProps<"/[locale]/mes-annonces/nouvelle">["params"] }) {
  await connection();
  const { locale: raw } = await params;
  const locale = raw === "en" ? "en" : "fr";
  const user = await requirePublisherPage(locale, getPathname({ href: "/mes-annonces/nouvelle", locale }));
  if (!isPublisher(user)) return <NotPublisher locale={locale} />;
  const d = user.phone.replace(/^\+237/, "");
  const phoneDisplay = `+237 ${d[0]} ${d.slice(1, 3)} ${d.slice(3, 5)} ${d.slice(5, 7)} ${d.slice(7, 9)}`;
  return <ListingWizard neighbourhoods={await yaoundeNeighbourhoods()} phoneDisplay={phoneDisplay} isAgent={user.role === "agent"} />;
}
