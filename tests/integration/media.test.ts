import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { listingMedia, listings, users } from "@/server/db/schema";
import { FakeOcr, setOcr } from "@/server/providers/ocr";
import { LocalDiskStorage, setStorage } from "@/server/providers/storage";
import { addListingPhoto, deleteListingPhoto, listPhotosForOwner, makeCover, readMediaForViewer } from "@/server/services/media";
import { createPublishedListing, createUser, resetDb } from "./helpers";

const ocr = new FakeOcr();

beforeEach(async () => {
  await resetDb();
  setStorage(new LocalDiskStorage(mkdtempSync(path.join(tmpdir(), "cite-media-"))));
  setOcr(ocr);
});

/** A real JPEG, optionally carrying GPS coordinates and a rotation flag like a phone photo. */
async function phonePhoto(opts: { width?: number; height?: number; gps?: boolean; orientation?: number } = {}) {
  let img = sharp({ create: { width: opts.width ?? 2400, height: opts.height ?? 1800, channels: 3, background: "#7a9a5a" } }).jpeg({ quality: 90 });
  if (opts.gps || opts.orientation) {
    img = img.withMetadata({
      orientation: opts.orientation,
      exif: opts.gps ? { IFD3: { GPSLatitudeRef: "N", GPSLatitude: "3/1 52/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "11/1 31/1 0/1" } } : undefined,
    });
  }
  return img.toBuffer();
}

describe("photo pipeline", () => {
  it("re-encodes to WebP ≤1600 px and strips every bit of metadata (incl. GPS)", async () => {
    const landlord = await createUser("landlord");
    const l = await createPublishedListing(landlord.id);
    const input = await phonePhoto({ gps: true });
    expect((await sharp(input).metadata()).exif).toBeDefined();

    const media = await addListingPhoto(landlord.id, l.id, input);
    expect(media).toMatchObject({ width: 1600, height: 1200, status: "clean" });

    const served = await readMediaForViewer(media.url.replace("/api/media/", ""), null);
    const meta = await sharp(served!.data).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.exif).toBeUndefined();
    expect(served!.data.byteLength).toBeLessThan(input.byteLength);
  });

  it("applies the phone's rotation flag before resizing", async () => {
    const landlord = await createUser("landlord");
    const l = await createPublishedListing(landlord.id);
    const media = await addListingPhoto(landlord.id, l.id, await phonePhoto({ width: 2400, height: 1800, orientation: 6 }));
    expect(media).toMatchObject({ width: 1200, height: 1600 }); // portrait after rotation
  });

  it("rejects files that aren't real images, tiny images and oversized uploads", async () => {
    const landlord = await createUser("landlord");
    const l = await createPublishedListing(landlord.id);
    await expect(addListingPhoto(landlord.id, l.id, Buffer.from("<script>alert(1)</script>"))).rejects.toMatchObject({ message: "corrupt" });
    const gif = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#000" } }).gif().toBuffer();
    await expect(addListingPhoto(landlord.id, l.id, gif)).rejects.toMatchObject({ message: "unsupported_format" });
    await expect(addListingPhoto(landlord.id, l.id, await phonePhoto({ width: 200, height: 150 }))).rejects.toMatchObject({ message: "too_small" });
    await expect(addListingPhoto(landlord.id, l.id, Buffer.alloc(13 * 1024 * 1024))).rejects.toMatchObject({ message: "too_large" });
  });

  it("only the publisher can add photos", async () => {
    const owner = await createUser("landlord");
    const other = await createUser("landlord");
    const l = await createPublishedListing(owner.id);
    await expect(addListingPhoto(other.id, l.id, await phonePhoto())).rejects.toMatchObject({ code: "not_found" });
  });

  it("caps photos per listing at 12, even with parallel uploads", async () => {
    const landlord = await createUser("landlord");
    const l = await createPublishedListing(landlord.id);
    const photo = await phonePhoto({ width: 800, height: 600 });
    const results = await Promise.allSettled(Array.from({ length: 15 }, () => addListingPhoto(landlord.id, l.id, photo)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(12);
    const rows = await db.select().from(listingMedia).where(eq(listingMedia.listingId, l.id));
    expect(rows).toHaveLength(12);
  });
});

describe("moderation and serving", () => {
  it("a photo showing a phone number is rejected, never served, and earns a strike", async () => {
    const landlord = await createUser("landlord");
    const l = await createPublishedListing(landlord.id);
    ocr.next = "A LOUER  6 77 12 34 56";
    const media = await addListingPhoto(landlord.id, l.id, await phonePhoto());
    expect(media.status).toBe("rejected");
    const key = media.url.replace("/api/media/", "");
    expect(await readMediaForViewer(key, null)).toBeNull();
    const [u] = await db.select().from(users).where(eq(users.id, landlord.id));
    expect(u.bypassStrikes).toBe(1);
  });

  it("photos of an unpublished listing are visible to the owner only", async () => {
    const landlord = await createUser("landlord");
    const l = await createPublishedListing(landlord.id);
    await db.update(listings).set({ status: "draft" }).where(eq(listings.id, l.id));
    const media = await addListingPhoto(landlord.id, l.id, await phonePhoto());
    const key = media.url.replace("/api/media/", "");
    expect(await readMediaForViewer(key, null)).toBeNull();
    expect(await readMediaForViewer(key, landlord.id)).toMatchObject({ isPublic: false });
  });

  it("delete keeps the order compact; makeCover moves a photo first", async () => {
    const landlord = await createUser("landlord");
    const l = await createPublishedListing(landlord.id);
    const photo = await phonePhoto({ width: 800, height: 600 });
    const a = await addListingPhoto(landlord.id, l.id, photo);
    const b = await addListingPhoto(landlord.id, l.id, photo);
    const c = await addListingPhoto(landlord.id, l.id, photo);
    await makeCover(landlord.id, c.id);
    expect((await listPhotosForOwner(landlord.id, l.id)).map((m) => m.id)).toEqual([c.id, a.id, b.id]);
    await deleteListingPhoto(landlord.id, a.id);
    const rows = await db.select().from(listingMedia).where(eq(listingMedia.listingId, l.id)).orderBy(listingMedia.sortOrder);
    expect(rows.map((r) => [r.id, r.sortOrder])).toEqual([[c.id, 0], [b.id, 1]]);
    expect(await readMediaForViewer(a.url.replace("/api/media/", ""), landlord.id)).toBeNull();
  });

  it("others can't delete or reorder someone else's photos", async () => {
    const owner = await createUser("landlord");
    const other = await createUser("landlord");
    const l = await createPublishedListing(owner.id);
    const m = await addListingPhoto(owner.id, l.id, await phonePhoto({ width: 800, height: 600 }));
    await expect(deleteListingPhoto(other.id, m.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(makeCover(other.id, m.id)).rejects.toMatchObject({ code: "not_found" });
  });
});
