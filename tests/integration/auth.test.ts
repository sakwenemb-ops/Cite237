import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { otpCodes, users } from "@/server/db/schema";
import { MockMessagingProvider, setMessagingProvider } from "@/server/providers/messaging";
import { completeOnboarding, requestOtp, verifyOtp } from "@/server/services/auth";
import { deleteSession, userFromToken } from "@/server/services/sessions";
import { resetDb } from "./helpers";

const sms = new MockMessagingProvider();
const PHONE = "+237677123456";

beforeEach(async () => {
  await resetDb();
  sms.outbox.length = 0;
  setMessagingProvider(sms);
});

const codeFromSms = (to = PHONE) => sms.lastTo(to)!.text.match(/\b(\d{6})\b/)![1];
const wrongCode = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");

describe("request a code", () => {
  it("sends the code on WhatsApp first, with the authentication template and copy-code button", async () => {
    const r = await requestOtp({ phone: "6 77 12 34 56", ip: "1.1.1.1", locale: "fr" });
    expect(r).toEqual({ phone: PHONE, resendInSeconds: 60, channel: "whatsapp", smsAvailable: true });
    const m = sms.lastTo(PHONE)!;
    expect(m.channel).toBe("whatsapp");
    const code = codeFromSms();
    expect(m.template).toEqual({ name: "cite237_code", language: "fr", params: [code], otpCode: code });
    expect(m.text).toMatch(/^Cite237 : votre code de connexion est \d{6}/);
  });

  it("falls back to SMS when WhatsApp refuses the number, and sends by SMS on request", async () => {
    MockMessagingProvider.failWhatsAppFor(PHONE);
    try {
      const r = await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "en" });
      expect(r.channel).toBe("sms");
      expect(sms.lastTo(PHONE)).toMatchObject({ channel: "sms", text: expect.stringMatching(/^Cite237: your login code is \d{6}/) });
    } finally {
      MockMessagingProvider.failWhatsAppFor(PHONE, false);
    }
    const t1 = new Date(Date.now() + 61_000);
    const again = await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr", channel: "sms" }, db, t1);
    expect(again.channel).toBe("sms");
    // The SMS code is the one that works (older code invalidated).
    await expect(verifyOtp({ phone: PHONE, code: codeFromSms() }, db, t1)).resolves.toMatchObject({ isNewUser: true });
  });

  it("WhatsApp-only mode: no SMS fallback, and a clear error when WhatsApp fails", async () => {
    process.env.SMS_PROVIDER = "none";
    MockMessagingProvider.failWhatsAppFor(PHONE);
    try {
      const ok = await requestOtp({ phone: "699111222", ip: "1.1.1.1", locale: "fr" });
      expect(ok).toMatchObject({ channel: "whatsapp", smsAvailable: false });
      await expect(requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" })).rejects.toMatchObject({ message: "send_failed" });
      // Nothing was kept: the failed request didn't use a code or a rate-limit slot.
      expect(await db.select().from(otpCodes).where(eq(otpCodes.phone, PHONE))).toHaveLength(0);
    } finally {
      delete process.env.SMS_PROVIDER;
      MockMessagingProvider.failWhatsAppFor(PHONE, false);
    }
  });

  it("rejects non-Cameroonian or landline numbers before sending anything", async () => {
    await expect(requestOtp({ phone: "+33612345678", ip: "1.1.1.1", locale: "fr" })).rejects.toMatchObject({ code: "invalid_input" });
    await expect(requestOtp({ phone: "222234567", ip: "1.1.1.1", locale: "fr" })).rejects.toMatchObject({ code: "invalid_input" });
    expect(sms.outbox).toHaveLength(0);
  });

  it("enforces a 60 s cooldown between sends", async () => {
    const t0 = new Date();
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" }, db, t0);
    await expect(requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" }, db, new Date(t0.getTime() + 10_000))).rejects.toMatchObject({
      code: "rate_limited",
      details: { retryAfterSeconds: 50 },
    });
    await expect(requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" }, db, new Date(t0.getTime() + 61_000))).resolves.toBeTruthy();
  });

  it("caps at 5 SMS per number per hour", async () => {
    const t0 = new Date();
    for (let i = 0; i < 5; i++) await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" }, db, new Date(t0.getTime() + i * 61_000));
    await expect(requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" }, db, new Date(t0.getTime() + 6 * 61_000))).rejects.toMatchObject({
      code: "rate_limited",
      message: "phone_limit",
    });
  });

  it("caps at 20 SMS per IP per hour across different numbers (SMS-pumping protection)", async () => {
    for (let i = 0; i < 20; i++) await requestOtp({ phone: `6770000${String(i).padStart(2, "0")}`, ip: "9.9.9.9", locale: "fr" });
    await expect(requestOtp({ phone: "699999999", ip: "9.9.9.9", locale: "fr" })).rejects.toMatchObject({ message: "ip_limit" });
    await expect(requestOtp({ phone: "699999999", ip: "8.8.8.8", locale: "fr" })).resolves.toBeTruthy();
  });

  it("parallel taps send only one SMS", async () => {
    const results = await Promise.allSettled(Array.from({ length: 4 }, () => requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" })));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(sms.outbox).toHaveLength(1);
  });

  it("stores only a hash of the code", async () => {
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" });
    const [row] = await db.select().from(otpCodes).where(eq(otpCodes.phone, PHONE));
    expect(row.codeHash).not.toContain(codeFromSms());
    expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("verify a code", () => {
  it("first login creates the account, opens a session and asks for onboarding", async () => {
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" });
    const r = await verifyOtp({ phone: "677 12 34 56", code: codeFromSms() });
    expect(r).toMatchObject({ isNewUser: true, needsOnboarding: true });
    expect(await userFromToken(r.token)).toMatchObject({ phone: PHONE, role: "tenant", onboarded: false });
  });

  it("a code works only once", async () => {
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" });
    const code = codeFromSms();
    await verifyOtp({ phone: PHONE, code });
    await expect(verifyOtp({ phone: PHONE, code })).rejects.toMatchObject({ message: "expired_or_missing" });
  });

  it("expires after 10 minutes", async () => {
    const t0 = new Date();
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" }, db, t0);
    await expect(verifyOtp({ phone: PHONE, code: codeFromSms() }, db, new Date(t0.getTime() + 10 * 60_000 + 1))).rejects.toMatchObject({
      message: "expired_or_missing",
    });
  });

  it("locks the code after 5 wrong attempts, even if the right one comes next", async () => {
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" });
    const code = codeFromSms();
    for (let i = 4; i >= 1; i--) {
      await expect(verifyOtp({ phone: PHONE, code: wrongCode(code) })).rejects.toMatchObject({ message: "wrong_code", details: { attemptsLeft: i } });
    }
    await expect(verifyOtp({ phone: PHONE, code: wrongCode(code) })).rejects.toMatchObject({ message: "too_many_attempts" });
    await expect(verifyOtp({ phone: PHONE, code })).rejects.toMatchObject({ message: "expired_or_missing" });
  });

  it("parallel guesses can't exceed the attempt limit", async () => {
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" });
    const code = codeFromSms();
    await Promise.allSettled(Array.from({ length: 12 }, () => verifyOtp({ phone: PHONE, code: wrongCode(code) })));
    const [row] = await db.select().from(otpCodes).where(eq(otpCodes.phone, PHONE));
    expect(row.attempts).toBeLessThanOrEqual(5);
    await expect(verifyOtp({ phone: PHONE, code })).rejects.toBeTruthy();
  });

  it("requesting a new code invalidates the previous one", async () => {
    const t0 = new Date();
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" }, db, t0);
    const first = codeFromSms();
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" }, db, new Date(t0.getTime() + 61_000));
    const second = codeFromSms();
    if (first !== second) await expect(verifyOtp({ phone: PHONE, code: first }, db, new Date(t0.getTime() + 62_000))).rejects.toBeTruthy();
    await expect(verifyOtp({ phone: PHONE, code: second }, db, new Date(t0.getTime() + 62_000))).resolves.toBeTruthy();
  });

  it("a code for one number can't log into another", async () => {
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" });
    await expect(verifyOtp({ phone: "699000111", code: codeFromSms() })).rejects.toBeTruthy();
  });

  it("returning user logs into the same account", async () => {
    const t0 = new Date();
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" }, db, t0);
    const a = await verifyOtp({ phone: PHONE, code: codeFromSms() }, db, t0);
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" }, db, new Date(t0.getTime() + 61_000));
    const b = await verifyOtp({ phone: PHONE, code: codeFromSms() }, db, new Date(t0.getTime() + 62_000));
    expect(b.userId).toBe(a.userId);
    expect(b.isNewUser).toBe(false);
  });

  it("suspended accounts can't log in", async () => {
    await db.insert(users).values({ phone: PHONE, fullName: "X", status: "suspended" });
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" });
    await expect(verifyOtp({ phone: PHONE, code: codeFromSms() })).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("onboarding and logout", () => {
  async function newUser() {
    await requestOtp({ phone: PHONE, ip: "1.1.1.1", locale: "fr" });
    return verifyOtp({ phone: PHONE, code: codeFromSms() });
  }

  it("sets name and role once; the role can't be switched later through onboarding", async () => {
    const { userId, token } = await newUser();
    await completeOnboarding(userId, { fullName: "  Marie   Ngono ", role: "landlord" });
    expect(await userFromToken(token)).toMatchObject({ fullName: "Marie Ngono", role: "landlord", onboarded: true });
    const again = await completeOnboarding(userId, { fullName: "Marie N.", role: "agent" });
    expect(again.role).toBe("landlord");
  });

  it("staff roles can't be self-assigned", async () => {
    const { userId } = await newUser();
    await expect(completeOnboarding(userId, { fullName: "Hacker", role: "admin" as never })).rejects.toMatchObject({ message: "invalid_role" });
  });

  it("rejects empty or absurd names", async () => {
    const { userId } = await newUser();
    await expect(completeOnboarding(userId, { fullName: " ", role: "tenant" })).rejects.toMatchObject({ message: "invalid_name" });
    await expect(completeOnboarding(userId, { fullName: "x".repeat(81), role: "tenant" })).rejects.toMatchObject({ message: "invalid_name" });
  });

  it("logout deletes the session", async () => {
    const { token } = await newUser();
    await deleteSession(token);
    expect(await userFromToken(token)).toBeNull();
  });
});
