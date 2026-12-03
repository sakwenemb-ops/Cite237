import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { availabilitySlots, kycSubmissions, listingMedia, listings, paymentTransactions, sessions, users, viewings } from "@/server/db/schema";
import { MockMessagingProvider, setMessagingProvider } from "@/server/providers/messaging";
import { getStorage, LocalDiskStorage, setStorage } from "@/server/providers/storage";
import { deleteAccount, maskPhone } from "@/server/services/account";
import { submitKyc } from "@/server/services/kyc";
import { createSession, userFromToken } from "@/server/services/sessions";
import { searchListings } from "@/server/services/listings";
import { buy, createPublishedListing, createUser, resetDb } from "./helpers";

const msg = new MockMessagingProvider();
beforeEach(async () => {
  await resetDb();
  setStorage(new LocalDiskStorage(mkdtempSync(path.join(tmpdir(), "acct-"))));
  msg.outbox.length = 0;
  setMessagingProvider(msg);
});
const jpeg = () => sharp({ create: { width: 1200, height: 800, channels: 3, background: "#225588" } }).jpeg().toBuffer();

describe("deleting an account", () => {
  it("erases identity, listings, photos and ID documents; tells people with a visit; keeps masked payment records", async () => {
    const agent = await createUser("agent", { fullName: "Agence Supprimée" });
    const l = await createPublishedListing(agent.id, "Appartement à supprimer");
    await getStorage().put(`listings/${l.id}/a.webp`, Buffer.from("x"), "image/webp");
    await db.insert(listingMedia).values({ listingId: l.id, storageKey: `listings/${l.id}/a.webp`, kind: "photo", moderationStatus: "clean" });
    const k = await submitKyc(agent.id, { idType: "passport", last4: "9999", agencyName: "" }, { front: await jpeg(), back: null, selfie: await jpeg() });
    await buy(agent.id, "CONTACTS_7D");
    const { token } = await createSession(agent.id);

    const tenant = await createUser("tenant");
    const [slot] = await db.insert(availabilitySlots).values({ listingId: l.id, startsAt: new Date(Date.now() + 2 * 86_400_000), endsAt: new Date(Date.now() + 2 * 86_400_000 + 3600_000) }).returning();
    await db.insert(viewings).values({ listingId: l.id, slotId: slot.id, tenantId: tenant.id, status: "confirmed", confirmedAt: new Date() });

    const [before] = await db.select().from(paymentTransactions).where(eq(paymentTransactions.userId, agent.id));
    await expect(deleteAccount(agent.id, "oui")).rejects.toMatchObject({ message: "confirm_word" });
    await deleteAccount(agent.id, "supprimer");

    const [u] = await db.select().from(users).where(eq(users.id, agent.id));
    expect(u).toMatchObject({ phone: `deleted:${agent.id}`, fullName: null, status: "deleted" });
    expect(await userFromToken(token)).toBeNull();
    expect(await db.select().from(sessions).where(eq(sessions.userId, agent.id))).toHaveLength(0);

    const [gone] = await db.select().from(listings).where(eq(listings.id, l.id));
    expect(gone).toMatchObject({ status: "archived", title: "—", contactPhone: "" });
    expect(await searchListings({})).toHaveLength(0);
    expect(await db.select().from(listingMedia).where(eq(listingMedia.listingId, l.id))).toHaveLength(0);
    expect(await getStorage().get(`listings/${l.id}/a.webp`)).toBeNull();
    expect(await db.select().from(kycSubmissions).where(eq(kycSubmissions.userId, agent.id))).toHaveLength(0);
    expect(await getStorage().get(k.selfieKey)).toBeNull();

    const [v] = await db.select().from(viewings).where(eq(viewings.tenantId, tenant.id));
    expect(v).toMatchObject({ status: "cancelled", closeReason: "account_deleted" });
    expect(msg.lastTo(tenant.phone)!.text).toContain("l'annonce a été retirée");

    const [p] = await db.select().from(paymentTransactions).where(eq(paymentTransactions.userId, agent.id));
    expect(p.payerPhone).toBe(maskPhone(before.payerPhone!));
    expect(p.payerPhone).toMatch(/^\+237•+\d\d$/);
    expect(p.payerPhone).not.toBe(before.payerPhone);
  });

  it("the same number can sign up again as a new account; staff accounts can't self-delete", async () => {
    const t = await createUser("tenant");
    const phone = t.phone;
    await deleteAccount(t.id, "DELETE");
    const again = await createUser("tenant", { phone });
    expect(again.id).not.toBe(t.id);
    const admin = await createUser("admin");
    await expect(deleteAccount(admin.id, "SUPPRIMER")).rejects.toMatchObject({ message: "staff_account" });
  });
});
