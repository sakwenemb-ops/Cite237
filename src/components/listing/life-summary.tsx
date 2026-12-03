import { getTranslations } from "next-intl/server";
import { formatXAF } from "@/lib/money";
import { moveInCost, type StoredDetails } from "@/server/domain/listing-details";

/** "Total à l'entrée" card and the everyday-life facts, on the listing page (DECISIONS 027). */
export async function LifeSummary({ rent, life, locale }: { rent: number; life: StoredDetails; locale: "fr" | "en" }) {
  const t = await getTranslations("Details");
  const cost = moveInCost(rent, life);
  const months = (n: number) => t("months", { count: n });

  const facts: [string, string][] = [];
  if (life.water) facts.push([t("water"), t(`waterValues.${life.water}`)]);
  if (life.power) facts.push([t("power"), t(`powerValues.${life.power}`)]);
  if (life.road) facts.push([t("road"), t(`roadValues.${life.road}`)]);
  if (life.taxiMinutes) facts.push([t("taxi"), life.taxiMinutes >= 20 ? t("taxiFar") : t("taxiMinutes", { count: life.taxiMinutes })]);
  const extras = (["generator", "gated", "guard"] as const).filter((k) => life[k]).map((k) => t(k));
  if (extras.length) facts.push([t("extras"), extras.join(", ")]);

  return (
    <>
      <section aria-labelledby="movein-title" className="rounded-[var(--radius-card)] bg-white p-5 ring-1 ring-line">
        <h2 id="movein-title" className="text-lg font-bold text-ink">{t("moveInTitle")}</h2>
        {cost ? (
          <>
            <p className="font-sign-tight mt-1 text-[1.9rem] text-forest-700">{formatXAF(cost.total, locale)}</p>
            <dl className="mt-3 space-y-1.5 text-ink">
              <Line label={life.advanceMonths ? t("advanceLine", { months: months(life.advanceMonths) }) : t("advanceLineNone")} value={formatXAF(cost.advance, locale)} />
              {cost.deposit > 0 && <Line label={t("depositLine", { months: months(life.depositMonths!) })} value={formatXAF(cost.deposit, locale)} />}
              {cost.agentFee > 0 && <Line label={t("agentFeeLine", { months: months(life.agentFeeMonths!) })} value={formatXAF(cost.agentFee, locale)} />}
            </dl>
            <p className="mt-3 text-sm text-muted">{t("moveInHint")}</p>
          </>
        ) : (
          <p className="mt-1 text-muted">{t("askOwner")}</p>
        )}
      </section>
      {facts.length > 0 && (
        <section aria-labelledby="life-title" className="space-y-2">
          <h2 id="life-title" className="text-lg font-bold text-ink">{t("lifeTitle")}</h2>
          <dl className="grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-2 sm:grid-cols-2">
            {facts.map(([k, v]) => (
              <div key={k} className="rounded-[var(--radius-control)] bg-mist px-4 py-3">
                <dt className="text-sm font-semibold text-muted">{k}</dt>
                <dd className="font-semibold text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-dashed border-line pb-1.5 last:border-0">
      <dt>{label}</dt>
      <dd className="whitespace-nowrap font-semibold">{value}</dd>
    </div>
  );
}
