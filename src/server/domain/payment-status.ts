export type PaymentStatus = "pending" | "successful" | "failed" | "expired";

/** Normalised status reported by an aggregator's status API. */
export type ProviderStatus = "pending" | "successful" | "failed" | "expired";

const TERMINAL: ReadonlySet<PaymentStatus> = new Set(["successful", "failed", "expired"]);

export function isTerminal(status: PaymentStatus): boolean {
  return TERMINAL.has(status);
}

/**
 * Only pending → (successful | failed | expired) is allowed.
 * A terminal status is never overwritten — this is what makes replayed or
 * out-of-order webhooks harmless.
 */
export function nextPaymentStatus(
  current: PaymentStatus,
  reported: ProviderStatus,
): { changed: boolean; status: PaymentStatus } {
  if (isTerminal(current) || reported === "pending") return { changed: false, status: current };
  return { changed: true, status: reported };
}

/**
 * Before granting anything, the amount and currency confirmed by the provider
 * must match the price snapshot we stored when the payment started.
 */
export function amountMatches(expectedXaf: number, reportedAmount: number | string | null, currency: string | null): boolean {
  if (reportedAmount === null || reportedAmount === undefined) return false;
  const n = typeof reportedAmount === "string" ? Number(reportedAmount) : reportedAmount;
  return Number.isFinite(n) && Math.round(n) === expectedXaf && (currency ?? "XAF").toUpperCase() === "XAF";
}
