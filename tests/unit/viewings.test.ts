import { describe, expect, it } from "vitest";
import { renderText, whatsappTemplate, formatWhen, TEMPLATES } from "@/server/domain/messages";
import { canBook, dueReminders, isExpiredRequest, nextViewingStatus, parseSlotInput, type ViewingAction, type ViewingActor, type ViewingStatus } from "@/server/domain/viewings";

const NOW = new Date("2026-12-02T08:00:00Z"); // 09:00 in Yaoundé
const h = (n: number) => new Date(NOW.getTime() + n * 3600_000);

describe("visit status changes", () => {
  const ok = (s: ViewingStatus, a: ViewingAction, by: ViewingActor, started = false) => nextViewingStatus(s, a, by, started);

  it("owner confirms or declines a request; the house hunter can withdraw it", () => {
    expect(ok("requested", "confirm", "owner")).toEqual({ ok: true, status: "confirmed" });
    expect(ok("requested", "decline", "owner")).toEqual({ ok: true, status: "declined" });
    expect(ok("requested", "cancel", "tenant")).toEqual({ ok: true, status: "cancelled" });
  });

  it("nobody else can act, and the house hunter can't confirm their own visit", () => {
    expect(ok("requested", "confirm", "tenant")).toMatchObject({ ok: false, reason: "forbidden" });
    expect(ok("requested", "confirm", "other")).toMatchObject({ ok: false, reason: "forbidden" });
    expect(ok("confirmed", "cancel", "other")).toMatchObject({ ok: false, reason: "forbidden" });
  });

  it("an owner declines a request rather than cancelling it, and cancels a confirmed visit", () => {
    expect(ok("requested", "cancel", "owner")).toMatchObject({ ok: false, reason: "invalid_transition" });
    expect(ok("confirmed", "cancel", "owner")).toEqual({ ok: true, status: "cancelled" });
  });

  it("cancelling only before the visit; outcomes only after it started", () => {
    expect(ok("confirmed", "cancel", "tenant", true)).toMatchObject({ ok: false, reason: "too_late" });
    expect(ok("confirmed", "complete", "owner", false)).toMatchObject({ ok: false, reason: "too_early" });
    expect(ok("confirmed", "complete", "owner", true)).toEqual({ ok: true, status: "completed" });
    expect(ok("confirmed", "no_show", "owner", true)).toEqual({ ok: true, status: "no_show" });
  });

  it("closed visits stay closed", () => {
    for (const s of ["declined", "cancelled", "completed", "no_show"] as const) {
      for (const a of ["confirm", "decline", "cancel", "complete", "no_show"] as const) {
        expect(ok(s, a, "owner", false).ok && ok(s, a, "owner", true).ok).toBe(false);
      }
    }
  });

  it("only the system expires, and only requests", () => {
    expect(ok("requested", "expire", "system")).toEqual({ ok: true, status: "declined" });
    expect(ok("confirmed", "expire", "system")).toMatchObject({ ok: false });
    expect(ok("requested", "expire", "owner")).toMatchObject({ ok: false, reason: "forbidden" });
  });
});

describe("owner's slot form (Yaoundé time)", () => {
  const base = { date: "2026-12-05", time: "10:00", durationMin: 60, capacity: 3 };

  it("turns local date and time into the right instant (UTC+1)", () => {
    const r = parseSlotInput(base, NOW);
    expect(r).toEqual({ ok: true, startsAt: new Date("2026-12-05T09:00:00Z"), endsAt: new Date("2026-12-05T10:00:00Z") });
  });

  it("refuses too soon, too far, night hours, odd minutes and impossible dates", () => {
    expect(parseSlotInput({ ...base, date: "2026-12-02", time: "10:00" }, NOW)).toMatchObject({ reason: "slot_too_soon" });
    expect(parseSlotInput({ ...base, date: "2027-03-01" }, NOW)).toMatchObject({ reason: "slot_too_far" });
    expect(parseSlotInput({ ...base, time: "05:30" }, NOW)).toMatchObject({ reason: "slot_hours" });
    expect(parseSlotInput({ ...base, time: "19:15" }, NOW)).toMatchObject({ reason: "slot_hours" });
    expect(parseSlotInput({ ...base, time: "10:10" }, NOW)).toMatchObject({ reason: "slot_hours" });
    expect(parseSlotInput({ ...base, date: "2026-02-31" }, NOW)).toMatchObject({ reason: "invalid_slot" });
    expect(parseSlotInput({ ...base, durationMin: 45 }, NOW)).toMatchObject({ reason: "invalid_slot" });
    expect(parseSlotInput({ ...base, capacity: 0 }, NOW)).toMatchObject({ reason: "invalid_slot" });
    expect(parseSlotInput({ ...base, time: "19:00" }, NOW).ok).toBe(true);
  });

  it("booking closes 2 hours before", () => {
    expect(canBook(h(2), NOW)).toBe(true);
    expect(canBook(h(1.9), NOW)).toBe(false);
  });
});

describe("reminders", () => {
  const start = h(48);
  const confirmedEarly = h(-1);

  it("24 h before, then 2 h before, never after the start", () => {
    expect(dueReminders(start, confirmedEarly, h(23))).toEqual([]);
    expect(dueReminders(start, confirmedEarly, h(24))).toEqual(["24h"]);
    expect(dueReminders(start, confirmedEarly, h(46))).toEqual(["2h"]);
    expect(dueReminders(start, confirmedEarly, h(48))).toEqual([]);
  });

  it("no reminder for something confirmed after the reminder moment (the confirmation says it)", () => {
    expect(dueReminders(start, h(30), h(30))).toEqual([]);
    expect(dueReminders(start, h(30), h(46.5))).toEqual(["2h"]);
    expect(dueReminders(start, null, h(46.5))).toEqual([]);
  });

  it("unanswered requests expire 1 hour before", () => {
    expect(isExpiredRequest(h(2), NOW)).toBe(false);
    expect(isExpiredRequest(h(1), NOW)).toBe(true);
  });
});

describe("messages", () => {
  it("dates are in Yaoundé time and the right language", () => {
    expect(formatWhen(new Date("2026-12-05T09:00:00Z"), "fr")).toBe("samedi 5 décembre à 10:00");
    expect(formatWhen(new Date("2026-12-05T09:00:00Z"), "en")).toBe("Saturday 5 December at 10:00");
  });

  it("SMS text and WhatsApp template carry the same values, in template order, cleaned", () => {
    const p = { title: "Studio\nOdza", when: "samedi 5 décembre à 10:00", place: "Odza, près   du lycée", phone: "+237 6 77 00 00 00" };
    expect(renderText("viewing_reminder_tenant", "fr", p)).toBe(
      "Rappel Cite237 : visite de « Studio Odza » le samedi 5 décembre à 10:00. Lieu : Odza, près du lycée. Propriétaire : +237 6 77 00 00 00. Ne payez jamais de frais de visite.",
    );
    expect(whatsappTemplate("viewing_reminder_tenant", "en", p)).toEqual({
      name: "viewing_reminder_tenant",
      language: "en",
      params: ["Studio Odza", "samedi 5 décembre à 10:00", "Odza, près du lycée", "+237 6 77 00 00 00"],
    });
  });

  it("every template renders in both languages without leftover placeholders", () => {
    for (const [key, t] of Object.entries(TEMPLATES)) {
      const params = Object.fromEntries(t.params.map((k) => [k, `<${k}>`]));
      for (const l of ["fr", "en"] as const) {
        const text = renderText(key as keyof typeof TEMPLATES, l, params as never);
        for (const k of t.params) expect(text).toContain(`<${k}>`);
        expect(text.length).toBeLessThan(480); // ≤ 3 SMS
      }
    }
  });
});

describe("WhatsApp template list for Meta", () => {
  it("docs/WHATSAPP_TEMPLATES.md matches the code (run pnpm whatsapp:templates)", async () => {
    const { readFileSync } = await import("node:fs");
    const { whatsappTemplatesDoc } = await import("@/server/domain/whatsapp-doc");
    expect(readFileSync("docs/WHATSAPP_TEMPLATES.md", "utf8")).toBe(whatsappTemplatesDoc());
  });
});
