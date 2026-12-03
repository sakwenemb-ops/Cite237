import { randomUUID } from "node:crypto";
import { and, desc, eq, or } from "drizzle-orm";
import { db, type Db } from "@/server/db";
import { auditLog, kycSubmissions, users } from "@/server/db/schema";
import { ImageRejected, processListingPhoto } from "@/server/domain/images";
import { validateKycFields } from "@/server/domain/kyc";
import { env } from "@/lib/env";
import { AppError } from "@/server/errors";
import { getStorage } from "@/server/providers/storage";
import { requireAdmin } from "./admin";
import { deliverNow, enqueue } from "./notifications";

type Files = { front: Buffer | null; back: Buffer | null; selfie: Buffer | null };

async function store(userId: string, input: Buffer) {
  let image;
  try {
    image = await processListingPhoto(input); // decodes, re-encodes to WebP, strips EXIF/GPS
  } catch (err) {
    if (err instanceof ImageRejected) throw new AppError("invalid_input", err.reason);
    throw err;
  }
  const key = `kyc/${userId}/${randomUUID()}.webp`;
  await getStorage().put(key, image.data, "image/webp");
  return key;
}

/** Agents send their ID (front, back unless passport), a selfie holding it, and the last 4 characters of the number. */
export async function submitKyc(userId: string, fields: { idType: string; last4: string; agencyName: string }, files: Files, database: Db = db) {
  const [u] = await database.select({ role: users.role, kycStatus: users.kycStatus, status: users.status }).from(users).where(eq(users.id, userId));
  if (!u || u.status !== "active") throw new AppError("forbidden", "account_inactive");
  if (u.role !== "agent") throw new AppError("forbidden", "agents_only");
  if (u.kycStatus === "approved") throw new AppError("conflict", "already_approved");
  if (u.kycStatus === "pending") throw new AppError("conflict", "already_pending");
  const v = validateKycFields({ ...fields, hasFront: !!files.front, hasBack: !!files.back, hasSelfie: !!files.selfie });
  if (!v.ok) throw new AppError("invalid_input", v.reason);

  const idFrontKey = await store(userId, files.front!);
  const idBackKey = files.back && v.idType !== "passport" ? await store(userId, files.back) : null;
  const selfieKey = await store(userId, files.selfie!);
  try {
    return await database.transaction(async (tx) => {
      const [row] = await tx
        .insert(kycSubmissions)
        .values({ userId, idType: v.idType, idNumberLast4: v.last4, agencyName: v.agencyName, idFrontKey, idBackKey, selfieKey })
        .returning();
      await tx.update(users).set({ kycStatus: "pending" }).where(eq(users.id, userId));
      await tx.insert(auditLog).values({ actorId: userId, entityType: "kyc", entityId: row.id, action: "kyc_submitted", metadata: { idType: v.idType } });
      return row;
    });
  } catch (err) {
    if ((err as { code?: string; cause?: { code?: string } }).code === "23505" || (err as { cause?: { code?: string } }).cause?.code === "23505") {
      throw new AppError("conflict", "already_pending");
    }
    throw err;
  }
}

export async function myKyc(userId: string, database: Db = db) {
  const [row] = await database.select().from(kycSubmissions).where(eq(kycSubmissions.userId, userId)).orderBy(desc(kycSubmissions.createdAt)).limit(1);
  return row ?? null;
}

export async function kycQueue(adminId: string, database: Db = db) {
  await requireAdmin(database, adminId);
  return database
    .select({ s: kycSubmissions, name: users.fullName, phone: users.phone })
    .from(kycSubmissions)
    .innerJoin(users, eq(users.id, kycSubmissions.userId))
    .where(eq(kycSubmissions.status, "pending"))
    .orderBy(kycSubmissions.createdAt);
}

export async function decideKyc(adminId: string, submissionId: string, decision: { approve: true } | { approve: false; reason: string }, database: Db = db, now = new Date()) {
  await requireAdmin(database, adminId);
  if (!decision.approve && !decision.reason.trim()) throw new AppError("invalid_input", "reason_required");
  const id = await database.transaction(async (tx) => {
    const [row] = await tx
      .update(kycSubmissions)
      .set({
        status: decision.approve ? "approved" : "rejected",
        reviewedBy: adminId,
        reviewedAt: now,
        rejectionReason: decision.approve ? null : decision.reason.trim().slice(0, 200),
      })
      .where(and(eq(kycSubmissions.id, submissionId), eq(kycSubmissions.status, "pending")))
      .returning();
    if (!row) throw new AppError("conflict", "already_decided");
    await tx.update(users).set({ kycStatus: row.status }).where(eq(users.id, row.userId));
    await tx.insert(auditLog).values({ actorId: adminId, entityType: "kyc", entityId: row.id, action: decision.approve ? "kyc_approved" : "kyc_rejected", metadata: { reason: row.rejectionReason } });
    const [u] = await tx.select({ id: users.id, phone: users.phone, locale: users.locale, channel: users.notifyChannel }).from(users).where(eq(users.id, row.userId));
    const l = u.locale === "en" ? "en" : "fr";
    const base = env().APP_URL.replace(/\/$/, "");
    const base2 = { userId: u.id, phone: u.phone, channel: u.channel, locale: l, dedupeKey: `kyc:${row.id}:decision` };
    return decision.approve
      ? enqueue(tx, { ...base2, templateKey: "kyc_approved", params: { link: `${base}${l === "en" ? "/en/pricing" : "/tarifs"}` } })
      : enqueue(tx, { ...base2, templateKey: "kyc_rejected", params: { reason: row.rejectionReason!, link: `${base}${l === "en" ? "/en/account/identity" : "/compte/identite"}` } });
  });
  await deliverNow([id], database);
}

/** ID photos: only admins and the person themselves, never cached. */
export async function readKycPhoto(storageKey: string, viewerId: string | null, database: Db = db) {
  if (!viewerId) return null;
  const [row] = await database
    .select({ userId: kycSubmissions.userId })
    .from(kycSubmissions)
    .where(or(eq(kycSubmissions.idFrontKey, storageKey), eq(kycSubmissions.idBackKey, storageKey), eq(kycSubmissions.selfieKey, storageKey)))
    .limit(1);
  if (!row) return null;
  if (row.userId !== viewerId) {
    const [v] = await database.select({ role: users.role, status: users.status }).from(users).where(eq(users.id, viewerId));
    if (v?.role !== "admin" || v.status !== "active") return null;
  }
  return getStorage().get(storageKey);
}
