import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { ActionForm } from "@/components/admin/action-form";
import { AdminNav } from "@/components/admin/admin-nav";
import { Container } from "@/components/ui/primitives";
import { requireStaff } from "@/components/verification/staff-gate";
import { getPathname } from "@/i18n/navigation";
import { formatPhone } from "@/lib/phone";
import { kycDecisionAction } from "@/server/actions/admin";
import { kycQueue } from "@/server/services/kyc";

export const metadata: Metadata = { robots: { index: false } };

export default function AdminKycPage({ params }: PageProps<"/[locale]/admin/identite">) {
  return (
    <Container className="py-8 sm:py-12">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Body params={params} />
      </Suspense>
    </Container>
  );
}

async function Body({ params }: { params: PageProps<"/[locale]/admin/identite">["params"] }) {
  await connection();
  const locale = (await params).locale === "en" ? "en" : "fr";
  const me = await requireStaff(locale, getPathname({ href: "/admin/identite", locale }), ["admin"]);
  const [t, tk, format, queue] = await Promise.all([getTranslations("Admin"), getTranslations("Kyc"), getFormatter(), kycQueue(me.id)]);
  return (
    <div className="space-y-6">
      <h1 className="font-sign text-[2.2rem] text-ink sm:text-[2.8rem]">{t("tabs.kyc")}</h1>
      <AdminNav current="/admin/identite" />
      <p className="text-sm text-muted">{t("kycHint")}</p>
      {queue.length === 0 && <p className="rounded-[var(--radius-card)] bg-mist p-5 text-muted">{t("kycEmpty")}</p>}
      <ul className="space-y-4">
        {queue.map(({ s, name, phone }) => (
          <li key={s.id} className="space-y-3 rounded-[var(--radius-card)] bg-white p-5 ring-1 ring-line">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-bold text-ink">{name ?? "—"} · {formatPhone(phone)}</p>
              <p className="text-sm text-muted">{format.dateTime(s.createdAt, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
            </div>
            <p className="text-sm text-ink">
              {tk(`types.${s.idType}`)} · {t("last4", { digits: s.idNumberLast4 })}{s.agencyName ? ` · ${s.agencyName}` : ""}
            </p>
            <ul className="grid gap-2 sm:grid-cols-3">
              {[["front", s.idFrontKey], ["back", s.idBackKey], ["selfie", s.selfieKey]].filter(([, k]) => k).map(([slot, key]) => (
                <li key={slot}>
                  <a href={`/api/media/${key}`} target="_blank" rel="noopener noreferrer" className="block">
                    {/* eslint-disable-next-line @next/next/no-img-element -- private document served with auth */}
                    <img src={`/api/media/${key}`} alt={tk(`photos.${slot}` as "photos.front")} className="aspect-[4/3] w-full rounded-[var(--radius-control)] bg-mist object-cover" />
                    <span className="mt-1 block text-xs font-bold text-muted">{tk(`photos.${slot}` as "photos.front")}</span>
                  </a>
                </li>
              ))}
            </ul>
            <ActionForm
              action={kycDecisionAction}
              fields={{ submissionId: s.id }}
              reasonLabel={t("kycReason")}
              buttons={[
                { label: t("kycApprove"), name: "decision", value: "approve", variant: "primary" },
                { label: t("kycReject"), name: "decision", value: "reject", variant: "danger" },
              ]}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
