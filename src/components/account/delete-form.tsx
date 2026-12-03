"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { Link } from "@/i18n/navigation";
import { buttonClasses } from "@/components/ui/button";
import { deleteAccountAction, type DeleteState } from "@/server/actions/auth";

export function DeleteForm() {
  const t = useTranslations("DeleteAccount");
  const locale = useLocale();
  const [state, run, pending] = useActionState<DeleteState, FormData>(deleteAccountAction, {});
  return (
    <form action={run} className="space-y-4">
      <input type="hidden" name="locale" value={locale} />
      <label className="block font-bold text-ink">
        {t("confirmLabel")}
        <input name="confirm" required autoComplete="off" autoCapitalize="characters" className="mt-1 h-12 w-full rounded-[var(--radius-control)] bg-white px-4 font-normal uppercase tracking-widest ring-2 ring-line outline-none focus:ring-danger" />
      </label>
      {state.error && <p role="alert" className="text-sm font-medium text-danger">{t(`errors.${state.error}`)}</p>}
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" disabled={pending} className="inline-flex h-12 items-center rounded-[var(--radius-control)] bg-danger px-5 font-bold text-white disabled:opacity-60">{t("submit")}</button>
        <Link href="/compte" className={buttonClasses({ variant: "secondary" })}>{t("cancel")}</Link>
      </div>
    </form>
  );
}
