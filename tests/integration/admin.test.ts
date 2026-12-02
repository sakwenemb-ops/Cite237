import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { auditLog, listingMedia, listings, paymentTransactions, sessions, users } from "@/server/db/schema";
import {
  adminOverview,
  decideHeldListing,
  decidePhoto,
  findUsers,
  moderationQueue,
  recentPayments,
  recheckPayment,
  resetStrikes,
  setUserStatus,
} from "@/server/services/admin";
import { getListingForViewer, unlockContact } from "@/server/services/contact";
import { countListings, searchListings } from "@/server/services/listings";
import { startPurchase } from "@/server/services/payments";
import { createSession, userFromToken } from "@/server/services/sessions";
import { buy, createPublishedListing, createUser, mock, providerRefOf, resetDb } from "./helpers";

beforeEach(resetDb);

const held = async (publisherId: string) => {
  const l = await createPublishedListing(publisherId, "Annonce retenue");
  await db.update(listings).set({ status: "pending_review", publishedAt: null }).where(eq(listings.id, l.id));
  return l;
};

describe("admin powers are admin-only", () => {
  it("every admin function refuses verifiers and normal users, checked in the database", async () => {
    const verifier = await createUser("verifier");
    const landlord = await createUser("landlord");
    const l = await held(landlord.id);
    for (const who of [verifier.id, landlord.id]) {
      await expect(adminOverview(who)).rejects.toMatchObject({ code: "forbidden" });
      await expect(moderationQueue(who)).rejects.toMatchObject({ code: "forbidden" });
      await expect(decideHeldListing(who, l.id, "approve", null)).rejects.toMatchObject({ code: "forbidden" });
      await expect(setUserStatus(who, landlord.id, "suspended", "x")).rejects.toMatchObject({ code: "forbidden" });
      await expect(findUsers(who, "")).rejects.toMatchObject({ code: "forbidden" });
      await expect(recentPayments(who, "all", "")).rejects.toMatchObject({ code: "forbidden" });
    }
    // A suspended admin loses the powers too.
    const admin = await createUser("admin", { status: "suspended" });
    await expect(adminOverview(admin.id)).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("listings held for review", () => {
  it("approve puts it online once; a second decision is refused", async () => {
    const admin = await createUser("admin");
    const owner = await createUser("landlord", { bypassStrikes: 3 });
    const l = await held(owner.id);
    expect((await moderationQueue(admin.id)).held.map((h) => h.id)).toEqual([l.id]);
    expect(await countListings({})).toBe(0);

    await decideHeldListing(admin.id, l.id, "approve", null);
    expect(await countListings({})).toBe(1);
    await expect(decideHeldListing(admin.id, l.id, "block", "spam")).rejects.toMatchObject({ code: "conflict" });
    const log = await db.select().from(auditLog).where(eq(auditLog.entityId, l.id));
    expect(log.map((e) => e.action)).toContain("listing_approved");
  });

  it("refusing needs a reason and keeps it hidden", async () => {
    const admin = await createUser("admin");
    const owner = await createUser("landlord");
    const l = await held(owner.id);
    await expect(decideHeldListing(admin.id, l.id, "block", "  ")).rejects.toMatchObject({ message: "reason_required" });
    await decideHeldListing(admin.id, l.id, "block", "Numéro de téléphone dans les photos");
    const [row] = await db.select().from(listings).where(eq(listings.id, l.id));
    expect(row.status).toBe("blocked");
  });
});

describe("flagged photos", () => {
  it("can be approved or refused once", async () => {
    const admin = await createUser("admin");
    const owner = await createUser("landlord");
    const l = await createPublishedListing(owner.id);
    const [m] = await db.insert(listingMedia).values({ listingId: l.id, storageKey: `listings/${l.id}/x.webp`, kind: "photo", moderationStatus: "flagged", ocrText: "appelez 6 77" }).returning();
    expect((await moderationQueue(admin.id)).photos).toHaveLength(1);
    await decidePhoto(admin.id, m.id, "rejected");
    await expect(decidePhoto(admin.id, m.id, "clean")).rejects.toMatchObject({ code: "conflict" });
    const [after] = await db.select().from(listingMedia).where(eq(listingMedia.id, m.id));
    expect(after.moderationStatus).toBe("rejected");
  });
});

describe("suspending an account", () => {
  it("logs the person out, hides their listings everywhere, blocks unlocks; reactivation restores", async () => {
    const admin = await createUser("admin");
    const scammer = await createUser("landlord");
    const tenant = await createUser("tenant");
    const l = await createPublishedListing(scammer.id);
    const { token } = await createSession(scammer.id);
    await buy(tenant.id, "CONTACT_5");

    await expect(setUserStatus(admin.id, scammer.id, "suspended", "")).rejects.toMatchObject({ message: "reason_required" });
    await setUserStatus(admin.id, scammer.id, "suspended", "Arnaque signalée par 3 locataires");

    expect(await userFromToken(token)).toBeNull();
    expect(await db.select().from(sessions).where(eq(sessions.userId, scammer.id))).toHaveLength(0);
    expect(await searchListings({})).toHaveLength(0);
    await expect(getListingForViewer(l.id, { id: tenant.id, role: "tenant" })).rejects.toMatchObject({ code: "not_found" });
    await expect(unlockContact(tenant.id, l.id)).rejects.toMatchObject({ code: "not_found" });
    // The admin can still open it to investigate.
    expect((await getListingForViewer(l.id, { id: admin.id, role: "admin" })).id).toBe(l.id);

    await setUserStatus(admin.id, scammer.id, "active", null);
    expect(await searchListings({})).toHaveLength(1);
  });

  it("an admin can't suspend themselves or another admin", async () => {
    const a = await createUser("admin");
    const b = await createUser("admin");
    await expect(setUserStatus(a.id, a.id, "suspended", "x")).rejects.toMatchObject({ message: "not_yourself" });
    await expect(setUserStatus(a.id, b.id, "suspended", "x")).rejects.toMatchObject({ message: "cannot_suspend_admin" });
  });

  it("strikes can be reset", async () => {
    const admin = await createUser("admin");
    const u = await createUser("agent", { bypassStrikes: 4 });
    await resetStrikes(admin.id, u.id);
    const [after] = await db.select().from(users).where(eq(users.id, u.id));
    expect(after.bypassStrikes).toBe(0);
  });
});

describe("finding people and payments", () => {
  it("finds users by full number, partial digits or name", async () => {
    const admin = await createUser("admin");
    const u = await createUser("landlord", { fullName: "Mireille Ngono" });
    const local = u.phone.replace("+237", "");
    expect((await findUsers(admin.id, local)).map((r) => r.id)).toEqual([u.id]);
    expect((await findUsers(admin.id, local.slice(-5))).map((r) => r.id)).toContain(u.id);
    expect((await findUsers(admin.id, "ngono")).map((r) => r.id)).toEqual([u.id]);
    expect(await findUsers(admin.id, "zz%")).toHaveLength(0); // wildcards are literal
  });

  it("lists payments by status and re-checks a pending one with the provider", async () => {
    const admin = await createUser("admin");
    const tenant = await createUser("tenant");
    await buy(tenant.id, "CONTACT_1");
    const pending = await startPurchase({ userId: tenant.id, productCode: "PASS_7D", phone: "677123456", idempotencyKey: randomUUID() });

    expect(await recentPayments(admin.id, "successful", "")).toHaveLength(1);
    expect((await recentPayments(admin.id, "pending", "")).map((p) => p.reference)).toEqual([pending.reference]);
    expect(await recentPayments(admin.id, "all", pending.reference)).toHaveLength(1);
    expect(await recentPayments(admin.id, "all", "677123456")).toHaveLength(2);
    expect(await recentPayments(admin.id, "all", "not-a-ref")).toHaveLength(0);

    mock.settle(await providerRefOf(pending.reference), "successful"); // approved on the phone, webhook lost
    expect((await recheckPayment(admin.id, pending.reference)).status).toBe("successful");
    const [tx] = await db.select().from(paymentTransactions).where(eq(paymentTransactions.reference, pending.reference));
    expect(tx.status).toBe("successful");

    const o = await adminOverview(admin.id);
    expect(o.payments7d).toBe(2);
    expect(o.pendingPayments).toBe(0);
  });
});
