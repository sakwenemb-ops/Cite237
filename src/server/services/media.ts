import { randomUUID } from "node:crypto";
import { and, asc, count, eq, sql } from "drizzle-orm";
import { db, type Db } from "@/server/db";
import { listingMedia, listings } from "@/server/db/schema";
import { ImageRejected, MEDIA_POLICY, processListingPhoto } from "@/server/domain/images";
import { AppError } from "@/server/errors";
import { getOcr } from "@/server/providers/ocr";
import { getStorage } from "@/server/providers/storage";
import { moderateMediaText } from "./listings";

export type MediaView = { id: string; url: string; width: number | null; height: number | null; status: string };

export const mediaUrl = (storageKey: string) => `/api/media/${storageKey}`;

async function ownedListing(database: Db, userId: string, listingId: string) {
  const [l] = await database.select().from(listings).where(eq(listings.id, listingId)).limit(1);
  if (!l || l.publisherId !== userId) throw new AppError("not_found", "listing_not_found");
  if (l.status === "blocked" || l.status === "archived") throw new AppError("forbidden", "listing_locked");
  return l;
}

/**
 * Upload pipeline: ownership + count check → decode/resize/re-encode (EXIF/GPS stripped)
 * → store → OCR → moderation. Photos are only served publicly once "clean".
 */
export async function addListingPhoto(userId: string, listingId: string, input: Buffer, database: Db = db): Promise<MediaView> {
  await ownedListing(database, userId, listingId);

  let image;
  try {
    image = await processListingPhoto(input);
  } catch (err) {
    if (err instanceof ImageRejected) throw new AppError("invalid_input", err.reason);
    throw err;
  }

  const key = `listings/${listingId}/${randomUUID()}.webp`;
  const row = await database.transaction(async (tx) => {
    // Lock the listing row so parallel uploads can't exceed the photo limit.
    await tx.select({ id: listings.id }).from(listings).where(eq(listings.id, listingId)).for("update");
    const [{ n }] = await tx.select({ n: count() }).from(listingMedia).where(eq(listingMedia.listingId, listingId));
    if (n >= MEDIA_POLICY.maxPhotosPerListing) throw new AppError("conflict", "too_many_photos", { max: MEDIA_POLICY.maxPhotosPerListing });
    await getStorage().put(key, image.data, "image/webp");
    const [m] = await tx
      .insert(listingMedia)
      .values({ listingId, storageKey: key, kind: "photo", sortOrder: n, width: image.width, height: image.height, bytes: image.bytes })
      .returning();
    return m;
  });

  const text = await getOcr().extractText(image.data);
  const status = await moderateMediaText(row.id, text, database);
  return { id: row.id, url: mediaUrl(key), width: image.width, height: image.height, status };
}

export async function deleteListingPhoto(userId: string, mediaId: string, database: Db = db) {
  const [m] = await database
    .select({ id: listingMedia.id, key: listingMedia.storageKey, listingId: listingMedia.listingId, publisherId: listings.publisherId })
    .from(listingMedia)
    .innerJoin(listings, eq(listings.id, listingMedia.listingId))
    .where(eq(listingMedia.id, mediaId))
    .limit(1);
  if (!m || m.publisherId !== userId) throw new AppError("not_found", "media_not_found");
  await database.delete(listingMedia).where(eq(listingMedia.id, mediaId));
  // Keep the order compact (0..n-1) so the first photo is always the cover.
  await database.execute(sql`
    update ${listingMedia} lm set sort_order = r.rn - 1
    from (select id, row_number() over (order by sort_order, created_at) as rn from ${listingMedia} where listing_id = ${m.listingId}) r
    where lm.id = r.id`);
  await getStorage().delete(m.key);
}

/** Moves a photo to the first position (it becomes the cover). */
export async function makeCover(userId: string, mediaId: string, database: Db = db) {
  const [m] = await database
    .select({ id: listingMedia.id, listingId: listingMedia.listingId, publisherId: listings.publisherId })
    .from(listingMedia)
    .innerJoin(listings, eq(listings.id, listingMedia.listingId))
    .where(eq(listingMedia.id, mediaId))
    .limit(1);
  if (!m || m.publisherId !== userId) throw new AppError("not_found", "media_not_found");
  await database.execute(sql`
    update ${listingMedia} lm set sort_order = r.rn
    from (select id, row_number() over (order by (id = ${mediaId}) desc, sort_order, created_at) - 1 as rn
          from ${listingMedia} where listing_id = ${m.listingId}) r
    where lm.id = r.id`);
}

export async function listPhotosForOwner(userId: string, listingId: string, database: Db = db): Promise<MediaView[]> {
  await ownedListing(database, userId, listingId);
  const rows = await database
    .select()
    .from(listingMedia)
    .where(eq(listingMedia.listingId, listingId))
    .orderBy(asc(listingMedia.sortOrder), asc(listingMedia.createdAt));
  return rows.map((r) => ({ id: r.id, url: mediaUrl(r.storageKey), width: r.width, height: r.height, status: r.moderationStatus }));
}

/**
 * Serving rule: a photo is public only when moderated "clean" and its listing is published.
 * Otherwise only the publisher can see it (to manage their draft).
 */
export async function readMediaForViewer(storageKey: string, viewerId: string | null, database: Db = db) {
  const [m] = await database
    .select({ status: listingMedia.moderationStatus, listingStatus: listings.status, publisherId: listings.publisherId })
    .from(listingMedia)
    .innerJoin(listings, eq(listings.id, listingMedia.listingId))
    .where(eq(listingMedia.storageKey, storageKey))
    .limit(1);
  if (!m) return null;
  const isPublic = m.status === "clean" && m.listingStatus === "published";
  if (!isPublic && viewerId !== m.publisherId) return null;
  const file = await getStorage().get(storageKey);
  return file ? { ...file, isPublic } : null;
}

export async function photoCount(listingId: string, database: Db = db): Promise<number> {
  const [{ n }] = await database
    .select({ n: count() })
    .from(listingMedia)
    .where(and(eq(listingMedia.listingId, listingId), eq(listingMedia.moderationStatus, "clean")));
  return n;
}
