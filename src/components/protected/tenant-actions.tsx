"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { confirmMoveInAction, disputeAction, type PState } from "@/server/actions/protected";

/** While the money is held: confirm move-in (releases it) or report a problem (freezes it). */
export function TenantActions({ reference }: { reference: string }) {
  const t = useTranslations("Protected");
  const locale = useLocale();
  const [cState, confirm, confirming] = useActionState<PState, FormData>(confirmMoveInAction, {});
  const [dState, dispute, disputing] = useActionState<PState, FormData>(disputeAction, {});
  const [mode, setMode] = useState<"none" | "confirm" | "dispute">("none");
  const field = "w-full rounded-[var(--radius-control)] bg-white px-3 ring-2 ring-line outline-none focus:ring-forest-500";

  return (
    <div className="space-y-3">
      {mode === "none" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <button type="button" onClick={() => setMode("confirm")} className={buttonClasses({ variant: "primary" })}>{t("iMovedIn")}</button>
          <button type="button" onClick={() => setMode("dispute")} className={buttonClasses({ variant: "secondary" })}>{t("reportProblem")}</button>
        </div>
      )}
      {mode === "confirm" && (
        <form action={confirm} className="space-y-3 rounded-[var(--radius-control)] bg-forest-50 p-4">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="reference" value={reference} />
          <label className="flex items-start gap-3 text-ink">
            <input type="checkbox" name="sure" value="yes" required className="mt-1 size-5 accent-forest-700" />
            <span>{t("confirmText")}</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={confirming} className={buttonClasses({ variant: "primary" })}>{t("confirmRelease")}</button>
            <button type="button" onClick={() => setMode("none")} className="px-2 text-sm font-bold text-muted underline">{t("back")}</button>
          </div>
        </form>
      )}
      {mode === "dispute" && (
        <form action={dispute} className="space-y-3 rounded-[var(--radius-control)] bg-red-50 p-4">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="reference" value={reference} />
          <label className="block font-bold text-ink">
            {t("whatsWrong")}
            <select name="reason" required className={`mt-1 h-12 ${field}`}>
              {(["no_keys", "not_as_listed", "fake_landlord", "other"] as const).map((r) => <option key={r} value={r}>{t(`reasons.${r}`)}</option>)}
            </select>
          </label>
          <label className="block font-bold text-ink">
            {t("explain")}
            <textarea name="description" required minLength={15} maxLength={2000} rows={4} className={`mt-1 py-2 font-normal ${field}`} />
          </label>
          <p className="text-sm text-ink">{t("disputeHint")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={disputing} className="inline-flex h-11 items-center rounded-[var(--radius-control)] bg-danger px-5 font-bold text-white disabled:opacity-60">{t("sendDispute")}</button>
            <button type="button" onClick={() => setMode("none")} className="px-2 text-sm font-bold text-muted underline">{t("back")}</button>
          </div>
        </form>
      )}
      {(cState.error || dState.error) && <p role="alert" className="text-sm font-medium text-danger">{t(`errors.${cState.error ?? dState.error}` as "errors.generic")}</p>}
    </div>
  );
}
