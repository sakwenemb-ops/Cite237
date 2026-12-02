import { describe, expect, it } from "vitest";
import { decideSend, generateCode, hashCode, isWellFormedCode, OTP_POLICY, safeNextPath } from "@/server/domain/otp";

const now = new Date("2026-12-02T12:00:00Z");
const base = { now, lastSentAt: null, sendsForPhoneLastHour: 0, sendsForIpLastHour: 0, oldestPhoneSendInWindow: null };

describe("codes", () => {
  it("are always 6 digits, including leading zeros", () => {
    for (let i = 0; i < 500; i++) expect(generateCode()).toMatch(/^\d{6}$/);
  });
  it("hash is bound to the phone number", () => {
    expect(hashCode("s", "+237677000001", "123456")).not.toBe(hashCode("s", "+237677000002", "123456"));
  });
  it("well-formed check", () => {
    expect(isWellFormedCode("012345")).toBe(true);
    expect(isWellFormedCode("12345")).toBe(false);
    expect(isWellFormedCode("12a456")).toBe(false);
  });
});

describe("send limits", () => {
  it("allows a first send", () => expect(decideSend(base).allowed).toBe(true));
  it("enforces the resend cooldown", () => {
    const d = decideSend({ ...base, lastSentAt: new Date(now.getTime() - 20_000), sendsForPhoneLastHour: 1 });
    expect(d).toEqual({ allowed: false, reason: "cooldown", retryAfterSeconds: 40 });
  });
  it("caps sends per phone per hour", () => {
    const d = decideSend({ ...base, lastSentAt: new Date(now.getTime() - 120_000), sendsForPhoneLastHour: OTP_POLICY.maxSendsPerPhonePerHour, oldestPhoneSendInWindow: new Date(now.getTime() - 1_800_000) });
    expect(d).toMatchObject({ allowed: false, reason: "phone_limit", retryAfterSeconds: 1800 });
  });
  it("caps sends per IP per hour", () => {
    expect(decideSend({ ...base, sendsForIpLastHour: OTP_POLICY.maxSendsPerIpPerHour })).toMatchObject({ allowed: false, reason: "ip_limit" });
  });
});

describe("safeNextPath (no open redirects)", () => {
  it.each(["/compte", "/en/account", "/?quartier=bastos"])("allows %s", (p) => expect(safeNextPath(p)).toBe(p));
  it.each(["https://evil.com", "//evil.com", "/\\evil.com", "javascript:alert(1)", "evil.com", "", null, undefined])("rejects %s", (p) =>
    expect(safeNextPath(p as string)).toBeNull());
});
