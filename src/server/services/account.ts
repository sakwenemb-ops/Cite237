import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { db, type Db } from "@/server/db";
import {
  auditLog,
  favorites,
  availabilitySlots,
  kycSubmissions,
  listingMedia,
  listings,
  notifications,
  otpCodes,
  paymentTransactions,
  properties,
  sessions,
  users,
  viewings,
} from "@/server/db/schema";
import { formatWhen } from "@/server/domain/messages";
import { AppError } from "@/server/errors";
import { env } from "@/lib/env";
import { getStorage } from "@/server/providers/storage";
import { deliverNow, enqueue } from "./notifications";

/** "+237677123456" → "+237•••••••56": kept on payment records for accounting, no longer identifying. */
export const maskPhone = (p: string) => (p.length > 6 ? `${p.slice(0, 4)}${"•".repeat(Math.max(0, p.length - 6))}${p.slice(-2)}` : "•••");

/**
 * The person deletes their account (Law 2024/017, right to erasure). We erase what identifies them and close the
 * account; payment records stay (accounting obligation) with the number masked. Their phone number becomes free,
 * so they can sign up again later as a new account. Staff accounts are removed by an admin instead.
 */
export async function deleteAccount(userId: string, confirmation: string, database: Db = db, now = new Date()) {
  if (!["SUPPRIMER", "DELETE"].includes(confirmation.trim().toUpperCase())) throw new AppError("invalid_input", "confirm_word");
  const [u] = await database.select().from(users).where(eq(users.id, userId));
  if (!u || u.status === "deleted") throw new AppError("not_found", "user_not_found");
  if (u.role === "admin" || u.role === "verifier") throw new AppError("forbidden", "staff_account");

  const { files, notifIds } = await database.transaction(async (tx) => {
    const files: string[] = [];
    const notifIds: (string | null)[] = [];
    const mine = await tx.select({ id: listings.id, title: listings.title, propertyId: listings.propertyId }).from(listings).where(eq(listings.publisherId, userId));
    const listingIds = mine.map((l) => l.id);

    if (listingIds.length) {
      // People with a booked visit at one of these homes are told it's cancelled.
      const open = await tx
        .select({ v: viewings, startsAt: availabilitySlots.startsAt, phone: users.phone, locale: users.locale, channel: users.notifyChannel })
        .from(viewings)
        .innerJoin(availabilitySlots, eq(availabilitySlots.id, viewings.slotId))
        .innerJoin(users, eq(users.id, viewings.tenantId))
        .where(and(inArray(viewings.listingId, listingIds), inArray(viewings.status, ["requested", "confirmed"])));
      for (const o of open) {
        await tx.update(viewings).set({ status: "cancelled", closedBy: userId, closeReason: "account_deleted", closedAt: now }).where(eq(viewings.id, o.v.id));
        const l = o.locale === "en" ? "en" : "fr";
        notifIds.push(
          await enqueue(tx, {
            userId: o.v.tenantId, phone: o.phone, channel: o.channel, locale: l, dedupeKey: `viewing:${o.v.id}:cancelled`,
            templateKey: "viewing_cancelled_by_owner",
            params: {
              title: mine.find((m) => m.id === o.v.listingId)?.title ?? "",
              when: formatWhen(o.startsAt, l),
              reason: l === "en" ? "the listing was removed" : "l'annonce a été retirée",
              link: `${env().APP_URL.replace(/\/$/, "")}${l === "en" ? "/en/search" : "/recherche"}`,
            },
          }),
        );
      }
      await tx.update(availabilitySlots).set({ cancelledAt: now }).where(inArray(availabilitySlots.listingId, listingIds));
      const media = await tx.select({ key: listingMedia.storageKey }).from(listingMedia).where(inArray(listingMedia.listingId, listingIds));
      files.push(...media.map((m) => m.key));
      await tx.delete(listingMedia).where(inArray(listingMedia.listingId, listingIds));
      await tx
        .update(listings)
        .set({ status: "archived", title: "—", description: "—", contactPhone: "", contactWhatsapp: null })
        .where(inArray(listings.id, listingIds));
      await tx.update(properties).set({ landmarkAddress: null }).where(inArray(properties.id, mine.map((l) => l.propertyId)));
    }

    // Their own open visit bookings.
    await tx
      .update(viewings)
      .set({ status: "cancelled", closedBy: userId, closeReason: "account_deleted", closedAt: now })
      .where(and(eq(viewings.tenantId, userId), inArray(viewings.status, ["requested", "confirmed"])));

    const kyc = await tx.select().from(kycSubmissions).where(eq(kycSubmissions.userId, userId));
    for (const k of kyc) files.push(...[k.idFrontKey, k.idBackKey, k.selfieKey].filter((x): x is string => !!x));
    await tx.delete(kycSubmissions).where(eq(kycSubmissions.userId, userId));

    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.delete(favorites).where(eq(favorites.userId, userId));
    await tx.delete(otpCodes).where(eq(otpCodes.phone, u.phone));
    await tx.delete(notifications).where(or(eq(notifications.userId, userId), eq(notifications.toPhone, u.phone)));
    // Mask each payment's own payer number (it can differ from the login number).
    await tx
      .update(paymentTransactions)
      .set({ payerPhone: sql`case when length(${paymentTransactions.payerPhone}) > 6 then left(${paymentTransactions.payerPhone}, 4) || repeat('•', length(${paymentTransactions.payerPhone}) - 6) || right(${paymentTransactions.payerPhone}, 2) else '•••' end` })
      .where(and(eq(paymentTransactions.userId, userId), isNotNull(paymentTransactions.payerPhone)));

    await tx
      .update(users)
      .set({ phone: `deleted:${userId}`, phoneVerifiedAt: null, fullName: null, status: "deleted", kycStatus: "not_submitted" })
      .where(eq(users.id, userId));
    await tx.insert(auditLog).values({ actorId: userId, entityType: "user", entityId: userId, action: "account_deleted", metadata: { listings: listingIds.length } });
    return { files, notifIds };
  });

  // Files are removed after the database change is committed (a failed delete just leaves an orphan file).
  for (const key of files) await getStorage().delete(key).catch(() => undefined);
  await deliverNow(notifIds, database);
}
