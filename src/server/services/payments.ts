import { and, eq, gt, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db, type Db } from "@/server/db";
import { auditLog, listings, paymentTransactions, products, users, webhookEvents } from "@/server/db/schema";
import { amountMatches, isTerminal, nextPaymentStatus, type PaymentStatus } from "@/server/domain/payment-status";
import { AppError } from "@/server/errors";
import { getPaymentProvider, ProviderError, type IncomingWebhook, type ProviderName } from "@/server/providers/payments";
import { detectNetwork, normalizeCameroonMobile } from "@/lib/phone";
import { fulfillPurchase } from "./fulfillment";
import { getSetting } from "./settings";

export type StartPurchaseInput = {
  userId: string;
  productCode: string;
  phone: string;
  idempotencyKey: string;
  targetListingId?: string | null;
  provider?: ProviderName;
};

export type PaymentView = {
  reference: string;
  status: PaymentStatus;
  amountXaf: number;
  productCode: string;
  fulfilled: boolean;
  targetListingId: string | null;
};

/**
 * 1) Validate what is being bought and by whom.
 * 2) Create a `pending` transaction (idempotent per user + Idempotency-Key).
 * 3) Ask the aggregator to send the Mobile Money prompt to the payer's phone.
 * Nothing is granted here — only after the provider confirms success (webhook or polling).
 */
/**
 * Each payment sends a Mobile Money approval prompt to a phone. These limits stop anyone using Cite237 to
 * flood a number with prompts (their own account, or someone else's number typed into the form).
 */
export const PROMPT_LIMITS = { perUser: { max: 5, minutes: 10 }, perPhone: { max: 6, minutes: 60 } } as const;

async function checkPromptLimits(database: Db, userId: string, phone: string, idempotencyKey: string) {
  const [replay] = await database
    .select({ id: paymentTransactions.id })
    .from(paymentTransactions)
    .where(and(eq(paymentTransactions.userId, userId), eq(paymentTransactions.idempotencyKey, idempotencyKey)))
    .limit(1);
  if (replay) return; // a double tap returns the first attempt: no new prompt
  const since = (m: number) => sql`now() - make_interval(mins => ${m})`;
  const [{ byUser, byPhone }] = await database
    .select({
      byUser: sql<number>`count(*) filter (where ${paymentTransactions.userId} = ${userId} and ${paymentTransactions.createdAt} > ${since(PROMPT_LIMITS.perUser.minutes)})`.mapWith(Number),
      byPhone: sql<number>`count(*) filter (where ${paymentTransactions.payerPhone} = ${phone} and ${paymentTransactions.createdAt} > ${since(PROMPT_LIMITS.perPhone.minutes)})`.mapWith(Number),
    })
    .from(paymentTransactions)
    .where(or(eq(paymentTransactions.userId, userId), eq(paymentTransactions.payerPhone, phone)));
  if (byUser >= PROMPT_LIMITS.perUser.max || byPhone >= PROMPT_LIMITS.perPhone.max) {
    throw new AppError("rate_limited", "Trop de demandes de paiement. Réessayez dans quelques minutes.");
  }
}

export async function startPurchase(input: StartPurchaseInput, database: Db = db): Promise<PaymentView> {
  const phone = normalizeCameroonMobile(input.phone);
  if (!phone) throw new AppError("invalid_input", "Numéro MTN ou Orange camerounais invalide");
  if (!/^[\w-]{8,100}$/.test(input.idempotencyKey)) throw new AppError("invalid_input", "Idempotency-Key invalide");
  await checkPromptLimits(database, input.userId, phone, input.idempotencyKey);

  const [product] = await database
    .select()
    .from(products)
    .where(and(eq(products.code, input.productCode), eq(products.isActive, true)))
    .limit(1);
  if (!product) throw new AppError("not_found", "Produit introuvable");

  const [user] = await database.select().from(users).where(eq(users.id, input.userId)).limit(1);
  if (!user || user.status !== "active") throw new AppError("forbidden", "Compte inactif");

  if (product.kind === "subscription" && product.audience !== user.role) {
    throw new AppError("forbidden", "Ce forfait n'est pas disponible pour votre type de compte");
  }
  let targetListingId: string | null = null;
  if (product.kind === "listing_boost" || product.kind === "listing_publish") {
    if (!input.targetListingId) throw new AppError("invalid_input", "Annonce manquante");
    const [listing] = await database
      .select({ id: listings.id, publisherId: listings.publisherId, status: listings.status, publishPaidAt: listings.publishPaidAt })
      .from(listings)
      .where(eq(listings.id, input.targetListingId))
      .limit(1);
    if (!listing || listing.publisherId !== user.id) throw new AppError("forbidden", "Annonce introuvable");
    if (product.kind === "listing_boost" && listing.status !== "published" && listing.status !== "paused") {
      throw new AppError("conflict", "Seules les annonces publiées peuvent être mises en avant");
    }
    if (product.kind === "listing_publish") {
      if (listing.publishPaidAt) throw new AppError("conflict", "Publication déjà payée pour cette annonce");
      if (listing.status === "blocked" || listing.status === "archived") throw new AppError("conflict", "Cette annonce ne peut pas être publiée");
    }
    targetListingId = listing.id;
  }

  const providerName = input.provider ?? getPaymentProvider().name;
  const inserted = await database
    .insert(paymentTransactions)
    .values({
      userId: user.id,
      productId: product.id,
      targetListingId,
      amountXaf: product.priceXaf,
      provider: providerName,
      idempotencyKey: input.idempotencyKey,
      payerPhone: phone,
      network: detectNetwork(phone),
    })
    .onConflictDoNothing({ target: [paymentTransactions.userId, paymentTransactions.idempotencyKey] })
    .returning();

  if (inserted.length === 0) {
    // Same request replayed (double tap, network retry): return the original attempt.
    const [existing] = await database
      .select()
      .from(paymentTransactions)
      .where(and(eq(paymentTransactions.userId, user.id), eq(paymentTransactions.idempotencyKey, input.idempotencyKey)))
      .limit(1);
    if (existing.productId !== product.id) throw new AppError("conflict", "Idempotency-Key déjà utilisée");
    return toView(existing, product.code);
  }

  const payment = inserted[0];
  try {
    const result = await getPaymentProvider(providerName).collect({
      reference: payment.reference,
      amountXaf: payment.amountXaf,
      phone,
      description: `Cite237 – ${product.nameFr}`,
    });
    const [updated] = await database
      .update(paymentTransactions)
      .set({ providerReference: result.providerReference })
      .where(eq(paymentTransactions.id, payment.id))
      .returning();
    return toView(updated, product.code);
  } catch (err) {
    await database
      .update(paymentTransactions)
      .set({ status: "failed", failureReason: err instanceof Error ? err.message.slice(0, 200) : "collect_error", completedAt: new Date() })
      .where(eq(paymentTransactions.id, payment.id));
    if (err instanceof ProviderError) {
      throw new AppError("provider_unavailable", "Le service de paiement est indisponible, réessayez", { retryable: err.retryable });
    }
    throw err;
  }
}

/**
 * Source of truth: asks the provider (with OUR credentials) for the real status,
 * then applies it under a row lock. Safe to call any number of times, concurrently.
 */
export async function syncPayment(reference: string, database: Db = db, now = new Date()): Promise<PaymentView> {
  const [payment] = await database
    .select({ tx: paymentTransactions, productCode: products.code })
    .from(paymentTransactions)
    .innerJoin(products, eq(products.id, paymentTransactions.productId))
    .where(eq(paymentTransactions.reference, reference))
    .limit(1);
  if (!payment) throw new AppError("not_found", "Paiement introuvable");
  if (isTerminal(payment.tx.status) || !payment.tx.providerReference) return toView(payment.tx, payment.productCode);

  const reported = await getPaymentProvider(payment.tx.provider).getStatus(payment.tx.providerReference);

  return database.transaction(async (tx) => {
    const [locked] = await tx
      .select()
      .from(paymentTransactions)
      .where(eq(paymentTransactions.id, payment.tx.id))
      .for("update");

    if (isTerminal(locked.status)) return toView(locked, payment.productCode);

    let { status } = nextPaymentStatus(locked.status, reported.status);
    let failureReason: string | null = reported.failureReason ?? null;

    if (status === "successful") {
      const refOk = !reported.externalReference || reported.externalReference === locked.reference;
      if (!amountMatches(locked.amountXaf, reported.amount, reported.currency) || !refOk) {
        status = "failed";
        failureReason = refOk ? "amount_mismatch" : "reference_mismatch";
        await tx.insert(auditLog).values({
          entityType: "payment_transaction",
          entityId: locked.id,
          action: "payment_rejected_mismatch",
          metadata: { expected: locked.amountXaf, reported: reported.amount, currency: reported.currency, failureReason },
        });
      }
    }

    if (status === locked.status) {
      const [touched] = await tx
        .update(paymentTransactions)
        .set({ lastCheckedAt: now })
        .where(eq(paymentTransactions.id, locked.id))
        .returning();
      return toView(touched, payment.productCode);
    }

    let fulfilledAt: Date | null = null;
    if (status === "successful") {
      const [product] = await tx.select().from(products).where(eq(products.id, locked.productId));
      await fulfillPurchase(tx, locked, product, now);
      fulfilledAt = now;
    }

    const [updated] = await tx
      .update(paymentTransactions)
      .set({ status, failureReason, completedAt: now, lastCheckedAt: now, fulfilledAt })
      .where(and(eq(paymentTransactions.id, locked.id), eq(paymentTransactions.status, "pending")))
      .returning();
    return toView(updated, payment.productCode);
  });
}

export type WebhookOutcome =
  | { httpStatus: 200; result: "processed" | "duplicate" | "unknown_reference"; payment?: PaymentView }
  | { httpStatus: 401; result: "invalid_signature" }
  | { httpStatus: 500; result: "retry_later" };

/**
 * Webhook = signal only. We verify the signature, store the event once,
 * then call syncPayment(), which re-reads the true status from the provider.
 * A forged or replayed webhook can therefore never activate anything.
 */
export async function handlePaymentWebhook(
  providerName: ProviderName,
  incoming: IncomingWebhook,
  database: Db = db,
): Promise<WebhookOutcome> {
  const provider = getPaymentProvider(providerName);
  const verified = await provider.verifyWebhook(incoming);

  if (!verified.authentic) {
    await database.insert(webhookEvents).values({
      provider: providerName,
      dedupeKey: `unauthentic:${crypto.randomUUID()}`, // never consumes a real event's key
      reference: verified.externalReference ?? verified.providerReference,
      signatureValid: false,
      payload: (verified.payload ?? {}) as object,
      processedAt: new Date(),
      processingError: "invalid_signature",
    });
    return { httpStatus: 401, result: "invalid_signature" };
  }

  const [created] = await database
    .insert(webhookEvents)
    .values({
      provider: providerName,
      dedupeKey: verified.dedupeKey,
      reference: verified.externalReference ?? verified.providerReference,
      signatureValid: true,
      payload: (verified.payload ?? {}) as object,
    })
    .onConflictDoNothing({ target: [webhookEvents.provider, webhookEvents.dedupeKey] })
    .returning({ id: webhookEvents.id });

  let eventId = created?.id;
  if (!eventId) {
    // Same event seen before. Re-process it only if the earlier attempt recorded a failure,
    // and claim it atomically so concurrent redeliveries can't both run.
    // (In-flight or crashed attempts are covered by the reconciliation cron.)
    const [reclaimed] = await database
      .update(webhookEvents)
      .set({ processingError: null })
      .where(
        and(
          eq(webhookEvents.provider, providerName),
          eq(webhookEvents.dedupeKey, verified.dedupeKey),
          isNull(webhookEvents.processedAt),
          isNotNull(webhookEvents.processingError),
        ),
      )
      .returning({ id: webhookEvents.id });
    if (!reclaimed) return { httpStatus: 200, result: "duplicate" };
    eventId = reclaimed.id;
  }

  const refConditions = [];
  if (verified.externalReference && /^[0-9a-f-]{36}$/i.test(verified.externalReference)) {
    refConditions.push(eq(paymentTransactions.reference, verified.externalReference));
  }
  if (verified.providerReference) refConditions.push(eq(paymentTransactions.providerReference, verified.providerReference));

  const [payment] = refConditions.length
    ? await database
        .select({ reference: paymentTransactions.reference })
        .from(paymentTransactions)
        .where(and(eq(paymentTransactions.provider, providerName), or(...refConditions)))
        .limit(1)
    : [];

  if (!payment) {
    await markEvent(database, eventId, "unknown_reference");
    return { httpStatus: 200, result: "unknown_reference" };
  }

  try {
    const view = await syncPayment(payment.reference, database);
    await markEvent(database, eventId, null);
    return { httpStatus: 200, result: "processed", payment: view };
  } catch (err) {
    await database
      .update(webhookEvents)
      .set({ processingError: err instanceof Error ? err.message.slice(0, 300) : "error" })
      .where(eq(webhookEvents.id, eventId));
    return { httpStatus: 500, result: "retry_later" }; // provider will redeliver
  }
}

/**
 * Cron safety net for lost webhooks: re-checks recent pending payments,
 * and expires those still pending after the reconcile window.
 */
export async function reconcilePendingPayments(database: Db = db, now = new Date(), limit = 100) {
  const windowHours = await getSetting(database, "reconcileWindowHours");
  const windowStart = new Date(now.getTime() - windowHours * 3_600_000);
  const recheckBefore = new Date(now.getTime() - 30_000);

  const expired = await database
    .update(paymentTransactions)
    .set({ status: "expired", failureReason: "reconcile_window_elapsed", completedAt: now })
    .where(and(eq(paymentTransactions.status, "pending"), lt(paymentTransactions.createdAt, windowStart)))
    .returning({ id: paymentTransactions.id });

  const due = await database
    .select({ reference: paymentTransactions.reference })
    .from(paymentTransactions)
    .where(
      and(
        eq(paymentTransactions.status, "pending"),
        isNotNull(paymentTransactions.providerReference),
        gt(paymentTransactions.createdAt, windowStart),
        or(isNull(paymentTransactions.lastCheckedAt), lt(paymentTransactions.lastCheckedAt, recheckBefore)),
      ),
    )
    .orderBy(sql`${paymentTransactions.createdAt} asc`)
    .limit(limit);

  let settled = 0;
  let errors = 0;
  for (const { reference } of due) {
    try {
      const v = await syncPayment(reference, database, now);
      if (v.status !== "pending") settled++;
    } catch {
      errors++;
    }
  }
  return { checked: due.length, settled, expired: expired.length, errors };
}

/** For the payer's "waiting for approval" screen. Triggers a sync at most every 5 s. */
export async function getPaymentForUser(userId: string, reference: string, database: Db = db): Promise<PaymentView> {
  const [row] = await database
    .select({ tx: paymentTransactions, productCode: products.code })
    .from(paymentTransactions)
    .innerJoin(products, eq(products.id, paymentTransactions.productId))
    .where(and(eq(paymentTransactions.reference, reference), eq(paymentTransactions.userId, userId)))
    .limit(1);
  if (!row) throw new AppError("not_found", "Paiement introuvable");
  const stale = !row.tx.lastCheckedAt || Date.now() - row.tx.lastCheckedAt.getTime() > 5_000;
  if (row.tx.status === "pending" && stale) {
    try {
      return await syncPayment(reference, database);
    } catch {
      /* provider hiccup: show last known state */
    }
  }
  return toView(row.tx, row.productCode);
}

function toView(tx: typeof paymentTransactions.$inferSelect, productCode: string): PaymentView {
  return {
    reference: tx.reference,
    status: tx.status,
    amountXaf: tx.amountXaf,
    productCode,
    fulfilled: tx.fulfilledAt !== null,
    targetListingId: tx.targetListingId,
  };
}

async function markEvent(database: Db, id: string, error: string | null) {
  await database
    .update(webhookEvents)
    .set({ processedAt: new Date(), processingError: error })
    .where(eq(webhookEvents.id, id));
}
