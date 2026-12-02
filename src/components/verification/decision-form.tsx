"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { decideAction, type VState } from "@/server/actions/verification";

export function DecisionForm({ taskId, approvable }: { taskId: string; approvable: boolean }) {
  const t = useTranslations("Verify");
  const locale = useLocale();
  const [state, action, pending] = useActionState<VState, FormData>(decideAction, {});
  return (
    <div className="space-y-4">
      {!approvable && <p className="rounded-[var(--radius-control)] bg-red-50 px-4 py-3 text-sm font-semibold text-danger">{t("criticalFailed")}</p>}
      <form action={action}>
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="taskId" value={taskId} />
        <input type="hidden" name="decision" value="approve" />
        <button type="submit" disabled={pending || !approvable} className={buttonClasses({ variant: "primary", size: "lg", className: "w-full" })}>{t("approve")}</button>
      </form>
      <form action={action} className="space-y-2">
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="taskId" value={taskId} />
        <input type="hidden" name="decision" value="reject" />
        <label htmlFor="reason" className="block text-sm font-bold text-ink">{t("reason")}</label>
        <textarea id="reason" name="reason" rows={2} maxLength={500} className="w-full rounded-[var(--radius-control)] bg-white px-3 py-2 ring-2 ring-line outline-none focus:ring-forest-500" />
        <button type="submit" disabled={pending} className={buttonClasses({ variant: "secondary", className: "w-full" })}>{t("reject")}</button>
      </form>
      {state.error && <p role="alert" className="text-sm font-medium text-danger">{t(`errors.${state.error}` as "errors.generic")}</p>}
      {state.ok && <p role="status" className="text-sm font-semibold text-forest-500">{t("decided")}</p>}
    </div>
  );
}
