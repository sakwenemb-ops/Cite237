import { and, asc, eq } from "drizzle-orm";
import { db, type Db } from "@/server/db";
import { cities, neighbourhoods } from "@/server/db/schema";

export async function listNeighbourhoods(citySlug: string, database: Db = db) {
  return database
    .select({ id: neighbourhoods.id, slug: neighbourhoods.slug, name: neighbourhoods.name })
    .from(neighbourhoods)
    .innerJoin(cities, eq(cities.id, neighbourhoods.cityId))
    .where(and(eq(cities.slug, citySlug), eq(cities.isActive, true)))
    .orderBy(asc(neighbourhoods.name));
}
