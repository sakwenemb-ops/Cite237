"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { productAction, settingAction, type AState } from "@/server/actions/admin";

const field = "h-10 rounded-[var(--radius-control)] bg-white px-3 ring-2 ring-line outline-none focus:ring-forest-500";

function Result({ state }: { state: AState }) {
  const t = useTranslations("Admin");
  if (state.error) return <p role="alert" className="text-sm font-medium text-danger">{t(`errors.${state.error}` as "errors.generic")}</p>;
  if (state.ok) return <p role="status" className="text-sm font-semibold text-forest-500">{t("done.saved")}</p>;
  return null;
}

export function SettingForm({ settingKey, value, spec }: { settingKey: string; value: number | boolean; spec: { type: "int"; min: number; max: number } | { type: "bool" } }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const [state, run, pending] = useActionState<AState, FormData>(settingAction, {});
  const id = `s-${settingKey}`;
  return (
    <form action={run} className="grid gap-2 py-4 sm:grid-cols-[1fr_auto] sm:items-center">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="key" value={settingKey} />
      <div>
        <label htmlFor={id} className="font-bold text-ink">{t(`settings.${settingKey}.label` as "settings.freeListingLimit.label")}</label>
        <p className="text-sm text-muted">{t(`settings.${settingKey}.hint` as "settings.freeListingLimit.hint")}</p>
      </div>
      <div className="flex items-center gap-2">
        {spec.type === "bool" ? (
          <input id={id} type="checkbox" name="value" defaultChecked={value === true} className="size-6 accent-forest-700" />
        ) : (
          <input id={id} name="value" inputMode="numeric" defaultValue={String(value)} className={`${field} w-24`} aria-describedby={`${id}-range`} />
        )}
        <button type="submit" disabled={pending} className={buttonClasses({ variant: "secondary", className: "h-10 text-sm" })}>{t("save")}</button>
      </div>
      {spec.type === "int" && <p id={`${id}-range`} className="text-xs text-muted sm:col-span-2">{t("range", { min: spec.min, max: spec.max })}</p>}
      <div className="sm:col-span-2"><Result state={state} /></div>
    </form>
  );
}

export function ProductForm({ code, name, price, regular, active }: { code: string; name: string; price: number; regular: number | null; active: boolean }) {
  const t = useTranslations("Admin");
  const locale = useLocale();
  const [state, run, pending] = useActionState<AState, FormData>(productAction, {});
  return (
    <form action={run} aria-label={name} className="grid gap-3 py-4 sm:grid-cols-[1.4fr_1fr_1fr_auto_auto] sm:items-end">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="code" value={code} />
      <div>
        <p className="font-bold text-ink">{name}</p>
        <p className="font-mono text-xs text-muted">{code}</p>
      </div>
      <label className="block text-sm font-bold text-ink">
        {t("price")}
        <input name="price" inputMode="numeric" required defaultValue={price} className={`mt-1 w-full ${field}`} />
      </label>
      <label className="block text-sm font-bold text-ink">
        {t("regularPrice")}
        <input name="regular" inputMode="numeric" defaultValue={regular ?? ""} placeholder="—" className={`mt-1 w-full ${field}`} />
      </label>
      <label className="flex h-10 items-center gap-2 text-sm font-bold text-ink">
        <input type="checkbox" name="active" defaultChecked={active} className="size-5 accent-forest-700" />
        {t("onSale")}
      </label>
      <button type="submit" disabled={pending} className={buttonClasses({ variant: "secondary", className: "h-10 text-sm" })}>{t("save")}</button>
      <div className="sm:col-span-5"><Result state={state} /></div>
    </form>
  );
}
