import type { StoredDetails } from "@/server/domain/listing-details";
import { publisherActiveSql } from "./listings";
import { and, asc, count, eq, gt, gte, isNull, lte, or, sql } from "drizzle-orm";
import { db, type Db } from "@/server/db";
import {
  contactCredits,
  contactPasses,
  contactUnlocks,
  listingBoosts,
  listingEvents,
  listingMedia,
  listings,
  neighbourhoods,
  users,
} from "@/server/db/schema";
import { resolveContactAccess } from "@/server/domain/entitlements";
import { AppError } from "@/server/errors";
import { maskedPhone, whatsappLink } from "@/lib/phone";
import { getSetting } from "./settings";
import { verifiedAgentIds } from "./listings";

export type Viewer = { id: string; role: string } | null;

export type ListingDetail = {
  id: string;
  title: string;
  description: string;
  rentMonthly: number;
  neighbourhood: string;
  neighbourhoodSlug: string;
  propertyType: string;
  bedrooms: number;
  publishedAt: Date | null;
  isOwner: boolean;
  /** Published and visible to everyone (worth sharing). */
  isPublic: boolean;
  publisherRole: "landlord" | "agent" | string;
  featured: boolean;
  verified: boolean;
  verifiedAt: Date | null;
  verifiedAgent: boolean;
  media: { id: string; storageKey: string; kind: string; width: number | null; height: number | null }[];
  /** Move-in conditions and everyday life (DECISIONS 027); nulls on older listings. */
  life: StoredDetails;
  contact:
    | { locked: true; reason: "login_required" | "payment_required"; maskedPhone: string }
    | { locked: false; phone: string; whatsappUrl: string | null };
};

/**
 * Property detail with field-level gating. The phone/WhatsApp values are only
 * read into the response when the viewer is entitled — they never reach the
 * client otherwise (not hidden with CSS, not in JSON, not in HTML).
 */
export async function getListingForViewer(listingId: string, viewer: Viewer, database: Db = db, now = new Date()): Promise<ListingDetail> {
  const [row] = await database
    .select({
      listing: listings,
      neighbourhood: neighbourhoods.name,
      neighbourhoodSlug: neighbourhoods.slug,
      propertyType: sql<string>`p.type`,
      bedrooms: sql<number>`p.bedrooms`.mapWith(Number),
      publisherRole: sql<string>`(select role from users u where u.id = ${listings.publisherId})`,
      publisherActive: sql<boolean>`(select status = 'active' from users u where u.id = ${listings.publisherId})`,
      featured: sql<boolean>`exists (select 1 from ${listingBoosts} b where b.listing_id = ${listings.id} and b.starts_at <= ${now} and b.ends_at > ${now})`,
    })
    .from(listings)
    .innerJoin(sql`properties p`, sql`p.id = ${listings.propertyId}`)
    .innerJoin(neighbourhoods, sql`${neighbourhoods.id} = p.neighbourhood_id`)
    .where(eq(listings.id, listingId))
    .limit(1);

  const isOwner = viewer?.id === row?.listing.publisherId;
  const publicOk = row?.listing.status === "published" && row.publisherActive;
  if (!row || (!publicOk && !isOwner && viewer?.role !== "admin")) {
    throw new AppError("not_found", "Annonce introuvable");
  }
  const l = row.listing;

  const unlocked = viewer
    ? (await database
        .select({ id: contactUnlocks.id })
        .from(contactUnlocks)
        .where(and(eq(contactUnlocks.userId, viewer.id), eq(contactUnlocks.listingId, l.id)))
        .limit(1)).length > 0
    : false;

  const access = resolveContactAccess({
    viewerId: viewer?.id ?? null,
    viewerRole: viewer?.role ?? null,
    publisherId: l.publisherId,
    alreadyUnlocked: unlocked,
  });

  const media = await database
    .select({ id: listingMedia.id, storageKey: listingMedia.storageKey, kind: listingMedia.kind, width: listingMedia.width, height: listingMedia.height })
    .from(listingMedia)
    .where(and(eq(listingMedia.listingId, l.id), eq(listingMedia.moderationStatus, "clean")))
    .orderBy(asc(listingMedia.sortOrder));

  if (!isOwner) await database.insert(listingEvents).values({ listingId: l.id, userId: viewer?.id ?? null, type: "view" });

  const badges = await verifiedAgentIds(database, [l.publisherId], now);

  return {
    id: l.id,
    title: l.title,
    description: l.description,
    rentMonthly: l.rentMonthly,
    neighbourhood: row.neighbourhood,
    neighbourhoodSlug: row.neighbourhoodSlug,
    propertyType: row.propertyType,
    bedrooms: row.bedrooms,
    publishedAt: l.publishedAt,
    isOwner,
    isPublic: Boolean(publicOk),
    publisherRole: row.publisherRole,
    featured: Boolean(row.featured),
    verified: !!l.verificationExpiresAt && l.verificationExpiresAt > now,
    verifiedAt: l.verifiedAt,
    verifiedAgent: badges.has(l.publisherId),
    media,
    life: {
      advanceMonths: l.advanceMonths,
      depositMonths: l.depositMonths,
      agentFeeMonths: l.agentFeeMonths,
      water: l.water as StoredDetails["water"],
      power: l.power as StoredDetails["power"],
      road: l.road as StoredDetails["road"],
      generator: l.generator,
      gated: l.gated,
      guard: l.guard,
      taxiMinutes: l.taxiMinutes,
    },
    contact: access.allowed
      ? {
          locked: false,
          phone: l.contactPhone,
          // Tracked redirect (counts the click for Pro analytics) instead of the raw wa.me link.
          whatsappUrl: l.contactWhatsapp ? `/api/listings/${l.id}/whatsapp` : null,
        }
      : { locked: true, reason: access.reason, maskedPhone: maskedPhone() },
  };
}

export type UnlockResult = { phone: string; whatsappUrl: string | null; source: "owner" | "existing" | "pass" | "credit" };

/**
 * Unlock a listing's contact for a house hunter. Order of use:
 *   already unlocked (free) → active pass → oldest single credit → 402 payment_required.
 * Runs in one transaction: the unique (user, listing) row is inserted first, so two
 * concurrent taps can never consume two credits.
 */
export async function unlockContact(userId: string, listingId: string, database: Db = db, now = new Date()): Promise<UnlockResult> {
  return database.transaction(async (tx) => {
    const [l] = await tx.select().from(listings).where(and(eq(listings.id, listingId), publisherActiveSql)).limit(1);
    if (!l || l.status !== "published") throw new AppError("not_found", "Annonce introuvable");
    const result = (source: UnlockResult["source"]): UnlockResult => ({
      phone: l.contactPhone,
      whatsappUrl: l.contactWhatsapp ? `/api/listings/${l.id}/whatsapp` : null,
      source,
    });
    if (l.publisherId === userId) return result("owner");

    const [user] = await tx.select({ status: users.status }).from(users).where(eq(users.id, userId));
    if (!user || user.status !== "active") throw new AppError("forbidden", "Compte inactif");

    const [inserted] = await tx
      .insert(contactUnlocks)
      .values({ userId, listingId, source: "pass" }) // source corrected below
      .onConflictDoNothing({ target: [contactUnlocks.userId, contactUnlocks.listingId] })
      .returning({ id: contactUnlocks.id });
    if (!inserted) return result("existing");

    // Anti-scraping: even "unlimited" passes have a daily ceiling.
    const dayStart = new Date(now);
    dayStart.setUTCHours(0, 0, 0, 0);
    const [{ today }] = await tx
      .select({ today: count() })
      .from(contactUnlocks)
      .where(and(eq(contactUnlocks.userId, userId), gte(contactUnlocks.createdAt, dayStart)));
    if (today > (await getSetting(tx, "maxUnlocksPerDay"))) {
      throw new AppError("rate_limited", "Limite quotidienne de contacts atteinte, réessayez demain");
    }

    const [pass] = await tx
      .select({ id: contactPasses.id })
      .from(contactPasses)
      .where(and(eq(contactPasses.userId, userId), lte(contactPasses.startsAt, now), gt(contactPasses.endsAt, now)))
      .limit(1);

    if (pass) {
      await tx.update(contactUnlocks).set({ source: "pass", contactPassId: pass.id }).where(eq(contactUnlocks.id, inserted.id));
    } else {
      const consumed = await tx.execute<{ id: string }>(sql`
        update ${contactCredits} set remaining = remaining - 1
        where id = (
          select id from ${contactCredits}
          where user_id = ${userId} and remaining > 0 and (expires_at is null or expires_at > ${now})
          order by created_at asc
          limit 1
          for update skip locked
        )
        returning id`);
      const creditId = consumed.rows[0]?.id;
      if (!creditId) {
        throw new AppError("payment_required", "Achetez un contact ou un Pass pour voir ce numéro", {
          options: ["CONTACTS_7D", "CONTACT_1", "CONTACT_5", "PASS_7D", "PASS_30D"],
        });
      }
      await tx.update(contactUnlocks).set({ source: "credit", contactCreditId: creditId }).where(eq(contactUnlocks.id, inserted.id));
    }

    await tx.insert(listingEvents).values({ listingId, userId, type: "contact_unlock" });
    return result(pass ? "pass" : "credit");
  });
}

/** Tracked WhatsApp redirect with a Cite237-branded first message. */
export async function whatsappRedirectUrl(userId: string, listingId: string, database: Db = db): Promise<string> {
  const [l] = await database.select().from(listings).where(eq(listings.id, listingId)).limit(1);
  if (!l?.contactWhatsapp) throw new AppError("not_found", "WhatsApp indisponible");
  if (l.publisherId !== userId) {
    const [u] = await database
      .select({ id: contactUnlocks.id })
      .from(contactUnlocks)
      .where(and(eq(contactUnlocks.userId, userId), eq(contactUnlocks.listingId, listingId)))
      .limit(1);
    if (!u) throw new AppError("payment_required", "Débloquez ce contact d'abord");
    await database.insert(listingEvents).values({ listingId, userId, type: "whatsapp_click" });
  }
  return whatsappLink(l.contactWhatsapp, `Bonjour, je vous contacte via Cite237 au sujet de votre annonce « ${l.title} ».`);
}

/** Remaining entitlements for the account page / paywall. */
export async function getContactBalance(userId: string, database: Db = db, now = new Date()) {
  const [pass] = await database
    .select({ endsAt: contactPasses.endsAt })
    .from(contactPasses)
    .where(and(eq(contactPasses.userId, userId), gt(contactPasses.endsAt, now)))
    .orderBy(sql`${contactPasses.endsAt} desc`)
    .limit(1);
  const [{ credits }] = await database
    .select({ credits: sql<number>`coalesce(sum(${contactCredits.remaining}), 0)`.mapWith(Number) })
    .from(contactCredits)
    .where(and(eq(contactCredits.userId, userId), or(isNull(contactCredits.expiresAt), gt(contactCredits.expiresAt, now))));
  return { passEndsAt: pass?.endsAt ?? null, credits };
}
