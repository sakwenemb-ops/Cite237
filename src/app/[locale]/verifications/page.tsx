import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { requireStaff } from "@/components/verification/staff-gate";
import { Container } from "@/components/ui/primitives";
import { getPathname, Link } from "@/i18n/navigation";
import { verifierAssignments } from "@/server/services/verification";

export const metadata: Metadata = { robots: { index: false } };

export default function VisitsPage({ params }: PageProps<"/[locale]/verifications">) {
  return (
    <Container className="max-w-3xl py-8 sm:py-12">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Visits params={params} />
      </Suspense>
    </Container>
  );
}

async function Visits({ params }: { params: PageProps<"/[locale]/verifications">["params"] }) {
  await connection();
  const { locale: raw } = await params;
  const locale = raw === "en" ? "en" : "fr";
  const me = await requireStaff(locale, getPathname({ href: "/verifications", locale }), ["verifier"]);
  const [t, tasks] = await Promise.all([getTranslations("Verify"), verifierAssignments(me.id)]);
  return (
    <div className="space-y-6">
      <h1 className="font-sign text-[2.2rem] text-ink">{t("visitsTitle")}</h1>
      {tasks.length === 0 ? (
        <p className="rounded-[var(--radius-card)] bg-mist p-6 text-muted">{t("visitsEmpty")}</p>
      ) : (
        <ul className="space-y-3">
          {tasks.map((v) => (
            <li key={v.id}>
              <Link href={{ pathname: "/verifications/[taskId]", params: { taskId: v.id } }} className="block space-y-1 rounded-[var(--radius-card)] bg-white p-4 ring-1 ring-line hover:ring-forest-500">
                <p className="font-bold text-ink">{v.title}</p>
                <p className="text-sm text-muted">{v.neighbourhood}{v.landmark ? ` — ${v.landmark}` : ""}</p>
                <p className="text-sm font-bold text-forest-700">{t("open")} →</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
