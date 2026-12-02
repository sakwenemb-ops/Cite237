"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { ShieldIcon } from "@/components/ui/icons";
import { cancelVerificationAction, requestVerificationAction, type VState } from "@/server/actions/verification";

type Props = {
  listingId: string;
  verifiedUntilLabel: string | null;
  canRequest: boolean;
  isLive: boolean;
  lastTask: { id: string; status: string; rejectionReason: string | null } | null;
};

export function OwnerVerificationPanel({ listingId, verifiedUntilLabel, canRequest, isLive, lastTask }: Props) {
  const t = useTranslations("Verify");
  const locale = useLocale();
  const [rq, request, requesting] = useActionState<VState, FormData>(requestVerificationAction, {});
  const [cs, cancel, cancelling] = useActionState<VState, FormData>(cancelVerificationAction, {});
  const open = lastTask && ["requested", "assigned", "submitted"].includes(lastTask.status);
  const error = rq.error ?? cs.error;

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">{t("ownerIntro")}</p>
      {verifiedUntilLabel && (
        <p className="inline-flex items-center gap-2 rounded-full bg-forest-700 px-3 py-1.5 text-sm font-bold text-white">
          <ShieldIcon className="size-4" /> {t("verifiedUntil", { date: verifiedUntilLabel })}
        </p>
      )}
      {open && <p role="status" className="rounded-[var(--radius-control)] bg-taxi-100 px-3 py-2 text-sm font-semibold text-ink">{t(lastTask!.status as "requested")}</p>}
      {lastTask?.status === "rejected" && !open && (
        <p className="rounded-[var(--radius-control)] bg-red-50 px-3 py-2 text-sm text-danger">{t("rejected", { reason: lastTask.rejectionReason ?? "" })}</p>
      )}
      {!open && canRequest && (
        <form action={request}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="listingId" value={listingId} />
          <button type="submit" disabled={requesting} className={buttonClasses({ variant: "primary", className: "w-full" })}>{t("request")}</button>
        </form>
      )}
      {!open && !canRequest && !verifiedUntilLabel && !isLive && <p className="text-sm text-muted">{t("onlyLive")}</p>}
      {open && lastTask!.status !== "submitted" && (
        <form action={cancel}>
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="taskId" value={lastTask!.id} />
          <button type="submit" disabled={cancelling} className="text-sm font-bold text-muted underline underline-offset-4">{t("cancel")}</button>
        </form>
      )}
      {error && <p role="alert" className="text-sm font-medium text-danger">{t(`errors.${error}` as "errors.generic")}</p>}
    </div>
  );
}
