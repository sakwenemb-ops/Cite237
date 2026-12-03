"use server";

import { hasLocale } from "next-intl";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getPathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { getSessionUser } from "@/server/dal/session";
import { CHECKLIST } from "@/server/domain/verification";
import { AppError } from "@/server/errors";
import {
  assignVerification,
  cancelVerification,
  decideVerification,
  requestVerification,
  submitVisit,
} from "@/server/services/verification";
import { reportError } from "@/server/observability";

function formLocale(form: FormData): "fr" | "en" {
  const l = String(form.get("locale") ?? "");
  return hasLocale(routing.locales, l) ? l : routing.defaultLocale;
}
const UUID = /^[0-9a-f-]{36}$/i;
const KNOWN = new Set([
  "already_requested", "already_verified", "listing_not_live", "not_a_verifier", "conflict_of_interest", "checklist_incomplete",
  "invalid_location", "photos_required", "critical_check_failed", "reason_required", "invalid_transition", "forbidden",
]);
function errorKey(err: unknown) {
  if (err instanceof AppError) {
    if (KNOWN.has(err.message)) return err.message;
    if (KNOWN.has(err.code)) return err.code;
  }
  void reportError(err, { where: "verification action failed" });
  return "generic";
}
async function user(form: FormData) {
  const u = await getSessionUser();
  if (!u) redirect(getPathname({ href: "/connexion", locale: formLocale(form) }));
  return u;
}

export type VState = { error?: string; ok?: boolean };

export async function requestVerificationAction(_p: VState, form: FormData): Promise<VState> {
  const u = await user(form);
  const id = String(form.get("listingId") ?? "");
  if (!UUID.test(id)) return { error: "generic" };
  try {
    await requestVerification(u.id, id);
  } catch (e) {
    return { error: errorKey(e) };
  }
  refresh();
  return { ok: true };
}

export async function cancelVerificationAction(_p: VState, form: FormData): Promise<VState> {
  const u = await user(form);
  const id = String(form.get("taskId") ?? "");
  if (!UUID.test(id)) return { error: "generic" };
  try {
    await cancelVerification(u.id, id);
  } catch (e) {
    return { error: errorKey(e) };
  }
  refresh();
  return { ok: true };
}

export async function assignAction(_p: VState, form: FormData): Promise<VState> {
  const u = await user(form);
  const taskId = String(form.get("taskId") ?? "");
  const verifierId = String(form.get("verifierId") ?? "");
  if (!UUID.test(taskId)) return { error: "generic" };
  if (!UUID.test(verifierId)) return { error: "not_a_verifier" };
  try {
    await assignVerification(u.id, taskId, verifierId);
  } catch (e) {
    return { error: errorKey(e) };
  }
  refresh();
  return { ok: true };
}

export async function submitVisitAction(_p: VState, form: FormData): Promise<VState> {
  const u = await user(form);
  const taskId = String(form.get("taskId") ?? "");
  if (!UUID.test(taskId)) return { error: "generic" };
  const answers: Record<string, { passed: boolean; note?: string }> = {};
  for (const c of CHECKLIST) {
    const v = form.get(`check_${c.key}`);
    if (v === "yes" || v === "no") answers[c.key] = { passed: v === "yes", note: String(form.get(`note_${c.key}`) ?? "") || undefined };
  }
  try {
    await submitVisit(u.id, taskId, {
      answers,
      lat: Number(form.get("lat")),
      lng: Number(form.get("lng")),
      accuracyM: Number(form.get("accuracy") || 9999),
      notes: String(form.get("notes") ?? ""),
    });
  } catch (e) {
    return { error: errorKey(e) };
  }
  refresh();
  return { ok: true };
}

export async function decideAction(_p: VState, form: FormData): Promise<VState> {
  const u = await user(form);
  const taskId = String(form.get("taskId") ?? "");
  if (!UUID.test(taskId)) return { error: "generic" };
  const approve = form.get("decision") === "approve";
  try {
    await decideVerification(u.id, taskId, approve ? { approve: true } : { approve: false, reason: String(form.get("reason") ?? "") });
  } catch (e) {
    return { error: errorKey(e) };
  }
  refresh();
  return { ok: true };
}
