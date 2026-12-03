"use server";

import { eq } from "drizzle-orm";
import { hasLocale } from "next-intl";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getPathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { normalizeCameroonMobile } from "@/lib/phone";
import { getSessionUser } from "@/server/dal/session";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { AppError } from "@/server/errors";
import { adminDecide, confirmMoveIn, openDispute, retryPayout, startProtectedPayment } from "@/server/services/protected";

export type PState = { error?: string; ok?: string };

const KNOWN = new Set([
  "disabled", "own_listing", "not_live", "landlord_not_ready", "visit_first", "already_open",
  "amount_too_small", "amount_too_large", "amount_invalid", "invalid_phone", "invalid_covers", "provider_unavailable", "provider_no_payouts",
  "invalid_reason", "describe_more", "too_late", "invalid_transition", "forbidden", "note_required", "invalid_refund", "already_decided", "admin_only", "payout_name_required",
]);
function formLocale(form: FormData): "fr" | "en" {
  const l = String(form.get("locale") ?? "");
  return hasLocale(routing.locales, l) ? l : routing.defaultLocale;
}
function errorKey(err: unknown) {
  if (err instanceof AppError && KNOWN.has(err.message)) return err.message;
  console.error("[cite237] protected action failed", err);
  return "generic";
}
async function me(form: FormData) {
  const u = await getSessionUser();
  if (!u) redirect(getPathname({ href: "/connexion", locale: formLocale(form) }));
  return u;
}
const str = (form: FormData, k: string, max = 300) => String(form.get(k) ?? "").trim().slice(0, max);
async function run(form: FormData, fn: (uid: string) => Promise<unknown>, ok: string): Promise<PState> {
  const u = await me(form);
  try {
    await fn(u.id);
  } catch (err) {
    return { error: errorKey(err) };
  }
  refresh();
  return { ok };
}

export async function startProtectedAction(_p: PState, form: FormData): Promise<PState> {
  const u = await me(form);
  const locale = formLocale(form);
  let reference: string;
  try {
    const p = await startProtectedPayment({
      tenantId: u.id,
      listingId: str(form, "listingId", 36),
      rentAmount: Number(str(form, "amount", 12).replace(/\D/g, "")),
      covers: str(form, "covers", 30),
      phone: str(form, "phone", 20),
      idempotencyKey: str(form, "idempotencyKey", 100),
    });
    if (p.status === "failed") return { error: "provider_unavailable" };
    reference = p.reference;
  } catch (err) {
    return { error: errorKey(err) };
  }
  redirect(getPathname({ href: { pathname: "/paiement-protege/[reference]", params: { reference } }, locale }));
}

export async function confirmMoveInAction(_p: PState, form: FormData): Promise<PState> {
  if (form.get("sure") !== "yes") return { error: "confirm_box" };
  return run(form, (uid) => confirmMoveIn(uid, str(form, "reference", 36)), "moveInConfirmed");
}

export async function disputeAction(_p: PState, form: FormData): Promise<PState> {
  return run(form, (uid) => openDispute(uid, str(form, "reference", 36), str(form, "reason", 30), str(form, "description", 2000)), "disputeOpened");
}

export async function savePayoutAction(_p: PState, form: FormData): Promise<PState> {
  const phone = normalizeCameroonMobile(str(form, "payoutPhone", 20));
  const name = str(form, "payoutName", 80);
  if (!phone) return { error: "invalid_phone" };
  if (name.length < 3) return { error: "payout_name_required" };
  return run(form, (uid) => db.update(users).set({ payoutPhone: phone, payoutName: name }).where(eq(users.id, uid)), "payoutSaved");
}

export async function adminDecideAction(_p: PState, form: FormData): Promise<PState> {
  const kind = str(form, "decision", 10);
  const decision =
    kind === "release" ? ({ kind: "release" } as const) : kind === "refund" ? ({ kind: "refund" } as const) : ({ kind: "partial", refund: Number(str(form, "refund", 12).replace(/\D/g, "")) } as const);
  return run(form, (uid) => adminDecide(uid, str(form, "reference", 36), decision, str(form, "note", 500)), "decided");
}

export async function retryPayoutAction(_p: PState, form: FormData): Promise<PState> {
  return run(form, (uid) => retryPayout(uid, str(form, "payoutId", 36)), "retried");
}
