"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { notifyChannelAction, type VisitState } from "@/server/actions/viewings";

export function ChannelForm({ current }: { current: "whatsapp" | "sms" }) {
  const t = useTranslations("Visits");
  const locale = useLocale();
  const [state, run, pending] = useActionState<VisitState, FormData>(notifyChannelAction, {});
  return (
    <form action={run} className="space-y-2">
      <input type="hidden" name="locale" value={locale} />
      <fieldset className="flex flex-wrap items-center gap-4">
        <legend className="sr-only">{t("channelTitle")}</legend>
        {(["whatsapp", "sms"] as const).map((c) => (
          <label key={c} className="flex items-center gap-2 font-semibold text-ink">
            <input type="radio" name="channel" value={c} defaultChecked={current === c} className="size-5 accent-forest-700" />
            {t(`channel.${c}`)}
          </label>
        ))}
        <button type="submit" disabled={pending} className={buttonClasses({ variant: "secondary", className: "h-10 text-sm" })}>{t("save")}</button>
      </fieldset>
      {state.ok && <p role="status" className="text-sm font-semibold text-forest-500">{t("done.channelSaved")}</p>}
      {state.error && <p role="alert" className="text-sm text-danger">{t("errors.generic")}</p>}
    </form>
  );
}
