"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import type { VisitState } from "@/server/actions/viewings";

type Btn = { label: string; value?: string; variant?: "primary" | "secondary" | "danger" | "ghost"; askReason?: boolean };

/** Small form for one visit decision. A button with askReason opens a reason field first. */
export function VisitAction({
  action,
  fields,
  buttons,
}: {
  action: (p: VisitState, f: FormData) => Promise<VisitState>;
  fields: Record<string, string>;
  buttons: Btn[];
}) {
  const t = useTranslations("Visits");
  const locale = useLocale();
  const [state, run, pending] = useActionState<VisitState, FormData>(action, {});
  const [asking, setAsking] = useState<Btn | null>(null);
  const cls = (b: Btn) =>
    b.variant === "danger"
      ? "inline-flex h-11 items-center rounded-[var(--radius-control)] bg-danger px-4 text-[0.95rem] font-bold text-white disabled:opacity-60"
      : b.variant === "ghost"
        ? "inline-flex h-10 items-center px-2 text-sm font-bold text-muted underline underline-offset-4"
        : buttonClasses({ variant: b.variant ?? "secondary" });

  return (
    <form action={run} className="space-y-2">
      <input type="hidden" name="locale" value={locale} />
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {asking ? (
        <div className="space-y-2">
          <label className="block text-sm font-bold text-ink">
            {t("reasonLabel")}
            <input name="reason" maxLength={200} autoFocus className="mt-1 h-10 w-full rounded-[var(--radius-control)] bg-white px-3 font-normal ring-2 ring-line outline-none focus:ring-forest-500" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" name="do" value={asking.value} disabled={pending} className={cls(asking)}>{asking.label}</button>
            <button type="button" onClick={() => setAsking(null)} className={cls({ label: "", variant: "ghost" })}>{t("back")}</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {buttons.map((b) =>
            b.askReason ? (
              <button key={b.label} type="button" onClick={() => setAsking(b)} className={cls(b)}>{b.label}</button>
            ) : (
              <button key={b.label} type="submit" name="do" value={b.value} disabled={pending} className={cls(b)}>{b.label}</button>
            ),
          )}
        </div>
      )}
      {state.error && <p role="alert" className="text-sm font-medium text-danger">{t(`errors.${state.error}` as "errors.generic")}</p>}
      {state.ok && <p role="status" className="text-sm font-semibold text-forest-500">{t(`done.${state.ok}` as "done.booked")}</p>}
    </form>
  );
}
