"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { addSlotAction, type VisitState } from "@/server/actions/viewings";

const TIMES = Array.from({ length: (19 - 6) * 2 + 1 }, (_, i) => `${String(6 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);

/** Owner: offer a time for visits. Dates are Yaoundé dates; min/max computed by the server page. */
export function AddSlotForm({ listingId, minDate, maxDate }: { listingId: string; minDate: string; maxDate: string }) {
  const t = useTranslations("Visits");
  const locale = useLocale();
  const [state, run, pending] = useActionState<VisitState, FormData>(addSlotAction, {});
  const field = "h-12 w-full rounded-[var(--radius-control)] bg-white px-3 ring-2 ring-line outline-none focus:ring-forest-500";
  return (
    <form action={run} className="space-y-3 rounded-[var(--radius-control)] bg-mist p-4">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="listingId" value={listingId} />
      <div className="grid grid-cols-2 gap-3">
        <label className="col-span-2 block text-sm font-bold text-ink sm:col-span-1">
          {t("date")}
          <input type="date" name="date" required min={minDate} max={maxDate} defaultValue={minDate} className={`mt-1 ${field}`} />
        </label>
        <label className="block text-sm font-bold text-ink">
          {t("time")}
          <select name="time" defaultValue="10:00" className={`mt-1 ${field}`}>
            {TIMES.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </label>
        <label className="block text-sm font-bold text-ink">
          {t("duration")}
          <select name="duration" defaultValue="60" className={`mt-1 ${field}`}>
            {[30, 60, 90, 120].map((d) => <option key={d} value={d}>{t("minutes", { count: d })}</option>)}
          </select>
        </label>
        <label className="block text-sm font-bold text-ink">
          {t("capacity")}
          <select name="capacity" defaultValue="3" className={`mt-1 ${field}`}>
            {[1, 2, 3, 4, 5, 6, 8, 10].map((c) => <option key={c} value={c}>{t("people", { count: c })}</option>)}
          </select>
        </label>
      </div>
      <button type="submit" disabled={pending} className={buttonClasses({ variant: "primary", className: "w-full" })}>{t("addSlot")}</button>
      {state.error && <p role="alert" className="text-sm font-medium text-danger">{t(`errors.${state.error}` as "errors.generic")}</p>}
      {state.ok && <p role="status" className="text-sm font-semibold text-forest-500">{t("done.slotAdded")}</p>}
    </form>
  );
}
