import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { favorites, listings } from "@/server/db/schema";
import { deleteAccount } from "@/server/services/account";
import { getListingForViewer } from "@/server/services/contact";
import { myFavorites, toggleFavorite } from "@/server/services/favorites";
import { searchListings } from "@/server/services/listings";
import { createDraftListing, updateListingDetails } from "@/server/services/publishing";
import { createPublishedListing, createUser, resetDb } from "./helpers";

beforeEach(resetDb);

const details = { advanceMonths: 6, depositMonths: 1, agentFeeMonths: 2, water: "borehole" as const, power: "own_prepaid" as const, road: "paved" as const, generator: true, gated: true, guard: false, taxiMinutes: 5 };
const draft = { propertyType: "studio", bedrooms: 1, neighbourhoodSlug: "odza", title: "Studio moderne à Odza borne 10", description: "Studio neuf, cuisine américaine, douche interne.", rentMonthly: 65000, whatsapp: true, details };

describe("move-in conditions and everyday life", () => {
  it("are saved; only agents can ask a commission", async () => {
    const landlord = await createUser("landlord");
    const agent = await createUser("agent");
    const a = await createDraftListing(landlord.id, draft);
    const b = await createDraftListing(agent.id, draft);
    expect(a).toMatchObject({ advanceMonths: 6, depositMonths: 1, agentFeeMonths: 0, water: "borehole", generator: true, taxiMinutes: 5 });
    expect(b.agentFeeMonths).toBe(2);
    const edited = await updateListingDetails(agent.id, b.id, { title: draft.title, description: draft.description, rentMonthly: 70000, whatsapp: true, details: { ...details, advanceMonths: 3, water: null } });
    expect(edited).toMatchObject({ advanceMonths: 3, water: null, rentMonthly: 70000 });
  });

  it("show on the listing page data, and filter the search", async () => {
    const owner = await createUser("landlord");
    const cheapEntry = await createPublishedListing(owner.id, "Appartement 2 chambres avance 3 mois");
    const bigEntry = await createPublishedListing(owner.id, "Appartement 2 chambres avance 12 mois");
    const unknown = await createPublishedListing(owner.id, "Appartement 2 chambres conditions inconnues");
    await db.update(listings).set({ advanceMonths: 3, depositMonths: 1, water: "running", power: "own_prepaid", road: "paved" }).where(eq(listings.id, cheapEntry.id));
    await db.update(listings).set({ advanceMonths: 12, depositMonths: 2, water: "tank", power: "shared", road: "dirt_rainy" }).where(eq(listings.id, bigEntry.id));

    const ids = async (q: Parameters<typeof searchListings>[0]) => (await searchListings(q)).map((l) => l.id).sort();
    expect(await ids({ maxAdvance: 3 })).toEqual([cheapEntry.id]); // unknown advance is not "3 months or less"
    expect(await ids({ maxAdvance: 6, waterOk: true, ownMeter: true, paved: true })).toEqual([cheapEntry.id]);
    expect((await ids({})).length).toBe(3);

    const page = await getListingForViewer(cheapEntry.id, null);
    expect(page.life).toMatchObject({ advanceMonths: 3, depositMonths: 1, water: "running" });
    expect(page.isPublic).toBe(true);
    expect((await getListingForViewer(unknown.id, null)).life.advanceMonths).toBeNull();
  });
});

describe("favourites", () => {
  it("toggle on and off; only visible listings; rented ones stay listed as unavailable", async () => {
    const owner = await createUser("landlord");
    const tenant = await createUser("tenant");
    const l = await createPublishedListing(owner.id);
    expect(await toggleFavorite(tenant.id, l.id)).toBe(true);
    expect((await myFavorites(tenant.id)).map((f) => [f.id, f.available])).toEqual([[l.id, true]]);

    await db.update(listings).set({ status: "rented" }).where(eq(listings.id, l.id));
    expect((await myFavorites(tenant.id))[0].available).toBe(false);
    expect(await toggleFavorite(tenant.id, l.id)).toBe(false); // can still be removed
    await expect(toggleFavorite(tenant.id, l.id)).rejects.toMatchObject({ code: "not_found" }); // but not re-added
    expect(await myFavorites(tenant.id)).toHaveLength(0);
  });

  it("are erased with the account", async () => {
    const owner = await createUser("landlord");
    const tenant = await createUser("tenant");
    const l = await createPublishedListing(owner.id);
    await toggleFavorite(tenant.id, l.id);
    await deleteAccount(tenant.id, "SUPPRIMER");
    expect(await db.select().from(favorites).where(eq(favorites.userId, tenant.id))).toHaveLength(0);
  });
});
