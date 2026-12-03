import { randomUUID } from "node:crypto";
import { count, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { listingBoosts, paymentTransactions, userSubscriptions, webhookEvents } from "@/server/db/schema";
import { handlePaymentWebhook, reconcilePendingPayments, startPurchase, syncPayment } from "@/server/services/payments";
import { searchListings } from "@/server/services/listings";
import { buy, createPublishedListing, createUser, mock, providerRefOf, resetDb } from "./helpers";

beforeEach(resetDb);

describe("listing boosts", () => {
  it("pending → webhook → successful → boost active → pinned first in search", async () => {
    const landlord = await createUser("landlord");
    const older = await createPublishedListing(landlord.id, "Studio moderne à Odza, bordure de route");
    await new Promise((r) => setTimeout(r, 5));
    await createPublishedListing(landlord.id, "Appartement récent à Odza, 3 chambres");

    const started = await startPurchase({ userId: landlord.id, productCode: "BOOST_7D", phone: "6 77 12 34 56", idempotencyKey: randomUUID(), targetListingId: older.id });
    expect(started).toMatchObject({ status: "pending", amountXaf: 1000, fulfilled: false });

    // Before payment: newest first, nothing featured.
    expect((await searchListings({}))[0].featured).toBe(false);

    const providerRef = await providerRefOf(started.reference);
    mock.settle(providerRef, "successful");
    const outcome = await handlePaymentWebhook("mock", mock.buildWebhook(providerRef));
    expect(outcome).toMatchObject({ httpStatus: 200, result: "processed", payment: { status: "successful", fulfilled: true } });

    const results = await searchListings({});
    expect(results[0]).toMatchObject({ id: older.id, featured: true });
    expect(results[1].featured).toBe(false);
  });

  it("buying again while active extends the end date (stacking)", async () => {
    const landlord = await createUser("landlord");
    const l = await createPublishedListing(landlord.id);
    await buy(landlord.id, "BOOST_7D", l.id);
    await buy(landlord.id, "BOOST_7D", l.id);
    const boosts = await db.select().from(listingBoosts).where(eq(listingBoosts.listingId, l.id)).orderBy(listingBoosts.endsAt);
    expect(boosts).toHaveLength(2);
    expect(boosts[1].startsAt.getTime()).toBe(boosts[0].endsAt.getTime());
  });

  it("cannot boost someone else's listing", async () => {
    const owner = await createUser("landlord");
    const other = await createUser("landlord");
    const l = await createPublishedListing(owner.id);
    await expect(
      startPurchase({ userId: other.id, productCode: "BOOST_7D", phone: "677123456", idempotencyKey: randomUUID(), targetListingId: l.id }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("webhook security & idempotency", () => {
  async function pendingBoost() {
    const landlord = await createUser("landlord");
    const l = await createPublishedListing(landlord.id);
    const started = await startPurchase({ userId: landlord.id, productCode: "BOOST_7D", phone: "677123456", idempotencyKey: randomUUID(), targetListingId: l.id });
    return { started, providerRef: await providerRefOf(started.reference), listing: l };
  }

  it("the same webhook delivered 3 times activates exactly once", async () => {
    const { providerRef, listing } = await pendingBoost();
    mock.settle(providerRef, "successful");
    const webhook = mock.buildWebhook(providerRef, { eventId: "evt_same" });
    const results = await Promise.all([1, 2, 3].map(() => handlePaymentWebhook("mock", webhook)));
    expect(results.map((r) => r.result).sort()).toEqual(["duplicate", "duplicate", "processed"].sort());
    const [{ n }] = await db.select({ n: count() }).from(listingBoosts).where(eq(listingBoosts.listingId, listing.id));
    expect(n).toBe(1);
  });

  it("different events for the same payment still fulfil only once", async () => {
    const { providerRef, listing } = await pendingBoost();
    mock.settle(providerRef, "successful");
    await Promise.all(["a", "b", "c"].map((id) => handlePaymentWebhook("mock", mock.buildWebhook(providerRef, { eventId: id }))));
    const [{ n }] = await db.select({ n: count() }).from(listingBoosts).where(eq(listingBoosts.listingId, listing.id));
    expect(n).toBe(1);
  });

  it("rejects a webhook with an invalid signature", async () => {
    const { providerRef, started } = await pendingBoost();
    mock.settle(providerRef, "successful");
    const forged = mock.buildWebhook(providerRef, { secret: "attacker-secret" });
    expect(await handlePaymentWebhook("mock", forged)).toMatchObject({ httpStatus: 401 });
    const [tx] = await db.select().from(paymentTransactions).where(eq(paymentTransactions.reference, started.reference));
    expect(tx.status).toBe("pending");
  });

  it("never trusts the webhook body: claims 'successful' while the provider says pending → nothing granted", async () => {
    const { providerRef, listing, started } = await pendingBoost();
    const lying = mock.buildWebhook(providerRef, { claimedStatus: "successful" });
    const out = await handlePaymentWebhook("mock", lying);
    expect(out).toMatchObject({ result: "processed", payment: { status: "pending", fulfilled: false } });
    const [{ n }] = await db.select({ n: count() }).from(listingBoosts).where(eq(listingBoosts.listingId, listing.id));
    expect(n).toBe(0);
    expect(started.status).toBe("pending");
  });

  it("amount mismatch reported by the provider → failed, nothing granted", async () => {
    const { providerRef, listing } = await pendingBoost();
    mock.settle(providerRef, "successful");
    mock.tamperAmount(providerRef, 100);
    const out = await handlePaymentWebhook("mock", mock.buildWebhook(providerRef));
    expect(out).toMatchObject({ payment: { status: "failed" } });
    const [{ n }] = await db.select({ n: count() }).from(listingBoosts).where(eq(listingBoosts.listingId, listing.id));
    expect(n).toBe(0);
  });

  it("failed payment grants nothing and later 'success' cannot flip it", async () => {
    const { providerRef, started } = await pendingBoost();
    mock.settle(providerRef, "failed");
    await handlePaymentWebhook("mock", mock.buildWebhook(providerRef));
    mock.settle(providerRef, "successful");
    const view = await syncPayment(started.reference);
    expect(view).toMatchObject({ status: "failed", fulfilled: false });
  });

  it("unknown reference is acknowledged (200) so the provider stops retrying", async () => {
    const out = await handlePaymentWebhook("mock", mock.buildWebhook("MOCK-does-not-exist"));
    expect(out).toMatchObject({ httpStatus: 200, result: "unknown_reference" });
  });

  it("provider status API down → 500 (retry), then the redelivery is processed, not skipped", async () => {
    const { providerRef, started } = await pendingBoost();
    mock.settle(providerRef, "successful");
    const webhook = mock.buildWebhook(providerRef, { eventId: "evt_retry" });
    const spy = vi.spyOn(mock, "getStatus").mockRejectedValueOnce(new Error("timeout"));
    expect(await handlePaymentWebhook("mock", webhook)).toMatchObject({ httpStatus: 500 });
    spy.mockRestore();
    expect(await handlePaymentWebhook("mock", webhook)).toMatchObject({ result: "processed", payment: { status: "successful" } });
    const [evt] = await db.select().from(webhookEvents).where(eq(webhookEvents.dedupeKey, "evt_retry"));
    expect(evt.processedAt).not.toBeNull();
    expect((await syncPayment(started.reference)).fulfilled).toBe(true);
  });

  it("Idempotency-Key: a double tap creates one transaction and one USSD prompt", async () => {
    const tenant = await createUser("tenant");
    const key = randomUUID();
    const collect = vi.spyOn(mock, "collect");
    const [a, b] = await Promise.all([
      startPurchase({ userId: tenant.id, productCode: "PASS_7D", phone: "677123456", idempotencyKey: key }),
      startPurchase({ userId: tenant.id, productCode: "PASS_7D", phone: "677123456", idempotencyKey: key }),
    ]);
    expect(a.reference).toBe(b.reference);
    expect(collect).toHaveBeenCalledTimes(1);
    collect.mockRestore();
  });

  it("rejects invalid phone numbers before contacting the provider", async () => {
    const tenant = await createUser("tenant");
    await expect(
      startPurchase({ userId: tenant.id, productCode: "PASS_7D", phone: "12345", idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: "invalid_input" });
  });
});

describe("reconciliation (lost webhooks)", () => {
  it("settles a paid transaction whose webhook never arrived, and expires stale ones", async () => {
    const tenant = await createUser("tenant");
    const paid = await startPurchase({ userId: tenant.id, productCode: "PASS_30D", phone: "677123456", idempotencyKey: randomUUID() });
    mock.settle(await providerRefOf(paid.reference), "successful");

    const stale = await startPurchase({ userId: tenant.id, productCode: "CONTACT_1", phone: "677123456", idempotencyKey: randomUUID() });
    await db.update(paymentTransactions).set({ createdAt: new Date(Date.now() - 25 * 3_600_000) }).where(eq(paymentTransactions.reference, stale.reference));

    const report = await reconcilePendingPayments();
    expect(report).toMatchObject({ settled: 1, expired: 1, errors: 0 });
    expect((await syncPayment(paid.reference)).fulfilled).toBe(true);
    expect((await syncPayment(stale.reference)).status).toBe("expired");
  });
});

describe("subscriptions", () => {
  it("only agents can buy Pro Agent", async () => {
    const landlord = await createUser("landlord");
    await expect(
      startPurchase({ userId: landlord.id, productCode: "PRO_AGENT_MONTHLY", phone: "677123456", idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("renewal stacks: monthly then quarterly = 120 days of coverage", async () => {
    const agent = await createUser("agent");
    await buy(agent.id, "PRO_AGENT_MONTHLY");
    await buy(agent.id, "PRO_AGENT_QUARTERLY");
    const subs = await db.select().from(userSubscriptions).where(eq(userSubscriptions.userId, agent.id)).orderBy(userSubscriptions.currentPeriodEnd);
    const span = subs[1].currentPeriodEnd.getTime() - subs[0].currentPeriodStart.getTime();
    expect(Math.round(span / 86_400_000)).toBe(120);
  });
});

describe("Mobile Money prompt limits", () => {
  it("one account can't fire more than 5 prompts in 10 minutes; a double tap doesn't count", async () => {
    const u = await createUser("tenant");
    const key = crypto.randomUUID();
    for (let i = 0; i < 5; i++) await startPurchase({ userId: u.id, productCode: "CONTACT_1", phone: "677123456", idempotencyKey: i === 0 ? key : crypto.randomUUID() });
    await expect(startPurchase({ userId: u.id, productCode: "CONTACT_1", phone: "677123456", idempotencyKey: key })).resolves.toBeTruthy(); // replay
    await expect(startPurchase({ userId: u.id, productCode: "CONTACT_1", phone: "677123456", idempotencyKey: crypto.randomUUID() })).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("one phone number can't be flooded from several accounts", async () => {
    for (let i = 0; i < 6; i++) {
      const u = await createUser("tenant");
      await startPurchase({ userId: u.id, productCode: "CONTACT_1", phone: "699887766", idempotencyKey: crypto.randomUUID() });
    }
    const attacker = await createUser("tenant");
    await expect(startPurchase({ userId: attacker.id, productCode: "CONTACT_1", phone: "699887766", idempotencyKey: crypto.randomUUID() })).rejects.toMatchObject({ code: "rate_limited" });
  });
});
