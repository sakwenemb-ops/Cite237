import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, type Db } from "@/server/db";
import {
  auditLog,
  listings,
  neighbourhoods,
  properties,
  users,
  verificationChecks,
  verificationPhotos,
  verificationTasks,
} from "@/server/db/schema";
import { ImageRejected, processListingPhoto } from "@/server/domain/images";
import {
  canApprove,
  canRequest,
  CHECKLIST,
  isComplete,
  isInCameroon,
  nextVerificationStatus,
  VERIFICATION_POLICY,
  type Actor,
  type ChecklistAnswers,
  type VerificationAction,
  type VerificationStatus,
} from "@/server/domain/verification";
import { AppError } from "@/server/errors";
import { getMessagingProvider } from "@/server/providers/messaging";
import { getStorage } from "@/server/providers/storage";

type Task = typeof verificationTasks.$inferSelect;

async function userRole(database: Db, userId: string) {
  const [u] = await database.select({ role: users.role, status: users.status }).from(users).where(eq(users.id, userId)).limit(1);
  if (!u || u.status !== "active") throw new AppError("forbidden", "inactive");
  return u.role;
}

async function loadTask(database: Db, taskId: string) {
  const [row] = await database
    .select({ task: verificationTasks, publisherId: listings.publisherId })
    .from(verificationTasks)
    .innerJoin(listings, eq(listings.id, verificationTasks.listingId))
    .where(eq(verificationTasks.id, taskId))
    .limit(1);
  if (!row) throw new AppError("not_found", "task_not_found");
  return row;
}

function actorFor(role: string, userId: string, task: Task, publisherId: string): Actor {
  if (role === "admin") return "admin";
  if (task.assignedVerifierId === userId && role === "verifier") return "assigned_verifier";
  if (publisherId === userId) return "owner";
  return "other";
}

function transition(task: Task, action: VerificationAction, actor: Actor): VerificationStatus {
  const r = nextVerificationStatus(task.status, action, actor);
  if (!r.ok) throw new AppError(r.reason === "forbidden" ? "forbidden" : "conflict", r.reason);
  return r.status;
}

const audit = (database: Db, actorId: string, taskId: string, action: string, metadata: Record<string, unknown> = {}) =>
  database.insert(auditLog).values({ actorId, entityType: "verification_task", entityId: taskId, action, metadata });

/* ─────────── Owner ─────────── */

export async function requestVerification(userId: string, listingId: string, database: Db = db, now = new Date()) {
  const [l] = await database.select().from(listings).where(eq(listings.id, listingId)).limit(1);
  if (!l || l.publisherId !== userId) throw new AppError("not_found", "listing_not_found");
  if (l.status !== "published" && l.status !== "paused") throw new AppError("conflict", "listing_not_live");
  if (!canRequest(l.verificationExpiresAt, now)) throw new AppError("conflict", "already_verified");
  try {
    const [task] = await database.insert(verificationTasks).values({ listingId, requestedBy: userId }).returning();
    await audit(database, userId, task.id, "verification_requested");
    return task;
  } catch (err) {
    // Unique partial index: an open task already exists for this listing.
    if (String((err as { cause?: { code?: string } }).cause?.code ?? (err as { code?: string }).code) === "23505") {
      throw new AppError("conflict", "already_requested");
    }
    throw err;
  }
}

export async function cancelVerification(userId: string, taskId: string, database: Db = db) {
  const { task, publisherId } = await loadTask(database, taskId);
  const status = transition(task, "cancel", actorFor(await userRole(database, userId), userId, task, publisherId));
  await database.update(verificationTasks).set({ status }).where(eq(verificationTasks.id, taskId));
  await audit(database, userId, taskId, "verification_cancelled");
}

/** What the owner sees on their manage page. */
export async function verificationForOwner(userId: string, listingId: string, database: Db = db, now = new Date()) {
  const [l] = await database.select().from(listings).where(eq(listings.id, listingId)).limit(1);
  if (!l || l.publisherId !== userId) throw new AppError("not_found", "listing_not_found");
  const [last] = await database
    .select()
    .from(verificationTasks)
    .where(eq(verificationTasks.listingId, listingId))
    .orderBy(desc(verificationTasks.createdAt))
    .limit(1);
  return {
    verifiedUntil: l.verificationExpiresAt && l.verificationExpiresAt > now ? l.verificationExpiresAt : null,
    canRequest: (l.status === "published" || l.status === "paused") && canRequest(l.verificationExpiresAt, now),
    lastTask: last ? { id: last.id, status: last.status, rejectionReason: last.rejectionReason } : null,
  };
}

/* ─────────── Admin ─────────── */

export async function assignVerification(adminId: string, taskId: string, verifierId: string, database: Db = db) {
  const { task, publisherId } = await loadTask(database, taskId);
  const status = transition(task, "assign", actorFor(await userRole(database, adminId), adminId, task, publisherId));
  const [v] = await database.select().from(users).where(eq(users.id, verifierId)).limit(1);
  if (!v || v.role !== "verifier" || v.status !== "active") throw new AppError("invalid_input", "not_a_verifier");
  if (v.id === publisherId) throw new AppError("invalid_input", "conflict_of_interest");
  await database.update(verificationTasks).set({ status, assignedVerifierId: verifierId, assignedBy: adminId }).where(eq(verificationTasks.id, taskId));
  await audit(database, adminId, taskId, "verification_assigned", { verifierId });
}

export async function decideVerification(
  adminId: string,
  taskId: string,
  decision: { approve: true } | { approve: false; reason: string },
  database: Db = db,
  now = new Date(),
) {
  const { task, publisherId } = await loadTask(database, taskId);
  const actor = actorFor(await userRole(database, adminId), adminId, task, publisherId);
  const status = transition(task, decision.approve ? "approve" : "reject", actor);

  const checks = await database.select().from(verificationChecks).where(eq(verificationChecks.taskId, taskId));
  const answers = Object.fromEntries(checks.map((c) => [c.itemKey, { passed: c.passed }]));
  if (decision.approve && (!isComplete(answers) || !canApprove(answers))) throw new AppError("conflict", "critical_check_failed");
  const reason = decision.approve ? null : decision.reason.trim().slice(0, 500);
  if (!decision.approve && (!reason || reason.length < 5)) throw new AppError("invalid_input", "reason_required");

  const expires = new Date(now.getTime() + VERIFICATION_POLICY.validityDays * 86_400_000);
  const [listing] = await database.transaction(async (tx) => {
    const [updated] = await tx
      .update(verificationTasks)
      .set({ status, decidedBy: adminId, decidedAt: now, rejectionReason: reason })
      .where(and(eq(verificationTasks.id, taskId), eq(verificationTasks.status, "submitted")))
      .returning();
    if (!updated) throw new AppError("conflict", "invalid_transition"); // decided concurrently
    if (!decision.approve) return tx.select().from(listings).where(eq(listings.id, task.listingId));
    const rows = await tx.update(listings).set({ verifiedAt: now, verificationExpiresAt: expires }).where(eq(listings.id, task.listingId)).returning();
    // The verifier's on-site GPS becomes the property's verified location.
    await tx
      .update(properties)
      .set({ verifiedLat: task.visitLat, verifiedLng: task.visitLng })
      .where(eq(properties.id, rows[0].propertyId));
    return rows;
  });
  await audit(database, adminId, taskId, decision.approve ? "verification_approved" : "verification_rejected", { reason });

  // Tell the owner (best effort — never undo a decision because an SMS failed).
  const [owner] = await database.select({ phone: users.phone, locale: users.locale }).from(users).where(eq(users.id, publisherId));
  const text = decision.approve
    ? `Cite237 : votre annonce « ${listing.title.slice(0, 60)} » est vérifiée pour ${VERIFICATION_POLICY.validityDays} jours. Le badge Vérifiée est visible.`
    : `Cite237 : la vérification de « ${listing.title.slice(0, 60)} » n'a pas abouti. Motif : ${reason}`;
  await getMessagingProvider().send({ to: owner.phone, channel: "sms", text }).catch(() => undefined);
}

export async function listVerifiers(database: Db = db) {
  return database
    .select({ id: users.id, name: users.fullName, phone: users.phone })
    .from(users)
    .where(and(eq(users.role, "verifier"), eq(users.status, "active")))
    .orderBy(asc(users.fullName));
}

const verifier = alias(users, "verifier");
const owner = alias(users, "owner");

function taskListQuery(database: Db) {
  return database
    .select({
      id: verificationTasks.id,
      status: verificationTasks.status,
      createdAt: verificationTasks.createdAt,
      listingId: listings.id,
      title: listings.title,
      neighbourhood: neighbourhoods.name,
      landmark: properties.landmarkAddress,
      ownerName: owner.fullName,
      verifierName: verifier.fullName,
      assignedVerifierId: verificationTasks.assignedVerifierId,
    })
    .from(verificationTasks)
    .innerJoin(listings, eq(listings.id, verificationTasks.listingId))
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .innerJoin(neighbourhoods, eq(neighbourhoods.id, properties.neighbourhoodId))
    .innerJoin(owner, eq(owner.id, listings.publisherId))
    .leftJoin(verifier, eq(verifier.id, verificationTasks.assignedVerifierId));
}

export async function adminQueue(adminId: string, database: Db = db) {
  if ((await userRole(database, adminId)) !== "admin") throw new AppError("forbidden", "admin_only");
  return taskListQuery(database)
    .where(inArray(verificationTasks.status, ["requested", "assigned", "submitted"]))
    .orderBy(asc(verificationTasks.createdAt));
}

export async function verifierAssignments(verifierId: string, database: Db = db) {
  if ((await userRole(database, verifierId)) !== "verifier") throw new AppError("forbidden", "verifier_only");
  return taskListQuery(database)
    .where(and(eq(verificationTasks.assignedVerifierId, verifierId), eq(verificationTasks.status, "assigned")))
    .orderBy(asc(verificationTasks.createdAt));
}

/** Full task for staff. The owner's phone is included: the verifier must call to book the visit. */
export async function taskForStaff(userId: string, taskId: string, database: Db = db) {
  const role = await userRole(database, userId);
  const { task } = await loadTask(database, taskId);
  const isAdmin = role === "admin";
  if (!isAdmin && !(role === "verifier" && task.assignedVerifierId === userId)) throw new AppError("not_found", "task_not_found");

  const [info] = await database
    .select({
      title: listings.title,
      description: listings.description,
      rentMonthly: listings.rentMonthly,
      propertyType: properties.type,
      bedrooms: properties.bedrooms,
      neighbourhood: neighbourhoods.name,
      landmark: properties.landmarkAddress,
      ownerName: owner.fullName,
      ownerPhone: owner.phone,
    })
    .from(listings)
    .innerJoin(properties, eq(properties.id, listings.propertyId))
    .innerJoin(neighbourhoods, eq(neighbourhoods.id, properties.neighbourhoodId))
    .innerJoin(owner, eq(owner.id, listings.publisherId))
    .where(eq(listings.id, task.listingId));
  const checks = await database.select().from(verificationChecks).where(eq(verificationChecks.taskId, taskId));
  const photos = await database.select().from(verificationPhotos).where(eq(verificationPhotos.taskId, taskId)).orderBy(asc(verificationPhotos.createdAt));
  return { task, info, checks, photos, isAdmin };
}

/* ─────────── Verifier ─────────── */

async function assignedTask(database: Db, verifierId: string, taskId: string) {
  const { task, publisherId } = await loadTask(database, taskId);
  const actor = actorFor(await userRole(database, verifierId), verifierId, task, publisherId);
  if (actor !== "assigned_verifier") throw new AppError("not_found", "task_not_found");
  if (task.status !== "assigned") throw new AppError("conflict", "invalid_transition");
  return task;
}

export async function addEvidencePhoto(verifierId: string, taskId: string, input: Buffer, database: Db = db) {
  await assignedTask(database, verifierId, taskId);
  let image;
  try {
    image = await processListingPhoto(input);
  } catch (err) {
    if (err instanceof ImageRejected) throw new AppError("invalid_input", err.reason);
    throw err;
  }
  const key = `verification/${taskId}/${randomUUID()}.webp`;
  return database.transaction(async (tx) => {
    await tx.select({ id: verificationTasks.id }).from(verificationTasks).where(eq(verificationTasks.id, taskId)).for("update");
    const [{ n }] = await tx.select({ n: count() }).from(verificationPhotos).where(eq(verificationPhotos.taskId, taskId));
    if (n >= VERIFICATION_POLICY.maxEvidencePhotos) throw new AppError("conflict", "too_many_photos");
    await getStorage().put(key, image.data, "image/webp");
    const [row] = await tx.insert(verificationPhotos).values({ taskId, storageKey: key, width: image.width, height: image.height }).returning();
    return row;
  });
}

export async function submitVisit(
  verifierId: string,
  taskId: string,
  input: { answers: Partial<Record<string, { passed: boolean; note?: string }>>; lat: number; lng: number; accuracyM: number; notes?: string },
  database: Db = db,
  now = new Date(),
) {
  const task = await assignedTask(database, verifierId, taskId);
  if (!isComplete(input.answers)) throw new AppError("invalid_input", "checklist_incomplete");
  if (!isInCameroon(input.lat, input.lng)) throw new AppError("invalid_input", "invalid_location");
  const [{ n }] = await database.select({ n: count() }).from(verificationPhotos).where(eq(verificationPhotos.taskId, taskId));
  if (n < VERIFICATION_POLICY.minEvidencePhotos) throw new AppError("invalid_input", "photos_required");
  const answers = input.answers as ChecklistAnswers;
  const status = transition(task, "submit", "assigned_verifier");

  await database.transaction(async (tx) => {
    await tx.delete(verificationChecks).where(eq(verificationChecks.taskId, taskId));
    await tx.insert(verificationChecks).values(
      CHECKLIST.map((c) => ({ taskId, itemKey: c.key, passed: answers[c.key].passed, note: answers[c.key].note?.slice(0, 300) || null })),
    );
    const [u] = await tx
      .update(verificationTasks)
      .set({
        status,
        visitedAt: now,
        visitLat: input.lat.toFixed(6),
        visitLng: input.lng.toFixed(6),
        visitAccuracyM: Math.round(input.accuracyM),
        notes: input.notes?.trim().slice(0, 1000) || null,
      })
      .where(and(eq(verificationTasks.id, taskId), eq(verificationTasks.status, "assigned")))
      .returning();
    if (!u) throw new AppError("conflict", "invalid_transition");
  });
  await audit(database, verifierId, taskId, "verification_submitted", { approvable: canApprove(answers) });
}

/** Evidence photos: visible to admins and the assigned verifier only. */
export async function readEvidencePhoto(storageKey: string, viewerId: string | null, database: Db = db) {
  if (!viewerId) return null;
  const [p] = await database
    .select({ taskId: verificationPhotos.taskId, verifierId: verificationTasks.assignedVerifierId })
    .from(verificationPhotos)
    .innerJoin(verificationTasks, eq(verificationTasks.id, verificationPhotos.taskId))
    .where(eq(verificationPhotos.storageKey, storageKey))
    .limit(1);
  if (!p) return null;
  const role = await userRole(database, viewerId).catch(() => null);
  if (role !== "admin" && !(role === "verifier" && p.verifierId === viewerId)) return null;
  return getStorage().get(storageKey);
}

export const verifiedListingSql = (now: Date) => sql<boolean>`(${listings.verificationExpiresAt} is not null and ${listings.verificationExpiresAt} > ${now})`;
