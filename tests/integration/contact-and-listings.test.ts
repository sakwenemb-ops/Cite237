import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { contactCredits, contactViolations, listingMedia, listings, neighbourhoods, properties, users } from "@/server/db/schema";
import { getContactBalance, getListingForViewer, unlockContact, whatsappRedirectUrl } from "@/server/services/contact";
import { createListing, getListingAnalytics, moderateMediaText, publishListing, searchListings } from "@/server/services/listings";
import { buy, createPublishedListing, createUser, resetDb, setSetting } from "./helpers";

beforeEach(resetDb);

describe("contact gating on property detail", () => {
  it("anonymous and non-paying viewers see everything except the contact — the number is not in the payload", async () => {
    const landlord = await createUser("landlord");
    const l = await createPublishedListing(landlord.id);
    const tenant = await createUser("tenant");

    const anon = await getListingForViewer(l.id, null);
    expect(anon.title).toBe(l.title);
    expect(anon.contact).toMatchObject({ locked: true, reason: "login_required" });
    expect(JSON.stringify(anon)).not.toContain(landlord.phone.slice(4));

    const logged = await getListingForViewer(l.id, { id: tenant.id, role: "tenant" });
    expect(logged.contact).toMatchObject({ locked: true, reason: "payment_required" });
    expect(JSON.stringify(logged)).not.toContain(landlord.phone.slice(4));
  });

  it("owner always sees own contact", async () => {
    const landlord = await createUser("landlord");
    const l = await createPublishedListing(landlord.id);
    const detail = await getListingForViewer(l.id, { id: landlord.id, role: "landlord" });
    expect(detail.contact).toMatchObject({ locked: false, phone: landlord.phone });
  });

  it("no entitlement → 402 with purchase options", async () => {
    const l = await createPublishedListing((await createUser("landlord")).id);
    const tenant = await createUser("tenant");
    await expect(unlockContact(tenant.id, l.id)).rejects.toMatchObject({ code: "payment_required", httpStatus: 402 });
  });

  it("5-contact pack: each new listing consumes one credit; re-opening a listing is free", async () => {
    const landlord = await createUser("landlord");
    const l1 = await createPublishedListing(landlord.id);
    const l2 = await createPublishedListing(landlord.id);
    const tenant = await createUser("tenant");
    await buy(tenant.id, "CONTACT_5");

    expect((await unlockContact(tenant.id, l1.id)).source).toBe("credit");
    expect((await unlockContact(tenant.id, l1.id)).source).toBe("existing");
    expect((await unlockContact(tenant.id, l2.id)).source).toBe("credit");
    expect((await getContactBalance(tenant.id)).credits).toBe(3);

    const detail = await getListingForViewer(l1.id, { id: tenant.id, role: "tenant" });
    expect(detail.contact).toMatchObject({ locked: false, phone: landlord.phone, whatsappUrl: `/api/listings/${l1.id}/whatsapp` });
  });

  it("concurrent taps on the same listing consume only one credit", async () => {
    const l = await createPublishedListing((await createUser("landlord")).id);
    const tenant = await createUser("tenant");
    await buy(tenant.id, "CONTACT_5");
    await Promise.all(Array.from({ length: 5 }, () => unlockContact(tenant.id, l.id)));
    const [c] = await db.select().from(contactCredits).where(eq(contactCredits.userId, tenant.id));
    expect(c.remaining).toBe(4);
  });

  it("concurrent unlocks of different listings cannot overspend a single credit", async () => {
    const landlord = await createUser("landlord");
    const ls = await Promise.all([1, 2, 3].map((i) => createPublishedListing(landlord.id, `Studio numéro ${i} à Odza`)));
    const tenant = await createUser("tenant");
    await buy(tenant.id, "CONTACT_1");
    const results = await Promise.allSettled(ls.map((l) => unlockContact(tenant.id, l.id)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const [c] = await db.select().from(contactCredits).where(eq(contactCredits.userId, tenant.id));
    expect(c.remaining).toBe(0);
  });

  it("Hunter Pass unlocks without credits, with a daily anti-scraping cap", async () => {
    await setSetting("maxUnlocksPerDay", 2);
    const landlord = await createUser("landlord");
    const ls = await Promise.all([1, 2, 3].map((i) => createPublishedListing(landlord.id, `Chambre moderne ${i} à Odza`)));
    const tenant = await createUser("tenant");
    await buy(tenant.id, "PASS_7D");
    expect((await unlockContact(tenant.id, ls[0].id)).source).toBe("pass");
    expect((await unlockContact(tenant.id, ls[1].id)).source).toBe("pass");
    await expect(unlockContact(tenant.id, ls[2].id)).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("WhatsApp redirect requires an unlock and carries a Cite237-branded message", async () => {
    const landlord = await createUser("landlord");
    const l = await createPublishedListing(landlord.id);
    const tenant = await createUser("tenant");
    await expect(whatsappRedirectUrl(tenant.id, l.id)).rejects.toMatchObject({ code: "payment_required" });
    await buy(tenant.id, "CONTACT_1");
    await unlockContact(tenant.id, l.id);
    const url = await whatsappRedirectUrl(tenant.id, l.id);
    expect(url).toMatch(/^https:\/\/wa\.me\/2376\d{8}\?text=/);
    expect(decodeURIComponent(url)).toContain("via Cite237");
  });
});

describe("paid publishing (1 000 FCFA per listing) and plan quotas", () => {
  async function draft(userId: string, n: number) {
    const [hood] = await db.select().from(neighbourhoods).where(eq(neighbourhoods.slug, "bastos"));
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    const [p] = await db.insert(properties).values({ ownerId: userId, neighbourhoodId: hood.id, type: "studio" }).returning();
    return createListing(userId, {
      propertyId: p.id,
      title: `Studio meublé numéro ${n} à Bastos`,
      description: "Studio propre, sécurisé, eau et électricité.",
      rentMonthly: 80000,
      contactPhone: u.phone,
      contactWhatsapp: u.phone,
    });
  }

  it("no free listing: publishing asks for the 1 000 FCFA fee; once paid it never counts against a quota", async () => {
    const landlord = await createUser("landlord");
    const a = await draft(landlord.id, 1);
    await expect(publishListing(landlord.id, a.id)).rejects.toMatchObject({
      code: "listing_limit_reached",
      details: { limit: 0, pay: "PUBLISH_LISTING", upgrade: "LANDLORD_PLUS_MONTHLY" },
    });
    await buy(landlord.id, "PUBLISH_LISTING", a.id);
    const [paid] = await db.select().from(listings).where(eq(listings.id, a.id));
    expect(paid.publishPaidAt).not.toBeNull();
    expect((await publishListing(landlord.id, a.id)).status).toBe("published");
    await expect(buy(landlord.id, "PUBLISH_LISTING", a.id)).rejects.toMatchObject({ code: "conflict" }); // never twice
  });

  it("a plan covers its quota without the fee: Landlord Plus = 10 unpaid listings", async () => {
    const landlord = await createUser("landlord");
    await buy(landlord.id, "LANDLORD_PLUS_MONTHLY");
    const ds = [];
    for (let i = 0; i < 11; i++) ds.push(await draft(landlord.id, i));
    for (const d of ds.slice(0, 10)) expect((await publishListing(landlord.id, d.id)).status).toBe("published");
    await expect(publishListing(landlord.id, ds[10].id)).rejects.toMatchObject({ code: "listing_limit_reached", details: { limit: 10 } });
  });

  it("parallel publish requests cannot both take the last plan slot", async () => {
    const landlord = await createUser("landlord");
    await setSetting("freeListingLimit", 2); // the admin can still offer free listings
    const ds = [await draft(landlord.id, 1), await draft(landlord.id, 2), await draft(landlord.id, 3)];
    const results = await Promise.allSettled(ds.map((d) => publishListing(landlord.id, d.id)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
  });

  it("tenants cannot publish", async () => {
    const tenant = await createUser("tenant");
    await expect(draft(tenant.id, 1)).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("anti-bypass", () => {
  it("blocks a description containing a phone number, records a redacted violation and a strike", async () => {
    const landlord = await createUser("landlord");
    const [hood] = await db.select().from(neighbourhoods).where(eq(neighbourhoods.slug, "odza"));
    const [p] = await db.insert(properties).values({ ownerId: landlord.id, neighbourhoodId: hood.id, type: "studio" }).returning();
    await expect(
      createListing(landlord.id, {
        propertyId: p.id,
        title: "Studio neuf à Odza borne 10",
        description: "Pour visiter appelez le six 77 12 34 56 ou wa.me/237677123456",
        rentMonthly: 60000,
        contactPhone: landlord.phone,
      }),
    ).rejects.toMatchObject({ code: "contact_details_in_listing", httpStatus: 422 });

    const v = await db.select().from(contactViolations).where(eq(contactViolations.userId, landlord.id));
    expect(v.length).toBeGreaterThan(0);
    expect(v.every((x) => !/\d/.test(x.excerpt))).toBe(true);
    const [u] = await db.select().from(users).where(eq(users.id, landlord.id));
    expect(u.bypassStrikes).toBe(1);
  });

  it("contact number must be the publisher's own verified number", async () => {
    const landlord = await createUser("landlord");
    const [hood] = await db.select().from(neighbourhoods).where(eq(neighbourhoods.slug, "odza"));
    const [p] = await db.insert(properties).values({ ownerId: landlord.id, neighbourhoodId: hood.id, type: "studio" }).returning();
    await expect(
      createListing(landlord.id, { propertyId: p.id, title: "Studio neuf à Odza borne 10", description: "Studio propre.", rentMonthly: 60000, contactPhone: "699999999" }),
    ).rejects.toMatchObject({ code: "invalid_input" });
  });

  it("repeat offenders' listings go to manual review instead of live", async () => {
    const landlord = await createUser("landlord", { bypassStrikes: 3 });
    const [hood] = await db.select().from(neighbourhoods).where(eq(neighbourhoods.slug, "odza"));
    const [p] = await db.insert(properties).values({ ownerId: landlord.id, neighbourhoodId: hood.id, type: "studio" }).returning();
    const l = await createListing(landlord.id, { propertyId: p.id, title: "Studio neuf à Odza borne 10", description: "Studio propre.", rentMonthly: 60000, contactPhone: landlord.phone });
    await db.update(listings).set({ publishPaidAt: new Date() }).where(eq(listings.id, l.id));
    expect((await publishListing(landlord.id, l.id)).status).toBe("pending_review");
  });

  it("photos whose OCR text shows a number are rejected and never served", async () => {
    const landlord = await createUser("landlord");
    const l = await createPublishedListing(landlord.id);
    const [bad] = await db.insert(listingMedia).values({ listingId: l.id, storageKey: "a.webp", kind: "photo" }).returning();
    const [ok] = await db.insert(listingMedia).values({ listingId: l.id, storageKey: "b.webp", kind: "photo" }).returning();
    expect(await moderateMediaText(bad.id, "A LOUER 677 12 34 56")).toBe("rejected");
    expect(await moderateMediaText(ok.id, "")).toBe("clean");
    const detail = await getListingForViewer(l.id, null);
    expect(detail.media.map((m) => m.id)).toEqual([ok.id]);
  });
});

describe("verified agent badge & analytics", () => {
  it("badge requires agent + approved KYC + active Pro plan", async () => {
    const agent = await createUser("agent", { kycStatus: "approved" });
    await createPublishedListing(agent.id);
    expect((await searchListings({}))[0].verifiedAgent).toBe(false);
    await buy(agent.id, "PRO_AGENT_MONTHLY");
    expect((await searchListings({}))[0].verifiedAgent).toBe(true);
  });

  it("analytics are a paid feature and count views, unlocks and WhatsApp clicks", async () => {
    const agent = await createUser("agent", { kycStatus: "approved" });
    const l = await createPublishedListing(agent.id);
    await expect(getListingAnalytics(agent.id)).rejects.toMatchObject({ code: "payment_required" });
    await buy(agent.id, "PRO_AGENT_MONTHLY");

    const tenant = await createUser("tenant");
    await getListingForViewer(l.id, null);
    await getListingForViewer(l.id, { id: tenant.id, role: "tenant" });
    await buy(tenant.id, "CONTACT_1");
    await unlockContact(tenant.id, l.id);
    await whatsappRedirectUrl(tenant.id, l.id);

    const [stats] = await getListingAnalytics(agent.id);
    expect(stats).toMatchObject({ views: 2, unlocks: 1, whatsappClicks: 1 });
  });
});

describe("7-day Contacts subscription (1 500 FCFA, everyone)", () => {
  it("tenants, landlords and agents can buy it, and it unlocks any number of contacts for 7 days", async () => {
    const owner = await createUser("landlord");
    const l1 = await createPublishedListing(owner.id, "Studio Odza un");
    const l2 = await createPublishedListing(owner.id, "Studio Odza deux");
    for (const role of ["tenant", "landlord", "agent"] as const) {
      const u = await createUser(role);
      await buy(u.id, "CONTACTS_7D");
      expect((await unlockContact(u.id, l1.id)).phone).toBeTruthy();
      expect((await unlockContact(u.id, l2.id)).phone).toBeTruthy();
      const b = await getContactBalance(u.id);
      expect(b.passEndsAt!.getTime() - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
      expect(b.passEndsAt!.getTime() - Date.now()).toBeLessThan(7.1 * 86_400_000);
    }
  });

  it("is offered first when a contact is locked", async () => {
    const owner = await createUser("landlord");
    const l = await createPublishedListing(owner.id);
    const tenant = await createUser("tenant");
    await expect(unlockContact(tenant.id, l.id)).rejects.toMatchObject({ code: "payment_required", details: { options: ["CONTACTS_7D", "CONTACT_1", "CONTACT_5", "PASS_7D", "PASS_30D"] } });
  });
});
