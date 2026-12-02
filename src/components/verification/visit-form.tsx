"use client";

import { useLocale, useTranslations } from "next-intl";
import { type ReactNode, useActionState, useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { submitVisitAction, type VState } from "@/server/actions/verification";

type Check = { key: string; critical: boolean };
type Fix = { lat: number; lng: number; accuracy: number };

export function VisitForm({ taskId, checklist, goodAccuracyM, photos }: { taskId: string; checklist: Check[]; goodAccuracyM: number; photos: ReactNode }) {
  const t = useTranslations("Verify");
  const locale = useLocale();
  const [state, action, pending] = useActionState<VState, FormData>(submitVisitAction, {});
  const [fix, setFix] = useState<Fix | null>(null);
  const [gpsError, setGpsError] = useState(false);
  const [locating, setLocating] = useState(false);

  function locate() {
    setLocating(true);
    setGpsError(false);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setFix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) });
        setLocating(false);
      },
      () => {
        setGpsError(true);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  }

  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="lat" value={fix?.lat ?? ""} />
      <input type="hidden" name="lng" value={fix?.lng ?? ""} />
      <input type="hidden" name="accuracy" value={fix?.accuracy ?? ""} />

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-ink">1. {t("step1")}</h2>
        <button type="button" onClick={locate} disabled={locating} className={buttonClasses({ variant: fix ? "secondary" : "primary" })}>
          {t("captureGps")}
        </button>
        {fix && (
          <p role="status" className={`text-sm font-semibold ${fix.accuracy > goodAccuracyM ? "text-danger" : "text-forest-500"}`}>
            {fix.accuracy > goodAccuracyM
              ? t("gpsPoor", { accuracy: fix.accuracy })
              : t("gpsOk", { lat: fix.lat.toFixed(5), lng: fix.lng.toFixed(5), accuracy: fix.accuracy })}
          </p>
        )}
        {gpsError && <p role="alert" className="text-sm text-danger">{t("gpsDenied")}</p>}
      </section>

      {photos}

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-ink">3. {t("step3")}</h2>
        {checklist.map((c) => (
          <fieldset key={c.key} className="rounded-[var(--radius-control)] bg-white p-4 ring-1 ring-line">
            <legend className="sr-only">{t(`checks.${c.key}` as "checks.water")}</legend>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-semibold text-ink">
                {t(`checks.${c.key}` as "checks.water")}
                {c.critical && <span className="ml-2 rounded-full bg-taxi-100 px-2 py-0.5 text-xs font-bold text-ink">{t("critical")}</span>}
              </p>
              <div className="flex gap-2">
                {(["yes", "no"] as const).map((v) => (
                  <label key={v} className="cursor-pointer">
                    <input type="radio" name={`check_${c.key}`} value={v} required className="peer sr-only" />
                    <span
                      className={`inline-flex h-10 min-w-14 items-center justify-center rounded-full px-4 text-sm font-bold ring-2 ring-line peer-focus-visible:outline peer-focus-visible:outline-3 peer-focus-visible:outline-taxi-400 ${
                        v === "yes" ? "peer-checked:bg-forest-700 peer-checked:text-white peer-checked:ring-forest-700" : "peer-checked:bg-danger peer-checked:text-white peer-checked:ring-danger"
                      }`}
                    >
                      {t(v)}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </fieldset>
        ))}
      </section>

      <div className="space-y-1.5">
        <label htmlFor="notes" className="block font-bold text-ink">{t("notes")}</label>
        <textarea id="notes" name="notes" rows={3} maxLength={1000} className="w-full rounded-[var(--radius-control)] bg-white px-4 py-3 ring-2 ring-line outline-none focus:ring-forest-500" />
      </div>

      {state.error && <p role="alert" className="rounded-[var(--radius-control)] bg-red-50 px-4 py-3 text-sm font-medium text-danger">{t(`errors.${state.error}` as "errors.generic")}</p>}
      <button type="submit" disabled={pending || !fix} className={buttonClasses({ variant: "gold", size: "lg", className: "w-full" })}>{t("submit")}</button>
    </form>
  );
}
