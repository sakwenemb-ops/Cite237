"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { assignAction, type VState } from "@/server/actions/verification";

export function AssignForm({ taskId, verifiers, current }: { taskId: string; verifiers: { id: string; name: string | null; phone: string }[]; current: string | null }) {
  const t = useTranslations("Verify");
  const locale = useLocale();
  const [state, action, pending] = useActionState<VState, FormData>(assignAction, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="taskId" value={taskId} />
      <label className="sr-only" htmlFor={`v-${taskId}`}>{t("assignTo")}</label>
      <select id={`v-${taskId}`} name="verifierId" defaultValue={current ?? ""} className="h-10 rounded-[var(--radius-control)] bg-white px-3 text-sm ring-2 ring-line">
        <option value="" disabled>{t("chooseVerifier")}</option>
        {verifiers.map((v) => (
          <option key={v.id} value={v.id}>{v.name ?? v.phone}</option>
        ))}
      </select>
      <button type="submit" disabled={pending} className={buttonClasses({ variant: "secondary", className: "h-10 text-sm" })}>{t("assign")}</button>
      {state.error && <p role="alert" className="w-full text-sm text-danger">{t(`errors.${state.error}` as "errors.generic")}</p>}
    </form>
  );
}
