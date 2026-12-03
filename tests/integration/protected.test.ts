import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { availabilitySlots, ledgerEntries, payouts, protectedPayments, viewings } from "@/server/db/schema";
import { MockMessagingProvider, setMessagingProvider } from "@/server/providers/messaging";
import { MockPaymentProvider } from "@/server/providers/payments";
import { handlePaymentWebhook } from "@/server/services/payments";
import {
  adminDecide,
  adminProtectedList,
  confirmMoveIn,
  ledgerTotals,
  openDispute,
  protectedEligibility,
  protectedForUser,
  retryPayout,
  runProtectedJobs,
  startProtectedPayment,
  syncProtectedPayment,
} from "@/server/services/protected";
import { createPublishedListing, createUser, mock, resetDb, setSetting } from "./helpers";

const msg = new MockMessagingProvider();
beforeEach(async () => {
  await resetDb();
  msg.outbox.length = 0;
  setMessagingProvider(msg);
  await setSetting("protectedPaymentsEnabled", true);
});

const DAY = 86_400_000;

async function setup(opts: { visit?: "confirmed" | "requested" | null; payoutPhone?: string | null } = {}) {
  const landlord = await createUser("landlord", { fullName: "Mme Owona", payoutPhone: opts.payoutPhone === undefined ? "+237699112233" : opts.payoutPhone });
  const l = await createPublishedListing(landlord.id, "Studio Odza");
  const tenant = await createUser("tenant", { fullName: "Paul Ateba" });
  const visit = opts.visit === undefined ? "confirmed" : opts.visit;
  if (visit) {
    const [slot] = await db.insert(availabilitySlots).values({ listingId: l.id, startsAt: new Date(Date.now() - 2 * DAY), endsAt: new Date(Date.now() - 2 * DAY + 3600_000) }).returning();
    await db.insert(viewings).values({ listingId: l.id, slotId: slot.id, tenantId: tenant.id, status: visit });
  }
  return { landlord, l, tenant };
}

async function pay(tenantId: string, listingId: string, rentAmount = 100_000) {
  const p = await startProtectedPayment({ tenantId, listingId, rentAmount, covers: "deposit", phone: "677123456", idempotencyKey: randomUUID() });
  mock.settle(p.providerReference!, "successful");
  return syncProtectedPayment(p.reference);
}

async function transferOf(paymentId: string, kind: "release" | "refund") {
  const [p] = await db.select().from(payouts).where(eq(payouts.protectedPaymentId, paymentId));
  const all = await db.select().from(payouts).where(eq(payouts.protectedPaymentId, paymentId));
  return all.find((x) => x.kind === kind) ?? p;
}

async function ledgerSum(paymentId: string) {
  const rows = await db.select().from(ledgerEntries).where(eq(ledgerEntries.protectedPaymentId, paymentId));
  const by = (a: string) => rows.filter((r) => r.account === a).reduce((s, r) => s + r.amount, 0);
  return { total: rows.reduce((s, r) => s + r.amount, 0), escrow: by("escrow_held"), clearing: by("provider_clearing"), fee: 0 - by("platform_revenue") + 0, landlord: by("landlord_payable"), tenant: by("tenant_refunds") };
}

describe("who can pay", () => {
  it("needs the feature on, a payout number, and a confirmed visit first", async () => {
    const a = await setup({ visit: "requested" });
    expect(await protectedEligibility(a.tenant.id, a.l.id)).toEqual({ ok: false, reason: "visit_first" });
    const b = await setup({ payoutPhone: null });
    expect(await protectedEligibility(b.tenant.id, b.l.id)).toEqual({ ok: false, reason: "landlord_not_ready" });
    const c = await setup();
    expect(await protectedEligibility(c.landlord.id, c.l.id)).toEqual({ ok: false, reason: "own_listing" });
    expect(await protectedEligibility(c.tenant.id, c.l.id)).toMatchObject({ ok: true, feePercent: 3, min: 10_000 });
    await setSetting("protectedPaymentsEnabled", false);
    expect(await protectedEligibility(c.tenant.id, c.l.id)).toEqual({ ok: false, reason: "disabled" });
  });

  it("checks amounts and refuses a second open payment", async () => {
    const { l, tenant } = await setup();
    await expect(startProtectedPayment({ tenantId: tenant.id, listingId: l.id, rentAmount: 5_000, covers: "deposit", phone: "677123456", idempotencyKey: randomUUID() })).rejects.toMatchObject({ message: "amount_too_small" });
    await pay(tenant.id, l.id);
    await expect(startProtectedPayment({ tenantId: tenant.id, listingId: l.id, rentAmount: 50_000, covers: "rent", phone: "677123456", idempotencyKey: randomUUID() })).rejects.toMatchObject({ message: "already_open" });
  });

  it("a double tap returns the same payment", async () => {
    const { l, tenant } = await setup();
    const key = randomUUID();
    const a = await startProtectedPayment({ tenantId: tenant.id, listingId: l.id, rentAmount: 80_000, covers: "deposit", phone: "677123456", idempotencyKey: key });
    const b = await startProtectedPayment({ tenantId: tenant.id, listingId: l.id, rentAmount: 80_000, covers: "deposit", phone: "677123456", idempotencyKey: key });
    expect(b.id).toBe(a.id);
    expect(a).toMatchObject({ rentAmount: 80_000, feeAmount: 2_400, totalAmount: 82_400, status: "pending_payment" });
  });
});

describe("collecting", () => {
  it("successful payment → held for 7 days, both told, ledger booked", async () => {
    const { landlord, l, tenant } = await setup();
    const p = await pay(tenant.id, l.id);
    expect(p.status).toBe("held");
    expect(p.releaseDueAt!.getTime() - p.heldAt!.getTime()).toBe(7 * DAY);
    expect(msg.lastTo(tenant.phone)!.text).toContain("paiement protégé reçu, 103 000");
    expect(msg.lastTo(landlord.phone)!.text).toContain("Paul Ateba a payé 100 000");
    expect(await ledgerSum(p.id)).toMatchObject({ total: 0, escrow: -103_000, clearing: 103_000 });
  });

  it("a different amount from the provider is never accepted", async () => {
    const { l, tenant } = await setup();
    const p = await startProtectedPayment({ tenantId: tenant.id, listingId: l.id, rentAmount: 100_000, covers: "deposit", phone: "677123456", idempotencyKey: randomUUID() });
    mock.settle(p.providerReference!, "successful");
    mock.tamperAmount(p.providerReference!, 100);
    expect((await syncProtectedPayment(p.reference)).status).toBe("failed");
    expect(await db.select().from(ledgerEntries)).toHaveLength(0);
  });

  it("webhooks are only a signal: the status is read from the provider", async () => {
    const { l, tenant } = await setup();
    const p = await startProtectedPayment({ tenantId: tenant.id, listingId: l.id, rentAmount: 100_000, covers: "deposit", phone: "677123456", idempotencyKey: randomUUID() });
    const lie = await handlePaymentWebhook("mock", mock.buildWebhook(p.providerReference!, { claimedStatus: "successful" }));
    expect(lie.result).toBe("processed");
    expect((await protectedForUser(tenant.id, p.reference)).status).toBe("pending_payment"); // provider still says pending
    mock.settle(p.providerReference!, "successful");
    await handlePaymentWebhook("mock", mock.buildWebhook(p.providerReference!));
    expect((await protectedForUser(tenant.id, p.reference)).status).toBe("held");
  });
});

describe("ending well", () => {
  it("tenant confirms move-in → landlord paid → settled; ledger closes with only the fee left", async () => {
    const { landlord, l, tenant } = await setup();
    const p = await pay(tenant.id, l.id);
    await confirmMoveIn(tenant.id, p.reference);
    const po = await transferOf(p.id, "release");
    expect(po).toMatchObject({ kind: "release", amount: 100_000, recipientPhone: "+237699112233", status: "processing" });
    mock.settleTransfer(po.providerReference!, "complete");
    await handlePaymentWebhook("mock", mock.buildWebhook(po.providerReference!));
    const done = await protectedForUser(landlord.id, p.reference);
    expect(done).toMatchObject({ status: "settled", resolution: "released", releaseTrigger: "move_in", as: "landlord" });
    expect(msg.lastTo(landlord.phone)!.text).toContain("100 000 FCFA envoyés sur votre Mobile Money +237 6 99 11 22 33");
    expect(await ledgerSum(p.id)).toEqual({ total: 0, escrow: 0, clearing: 3_000, fee: 3_000, landlord: 0, tenant: 0 });
    expect(await ledgerTotals()).toMatchObject({ held: 0, fees: 3_000, cashAtProvider: 3_000 });
  });

  it("nobody else can confirm; the landlord can't release their own money", async () => {
    const { landlord, l, tenant } = await setup();
    const p = await pay(tenant.id, l.id);
    await expect(confirmMoveIn(landlord.id, p.reference)).rejects.toMatchObject({ code: "not_found" });
    const stranger = await createUser("tenant");
    await expect(protectedForUser(stranger.id, p.reference)).rejects.toMatchObject({ code: "not_found" });
  });

  it("after 7 days without news: reminder the day before, then automatic release", async () => {
    const { tenant, l } = await setup();
    const p = await pay(tenant.id, l.id);
    const r1 = await runProtectedJobs(db, new Date(p.releaseDueAt!.getTime() - 20 * 3600_000));
    expect(r1.reminders).toBe(1);
    expect(msg.lastTo(tenant.phone)!.text).toContain("seront versés au propriétaire le");
    expect((await runProtectedJobs(db, new Date(p.releaseDueAt!.getTime() - 3600_000))).reminders).toBe(0);
    const r2 = await runProtectedJobs(db, new Date(p.releaseDueAt!.getTime() + 60_000));
    expect(r2.autoReleased).toBe(1);
    expect((await protectedForUser(tenant.id, p.reference))).toMatchObject({ status: "settling", releaseTrigger: "auto" });
  });
});

describe("disputes", () => {
  it("tenant reports a problem → money frozen, landlord told; too late after the release date", async () => {
    const { landlord, l, tenant } = await setup();
    const p = await pay(tenant.id, l.id);
    await expect(openDispute(tenant.id, p.reference, "no_keys", "court")).rejects.toMatchObject({ message: "describe_more" });
    await expect(openDispute(tenant.id, p.reference, "no_keys", "Le propriétaire ne donne pas les clés", db, new Date(p.releaseDueAt!.getTime() + 1))).rejects.toMatchObject({ message: "too_late" });
    await openDispute(tenant.id, p.reference, "no_keys", "Le propriétaire ne donne pas les clés depuis 3 jours");
    expect(msg.lastTo(landlord.phone)!.text).toContain("a signalé un problème");
    // Frozen: no automatic release, no confirmation.
    expect((await runProtectedJobs(db, new Date(p.releaseDueAt!.getTime() + DAY))).autoReleased).toBe(0);
    await expect(confirmMoveIn(tenant.id, p.reference)).rejects.toMatchObject({ code: "conflict" });
    const admin = await createUser("admin");
    expect((await adminProtectedList(admin.id, "attention")).map((x) => x.reference)).toEqual([p.reference]);
  });

  it("full refund: tenant gets everything back, fee included", async () => {
    const { l, tenant } = await setup();
    const admin = await createUser("admin");
    const p = await pay(tenant.id, l.id);
    await openDispute(tenant.id, p.reference, "fake_landlord", "Ce n'était pas le vrai propriétaire du logement");
    await expect(adminDecide(admin.id, p.reference, { kind: "refund" }, "")).rejects.toMatchObject({ message: "note_required" });
    await adminDecide(admin.id, p.reference, { kind: "refund" }, "Faux propriétaire confirmé par appel");
    const po = await transferOf(p.id, "refund");
    expect(po).toMatchObject({ amount: 103_000, recipientPhone: "+237677123456" });
    mock.settleTransfer(po.providerReference!, "complete");
    await runProtectedJobs(db);
    expect(await ledgerSum(p.id)).toEqual({ total: 0, escrow: 0, clearing: 0, fee: 0, landlord: 0, tenant: 0 });
    expect((await protectedForUser(tenant.id, p.reference))).toMatchObject({ status: "settled", resolution: "refunded" });
    expect(msg.allTo(tenant.phone).some((m) => m.text.includes("103 000 FCFA remboursés au locataire"))).toBe(true);
  });

  it("partial: part back to the tenant, the rest to the landlord, two payouts", async () => {
    const { l, tenant } = await setup();
    const admin = await createUser("admin");
    const p = await pay(tenant.id, l.id);
    await openDispute(tenant.id, p.reference, "not_as_listed", "Il manque l'eau courante annoncée dans l'annonce");
    await expect(adminDecide(admin.id, p.reference, { kind: "partial", refund: 100_000 }, "Rembourser tout le loyer")).rejects.toMatchObject({ message: "invalid_refund" });
    await adminDecide(admin.id, p.reference, { kind: "partial", refund: 30_000 }, "Eau absente, accord 30 000");
    const all = await db.select().from(payouts).where(eq(payouts.protectedPaymentId, p.id));
    expect(all.map((x) => [x.kind, x.amount]).sort()).toEqual([["refund", 30_000], ["release", 70_000]]);
    for (const x of all) mock.settleTransfer(x.providerReference!, "complete");
    await runProtectedJobs(db);
    expect(await ledgerSum(p.id)).toEqual({ total: 0, escrow: 0, clearing: 3_000, fee: 3_000, landlord: 0, tenant: 0 });
    expect((await protectedForUser(tenant.id, p.reference)).status).toBe("settled");
  });

  it("only admins decide", async () => {
    const { landlord, l, tenant } = await setup();
    const p = await pay(tenant.id, l.id);
    await expect(adminDecide(landlord.id, p.reference, { kind: "release" }, "je veux mon argent")).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("payouts that go wrong", () => {
  it("provider error → retried by the job; a failed transfer can be retried by an admin with a new reference", async () => {
    const { l, tenant } = await setup();
    const admin = await createUser("admin");
    const p = await pay(tenant.id, l.id);
    MockPaymentProvider.failNextTransfer();
    await confirmMoveIn(tenant.id, p.reference);
    let po = await transferOf(p.id, "release");
    expect(po).toMatchObject({ status: "pending", attempts: 1 });
    expect(po.lastError).toContain("insufficient balance");

    await runProtectedJobs(db); // second attempt works
    po = await transferOf(p.id, "release");
    expect(po.status).toBe("processing");
    mock.settleTransfer(po.providerReference!, "failed");
    await runProtectedJobs(db);
    po = await transferOf(p.id, "release");
    expect(po.status).toBe("failed");
    expect((await adminProtectedList(admin.id, "attention")).map((x) => x.id)).toEqual([p.id]);

    const oldRef = po.reference;
    await retryPayout(admin.id, po.id);
    po = await transferOf(p.id, "release");
    expect(po.reference).not.toBe(oldRef);
    mock.settleTransfer(po.providerReference!, "complete");
    await runProtectedJobs(db);
    expect((await protectedForUser(tenant.id, p.reference)).status).toBe("settled");
    expect(await ledgerSum(p.id)).toMatchObject({ escrow: 0, landlord: 0, clearing: 3_000 });
  });

  it("the ledger can't be edited or deleted", async () => {
    const { l, tenant } = await setup();
    await pay(tenant.id, l.id);
    const why = (e: unknown) => String((e as { cause?: { message?: string } }).cause?.message ?? (e as Error).message);
    expect(why(await db.execute(sql`update ledger_entries set amount = 0`).catch((e) => e))).toMatch(/append-only/);
    expect(why(await db.execute(sql`delete from ledger_entries`).catch((e) => e))).toMatch(/append-only/);
  });

  it("abandoned prompts expire after 24 hours", async () => {
    const { l, tenant } = await setup();
    const p = await startProtectedPayment({ tenantId: tenant.id, listingId: l.id, rentAmount: 100_000, covers: "deposit", phone: "677123456", idempotencyKey: randomUUID() });
    await db.update(protectedPayments).set({ createdAt: new Date(Date.now() - 25 * 3600_000) }).where(eq(protectedPayments.id, p.id));
    expect((await runProtectedJobs(db)).expired).toBe(1);
  });
});
