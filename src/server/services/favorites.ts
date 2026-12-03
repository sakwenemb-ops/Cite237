import { and, desc, eq, sql } from "drizzle-orm";
import { db, type Db } from "@/server/db";
import { favorites, listingMedia, listings, neighbourhoods, properties } from "@/server/db/schema";
import { AppError } from "@/server/errors";
import { publisherActiveSql, type PublicListingCard } from "./listings";

/** A person can keep up to 200 listings (plenty; stops scripted abuse). */
export const MAX_FAVORITES = 200;

/** Adds or removes a listing from the person's favourites. Returns the new state. */
export async function toggleFavorite(userId: string, listingId: string, database: Db = db): Promise<boolean> {
  return database.transaction(async (tx) => {
    const removed = await tx.delete(favorites).where(and(eq(favorites.userId, userId), eq(favorites.listingId, listingId))).returning();
    if (removed.length) return false;
    // Only listings people can actually see can be saved.
    const [l] = await tx
      .select({ id: listings.id })
      .from(listings)
      .where(and(eq(listings.id, listingId), eq(listings.status, "published"), publisherActiveSql))
      .limit(1);
    if (!l) throw new AppError("not_found", "listing_not_found");
    const [{ n }] = await tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(favorites).where(eq(favorites.userId, userId));
    if (n >= MAX_FAVORITES) throw new AppError("rate_limited", "too_many_favorites");
    await tx.insert(favorites).values({ userId, listingId }).onConflictDoNothing();
    return true;
  });
}

export async function isFavorite(userId: string, listingId: string, database: Db = db): Promise<boolean> {
  const [row] = await database.select({ id: favorites.listingId }).from(favorites).where(and(eq(favorites.userId, userId), eq(favorites.listingId, listingId))).limit(1);
  return Boolean(row);
}

export type FavoriteItem = PublicListingCard & { available: boolean; savedAt: Date };

/** Newest first. Listings that were rented, paused or removed stay in the list, marked unavailable. */
export async function myFavorites(userId: string, database: Db = db, now = new Date()): Promise<FavoriteItem[]> {
  const rows = await database
    .select({
      id: listings.id,
      title: listings.title,
      rentMonthly: listings.rentMonthly,
      neighbourhood: neighbourhoods.name,
      neighbourhoodSlug: neighbourhoods.slug,
      propertyType: properties.type,
      bedrooms: properties.bedrooms,
      coverKey: sql<string | null>`(select storage_key from ${listingMedia} m where m.listing_id = ${listings.id} and m.moderation_status = 'clean' order by m.sort_order, m.created_at limit 1)`,
      verified: sql<boolean>`(${listings.verificationExpiresAt} is not null and ${listings.verificationExpiresAt} > ${now})`,
      publishedAt: listings.publishedAt,
      available: sql<boolean>`(${listings.status} = 'published' and ${publisherActiveSql})`,
      savedAt: favorites.createdAt,
    })
    .from(favorites)
    .innerJoin(listings, eq(listings.id, favorites.listingId))
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .innerJoin(neighbourhoods, eq(neighbourhoods.id, properties.neighbourhoodId))
    .where(eq(favorites.userId, userId))
    .orderBy(desc(favorites.createdAt));
  return rows.map((r) => ({ ...r, featured: false, verifiedAgent: false, verified: Boolean(r.verified), available: Boolean(r.available) }));
}

/** For account deletion. */
export async function removeAllFavorites(userId: string, database: Db = db) {
  await database.delete(favorites).where(eq(favorites.userId, userId));
}

