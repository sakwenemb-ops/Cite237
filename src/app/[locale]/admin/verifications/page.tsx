import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { AdminNav } from "@/components/admin/admin-nav";
import { AssignForm } from "@/components/verification/assign-form";
import { requireStaff } from "@/components/verification/staff-gate";
import { Container } from "@/components/ui/primitives";
import { getPathname, Link } from "@/i18n/navigation";
import { adminQueue, listVerifiers } from "@/server/services/verification";

export const metadata: Metadata = { robots: { index: false } };

export default function AdminVerificationsPage({ params }: PageProps<"/[locale]/admin/verifications">) {
  return (
    <Container className="py-8 sm:py-12">
      <Suspense fallback={<div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Queue params={params} />
      </Suspense>
    </Container>
  );
}

async function Queue({ params }: { params: PageProps<"/[locale]/admin/verifications">["params"] }) {
  await connection();
  const { locale: raw } = await params;
  const locale = raw === "en" ? "en" : "fr";
  const admin = await requireStaff(locale, getPathname({ href: "/admin/verifications", locale }), ["admin"]);
  const [t, format, queue, verifiers] = await Promise.all([getTranslations("Verify"), getFormatter(), adminQueue(admin.id), listVerifiers()]);
  const groups = (["submitted", "requested", "assigned"] as const).map((s) => ({ status: s, items: queue.filter((q) => q.status === s) }));

  return (
    <div className="space-y-8">
      <h1 className="font-sign text-[2.2rem] text-ink sm:text-[2.8rem]">{t("queueTitle")}</h1>
      <AdminNav current="/admin/verifications" />
      {queue.length === 0 && <p className="rounded-[var(--radius-card)] bg-mist p-6 text-muted">{t("queueEmpty")}</p>}
      {groups.filter((g) => g.items.length).map((g) => (
        <section key={g.status} className="space-y-3" aria-labelledby={`g-${g.status}`}>
          <h2 id={`g-${g.status}`} className="text-lg font-bold text-ink">{t(`status.${g.status}`)} ({g.items.length})</h2>
          <ul className="space-y-3">
            {g.items.map((q) => (
              <li key={q.id} className="space-y-2 rounded-[var(--radius-card)] bg-white p-4 ring-1 ring-line">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-bold text-ink">{q.title}</p>
                  <p className="text-sm text-muted">{format.dateTime(q.createdAt, { day: "numeric", month: "short" })}</p>
                </div>
                <p className="text-sm text-muted">
                  {q.neighbourhood}{q.landmark ? ` — ${q.landmark}` : ""} · {t("owner")} : {q.ownerName ?? "—"}
                  {q.verifierName ? ` · ${q.verifierName}` : ""}
                </p>
                {g.status === "submitted" ? (
                  <Link href={{ pathname: "/verifications/[taskId]", params: { taskId: q.id } }} className="inline-block font-bold text-forest-700 underline underline-offset-4">
                    {t("review")}
                  </Link>
                ) : (
                  <AssignForm taskId={q.id} verifiers={verifiers} current={q.assignedVerifierId} />
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
