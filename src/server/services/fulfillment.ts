import { and, eq, inArray, max } from "drizzle-orm";
import { type Tx } from "@/server/db";
import {
  auditLog,
  contactCredits,
  contactPasses,
  listingBoosts,
  listingMedia,
  listings,
  products,
  users,
  userSubscriptions,
} from "@/server/db/schema";
import { stackPeriod } from "@/server/domain/entitlements";
import { getSetting } from "./settings";

type PaymentRow = {
  id: string;
  userId: string;
  targetListingId: string | null;
};
type ProductRow = typeof products.$inferSelect;

/**
 * Grants what was bought. Runs inside the same DB transaction that marks the
 * payment successful. Each entitlement row references the payment with a UNIQUE
 * constraint, so a purchase can never be fulfilled twice even under races.
 */
export async function fulfillPurchase(tx: Tx, payment: PaymentRow, product: ProductRow, now: Date): Promise<string> {
  switch (product.kind) {
    case "listing_boost": {
      if (!payment.targetListingId || !product.durationDays) throw new Error("boost purchase without listing/duration");
      const [{ end }] = await tx
        .select({ end: max(listingBoosts.endsAt) })
        .from(listingBoosts)
        .where(eq(listingBoosts.listingId, payment.targetListingId));
      const period = stackPeriod(now, end ?? null, product.durationDays);
      const [row] = await tx
        .insert(listingBoosts)
        .values({ listingId: payment.targetListingId, purchasedBy: payment.userId, paymentTransactionId: payment.id, ...period })
        .returning({ id: listingBoosts.id });
      await audit(tx, payment, "boost_activated", { listingId: payment.targetListingId, ...period });
      return row.id;
    }
    case "listing_publish": {
      // One-time fee for this listing. If it's ready (a clean photo), it goes live right away.
      if (!payment.targetListingId) throw new Error("publish purchase without listing");
      const [l] = await tx.select().from(listings).where(eq(listings.id, payment.targetListingId)).for("update");
      if (!l) throw new Error("publish purchase: listing not found");
      const set: Partial<typeof listings.$inferInsert> = { publishPaidAt: l.publishPaidAt ?? now };
      const [photo] = await tx
        .select({ id: listingMedia.id })
        .from(listingMedia)
        .where(and(eq(listingMedia.listingId, l.id), eq(listingMedia.moderationStatus, "clean")))
        .limit(1);
      if (photo && (l.status === "draft" || l.status === "paused")) {
        const [u] = await tx.select({ strikes: users.bypassStrikes }).from(users).where(eq(users.id, l.publisherId));
        const limit = await getSetting(tx, "bypassStrikesBeforeReview");
        const status = u.strikes >= limit ? "pending_review" : "published";
        Object.assign(set, { status, publishedAt: status === "published" ? now : null });
      }
      await tx.update(listings).set(set).where(eq(listings.id, l.id));
      await audit(tx, payment, "listing_publish_paid", { listingId: l.id, status: set.status ?? l.status });
      return l.id;
    }
    case "contact_pass": {
      if (!product.durationDays) throw new Error("pass without duration");
      const [{ end }] = await tx
        .select({ end: max(contactPasses.endsAt) })
        .from(contactPasses)
        .where(eq(contactPasses.userId, payment.userId));
      const period = stackPeriod(now, end ?? null, product.durationDays);
      const [row] = await tx
        .insert(contactPasses)
        .values({ userId: payment.userId, paymentTransactionId: payment.id, ...period })
        .returning({ id: contactPasses.id });
      await audit(tx, payment, "contact_pass_activated", period);
      return row.id;
    }
    case "contact_single": {
      const quantity = product.creditQuantity ?? 1;
      const [row] = await tx
        .insert(contactCredits)
        .values({ userId: payment.userId, paymentTransactionId: payment.id, quantity, remaining: quantity })
        .returning({ id: contactCredits.id });
      await audit(tx, payment, "contact_credits_granted", { quantity });
      return row.id;
    }
    case "subscription": {
      if (!product.durationDays) throw new Error("subscription without duration");
      // Stack on any active/queued period of a plan for the same audience (renewals and upgrades).
      const sameAudience = tx
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.kind, "subscription"), eq(products.audience, product.audience)));
      const [{ end }] = await tx
        .select({ end: max(userSubscriptions.currentPeriodEnd) })
        .from(userSubscriptions)
        .where(
          and(
            eq(userSubscriptions.userId, payment.userId),
            eq(userSubscriptions.status, "active"),
            inArray(userSubscriptions.productId, sameAudience),
          ),
        );
      const period = stackPeriod(now, end ?? null, product.durationDays);
      const [row] = await tx
        .insert(userSubscriptions)
        .values({
          userId: payment.userId,
          productId: product.id,
          paymentTransactionId: payment.id,
          currentPeriodStart: period.startsAt,
          currentPeriodEnd: period.endsAt,
        })
        .returning({ id: userSubscriptions.id });
      await audit(tx, payment, "subscription_activated", { product: product.code, ...period });
      return row.id;
    }
  }
}

function audit(tx: Tx, payment: PaymentRow, action: string, metadata: Record<string, unknown>) {
  return tx.insert(auditLog).values({
    actorId: payment.userId,
    entityType: "payment_transaction",
    entityId: payment.id,
    action,
    metadata,
  });
}
