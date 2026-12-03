"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { createDraftAction, type FormState } from "@/server/actions/publisher";
import { lifeDefaultsFromForm } from "./life-defaults";
import { LifeFields } from "./life-fields";
import { FormError, inputClass, ListingTextFields } from "./text-fields";

const TYPES = ["room", "studio", "apartment", "house", "duplex", "shop"] as const;

export function ListingWizard({ neighbourhoods, phoneDisplay, isAgent }: { neighbourhoods: { slug: string; name: string }[]; phoneDisplay: string; isAgent: boolean }) {
  const t = useTranslations("Publisher");
  const locale = useLocale();
  const [state, action, pending] = useActionState<FormState, FormData>(createDraftAction, {});
  const v = state.values ?? {};
  // React resets a form after its action runs; re-mounting the fields from the values the
  // server sent back keeps everything the user typed when there's an error.
  const fieldsKey = JSON.stringify(v);

  return (
    <form action={action} className="space-y-10">
      <div key={fieldsKey} className="space-y-10">
      <input type="hidden" name="locale" value={locale} />
      <fieldset className="space-y-5">
        <legend className="font-sign mb-4 text-[1.5rem] text-ink">{t("sectionProperty")}</legend>
        <div>
          <p className="mb-2 font-bold text-ink" id="type-label">{t("type")}</p>
          <div role="radiogroup" aria-labelledby="type-label" className="flex flex-wrap gap-2">
            {TYPES.map((type) => (
              <label key={type} className="cursor-pointer">
                <input type="radio" name="propertyType" value={type} required defaultChecked={(v.propertyType ?? "apartment") === type} className="peer sr-only" />
                <span className="inline-flex h-11 items-center rounded-full bg-white px-4 font-semibold text-ink ring-2 ring-line peer-checked:bg-forest-700 peer-checked:text-white peer-checked:ring-forest-700 peer-focus-visible:outline peer-focus-visible:outline-3 peer-focus-visible:outline-taxi-400">
                  {t(`types.${type}`)}
                </span>
              </label>
            ))}
          </div>
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="neighbourhood" className="block font-bold text-ink">{t("neighbourhood")}</label>
            <select id="neighbourhood" name="neighbourhood" required defaultValue={v.neighbourhood ?? ""} className={`${inputClass} h-12`}>
              <option value="" disabled>{t("chooseNeighbourhood")}</option>
              {neighbourhoods.map((n) => (
                <option key={n.slug} value={n.slug}>{n.name}</option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="bedrooms" className="block font-bold text-ink">{t("bedrooms")}</label>
            <input id="bedrooms" name="bedrooms" type="number" min={0} max={20} defaultValue={v.bedrooms ?? "1"} className={`${inputClass} h-12`} />
          </div>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="landmark" className="block font-bold text-ink">{t("landmark")}</label>
          <input id="landmark" name="landmark" maxLength={160} defaultValue={v.landmark ?? ""} aria-describedby="landmark-hint" className={`${inputClass} h-12`} />
          <p id="landmark-hint" className="text-sm text-muted">{t("landmarkHint")}</p>
        </div>
      </fieldset>

      <fieldset className="space-y-5">
        <legend className="font-sign mb-4 text-[1.5rem] text-ink">{t("sectionListing")}</legend>
        <ListingTextFields defaults={{ title: v.title, description: v.description, rent: v.rent, whatsapp: v.whatsapp ? v.whatsapp === "on" : true }} />
        <p className="rounded-[var(--radius-control)] bg-forest-50 px-4 py-3 text-sm text-forest-900">{t("contactInfo", { phone: phoneDisplay })}</p>
      </fieldset>
      <LifeFields isAgent={isAgent} defaults={state.values ? lifeDefaultsFromForm(v) : {}} />
      </div>

      <FormError code={state.error} />
      <button type="submit" disabled={pending} className={buttonClasses({ variant: "gold", size: "lg", className: "w-full sm:w-auto" })}>
        {pending ? t("saving") : t("continue")}
      </button>
    </form>
  );
}
