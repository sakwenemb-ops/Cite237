"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { adminDecideAction, retryPayoutAction, savePayoutAction, type PState } from "@/server/actions/protected";

export function PayoutForm({ phone, name }: { phone: string | null; name: string | null }) {
  const t = useTranslations("Protected");
  const locale = useLocale();
  const [state, run, pending] = useActionState<PState, FormData>(savePayoutAction, {});
  const field = "mt-1 h-12 w-full rounded-[var(--radius-control)] bg-white px-4 font-normal ring-2 ring-line outline-none focus:ring-forest-500";
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="locale" value={locale} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-bold text-ink">
          {t("payoutPhone")}
          <input name="payoutPhone" type="tel" inputMode="tel" required defaultValue={phone ?? ""} className={field} />
        </label>
        <label className="block text-sm font-bold text-ink">
          {t("payoutName")}
          <input name="payoutName" required minLength={3} defaultValue={name ?? ""} className={field} />
        </label>
      </div>
      <button type="submit" disabled={pending} className={buttonClasses({ variant: "secondary" })}>{t("savePayout")}</button>
      {state.ok && <p role="status" className="text-sm font-semibold text-forest-500">{t("done.payoutSaved")}</p>}
      {state.error && <p role="alert" className="text-sm text-danger">{t(`errors.${state.error}` as "errors.generic")}</p>}
    </form>
  );
}

export function DecideForm({ reference, rentAmount, disputed }: { reference: string; rentAmount: number; disputed: boolean }) {
  const t = useTranslations("Protected");
  const locale = useLocale();
  const [state, run, pending] = useActionState<PState, FormData>(adminDecideAction, {});
  const [kind, setKind] = useState<"release" | "refund" | "partial">("release");
  const field = "mt-1 w-full rounded-[var(--radius-control)] bg-white px-3 font-normal ring-2 ring-line outline-none focus:ring-forest-500";
  return (
    <form action={run} className="space-y-3 rounded-[var(--radius-control)] bg-mist p-4">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="reference" value={reference} />
      <fieldset className="space-y-1">
        <legend className="mb-1 text-sm font-bold text-ink">{t("decision")}</legend>
        {(["release", "refund", ...(disputed ? (["partial"] as const) : [])] as const).map((k) => (
          <label key={k} className="flex items-center gap-2 text-ink">
            <input type="radio" name="decision" value={k} checked={kind === k} onChange={() => setKind(k)} className="size-5 accent-forest-700" />
            {t(`decisions.${k}`)}
          </label>
        ))}
      </fieldset>
      {kind === "partial" && (
        <label className="block text-sm font-bold text-ink">
          {t("refundAmount", { max: rentAmount - 1 })}
          <input name="refund" inputMode="numeric" required className={`h-10 ${field}`} />
        </label>
      )}
      <label className="block text-sm font-bold text-ink">
        {t("decisionNote")}
        <textarea name="note" required minLength={5} rows={2} className={`py-2 ${field}`} />
      </label>
      <button type="submit" disabled={pending} className={buttonClasses({ variant: kind === "release" ? "primary" : "secondary" })}>{t("applyDecision")}</button>
      {state.error && <p role="alert" className="text-sm text-danger">{t(`errors.${state.error}` as "errors.generic")}</p>}
      {state.ok && <p role="status" className="text-sm font-semibold text-forest-500">{t("done.decided")}</p>}
    </form>
  );
}

export function RetryPayout({ payoutId }: { payoutId: string }) {
  const t = useTranslations("Protected");
  const locale = useLocale();
  const [state, run, pending] = useActionState<PState, FormData>(retryPayoutAction, {});
  return (
    <form action={run} className="inline-flex items-center gap-2">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="payoutId" value={payoutId} />
      <button type="submit" disabled={pending} className="text-sm font-bold text-forest-700 underline">{t("retry")}</button>
      {state.error && <span role="alert" className="text-sm text-danger">{t(`errors.${state.error}` as "errors.generic")}</span>}
    </form>
  );
}
