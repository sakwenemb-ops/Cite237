import { createHmac, randomInt } from "node:crypto";

/**
 * Login-by-SMS policy. Tuned against two threats:
 *  - brute force of a code (6 digits, 5 tries, 10 minutes), and
 *  - SMS pumping / cost abuse (per-phone and per-IP send limits, Cameroon mobiles only).
 */
export const OTP_POLICY = {
  codeLength: 6,
  ttlMinutes: 10,
  maxAttempts: 5,
  resendCooldownSeconds: 60,
  maxSendsPerPhonePerHour: 5,
  maxSendsPerIpPerHour: 20,
} as const;

export function generateCode(): string {
  return String(randomInt(0, 10 ** OTP_POLICY.codeLength)).padStart(OTP_POLICY.codeLength, "0");
}

/** Code hash is bound to the phone, so a hash can't be replayed for another number. */
export function hashCode(secret: string, phone: string, code: string): string {
  return createHmac("sha256", secret).update(`${phone}:${code}`).digest("hex");
}

export function hashIp(secret: string, ip: string): string {
  return createHmac("sha256", secret).update(`ip:${ip}`).digest("hex").slice(0, 32);
}

export function isWellFormedCode(code: string): boolean {
  return new RegExp(`^\\d{${OTP_POLICY.codeLength}}$`).test(code);
}

export type SendDecision = { allowed: true } | { allowed: false; reason: "cooldown" | "phone_limit" | "ip_limit"; retryAfterSeconds: number };

export function decideSend(args: {
  now: Date;
  lastSentAt: Date | null;
  sendsForPhoneLastHour: number;
  sendsForIpLastHour: number;
  oldestPhoneSendInWindow: Date | null;
}): SendDecision {
  const { now } = args;
  if (args.lastSentAt) {
    const elapsed = (now.getTime() - args.lastSentAt.getTime()) / 1000;
    if (elapsed < OTP_POLICY.resendCooldownSeconds) {
      return { allowed: false, reason: "cooldown", retryAfterSeconds: Math.ceil(OTP_POLICY.resendCooldownSeconds - elapsed) };
    }
  }
  if (args.sendsForPhoneLastHour >= OTP_POLICY.maxSendsPerPhonePerHour) {
    const resetAt = (args.oldestPhoneSendInWindow?.getTime() ?? now.getTime()) + 3_600_000;
    return { allowed: false, reason: "phone_limit", retryAfterSeconds: Math.max(60, Math.ceil((resetAt - now.getTime()) / 1000)) };
  }
  if (args.sendsForIpLastHour >= OTP_POLICY.maxSendsPerIpPerHour) {
    return { allowed: false, reason: "ip_limit", retryAfterSeconds: 3600 };
  }
  return { allowed: true };
}

/** Only local paths may be used as a post-login destination (prevents open redirects). */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next) return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.includes("://")) return null;
  if (next.length > 200) return null;
  return next;
}
