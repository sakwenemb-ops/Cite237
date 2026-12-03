"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { hasLocale } from "next-intl";
import { routing } from "@/i18n/routing";
import { getPathname } from "@/i18n/navigation";
import { clearSessionCookie, getSessionUser, readSessionToken, setSessionCookie } from "@/server/dal/session";
import { safeNextPath } from "@/server/domain/otp";
import { AppError } from "@/server/errors";
import { completeOnboarding, ONBOARDING_ROLES, requestOtp, verifyOtp, type OnboardingRole } from "@/server/services/auth";
import { deleteSession } from "@/server/services/sessions";
import { deleteAccount } from "@/server/services/account";
import { reportError } from "@/server/observability";

/**
 * Who is signed in changed: drop every page the browser has cached
 * (e.g. a checkout page cached as "please log in" before login).
 */
function signedInStateChanged() {
  revalidatePath("/[locale]", "layout");
}

export type AuthError = { key: string; values?: Record<string, number> };

export type LoginState = {
  step: "phone" | "code" | "done";
  /** Set when logged in: the client does a full page load there (fresh, signed-in pages everywhere). */
  redirectTo?: string;
  phone?: string;
  /** Epoch ms when "Resend" becomes available. */
  resendAt?: number;
  /** Where the last code went, and whether "send it by SMS instead" can be offered. */
  channel?: "whatsapp" | "sms";
  smsAvailable?: boolean;
  error?: AuthError;
};

/**
 * Server Actions can't read root params, so each form posts its locale.
 * Anything unexpected falls back to French.
 */
function formLocale(form: FormData): "fr" | "en" {
  const l = String(form.get("locale") ?? "");
  return hasLocale(routing.locales, l) ? l : routing.defaultLocale;
}

async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

function toAuthError(err: unknown): AuthError {
  if (err instanceof AppError) {
    const retry = Number(err.details?.retryAfterSeconds ?? 0);
    switch (err.message) {
      case "cooldown":
        return { key: "cooldown", values: { seconds: retry } };
      case "phone_limit":
        return { key: "phone_limit", values: { minutes: Math.ceil(retry / 60) } };
      case "wrong_code":
        return { key: "wrong_code", values: { attemptsLeft: Number(err.details?.attemptsLeft ?? 0) } };
      case "invalid_phone":
      case "invalid_code":
      case "too_many_attempts":
      case "expired_or_missing":
      case "ip_limit":
      case "sms_failed":
      case "send_failed":
      case "suspended":
        return { key: err.message };
    }
  }
  void reportError(err, { where: "auth error" });
  return { key: "generic" };
}

/** One action, four intents: send a code, resend it (same channel or "sms"), verify it. */
export async function loginAction(prev: LoginState, form: FormData): Promise<LoginState> {
  const intent = String(form.get("intent") ?? "send");
  const locale = formLocale(form);

  if (intent === "send" || intent === "resend" || intent === "sms") {
    const phone = String(form.get("phone") ?? prev.phone ?? "");
    const channel = intent === "sms" ? "sms" : intent === "resend" ? (prev.channel ?? "whatsapp") : "whatsapp";
    try {
      const r = await requestOtp({ phone, ip: await clientIp(), locale, channel });
      return { step: "code", phone: r.phone, resendAt: Date.now() + r.resendInSeconds * 1000, channel: r.channel, smsAvailable: r.smsAvailable };
    } catch (err) {
      const error = toAuthError(err);
      if (intent !== "send") return { ...prev, error };
      // A cooldown on first send means a code was already sent: go to the code step.
      if (error.key === "cooldown" && prev.phone) return { ...prev, step: "code", error };
      return { step: "phone", phone, error };
    }
  }

  if (intent === "change") return { step: "phone" };

  // verify
  const phone = prev.phone ?? String(form.get("phone") ?? "");
  const code = String(form.get("code") ?? "");
  let destination: string;
  try {
    const r = await verifyOtp({ phone, code });
    await setSessionCookie(r.token, r.expiresAt);
    const next = safeNextPath(String(form.get("next") ?? ""));
    destination = r.needsOnboarding
      ? getPathname({ href: { pathname: "/bienvenue", query: next ? { next } : {} }, locale })
      : (next ?? getPathname({ href: "/compte", locale }));
  } catch (err) {
    return { ...prev, step: "code", phone, error: toAuthError(err) };
  }
  signedInStateChanged();
  return { step: "done", redirectTo: destination };
}

export type OnboardingState = { error?: AuthError; fullName?: string; role?: string; redirectTo?: string };

export async function onboardingAction(_prev: OnboardingState, form: FormData): Promise<OnboardingState> {
  const locale = formLocale(form);
  const user = await getSessionUser();
  if (!user) redirect(getPathname({ href: "/connexion", locale }));

  const fullName = String(form.get("fullName") ?? "");
  const role = String(form.get("role") ?? "");
  if (!ONBOARDING_ROLES.includes(role as OnboardingRole)) return { fullName, role, error: { key: "invalid_role" } };
  try {
    await completeOnboarding(user.id, { fullName, role: role as OnboardingRole });
  } catch (err) {
    if (err instanceof AppError && err.message === "invalid_name") return { fullName, role, error: { key: "invalid_name" } };
    return { fullName, role, error: { key: "generic" } };
  }
  const next = safeNextPath(String(form.get("next") ?? ""));
  // No revalidation here: it would re-render /bienvenue, whose gate sends onboarded users to /compte
  // before the client can follow redirectTo. The client does a full page load instead.
  return { redirectTo: next ?? getPathname({ href: role === "tenant" ? "/" : "/tarifs", locale }) };
}

export async function logoutAction(form: FormData): Promise<void> {
  const locale = formLocale(form);
  await deleteSession(await readSessionToken());
  await clearSessionCookie();
  signedInStateChanged();
  redirect(getPathname({ href: "/", locale }));
}

export type DeleteState = { error?: "confirm_word" | "staff_account" | "generic" };

/** Right to erasure: the person deletes their own account, then lands on the home page logged out. */
export async function deleteAccountAction(_prev: DeleteState, form: FormData): Promise<DeleteState> {
  const locale = formLocale(form);
  const user = await getSessionUser();
  if (!user) redirect(getPathname({ href: "/connexion", locale }));
  try {
    await deleteAccount(user.id, String(form.get("confirm") ?? ""));
  } catch (err) {
    if (err instanceof AppError && (err.message === "confirm_word" || err.message === "staff_account")) return { error: err.message };
    void reportError(err, { where: "delete account" });
    return { error: "generic" };
  }
  await clearSessionCookie();
  signedInStateChanged();
  redirect(getPathname({ href: { pathname: "/", query: { compte: "supprime" } }, locale }));
}
