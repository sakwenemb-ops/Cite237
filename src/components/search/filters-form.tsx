import Form from "next/form";
import { useTranslations } from "next-intl";
import { buttonClasses } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { MAX_ADVANCE_STEPS } from "@/server/domain/listing-details";
import { MAX_BEDROOMS_FILTER, PRICE_STEPS, SEARCH_TYPES, type SearchFilters } from "@/server/domain/search";

type Hood = { slug: string; name: string; count: number };

/**
 * A plain GET form: works without JavaScript, and with it Next navigates client-side.
 * On phones it folds behind a "Filtres" toggle (CSS only); on large screens it is a sidebar.
 */
export function FiltersForm({ action, filters, hoods, activeCount, locale }: { action: string; filters: SearchFilters; hoods: Hood[]; activeCount: number; locale: "fr" | "en" }) {
  const t = useTranslations("Search");
  const tl = useTranslations("Listing");
  const pill =
    "inline-flex h-10 cursor-pointer items-center rounded-full bg-white px-4 text-sm font-bold text-ink ring-2 ring-line peer-checked:bg-forest-700 peer-checked:text-white peer-checked:ring-forest-700 peer-focus-visible:outline peer-focus-visible:outline-3 peer-focus-visible:outline-taxi-400";
  const select = "h-12 w-full rounded-[var(--radius-control)] bg-white px-3 ring-2 ring-line outline-none focus:ring-forest-500";
  const label = "mb-2 block font-bold text-ink";
  const nf = new Intl.NumberFormat(locale === "en" ? "en-US" : "fr-FR");

  return (
    <div>
      <input type="checkbox" id="filters-toggle" className="peer sr-only" />
      <label
        htmlFor="filters-toggle"
        className="flex h-12 cursor-pointer items-center justify-between rounded-[var(--radius-control)] bg-forest-700 px-4 font-bold text-white peer-focus-visible:outline peer-focus-visible:outline-3 peer-focus-visible:outline-taxi-400 lg:hidden"
      >
        <span>{activeCount ? t("filtersCount", { count: activeCount }) : t("filters")}</span>
        <span aria-hidden>▾</span>
      </label>

      <Form action={action} className="mt-3 hidden space-y-6 rounded-[var(--radius-card)] bg-mist p-5 peer-checked:block lg:mt-0 lg:block" aria-label={t("filters")}>
        <div>
          <label htmlFor="f-hood" className={label}>{t("neighbourhood")}</label>
          <select id="f-hood" name="quartier" defaultValue={filters.neighbourhood ?? ""} className={select}>
            <option value="">{t("allYaounde")}</option>
            {hoods.map((h) => (
              <option key={h.slug} value={h.slug}>
                {h.name} ({h.count})
              </option>
            ))}
          </select>
        </div>

        <fieldset>
          <legend className={label}>{t("type")}</legend>
          <div className="flex flex-wrap gap-2">
            {SEARCH_TYPES.map((ty) => (
              <label key={ty}>
                <input type="checkbox" name="type" value={ty} defaultChecked={filters.types.includes(ty)} className="peer sr-only" />
                <span className={pill}>{tl(`types.${ty}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className={label}>{t("budget")}</legend>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="f-min" className="mb-1 block text-sm text-muted">{t("minRent")}</label>
              <select id="f-min" name="prix_min" defaultValue={filters.minRent ?? ""} className={select}>
                <option value="">{t("noMin")}</option>
                {PRICE_STEPS.map((p) => <option key={p} value={p}>{nf.format(p)}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="f-max" className="mb-1 block text-sm text-muted">{t("maxRent")}</label>
              <select id="f-max" name="prix_max" defaultValue={filters.maxRent ?? ""} className={select}>
                <option value="">{t("noMax")}</option>
                {PRICE_STEPS.map((p) => <option key={p} value={p}>{nf.format(p)}</option>)}
              </select>
            </div>
          </div>
          <p className="mt-1 text-sm text-muted">{t("perMonthHint")}</p>
        </fieldset>

        <fieldset>
          <legend className={label}>{t("bedrooms")}</legend>
          <div className="flex flex-wrap gap-2">
            {[0, ...Array.from({ length: MAX_BEDROOMS_FILTER }, (_, i) => i + 1)].map((n) => (
              <label key={n}>
                <input type="radio" name="chambres" value={n || ""} defaultChecked={(filters.minBedrooms ?? 0) === n} className="peer sr-only" />
                <span className={pill}>{n === 0 ? t("any") : `${n}+`}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className={label}>{t("lifeFilters")}</legend>
          <div>
            <p className="mb-1 text-sm text-muted" id="f-adv">{t("maxAdvance")}</p>
            <div role="radiogroup" aria-labelledby="f-adv" className="flex flex-wrap gap-2">
              {[0, ...MAX_ADVANCE_STEPS].map((n) => (
                <label key={n}>
                  <input type="radio" name="avance_max" value={n || ""} defaultChecked={(filters.maxAdvance ?? 0) === n} className="peer sr-only" />
                  <span className={pill}>{n === 0 ? t("anyAdvance") : t("maxAdvanceN", { count: n })}</span>
                </label>
              ))}
            </div>
          </div>
          {([["eau", "waterOk", filters.waterOk], ["compteur", "ownMeter", filters.ownMeter], ["bitume", "paved", filters.paved]] as const).map(([name, key, on]) => (
            <label key={name} className="flex cursor-pointer items-center gap-3">
              <input type="checkbox" name={name} value="1" defaultChecked={on} className="size-5 accent-forest-700" />
              <span className="font-semibold text-ink">{t(key)}</span>
            </label>
          ))}
        </fieldset>

        <label className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] bg-white p-3 ring-1 ring-line">
          <input type="checkbox" name="verifiee" value="1" defaultChecked={filters.verifiedOnly} className="mt-1 size-5 accent-forest-700" />
          <span>
            <span className="block font-bold text-ink">{t("verifiedOnly")}</span>
            <span className="block text-sm text-muted">{t("verifiedOnlyHint")}</span>
          </span>
        </label>

        {filters.sort !== "recent" && <input type="hidden" name="tri" value={filters.sort} />}
        <div className="space-y-2">
          <button type="submit" className={buttonClasses({ variant: "gold", size: "lg", className: "w-full" })}>{t("apply")}</button>
          {activeCount > 0 && (
            <Link href="/recherche" className="block text-center text-sm font-bold text-muted underline underline-offset-4">{t("clearAll")}</Link>
          )}
        </div>
      </Form>
    </div>
  );
}
