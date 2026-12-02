import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { availabilitySlots, notifications, users, viewings } from "@/server/db/schema";
import { MockMessagingProvider, setMessagingProvider } from "@/server/providers/messaging";
import { unlockContact } from "@/server/services/contact";
import { flushOutbox } from "@/server/services/notifications";
import {
  addSlot,
  bookViewing,
  cancelSlot,
  changeViewing,
  myViewings,
  openSlots,
  pendingRequestCount,
  runViewingJobs,
  slotsForOwner,
} from "@/server/services/viewings";
import { buy, createPublishedListing, createUser, resetDb, setSetting } from "./helpers";

const msg = new MockMessagingProvider();
beforeEach(async () => {
  await resetDb();
  msg.outbox.length = 0;
  setMessagingProvider(msg);
});
afterEach(() => MockMessagingProvider.failWhatsAppFor("*", false));

/** A fixed "now": Wednesday 2 Dec 2026, 09:00 in Yaoundé. */
const NOW = new Date("2026-12-02T08:00:00Z");
const at = (hours: number) => new Date(NOW.getTime() + hours * 3600_000);
const SLOT = { date: "2026-12-05", time: "10:00", durationMin: 60, capacity: 2 }; // Sat 10:00 = NOW + 73 h

async function setup() {
  const owner = await createUser("landlord", { fullName: "Mme Owona" });
  const l = await createPublishedListing(owner.id, "Studio Odza");
  const tenant = await createUser("tenant", { fullName: "Paul Ateba" });
  await buy(tenant.id, "CONTACT_5");
  await unlockContact(tenant.id, l.id);
  const slot = await addSlot(owner.id, l.id, SLOT, db, NOW);
  return { owner, l, tenant, slot };
}

describe("offering and booking visits", () => {
  it("full happy path: book → owner told on WhatsApp → confirm → house hunter gets place and number", async () => {
    const { owner, l, tenant, slot } = await setup();
    expect(await openSlots(l.id, db, NOW)).toEqual([{ id: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt, remaining: 2 }]);

    const v = await bookViewing(tenant.id, slot.id, { note: "Je viens avec ma sœur" }, db, NOW);
    expect(v.status).toBe("requested");
    const toOwner = msg.lastTo(owner.phone)!;
    expect(toOwner.channel).toBe("whatsapp");
    expect(toOwner.template?.name).toBe("viewing_requested_owner");
    expect(toOwner.text).toContain("Paul Ateba souhaite visiter « Studio Odza » le samedi 5 décembre à 10:00");
    expect(await pendingRequestCount(owner.id)).toBe(1);
    expect((await slotsForOwner(owner.id, l.id, db, NOW))[0].bookings[0]).toMatchObject({ tenantName: "Paul Ateba", note: "Je viens avec ma sœur" });

    // Before confirmation the house hunter doesn't get the exact place.
    expect((await myViewings(tenant.id))[0]).toMatchObject({ status: "requested", place: null, ownerPhone: null });

    await changeViewing(owner.id, v.id, "confirm", null, db, NOW);
    const toTenant = msg.lastTo(tenant.phone, "whatsapp")!;
    expect(toTenant.template?.name).toBe("viewing_confirmed_tenant");
    expect((await myViewings(tenant.id))[0]).toMatchObject({ status: "confirmed", place: "Odza", ownerPhone: expect.stringMatching(/^\+237 6/) });
  });

  it("booking needs the contact unlocked (setting), and can be switched off", async () => {
    const { l, slot } = await setup();
    const other = await createUser("tenant");
    await expect(bookViewing(other.id, slot.id, {}, db, NOW)).rejects.toMatchObject({ code: "payment_required", message: "unlock_required" });
    await setSetting("viewingRequiresUnlock", false);
    expect((await bookViewing(other.id, slot.id, {}, db, NOW)).listingId).toBe(l.id);
  });

  it("capacity is enforced even when people book at the same moment", async () => {
    await setSetting("viewingRequiresUnlock", false);
    const { slot } = await setup();
    const people = await Promise.all(Array.from({ length: 5 }, () => createUser("tenant")));
    const results = await Promise.allSettled(people.map((p) => bookViewing(p.id, slot.id, {}, db, NOW)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2); // capacity 2
    expect(results.filter((r) => r.status === "rejected").map((r) => (r as PromiseRejectedResult).reason.message)).toEqual(["slot_full", "slot_full", "slot_full"]);
    expect(await db.select().from(viewings).where(eq(viewings.slotId, slot.id))).toHaveLength(2);
  });

  it("one open booking per listing, not your own listing, not too late, not overlapping slots", async () => {
    const { owner, l, tenant, slot } = await setup();
    await bookViewing(tenant.id, slot.id, {}, db, NOW);
    const second = await addSlot(owner.id, l.id, { ...SLOT, time: "15:00" }, db, NOW);
    await expect(bookViewing(tenant.id, second.id, {}, db, NOW)).rejects.toMatchObject({ message: "already_booked" });
    await expect(bookViewing(owner.id, slot.id, {}, db, NOW)).rejects.toMatchObject({ message: "own_listing" });
    await expect(bookViewing(tenant.id, slot.id, {}, db, at(72))).rejects.toMatchObject({ message: "slot_too_soon" });
    await expect(addSlot(owner.id, l.id, { ...SLOT, time: "10:30" }, db, NOW)).rejects.toMatchObject({ message: "slot_overlap" });
    const stranger = await createUser("landlord");
    await expect(addSlot(stranger.id, l.id, SLOT, db, NOW)).rejects.toMatchObject({ code: "not_found" });
  });

  it("only the two people involved can act on a visit", async () => {
    const { tenant, slot } = await setup();
    const v = await bookViewing(tenant.id, slot.id, {}, db, NOW);
    const stranger = await createUser("tenant");
    await expect(changeViewing(stranger.id, v.id, "cancel", null, db, NOW)).rejects.toMatchObject({ code: "not_found" });
    await expect(changeViewing(tenant.id, v.id, "confirm", null, db, NOW)).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("cancelling and declining", () => {
  it("owner declines with a reason → house hunter told and can book again", async () => {
    const { owner, tenant, slot } = await setup();
    const v = await bookViewing(tenant.id, slot.id, {}, db, NOW);
    await changeViewing(owner.id, v.id, "decline", "Déjà loué", db, NOW);
    expect(msg.lastTo(tenant.phone)!.text).toContain("n'est pas possible (Déjà loué)");
    expect((await bookViewing(tenant.id, slot.id, {}, db, NOW)).status).toBe("requested");
  });

  it("house hunter cancels a confirmed visit → owner told", async () => {
    const { owner, tenant, slot } = await setup();
    const v = await bookViewing(tenant.id, slot.id, {}, db, NOW);
    await changeViewing(owner.id, v.id, "confirm", null, db, NOW);
    await changeViewing(tenant.id, v.id, "cancel", null, db, NOW);
    expect(msg.lastTo(owner.phone)!.text).toContain("Paul Ateba a annulé sa visite");
  });

  it("removing a slot cancels its bookings and tells everyone", async () => {
    const { owner, tenant, slot } = await setup();
    await bookViewing(tenant.id, slot.id, {}, db, NOW);
    await cancelSlot(owner.id, slot.id, "Imprévu familial", db, NOW);
    expect(msg.lastTo(tenant.phone)!.text).toContain("le propriétaire a annulé la visite");
    const [s] = await db.select().from(availabilitySlots).where(eq(availabilitySlots.id, slot.id));
    expect(s.cancelledAt).not.toBeNull();
    expect((await myViewings(tenant.id))[0].status).toBe("cancelled");
  });

  it("outcome only after the visit has started", async () => {
    const { owner, tenant, slot } = await setup();
    const v = await bookViewing(tenant.id, slot.id, {}, db, NOW);
    await changeViewing(owner.id, v.id, "confirm", null, db, NOW);
    await expect(changeViewing(owner.id, v.id, "complete", null, db, NOW)).rejects.toMatchObject({ message: "too_early" });
    await changeViewing(owner.id, v.id, "no_show", null, db, at(74));
    expect((await myViewings(tenant.id))[0].status).toBe("no_show");
  });
});

describe("the 5-minute job: reminders, expiry, delivery", () => {
  it("sends the 24 h and 2 h reminders to both sides, once each", async () => {
    const { owner, tenant, slot } = await setup();
    const v = await bookViewing(tenant.id, slot.id, {}, db, NOW);
    await changeViewing(owner.id, v.id, "confirm", null, db, NOW);
    msg.outbox.length = 0;

    await runViewingJobs(db, at(10)); // too early
    expect(msg.outbox).toHaveLength(0);

    const r1 = await runViewingJobs(db, at(49.5)); // ~23.5 h before
    expect(r1.reminders).toBe(2);
    expect(msg.lastTo(tenant.phone)!.template?.name).toBe("viewing_reminder_tenant");
    expect(msg.lastTo(tenant.phone)!.text).toContain("Ne payez jamais de frais de visite");
    expect(msg.lastTo(owner.phone)!.text).toContain("Paul Ateba");

    expect((await runViewingJobs(db, at(50))).reminders).toBe(0); // not twice
    expect((await runViewingJobs(db, at(71.5))).reminders).toBe(2); // 2 h before
    expect(msg.outbox).toHaveLength(4);
    expect(slot.startsAt.getTime()).toBe(at(73).getTime());
  });

  it("an unanswered request is declined 1 h before, and the house hunter is told", async () => {
    const { tenant, slot } = await setup();
    await bookViewing(tenant.id, slot.id, {}, db, NOW);
    expect((await runViewingJobs(db, at(71))).expired).toBe(0);
    expect((await runViewingJobs(db, at(72))).expired).toBe(1);
    expect((await myViewings(tenant.id))[0]).toMatchObject({ status: "declined", closeReason: "no_answer" });
    expect(msg.lastTo(tenant.phone)!.text).toContain("le propriétaire n'a pas répondu à temps");
  });

  it("no WhatsApp → falls back to SMS right away", async () => {
    const { owner, tenant, slot } = await setup();
    MockMessagingProvider.failWhatsAppFor(owner.phone);
    await bookViewing(tenant.id, slot.id, {}, db, NOW);
    MockMessagingProvider.failWhatsAppFor(owner.phone, false);
    const m = msg.lastTo(owner.phone)!;
    expect(m.channel).toBe("sms");
    const [n] = await db.select().from(notifications).where(eq(notifications.toPhone, owner.phone));
    expect(n).toMatchObject({ status: "sent", sentVia: "sms", channel: "whatsapp" });
    expect(n.lastError).toContain("not on WhatsApp");
  });

  it("someone who chose SMS gets SMS", async () => {
    const { tenant, owner, slot } = await setup();
    await bookViewing(tenant.id, slot.id, { channel: "sms" }, db, NOW);
    const [u] = await db.select().from(users).where(eq(users.id, tenant.id));
    expect(u.notifyChannel).toBe("sms");
    const v = (await myViewings(tenant.id))[0];
    await changeViewing(owner.id, v.id, "confirm", null, db, NOW);
    expect(msg.lastTo(tenant.phone)!.channel).toBe("sms");
  });

  it("when both channels are down, the message waits and is retried by the job", async () => {
    const { owner, tenant, slot } = await setup();
    const down = { name: "down", send: async () => { throw new Error("provider down"); } };
    setMessagingProvider(down);
    await bookViewing(tenant.id, slot.id, {}, db, NOW);
    const [n1] = await db.select().from(notifications).where(eq(notifications.toPhone, owner.phone));
    expect(n1).toMatchObject({ status: "failed", attempts: 1 });

    setMessagingProvider(msg);
    expect((await flushOutbox(db, new Date())).sent).toBe(0); // waits 1 minute before retrying
    expect((await flushOutbox(db, new Date(Date.now() + 61_000))).sent).toBe(1);
    expect(msg.lastTo(owner.phone)!.template?.name).toBe("viewing_requested_owner");
  });
});
