"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { moveInCost, POWER, ROAD, TAXI_MINUTES, WATER } from "@/server/domain/listing-details";
import { formatXAF } from "@/lib/money";
import type { LifeDefaults } from "./life-defaults";
import { inputClass } from "./text-fields";

const ADVANCE = [0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 18, 24];
const DEPOSIT = [0, 1, 2, 3, 6, 12];
const AGENT_FEE = [0, 1, 2, 3];

/** Move-in conditions (with a live total) and everyday-life details. Shared by the wizard and the edit form. */
export function LifeFields({ defaults = {}, isAgent }: { defaults?: LifeDefaults; isAgent: boolean }) {
  const t = useTranslations("Details");
  const locale = useLocale() === "en" ? "en" : "fr";
  const [advance, setAdvance] = useState(defaults.advanceMonths ?? "");
  const [deposit, setDeposit] = useState(defaults.depositMonths ?? "");
  const [fee, setFee] = useState(isAgent ? (defaults.agentFeeMonths ?? "1") : "0");
  const [rent, setRent] = useState(0);

  // The rent field lives in the other half of the form: follow what the owner types there.
  useEffect(() => {
    const el = document.getElementById("rent") as HTMLInputElement | null;
    if (!el) return;
    const read = () => setRent(Number.parseInt(el.value.replace(/[\s.]/g, ""), 10) || 0);
    read();
    el.addEventListener("input", read);
    return () => el.removeEventListener("input", read);
  }, []);

  const cost =
    rent > 0 && advance !== "" && deposit !== ""
      ? moveInCost(rent, { advanceMonths: Number(advance), depositMonths: Number(deposit), agentFeeMonths: Number(fee) })
      : null;

  return (
    <div className="space-y-10">
      <fieldset className="space-y-5">
        <legend className="font-sign mb-1 text-[1.5rem] text-ink">{t("termsTitle")}</legend>
        <p className="text-sm text-muted">{t("termsHint")}</p>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 sm:grid-cols-3">
          <Select id="advanceMonths" label={t("advance")} value={advance} onChange={setAdvance} required options={ADVANCE.map((m) => [String(m), m === 0 ? t("advanceNone") : t("months", { count: m })])} placeholder={t("choose")} />
          <Select id="depositMonths" label={t("deposit")} value={deposit} onChange={setDeposit} required options={DEPOSIT.map((m) => [String(m), m === 0 ? t("none") : t("months", { count: m })])} placeholder={t("choose")} />
          {isAgent ? (
            <Select id="agentFeeMonths" label={t("agentFee")} value={fee} onChange={setFee} required options={AGENT_FEE.map((m) => [String(m), m === 0 ? t("none") : t("months", { count: m })])} />
          ) : (
            <input type="hidden" name="agentFeeMonths" value="0" />
          )}
        </div>
        <p role="status" aria-live="polite" className="rounded-[var(--radius-control)] bg-forest-50 px-4 py-3 text-forest-900">
          {cost ? (
            <>
              <span className="font-bold">{t("totalLabel")} </span>
              <span className="font-sign whitespace-nowrap text-[1.15rem]">{formatXAF(cost.total, locale)}</span>
            </>
          ) : (
            <span className="text-sm">{t("totalPending")}</span>
          )}
        </p>
      </fieldset>

      <fieldset className="space-y-6">
        <legend className="font-sign mb-1 text-[1.5rem] text-ink">{t("lifeTitle")}</legend>
        <p className="text-sm text-muted">{t("lifeHint")}</p>
        <Chips name="water" label={t("water")} options={WATER.map((v) => [v, t(`waterValues.${v}`)])} defaultValue={defaults.water} notSaid={t("notSaid")} />
        <Chips name="power" label={t("power")} options={POWER.map((v) => [v, t(`powerValues.${v}`)])} defaultValue={defaults.power} notSaid={t("notSaid")} />
        <Chips name="road" label={t("road")} options={ROAD.map((v) => [v, t(`roadValues.${v}`)])} defaultValue={defaults.road} notSaid={t("notSaid")} />
        <div className="space-y-2">
          <p className="font-bold text-ink">{t("extras")}</p>
          {(["generator", "gated", "guard"] as const).map((k) => (
            <label key={k} className="flex items-center gap-3">
              <input type="checkbox" name={k} defaultChecked={defaults[k] ?? false} className="size-5 accent-[var(--color-forest-700)]" />
              <span className="text-ink">{t(k)}</span>
            </label>
          ))}
        </div>
        <div className="space-y-1.5 sm:max-w-xs">
          <label htmlFor="taxiMinutes" className="block font-bold text-ink">{t("taxi")}</label>
          <select id="taxiMinutes" name="taxiMinutes" defaultValue={defaults.taxiMinutes ?? ""} className={`${inputClass} h-12`}>
            <option value="">{t("notSaid")}</option>
            {TAXI_MINUTES.map((m) => (
              <option key={m} value={m}>{m === 20 ? t("taxiFar") : t("taxiMinutes", { count: m })}</option>
            ))}
          </select>
        </div>
      </fieldset>
    </div>
  );
}

function Select(props: { id: string; label: string; value: string; onChange: (v: string) => void; options: [string, string][]; required?: boolean; placeholder?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={props.id} className="block font-bold text-ink">{props.label}</label>
      <select id={props.id} name={props.id} required={props.required} value={props.value} onChange={(e) => props.onChange(e.target.value)} className={`${inputClass} h-12`}>
        {props.placeholder && <option value="" disabled>{props.placeholder}</option>}
        {props.options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
    </div>
  );
}

function Chips(props: { name: string; label: string; options: [string, string][]; defaultValue?: string; notSaid: string }) {
  const id = `${props.name}-label`;
  return (
    <div>
      <p id={id} className="mb-2 font-bold text-ink">{props.label}</p>
      <div role="radiogroup" aria-labelledby={id} className="flex flex-wrap gap-2">
        {[...props.options, ["", props.notSaid] as [string, string]].map(([v, l]) => (
          <label key={v || "none"} className="cursor-pointer">
            <input type="radio" name={props.name} value={v} defaultChecked={(props.defaultValue ?? "") === v} className="peer sr-only" />
            <span className="inline-flex min-h-11 items-center rounded-full bg-white px-4 py-2 font-semibold text-ink ring-2 ring-line peer-checked:bg-forest-700 peer-checked:text-white peer-checked:ring-forest-700 peer-focus-visible:outline peer-focus-visible:outline-3 peer-focus-visible:outline-taxi-400">
              {l}
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
