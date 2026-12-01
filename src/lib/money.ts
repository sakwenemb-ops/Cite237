/** XAF has no minor unit: amounts are always whole integers. */
export function formatXAF(amount: number, locale: "fr" | "en" = "fr"): string {
  if (!Number.isInteger(amount)) throw new Error("XAF amounts must be integers");
  return new Intl.NumberFormat(locale === "fr" ? "fr-CM" : "en-CM", {
    style: "currency",
    currency: "XAF",
    maximumFractionDigits: 0,
  }).format(amount);
}
