/**
 * Protected payments (deposit / rent held until move-in). Pure rules, unit-tested.
 *
 *   pending_payment ─paid→ held ─(move-in confirmed | 7 days | admin)→ settling ─payouts done→ settled
 *         │                  └─dispute→ disputed ─admin decides→ settling ─payouts done→ settled
 *         └─failed/expired→ failed
 */

export type ProtectedStatus = "pending_payment" | "failed" | "held" | "disputed" | "settling" | "settled";
export type Resolution = "released" | "refunded" | "partial";
export type LedgerAccount = "provider_clearing" | "escrow_held" | "landlord_payable" | "platform_revenue" | "tenant_refunds";

export const COVERS = ["deposit", "deposit_first_month", "rent", "other"] as const;
export type Covers = (typeof COVERS)[number];

/** 3% on top, rounded up to the next 5 FCFA (no coins below 5 in circulation), at least 100 FCFA. */
export function computeFee(rentAmount: number, percent: number): number {
  const raw = Math.ceil((rentAmount * percent) / 100);
  return Math.max(100, Math.ceil(raw / 5) * 5);
}

export function quote(rentAmount: number, percent: number) {
  const feeAmount = computeFee(rentAmount, percent);
  return { rentAmount, feeAmount, totalAmount: rentAmount + feeAmount };
}

export function validateAmount(rentAmount: number, min: number, max: number): "ok" | "too_small" | "too_large" | "invalid" {
  if (!Number.isInteger(rentAmount) || rentAmount <= 0) return "invalid";
  if (rentAmount < min) return "too_small";
  if (rentAmount > max) return "too_large";
  return "ok";
}

export type ProtectedAction = "paid" | "payment_failed" | "confirm_move_in" | "dispute" | "auto_release" | "admin_release" | "admin_refund" | "admin_partial" | "payouts_done";
export type ProtectedActor = "tenant" | "landlord" | "admin" | "system";

const RULES: Record<ProtectedAction, { from: ProtectedStatus[]; by: ProtectedActor[]; to: ProtectedStatus }> = {
  paid: { from: ["pending_payment"], by: ["system"], to: "held" },
  payment_failed: { from: ["pending_payment"], by: ["system"], to: "failed" },
  confirm_move_in: { from: ["held"], by: ["tenant"], to: "settling" },
  dispute: { from: ["held"], by: ["tenant"], to: "disputed" },
  auto_release: { from: ["held"], by: ["system"], to: "settling" },
  // An admin can release a held payment (e.g. tenant moved in but forgot to confirm) or decide a dispute.
  admin_release: { from: ["held", "disputed"], by: ["admin"], to: "settling" },
  admin_refund: { from: ["held", "disputed"], by: ["admin"], to: "settling" },
  admin_partial: { from: ["disputed"], by: ["admin"], to: "settling" },
  payouts_done: { from: ["settling"], by: ["system"], to: "settled" },
};

export function nextProtectedStatus(current: ProtectedStatus, action: ProtectedAction, actor: ProtectedActor) {
  const r = RULES[action];
  if (!r.by.includes(actor)) return { ok: false as const, reason: "forbidden" as const };
  if (!r.from.includes(current)) return { ok: false as const, reason: "invalid_transition" as const };
  return { ok: true as const, status: r.to };
}

/** The tenant can only dispute while the money is still held, i.e. before the automatic release. */
export function canDispute(status: ProtectedStatus, releaseDueAt: Date | null, now: Date): boolean {
  return status === "held" && !!releaseDueAt && now < releaseDueAt;
}

export function isReleaseDue(status: ProtectedStatus, releaseDueAt: Date | null, now: Date): boolean {
  return status === "held" && !!releaseDueAt && now >= releaseDueAt;
}

/** Remind the tenant one day before the automatic release. */
export function isReminderDue(status: ProtectedStatus, releaseDueAt: Date | null, reminderSentAt: Date | null, now: Date): boolean {
  return status === "held" && !!releaseDueAt && !reminderSentAt && now >= new Date(releaseDueAt.getTime() - 86_400_000) && now < releaseDueAt;
}

/**
 * Who gets what when a protected payment ends.
 * - released: landlord gets the rent, Cite237 keeps the fee.
 * - refunded: the tenant gets everything back, fee included (the landlord failed them).
 * - partial: the tenant gets `refund` (≤ rent), the landlord the rest, Cite237 keeps the fee.
 */
export function split(p: { rentAmount: number; feeAmount: number }, resolution: Resolution, refund = 0) {
  if (resolution === "released") return { toLandlord: p.rentAmount, toTenant: 0, fee: p.feeAmount };
  if (resolution === "refunded") return { toLandlord: 0, toTenant: p.rentAmount + p.feeAmount, fee: 0 };
  if (!Number.isInteger(refund) || refund <= 0 || refund >= p.rentAmount) throw new Error("partial refund must be between 1 and rent - 1");
  return { toLandlord: p.rentAmount - refund, toTenant: refund, fee: p.feeAmount };
}

/** One double-entry posting: money moves from `credit` account to `debit` account. */
export type Posting = { debit: LedgerAccount; credit: LedgerAccount; amount: number; memo: string };

/** Ledger postings for each step. Every posting balances by construction (same amount both sides). */
export const postings = {
  /** Tenant's money arrived in our Notch Pay balance and is now held. */
  held: (total: number): Posting[] => [{ debit: "provider_clearing", credit: "escrow_held", amount: total, memo: "payment received, held" }],

  /** The decision: money leaves "held" towards who it now belongs to. */
  settle: (s: { toLandlord: number; toTenant: number; fee: number }): Posting[] =>
    [
      { debit: "escrow_held", credit: "landlord_payable", amount: s.toLandlord, memo: "owed to landlord" },
      { debit: "escrow_held", credit: "tenant_refunds", amount: s.toTenant, memo: "owed back to tenant" },
      { debit: "escrow_held", credit: "platform_revenue", amount: s.fee, memo: "Cite237 fee" },
    ].filter((x) => x.amount > 0) as Posting[],

  /** A payout actually left our balance. */
  paidOut: (kind: "release" | "refund", amount: number): Posting[] => [
    { debit: kind === "release" ? "landlord_payable" : "tenant_refunds", credit: "provider_clearing", amount, memo: kind === "release" ? "paid to landlord" : "refunded to tenant" },
  ],
};

/** Balance per account from signed entries (+debit / -credit), sign flipped so liabilities read positive. */
export function balances(entries: { account: LedgerAccount; amount: number }[]): Record<LedgerAccount, number> {
  const b: Record<LedgerAccount, number> = { provider_clearing: 0, escrow_held: 0, landlord_payable: 0, platform_revenue: 0, tenant_refunds: 0 };
  for (const e of entries) b[e.account] += e.amount;
  return b;
}
