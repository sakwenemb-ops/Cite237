"use server";

import { hasLocale } from "next-intl";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getPathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { getSessionUser } from "@/server/dal/session";
import { safeNextPath } from "@/server/domain/otp";
import { reportError } from "@/server/observability";
import { toggleFavorite } from "@/server/services/favorites";

const UUID = /^[0-9a-f-]{36}$/i;

/** Heart button. Logged-out visitors are sent to login and come back to the listing. */
export async function toggleFavoriteAction(form: FormData): Promise<void> {
  const raw = String(form.get("locale") ?? "");
  const locale = hasLocale(routing.locales, raw) ? raw : routing.defaultLocale;
  const listingId = String(form.get("listingId") ?? "");
  const back = safeNextPath(String(form.get("returnTo") ?? ""));
  const user = await getSessionUser();
  if (!user) {
    redirect(getPathname({ href: { pathname: "/connexion", query: back ? { next: back } : {} }, locale }));
  }
  if (!UUID.test(listingId)) return;
  try {
    await toggleFavorite(user.id, listingId);
  } catch (err) {
    void reportError(err, { where: "toggle favorite" });
  }
  refresh();
}
