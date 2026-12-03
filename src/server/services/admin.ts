import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db, type Db } from "@/server/db";
import {
  auditLog,
  contactViolations,
  listingMedia,
  listings,
  neighbourhoods,
  paymentTransactions,
  products,
  sessions,
  users,
  verificationTasks,
} from "@/server/db/schema";
import { AppError } from "@/server/errors";
import { normalizeCameroonMobile } from "@/lib/phone";
import { getMessagingProvider } from "@/server/providers/messaging";
import { syncPayment } from "./payments";

/** Every function here re-checks the role in the database: the page gate is not the security boundary. */
export async function requireAdmin(database: Db, adminId: string) {
  const [u] = await database.select({ role: users.role, status: users.status }).from(users).where(eq(users.id, adminId)).limit(1);
  if (!u || u.role !== "admin" || u.status !== "active") throw new AppError("forbidden", "admin_only");
}

const audit = (database: Db, actorId: string, entityType: string, entityId: string, action: string, metadata: Record<string, unknown> = {}) =>
  database.insert(auditLog).values({ actorId, entityType, entityId, action, metadata });

const notify = (phone: string, text: string) => getMessagingProvider().send({ to: phone, channel: "sms", text }).catch(() => undefined);

/* ─────────── Overview ─────────── */

export async function adminOverview(adminId: string, database: Db = db, now = new Date()) {
  await requireAdmin(database, adminId);
  const dayStart = new Date(now);
  dayStart.setUTCHours(0, 0, 0, 0);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const n = (q: ReturnType<typeof sql>) => sql<number>`(${q})`.mapWith(Number);
  const [row] = await database
    .select({
      published: n(sql`select count(*) from ${listings} where status = 'published'`),
      pendingReview: n(sql`select count(*) from ${listings} where status = 'pending_review'`),
      flaggedPhotos: n(sql`select count(*) from ${listingMedia} where moderation_status = 'flagged'`),
      openVerifications: n(sql`select count(*) from ${verificationTasks} where status in ('requested','assigned','submitted')`),
      toDecide: n(sql`select count(*) from ${verificationTasks} where status = 'submitted'`),
      users: n(sql`select count(*) from ${users}`),
      newUsers7d: n(sql`select count(*) from ${users} where created_at >= ${weekAgo}`),
      revenueToday: n(sql`select coalesce(sum(amount_xaf), 0) from ${paymentTransactions} where status = 'successful' and created_at >= ${dayStart}`),
      revenue7d: n(sql`select coalesce(sum(amount_xaf), 0) from ${paymentTransactions} where status = 'successful' and created_at >= ${weekAgo}`),
      payments7d: n(sql`select count(*) from ${paymentTransactions} where status = 'successful' and created_at >= ${weekAgo}`),
      pendingPayments: n(sql`select count(*) from ${paymentTransactions} where status = 'pending'`),
    })
    .from(sql`(select 1) as one`);
  return row;
}

export async function recentAudit(adminId: string, limit = 15, database: Db = db) {
  await requireAdmin(database, adminId);
  return database
    .select({ id: auditLog.id, action: auditLog.action, entityType: auditLog.entityType, createdAt: auditLog.createdAt, actor: users.fullName })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorId))
    .orderBy(desc(auditLog.createdAt))
    .limit(limit);
}

/* ─────────── Moderation ─────────── */

export async function moderationQueue(adminId: string, database: Db = db) {
  await requireAdmin(database, adminId);
  const held = await database
    .select({
      id: listings.id,
      title: listings.title,
      description: listings.description,
      rentMonthly: listings.rentMonthly,
      createdAt: listings.createdAt,
      neighbourhood: neighbourhoods.name,
      publisherName: users.fullName,
      publisherPhone: users.phone,
      strikes: users.bypassStrikes,
    })
    .from(listings)
    .innerJoin(sql`properties p`, sql`p.id = ${listings.propertyId}`)
    .innerJoin(neighbourhoods, sql`${neighbourhoods.id} = p.neighbourhood_id`)
    .innerJoin(users, eq(users.id, listings.publisherId))
    .where(eq(listings.status, "pending_review"))
    .orderBy(listings.updatedAt);

  const photos = await database
    .select({ id: listingMedia.id, storageKey: listingMedia.storageKey, ocrText: listingMedia.ocrText, listingId: listings.id, listingTitle: listings.title })
    .from(listingMedia)
    .innerJoin(listings, eq(listings.id, listingMedia.listingId))
    .where(eq(listingMedia.moderationStatus, "flagged"))
    .orderBy(listingMedia.createdAt)
    .limit(60);

  const ids = held.map((h) => h.id);
  const violations = ids.length
    ? await database
        .select({ listingId: contactViolations.listingId, field: contactViolations.field, rule: contactViolations.rule, excerpt: contactViolations.excerpt })
        .from(contactViolations)
        .where(inArray(contactViolations.listingId, ids))
        .orderBy(desc(contactViolations.createdAt))
    : [];
  return { held: held.map((h) => ({ ...h, violations: violations.filter((v) => v.listingId === h.id).slice(0, 3) })), photos };
}

export async function decideHeldListing(adminId: string, listingId: string, decision: "approve" | "block", reason: string | null, database: Db = db, now = new Date()) {
  await requireAdmin(database, adminId);
  if (decision === "block" && !reason?.trim()) throw new AppError("invalid_input", "reason_required");
  const [row] = await database
    .update(listings)
    .set(decision === "approve" ? { status: "published", publishedAt: now } : { status: "blocked" })
    .where(and(eq(listings.id, listingId), eq(listings.status, "pending_review")))
    .returning({ title: listings.title, publisherId: listings.publisherId });
  if (!row) throw new AppError("conflict", "already_decided");
  await audit(database, adminId, "listing", listingId, decision === "approve" ? "listing_approved" : "listing_blocked", { reason });
  const [owner] = await database.select({ phone: users.phone }).from(users).where(eq(users.id, row.publisherId));
  if (owner) {
    await notify(
      owner.phone,
      decision === "approve"
        ? `Cite237 : votre annonce « ${row.title.slice(0, 60)} » est en ligne.`
        : `Cite237 : votre annonce « ${row.title.slice(0, 60)} » a été refusée. Motif : ${reason!.slice(0, 120)}`,
    );
  }
}

/** Admin can also take down any live listing (fraud report, scam). */
export async function blockListing(adminId: string, listingId: string, reason: string, database: Db = db) {
  await requireAdmin(database, adminId);
  if (!reason.trim()) throw new AppError("invalid_input", "reason_required");
  const [row] = await database
    .update(listings)
    .set({ status: "blocked" })
    .where(and(eq(listings.id, listingId), inArray(listings.status, ["published", "paused", "pending_review"])))
    .returning({ id: listings.id });
  if (!row) throw new AppError("conflict", "already_decided");
  await audit(database, adminId, "listing", listingId, "listing_blocked", { reason });
}

export async function decidePhoto(adminId: string, mediaId: string, decision: "clean" | "rejected", database: Db = db) {
  await requireAdmin(database, adminId);
  const [row] = await database
    .update(listingMedia)
    .set({ moderationStatus: decision })
    .where(and(eq(listingMedia.id, mediaId), eq(listingMedia.moderationStatus, "flagged")))
    .returning({ id: listingMedia.id });
  if (!row) throw new AppError("conflict", "already_decided");
  await audit(database, adminId, "listing_media", mediaId, decision === "clean" ? "photo_approved" : "photo_rejected");
}

/* ─────────── Users ─────────── */

export async function findUsers(adminId: string, q: string, database: Db = db) {
  await requireAdmin(database, adminId);
  const term = q.trim();
  const phone = normalizeCameroonMobile(term);
  const digits = term.replace(/\D/g, "");
  const where = !term
    ? undefined
    : phone
      ? eq(users.phone, phone)
      : digits.length >= 4
        ? sql`${users.phone} like ${`%${digits}%`}`
        : term.length >= 2
          ? ilike(users.fullName, `%${term.replace(/[%_\\]/g, "\\$&")}%`)
          : sql`false`;
  return database
    .select({
      id: users.id,
      phone: users.phone,
      fullName: users.fullName,
      role: users.role,
      status: users.status,
      strikes: users.bypassStrikes,
      createdAt: users.createdAt,
      lastLoginAt: users.lastLoginAt,
      listingCount: sql<number>`(select count(*) from ${listings} l where l.publisher_id = ${users.id} and l.status not in ('archived'))`.mapWith(Number),
      paid: sql<number>`(select coalesce(sum(amount_xaf), 0) from ${paymentTransactions} t where t.user_id = ${users.id} and t.status = 'successful')`.mapWith(Number),
    })
    .from(users)
    .where(where)
    .orderBy(desc(users.createdAt))
    .limit(30);
}

export async function setUserStatus(adminId: string, userId: string, status: "active" | "suspended", reason: string | null, database: Db = db) {
  await requireAdmin(database, adminId);
  if (userId === adminId) throw new AppError("invalid_input", "not_yourself");
  if (status === "suspended" && !reason?.trim()) throw new AppError("invalid_input", "reason_required");
  const [target] = await database.select({ role: users.role }).from(users).where(eq(users.id, userId));
  if (!target) throw new AppError("not_found", "user_not_found");
  if (target.role === "admin") throw new AppError("forbidden", "cannot_suspend_admin");
  await database.transaction(async (tx) => {
    await tx.update(users).set({ status }).where(eq(users.id, userId));
    // Suspension signs the person out everywhere; their listings drop out of public pages (see listingConditions).
    if (status === "suspended") await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.insert(auditLog).values({ actorId: adminId, entityType: "user", entityId: userId, action: status === "suspended" ? "user_suspended" : "user_reactivated", metadata: { reason } });
  });
}

export async function resetStrikes(adminId: string, userId: string, database: Db = db) {
  await requireAdmin(database, adminId);
  const [row] = await database.update(users).set({ bypassStrikes: 0 }).where(eq(users.id, userId)).returning({ id: users.id });
  if (!row) throw new AppError("not_found", "user_not_found");
  await audit(database, adminId, "user", userId, "strikes_reset");
}

/* ─────────── Payments ─────────── */

export const PAYMENT_FILTERS = ["all", "successful", "pending", "failed", "expired"] as const;
export type PaymentFilter = (typeof PAYMENT_FILTERS)[number];

export async function recentPayments(adminId: string, filter: PaymentFilter, q: string, database: Db = db) {
  await requireAdmin(database, adminId);
  const conds = [];
  if (filter !== "all") conds.push(eq(paymentTransactions.status, filter));
  const term = q.trim();
  if (term) {
    const phone = normalizeCameroonMobile(term);
    const isRef = /^[0-9a-f-]{36}$/i.test(term);
    conds.push(or(isRef ? eq(paymentTransactions.reference, term) : sql`false`, phone ? eq(paymentTransactions.payerPhone, phone) : sql`false`)!);
  }
  return database
    .select({
      reference: paymentTransactions.reference,
      status: paymentTransactions.status,
      amount: paymentTransactions.amountXaf,
      provider: paymentTransactions.provider,
      network: paymentTransactions.network,
      payerPhone: paymentTransactions.payerPhone,
      createdAt: paymentTransactions.createdAt,
      product: products.nameFr,
      userName: users.fullName,
    })
    .from(paymentTransactions)
    .innerJoin(products, eq(products.id, paymentTransactions.productId))
    .innerJoin(users, eq(users.id, paymentTransactions.userId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(paymentTransactions.createdAt))
    .limit(50);
}

/** Ask the payment provider again (never trusts our own row). Safe to repeat. */
export async function recheckPayment(adminId: string, reference: string, database: Db = db) {
  await requireAdmin(database, adminId);
  const view = await syncPayment(reference, database);
  await audit(database, adminId, "payment", reference, "payment_rechecked", { status: view.status });
  return view;
}
