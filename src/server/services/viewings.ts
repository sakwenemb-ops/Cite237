import { and, asc, count, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db, type Db, type DbOrTx } from "@/server/db";
import { auditLog, availabilitySlots, contactUnlocks, listings, neighbourhoods, users, viewings } from "@/server/db/schema";
import { formatWhen, type Locale } from "@/server/domain/messages";
import {
  canBook,
  dueReminders,
  isExpiredRequest,
  nextViewingStatus,
  parseSlotInput,
  VIEWING_POLICY,
  type ViewingAction,
  type ViewingActor,
  type ViewingStatus,
} from "@/server/domain/viewings";
import { AppError } from "@/server/errors";
import { env } from "@/lib/env";
import { deliverNow, enqueue, flushOutbox } from "./notifications";
import { getSetting } from "./settings";

const OPEN: ViewingStatus[] = ["requested", "confirmed"];
const loc = (l: string | null | undefined): Locale => (l === "en" ? "en" : "fr");

function link(locale: Locale, fr: string, en: string) {
  return `${env().APP_URL.replace(/\/$/, "")}${locale === "en" ? `/en${en}` : fr}`;
}

type Person = { id: string; phone: string; locale: string; notifyChannel: "whatsapp" | "sms"; fullName: string | null };
async function person(database: DbOrTx, id: string): Promise<Person> {
  const [u] = await database
    .select({ id: users.id, phone: users.phone, locale: users.locale, notifyChannel: users.notifyChannel, fullName: users.fullName })
    .from(users)
    .where(eq(users.id, id));
  if (!u) throw new AppError("not_found", "user_not_found");
  return u;
}

const audit = (database: DbOrTx, actorId: string | null, viewingId: string, action: string, metadata: Record<string, unknown> = {}) =>
  database.insert(auditLog).values({ actorId, entityType: "viewing", entityId: viewingId, action, metadata });

async function ownedListing(database: DbOrTx, ownerId: string, listingId: string) {
  const [l] = await database.select().from(listings).where(eq(listings.id, listingId)).limit(1);
  if (!l || l.publisherId !== ownerId) throw new AppError("not_found", "listing_not_found");
  return l;
}

/* ─────────── Owner: slots ─────────── */

export async function addSlot(
  ownerId: string,
  listingId: string,
  input: { date: string; time: string; durationMin: number; capacity: number },
  database: Db = db,
  now = new Date(),
) {
  const l = await ownedListing(database, ownerId, listingId);
  if (l.status !== "published") throw new AppError("conflict", "listing_not_live");
  const r = parseSlotInput(input, now);
  if (!r.ok) throw new AppError("invalid_input", r.reason);
  const [overlap] = await database
    .select({ id: availabilitySlots.id })
    .from(availabilitySlots)
    .where(and(eq(availabilitySlots.listingId, listingId), isNull(availabilitySlots.cancelledAt), lt(availabilitySlots.startsAt, r.endsAt), gt(availabilitySlots.endsAt, r.startsAt)))
    .limit(1);
  if (overlap) throw new AppError("conflict", "slot_overlap");
  const [slot] = await database.insert(availabilitySlots).values({ listingId, startsAt: r.startsAt, endsAt: r.endsAt, capacity: input.capacity }).returning();
  return slot;
}

/** Removing a slot cancels its open bookings and tells each person. */
export async function cancelSlot(ownerId: string, slotId: string, reason: string, database: Db = db, now = new Date()) {
  const ids = await database.transaction(async (tx) => {
    const [slot] = await tx.select().from(availabilitySlots).where(eq(availabilitySlots.id, slotId)).for("update");
    if (!slot) throw new AppError("not_found", "slot_not_found");
    const l = await ownedListing(tx, ownerId, slot.listingId);
    if (slot.cancelledAt) return [];
    if (slot.startsAt <= now) throw new AppError("conflict", "too_late");
    await tx.update(availabilitySlots).set({ cancelledAt: now }).where(eq(availabilitySlots.id, slotId));
    const open = await tx.select().from(viewings).where(and(eq(viewings.slotId, slotId), inArray(viewings.status, OPEN)));
    const out: (string | null)[] = [];
    for (const v of open) {
      await tx.update(viewings).set({ status: "cancelled", closedBy: ownerId, closeReason: reason || null, closedAt: now }).where(eq(viewings.id, v.id));
      await audit(tx, ownerId, v.id, "viewing_cancelled", { by: "owner", slotRemoved: true });
      const t = await person(tx, v.tenantId);
      out.push(
        await enqueue(tx, {
          userId: t.id, phone: t.phone, channel: t.notifyChannel, locale: t.locale, dedupeKey: `viewing:${v.id}:cancelled`,
          templateKey: "viewing_cancelled_by_owner",
          params: { title: l.title, when: formatWhen(slot.startsAt, loc(t.locale)), reason: reason || (loc(t.locale) === "en" ? "no reason given" : "sans motif"), link: link(loc(t.locale), `/logement/${l.id}`, `/listing/${l.id}`) },
        }),
      );
    }
    return out;
  });
  await deliverNow(ids, database);
}

export type OwnerSlot = {
  id: string;
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  bookings: { id: string; status: ViewingStatus; tenantName: string | null; tenantPhone: string; note: string | null }[];
};

/** Upcoming slots (and those of the last 2 days, to record outcomes) with who booked. */
export async function slotsForOwner(ownerId: string, listingId: string, database: Db = db, now = new Date()): Promise<OwnerSlot[]> {
  await ownedListing(database, ownerId, listingId);
  const since = new Date(now.getTime() - 2 * 86_400_000);
  const slots = await database
    .select()
    .from(availabilitySlots)
    .where(and(eq(availabilitySlots.listingId, listingId), isNull(availabilitySlots.cancelledAt), gt(availabilitySlots.endsAt, since)))
    .orderBy(asc(availabilitySlots.startsAt));
  if (!slots.length) return [];
  const rows = await database
    .select({ id: viewings.id, slotId: viewings.slotId, status: viewings.status, note: viewings.tenantNote, tenantName: users.fullName, tenantPhone: users.phone })
    .from(viewings)
    .innerJoin(users, eq(users.id, viewings.tenantId))
    .where(and(inArray(viewings.slotId, slots.map((s) => s.id)), inArray(viewings.status, ["requested", "confirmed", "completed", "no_show"])))
    .orderBy(asc(viewings.createdAt));
  return slots.map((s) => ({
    id: s.id,
    startsAt: s.startsAt,
    endsAt: s.endsAt,
    capacity: s.capacity,
    bookings: rows.filter((r) => r.slotId === s.id).map((r) => ({ id: r.id, status: r.status, note: r.note, tenantName: r.tenantName, tenantPhone: r.tenantPhone })),
  }));
}

export async function pendingRequestCount(ownerId: string, database: Db = db): Promise<number> {
  const [r] = await database
    .select({ n: count() })
    .from(viewings)
    .innerJoin(listings, eq(listings.id, viewings.listingId))
    .where(and(eq(listings.publisherId, ownerId), eq(viewings.status, "requested")));
  return r?.n ?? 0;
}

/* ─────────── House hunter ─────────── */

/** Slots a house hunter can pick: future, not full. Never says who else booked. */
export async function openSlots(listingId: string, database: Db = db, now = new Date()) {
  const from = new Date(now.getTime() + VIEWING_POLICY.minLeadMinutes * 60_000);
  const until = new Date(now.getTime() + VIEWING_POLICY.showDaysAhead * 86_400_000);
  const rows = await database
    .select({
      id: availabilitySlots.id,
      startsAt: availabilitySlots.startsAt,
      endsAt: availabilitySlots.endsAt,
      remaining: sql<number>`${availabilitySlots.capacity} - (select count(*) from ${viewings} v where v.slot_id = ${availabilitySlots.id} and v.status in ('requested','confirmed'))`.mapWith(Number),
    })
    .from(availabilitySlots)
    .where(and(eq(availabilitySlots.listingId, listingId), isNull(availabilitySlots.cancelledAt), gt(availabilitySlots.startsAt, from), lt(availabilitySlots.startsAt, until)))
    .orderBy(asc(availabilitySlots.startsAt));
  return rows.filter((r) => r.remaining > 0);
}

export async function bookViewing(
  tenantId: string,
  slotId: string,
  input: { note?: string | null; channel?: "whatsapp" | "sms" },
  database: Db = db,
  now = new Date(),
) {
  const note = input.note?.trim().slice(0, 300) || null;
  const { viewing, notifId } = await database.transaction(async (tx) => {
    // Lock the slot: two people booking the last place at once can't both get it.
    const [slot] = await tx.select().from(availabilitySlots).where(eq(availabilitySlots.id, slotId)).for("update");
    if (!slot || slot.cancelledAt) throw new AppError("not_found", "slot_not_found");
    if (!canBook(slot.startsAt, now)) throw new AppError("conflict", "slot_too_soon");
    const [l] = await tx
      .select({ id: listings.id, title: listings.title, status: listings.status, publisherId: listings.publisherId, publisherStatus: users.status })
      .from(listings)
      .innerJoin(users, eq(users.id, listings.publisherId))
      .where(eq(listings.id, slot.listingId));
    if (!l || l.status !== "published" || l.publisherStatus !== "active") throw new AppError("not_found", "listing_not_found");
    if (l.publisherId === tenantId) throw new AppError("invalid_input", "own_listing");
    const tenant = await person(tx, tenantId);

    if (await getSetting(tx, "viewingRequiresUnlock")) {
      const [u] = await tx.select({ id: contactUnlocks.id }).from(contactUnlocks).where(and(eq(contactUnlocks.userId, tenantId), eq(contactUnlocks.listingId, l.id))).limit(1);
      if (!u) throw new AppError("payment_required", "unlock_required");
    }
    const [{ taken }] = await tx.select({ taken: count() }).from(viewings).where(and(eq(viewings.slotId, slotId), inArray(viewings.status, OPEN)));
    if (taken >= slot.capacity) throw new AppError("conflict", "slot_full");
    const [{ mine }] = await tx.select({ mine: count() }).from(viewings).where(and(eq(viewings.tenantId, tenantId), inArray(viewings.status, OPEN)));
    if (mine >= VIEWING_POLICY.maxOpenPerTenant) throw new AppError("rate_limited", "too_many_open");

    if (input.channel && input.channel !== tenant.notifyChannel) {
      await tx.update(users).set({ notifyChannel: input.channel }).where(eq(users.id, tenantId));
    }
    let v;
    try {
      [v] = await tx.insert(viewings).values({ listingId: l.id, slotId, tenantId, tenantNote: note }).returning();
    } catch (err) {
      if ((err as { code?: string }).code === "23505" || (err as { cause?: { code?: string } }).cause?.code === "23505") throw new AppError("conflict", "already_booked");
      throw err;
    }
    await audit(tx, tenantId, v.id, "viewing_requested");
    const owner = await person(tx, l.publisherId);
    const id = await enqueue(tx, {
      userId: owner.id, phone: owner.phone, channel: owner.notifyChannel, locale: owner.locale, dedupeKey: `viewing:${v.id}:requested`,
      templateKey: "viewing_requested_owner",
      params: {
        tenant: tenant.fullName ?? tenant.phone,
        title: l.title,
        when: formatWhen(slot.startsAt, loc(owner.locale)),
        link: link(loc(owner.locale), `/mes-annonces/${l.id}`, `/my-listings/${l.id}`),
      },
    });
    return { viewing: v, notifId: id };
  });
  await deliverNow([notifId], database);
  return viewing;
}

/* ─────────── Changes (both sides) ─────────── */

async function loadViewing(database: DbOrTx, viewingId: string) {
  const [row] = await database
    .select({
      v: viewings,
      slot: availabilitySlots,
      listingTitle: listings.title,
      publisherId: listings.publisherId,
      contactPhone: listings.contactPhone,
      landmark: sql<string | null>`(select landmark_address from properties p where p.id = ${listings.propertyId})`,
      neighbourhood: sql<string>`(select n.name from properties p join ${neighbourhoods} n on n.id = p.neighbourhood_id where p.id = ${listings.propertyId})`,
    })
    .from(viewings)
    .innerJoin(availabilitySlots, eq(availabilitySlots.id, viewings.slotId))
    .innerJoin(listings, eq(listings.id, viewings.listingId))
    .where(eq(viewings.id, viewingId))
    .for("update", { of: viewings })
    .limit(1);
  if (!row) throw new AppError("not_found", "viewing_not_found");
  return row;
}

function actorOf(userId: string, row: { v: { tenantId: string }; publisherId: string }): ViewingActor {
  if (row.publisherId === userId) return "owner";
  if (row.v.tenantId === userId) return "tenant";
  return "other";
}

const place = (row: { neighbourhood: string; landmark: string | null }) => (row.landmark ? `${row.neighbourhood}, ${row.landmark}` : row.neighbourhood);
const fmtPhone = (p: string) => p.replace(/^\+237(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/, "+237 $1 $2 $3 $4 $5");

export async function changeViewing(
  userId: string,
  viewingId: string,
  action: Exclude<ViewingAction, "expire">,
  reason: string | null,
  database: Db = db,
  now = new Date(),
) {
  const notifIds = await database.transaction(async (tx) => {
    const row = await loadViewing(tx, viewingId);
    const actor = actorOf(userId, row);
    if (actor === "other") throw new AppError("not_found", "viewing_not_found");
    const r = nextViewingStatus(row.v.status, action, actor, row.slot.startsAt <= now);
    if (!r.ok) throw new AppError(r.reason === "forbidden" ? "forbidden" : "conflict", r.reason);
    const closing = r.status !== "confirmed";
    await tx
      .update(viewings)
      .set({
        status: r.status,
        ...(r.status === "confirmed" ? { confirmedAt: now } : {}),
        ...(closing ? { closedBy: userId, closeReason: reason?.trim().slice(0, 200) || null, closedAt: now } : {}),
      })
      .where(eq(viewings.id, viewingId));
    await audit(tx, userId, viewingId, `viewing_${r.status}`, { by: actor });

    const tenant = await person(tx, row.v.tenantId);
    const owner = await person(tx, row.publisherId);
    const tl = loc(tenant.locale);
    const noReason = (l: Locale) => (l === "en" ? "no reason given" : "sans motif");
    const listingLink = (l: Locale) => link(l, `/logement/${row.v.listingId}`, `/listing/${row.v.listingId}`);
    const base = (p: Person) => ({ userId: p.id, phone: p.phone, channel: p.notifyChannel, locale: p.locale });

    if (r.status === "confirmed") {
      return [
        await enqueue(tx, {
          ...base(tenant), dedupeKey: `viewing:${viewingId}:confirmed`, templateKey: "viewing_confirmed_tenant",
          params: { title: row.listingTitle, when: formatWhen(row.slot.startsAt, tl), place: place(row), phone: fmtPhone(row.contactPhone), link: link(tl, "/mes-visites", "/my-visits") },
        }),
      ];
    }
    if (r.status === "declined") {
      return [
        await enqueue(tx, {
          ...base(tenant), dedupeKey: `viewing:${viewingId}:declined`, templateKey: "viewing_declined_tenant",
          params: { title: row.listingTitle, when: formatWhen(row.slot.startsAt, tl), reason: reason?.trim() || noReason(tl), link: listingLink(tl) },
        }),
      ];
    }
    if (r.status === "cancelled" && actor === "tenant" && row.v.status === "confirmed") {
      return [
        await enqueue(tx, {
          ...base(owner), dedupeKey: `viewing:${viewingId}:cancelled`, templateKey: "viewing_cancelled_by_tenant",
          params: { tenant: tenant.fullName ?? tenant.phone, title: row.listingTitle, when: formatWhen(row.slot.startsAt, loc(owner.locale)) },
        }),
      ];
    }
    if (r.status === "cancelled" && actor === "owner") {
      return [
        await enqueue(tx, {
          ...base(tenant), dedupeKey: `viewing:${viewingId}:cancelled`, templateKey: "viewing_cancelled_by_owner",
          params: { title: row.listingTitle, when: formatWhen(row.slot.startsAt, tl), reason: reason?.trim() || noReason(tl), link: listingLink(tl) },
        }),
      ];
    }
    return []; // completed / no-show / a tenant withdrawing an unanswered request: nobody to tell
  });
  await deliverNow(notifIds, database);
}

export type MyViewing = {
  id: string;
  status: ViewingStatus;
  startsAt: Date;
  endsAt: Date;
  listingId: string;
  title: string;
  neighbourhood: string;
  /** Only once confirmed: the exact place and the owner's number. */
  place: string | null;
  ownerPhone: string | null;
  closeReason: string | null;
};

export async function myViewings(tenantId: string, database: Db = db): Promise<MyViewing[]> {
  const rows = await database
    .select({
      id: viewings.id,
      status: viewings.status,
      closeReason: viewings.closeReason,
      startsAt: availabilitySlots.startsAt,
      endsAt: availabilitySlots.endsAt,
      listingId: listings.id,
      title: listings.title,
      contactPhone: listings.contactPhone,
      landmark: sql<string | null>`(select landmark_address from properties p where p.id = ${listings.propertyId})`,
      neighbourhood: sql<string>`(select n.name from properties p join ${neighbourhoods} n on n.id = p.neighbourhood_id where p.id = ${listings.propertyId})`,
    })
    .from(viewings)
    .innerJoin(availabilitySlots, eq(availabilitySlots.id, viewings.slotId))
    .innerJoin(listings, eq(listings.id, viewings.listingId))
    .where(eq(viewings.tenantId, tenantId))
    .orderBy(desc(availabilitySlots.startsAt))
    .limit(50);
  return rows.map(({ contactPhone, landmark, ...r }) => {
    const confirmed = r.status === "confirmed" || r.status === "completed";
    return { ...r, place: confirmed ? place({ neighbourhood: r.neighbourhood, landmark }) : null, ownerPhone: confirmed ? fmtPhone(contactPhone) : null };
  });
}

/** The house hunter's open booking on one listing, if any (for the listing page). */
export async function myOpenViewingFor(tenantId: string, listingId: string, database: Db = db) {
  const [r] = await database
    .select({ id: viewings.id, status: viewings.status, startsAt: availabilitySlots.startsAt })
    .from(viewings)
    .innerJoin(availabilitySlots, eq(availabilitySlots.id, viewings.slotId))
    .where(and(eq(viewings.tenantId, tenantId), eq(viewings.listingId, listingId), inArray(viewings.status, OPEN)))
    .limit(1);
  return r ?? null;
}

/* ─────────── Background job (cron every 5 minutes) ─────────── */

/**
 * 1. Requests the owner didn't answer in time → declined, house hunter told.
 * 2. Reminders 24 h and 2 h before confirmed visits, to both sides (each sent once: dedupe key).
 * 3. Send everything waiting in the outbox (new + retries).
 */
export async function runViewingJobs(database: Db = db, now = new Date()) {
  let expired = 0;
  let reminders = 0;
  const horizon = new Date(now.getTime() + 25 * 3600_000);

  const unanswered = await database
    .select({ id: viewings.id, startsAt: availabilitySlots.startsAt })
    .from(viewings)
    .innerJoin(availabilitySlots, eq(availabilitySlots.id, viewings.slotId))
    .where(and(eq(viewings.status, "requested"), lt(availabilitySlots.startsAt, horizon)));
  for (const u of unanswered) {
    if (!isExpiredRequest(u.startsAt, now)) continue;
    await database.transaction(async (tx) => {
      const row = await loadViewing(tx, u.id);
      const r = nextViewingStatus(row.v.status, "expire", "system", false);
      if (!r.ok) return;
      await tx.update(viewings).set({ status: "declined", closeReason: "no_answer", closedAt: now }).where(eq(viewings.id, u.id));
      await audit(tx, null, u.id, "viewing_expired");
      const t = await person(tx, row.v.tenantId);
      const tl = loc(t.locale);
      await enqueue(tx, {
        userId: t.id, phone: t.phone, channel: t.notifyChannel, locale: t.locale, dedupeKey: `viewing:${u.id}:declined`,
        templateKey: "viewing_declined_tenant",
        params: { title: row.listingTitle, when: formatWhen(row.slot.startsAt, tl), reason: tl === "en" ? "the owner didn't answer in time" : "le propriétaire n'a pas répondu à temps", link: link(tl, `/logement/${row.v.listingId}`, `/listing/${row.v.listingId}`) },
      });
      expired++;
    });
  }

  const owner = alias(users, "owner");
  const tenant = alias(users, "tenant");
  const upcoming = await database
    .select({
      id: viewings.id,
      confirmedAt: viewings.confirmedAt,
      startsAt: availabilitySlots.startsAt,
      title: listings.title,
      contactPhone: listings.contactPhone,
      landmark: sql<string | null>`(select landmark_address from properties p where p.id = ${listings.propertyId})`,
      neighbourhood: sql<string>`(select n.name from properties p join ${neighbourhoods} n on n.id = p.neighbourhood_id where p.id = ${listings.propertyId})`,
      tenant: { id: tenant.id, phone: tenant.phone, locale: tenant.locale, notifyChannel: tenant.notifyChannel, fullName: tenant.fullName },
      owner: { id: owner.id, phone: owner.phone, locale: owner.locale, notifyChannel: owner.notifyChannel, fullName: owner.fullName },
    })
    .from(viewings)
    .innerJoin(availabilitySlots, eq(availabilitySlots.id, viewings.slotId))
    .innerJoin(listings, eq(listings.id, viewings.listingId))
    .innerJoin(tenant, eq(tenant.id, viewings.tenantId))
    .innerJoin(owner, eq(owner.id, listings.publisherId))
    .where(and(eq(viewings.status, "confirmed"), gt(availabilitySlots.startsAt, now), lt(availabilitySlots.startsAt, horizon)));
  for (const v of upcoming) {
    for (const key of dueReminders(v.startsAt, v.confirmedAt, now)) {
      const tl = loc(v.tenant.locale);
      const ol = loc(v.owner.locale);
      const a = await enqueue(database, {
        userId: v.tenant.id, phone: v.tenant.phone, channel: v.tenant.notifyChannel, locale: tl, dedupeKey: `viewing:${v.id}:reminder:${key}:tenant`,
        templateKey: "viewing_reminder_tenant",
        params: { title: v.title, when: formatWhen(v.startsAt, tl), place: place(v), phone: fmtPhone(v.contactPhone) },
      });
      const b = await enqueue(database, {
        userId: v.owner.id, phone: v.owner.phone, channel: v.owner.notifyChannel, locale: ol, dedupeKey: `viewing:${v.id}:reminder:${key}:owner`,
        templateKey: "viewing_reminder_owner",
        params: { tenant: v.tenant.fullName ?? v.tenant.phone, phone: fmtPhone(v.tenant.phone), title: v.title, when: formatWhen(v.startsAt, ol) },
      });
      reminders += Number(Boolean(a)) + Number(Boolean(b));
    }
  }

  const sent = await flushOutbox(database, now);
  return { expired, reminders, ...sent };
}
