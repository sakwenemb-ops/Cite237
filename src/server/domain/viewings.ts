/** Visit booking rules. Pure functions, unit-tested. Yaoundé time is UTC+1 all year (no daylight saving). */

export const VIEWING_POLICY = {
  /** A visit can't be booked or offered less than this before it starts. */
  minLeadMinutes: 120,
  /** How far ahead owners can offer slots. */
  maxDaysAhead: 60,
  /** House hunters see slots up to this far ahead. */
  showDaysAhead: 21,
  durations: [30, 60, 90, 120] as const,
  maxCapacity: 20,
  /** Earliest / latest start, local time (safety: no night visits). */
  earliestHour: 6,
  latestStartHour: 19,
  /** Unanswered requests are declined automatically this long before the visit. */
  answerByMinutesBefore: 60,
  /** Anti-spam: open bookings per house hunter across all listings. */
  maxOpenPerTenant: 5,
} as const;

export const REMINDERS = [
  { key: "24h", minutesBefore: 24 * 60 },
  { key: "2h", minutesBefore: 120 },
] as const;
export type ReminderKey = (typeof REMINDERS)[number]["key"];

export type ViewingStatus = "requested" | "confirmed" | "declined" | "cancelled" | "completed" | "no_show";
export type ViewingAction = "confirm" | "decline" | "cancel" | "complete" | "no_show" | "expire";
export type ViewingActor = "owner" | "tenant" | "system" | "other";

const OPEN: ViewingStatus[] = ["requested", "confirmed"];
export const isOpen = (s: ViewingStatus) => OPEN.includes(s);

/**
 * Allowed changes. `started` = the visit time has begun.
 * Outcomes (done / didn't come) can only be recorded once the visit time has started;
 * cancelling is only possible before it.
 */
export function nextViewingStatus(
  current: ViewingStatus,
  action: ViewingAction,
  actor: ViewingActor,
  started: boolean,
): { ok: true; status: ViewingStatus } | { ok: false; reason: "forbidden" | "invalid_transition" | "too_late" | "too_early" } {
  const rules: Record<ViewingAction, { from: ViewingStatus[]; by: ViewingActor[]; to: ViewingStatus; when: "before" | "after" | "any" }> = {
    confirm: { from: ["requested"], by: ["owner"], to: "confirmed", when: "before" },
    decline: { from: ["requested"], by: ["owner"], to: "declined", when: "any" },
    cancel: { from: ["requested", "confirmed"], by: ["tenant", "owner"], to: "cancelled", when: "before" },
    complete: { from: ["confirmed"], by: ["owner"], to: "completed", when: "after" },
    no_show: { from: ["confirmed"], by: ["owner"], to: "no_show", when: "after" },
    expire: { from: ["requested"], by: ["system"], to: "declined", when: "any" },
  };
  const r = rules[action];
  if (!r.by.includes(actor)) return { ok: false, reason: "forbidden" };
  if (!r.from.includes(current)) return { ok: false, reason: "invalid_transition" };
  // An owner can't cancel a request (they decline it); keeps the wording right for the tenant.
  if (action === "cancel" && actor === "owner" && current === "requested") return { ok: false, reason: "invalid_transition" };
  if (r.when === "before" && started) return { ok: false, reason: "too_late" };
  if (r.when === "after" && !started) return { ok: false, reason: "too_early" };
  return { ok: true, status: r.to };
}

/** Owner's form: local date + time in Yaoundé → UTC instants. */
export function parseSlotInput(
  input: { date: string; time: string; durationMin: number; capacity: number },
  now: Date,
): { ok: true; startsAt: Date; endsAt: Date } | { ok: false; reason: "invalid_slot" | "slot_too_soon" | "slot_too_far" | "slot_hours" } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{2}:\d{2}$/.test(input.time)) return { ok: false, reason: "invalid_slot" };
  if (!(VIEWING_POLICY.durations as readonly number[]).includes(input.durationMin)) return { ok: false, reason: "invalid_slot" };
  if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > VIEWING_POLICY.maxCapacity) return { ok: false, reason: "invalid_slot" };
  const [h, m] = input.time.split(":").map(Number);
  if (m % 15 !== 0 || h < VIEWING_POLICY.earliestHour || h > VIEWING_POLICY.latestStartHour || (h === VIEWING_POLICY.latestStartHour && m > 0)) {
    return { ok: false, reason: "slot_hours" };
  }
  const startsAt = new Date(`${input.date}T${input.time}:00+01:00`);
  // Reject impossible dates such as 2026-02-31 (JS would roll them over).
  const local = new Date(startsAt.getTime() + 3600_000).toISOString().slice(0, 10);
  if (Number.isNaN(startsAt.getTime()) || local !== input.date) return { ok: false, reason: "invalid_slot" };
  if (startsAt.getTime() < now.getTime() + VIEWING_POLICY.minLeadMinutes * 60_000) return { ok: false, reason: "slot_too_soon" };
  if (startsAt.getTime() > now.getTime() + VIEWING_POLICY.maxDaysAhead * 86_400_000) return { ok: false, reason: "slot_too_far" };
  return { ok: true, startsAt, endsAt: new Date(startsAt.getTime() + input.durationMin * 60_000) };
}

export function canBook(slotStartsAt: Date, now: Date): boolean {
  return slotStartsAt.getTime() >= now.getTime() + VIEWING_POLICY.minLeadMinutes * 60_000;
}

/**
 * Which reminders are due now for a confirmed visit. A reminder is skipped if the visit was confirmed
 * after its moment (the confirmation message already says when it is).
 */
export function dueReminders(startsAt: Date, confirmedAt: Date | null, now: Date): ReminderKey[] {
  if (!confirmedAt || now >= startsAt) return [];
  return REMINDERS.filter((r) => {
    const at = startsAt.getTime() - r.minutesBefore * 60_000;
    return now.getTime() >= at && confirmedAt.getTime() < at;
  })
    .slice(-1) // if the job was late and both are due, only the nearest one
    .map((r) => r.key);
}

/** Request not answered in time. */
export function isExpiredRequest(startsAt: Date, now: Date): boolean {
  return now.getTime() >= startsAt.getTime() - VIEWING_POLICY.answerByMinutesBefore * 60_000;
}
