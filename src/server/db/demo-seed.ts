import { and, eq, like } from "drizzle-orm";
import type { Db } from "./index";
import { listingBoosts, listings, neighbourhoods, products, properties, userSubscriptions, users } from "./schema";

/**
 * Demo content for local development and screenshots — NEVER for production.
 * Demo accounts use the reserved range +237 699 000 1xx and names starting with "Démo".
 */
/** Move-in conditions and everyday life per demo listing (same order as DEMO). Essos is left unset on purpose, like a listing created before 3 Dec 2026. */
const LIFE: (Partial<typeof listings.$inferInsert> | null)[] = [
  { advanceMonths: 12, depositMonths: 2, water: "borehole", power: "own_meter", road: "paved", generator: true, gated: true, guard: true, taxiMinutes: 5 },
  { advanceMonths: 6, depositMonths: 1, water: "running", power: "own_prepaid", road: "paved", generator: false, gated: false, guard: false, taxiMinutes: 2 },
  { advanceMonths: 6, depositMonths: 1, water: "running", power: "own_prepaid", road: "dirt", generator: false, gated: true, guard: false, taxiMinutes: 5 },
  { advanceMonths: 12, depositMonths: 1, water: "running", power: "own_meter", road: "paved", generator: true, gated: true, guard: true, taxiMinutes: 10 },
  { advanceMonths: 6, depositMonths: 0, water: "tank", power: "shared", road: "dirt_rainy", generator: false, gated: false, guard: false, taxiMinutes: 10 },
  { advanceMonths: 12, depositMonths: 2, water: "borehole", power: "own_meter", road: "paved", generator: true, gated: true, guard: true, taxiMinutes: 5 },
  { advanceMonths: 3, depositMonths: 0, water: "borehole", power: "shared", road: "dirt", generator: false, gated: true, guard: false, taxiMinutes: 2 },
  { advanceMonths: 3, depositMonths: 1, water: "running", power: "own_prepaid", road: "paved", generator: false, gated: false, guard: false, taxiMinutes: 2 },
  null,
  { advanceMonths: 12, depositMonths: 2, water: "borehole", power: "own_meter", road: "paved", generator: true, gated: true, guard: true, taxiMinutes: 15 },
];

const DEMO: { hood: string; type: string; bedrooms: number; rent: number; title: string; description: string; publisher: 0 | 1 | 2; boostDays?: number }[] = [
  { hood: "bastos", type: "apartment", bedrooms: 3, rent: 350000, title: "Appartement haut standing 3 chambres à Bastos", description: "Résidence sécurisée avec gardien, groupe électrogène et forage. Proche des ambassades.", publisher: 2, boostDays: 7 },
  { hood: "odza", type: "studio", bedrooms: 1, rent: 70000, title: "Studio moderne à Odza, bordure de route", description: "Studio neuf avec cuisine américaine et douche interne. Compteur prépayé.", publisher: 0, boostDays: 14 },
  { hood: "biyem-assi", type: "apartment", bedrooms: 2, rent: 120000, title: "Appartement 2 chambres 2 douches à Biyem-Assi", description: "Salon spacieux, cuisine, balcon. Quartier calme, accès facile.", publisher: 1 },
  { hood: "emana", type: "apartment", bedrooms: 3, rent: 250000, title: "Appartement 3 chambres climatisées à Emana", description: "Parking, vigile 24h/24, eau chaude. Proche du club de tennis.", publisher: 2 },
  { hood: "ngousso", type: "apartment", bedrooms: 3, rent: 140000, title: "Appartement 3 chambres à Ngousso", description: "Grand séjour, cuisine équipée, deux douches.", publisher: 1 },
  { hood: "omnisport", type: "duplex", bedrooms: 4, rent: 450000, title: "Duplex 4 chambres à Omnisport", description: "Duplex meublé avec terrasse et jardin. Idéal famille.", publisher: 2 },
  { hood: "mendong", type: "room", bedrooms: 1, rent: 30000, title: "Chambre moderne à Mendong", description: "Chambre propre avec douche interne, barrière et forage.", publisher: 0 },
  { hood: "simbock", type: "studio", bedrooms: 1, rent: 55000, title: "Studio neuf à Simbock, accès bitumé", description: "Studio lumineux, cuisine séparée, eau et électricité stables.", publisher: 0 },
  { hood: "essos", type: "apartment", bedrooms: 2, rent: 100000, title: "Appartement 2 chambres à Essos", description: "Proche marché et transports, immeuble clôturé.", publisher: 1 },
  { hood: "santa-barbara", type: "house", bedrooms: 4, rent: 300000, title: "Villa 4 chambres à Santa Barbara", description: "Villa avec cour, garage deux voitures et logement du gardien.", publisher: 2 },
];

export async function seedDemoData(database: Db) {
  if (process.env.NODE_ENV === "production") throw new Error("Demo seed is disabled in production");

  const existing = await database.select({ id: users.id }).from(users).where(like(users.fullName, "Démo%")).limit(1);
  if (existing.length) return { created: 0 };

  const now = new Date();
  const people = await database
    .insert(users)
    .values([
      { phone: "+237699000101", phoneVerifiedAt: now, fullName: "Démo Propriétaire Odza", role: "landlord" },
      { phone: "+237699000102", phoneVerifiedAt: now, fullName: "Démo Propriétaire Essos", role: "landlord" },
      { phone: "+237699000103", phoneVerifiedAt: now, fullName: "Démo Agence Centre", role: "agent", kycStatus: "approved" },
    ])
    .returning();

  // Give the demo agent an active Pro Agent plan so the Verified badge shows.
  const [pro] = await database.select().from(products).where(eq(products.code, "PRO_AGENT_MONTHLY"));
  if (pro) {
    await database.insert(userSubscriptions).values({
      userId: people[2].id,
      productId: pro.id,
      currentPeriodStart: now,
      currentPeriodEnd: new Date(now.getTime() + 30 * 86_400_000),
    });
  }

  let i = 0;
  for (const d of DEMO) {
    const [hood] = await database.select().from(neighbourhoods).where(eq(neighbourhoods.slug, d.hood));
    if (!hood) continue;
    const publisher = people[d.publisher];
    const [p] = await database
      .insert(properties)
      .values({ ownerId: publisher.id, neighbourhoodId: hood.id, type: d.type, bedrooms: d.bedrooms })
      .returning();
    const [l] = await database
      .insert(listings)
      .values({
        propertyId: p.id,
        publisherId: publisher.id,
        title: d.title,
        description: d.description,
        rentMonthly: d.rent,
        contactPhone: publisher.phone,
        contactWhatsapp: publisher.phone,
        status: "published",
        publishedAt: new Date(now.getTime() - i * 3_600_000),
        publishPaidAt: new Date(now.getTime() - i * 3_600_000),
        ...(LIFE[i] ? { ...LIFE[i], agentFeeMonths: publisher.role === "agent" ? 1 : 0 } : {}),
      })
      .returning();
    i++;
    if (d.boostDays) {
      await database.insert(listingBoosts).values({
        listingId: l.id,
        purchasedBy: publisher.id,
        startsAt: now,
        endsAt: new Date(now.getTime() + d.boostDays * 86_400_000),
      });
    }
  }
  return { created: DEMO.length };
}

/** Removes every demo account and its data. */
export async function removeDemoData(database: Db) {
  const demo = await database.select({ id: users.id }).from(users).where(and(like(users.fullName, "Démo%"), like(users.phone, "+237699000%")));
  for (const u of demo) {
    await database.delete(listings).where(eq(listings.publisherId, u.id));
    await database.delete(properties).where(eq(properties.ownerId, u.id));
    await database.delete(userSubscriptions).where(eq(userSubscriptions.userId, u.id));
    await database.delete(users).where(eq(users.id, u.id));
  }
  return { removed: demo.length };
}
