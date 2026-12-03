"use server";

import { eq } from "drizzle-orm";
import { hasLocale } from "next-intl";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getPathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { getSessionUser } from "@/server/dal/session";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { AppError } from "@/server/errors";
import { addSlot, bookViewing, cancelSlot, changeViewing } from "@/server/services/viewings";
import { reportError } from "@/server/observability";

export type VisitState = { error?: string; ok?: string };

const UUID = /^[0-9a-f-]{36}$/i;
const KNOWN = new Set([
  "listing_not_live", "invalid_slot", "slot_too_soon", "slot_too_far", "slot_hours", "slot_overlap", "slot_full", "slot_not_found",
  "unlock_required", "already_booked", "own_listing", "too_many_open", "too_late", "too_early", "invalid_transition", "forbidden",
]);

function formLocale(form: FormData): "fr" | "en" {
  const l = String(form.get("locale") ?? "");
  return hasLocale(routing.locales, l) ? l : routing.defaultLocale;
}
function errorKey(err: unknown) {
  if (err instanceof AppError && KNOWN.has(err.message)) return err.message;
  void reportError(err, { where: "visit action failed" });
  return "generic";
}
async function me(form: FormData) {
  const u = await getSessionUser();
  if (!u) redirect(getPathname({ href: "/connexion", locale: formLocale(form) }));
  return u;
}
const uuid = (form: FormData, k: string) => {
  const v = String(form.get(k) ?? "");
  if (!UUID.test(v)) throw new AppError("invalid_input", "invalid_slot");
  return v;
};
const str = (form: FormData, k: string, max = 300) => String(form.get(k) ?? "").trim().slice(0, max);

async function run(form: FormData, fn: (userId: string) => Promise<unknown>, ok: string): Promise<VisitState> {
  const u = await me(form);
  try {
    await fn(u.id);
  } catch (err) {
    return { error: errorKey(err) };
  }
  refresh();
  return { ok };
}

export async function addSlotAction(_p: VisitState, form: FormData): Promise<VisitState> {
  return run(
    form,
    (uid) =>
      addSlot(uid, uuid(form, "listingId"), {
        date: str(form, "date", 10),
        time: str(form, "time", 5),
        durationMin: Number(form.get("duration")),
        capacity: Number(form.get("capacity")),
      }),
    "slotAdded",
  );
}

export async function cancelSlotAction(_p: VisitState, form: FormData): Promise<VisitState> {
  return run(form, (uid) => cancelSlot(uid, uuid(form, "slotId"), str(form, "reason", 200)), "slotRemoved");
}

export async function bookAction(_p: VisitState, form: FormData): Promise<VisitState> {
  const channel = form.get("channel") === "sms" ? "sms" : "whatsapp";
  return run(form, (uid) => bookViewing(uid, uuid(form, "slotId"), { note: str(form, "note"), channel }), "booked");
}

const ACTIONS = ["confirm", "decline", "cancel", "complete", "no_show"] as const;
export async function viewingAction(_p: VisitState, form: FormData): Promise<VisitState> {
  const a = String(form.get("do"));
  const action = (ACTIONS as readonly string[]).includes(a) ? (a as (typeof ACTIONS)[number]) : null;
  if (!action) return { error: "generic" };
  return run(form, (uid) => changeViewing(uid, uuid(form, "viewingId"), action, str(form, "reason", 200) || null), action);
}

export async function notifyChannelAction(_p: VisitState, form: FormData): Promise<VisitState> {
  const channel = form.get("channel") === "sms" ? "sms" : "whatsapp";
  return run(form, (uid) => db.update(users).set({ notifyChannel: channel }).where(eq(users.id, uid)), "channelSaved");
}
