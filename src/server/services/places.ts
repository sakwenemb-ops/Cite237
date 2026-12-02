import { and, asc, eq, sql } from "drizzle-orm";
import { db, type Db } from "@/server/db";
import { cities, listings, neighbourhoods } from "@/server/db/schema";

export async function listNeighbourhoods(citySlug: string, database: Db = db) {
  return database
    .select({ id: neighbourhoods.id, slug: neighbourhoods.slug, name: neighbourhoods.name })
    .from(neighbourhoods)
    .innerJoin(cities, eq(cities.id, neighbourhoods.cityId))
    .where(and(eq(cities.slug, citySlug), eq(cities.isActive, true)))
    .orderBy(asc(neighbourhoods.name));
}

/** Neighbourhoods with their number of published listings, busiest first (for the hero chips). */
export async function neighbourhoodsWithCounts(citySlug: string, database: Db = db) {
  return database
    .select({
      id: neighbourhoods.id,
      slug: neighbourhoods.slug,
      name: neighbourhoods.name,
      count: sql<number>`count(${listings.id})`.mapWith(Number),
    })
    .from(neighbourhoods)
    .innerJoin(cities, eq(cities.id, neighbourhoods.cityId))
    .leftJoin(sql`properties p`, sql`p.neighbourhood_id = ${neighbourhoods.id}`)
    .leftJoin(listings, and(sql`${listings.propertyId} = p.id`, eq(listings.status, "published"), sql`exists (select 1 from users pu where pu.id = ${listings.publisherId} and pu.status = 'active')`))
    .where(and(eq(cities.slug, citySlug), eq(cities.isActive, true)))
    .groupBy(neighbourhoods.id, neighbourhoods.slug, neighbourhoods.name)
    .orderBy(sql`count(${listings.id}) desc`, asc(neighbourhoods.name));
}
