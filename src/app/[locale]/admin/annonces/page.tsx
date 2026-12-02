import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { connection } from "next/server";
import { Suspense } from "react";
import { ActionForm } from "@/components/admin/action-form";
import { AdminNav } from "@/components/admin/admin-nav";
import { Container } from "@/components/ui/primitives";
import { requireStaff } from "@/components/verification/staff-gate";
import { getPathname, Link } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { listingDecisionAction, photoDecisionAction } from "@/server/actions/admin";
import { moderationQueue } from "@/server/services/admin";

export const metadata: Metadata = { robots: { index: false } };

export default function AdminListings({ params }: PageProps<"/[locale]/admin/annonces">) {
  return (
    <Container className="py-8 sm:py-12">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Queue params={params} />
      </Suspense>
    </Container>
  );
}

async function Queue({ params }: { params: PageProps<"/[locale]/admin/annonces">["params"] }) {
  await connection();
  const locale = (await params).locale === "en" ? "en" : "fr";
  const me = await requireStaff(locale, getPathname({ href: "/admin/annonces", locale }), ["admin"]);
  const [t, q] = await Promise.all([getTranslations("Admin"), moderationQueue(me.id)]);
  const box = "space-y-3 rounded-[var(--radius-card)] bg-white p-5 ring-1 ring-line";

  return (
    <div className="space-y-8">
      <h1 className="font-sign text-[2.2rem] text-ink sm:text-[2.8rem]">{t("tabs.listings")}</h1>
      <AdminNav current="/admin/annonces" />

      <section aria-labelledby="held" className="space-y-3">
        <h2 id="held" className="text-lg font-bold text-ink">{t("heldTitle", { count: q.held.length })}</h2>
        <p className="text-sm text-muted">{t("heldHint")}</p>
        {q.held.length === 0 && <p className="rounded-[var(--radius-card)] bg-mist p-5 text-muted">{t("nothingHeld")}</p>}
        <ul className="space-y-3">
          {q.held.map((l) => (
            <li key={l.id} className={box}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link href={{ pathname: "/logement/[id]", params: { id: l.id } }} className="font-bold text-ink underline-offset-4 hover:underline">{l.title}</Link>
                <span className="font-sign-tight text-ink">{formatXAF(l.rentMonthly, locale)}</span>
              </div>
              <p className="text-sm text-muted">
                {l.neighbourhood} · {l.publisherName ?? "—"} ({l.publisherPhone}) · <span className="font-bold text-danger">{t("strikes", { count: l.strikes })}</span>
              </p>
              <p className="line-clamp-3 text-sm text-ink">{l.description}</p>
              {l.violations.length > 0 && (
                <ul className="space-y-1 rounded-[var(--radius-control)] bg-red-50 p-3 text-sm">
                  {l.violations.map((v, i) => (
                    <li key={i}><span className="font-bold">{v.rule}</span> ({v.field}) : <code>{v.excerpt}</code></li>
                  ))}
                </ul>
              )}
              <ActionForm
                action={listingDecisionAction}
                fields={{ listingId: l.id }}
                reasonLabel={t("blockReason")}
                buttons={[
                  { label: t("approveListing"), name: "decision", value: "approve", variant: "primary" },
                  { label: t("blockListing"), name: "decision", value: "block", variant: "danger" },
                ]}
              />
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="photos" className="space-y-3">
        <h2 id="photos" className="text-lg font-bold text-ink">{t("photosTitle", { count: q.photos.length })}</h2>
        <p className="text-sm text-muted">{t("photosHint")}</p>
        {q.photos.length === 0 && <p className="rounded-[var(--radius-card)] bg-mist p-5 text-muted">{t("nothingFlagged")}</p>}
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {q.photos.map((p) => (
            <li key={p.id} className={box}>
              {/* eslint-disable-next-line @next/next/no-img-element -- admin-only, served with auth */}
              <img src={`/api/media/${p.storageKey}`} alt="" className="aspect-[4/3] w-full rounded-[var(--radius-control)] bg-mist object-cover" />
              <p className="text-sm font-bold text-ink">{p.listingTitle}</p>
              {p.ocrText && <p className="text-sm text-muted">{t("textFound")} : <code>{p.ocrText.slice(0, 120)}</code></p>}
              <ActionForm
                action={photoDecisionAction}
                fields={{ mediaId: p.id }}
                buttons={[
                  { label: t("photoOk"), name: "decision", value: "clean", variant: "primary" },
                  { label: t("photoReject"), name: "decision", value: "rejected", variant: "danger" },
                ]}
              />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
