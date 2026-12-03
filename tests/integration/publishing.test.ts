import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { listings, properties, users } from "@/server/db/schema";
import { FakeOcr, setOcr } from "@/server/providers/ocr";
import { LocalDiskStorage, setStorage } from "@/server/providers/storage";
import { addListingPhoto } from "@/server/services/media";
import {
  becomePublisher,
  changeListingStatus,
  createDraftListing,
  listMyListings,
  publishFromDashboard,
  updateListingDetails,
  type DraftInput,
} from "@/server/services/publishing";
import { buy, createUser, resetDb, setSetting } from "./helpers";

beforeEach(async () => {
  await resetDb();
  setStorage(new LocalDiskStorage(mkdtempSync(path.join(tmpdir(), "cite-pub-"))));
  setOcr(new FakeOcr());
});

const draft = (over: Partial<DraftInput> = {}): DraftInput => ({
  propertyType: "studio",
  bedrooms: 1,
  neighbourhoodSlug: "odza",
  landmark: "Borne 10, après la pharmacie",
  title: "Studio moderne à Odza borne 10",
  description: "Studio neuf, cuisine américaine, douche interne, compteur prépayé.",
  rentMonthly: 65000,
  whatsapp: true,
  details: { advanceMonths: 6, depositMonths: 1, agentFeeMonths: 1, water: "borehole", power: "own_prepaid", road: "paved", generator: false, gated: true, guard: false, taxiMinutes: 5 },
  ...over,
});

const photo = () => sharp({ create: { width: 1200, height: 900, channels: 3, background: "#456" } }).jpeg().toBuffer();

describe("wizard", () => {
  it("creates a draft with the publisher's own verified number", async () => {
    const landlord = await createUser("landlord");
    const l = await createDraftListing(landlord.id, draft());
    expect(l).toMatchObject({ status: "draft", contactPhone: landlord.phone, contactWhatsapp: landlord.phone });
  });

  it("blocks contact details in the text and leaves no orphan property behind", async () => {
    const landlord = await createUser("landlord");
    await expect(
      createDraftListing(landlord.id, draft({ description: "Très beau studio. Appelez le 6 77 12 34 56 pour visiter." })),
    ).rejects.toMatchObject({ code: "contact_details_in_listing" });
    expect(await db.select().from(properties).where(eq(properties.ownerId, landlord.id))).toHaveLength(0);
  });

  it.each([
    [{ title: "Court" }, "invalid_title"],
    [{ description: "Trop court" }, "invalid_description"],
    [{ rentMonthly: 100 }, "invalid_rent"],
    [{ propertyType: "castle" }, "invalid_type"],
    [{ neighbourhoodSlug: "paris-15" }, "invalid_neighbourhood"],
  ] as const)("validates %o", async (over, message) => {
    const landlord = await createUser("landlord");
    await expect(createDraftListing(landlord.id, draft(over as Partial<DraftInput>))).rejects.toMatchObject({ message });
  });

  it("house hunters can't publish until they switch to landlord", async () => {
    const tenant = await createUser("tenant");
    await expect(createDraftListing(tenant.id, draft())).rejects.toMatchObject({ code: "forbidden" });
    await becomePublisher(tenant.id, "landlord");
    await expect(createDraftListing(tenant.id, draft())).resolves.toBeTruthy();
  });

  it("staff can't be downgraded through becomePublisher", async () => {
    const admin = await createUser("admin");
    await expect(becomePublisher(admin.id, "landlord")).rejects.toMatchObject({ message: "role_locked" });
    const [u] = await db.select().from(users).where(eq(users.id, admin.id));
    expect(u.role).toBe("admin");
  });
});

describe("publishing", () => {
  it("needs at least one approved photo", async () => {
    const landlord = await createUser("landlord");
    const l = await createDraftListing(landlord.id, draft());
    await expect(publishFromDashboard(landlord.id, l.id)).rejects.toMatchObject({ message: "photo_required" });
    await addListingPhoto(landlord.id, l.id, await photo());
    await expect(publishFromDashboard(landlord.id, l.id)).rejects.toMatchObject({ code: "listing_limit_reached", details: { pay: "PUBLISH_LISTING" } });
    // Paying the 1 000 FCFA fee puts a ready listing online straight away.
    await buy(landlord.id, "PUBLISH_LISTING", l.id);
    const [row] = await db.select().from(listings).where(eq(listings.id, l.id));
    expect(row.status).toBe("published");
  });

  it("a paid listing can be paused and resumed freely", async () => {
    const landlord = await createUser("landlord");
    const l = await createDraftListing(landlord.id, draft());
    await addListingPhoto(landlord.id, l.id, await photo());
    await buy(landlord.id, "PUBLISH_LISTING", l.id);
    await changeListingStatus(landlord.id, l.id, "pause");
    expect((await changeListingStatus(landlord.id, l.id, "resume")).status).toBe("published");
  });

  it("pause → resume re-applies the quota for unpaid listings (free slots set by the admin)", async () => {
    await setSetting("freeListingLimit", 2);
    const landlord = await createUser("landlord");
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const l = await createDraftListing(landlord.id, draft({ title: `Studio moderne numéro ${i} à Odza` }));
      await addListingPhoto(landlord.id, l.id, await photo());
      ids.push(l.id);
    }
    await publishFromDashboard(landlord.id, ids[0]);
    await publishFromDashboard(landlord.id, ids[1]);
    await changeListingStatus(landlord.id, ids[0], "pause");
    await publishFromDashboard(landlord.id, ids[2]); // the freed slot
    await expect(changeListingStatus(landlord.id, ids[0], "resume")).rejects.toMatchObject({ code: "listing_limit_reached" });
  });

  it("only valid status changes are allowed", async () => {
    const landlord = await createUser("landlord");
    const l = await createDraftListing(landlord.id, draft());
    await expect(changeListingStatus(landlord.id, l.id, "pause")).rejects.toMatchObject({ message: "invalid_transition" });
    await expect(changeListingStatus(landlord.id, l.id, "rented")).rejects.toMatchObject({ message: "invalid_transition" });
    expect((await changeListingStatus(landlord.id, l.id, "archive")).status).toBe("archived");
  });

  it("edits go through the contact guard too", async () => {
    const landlord = await createUser("landlord");
    const l = await createDraftListing(landlord.id, draft());
    await expect(
      updateListingDetails(landlord.id, l.id, { title: "Studio moderne à Odza borne 10", description: "Écrivez-moi sur wa.me/237677123456 svp merci", rentMonthly: 60000, whatsapp: false, details: draft().details }),
    ).rejects.toMatchObject({ code: "contact_details_in_listing" });
    const ok = await updateListingDetails(landlord.id, l.id, { title: "Studio moderne à Odza borne 10", description: "Studio rénové, très lumineux, quartier calme.", rentMonthly: 60000, whatsapp: false, details: draft().details });
    expect(ok).toMatchObject({ rentMonthly: 60000, contactWhatsapp: null });
  });

  it("others can't edit, publish or change status", async () => {
    const owner = await createUser("landlord");
    const other = await createUser("landlord");
    const l = await createDraftListing(owner.id, draft());
    await expect(changeListingStatus(other.id, l.id, "archive")).rejects.toMatchObject({ code: "not_found" });
    await expect(
      updateListingDetails(other.id, l.id, { title: "Titre piraté pour test", description: "Description piratée pour le test.", rentMonthly: 1000000, whatsapp: false, details: draft().details }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("dashboard", () => {
  it("lists my listings with quota, cover and photo count; stats only with a plan", async () => {
    const landlord = await createUser("landlord");
    const l = await createDraftListing(landlord.id, draft());
    await addListingPhoto(landlord.id, l.id, await photo());
    await buy(landlord.id, "PUBLISH_LISTING", l.id);

    const free = await listMyListings(landlord.id);
    expect(free).toMatchObject({ live: 1, limit: 0, hasAnalytics: false });
    expect(free.items[0]).toMatchObject({ status: "published", photoCount: 1, stats: null });
    expect(free.items[0].coverKey).toMatch(/^listings\/.+\.webp$/);

    await buy(landlord.id, "LANDLORD_PLUS_MONTHLY");
    const paid = await listMyListings(landlord.id);
    expect(paid).toMatchObject({ limit: 10, hasAnalytics: true });
    expect(paid.items[0].stats).toEqual({ views: 0, unlocks: 0, whatsappClicks: 0 });
  });
});
