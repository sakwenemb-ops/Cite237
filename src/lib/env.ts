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
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

/** Validated environment. Throws at first use if a required variable is missing. */
export function env(): Env {
  if (!cached) cached = schema.parse(process.env);
  return cached;
}

/** For tests only. */
export function resetEnvCache(): void {
  cached = null;
}
