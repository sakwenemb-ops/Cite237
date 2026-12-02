import sharp, { type Metadata } from "sharp";

export const MEDIA_POLICY = {
  maxUploadBytes: 12 * 1024 * 1024, // phones produce 3–8 MB photos
  maxPhotosPerListing: 12,
  maxPixels: 50_000_000, // decompression-bomb guard
  minWidth: 400,
  minHeight: 300,
  outputMaxSide: 1600,
  webpQuality: 72,
  acceptedFormats: ["jpeg", "png", "webp"] as const,
} as const;

export type ImageError = "unsupported_format" | "too_small" | "too_large" | "corrupt";

export class ImageRejected extends Error {
  constructor(readonly reason: ImageError) {
    super(reason);
  }
}

export type ProcessedImage = { data: Buffer; width: number; height: number; bytes: number };

/**
 * Validates by decoding (never trusts the file name or MIME type), then:
 * applies EXIF rotation, resizes to ≤1600 px, re-encodes as WebP and drops all
 * metadata — including GPS coordinates that would reveal where the owner lives.
 */
export async function processListingPhoto(input: Buffer): Promise<ProcessedImage> {
  if (input.byteLength > MEDIA_POLICY.maxUploadBytes) throw new ImageRejected("too_large");

  let meta: Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: MEDIA_POLICY.maxPixels }).metadata();
  } catch {
    throw new ImageRejected("corrupt");
  }
  if (!meta.format || !(MEDIA_POLICY.acceptedFormats as readonly string[]).includes(meta.format)) {
    throw new ImageRejected("unsupported_format");
  }
  // Width/height before rotation; compare against the larger min on either axis.
  const w = meta.width ?? 0;
  const h = meta.height ?? 0;
  if (Math.max(w, h) < MEDIA_POLICY.minWidth || Math.min(w, h) < MEDIA_POLICY.minHeight) throw new ImageRejected("too_small");

  try {
    const { data, info } = await sharp(input, { limitInputPixels: MEDIA_POLICY.maxPixels })
      .rotate() // honour EXIF orientation, then metadata is dropped
      .resize({ width: MEDIA_POLICY.outputMaxSide, height: MEDIA_POLICY.outputMaxSide, fit: "inside", withoutEnlargement: true })
      .webp({ quality: MEDIA_POLICY.webpQuality })
      .toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height, bytes: info.size };
  } catch {
    throw new ImageRejected("corrupt");
  }
}
