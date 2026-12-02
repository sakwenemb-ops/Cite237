import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { PhotoUploader } from "@/components/publisher/photo-uploader";
import { buttonClasses } from "@/components/ui/button";
import { Container } from "@/components/ui/primitives";
import { DecisionForm } from "@/components/verification/decision-form";
import { requireStaff } from "@/components/verification/staff-gate";
import { VisitForm } from "@/components/verification/visit-form";
import { getPathname, Link } from "@/i18n/navigation";
import { formatXAF } from "@/lib/money";
import { canApprove, CHECKLIST, isComplete, VERIFICATION_POLICY } from "@/server/domain/verification";
import { AppError } from "@/server/errors";
import { taskForStaff } from "@/server/services/verification";

export const metadata: Metadata = { robots: { index: false } };

export default function TaskPage({ params }: PageProps<"/[locale]/verifications/[taskId]">) {
  return (
    <Container className="max-w-3xl py-8 sm:py-12">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-[var(--radius-card)] bg-mist" />}>
        <Task params={params} />
      </Suspense>
    </Container>
  );
}

async function Task({ params }: { params: PageProps<"/[locale]/verifications/[taskId]">["params"] }) {
  await connection();
  const { locale: raw, taskId } = await params;
  const locale = raw === "en" ? "en" : "fr";
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) notFound();
  const me = await requireStaff(locale, getPathname({ href: { pathname: "/verifications/[taskId]", params: { taskId } }, locale }), ["admin", "verifier"]);

  let data;
  try {
    data = await taskForStaff(me.id, taskId);
  } catch (err) {
    if (err instanceof AppError && err.code === "not_found") notFound();
    throw err;
  }
  const { task, info, checks, photos, isAdmin } = data;
  const [t, tl, format] = await Promise.all([getTranslations("Verify"), getTranslations("Listing"), getFormatter()]);
  const d = info.ownerPhone.replace(/^\+237/, "");
  const phoneDisplay = `+237 ${d[0]} ${d.slice(1, 3)} ${d.slice(3, 5)} ${d.slice(5, 7)} ${d.slice(7, 9)}`;
  const answers = Object.fromEntries(checks.map((c) => [c.itemKey, { passed: c.passed }]));
  const box = "space-y-3 rounded-[var(--radius-card)] bg-white p-5 ring-1 ring-line";

  return (
    <div className="space-y-6">
      <Link href={isAdmin ? "/admin/verifications" : "/verifications"} className="text-sm font-bold text-forest-500 underline-offset-4 hover:underline">
        ← {isAdmin ? t("queueTitle") : t("visitsTitle")}
      </Link>
      <header className="space-y-1">
        <p className="text-sm font-bold text-muted">{t(`status.${task.status}`)}</p>
        <h1 className="font-sign text-[1.9rem] text-ink">{task.visitedAt ? t("reviewTitle") : t("visitTitle")}</h1>
      </header>

      <section className={box}>
        <h2 className="text-lg font-bold text-ink">{info.title}</h2>
        <p className="text-muted">
          {tl(`types.${info.propertyType}` as "types.apartment")}
          {info.bedrooms > 0 ? ` · ${tl("bedrooms", { count: info.bedrooms })}` : ""} · {formatXAF(info.rentMonthly, locale)} {tl("perMonth")}
        </p>
        <p><span className="font-bold text-ink">{t("address")} :</span> {info.neighbourhood}{info.landmark ? ` — ${info.landmark}` : ""}</p>
        <div className="flex flex-wrap items-center gap-3">
          <p><span className="font-bold text-ink">{t("owner")} :</span> {info.ownerName ?? "—"} · {phoneDisplay}</p>
          <a href={`tel:${info.ownerPhone}`} className={buttonClasses({ variant: "secondary", className: "h-10 text-sm" })}>{t("call")}</a>
        </div>
      </section>

      {/* Verifier: run the visit */}
      {!isAdmin && task.status === "assigned" && (
        <VisitForm
          taskId={taskId}
          checklist={CHECKLIST.map((c) => ({ key: c.key, critical: c.critical }))}
          goodAccuracyM={VERIFICATION_POLICY.goodAccuracyM}
          photos={
            <section className={box} aria-labelledby="evidence">
              <h2 id="evidence" className="text-lg font-bold text-ink">2. {t("step2")}</h2>
              <p className="text-sm text-muted">{t("photosHint")}</p>
              <EvidenceGrid photos={photos} />
              <PhotoUploader listingId={taskId} endpoint={`/api/verifications/${taskId}/photos`} remaining={VERIFICATION_POLICY.maxEvidencePhotos - photos.length} capture />
            </section>
          }
        />
      )}
      {!isAdmin && task.status === "submitted" && <p role="status" className="rounded-[var(--radius-card)] bg-forest-50 p-5 font-semibold text-forest-900">{t("submitted_ok")}</p>}

      {/* Admin: review the report */}
      {task.visitedAt && (
        <section className={box} aria-labelledby="report">
          <h2 id="report" className="text-lg font-bold text-ink">{t("visitedAt", { date: format.dateTime(task.visitedAt, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) })}</h2>
          <ul className="divide-y divide-line">
            {CHECKLIST.map((c) => {
              const a = answers[c.key];
              return (
                <li key={c.key} className="flex items-center justify-between gap-3 py-2">
                  <span className="text-ink">
                    {t(`checks.${c.key}` as "checks.water")}
                    {c.critical && <span className="ml-2 rounded-full bg-taxi-100 px-2 py-0.5 text-xs font-bold text-ink">{t("critical")}</span>}
                  </span>
                  <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-bold ${a?.passed ? "bg-forest-700 text-white" : "bg-danger text-white"}`}>{a?.passed ? t("yes") : t("no")}</span>
                </li>
              );
            })}
          </ul>
          {task.notes && <p className="rounded-[var(--radius-control)] bg-mist p-3 text-ink">{task.notes}</p>}
          <p className="text-sm">
            <span className="font-bold text-ink">{t("gps")} :</span> {task.visitLat}, {task.visitLng} (±{task.visitAccuracyM} m) ·{" "}
            <a className="font-bold text-forest-700 underline" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/?mlat=${task.visitLat}&mlon=${task.visitLng}#map=18/${task.visitLat}/${task.visitLng}`}>
              {t("openMap")}
            </a>
          </p>
          <EvidenceGrid photos={photos} />
        </section>
      )}
      {isAdmin && task.status === "submitted" && (
        <section className={box}>
          <DecisionForm taskId={taskId} approvable={isComplete(answers) && canApprove(answers)} />
        </section>
      )}
    </div>
  );
}

function EvidenceGrid({ photos }: { photos: { id: string; storageKey: string; width: number | null; height: number | null }[] }) {
  if (!photos.length) return null;
  return (
    <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {photos.map((p) => (
        <li key={p.id}>
          {/* eslint-disable-next-line @next/next/no-img-element -- private evidence served with auth */}
          <img src={`/api/media/${p.storageKey}`} alt="" width={p.width ?? 400} height={p.height ?? 300} className="aspect-[4/3] w-full rounded-[var(--radius-control)] bg-mist object-cover" />
        </li>
      ))}
    </ul>
  );
}
