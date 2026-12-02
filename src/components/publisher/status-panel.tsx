"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { publishAction, statusAction, type FormState } from "@/server/actions/publisher";
import { FormError } from "./text-fields";

export function StatusPanel({ listingId, status }: { listingId: string; status: string }) {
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
      {status === "draft" && (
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
        {status === "paused" && statusButton("resume", t("resume"))}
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
