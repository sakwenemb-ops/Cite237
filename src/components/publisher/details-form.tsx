"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { updateDetailsAction, type FormState } from "@/server/actions/publisher";
import { lifeDefaultsFromForm, type LifeDefaults } from "./life-defaults";
import { LifeFields } from "./life-fields";
import { FormError, ListingTextFields } from "./text-fields";

export function DetailsForm(props: { listingId: string; title: string; description: string; rent: number; whatsapp: boolean; life: LifeDefaults; isAgent: boolean }) {
  const t = useTranslations("Publisher");
  const locale = useLocale();
  const [state, action, pending] = useActionState<FormState, FormData>(updateDetailsAction, {});
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="listingId" value={props.listingId} />
      <ListingTextFields
        key={JSON.stringify([props.title, props.description, props.rent, props.whatsapp, state.values])}
        defaults={{
          title: state.values?.title ?? props.title,
          description: state.values?.description ?? props.description,
          rent: state.values?.rent ?? String(props.rent),
          whatsapp: state.values ? state.values.whatsapp === "on" : props.whatsapp,
        }}
      />
      <LifeFields key={JSON.stringify([props.life, state.values])} isAgent={props.isAgent} defaults={state.values ? lifeDefaultsFromForm(state.values) : props.life} />
      <FormError code={state.error} />
      {state.ok && <p role="status" className="text-sm font-semibold text-forest-500">{t("saved")}</p>}
      <button type="submit" disabled={pending} className={buttonClasses({ variant: "secondary" })}>
        {pending ? t("saving") : t("save")}
      </button>
    </form>
  );
}
