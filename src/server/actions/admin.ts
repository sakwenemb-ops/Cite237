"use server";

import { hasLocale } from "next-intl";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getPathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { getSessionUser } from "@/server/dal/session";
import { AppError } from "@/server/errors";
import { updateProduct, updateSetting } from "@/server/services/admin-settings";
import { decideKyc } from "@/server/services/kyc";
import { decideHeldListing, decidePhoto, recheckPayment, resetStrikes, setUserStatus } from "@/server/services/admin";
import { reportError } from "@/server/observability";

export type AState = { error?: string; ok?: string };

const UUID = /^[0-9a-f-]{36}$/i;
const KNOWN = new Set(["reason_required", "already_decided", "not_yourself", "cannot_suspend_admin", "admin_only", "invalid_value", "out_of_range", "unknown_setting", "invalid_price", "regular_not_higher", "product_not_found"]);

function formLocale(form: FormData): "fr" | "en" {
  const l = String(form.get("locale") ?? "");
  return hasLocale(routing.locales, l) ? l : routing.defaultLocale;
}
function errorKey(err: unknown) {
  if (err instanceof AppError && KNOWN.has(err.message)) return err.message;
  void reportError(err, { where: "admin action failed" });
  return "generic";
}
/** Session check here; the service checks the admin role again in the database. */
async function admin(form: FormData) {
  const u = await getSessionUser();
  if (!u) redirect(getPathname({ href: "/connexion", locale: formLocale(form) }));
  return u;
}
const id = (form: FormData, key: string) => {
  const v = String(form.get(key) ?? "");
  if (!UUID.test(v)) throw new AppError("invalid_input", "bad_id");
  return v;
};
const text = (form: FormData, key: string, max = 300) => String(form.get(key) ?? "").trim().slice(0, max) || null;

async function run(form: FormData, fn: (adminId: string) => Promise<unknown>, ok: string): Promise<AState> {
  const u = await admin(form);
  try {
    await fn(u.id);
  } catch (err) {
    return { error: errorKey(err) };
  }
  refresh();
  return { ok };
}

export async function listingDecisionAction(_p: AState, form: FormData): Promise<AState> {
  const decision = form.get("decision") === "approve" ? "approve" : "block";
  return run(form, (a) => decideHeldListing(a, id(form, "listingId"), decision, text(form, "reason")), decision === "approve" ? "approved" : "blocked");
}

export async function photoDecisionAction(_p: AState, form: FormData): Promise<AState> {
  const decision = form.get("decision") === "clean" ? "clean" : "rejected";
  return run(form, (a) => decidePhoto(a, id(form, "mediaId"), decision), decision === "clean" ? "approved" : "blocked");
}

export async function userStatusAction(_p: AState, form: FormData): Promise<AState> {
  const status = form.get("status") === "active" ? "active" : "suspended";
  return run(form, (a) => setUserStatus(a, id(form, "userId"), status, text(form, "reason")), status === "active" ? "reactivated" : "suspended");
}

export async function resetStrikesAction(_p: AState, form: FormData): Promise<AState> {
  return run(form, (a) => resetStrikes(a, id(form, "userId")), "strikesReset");
}

export async function recheckPaymentAction(_p: AState, form: FormData): Promise<AState> {
  const reference = String(form.get("reference") ?? "");
  if (!UUID.test(reference)) return { error: "generic" };
  return run(form, (a) => recheckPayment(a, reference), "rechecked");
}

export async function settingAction(_p: AState, form: FormData): Promise<AState> {
  const key = String(form.get("key") ?? "").slice(0, 60);
  const value = String(form.get("value") ?? "").slice(0, 20);
  return run(form, (a) => updateSetting(a, key, value), "saved");
}

export async function productAction(_p: AState, form: FormData): Promise<AState> {
  const code = String(form.get("code") ?? "").slice(0, 60);
  return run(
    form,
    (a) => updateProduct(a, code, { price: String(form.get("price") ?? ""), regular: String(form.get("regular") ?? ""), active: form.get("active") === "on" }),
    "saved",
  );
}

export async function kycDecisionAction(_p: AState, form: FormData): Promise<AState> {
  const approve = form.get("decision") === "approve";
  return run(form, (a) => decideKyc(a, id(form, "submissionId"), approve ? { approve: true } : { approve: false, reason: text(form, "reason") ?? "" }), approve ? "approved" : "blocked");
}
