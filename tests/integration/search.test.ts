import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { listings, neighbourhoods, properties } from "@/server/db/schema";
import { countListings, searchListings } from "@/server/services/listings";
import { buy, createPublishedListing, createUser, resetDb } from "./helpers";

beforeEach(resetDb);

async function make(publisherId: string, title: string, o: { hood?: string; type?: string; bedrooms?: number; rent?: number; verifiedDays?: number; status?: "published" | "paused" }) {
  const l = await createPublishedListing(publisherId, title);
  const [n] = await db.select().from(neighbourhoods).where(eq(neighbourhoods.slug, o.hood ?? "odza"));
  await db.update(properties).set({ neighbourhoodId: n.id, type: o.type ?? "apartment", bedrooms: o.bedrooms ?? 2 }).where(eq(properties.id, l.propertyId));
  await db
    .update(listings)
    .set({
      rentMonthly: o.rent ?? 100_000,
      status: o.status ?? "published",
      verificationExpiresAt: o.verifiedDays === undefined ? null : new Date(Date.now() + o.verifiedDays * 86_400_000),
    })
    .where(eq(listings.id, l.id));
  return { ...l, hoodId: n.id };
}

const titles = (r: { title: string }[]) => r.map((x) => x.title).sort();

describe("search with filters", () => {
  it("filters by type, budget, bedrooms, neighbourhood and verified, and counts the same set", async () => {
    const owner = await createUser("landlord");
    const studio = await make(owner.id, "Studio Bastos", { hood: "bastos", type: "studio", bedrooms: 0, rent: 60_000 });
    await make(owner.id, "Maison Odza", { type: "house", bedrooms: 4, rent: 250_000, verifiedDays: 30 });
    await make(owner.id, "Appart Odza", { type: "apartment", bedrooms: 2, rent: 120_000 });
    await make(owner.id, "Vieille vérif", { type: "apartment", bedrooms: 3, rent: 150_000, verifiedDays: -1 });
    await make(owner.id, "En pause", { type: "house", rent: 90_000, status: "paused" });

    expect(titles(await searchListings({ types: ["studio", "house"] }))).toEqual(["Maison Odza", "Studio Bastos"]);
    expect(titles(await searchListings({ minRent: 100_000, maxRent: 150_000 }))).toEqual(["Appart Odza", "Vieille vérif"]);
    expect(titles(await searchListings({ minBedrooms: 3 }))).toEqual(["Maison Odza", "Vieille vérif"]);
    expect(titles(await searchListings({ verifiedOnly: true }))).toEqual(["Maison Odza"]); // expired badge excluded
    expect(titles(await searchListings({ neighbourhoodId: studio.hoodId }))).toEqual(["Studio Bastos"]);
    expect(await countListings({ minBedrooms: 3 })).toBe(2);
    expect(await countListings({})).toBe(4); // paused never shows
  });

  it("price sorts are strictly by price; the default keeps paid boosts on top", async () => {
    const owner = await createUser("landlord");
    await make(owner.id, "Cher", { rent: 300_000 });
    const boosted = await make(owner.id, "Boosté", { rent: 200_000 });
    await make(owner.id, "Pas cher", { rent: 40_000 });
    await buy(owner.id, "BOOST_7D", boosted.id);

    expect((await searchListings({ sort: "price_asc" })).map((l) => l.title)).toEqual(["Pas cher", "Boosté", "Cher"]);
    expect((await searchListings({ sort: "price_desc" })).map((l) => l.title)).toEqual(["Cher", "Boosté", "Pas cher"]);
    expect((await searchListings({}))[0].title).toBe("Boosté");
  });

  it("pages don't overlap", async () => {
    const owner = await createUser("agent");
    for (let i = 0; i < 5; i++) await make(owner.id, `Annonce ${i}`, { rent: 50_000 + i * 1000 });
    const p1 = await searchListings({ sort: "price_asc", limit: 2, offset: 0 });
    const p2 = await searchListings({ sort: "price_asc", limit: 2, offset: 2 });
    const p3 = await searchListings({ sort: "price_asc", limit: 2, offset: 4 });
    expect([...p1, ...p2, ...p3].map((l) => l.title)).toEqual(["Annonce 0", "Annonce 1", "Annonce 2", "Annonce 3", "Annonce 4"]);
  });
});
