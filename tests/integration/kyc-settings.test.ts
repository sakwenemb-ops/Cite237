import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { auditLog, products, users } from "@/server/db/schema";
import { seedReferenceData } from "@/server/db/seed";
import { MockMessagingProvider, setMessagingProvider } from "@/server/providers/messaging";
import { LocalDiskStorage, setStorage } from "@/server/providers/storage";
import { adminProducts, adminSettings, updateProduct, updateSetting } from "@/server/services/admin-settings";
import { decideKyc, kycQueue, myKyc, readKycPhoto, submitKyc } from "@/server/services/kyc";
import { verifiedAgentIds } from "@/server/services/listings";
import { startPurchase } from "@/server/services/payments";
import { getSetting } from "@/server/services/settings";
import { buy, createUser, resetDb } from "./helpers";

const msg = new MockMessagingProvider();
beforeEach(async () => {
  await resetDb();
  setStorage(new LocalDiskStorage(mkdtempSync(path.join(tmpdir(), "kyc-"))));
  msg.outbox.length = 0;
  setMessagingProvider(msg);
});
const jpeg = () => sharp({ create: { width: 1200, height: 800, channels: 3, background: "#3366aa" } }).jpeg().toBuffer();

describe("admin prices and settings", () => {
  it("an admin changes a price; the next purchase uses it, and re-seeding keeps it", async () => {
    const admin = await createUser("admin");
    await updateProduct(admin.id, "PASS_7D", { price: "1 500", regular: "", active: true });
    const tenant = await createUser("tenant");
    const p = await startPurchase({ userId: tenant.id, productCode: "PASS_7D", phone: "677123456", idempotencyKey: crypto.randomUUID() });
    expect(p.amountXaf).toBe(1500);
    await seedReferenceData(db);
    const [after] = await db.select().from(products).where(eq(products.code, "PASS_7D"));
    expect(after).toMatchObject({ priceXaf: 1500, regularPriceXaf: null });
    const [log] = await db.select().from(auditLog).where(eq(auditLog.action, "price_changed"));
    expect(log.metadata).toMatchObject({ from: { price: 1000 }, to: { price: 1500 } });
  });

  it("taking a product off sale hides it from checkout", async () => {
    const admin = await createUser("admin");
    await updateProduct(admin.id, "CONTACT_1", { price: "300", regular: "500", active: false });
    const tenant = await createUser("tenant");
    await expect(startPurchase({ userId: tenant.id, productCode: "CONTACT_1", phone: "677123456", idempotencyKey: crypto.randomUUID() })).rejects.toMatchObject({ code: "not_found" });
  });

  it("validates prices and settings, and only admins may change them", async () => {
    const admin = await createUser("admin");
    await expect(updateProduct(admin.id, "PASS_7D", { price: "50", regular: "", active: true })).rejects.toMatchObject({ message: "invalid_price" });
    await expect(updateSetting(admin.id, "maxUnlocksPerDay", "10000")).rejects.toMatchObject({ message: "out_of_range" });
    await expect(updateSetting(admin.id, "protectedPaymentsEnabled", "true")).rejects.toMatchObject({ message: "unknown_setting" });
    await updateSetting(admin.id, "freeListingLimit", "2");
    expect(await getSetting(db, "freeListingLimit")).toBe(2);
    expect((await adminSettings(admin.id)).find((s) => s.key === "freeListingLimit")!.value).toBe(2);
    const landlord = await createUser("landlord");
    await expect(updateSetting(landlord.id, "freeListingLimit", "20")).rejects.toMatchObject({ code: "forbidden" });
    await expect(adminProducts(landlord.id)).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("agent ID check", () => {
  it("agent sends ID → admin approves → badge once on Pro Agent; documents stay private", async () => {
    const admin = await createUser("admin");
    const agent = await createUser("agent", { fullName: "Agence Centre" });
    const s = await submitKyc(agent.id, { idType: "cni", last4: "7k2a", agencyName: "Agence Centre" }, { front: await jpeg(), back: await jpeg(), selfie: await jpeg() });
    expect(s).toMatchObject({ status: "pending", idNumberLast4: "7K2A" });
    await expect(submitKyc(agent.id, { idType: "cni", last4: "7k2a", agencyName: "" }, { front: await jpeg(), back: await jpeg(), selfie: await jpeg() })).rejects.toMatchObject({ message: "already_pending" });
    expect((await kycQueue(admin.id)).map((q) => q.s.id)).toEqual([s.id]);

    // Private: the agent and admins only.
    const stranger = await createUser("tenant");
    expect(await readKycPhoto(s.idFrontKey, stranger.id)).toBeNull();
    expect(await readKycPhoto(s.idFrontKey, null)).toBeNull();
    expect(await readKycPhoto(s.idFrontKey, agent.id)).not.toBeNull();
    expect(await readKycPhoto(s.selfieKey, admin.id)).not.toBeNull();

    await decideKyc(admin.id, s.id, { approve: true });
    await expect(decideKyc(admin.id, s.id, { approve: true })).rejects.toMatchObject({ message: "already_decided" });
    const [u] = await db.select().from(users).where(eq(users.id, agent.id));
    expect(u.kycStatus).toBe("approved");
    expect(msg.lastTo(agent.phone)!.text).toContain("votre identité d'agent est vérifiée");

    expect((await verifiedAgentIds(db, [agent.id])).has(agent.id)).toBe(false); // no Pro Agent yet
    await buy(agent.id, "PRO_AGENT_MONTHLY");
    expect((await verifiedAgentIds(db, [agent.id])).has(agent.id)).toBe(true);
  });

  it("rejection needs a reason, tells the agent, and lets them send again", async () => {
    const admin = await createUser("admin");
    const agent = await createUser("agent");
    const s = await submitKyc(agent.id, { idType: "passport", last4: "1234", agencyName: "" }, { front: await jpeg(), back: null, selfie: await jpeg() });
    await expect(decideKyc(admin.id, s.id, { approve: false, reason: " " })).rejects.toMatchObject({ message: "reason_required" });
    await decideKyc(admin.id, s.id, { approve: false, reason: "Photo floue" });
    expect(msg.lastTo(agent.phone)!.text).toContain("vérification d'identité refusée (Photo floue)");
    expect((await myKyc(agent.id))!.status).toBe("rejected");
    expect((await submitKyc(agent.id, { idType: "passport", last4: "1234", agencyName: "" }, { front: await jpeg(), back: null, selfie: await jpeg() })).status).toBe("pending");
  });

  it("only agents, and bad photos are refused", async () => {
    const landlord = await createUser("landlord");
    await expect(submitKyc(landlord.id, { idType: "cni", last4: "1234", agencyName: "" }, { front: await jpeg(), back: await jpeg(), selfie: await jpeg() })).rejects.toMatchObject({ message: "agents_only" });
    const agent = await createUser("agent");
    await expect(submitKyc(agent.id, { idType: "cni", last4: "1234", agencyName: "" }, { front: Buffer.from("nope"), back: await jpeg(), selfie: await jpeg() })).rejects.toMatchObject({ code: "invalid_input" });
    expect((await myKyc(agent.id))).toBeNull();
  });
});
