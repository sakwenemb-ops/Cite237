import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { listings, properties } from "@/server/db/schema";
import { CHECKLIST } from "@/server/domain/verification";
import { MockMessagingProvider, setMessagingProvider } from "@/server/providers/messaging";
import { LocalDiskStorage, setStorage } from "@/server/providers/storage";
import { searchListings } from "@/server/services/listings";
import {
  addEvidencePhoto,
  adminQueue,
  assignVerification,
  cancelVerification,
  decideVerification,
  readEvidencePhoto,
  requestVerification,
  submitVisit,
  taskForStaff,
  verificationForOwner,
  verifierAssignments,
} from "@/server/services/verification";
import { createPublishedListing, createUser, resetDb } from "./helpers";

const sms = new MockMessagingProvider();
beforeEach(async () => {
  await resetDb();
  setStorage(new LocalDiskStorage(mkdtempSync(path.join(tmpdir(), "cite-verif-"))));
  sms.outbox.length = 0;
  setMessagingProvider(sms);
});

const photo = () => sharp({ create: { width: 1200, height: 900, channels: 3, background: "#5a6" } }).jpeg().toBuffer();
const answers = (overrides: Record<string, boolean> = {}) =>
  Object.fromEntries(CHECKLIST.map((c) => [c.key, { passed: overrides[c.key] ?? true }]));
const YAOUNDE = { lat: 3.8667, lng: 11.5167, accuracyM: 12 };

async function setup() {
  const landlord = await createUser("landlord");
  const admin = await createUser("admin");
  const verifier = await createUser("verifier");
  const listing = await createPublishedListing(landlord.id);
  return { landlord, admin, verifier, listing };
}

async function visited(s: Awaited<ReturnType<typeof setup>>, checks = answers()) {
  const task = await requestVerification(s.landlord.id, s.listing.id);
  await assignVerification(s.admin.id, task.id, s.verifier.id);
  await addEvidencePhoto(s.verifier.id, task.id, await photo());
  await addEvidencePhoto(s.verifier.id, task.id, await photo());
  await submitVisit(s.verifier.id, task.id, { answers: checks, ...YAOUNDE, notes: "Propriétaire présent, CNI vérifiée." });
  return task;
}

describe("full flow", () => {
  it("request → assign → visit → approve: listing verified for 90 days, GPS saved, owner notified", async () => {
    const s = await setup();
    const task = await visited(s);
    await decideVerification(s.admin.id, task.id, { approve: true });

    const [l] = await db.select().from(listings).where(eq(listings.id, s.listing.id));
    expect(Math.round((l.verificationExpiresAt!.getTime() - l.verifiedAt!.getTime()) / 86_400_000)).toBe(90);
    const [p] = await db.select().from(properties).where(eq(properties.id, l.propertyId));
    expect(p).toMatchObject({ verifiedLat: "3.866700", verifiedLng: "11.516700" });
    expect(sms.lastTo(s.landlord.phone)!.text).toContain("est vérifiée pour 90 jours");
    expect((await searchListings({}))[0].verified).toBe(true);
    expect((await verificationForOwner(s.landlord.id, s.listing.id)).verifiedUntil).not.toBeNull();
  });

  it("rejection needs a reason, keeps the listing unverified and tells the owner why", async () => {
    const s = await setup();
    const task = await visited(s);
    await expect(decideVerification(s.admin.id, task.id, { approve: false, reason: "" })).rejects.toMatchObject({ message: "reason_required" });
    await decideVerification(s.admin.id, task.id, { approve: false, reason: "Photos ne correspondent pas au logement." });
    const [l] = await db.select().from(listings).where(eq(listings.id, s.listing.id));
    expect(l.verifiedAt).toBeNull();
    expect(sms.lastTo(s.landlord.phone)!.text).toContain("Motif : Photos ne correspondent pas");
    // The owner can ask again after a rejection.
    await expect(requestVerification(s.landlord.id, s.listing.id)).resolves.toBeTruthy();
  });

  it("can't approve when a critical check failed", async () => {
    const s = await setup();
    const task = await visited(s, answers({ owner_identity: false }));
    await expect(decideVerification(s.admin.id, task.id, { approve: true })).rejects.toMatchObject({ message: "critical_check_failed" });
  });

  it("a decision can only happen once, even if two admins click at the same time", async () => {
    const s = await setup();
    const admin2 = await createUser("admin");
    const task = await visited(s);
    const results = await Promise.allSettled([
      decideVerification(s.admin.id, task.id, { approve: true }),
      decideVerification(admin2.id, task.id, { approve: false, reason: "Désaccord simultané" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
});

describe("requests", () => {
  it("only the owner, only live listings, one open request at a time (race-safe)", async () => {
    const s = await setup();
    const stranger = await createUser("landlord");
    await expect(requestVerification(stranger.id, s.listing.id)).rejects.toMatchObject({ code: "not_found" });
    const results = await Promise.allSettled([1, 2, 3].map(() => requestVerification(s.landlord.id, s.listing.id)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { message: "already_requested" } });
    await db.update(listings).set({ status: "draft" }).where(eq(listings.id, s.listing.id));
    const other = await createPublishedListing(s.landlord.id);
    await db.update(listings).set({ status: "draft" }).where(eq(listings.id, other.id));
    await expect(requestVerification(s.landlord.id, other.id)).rejects.toMatchObject({ message: "listing_not_live" });
  });

  it("already-verified listings can't re-request until the renewal window", async () => {
    const s = await setup();
    const task = await visited(s);
    await decideVerification(s.admin.id, task.id, { approve: true });
    await expect(requestVerification(s.landlord.id, s.listing.id)).rejects.toMatchObject({ message: "already_verified" });
  });

  it("owner can cancel before the visit, not after", async () => {
    const s = await setup();
    const t1 = await requestVerification(s.landlord.id, s.listing.id);
    await cancelVerification(s.landlord.id, t1.id);
    const t2 = await visited(s);
    await expect(cancelVerification(s.landlord.id, t2.id)).rejects.toMatchObject({ message: "invalid_transition" });
  });
});

describe("roles and access", () => {
  it("only admins assign, only to active verifiers, never to the owner", async () => {
    const s = await setup();
    const task = await requestVerification(s.landlord.id, s.listing.id);
    await expect(assignVerification(s.verifier.id, task.id, s.verifier.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(assignVerification(s.admin.id, task.id, s.landlord.id)).rejects.toMatchObject({ message: "not_a_verifier" });
    await assignVerification(s.admin.id, task.id, s.verifier.id);
    expect(await verifierAssignments(s.verifier.id)).toHaveLength(1);
    expect(await adminQueue(s.admin.id)).toHaveLength(1);
    await expect(adminQueue(s.verifier.id)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("only the assigned verifier can add evidence or submit; staff details are hidden from everyone else", async () => {
    const s = await setup();
    const otherVerifier = await createUser("verifier");
    const task = await requestVerification(s.landlord.id, s.listing.id);
    await assignVerification(s.admin.id, task.id, s.verifier.id);
    await expect(addEvidencePhoto(otherVerifier.id, task.id, await photo())).rejects.toMatchObject({ code: "not_found" });
    await expect(taskForStaff(otherVerifier.id, task.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(taskForStaff(s.landlord.id, task.id)).rejects.toMatchObject({ code: "not_found" });
    const view = await taskForStaff(s.verifier.id, task.id);
    expect(view.info.ownerPhone).toBe(s.landlord.phone); // verifier needs it to book the visit
  });

  it("submission needs a complete checklist, ≥2 photos and a GPS fix in Cameroon", async () => {
    const s = await setup();
    const task = await requestVerification(s.landlord.id, s.listing.id);
    await assignVerification(s.admin.id, task.id, s.verifier.id);
    await addEvidencePhoto(s.verifier.id, task.id, await photo());
    await expect(submitVisit(s.verifier.id, task.id, { answers: answers(), ...YAOUNDE })).rejects.toMatchObject({ message: "photos_required" });
    await addEvidencePhoto(s.verifier.id, task.id, await photo());
    const partial = answers();
    delete partial.access;
    await expect(submitVisit(s.verifier.id, task.id, { answers: partial, ...YAOUNDE })).rejects.toMatchObject({ message: "checklist_incomplete" });
    await expect(submitVisit(s.verifier.id, task.id, { answers: answers(), lat: 48.85, lng: 2.35, accuracyM: 10 })).rejects.toMatchObject({ message: "invalid_location" });
    await submitVisit(s.verifier.id, task.id, { answers: answers(), ...YAOUNDE });
    // Once submitted the verifier can't add or change evidence.
    await expect(addEvidencePhoto(s.verifier.id, task.id, await photo())).rejects.toMatchObject({ message: "invalid_transition" });
  });

  it("evidence photos are visible to admins and the assigned verifier only", async () => {
    const s = await setup();
    const task = await requestVerification(s.landlord.id, s.listing.id);
    await assignVerification(s.admin.id, task.id, s.verifier.id);
    const p = await addEvidencePhoto(s.verifier.id, task.id, await photo());
    expect(await readEvidencePhoto(p.storageKey, s.admin.id)).not.toBeNull();
    expect(await readEvidencePhoto(p.storageKey, s.verifier.id)).not.toBeNull();
    expect(await readEvidencePhoto(p.storageKey, s.landlord.id)).toBeNull();
    expect(await readEvidencePhoto(p.storageKey, null)).toBeNull();
  });
});
