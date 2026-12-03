import { isNull, and, count, eq, gt, gte, inArray, ne, sql } from "drizzle-orm";
import { db, type Db, type DbOrTx } from "@/server/db";
import {
  contactViolations,
  listingBoosts,
  listingEvents,
  listingMedia,
  listings,
  neighbourhoods,
  users,
} from "@/server/db/schema";
import { checkForContactDetails, type GuardFinding } from "@/server/domain/contact-guard";
import { canPublishAnother, isVerifiedAgent, maxActiveListings } from "@/server/domain/entitlements";
import { AppError } from "@/server/errors";
import { normalizeCameroonMobile } from "@/lib/phone";
import { getActivePlan } from "./plans";
import { getSetting } from "./settings";

export type ListingInput = {
  propertyId: string;
  title: string;
  description: string;
  rentMonthly: number;
  contactPhone: string;
  contactWhatsapp?: string | null;
};

/** Live listings count against the quota (pending review counts too, so it can't be gamed). */
const LIVE_STATUSES = ["published", "pending_review"] as const;

async function recordViolations(
  database: DbOrTx,
  userId: string,
  listingId: string | null,
  field: string,
  findings: GuardFinding[],
  action: "blocked" | "flagged_for_review",
) {
  if (!findings.length) return;
  await database.insert(contactViolations).values(
    findings.map((f) => ({ userId, listingId, field, rule: f.rule, excerpt: f.excerpt, action })),
  );
  if (action === "blocked") {
    await database
      .update(users)
      .set({ bypassStrikes: sql`${users.bypassStrikes} + 1` })
      .where(eq(users.id, userId));
  }
}

/** Throws (and records a strike) when title/description contain contact details. */
async function guardText(database: DbOrTx, userId: string, listingId: string | null, fields: Record<string, string>) {
  let needsReview = false;
  for (const [field, value] of Object.entries(fields)) {
    const r = checkForContactDetails(value);
    if (!r.ok) {
      await recordViolations(database, userId, listingId, field, r.findings.filter((f) => f.severity === "block"), "blocked");
      throw new AppError(
        "contact_details_in_listing",
        "Retirez les numéros, liens WhatsApp ou e-mails : les coordonnées s'affichent via le bouton Contacter.",
        { field, rules: [...new Set(r.findings.map((f) => f.rule))] },
      );
    }
    if (r.needsReview) {
      needsReview = true;
      await recordViolations(database, userId, listingId, field, r.findings, "flagged_for_review");
    }
  }
  return { needsReview };
}

export async function createListing(userId: string, input: ListingInput, database: Db = db) {
  const [user] = await database.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || (user.role !== "landlord" && user.role !== "agent")) {
    throw new AppError("forbidden", "Seuls les propriétaires et agents peuvent publier");
  }
  if (input.title.length < 10 || input.title.length > 120) throw new AppError("invalid_input", "Titre: 10 à 120 caractères");
  if (!Number.isInteger(input.rentMonthly) || input.rentMonthly <= 0) throw new AppError("invalid_input", "Loyer invalide");

  // The contact number must be the publisher's own OTP-verified number:
  // no listing can route tenants to an unverified or third-party line.
  const phone = normalizeCameroonMobile(input.contactPhone);
  if (!phone || phone !== user.phone || !user.phoneVerifiedAt) {
    throw new AppError("invalid_input", "Le numéro de contact doit être votre numéro vérifié");
  }
  const whatsapp = input.contactWhatsapp ? normalizeCameroonMobile(input.contactWhatsapp) : null;
  if (input.contactWhatsapp && whatsapp !== phone) {
    throw new AppError("invalid_input", "Le WhatsApp doit être votre numéro vérifié");
  }

  await guardText(database, userId, null, { title: input.title, description: input.description });

  const [row] = await database
    .insert(listings)
    .values({
      propertyId: input.propertyId,
      publisherId: userId,
      title: input.title.trim(),
      description: input.description.trim(),
      rentMonthly: input.rentMonthly,
      contactPhone: phone,
      contactWhatsapp: whatsapp,
      status: "draft",
    })
    .returning();
  return row;
}

export async function updateListingText(
  userId: string,
  listingId: string,
  patch: { title?: string; description?: string },
  database: Db = db,
) {
  const [listing] = await database.select().from(listings).where(eq(listings.id, listingId)).limit(1);
  if (!listing || listing.publisherId !== userId) throw new AppError("not_found", "Annonce introuvable");
  const fields: Record<string, string> = {};
  if (patch.title !== undefined) fields.title = patch.title;
  if (patch.description !== undefined) fields.description = patch.description;
  await guardText(database, userId, listingId, fields);
  const [row] = await database.update(listings).set(fields).where(eq(listings.id, listingId)).returning();
  return row;
}

/**
 * Enforces the freemium quota (2 free live listings, more with a plan) and
 * routes repeat offenders' listings to manual review instead of going live.
 */
export async function publishListing(userId: string, listingId: string, database: Db = db, now = new Date()) {
  return database.transaction(async (tx) => {
    // Serialise publishes per user so two parallel requests can't both take the last free slot.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${userId}))`);

    const [listing] = await tx.select().from(listings).where(eq(listings.id, listingId)).for("update");
    if (!listing || listing.publisherId !== userId) throw new AppError("not_found", "Annonce introuvable");
    if (listing.status === "published" || listing.status === "pending_review") return listing;
    if (listing.status === "blocked") throw new AppError("forbidden", "Annonce bloquée par la modération");

    const [user] = await tx.select().from(users).where(eq(users.id, userId));
    // Paid listings (1 000 FCFA, once) never count against a quota. Unpaid ones need room in a plan.
    if (!listing.publishPaidAt) {
      const plan = await getActivePlan(tx, userId, now);
      const freeLimit = await getSetting(tx, "freeListingLimit");
      const limit = maxActiveListings(plan?.features ?? null, freeLimit);
      const [{ live }] = await tx
        .select({ live: count() })
        .from(listings)
        .where(and(eq(listings.publisherId, userId), inArray(listings.status, [...LIVE_STATUSES]), ne(listings.id, listingId), isNull(listings.publishPaidAt)));

      if (!canPublishAnother(live, limit)) {
        throw new AppError("listing_limit_reached", limit === 0 ? "Publication payante : 1 000 FCFA par annonce." : `Limite de ${limit} annonces actives atteinte.`, {
          limit,
          pay: "PUBLISH_LISTING",
          upgrade: user.role === "agent" ? "PRO_AGENT_MONTHLY" : "LANDLORD_PLUS_MONTHLY",
        });
      }
    }

    const strikesLimit = await getSetting(tx, "bypassStrikesBeforeReview");
    const status = user.bypassStrikes >= strikesLimit ? "pending_review" : "published";
    const [row] = await tx
      .update(listings)
      .set({ status, publishedAt: status === "published" ? now : null })
      .where(eq(listings.id, listingId))
      .returning();
    return row;
  });
}

/** True when publishing this listing goes through the 1 000 FCFA checkout (not paid, and no plan room). */
export async function publishNeedsPayment(userId: string, listing: { id: string; publishPaidAt: Date | null }, database: Db = db, now = new Date()) {
  if (listing.publishPaidAt) return false;
  const plan = await getActivePlan(database, userId, now);
  const limit = maxActiveListings(plan?.features ?? null, await getSetting(database, "freeListingLimit"));
  const [{ live }] = await database
    .select({ live: count() })
    .from(listings)
    .where(and(eq(listings.publisherId, userId), inArray(listings.status, [...LIVE_STATUSES]), ne(listings.id, listing.id), isNull(listings.publishPaidAt)));
  return !canPublishAnother(live, limit);
}

/** Called by the OCR job: hides photos that show a phone number and adds a strike. */
export async function moderateMediaText(mediaId: string, ocrText: string, database: Db = db) {
  const [media] = await database
    .select({ id: listingMedia.id, listingId: listingMedia.listingId, publisherId: listings.publisherId })
    .from(listingMedia)
    .innerJoin(listings, eq(listings.id, listingMedia.listingId))
    .where(eq(listingMedia.id, mediaId));
  if (!media) throw new AppError("not_found", "Média introuvable");
  const r = checkForContactDetails(ocrText);
  const status = !r.ok ? "rejected" : r.needsReview ? "flagged" : "clean";
  await database.update(listingMedia).set({ moderationStatus: status, ocrText }).where(eq(listingMedia.id, mediaId));
  if (!r.ok) {
    await recordViolations(database, media.publisherId, media.listingId, `media:${mediaId}`, r.findings.filter((f) => f.severity === "block"), "blocked");
  }
  return status;
}

/* ───────────── Public search: featured first, never any contact field ───────────── */

export type PublicListingCard = {
  id: string;
  title: string;
  rentMonthly: number;
  neighbourhood: string;
  neighbourhoodSlug: string;
  propertyType: string;
  bedrooms: number;
  /** First moderated photo, if any. */
  coverKey: string | null;
  featured: boolean;
  /** Field-verified by Cite237 (badge valid 90 days). */
  verified: boolean;
  verifiedAgent: boolean;
  publishedAt: Date | null;
};

/**
 * Featured (actively boosted) listings are pinned on top of each neighbourhood's results.
 * Among featured listings the order rotates daily so every paying publisher gets top slots.
 */
export type ListingQuery = {
  neighbourhoodId?: string;
  cityId?: string;
  types?: readonly string[];
  minRent?: number;
  maxRent?: number;
  minBedrooms?: number;
  verifiedOnly?: boolean;
  /** Listings that haven't said their advance are excluded when this is set. */
  maxAdvance?: number;
  waterOk?: boolean;
  ownMeter?: boolean;
  paved?: boolean;
  /** "recent" keeps paid boosts on top; price sorts are strictly by price. */
  sort?: "recent" | "price_asc" | "price_desc";
  limit?: number;
  offset?: number;
  now?: Date;
};

/** A suspended publisher's listings disappear from public pages until the account is reactivated. */
export const publisherActiveSql = sql`exists (select 1 from users pu where pu.id = ${listings.publisherId} and pu.status = 'active')`;

function listingConditions(opts: ListingQuery, now: Date) {
  const conditions = [eq(listings.status, "published"), publisherActiveSql];
  if (opts.neighbourhoodId) conditions.push(eq(neighbourhoods.id, opts.neighbourhoodId));
  if (opts.cityId) conditions.push(eq(neighbourhoods.cityId, opts.cityId));
  if (opts.types?.length) conditions.push(sql`p.type in (${sql.join(opts.types.map((t) => sql`${t}`), sql`, `)})`);
  if (opts.minRent) conditions.push(gte(listings.rentMonthly, opts.minRent));
  if (opts.maxRent) conditions.push(sql`${listings.rentMonthly} <= ${opts.maxRent}`);
  if (opts.minBedrooms) conditions.push(sql`p.bedrooms >= ${opts.minBedrooms}`);
  if (opts.verifiedOnly) conditions.push(sql`${listings.verificationExpiresAt} > ${now}`);
  if (opts.maxAdvance !== undefined) conditions.push(sql`${listings.advanceMonths} <= ${opts.maxAdvance}`);
  if (opts.waterOk) conditions.push(sql`${listings.water} in ('running', 'borehole')`);
  if (opts.ownMeter) conditions.push(sql`${listings.power} in ('own_prepaid', 'own_meter')`);
  if (opts.paved) conditions.push(sql`${listings.road} = 'paved'`);
  return and(...conditions);
}

export async function searchListings(opts: ListingQuery, database: Db = db): Promise<PublicListingCard[]> {
  const now = opts.now ?? new Date();
  const featured = sql<boolean>`exists (select 1 from ${listingBoosts} b where b.listing_id = ${listings.id} and b.starts_at <= ${now} and b.ends_at > ${now})`;
  const order =
    opts.sort === "price_asc"
      ? [sql`${listings.rentMonthly} asc`, sql`${listings.publishedAt} desc nulls last`, sql`${listings.id}`]
      : opts.sort === "price_desc"
        ? [sql`${listings.rentMonthly} desc`, sql`${listings.publishedAt} desc nulls last`, sql`${listings.id}`]
        : [
            sql`${featured} desc`,
            sql`case when ${featured} then md5(${listings.id}::text || ${now.toISOString().slice(0, 10)}) end`,
            sql`${listings.publishedAt} desc nulls last`,
            sql`${listings.id}`,
          ];

  const rows = await database
    .select({
      id: listings.id,
      title: listings.title,
      rentMonthly: listings.rentMonthly,
      neighbourhood: neighbourhoods.name,
      neighbourhoodSlug: neighbourhoods.slug,
      propertyType: sql<string>`p.type`,
      bedrooms: sql<number>`p.bedrooms`.mapWith(Number),
      verified: sql<boolean>`(${listings.verificationExpiresAt} is not null and ${listings.verificationExpiresAt} > ${now})`,
      coverKey: sql<string | null>`(select storage_key from ${listingMedia} m where m.listing_id = ${listings.id} and m.moderation_status = 'clean' order by m.sort_order, m.created_at limit 1)`,
      featured,
      publishedAt: listings.publishedAt,
      publisherId: listings.publisherId,
    })
    .from(listings)
    .innerJoin(sql`properties p`, sql`p.id = ${listings.propertyId}`)
    .innerJoin(neighbourhoods, sql`${neighbourhoods.id} = p.neighbourhood_id`)
    .where(listingConditions(opts, now))
    .orderBy(...order)
    .limit(Math.min(opts.limit ?? 20, 50))
    .offset(opts.offset ?? 0);

  const badges = await verifiedAgentIds(database, [...new Set(rows.map((r) => r.publisherId))], now);
  return rows.map(({ publisherId, ...r }) => ({ ...r, featured: Boolean(r.featured), verified: Boolean(r.verified), verifiedAgent: badges.has(publisherId) }));
}

export async function countListings(opts: ListingQuery, database: Db = db): Promise<number> {
  const now = opts.now ?? new Date();
  const [row] = await database
    .select({ n: sql<number>`count(*)`.mapWith(Number) })
    .from(listings)
    .innerJoin(sql`properties p`, sql`p.id = ${listings.propertyId}`)
    .innerJoin(neighbourhoods, sql`${neighbourhoods.id} = p.neighbourhood_id`)
    .where(listingConditions(opts, now));
  return row?.n ?? 0;
}

/** Homepage carousel: only boosted listings. */
export async function featuredListings(opts: { cityId?: string; limit?: number; now?: Date } = {}, database: Db = db) {
  const all = await searchListings({ cityId: opts.cityId, limit: opts.limit ?? 12, now: opts.now }, database);
  return all.filter((l) => l.featured);
}

export async function verifiedAgentIds(database: DbOrTx, userIds: string[], now = new Date()): Promise<Set<string>> {
  const result = new Set<string>();
  if (!userIds.length) return result;
  const agents = await database
    .select({ id: users.id, role: users.role, kycStatus: users.kycStatus })
    .from(users)
    .where(and(inArray(users.id, userIds), eq(users.role, "agent"), eq(users.kycStatus, "approved")));
  for (const a of agents) {
    const plan = await getActivePlan(database, a.id, now);
    if (isVerifiedAgent({ role: a.role, kycStatus: a.kycStatus, activePlan: plan?.features ?? null })) result.add(a.id);
  }
  return result;
}

/* ───────────── Pro analytics ───────────── */

export async function getListingAnalytics(userId: string, database: Db = db, now = new Date()) {
  const plan = await getActivePlan(database, userId, now);
  if (!plan?.features.analytics) {
    throw new AppError("payment_required", "Les statistiques sont incluses dans les forfaits Propriétaire Plus et Agent Pro");
  }
  const since = new Date(now.getTime() - 30 * 86_400_000);
  return database
    .select({
      listingId: listings.id,
      title: listings.title,
      views: sql<number>`count(*) filter (where ${listingEvents.type} = 'view')`.mapWith(Number),
      unlocks: sql<number>`count(*) filter (where ${listingEvents.type} = 'contact_unlock')`.mapWith(Number),
      whatsappClicks: sql<number>`count(*) filter (where ${listingEvents.type} = 'whatsapp_click')`.mapWith(Number),
    })
    .from(listings)
    .leftJoin(listingEvents, and(eq(listingEvents.listingId, listings.id), gte(listingEvents.createdAt, since)))
    .where(and(eq(listings.publisherId, userId), gt(listings.createdAt, new Date(0))))
    .groupBy(listings.id, listings.title);
}
