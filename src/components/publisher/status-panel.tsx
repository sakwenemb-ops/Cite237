"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { publishAction, statusAction, type FormState } from "@/server/actions/publisher";
import { FormError } from "./text-fields";

/** needsPayment: this listing isn't paid and no plan covers it, so publishing goes through the 1 000 FCFA checkout. */
export function StatusPanel({ listingId, status, needsPayment = false, returnTo }: { listingId: string; status: string; needsPayment?: boolean; returnTo?: string }) {
  const t = useTranslations("Publisher");
  const locale = useLocale();
  const [pubState, publish, publishing] = useActionState<FormState, FormData>(publishAction, {});
  const [stState, change, changing] = useActionState<FormState, FormData>(statusAction, {});
  const error = pubState.error ?? stState.error;
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="listingId" value={listingId} />
    </>
  );
  const statusButton = (action: string, label: string, variant: "secondary" | "ghost" = "secondary") => (
    <form action={change}>
      {hidden}
      <input type="hidden" name="action" value={action} />
      <button type="submit" disabled={changing} className={buttonClasses({ variant })}>{label}</button>
    </form>
  );

  return (
    <div className="space-y-4">
      {needsPayment && (status === "draft" || status === "paused") && (
        <div className="space-y-2">
          <Link
            href={{ pathname: "/paiement", query: { produit: "PUBLISH_LISTING", annonce: listingId, ...(returnTo ? { next: returnTo } : {}) } }}
            className={buttonClasses({ variant: "gold", size: "lg", className: "w-full sm:w-auto" })}
          >
            {t("payToPublish")}
          </Link>
          <p className="text-sm text-muted">{t("payToPublishHint")}</p>
          <Link href="/tarifs" className="inline-block text-sm font-bold text-forest-700 underline underline-offset-4">{t("orPlan")}</Link>
        </div>
      )}
      {status === "draft" && !needsPayment && (
        <form action={publish} className="space-y-2">
          {hidden}
          <button type="submit" disabled={publishing} className={buttonClasses({ variant: "gold", size: "lg", className: "w-full sm:w-auto" })}>
            {t("publish")}
          </button>
          <p className="text-sm text-muted">{t("publishHint")}</p>
        </form>
      )}
      <div className="flex flex-wrap gap-2">
        {status === "published" && statusButton("pause", t("pause"))}
        {status === "paused" && !needsPayment && statusButton("resume", t("resume"))}
        {(status === "published" || status === "paused") && statusButton("rented", t("markRented"))}
        {status !== "blocked" && statusButton("archive", t("archive"), "ghost")}
      </div>
      <FormError code={error} />
      {error === "listing_limit_reached" && (
        <Link href="/tarifs" className={buttonClasses({ variant: "secondary" })}>{t("upgrade")}</Link>
      )}
    </div>
  );
}
