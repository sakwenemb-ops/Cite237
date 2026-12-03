"use server";

import { hasLocale } from "next-intl";
import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getPathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { getSessionUser } from "@/server/dal/session";
import { AppError } from "@/server/errors";
import { deleteListingPhoto, makeCover } from "@/server/services/media";
import {
  becomePublisher,
  changeListingStatus,
  createDraftListing,
  publishFromDashboard,
  updateListingDetails,
  type StatusAction,
} from "@/server/services/publishing";
import { reportError } from "@/server/observability";
import { parseListingDetails } from "@/server/domain/listing-details";

function formLocale(form: FormData): "fr" | "en" {
  const l = String(form.get("locale") ?? "");
  return hasLocale(routing.locales, l) ? l : routing.defaultLocale;
}

const UUID = /^[0-9a-f-]{36}$/i;
const KNOWN = new Set([
  "invalid_title", "invalid_description", "invalid_rent", "invalid_type", "invalid_bedrooms", "invalid_neighbourhood",
  "contact_details_in_listing", "photo_required", "listing_limit_reached", "invalid_transition", "invalid_terms",
]);

function errorKey(err: unknown): string {
  if (err instanceof AppError) {
    if (KNOWN.has(err.code)) return err.code;
    if (KNOWN.has(err.message)) return err.message;
  }
  void reportError(err, { where: "publisher action failed" });
  return "generic";
}

async function requireLogin(locale: "fr" | "en") {
  const user = await getSessionUser();
  if (!user) redirect(getPathname({ href: "/connexion", locale }));
  return user;
}

export type FormState = { error?: string; ok?: boolean; values?: Record<string, string> };

const values = (form: FormData) => Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;
const details = (form: FormData) => parseListingDetails((k) => {
  const v = form.get(k);
  return typeof v === "string" ? v : undefined;
});
const int = (v: FormDataEntryValue | null) => Number.parseInt(String(v ?? "").replace(/[\s.]/g, ""), 10);

export async function createDraftAction(_prev: FormState, form: FormData): Promise<FormState> {
  const locale = formLocale(form);
  const user = await requireLogin(locale);
  let id: string;
  try {
    const l = await createDraftListing(user.id, {
      propertyType: String(form.get("propertyType") ?? ""),
      bedrooms: int(form.get("bedrooms")) || 0,
      neighbourhoodSlug: String(form.get("neighbourhood") ?? ""),
      landmark: String(form.get("landmark") ?? ""),
      title: String(form.get("title") ?? ""),
      description: String(form.get("description") ?? ""),
      rentMonthly: int(form.get("rent")),
      whatsapp: form.get("whatsapp") === "on",
      details: details(form),
    });
    id = l.id;
  } catch (err) {
    return { error: errorKey(err), values: values(form) };
  }
  redirect(getPathname({ href: { pathname: "/mes-annonces/[id]", params: { id } }, locale }));
}

export async function updateDetailsAction(_prev: FormState, form: FormData): Promise<FormState> {
  const locale = formLocale(form);
  const user = await requireLogin(locale);
  const id = String(form.get("listingId") ?? "");
  if (!UUID.test(id)) return { error: "generic" };
  try {
    await updateListingDetails(user.id, id, {
      title: String(form.get("title") ?? ""),
      description: String(form.get("description") ?? ""),
      rentMonthly: int(form.get("rent")),
      whatsapp: form.get("whatsapp") === "on",
      details: details(form),
    });
  } catch (err) {
    return { error: errorKey(err), values: values(form) };
  }
  refresh();
  return { ok: true };
}

export async function publishAction(_prev: FormState, form: FormData): Promise<FormState> {
  const locale = formLocale(form);
  const user = await requireLogin(locale);
  const id = String(form.get("listingId") ?? "");
  if (!UUID.test(id)) return { error: "generic" };
  try {
    await publishFromDashboard(user.id, id);
  } catch (err) {
    return { error: errorKey(err) };
  }
  revalidatePath("/[locale]", "layout"); // home and search show the new listing
  return { ok: true };
}

export async function statusAction(_prev: FormState, form: FormData): Promise<FormState> {
  const locale = formLocale(form);
  const user = await requireLogin(locale);
  const id = String(form.get("listingId") ?? "");
  const action = String(form.get("action") ?? "") as StatusAction;
  if (!UUID.test(id) || !["pause", "resume", "rented", "archive"].includes(action)) return { error: "generic" };
  try {
    await changeListingStatus(user.id, id, action);
  } catch (err) {
    return { error: errorKey(err) };
  }
  revalidatePath("/[locale]", "layout");
  if (action === "archive") redirect(getPathname({ href: "/mes-annonces", locale }));
  return { ok: true };
}

export async function photoAction(form: FormData): Promise<void> {
  const locale = formLocale(form);
  const user = await requireLogin(locale);
  const mediaId = String(form.get("mediaId") ?? "");
  if (!UUID.test(mediaId)) return;
  try {
    if (form.get("op") === "delete") await deleteListingPhoto(user.id, mediaId);
    if (form.get("op") === "cover") await makeCover(user.id, mediaId);
  } catch (err) {
    void reportError(err, { where: "photo action failed" });
  }
  refresh();
}

export async function becomePublisherAction(form: FormData): Promise<void> {
  const locale = formLocale(form);
  const user = await requireLogin(locale);
  const role = form.get("role") === "agent" ? "agent" : "landlord";
  await becomePublisher(user.id, role);
  revalidatePath("/[locale]", "layout");
  redirect(getPathname({ href: "/mes-annonces/nouvelle", locale }));
}
