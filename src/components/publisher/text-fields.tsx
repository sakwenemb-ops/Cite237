"use client";

import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { checkForContactDetails } from "@/server/domain/contact-guard";

export const inputClass =
  "w-full rounded-[var(--radius-control)] bg-white px-4 text-base text-ink ring-2 ring-line outline-none focus:ring-forest-500";

/** Title, description, rent and WhatsApp — shared by the wizard and the edit form. Warns live about contact details. */
export function ListingTextFields(props: { defaults?: { title?: string; description?: string; rent?: string; whatsapp?: boolean } }) {
  const t = useTranslations("Publisher");
  const [title, setTitle] = useState(props.defaults?.title ?? "");
  const [description, setDescription] = useState(props.defaults?.description ?? "");
  const flagged = useMemo(() => !checkForContactDetails(`${title}\n${description}`).ok, [title, description]);

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <label htmlFor="title" className="block font-bold text-ink">{t("titleLabel")}</label>
        <input id="title" name="title" required minLength={10} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("titleHint")} className={`${inputClass} h-12`} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="description" className="block font-bold text-ink">{t("description")}</label>
        <textarea
          id="description"
          name="description"
          required
          minLength={20}
          maxLength={3000}
          rows={6}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          aria-describedby="description-hint"
          className={`${inputClass} py-3`}
        />
        <p id="description-hint" className="text-sm text-muted">{t("descriptionHint")}</p>
        {flagged && (
          <p role="alert" className="rounded-[var(--radius-control)] bg-taxi-100 px-3 py-2 text-sm font-semibold text-ink">
            {t("guardWarning")}
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <label htmlFor="rent" className="block font-bold text-ink">{t("rent")}</label>
        <input id="rent" name="rent" inputMode="numeric" required defaultValue={props.defaults?.rent ?? ""} placeholder="75 000" className={`${inputClass} h-12 font-semibold`} />
      </div>
      <label className="flex items-start gap-3">
        <input type="checkbox" name="whatsapp" defaultChecked={props.defaults?.whatsapp ?? true} className="mt-1 size-5 accent-[var(--color-forest-700)]" />
        <span className="text-ink">{t("whatsapp")}</span>
      </label>
    </div>
  );
}

export function FormError({ code }: { code?: string }) {
  const t = useTranslations("Publisher");
  if (!code) return null;
  return (
    <p role="alert" className="rounded-[var(--radius-control)] bg-red-50 px-4 py-3 text-sm font-medium text-danger">
      {t(`errors.${code}` as "errors.generic")}
    </p>
  );
}
