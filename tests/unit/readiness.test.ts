import { describe, expect, it } from "vitest";
import { launchReadiness } from "@/server/domain/readiness";

const blockers = (e: Record<string, string>) => launchReadiness(e).filter((c) => !c.ok && c.level === "blocker").map((c) => c.item);

describe("launch readiness", () => {
  it("a local dev setup is not ready", () => {
    expect(blockers({ APP_URL: "http://localhost:3000", PAYMENT_PROVIDER: "mock" }).length).toBeGreaterThanOrEqual(5);
  });
  it("a fully configured production setup with WhatsApp is ready, SMS backup being only a warning", () => {
    const e = {
      APP_URL: "https://cite237.cm", OTP_SECRET: "x".repeat(48), CRON_SECRET: "y".repeat(24), PAYMENT_PROVIDER: "notchpay",
      NOTCHPAY_PUBLIC_KEY: "pk.live", NOTCHPAY_PRIVATE_KEY: "sk.live", NOTCHPAY_WEBHOOK_HASH: "h", LEGAL_ENTITY: "Cite237 SARL, RC/YAO/2026/B/1", LEGAL_EMAIL: "contact@cite237.cm",
    };
    expect(blockers(e)).toEqual(["Login codes reach people (WhatsApp or SMS)"]);
    expect(blockers({ ...e, WHATSAPP_PROVIDER: "360dialog", D360_API_KEY: "k" })).toEqual([]);
  });
  it("the dev default login secret never passes", () => {
    expect(blockers({ OTP_SECRET: "dev-only-otp-secret-change-me-and-make-it-long-enough" })).toContain("Login code secret is long and random");
  });
});
