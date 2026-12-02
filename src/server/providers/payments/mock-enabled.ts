/** Test-mode payments: only outside production, or in a production build explicitly flagged for E2E tests. */
export function mockPaymentsEnabled(): boolean {
  const provider = process.env.PAYMENT_PROVIDER ?? "mock";
  if (provider !== "mock") return false;
  return process.env.NODE_ENV !== "production" || process.env.ALLOW_MOCK_PAYMENTS === "true";
}
