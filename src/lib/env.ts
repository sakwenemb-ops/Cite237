import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  APP_URL: z.string().default("http://localhost:3000"),
  PAYMENT_PROVIDER: z.enum(["mock", "campay", "notchpay", "fapshi"]).default("mock"),
  CRON_SECRET: z.string().min(16).optional(),

  CAMPAY_BASE_URL: z.string().default("https://demo.campay.net/api"),
  CAMPAY_USERNAME: z.string().optional(),
  CAMPAY_PASSWORD: z.string().optional(),
  CAMPAY_WEBHOOK_KEY: z.string().optional(),

  NOTCHPAY_BASE_URL: z.string().default("https://api.notchpay.co"),
  NOTCHPAY_PUBLIC_KEY: z.string().optional(),
  NOTCHPAY_PRIVATE_KEY: z.string().optional(),
  NOTCHPAY_WEBHOOK_HASH: z.string().optional(),

  FAPSHI_BASE_URL: z.string().default("https://sandbox.fapshi.com"),
  FAPSHI_API_USER: z.string().optional(),
  FAPSHI_API_KEY: z.string().optional(),
  FAPSHI_WEBHOOK_TOKEN: z.string().optional(),

  MOCK_WEBHOOK_SECRET: z.string().default("mock-webhook-secret"),

  /** HMAC key for login codes and IP hashes. Required (≥32 chars) in production. */
  OTP_SECRET: z.string().min(16).default("dev-only-otp-secret-change-me"),
  SMS_PROVIDER: z.enum(["mock", "none"]).default("mock"),
  /** Optional Slack / Discord / Google Chat incoming webhook for error alerts. */
  ERROR_ALERT_WEBHOOK_URL: z.string().url().optional(),
  APP_ENV: z.string().optional(),
  WHATSAPP_PROVIDER: z.enum(["mock", "cloud", "360dialog"]).default("mock"),
  /** 360dialog API key for the WhatsApp number (WHATSAPP_PROVIDER=360dialog). */
  D360_API_KEY: z.string().optional(),
  D360_BASE_URL: z.string().optional(),
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_API_VERSION: z.string().default("v26.0"),
  /** Company name + RCCM and contact e-mail printed in the Terms and Privacy pages. */
  LEGAL_ENTITY: z.string().optional(),
  LEGAL_EMAIL: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

/** Validated environment. Throws at first use if a required variable is missing. */
export function env(): Env {
  if (!cached) {
    const parsed = schema.parse(process.env);
    if (parsed.NODE_ENV === "production" && (!process.env.OTP_SECRET || parsed.OTP_SECRET.length < 32)) {
      throw new Error("OTP_SECRET must be set (≥32 characters) in production");
    }
    cached = parsed;
  }
  return cached;
}

/** For tests only. */
export function resetEnvCache(): void {
  cached = null;
}
