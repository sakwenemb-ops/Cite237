import { and, asc, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { db, type Db } from "@/server/db";
import { cities, listingBoosts, listingEvents, listingMedia, listings, neighbourhoods, properties, users } from "@/server/db/schema";
import { maxActiveListings } from "@/server/domain/entitlements";
import type { ListingDetails } from "@/server/domain/listing-details";
import { AppError } from "@/server/errors";
import { createListing, publishListing, updateListingText } from "./listings";
import { getActivePlan } from "./plans";
import { getSetting } from "./settings";

export const PROPERTY_TYPES = ["room", "studio", "apartment", "house", "duplex", "shop"] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export type DraftInput = {
  propertyType: string;
  bedrooms: number;
  neighbourhoodSlug: string;
  landmark?: string;
  title: string;
  description: string;
  rentMonthly: number;
  whatsapp: boolean;
  /** Move-in conditions and everyday life (validated by parseListingDetails). */
  details: ListingDetails;
};

function validate(input: DraftInput) {
  if (!PROPERTY_TYPES.includes(input.propertyType as PropertyType)) throw new AppError("invalid_input", "invalid_type");
  if (!Number.isInteger(input.bedrooms) || input.bedrooms < 0 || input.bedrooms > 20) throw new AppError("invalid_input", "invalid_bedrooms");
  if (!Number.isInteger(input.rentMonthly) || input.rentMonthly < 5_000 || input.rentMonthly > 10_000_000) {
    throw new AppError("invalid_input", "invalid_rent");
  }
  const title = input.title.replace(/\s+/g, " ").trim();
  const description = input.description.trim();
  if (title.length < 10 || title.length > 120) throw new AppError("invalid_input", "invalid_title");
  if (description.length < 20 || description.length > 3000) throw new AppError("invalid_input", "invalid_description");
  const landmark = (input.landmark ?? "").trim().slice(0, 160) || null;
  return { title, description, landmark };
}

/** Agents may charge a commission; landlords publishing their own home don't. */
function detailColumns(d: ListingDetails, role: string) {
  return { ...d, agentFeeMonths: role === "agent" ? d.agentFeeMonths : 0 };
}

async function requirePublisher(database: Db, userId: string) {
  const [u] = await database.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!u || (u.role !== "landlord" && u.role !== "agent")) throw new AppError("forbidden", "not_a_publisher");
  return u;
}

/** Step 1 of the wizard: property + listing saved as a draft (the contact guard runs here). */
export async function createDraftListing(userId: string, input: DraftInput, database: Db = db) {
  const user = await requirePublisher(database, userId);
  const { title, description, landmark } = validate(input);

  const [hood] = await database
    .select({ id: neighbourhoods.id })
    .from(neighbourhoods)
    .innerJoin(cities, eq(cities.id, neighbourhoods.cityId))
    .where(and(eq(neighbourhoods.slug, input.neighbourhoodSlug), eq(cities.isActive, true)))
    .limit(1);
  if (!hood) throw new AppError("invalid_input", "invalid_neighbourhood");

  const [property] = await database
    .insert(properties)
    .values({ ownerId: userId, neighbourhoodId: hood.id, type: input.propertyType, bedrooms: input.bedrooms, landmarkAddress: landmark })
    .returning();
  try {
    const created = await createListing(
      userId,
      { propertyId: property.id, title, description, rentMonthly: input.rentMonthly, contactPhone: user.phone, contactWhatsapp: input.whatsapp ? user.phone : null },
      database,
    );
    const [row] = await database.update(listings).set(detailColumns(input.details, user.role)).where(eq(listings.id, created.id)).returning();
    return row;
  } catch (err) {
    await database.delete(properties).where(eq(properties.id, property.id)); // don't leave an orphan property
    throw err;
  }
}

export async function updateListingDetails(
  userId: string,
  listingId: string,
  patch: { title: string; description: string; rentMonthly: number; whatsapp: boolean; details: ListingDetails },
  database: Db = db,
) {
  const user = await requirePublisher(database, userId);
  const [l] = await database.select().from(listings).where(eq(listings.id, listingId)).limit(1);
  if (!l || l.publisherId !== userId) throw new AppError("not_found", "listing_not_found");
  const { title, description } = validate({ ...patch, propertyType: "room", bedrooms: 0, neighbourhoodSlug: "" });
  // Rent is checked by validate() above; the details were checked by parseListingDetails.
  await updateListingText(userId, listingId, { title, description }, database); // contact guard + strikes
  const [row] = await database
    .update(listings)
    .set({ rentMonthly: patch.rentMonthly, contactWhatsapp: patch.whatsapp ? user.phone : null, ...detailColumns(patch.details, user.role) })
    .where(eq(listings.id, listingId))
    .returning();
  return row;
}

/** Publishing from the dashboard also requires at least one approved photo. */
export async function publishFromDashboard(userId: string, listingId: string, database: Db = db) {
  const [{ photos }] = await database
    .select({ photos: count() })
    .from(listingMedia)
    .where(and(eq(listingMedia.listingId, listingId), eq(listingMedia.moderationStatus, "clean")));
  if (photos === 0) throw new AppError("invalid_input", "photo_required");
  return publishListing(userId, listingId, database);
}

export type StatusAction = "pause" | "resume" | "rented" | "archive";

const ALLOWED: Record<StatusAction, readonly string[]> = {
  pause: ["published"],
  resume: ["paused"],
  rented: ["published", "paused"],
  archive: ["draft", "published", "paused", "rented", "pending_review"],
};

export async function changeListingStatus(userId: string, listingId: string, action: StatusAction, database: Db = db) {
  const [l] = await database.select().from(listings).where(eq(listings.id, listingId)).limit(1);
  if (!l || l.publisherId !== userId) throw new AppError("not_found", "listing_not_found");
  if (!ALLOWED[action]?.includes(l.status)) throw new AppError("conflict", "invalid_transition");
  if (action === "resume") return publishListing(userId, listingId, database); // quota applies again
  const next = { pause: "paused", rented: "rented", archive: "archived" } as const;
  const [row] = await database.update(listings).set({ status: next[action] }).where(eq(listings.id, listingId)).returning();
  return row;
}

/** A house hunter who wants to list a property becomes a landlord or agent (one-way, never a staff role). */
export async function becomePublisher(userId: string, role: "landlord" | "agent", database: Db = db) {
  const [u] = await database.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!u) throw new AppError("not_found", "user_not_found");
  if (u.role === "landlord" || u.role === "agent") return u;
  if (u.role !== "tenant") throw new AppError("forbidden", "role_locked");
  const [row] = await database.update(users).set({ role }).where(eq(users.id, userId)).returning();
  return row;
}

export type MyListing = {
  id: string;
  title: string;
  status: string;
  rentMonthly: number;
  neighbourhood: string;
  propertyType: string;
  bedrooms: number;
  coverKey: string | null;
  photoCount: number;
  featuredUntil: Date | null;
  stats: { views: number; unlocks: number; whatsappClicks: number } | null;
};

export async function listMyListings(userId: string, database: Db = db, now = new Date()) {
  await requirePublisher(database, userId);
  const plan = await getActivePlan(database, userId, now);
  const limit = maxActiveListings(plan?.features ?? null, await getSetting(database, "freeListingLimit"));
  const since = new Date(now.getTime() - 30 * 86_400_000);

  const rows = await database
    .select({
      id: listings.id,
      title: listings.title,
      status: listings.status,
      rentMonthly: listings.rentMonthly,
      neighbourhood: neighbourhoods.name,
      propertyType: properties.type,
      bedrooms: properties.bedrooms,
      coverKey: sql<string | null>`(select storage_key from ${listingMedia} m where m.listing_id = ${listings.id} order by m.sort_order, m.created_at limit 1)`,
      photoCount: sql<number>`(select count(*) from ${listingMedia} m where m.listing_id = ${listings.id})`.mapWith(Number),
      featuredUntil: sql<Date | null>`(select max(ends_at) from ${listingBoosts} b where b.listing_id = ${listings.id} and b.ends_at > ${now})`,
    })
    .from(listings)
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .innerJoin(neighbourhoods, eq(neighbourhoods.id, properties.neighbourhoodId))
    .where(and(eq(listings.publisherId, userId), inArray(listings.status, ["draft", "pending_review", "published", "paused", "rented", "blocked"])))
    .orderBy(desc(listings.createdAt));

  let statsById = new Map<string, MyListing["stats"]>();
  if (plan?.features.analytics && rows.length) {
    const stats = await database
      .select({
        listingId: listingEvents.listingId,
        views: sql<number>`count(*) filter (where ${listingEvents.type} = 'view')`.mapWith(Number),
        unlocks: sql<number>`count(*) filter (where ${listingEvents.type} = 'contact_unlock')`.mapWith(Number),
        whatsappClicks: sql<number>`count(*) filter (where ${listingEvents.type} = 'whatsapp_click')`.mapWith(Number),
      })
      .from(listingEvents)
      .where(and(inArray(listingEvents.listingId, rows.map((r) => r.id)), gte(listingEvents.createdAt, since)))
      .groupBy(listingEvents.listingId);
    statsById = new Map(stats.map((s) => [s.listingId, { views: s.views, unlocks: s.unlocks, whatsappClicks: s.whatsappClicks }]));
  }

  const items: MyListing[] = rows.map((r) => ({
    ...r,
    featuredUntil: r.featuredUntil ? new Date(r.featuredUntil) : null,
    stats: plan?.features.analytics ? (statsById.get(r.id) ?? { views: 0, unlocks: 0, whatsappClicks: 0 }) : null,
  }));
  const live = items.filter((i) => i.status === "published" || i.status === "pending_review").length;
  return { items, live, limit, hasAnalytics: !!plan?.features.analytics, planCode: plan?.productCode ?? null };
}

export async function getMyListing(userId: string, listingId: string, database: Db = db) {
  const [row] = await database
    .select({ listing: listings, propertyType: properties.type, bedrooms: properties.bedrooms, neighbourhood: neighbourhoods.name })
    .from(listings)
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .innerJoin(neighbourhoods, eq(neighbourhoods.id, properties.neighbourhoodId))
    .where(eq(listings.id, listingId))
    .limit(1);
  if (!row || row.listing.publisherId !== userId) throw new AppError("not_found", "listing_not_found");
  return row;
}

export async function yaoundeNeighbourhoods(database: Db = db) {
  return database
    .select({ slug: neighbourhoods.slug, name: neighbourhoods.name })
    .from(neighbourhoods)
    .innerJoin(cities, eq(cities.id, neighbourhoods.cityId))
    .where(eq(cities.slug, "yaounde"))
    .orderBy(asc(neighbourhoods.name));
}
