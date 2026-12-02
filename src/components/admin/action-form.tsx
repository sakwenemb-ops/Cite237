"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { buttonClasses } from "@/components/ui/button";
import type { AState } from "@/server/actions/admin";

type Btn = { label: string; name?: string; value?: string; variant?: "primary" | "secondary" | "danger" };

/** One small form per admin decision: hidden ids, optional reason, one or more buttons, inline result. */
export function ActionForm({
  action,
  fields,
  buttons,
  reasonLabel,
}: {
  action: (p: AState, f: FormData) => Promise<AState>;
  fields: Record<string, string>;
  buttons: Btn[];
  reasonLabel?: string;
}) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const [state, run, pending] = useActionState<AState, FormData>(action, {});
  const reasonId = `r-${Object.values(fields).join("-")}`;
  return (
    <form action={run} className="space-y-2">
      <input type="hidden" name="locale" value={locale} />
      {Object.entries(fields).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {reasonLabel && (
        <div>
          <label htmlFor={reasonId} className="mb-1 block text-sm font-bold text-ink">{reasonLabel}</label>
          <input id={reasonId} name="reason" maxLength={300} className="h-10 w-full rounded-[var(--radius-control)] bg-white px-3 ring-2 ring-line outline-none focus:ring-forest-500" />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {buttons.map((b) => (
          <button
            key={b.label}
            type="submit"
            name={b.name}
            value={b.value}
            disabled={pending}
            className={
              b.variant === "danger"
                ? "inline-flex h-10 items-center rounded-full bg-danger px-4 text-sm font-bold text-white disabled:opacity-60"
                : buttonClasses({ variant: b.variant ?? "secondary", className: "h-10 text-sm" })
            }
          >
            {b.label}
          </button>
        ))}
      </div>
      {state.error && <p role="alert" className="text-sm font-medium text-danger">{t(`errors.${state.error}` as "errors.generic")}</p>}
      {state.ok && <p role="status" className="text-sm font-semibold text-forest-500">{t(`done.${state.ok}` as "done.approved")}</p>}
    </form>
  );
}
