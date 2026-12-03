import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import { db, type Db, type DbOrTx } from "@/server/db";
import { auditLog, disputes, ledgerEntries, listings, payouts, protectedPayments, users, viewings } from "@/server/db/schema";
import { formatWhen, type Locale } from "@/server/domain/messages";
import {
  canDispute,
  isReleaseDue,
  isReminderDue,
  nextProtectedStatus,
  postings,
  quote,
  split,
  validateAmount,
  COVERS,
  type Covers,
  type Posting,
  type ProtectedAction,
  type ProtectedActor,
  type Resolution,
} from "@/server/domain/protected";
import { AppError } from "@/server/errors";
import { env } from "@/lib/env";
import { formatXAF } from "@/lib/money";
import { detectNetwork, normalizeCameroonMobile } from "@/lib/phone";
import { getPaymentProvider, ProviderError, type ProviderName } from "@/server/providers/payments";
import { deliverNow, enqueue } from "./notifications";
import { getSetting } from "./settings";

type Row = typeof protectedPayments.$inferSelect;
const MAX_PAYOUT_ATTEMPTS = 5;

const loc = (l: string | null | undefined): Locale => (l === "en" ? "en" : "fr");
const link = (l: Locale, ref: string) => `${env().APP_URL.replace(/\/$/, "")}${l === "en" ? "/en/protected-payment" : "/paiement-protege"}/${ref}`;
const fmtPhone = (p: string) => p.replace(/^\+237(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/, "+237 $1 $2 $3 $4 $5");

async function person(database: DbOrTx, id: string) {
  const [u] = await database
    .select({ id: users.id, phone: users.phone, locale: users.locale, notifyChannel: users.notifyChannel, fullName: users.fullName, payoutPhone: users.payoutPhone })
    .from(users)
    .where(eq(users.id, id));
  return u;
}

async function post(database: DbOrTx, paymentId: string, ps: Posting[]) {
  for (const p of ps) {
    const postingId = randomUUID();
    await database.insert(ledgerEntries).values([
      { protectedPaymentId: paymentId, postingId, account: p.debit, amount: p.amount, memo: p.memo },
      { protectedPaymentId: paymentId, postingId, account: p.credit, amount: -p.amount, memo: p.memo },
    ]);
  }
}

function transition(row: Row, action: ProtectedAction, actor: ProtectedActor) {
  const r = nextProtectedStatus(row.status, action, actor);
  if (!r.ok) throw new AppError(r.reason === "forbidden" ? "forbidden" : "conflict", r.reason);
  return r.status;
}

const audit = (database: DbOrTx, actorId: string | null, id: string, action: string, metadata: Record<string, unknown> = {}) =>
  database.insert(auditLog).values({ actorId, entityType: "protected_payment", entityId: id, action, metadata });

/* ─────────── Who may pay, and the price ─────────── */

export type Eligibility =
  | { ok: true; landlordName: string | null; min: number; max: number; feePercent: number }
  | { ok: false; reason: "disabled" | "own_listing" | "not_live" | "landlord_not_ready" | "visit_first" | "already_open" };

/**
 * A house hunter can pay through Cite237 when: the feature is on, the listing is live, the landlord has a payout
 * number, the house hunter has a confirmed or completed visit (don't pay before visiting), and no payment is open.
 */
export async function protectedEligibility(tenantId: string, listingId: string, database: DbOrTx = db): Promise<Eligibility> {
  if (!(await getSetting(database, "protectedPaymentsEnabled"))) return { ok: false, reason: "disabled" };
  const [l] = await database
    .select({ status: listings.status, publisherId: listings.publisherId, payoutPhone: users.payoutPhone, publisherStatus: users.status, name: users.fullName })
    .from(listings)
    .innerJoin(users, eq(users.id, listings.publisherId))
    .where(eq(listings.id, listingId));
  if (!l || l.status !== "published" || l.publisherStatus !== "active") return { ok: false, reason: "not_live" };
  if (l.publisherId === tenantId) return { ok: false, reason: "own_listing" };
  if (!l.payoutPhone) return { ok: false, reason: "landlord_not_ready" };
  const [visit] = await database
    .select({ id: viewings.id })
    .from(viewings)
    .where(and(eq(viewings.tenantId, tenantId), eq(viewings.listingId, listingId), inArray(viewings.status, ["confirmed", "completed"])))
    .limit(1);
  if (!visit) return { ok: false, reason: "visit_first" };
  const [open] = await database
    .select({ id: protectedPayments.id })
    .from(protectedPayments)
    .where(and(eq(protectedPayments.tenantId, tenantId), eq(protectedPayments.listingId, listingId), inArray(protectedPayments.status, ["pending_payment", "held", "disputed", "settling"])))
    .limit(1);
  if (open) return { ok: false, reason: "already_open" };
  const [min, max, feePercent] = await Promise.all([getSetting(database, "protectedMinXaf"), getSetting(database, "protectedMaxXaf"), getSetting(database, "protectedFeePercent")]);
  return { ok: true, landlordName: l.name, min, max, feePercent };
}

/* ─────────── Paying ─────────── */

export async function startProtectedPayment(
  input: { tenantId: string; listingId: string; rentAmount: number; covers: string; phone: string; idempotencyKey: string },
  database: Db = db,
): Promise<Row> {
  const phone = normalizeCameroonMobile(input.phone);
  if (!phone) throw new AppError("invalid_input", "invalid_phone");
  if (!/^[\w-]{8,100}$/.test(input.idempotencyKey)) throw new AppError("invalid_input", "invalid_key");
  if (!(COVERS as readonly string[]).includes(input.covers)) throw new AppError("invalid_input", "invalid_covers");

  // Replays (double tap, retry) return the first attempt.
  const [replay] = await database
    .select()
    .from(protectedPayments)
    .where(and(eq(protectedPayments.tenantId, input.tenantId), eq(protectedPayments.idempotencyKey, input.idempotencyKey)));
  if (replay) return replay;

  const el = await protectedEligibility(input.tenantId, input.listingId, database);
  if (!el.ok) throw new AppError("conflict", el.reason);
  const check = validateAmount(input.rentAmount, el.min, el.max);
  if (check !== "ok") throw new AppError("invalid_input", `amount_${check}`);

  const provider = getPaymentProvider();
  if (!provider.payouts) throw new AppError("provider_unavailable", "provider_no_payouts");
  const [l] = await database.select({ publisherId: listings.publisherId, title: listings.title }).from(listings).where(eq(listings.id, input.listingId));
  const landlord = await person(database, l.publisherId);
  const q = quote(input.rentAmount, el.feePercent);

  const [row] = await database
    .insert(protectedPayments)
    .values({
      listingId: input.listingId,
      tenantId: input.tenantId,
      landlordId: l.publisherId,
      covers: input.covers as Covers,
      ...q,
      provider: provider.name,
      idempotencyKey: input.idempotencyKey,
      payerPhone: phone,
      network: detectNetwork(phone),
      payoutPhone: landlord.payoutPhone!,
    })
    .onConflictDoNothing({ target: [protectedPayments.tenantId, protectedPayments.idempotencyKey] })
    .returning();
  if (!row) return (await database.select().from(protectedPayments).where(and(eq(protectedPayments.tenantId, input.tenantId), eq(protectedPayments.idempotencyKey, input.idempotencyKey))))[0];
  await audit(database, input.tenantId, row.id, "protected_started", { total: q.totalAmount });

  try {
    const r = await provider.collect({ reference: row.reference, amountXaf: row.totalAmount, phone, description: `Cite237 – paiement protégé – ${l.title.slice(0, 60)}` });
    const [updated] = await database.update(protectedPayments).set({ providerReference: r.providerReference }).where(eq(protectedPayments.id, row.id)).returning();
    return updated;
  } catch (err) {
    await database.update(protectedPayments).set({ status: "failed", failureReason: (err as Error).message.slice(0, 200) }).where(eq(protectedPayments.id, row.id));
    if (err instanceof ProviderError) throw new AppError("provider_unavailable", "provider_unavailable", { retryable: err.retryable });
    throw err;
  }
}

/** Source of truth for the collection: asks the provider, never a webhook body. Safe to repeat. */
export async function syncProtectedPayment(reference: string, database: Db = db, now = new Date()): Promise<Row> {
  const [row0] = await database.select().from(protectedPayments).where(eq(protectedPayments.reference, reference));
  if (!row0) throw new AppError("not_found", "payment_not_found");
  if (row0.status !== "pending_payment" || !row0.providerReference) return row0;

  const s = await getPaymentProvider(row0.provider as ProviderName).getStatus(row0.providerReference);
  const ids = await database.transaction(async (tx) => {
    const [row] = await tx.select().from(protectedPayments).where(eq(protectedPayments.id, row0.id)).for("update");
    if (row.status !== "pending_payment") return [];
    await tx.update(protectedPayments).set({ lastCheckedAt: now }).where(eq(protectedPayments.id, row.id));
    if (s.status === "pending") return [];
    if (s.status !== "successful") {
      await tx.update(protectedPayments).set({ status: "failed", failureReason: s.failureReason ?? s.status }).where(eq(protectedPayments.id, row.id));
      return [];
    }
    // The provider must report exactly what we asked for, in XAF. Anything else is held back for a person to look at.
    if (s.amount !== row.totalAmount || (s.currency && s.currency !== "XAF")) {
      await tx.update(protectedPayments).set({ status: "failed", failureReason: "amount_mismatch" }).where(eq(protectedPayments.id, row.id));
      await audit(tx, null, row.id, "protected_amount_mismatch", { expected: row.totalAmount, got: s.amount, currency: s.currency });
      return [];
    }
    const holdDays = await getSetting(tx, "protectedHoldDays");
    const releaseDueAt = new Date(now.getTime() + holdDays * 86_400_000);
    await tx.update(protectedPayments).set({ status: transition(row, "paid", "system"), heldAt: now, releaseDueAt }).where(eq(protectedPayments.id, row.id));
    await post(tx, row.id, postings.held(row.totalAmount));
    await audit(tx, null, row.id, "protected_held");

    const [l] = await tx.select({ title: listings.title }).from(listings).where(eq(listings.id, row.listingId));
    const tenant = await person(tx, row.tenantId);
    const landlord = await person(tx, row.landlordId);
    const tl = loc(tenant.locale);
    const ll = loc(landlord.locale);
    return [
      await enqueue(tx, {
        userId: tenant.id, phone: tenant.phone, channel: tenant.notifyChannel, locale: tl, dedupeKey: `protected:${row.id}:held:tenant`,
        templateKey: "protected_held_tenant",
        params: { amount: formatXAF(row.totalAmount, tl), title: l.title, date: formatWhen(releaseDueAt, tl), link: link(tl, row.reference) },
      }),
      await enqueue(tx, {
        userId: landlord.id, phone: landlord.phone, channel: landlord.notifyChannel, locale: ll, dedupeKey: `protected:${row.id}:held:landlord`,
        templateKey: "protected_held_landlord",
        params: { tenant: tenant.fullName ?? tenant.phone, amount: formatXAF(row.rentAmount, ll), title: l.title, date: formatWhen(releaseDueAt, ll) },
      }),
    ];
  });
  await deliverNow(ids, database);
  return (await database.select().from(protectedPayments).where(eq(protectedPayments.id, row0.id)))[0];
}

/* ─────────── Ending: move-in, dispute, admin decision ─────────── */

/** Records the outcome, books it in the ledger and creates the payouts (sent right after commit). */
async function settle(tx: DbOrTx, row: Row, action: ProtectedAction, actor: ProtectedActor, actorId: string | null, resolution: Resolution, opts: { refund?: number; note?: string | null; trigger?: "move_in" | "auto" | "admin" } = {}) {
  const status = transition(row, action, actor);
  const s = split(row, resolution, opts.refund);
  await tx
    .update(protectedPayments)
    .set({
      status,
      resolution,
      refundAmount: s.toTenant || null,
      releaseTrigger: opts.trigger ?? null,
      resolvedBy: actor === "admin" ? actorId : null,
      resolutionNote: opts.note ?? null,
    })
    .where(eq(protectedPayments.id, row.id));
  await post(tx, row.id, postings.settle(s));
  if (s.toLandlord) await tx.insert(payouts).values({ protectedPaymentId: row.id, kind: "release", recipientPhone: row.payoutPhone, amount: s.toLandlord, provider: row.provider });
  if (s.toTenant) await tx.insert(payouts).values({ protectedPaymentId: row.id, kind: "refund", recipientPhone: row.payerPhone, amount: s.toTenant, provider: row.provider });
  await audit(tx, actorId, row.id, `protected_${resolution}`, { trigger: opts.trigger, refund: s.toTenant, note: opts.note });
}

async function lockByRef(tx: DbOrTx, reference: string) {
  const [row] = await tx.select().from(protectedPayments).where(eq(protectedPayments.reference, reference)).for("update");
  if (!row) throw new AppError("not_found", "payment_not_found");
  return row;
}

export async function confirmMoveIn(tenantId: string, reference: string, database: Db = db) {
  const id = await database.transaction(async (tx) => {
    const row = await lockByRef(tx, reference);
    if (row.tenantId !== tenantId) throw new AppError("not_found", "payment_not_found");
    await settle(tx, row, "confirm_move_in", "tenant", tenantId, "released", { trigger: "move_in" });
    return row.id;
  });
  await processPayouts(database, [id]);
}

export const DISPUTE_REASONS = ["not_as_listed", "no_keys", "fake_landlord", "other"] as const;

export async function openDispute(tenantId: string, reference: string, reason: string, description: string, database: Db = db, now = new Date()) {
  const text = description.trim();
  if (!(DISPUTE_REASONS as readonly string[]).includes(reason)) throw new AppError("invalid_input", "invalid_reason");
  if (text.length < 15) throw new AppError("invalid_input", "describe_more");
  const ids = await database.transaction(async (tx) => {
    const row = await lockByRef(tx, reference);
    if (row.tenantId !== tenantId) throw new AppError("not_found", "payment_not_found");
    if (row.status === "held" && !canDispute(row.status, row.releaseDueAt, now)) throw new AppError("conflict", "too_late");
    const status = transition(row, "dispute", "tenant");
    await tx.insert(disputes).values({ protectedPaymentId: row.id, openedBy: tenantId, reason: reason as (typeof DISPUTE_REASONS)[number], description: text.slice(0, 2000) });
    await tx.update(protectedPayments).set({ status }).where(eq(protectedPayments.id, row.id));
    await audit(tx, tenantId, row.id, "protected_disputed", { reason });
    const [l] = await tx.select({ title: listings.title }).from(listings).where(eq(listings.id, row.listingId));
    const tenant = await person(tx, row.tenantId);
    const landlord = await person(tx, row.landlordId);
    const ll = loc(landlord.locale);
    return [
      await enqueue(tx, {
        userId: landlord.id, phone: landlord.phone, channel: landlord.notifyChannel, locale: ll, dedupeKey: `protected:${row.id}:dispute`,
        templateKey: "protected_dispute_landlord",
        params: { tenant: tenant.fullName ?? tenant.phone, title: l.title, amount: formatXAF(row.rentAmount, ll) },
      }),
    ];
  });
  await deliverNow(ids, database);
}

export async function adminDecide(
  adminId: string,
  reference: string,
  decision: { kind: "release" } | { kind: "refund" } | { kind: "partial"; refund: number },
  note: string,
  database: Db = db,
) {
  const [a] = await database.select({ role: users.role, status: users.status }).from(users).where(eq(users.id, adminId));
  if (!a || a.role !== "admin" || a.status !== "active") throw new AppError("forbidden", "admin_only");
  if (note.trim().length < 5) throw new AppError("invalid_input", "note_required");
  const { id, ids } = await database.transaction(async (tx) => {
    const row = await lockByRef(tx, reference);
    if (decision.kind === "partial" && (!Number.isInteger(decision.refund) || decision.refund <= 0 || decision.refund >= row.rentAmount)) {
      throw new AppError("invalid_input", "invalid_refund");
    }
    const [action, resolution] =
      decision.kind === "release" ? (["admin_release", "released"] as const) : decision.kind === "refund" ? (["admin_refund", "refunded"] as const) : (["admin_partial", "partial"] as const);
    await settle(tx, row, action, "admin", adminId, resolution, { refund: decision.kind === "partial" ? decision.refund : undefined, note: note.trim().slice(0, 500), trigger: "admin" });

    const [l] = await tx.select({ title: listings.title }).from(listings).where(eq(listings.id, row.listingId));
    const s = split(row, resolution, decision.kind === "partial" ? decision.refund : 0);
    const out: (string | null)[] = [];
    for (const who of [await person(tx, row.tenantId), await person(tx, row.landlordId)]) {
      const wl = loc(who.locale);
      const outcome =
        wl === "en"
          ? `${s.toTenant ? `${formatXAF(s.toTenant, wl)} refunded to the tenant` : ""}${s.toTenant && s.toLandlord ? ", " : ""}${s.toLandlord ? `${formatXAF(s.toLandlord, wl)} paid to the owner` : ""}. ${note.trim().slice(0, 120)}`
          : `${s.toTenant ? `${formatXAF(s.toTenant, wl)} remboursés au locataire` : ""}${s.toTenant && s.toLandlord ? ", " : ""}${s.toLandlord ? `${formatXAF(s.toLandlord, wl)} versés au propriétaire` : ""}. ${note.trim().slice(0, 120)}`;
      out.push(
        await enqueue(tx, {
          userId: who.id, phone: who.phone, channel: who.notifyChannel, locale: wl, dedupeKey: `protected:${row.id}:decision:${who.id}`,
          templateKey: "protected_decision", params: { title: l.title, outcome },
        }),
      );
    }
    return { id: row.id, ids: out };
  });
  await deliverNow(ids, database);
  await processPayouts(database, [id]);
}

/* ─────────── Payouts ─────────── */

/** Send pending payouts (optionally only those of some payments). Errors are kept for the next try. */
export async function processPayouts(database: Db = db, paymentIds?: string[]) {
  const due = await database
    .select()
    .from(payouts)
    .where(and(eq(payouts.status, "pending"), lt(payouts.attempts, MAX_PAYOUT_ATTEMPTS), paymentIds ? inArray(payouts.protectedPaymentId, paymentIds) : undefined))
    .orderBy(asc(payouts.createdAt))
    .limit(50);
  for (const p of due) {
    // Claim: only one worker sends a given payout.
    const [claimed] = await database
      .update(payouts)
      .set({ attempts: sql`${payouts.attempts} + 1`, status: "processing" })
      .where(and(eq(payouts.id, p.id), eq(payouts.status, "pending")))
      .returning();
    if (!claimed) continue;
    try {
      const provider = getPaymentProvider(p.provider as ProviderName);
      if (!provider.payouts) throw new Error("provider_no_payouts");
      const r = await provider.payouts.transfer({ reference: p.reference, amountXaf: p.amount, phone: p.recipientPhone, description: p.kind === "release" ? "Cite237 – loyer/caution" : "Cite237 – remboursement" });
      await database.update(payouts).set({ providerReference: r.providerReference, lastError: null }).where(eq(payouts.id, p.id));
      if (r.status === "complete") await syncPayout(p.id, database);
    } catch (err) {
      const attempts = claimed.attempts;
      await database
        .update(payouts)
        .set({ status: attempts >= MAX_PAYOUT_ATTEMPTS ? "failed" : "pending", lastError: (err as Error).message.slice(0, 300) })
        .where(eq(payouts.id, p.id));
    }
  }
}

/** Asks the provider where a transfer stands; books it when complete; settles the payment when all are done. */
export async function syncPayout(payoutId: string, database: Db = db, now = new Date()) {
  const [p0] = await database.select().from(payouts).where(eq(payouts.id, payoutId));
  if (!p0 || p0.status !== "processing" || !p0.providerReference) return;
  const provider = getPaymentProvider(p0.provider as ProviderName);
  const s = await provider.payouts!.getTransferStatus(p0.providerReference);
  if (s.status === "pending" || s.status === "processing") return;

  const ids = await database.transaction(async (tx) => {
    const [p] = await tx.select().from(payouts).where(eq(payouts.id, payoutId)).for("update");
    if (p.status !== "processing") return [];
    if (s.status === "failed") {
      await tx.update(payouts).set({ status: "failed", lastError: s.failureReason ?? "failed" }).where(eq(payouts.id, p.id));
      await audit(tx, null, p.protectedPaymentId, "payout_failed", { kind: p.kind, reason: s.failureReason });
      return [];
    }
    await tx.update(payouts).set({ status: "complete", completedAt: now }).where(eq(payouts.id, p.id));
    await post(tx, p.protectedPaymentId, postings.paidOut(p.kind, p.amount));
    const [row] = await tx.select().from(protectedPayments).where(eq(protectedPayments.id, p.protectedPaymentId)).for("update");
    const [{ open }] = await tx.select({ open: sql<number>`count(*)`.mapWith(Number) }).from(payouts).where(and(eq(payouts.protectedPaymentId, row.id), sql`${payouts.status} <> 'complete'`));
    if (open === 0 && row.status === "settling") {
      await tx.update(protectedPayments).set({ status: transition(row, "payouts_done", "system"), settledAt: now }).where(eq(protectedPayments.id, row.id));
      await audit(tx, null, row.id, "protected_settled");
    }
    const recipient = await person(tx, p.kind === "release" ? row.landlordId : row.tenantId);
    const rl = loc(recipient.locale);
    const [l] = await tx.select({ title: listings.title }).from(listings).where(eq(listings.id, row.listingId));
    return [
      await enqueue(tx, {
        userId: recipient.id, phone: recipient.phone, channel: recipient.notifyChannel, locale: rl, dedupeKey: `payout:${p.id}:done`,
        templateKey: "protected_paid_out", params: { amount: formatXAF(p.amount, rl), title: l.title, phone: fmtPhone(p.recipientPhone) },
      }),
    ];
  });
  await deliverNow(ids, database);
}

/** Admin: try a failed payout again (new reference, so the provider treats it as a new transfer). */
export async function retryPayout(adminId: string, payoutId: string, database: Db = db) {
  const [a] = await database.select({ role: users.role }).from(users).where(eq(users.id, adminId));
  if (a?.role !== "admin") throw new AppError("forbidden", "admin_only");
  const [p] = await database
    .update(payouts)
    .set({ status: "pending", attempts: 0, reference: sql`gen_random_uuid()`, providerReference: null, lastError: null })
    .where(and(eq(payouts.id, payoutId), eq(payouts.status, "failed")))
    .returning();
  if (!p) throw new AppError("conflict", "already_decided");
  await audit(database, adminId, p.protectedPaymentId, "payout_retried", { kind: p.kind });
  await processPayouts(database, [p.protectedPaymentId]);
}

/* ─────────── Webhook signal + 5-minute job ─────────── */

/** Called by the payment webhook when the reference isn't a catalogue purchase. Returns true if it was ours. */
export async function handleProtectedSignal(provider: ProviderName, providerReference: string | null, externalReference: string | null, database: Db = db) {
  const uuidRef = externalReference && /^[0-9a-f-]{36}$/i.test(externalReference) ? externalReference : null;
  const conds = [providerReference ? eq(protectedPayments.providerReference, providerReference) : undefined, uuidRef ? eq(protectedPayments.reference, uuidRef) : undefined].filter(Boolean);
  if (conds.length) {
    const [pp] = await database.select({ reference: protectedPayments.reference }).from(protectedPayments).where(and(eq(protectedPayments.provider, provider), or(...conds)));
    if (pp) {
      await syncProtectedPayment(pp.reference, database);
      return true;
    }
  }
  const pconds = [providerReference ? eq(payouts.providerReference, providerReference) : undefined, uuidRef ? eq(payouts.reference, uuidRef) : undefined].filter(Boolean);
  if (pconds.length) {
    const [po] = await database.select({ id: payouts.id }).from(payouts).where(and(eq(payouts.provider, provider), or(...pconds)));
    if (po) {
      await syncPayout(po.id, database);
      return true;
    }
  }
  return false;
}

export async function runProtectedJobs(database: Db = db, now = new Date()) {
  const result = { synced: 0, expired: 0, reminders: 0, autoReleased: 0, payoutsChecked: 0 };
  const windowStart = new Date(now.getTime() - 24 * 3600_000);

  // 1. Collections: lost webhooks, abandoned prompts.
  const exp = await database
    .update(protectedPayments)
    .set({ status: "failed", failureReason: "expired" })
    .where(and(eq(protectedPayments.status, "pending_payment"), lt(protectedPayments.createdAt, windowStart)))
    .returning({ id: protectedPayments.id });
  result.expired = exp.length;
  const pending = await database
    .select({ reference: protectedPayments.reference })
    .from(protectedPayments)
    .where(and(eq(protectedPayments.status, "pending_payment"), isNotNull(protectedPayments.providerReference)))
    .limit(100);
  for (const p of pending) {
    try {
      await syncProtectedPayment(p.reference, database, now);
      result.synced++;
    } catch (e) {
      console.error("[cite237] protected sync", e);
    }
  }

  // 2. Held money: reminder the day before, then automatic release.
  const held = await database.select().from(protectedPayments).where(eq(protectedPayments.status, "held"));
  for (const row of held) {
    if (isReminderDue(row.status, row.releaseDueAt, row.reminderSentAt, now)) {
      const tenant = await person(database, row.tenantId);
      const tl = loc(tenant.locale);
      const [l] = await database.select({ title: listings.title }).from(listings).where(eq(listings.id, row.listingId));
      const id = await enqueue(database, {
        userId: tenant.id, phone: tenant.phone, channel: tenant.notifyChannel, locale: tl, dedupeKey: `protected:${row.id}:release-soon`,
        templateKey: "protected_release_soon_tenant",
        params: { amount: formatXAF(row.totalAmount, tl), title: l.title, date: formatWhen(row.releaseDueAt!, tl), link: link(tl, row.reference) },
      });
      await database.update(protectedPayments).set({ reminderSentAt: now }).where(eq(protectedPayments.id, row.id));
      await deliverNow([id], database);
      result.reminders++;
    }
    if (isReleaseDue(row.status, row.releaseDueAt, now)) {
      const done = await database.transaction(async (tx) => {
        const [locked] = await tx.select().from(protectedPayments).where(eq(protectedPayments.id, row.id)).for("update");
        if (!isReleaseDue(locked.status, locked.releaseDueAt, now)) return false;
        await settle(tx, locked, "auto_release", "system", null, "released", { trigger: "auto" });
        return true;
      });
      if (done) result.autoReleased++;
    }
  }

  // 3. Payouts: send pending ones, check the ones in progress.
  await processPayouts(database);
  const inFlight = await database.select({ id: payouts.id }).from(payouts).where(and(eq(payouts.status, "processing"), isNotNull(payouts.providerReference))).limit(100);
  for (const p of inFlight) {
    try {
      await syncPayout(p.id, database, now);
      result.payoutsChecked++;
    } catch (e) {
      console.error("[cite237] payout sync", e);
    }
  }
  return result;
}

/* ─────────── Reading ─────────── */

export type ProtectedView = Row & { listingTitle: string; tenantName: string | null; landlordName: string | null; dispute: typeof disputes.$inferSelect | null; payouts: (typeof payouts.$inferSelect)[] };

async function view(database: DbOrTx, rows: Row[]): Promise<ProtectedView[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [ls, us, ds, ps] = await Promise.all([
    database.select({ id: listings.id, title: listings.title }).from(listings).where(inArray(listings.id, [...new Set(rows.map((r) => r.listingId))])),
    database.select({ id: users.id, name: users.fullName }).from(users).where(inArray(users.id, [...new Set(rows.flatMap((r) => [r.tenantId, r.landlordId]))])),
    database.select().from(disputes).where(inArray(disputes.protectedPaymentId, ids)),
    database.select().from(payouts).where(inArray(payouts.protectedPaymentId, ids)).orderBy(asc(payouts.createdAt)),
  ]);
  return rows.map((r) => ({
    ...r,
    listingTitle: ls.find((l) => l.id === r.listingId)?.title ?? "",
    tenantName: us.find((u) => u.id === r.tenantId)?.name ?? null,
    landlordName: us.find((u) => u.id === r.landlordId)?.name ?? null,
    dispute: ds.find((d) => d.protectedPaymentId === r.id) ?? null,
    payouts: ps.filter((p) => p.protectedPaymentId === r.id),
  }));
}

/** The tenant or the landlord of the payment; anyone else gets "not found". */
export async function protectedForUser(userId: string, reference: string, database: Db = db): Promise<ProtectedView & { as: "tenant" | "landlord" }> {
  if (!/^[0-9a-f-]{36}$/i.test(reference)) throw new AppError("not_found", "payment_not_found");
  const [row] = await database.select().from(protectedPayments).where(eq(protectedPayments.reference, reference));
  if (!row || (row.tenantId !== userId && row.landlordId !== userId)) throw new AppError("not_found", "payment_not_found");
  const [v] = await view(database, [row]);
  return { ...v, as: row.tenantId === userId ? "tenant" : "landlord" };
}

export async function myProtectedPayments(userId: string, database: Db = db) {
  const rows = await database
    .select()
    .from(protectedPayments)
    .where(and(or(eq(protectedPayments.tenantId, userId), eq(protectedPayments.landlordId, userId)), sql`${protectedPayments.status} <> 'failed' or ${protectedPayments.createdAt} > now() - interval '2 days'`))
    .orderBy(desc(protectedPayments.createdAt))
    .limit(30);
  return view(database, rows);
}

export async function adminProtectedList(adminId: string, filter: "attention" | "held" | "all", database: Db = db) {
  const [a] = await database.select({ role: users.role }).from(users).where(eq(users.id, adminId));
  if (a?.role !== "admin") throw new AppError("forbidden", "admin_only");
  const failedPayout = sql`exists (select 1 from ${payouts} po where po.protected_payment_id = ${protectedPayments.id} and po.status = 'failed')`;
  const where =
    filter === "attention" ? or(eq(protectedPayments.status, "disputed"), failedPayout) : filter === "held" ? inArray(protectedPayments.status, ["held", "settling"]) : undefined;
  const rows = await database.select().from(protectedPayments).where(where).orderBy(desc(protectedPayments.createdAt)).limit(100);
  const out = await view(database, rows);
  const ledger = rows.length
    ? await database.select().from(ledgerEntries).where(inArray(ledgerEntries.protectedPaymentId, rows.map((r) => r.id))).orderBy(asc(ledgerEntries.createdAt))
    : [];
  return out.map((v) => ({ ...v, ledger: ledger.filter((e) => e.protectedPaymentId === v.id) }));
}

/** Totals across all protected payments: what Cite237 holds for others right now, and its fees. */
export async function ledgerTotals(database: Db = db) {
  const rows = await database.select({ account: ledgerEntries.account, total: sql<number>`sum(${ledgerEntries.amount})`.mapWith(Number) }).from(ledgerEntries).groupBy(ledgerEntries.account);
  const get = (a: string) => rows.find((r) => r.account === a)?.total ?? 0;
  const neg = (a: string) => 0 - get(a) + 0; // credit balances read as positive amounts (and never "-0")
  return { held: neg("escrow_held"), owedToLandlords: neg("landlord_payable"), owedToTenants: neg("tenant_refunds"), fees: neg("platform_revenue"), cashAtProvider: get("provider_clearing") };
}
