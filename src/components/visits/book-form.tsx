"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { bookAction, type VisitState } from "@/server/actions/viewings";

type Day = { label: string; slots: { id: string; label: string; remainingLabel: string }[] };

/** House hunter: pick a time, add a note, choose WhatsApp or SMS. */
export function BookForm({ days, channel, phoneLabel }: { days: Day[]; channel: "whatsapp" | "sms"; phoneLabel: string }) {
  const t = useTranslations("Visits");
  const locale = useLocale();
  const [state, run, pending] = useActionState<VisitState, FormData>(bookAction, {});
  const pill =
    "flex h-11 cursor-pointer flex-col items-center justify-center rounded-[var(--radius-control)] bg-white px-3 ring-2 ring-line peer-checked:bg-forest-700 peer-checked:text-white peer-checked:ring-forest-700 peer-focus-visible:outline peer-focus-visible:outline-3 peer-focus-visible:outline-taxi-400";
  return (
    <form action={run} className="space-y-4">
      <input type="hidden" name="locale" value={locale} />
      <fieldset className="space-y-3">
        <legend className="mb-1 text-sm font-bold text-ink">{t("pickTime")}</legend>
        {days.map((d) => (
          <div key={d.label}>
            <p className="mb-1.5 text-sm font-semibold text-muted first-letter:uppercase">{d.label}</p>
            <div className="grid grid-cols-3 gap-2">
              {d.slots.map((s) => (
                <label key={s.id} title={s.remainingLabel}>
                  <input type="radio" name="slotId" value={s.id} required className="peer sr-only" />
                  <span className={pill}>
                    <span className="text-sm font-bold">{s.label}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        ))}
      </fieldset>
      <label className="block text-sm font-bold text-ink">
        {t("note")}
        <textarea name="note" rows={2} maxLength={300} placeholder={t("notePlaceholder")} className="mt-1 w-full rounded-[var(--radius-control)] bg-white px-3 py-2 font-normal ring-2 ring-line outline-none focus:ring-forest-500" />
      </label>
      <fieldset>
        <legend className="mb-1 text-sm font-bold text-ink">{t("remindMe", { phone: phoneLabel })}</legend>
        <div className="grid grid-cols-2 gap-2">
          {(["whatsapp", "sms"] as const).map((c) => (
            <label key={c}>
              <input type="radio" name="channel" value={c} defaultChecked={channel === c} className="peer sr-only" />
              <span className={pill}><span className="text-sm font-bold">{t(`channel.${c}`)}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <button type="submit" disabled={pending} className={buttonClasses({ variant: "gold", size: "lg", className: "w-full" })}>{t("book")}</button>
      <p className="text-xs text-muted">{t("bookHint")}</p>
      {state.error && <p role="alert" className="text-sm font-medium text-danger">{t(`errors.${state.error}` as "errors.generic")}</p>}
    </form>
  );
}
