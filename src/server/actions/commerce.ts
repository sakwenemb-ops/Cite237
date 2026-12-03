"use server";

import { hasLocale } from "next-intl";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { getPathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { getSessionUser } from "@/server/dal/session";
import { safeNextPath } from "@/server/domain/otp";
import { AppError } from "@/server/errors";
import { unlockContact } from "@/server/services/contact";
import { startPurchase } from "@/server/services/payments";
import { reportError } from "@/server/observability";

function formLocale(form: FormData): "fr" | "en" {
  const l = String(form.get("locale") ?? "");
  return hasLocale(routing.locales, l) ? l : routing.defaultLocale;
}

const UUID = /^[0-9a-f-]{36}$/i;

export type UnlockState = { error?: "payment_required" | "rate_limited" | "not_found" | "generic" };

/** Uses an existing pass or credit to reveal a listing's contact. */
export async function unlockContactAction(_prev: UnlockState, form: FormData): Promise<UnlockState> {
  const locale = formLocale(form);
  const listingId = String(form.get("listingId") ?? "");
  const user = await getSessionUser();
  if (!user) redirect(getPathname({ href: "/connexion", locale }));
  if (!UUID.test(listingId)) return { error: "not_found" };
  try {
    await unlockContact(user.id, listingId);
  } catch (err) {
    if (err instanceof AppError && (err.code === "payment_required" || err.code === "rate_limited" || err.code === "not_found")) {
      return { error: err.code };
    }
    void reportError(err, { where: "unlock failed" });
    return { error: "generic" };
  }
  refresh(); // re-render the listing with the number visible
  return {};
}

export type CheckoutState = {
  error?: "invalid_input" | "forbidden" | "not_found" | "conflict" | "provider_unavailable" | "rate_limited" | "generic";
};

/**
 * Starts a Mobile Money payment, then sends the payer to the waiting screen.
 * The Idempotency-Key is generated once per checkout screen, so a double tap
 * or a resubmitted form never creates two payments.
 */
export async function startCheckoutAction(_prev: CheckoutState, form: FormData): Promise<CheckoutState> {
  const locale = formLocale(form);
  const user = await getSessionUser();
  if (!user) redirect(getPathname({ href: "/connexion", locale }));

  const listingId = String(form.get("listingId") ?? "");
  let reference: string;
  try {
    const payment = await startPurchase({
      userId: user.id,
      productCode: String(form.get("productCode") ?? ""),
      phone: String(form.get("phone") ?? ""),
      idempotencyKey: String(form.get("idempotencyKey") ?? ""),
      targetListingId: UUID.test(listingId) ? listingId : null,
    });
    reference = payment.reference;
  } catch (err) {
    if (err instanceof AppError) {
      const known = ["invalid_input", "forbidden", "not_found", "conflict", "provider_unavailable", "rate_limited"] as const;
      const code = known.find((k) => k === err.code);
      if (code) return { error: code };
    }
    void reportError(err, { where: "checkout failed" });
    return { error: "generic" };
  }

  const next = safeNextPath(String(form.get("next") ?? ""));
  redirect(
    getPathname({
      href: { pathname: "/paiement/[reference]", params: { reference }, query: next ? { next } : {} },
      locale,
    }),
  );
}
