/**
 * Launch checklist computed from the environment only (no network, no secrets printed).
 * `pnpm launch:check` prints it; anything "blocker" must be fixed before real users arrive.
 */
export type Check = { item: string; ok: boolean; level: "blocker" | "warning"; fix: string };
type Env = Record<string, string | undefined>;

const set = (v?: string) => Boolean(v && v.trim());

export function launchReadiness(e: Env): Check[] {
  const https = (e.APP_URL ?? "").startsWith("https://");
  const pay = e.PAYMENT_PROVIDER ?? "mock";
  const wa = e.WHATSAPP_PROVIDER ?? "mock";
  const whatsapp = (wa === "360dialog" && set(e.D360_API_KEY)) || (wa === "cloud" && set(e.WHATSAPP_TOKEN) && set(e.WHATSAPP_PHONE_NUMBER_ID));
  const realSms = !["mock", "none"].includes(e.SMS_PROVIDER ?? "mock");
  return [
    { item: "Site address uses https", ok: https, level: "blocker", fix: "Set APP_URL=https://<your domain>" },
    { item: "Login code secret is long and random", ok: (e.OTP_SECRET ?? "").length >= 32 && !(e.OTP_SECRET ?? "").startsWith("dev-only"), level: "blocker", fix: "OTP_SECRET: openssl rand -base64 48" },
    { item: "Cron secret is set", ok: (e.CRON_SECRET ?? "").length >= 16, level: "blocker", fix: "CRON_SECRET: openssl rand -base64 24, and use it in the two cron jobs" },
    { item: "Real payment provider (Notch Pay)", ok: pay === "notchpay", level: "blocker", fix: "PAYMENT_PROVIDER=notchpay" },
    { item: "Notch Pay keys and webhook hash", ok: pay !== "notchpay" ? false : set(e.NOTCHPAY_PUBLIC_KEY) && set(e.NOTCHPAY_PRIVATE_KEY) && set(e.NOTCHPAY_WEBHOOK_HASH), level: "blocker", fix: "Notch Pay Business suite → Settings → API keys" },
    { item: "Notch Pay is in live mode", ok: set(e.NOTCHPAY_PUBLIC_KEY) && !/test|sb_|sandbox/i.test(e.NOTCHPAY_PUBLIC_KEY ?? ""), level: "warning", fix: "Test keys are fine for the test phase; switch to live keys for launch" },
    { item: "WhatsApp messages go out for real", ok: whatsapp, level: "warning", fix: "WHATSAPP_PROVIDER=360dialog + D360_API_KEY (or cloud + token + phone number id), templates approved first" },
    { item: "Login codes reach people (WhatsApp or SMS)", ok: whatsapp || realSms, level: "blocker", fix: "Connect WhatsApp (360dialog) or an SMS provider; today codes only appear in the server log" },
    { item: "SMS backup for people without WhatsApp", ok: realSms, level: "warning", fix: "An SMS provider for the \"Recevoir par SMS\" button (SMS_PROVIDER=none hides it)" },
    { item: "Error alerts reach a person", ok: set(e.ERROR_ALERT_WEBHOOK_URL), level: "warning", fix: "ERROR_ALERT_WEBHOOK_URL = a Slack / Discord / Google Chat webhook" },
    { item: "Legal pages name the company", ok: set(e.LEGAL_ENTITY) && set(e.LEGAL_EMAIL), level: "blocker", fix: "LEGAL_ENTITY (name + RCCM) and LEGAL_EMAIL" },
  ];
}
