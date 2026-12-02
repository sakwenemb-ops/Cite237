"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { unlockContactAction, type UnlockState } from "@/server/actions/commerce";

export function UnlockButton({ listingId, label }: { listingId: string; label: string }) {
  const t = useTranslations("Detail");
  const locale = useLocale();
  const [state, action, pending] = useActionState<UnlockState, FormData>(unlockContactAction, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="listingId" value={listingId} />
      <input type="hidden" name="locale" value={locale} />
      <button type="submit" disabled={pending} className={buttonClasses({ variant: "gold", size: "lg", className: "w-full" })}>
        {label}
      </button>
      {state.error && (
        <p role="alert" className="rounded-[var(--radius-control)] bg-red-50 px-3 py-2 text-sm font-medium text-danger">
          {t(`errors.${state.error}`)}
        </p>
      )}
    </form>
  );
}
