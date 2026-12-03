"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useMemo, useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { startProtectedAction, type PState } from "@/server/actions/protected";

/** Mirrors computeFee() for the live price; the server recomputes and is the one that counts. */
const feeOf = (rent: number, pct: number) => Math.max(100, Math.ceil(Math.ceil((rent * pct) / 100) / 5) * 5);

export function StartForm({ listingId, phone, feePercent, min, max }: { listingId: string; phone: string; feePercent: number; min: number; max: number }) {
  const t = useTranslations("Protected");
  const locale = useLocale();
  const [state, run, pending] = useActionState<PState, FormData>(startProtectedAction, {});
  const [key] = useState(() => crypto.randomUUID());
  const [raw, setRaw] = useState("");
  const amount = Number(raw.replace(/\D/g, "")) || 0;
  const nf = useMemo(() => new Intl.NumberFormat(locale === "en" ? "en-US" : "fr-FR"), [locale]);
  const fee = amount ? feeOf(amount, feePercent) : 0;
  const inRange = amount >= min && amount <= max;
  const field = "h-12 w-full rounded-[var(--radius-control)] bg-white px-4 ring-2 ring-line outline-none focus:ring-forest-500";

  return (
    <form action={run} className="space-y-5">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="listingId" value={listingId} />
      <input type="hidden" name="idempotencyKey" value={key} />
      <label className="block font-bold text-ink">
        {t("covers")}
        <select name="covers" defaultValue="deposit" className={`mt-1 ${field}`}>
          {(["deposit", "deposit_first_month", "rent", "other"] as const).map((c) => <option key={c} value={c}>{t(`coversOptions.${c}`)}</option>)}
        </select>
      </label>
      <label className="block font-bold text-ink">
        {t("amountLabel")}
        <input
          name="amount"
          inputMode="numeric"
          autoComplete="off"
          required
          value={raw ? nf.format(amount) : ""}
          onChange={(e) => setRaw(e.target.value)}
          placeholder="150 000"
          className={`mt-1 font-sign-tight text-[1.4rem] ${field}`}
        />
        <span className="mt-1 block text-sm font-normal text-muted">{t("amountHint", { min: nf.format(min), max: nf.format(max) })}</span>
      </label>

      <dl className="space-y-1 rounded-[var(--radius-control)] bg-mist p-4" aria-live="polite">
        <div className="flex justify-between"><dt className="text-muted">{t("toLandlord")}</dt><dd className="font-semibold text-ink">{nf.format(amount)} FCFA</dd></div>
        <div className="flex justify-between"><dt className="text-muted">{t("fee", { percent: feePercent })}</dt><dd className="font-semibold text-ink">{nf.format(fee)} FCFA</dd></div>
        <div className="flex justify-between border-t border-line pt-2"><dt className="font-bold text-ink">{t("youPay")}</dt><dd className="font-sign-tight text-[1.3rem] text-ink">{nf.format(amount + fee)} FCFA</dd></div>
      </dl>

      <label className="block font-bold text-ink">
        {t("payFrom")}
        <input name="phone" type="tel" inputMode="tel" required defaultValue={phone} className={`mt-1 ${field}`} />
        <span className="mt-1 block text-sm font-normal text-muted">{t("payFromHint")}</span>
      </label>
      {state.error && <p role="alert" className="rounded-[var(--radius-control)] bg-red-50 px-4 py-3 text-sm font-medium text-danger">{t(`errors.${state.error}` as "errors.generic")}</p>}
      <button type="submit" disabled={pending || !inRange} className={buttonClasses({ variant: "gold", size: "lg", className: "w-full" })}>
        {inRange ? t("payButton", { amount: nf.format(amount + fee) }) : t("payButtonEmpty")}
      </button>
    </form>
  );
}
