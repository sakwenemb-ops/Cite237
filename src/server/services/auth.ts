import { and, count, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db, type Db } from "@/server/db";
import { auditLog, otpCodes, users } from "@/server/db/schema";
import { decideSend, generateCode, hashCode, hashIp, isWellFormedCode, OTP_POLICY } from "@/server/domain/otp";
import { AppError } from "@/server/errors";
import { getMessagingProvider, smsAvailable } from "@/server/providers/messaging";
import { reportError } from "@/server/observability";
import { safeEqual } from "@/server/providers/payments/crypto";
import { env } from "@/lib/env";
import { normalizeCameroonMobile } from "@/lib/phone";
import { createSession } from "./sessions";

const SMS_TEXT = {
  fr: (code: string) => `Cite237 : votre code de connexion est ${code}. Il expire dans ${OTP_POLICY.ttlMinutes} min. Ne le partagez avec personne.`,
  en: (code: string) => `Cite237: your login code is ${code}. It expires in ${OTP_POLICY.ttlMinutes} min. Never share it.`,
};

/** WhatsApp "Authentication" template (body text is written by Meta; see docs/WHATSAPP_TEMPLATES.md). */
export const LOGIN_CODE_TEMPLATE = "cite237_code";

export type OtpChannel = "whatsapp" | "sms";
export type RequestOtpResult = { phone: string; resendInSeconds: number; channel: OtpChannel; smsAvailable: boolean };

/**
 * Sends a login code. Same response whether or not the number has an account
 * (no account enumeration). Limited per phone and per IP.
 */
export async function requestOtp(
  input: { phone: string; ip: string; locale: "fr" | "en"; channel?: OtpChannel },
  database: Db = db,
  now = new Date(),
): Promise<RequestOtpResult> {
  const phone = normalizeCameroonMobile(input.phone);
  if (!phone) throw new AppError("invalid_input", "invalid_phone");
  const secret = env().OTP_SECRET;
  const ipHash = hashIp(secret, input.ip || "unknown");
  const hourAgo = new Date(now.getTime() - 3_600_000);

  return database.transaction(async (tx) => {
    // Serialise requests for the same phone so parallel taps can't bypass the limits.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"otp:" + phone}))`);

    const [phoneStats] = await tx
      .select({ n: count(), oldest: sql<Date | null>`min(${otpCodes.createdAt})`, last: sql<Date | null>`max(${otpCodes.createdAt})` })
      .from(otpCodes)
      .where(and(eq(otpCodes.phone, phone), gt(otpCodes.createdAt, hourAgo)));
    const [{ n: ipCount }] = await tx
      .select({ n: count() })
      .from(otpCodes)
      .where(and(eq(otpCodes.ipHash, ipHash), gt(otpCodes.createdAt, hourAgo)));

    const decision = decideSend({
      now,
      lastSentAt: phoneStats.last ? new Date(phoneStats.last) : null,
      sendsForPhoneLastHour: phoneStats.n,
      sendsForIpLastHour: ipCount,
      oldestPhoneSendInWindow: phoneStats.oldest ? new Date(phoneStats.oldest) : null,
    });
    if (!decision.allowed) {
      throw new AppError("rate_limited", decision.reason, { retryAfterSeconds: decision.retryAfterSeconds });
    }

    // Only the newest code is valid.
    await tx
      .update(otpCodes)
      .set({ invalidatedAt: now })
      .where(and(eq(otpCodes.phone, phone), isNull(otpCodes.consumedAt), isNull(otpCodes.invalidatedAt)));

    const code = generateCode();
    await tx.insert(otpCodes).values({
      phone,
      codeHash: hashCode(secret, phone, code),
      ipHash,
      expiresAt: new Date(now.getTime() + OTP_POLICY.ttlMinutes * 60_000),
      createdAt: now,
    });

    // Send inside the transaction: if every channel fails, the code (and the rate-limit slot) is rolled back.
    const channel = await sendLoginCode(phone, code, input.locale, input.channel ?? "whatsapp");
    return { phone, resendInSeconds: OTP_POLICY.resendCooldownSeconds, channel, smsAvailable: smsAvailable() };
  });
}

/**
 * WhatsApp first (about 3 FCFA a code), SMS when WhatsApp refuses the message or when the person asks for SMS.
 * Note: WhatsApp accepts messages to numbers without WhatsApp and reports the failure later, so the
 * "Recevoir par SMS" button on the code screen is the main fallback; this only covers immediate refusals.
 */
async function sendLoginCode(phone: string, code: string, locale: "fr" | "en", preferred: OtpChannel): Promise<OtpChannel> {
  const text = SMS_TEXT[locale](code);
  const sms = smsAvailable();
  if (preferred === "whatsapp" || !sms) {
    try {
      await getMessagingProvider("whatsapp").send({
        to: phone,
        channel: "whatsapp",
        text,
        template: { name: LOGIN_CODE_TEMPLATE, language: locale, params: [code], otpCode: code },
      });
      return "whatsapp";
    } catch (err) {
      if (!sms) {
        void reportError(err, { where: "login code (whatsapp)" });
        throw new AppError("provider_unavailable", "send_failed");
      }
      // Fall through to SMS.
    }
  }
  try {
    await getMessagingProvider("sms").send({ to: phone, channel: "sms", text });
    return "sms";
  } catch (err) {
    void reportError(err, { where: "login code (sms)" });
    throw new AppError("provider_unavailable", "send_failed");
  }
}

export type VerifyOtpResult = { userId: string; token: string; expiresAt: Date; needsOnboarding: boolean; isNewUser: boolean };

/**
 * Checks a code. On success: consumes it, creates the account on first login,
 * and opens a session. Wrong codes count towards a 5-attempt limit.
 */
export async function verifyOtp(input: { phone: string; code: string }, database: Db = db, now = new Date()): Promise<VerifyOtpResult> {
  const phone = normalizeCameroonMobile(input.phone);
  const code = input.code.replace(/\s/g, "");
  if (!phone || !isWellFormedCode(code)) throw new AppError("invalid_input", "invalid_code");
  const secret = env().OTP_SECRET;

  const outcome = await database.transaction(async (tx) => {
    const [otp] = await tx
      .select()
      .from(otpCodes)
      .where(
        and(
          eq(otpCodes.phone, phone),
          isNull(otpCodes.consumedAt),
          isNull(otpCodes.invalidatedAt),
          gt(otpCodes.expiresAt, now),
        ),
      )
      .orderBy(desc(otpCodes.createdAt))
      .limit(1)
      .for("update");

    if (!otp) return { ok: false as const, reason: "expired_or_missing" };
    if (otp.attempts >= OTP_POLICY.maxAttempts) return { ok: false as const, reason: "too_many_attempts" };

    if (!safeEqual(otp.codeHash, hashCode(secret, phone, code))) {
      const attempts = otp.attempts + 1;
      await tx
        .update(otpCodes)
        .set({ attempts, invalidatedAt: attempts >= OTP_POLICY.maxAttempts ? now : null })
        .where(eq(otpCodes.id, otp.id));
      return {
        ok: false as const,
        reason: attempts >= OTP_POLICY.maxAttempts ? "too_many_attempts" : "wrong_code",
        attemptsLeft: OTP_POLICY.maxAttempts - attempts,
      };
    }

    await tx.update(otpCodes).set({ consumedAt: now }).where(eq(otpCodes.id, otp.id));

    const inserted = await tx
      .insert(users)
      .values({ phone, phoneVerifiedAt: now, role: "tenant", lastLoginAt: now })
      .onConflictDoNothing({ target: users.phone })
      .returning({ id: users.id });
    const isNewUser = inserted.length > 0;

    const [user] = await tx
      .update(users)
      .set({ lastLoginAt: now, phoneVerifiedAt: sql`coalesce(${users.phoneVerifiedAt}, ${now})` })
      .where(eq(users.phone, phone))
      .returning();
    if (user.status !== "active") return { ok: false as const, reason: "suspended" };

    await tx.insert(auditLog).values({
      actorId: user.id,
      entityType: "user",
      entityId: user.id,
      action: isNewUser ? "signup_otp" : "login_otp",
      metadata: {},
    });
    return { ok: true as const, user, isNewUser };
  });

  if (!outcome.ok) {
    // Failed attempts are committed above (the transaction returned normally), then reported.
    if (outcome.reason === "suspended") throw new AppError("forbidden", "suspended");
    throw new AppError("invalid_input", outcome.reason, "attemptsLeft" in outcome ? { attemptsLeft: outcome.attemptsLeft } : undefined);
  }

  const session = await createSession(outcome.user.id, database);
  return {
    userId: outcome.user.id,
    token: session.token,
    expiresAt: session.expiresAt,
    needsOnboarding: outcome.user.onboardedAt === null,
    isNewUser: outcome.isNewUser,
  };
}

export const ONBOARDING_ROLES = ["tenant", "landlord", "agent"] as const;
export type OnboardingRole = (typeof ONBOARDING_ROLES)[number];

/** First-time setup: name + what the person wants to do on Cite237. */
export async function completeOnboarding(
  userId: string,
  input: { fullName: string; role: OnboardingRole },
  database: Db = db,
  now = new Date(),
) {
  const fullName = input.fullName.normalize("NFC").replace(/\s+/g, " ").trim();
  if (fullName.length < 2 || fullName.length > 80) throw new AppError("invalid_input", "invalid_name");
  if (!ONBOARDING_ROLES.includes(input.role)) throw new AppError("invalid_input", "invalid_role");

  const [current] = await database.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!current) throw new AppError("not_found", "user_not_found");
  // Staff roles are never self-assignable; and a role can't be changed here once chosen.
  const role = current.onboardedAt ? current.role : input.role;

  const [user] = await database
    .update(users)
    .set({ fullName, role, onboardedAt: current.onboardedAt ?? now })
    .where(eq(users.id, userId))
    .returning();
  return user;
}
