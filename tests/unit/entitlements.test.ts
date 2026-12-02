import { describe, expect, it } from "vitest";
import {
  canPublishAnother,
  isVerifiedAgent,
  maxActiveListings,
  resolveContactAccess,
  stackPeriod,
} from "@/server/domain/entitlements";
import { amountMatches, nextPaymentStatus } from "@/server/domain/payment-status";
import { normalizeCameroonMobile, detectNetwork } from "@/lib/phone";
import { LAUNCH_CATALOG } from "@/server/domain/catalog";

const now = new Date("2026-12-02T10:00:00Z");
const day = 86_400_000;

describe("stackPeriod", () => {
  it("starts now when nothing is active", () => {
    const p = stackPeriod(now, null, 7);
    expect(p.startsAt).toEqual(now);
    expect(p.endsAt.getTime() - now.getTime()).toBe(7 * day);
  });
  it("extends from the current end when still active", () => {
    const end = new Date(now.getTime() + 3 * day);
    expect(stackPeriod(now, end, 7).endsAt.getTime()).toBe(end.getTime() + 7 * day);
  });
  it("ignores an expired end", () => {
    expect(stackPeriod(now, new Date(now.getTime() - day), 7).startsAt).toEqual(now);
  });
  it("rejects bad durations", () => {
    expect(() => stackPeriod(now, null, 0)).toThrow();
  });
});

describe("listing quotas", () => {
  it("free tier = 2", () => {
    expect(maxActiveListings(null, 2)).toBe(2);
    expect(canPublishAnother(1, 2)).toBe(true);
    expect(canPublishAnother(2, 2)).toBe(false);
  });
  it("plans override; null means unlimited", () => {
    expect(maxActiveListings({ maxActiveListings: 10 }, 2)).toBe(10);
    expect(maxActiveListings({ maxActiveListings: null }, 2)).toBeNull();
    expect(canPublishAnother(500, null)).toBe(true);
  });
});

describe("verified agent badge", () => {
  const plan = { verifiedBadge: true };
  it("needs agent + approved KYC + badge plan", () => {
    expect(isVerifiedAgent({ role: "agent", kycStatus: "approved", activePlan: plan })).toBe(true);
    expect(isVerifiedAgent({ role: "agent", kycStatus: "pending", activePlan: plan })).toBe(false);
    expect(isVerifiedAgent({ role: "agent", kycStatus: "approved", activePlan: null })).toBe(false);
    expect(isVerifiedAgent({ role: "landlord", kycStatus: "approved", activePlan: plan })).toBe(false);
  });
});

describe("contact access", () => {
  const base = { publisherId: "p", alreadyUnlocked: false, viewerRole: "tenant" };
  it("anonymous must log in", () => expect(resolveContactAccess({ ...base, viewerId: null }).reason).toBe("login_required"));
  it("owner sees own contact", () => expect(resolveContactAccess({ ...base, viewerId: "p" }).allowed).toBe(true));
  it("others must pay", () => expect(resolveContactAccess({ ...base, viewerId: "t" }).reason).toBe("payment_required"));
  it("unlock is permanent", () =>
    expect(resolveContactAccess({ ...base, viewerId: "t", alreadyUnlocked: true }).allowed).toBe(true));
});

describe("payment status", () => {
  it("pending → successful", () => expect(nextPaymentStatus("pending", "successful")).toEqual({ changed: true, status: "successful" }));
  it("terminal never changes (replayed/out-of-order webhooks)", () => {
    expect(nextPaymentStatus("successful", "failed").changed).toBe(false);
    expect(nextPaymentStatus("failed", "successful").changed).toBe(false);
  });
  it("pending report is a no-op", () => expect(nextPaymentStatus("pending", "pending").changed).toBe(false));
  it("amount must match exactly in XAF", () => {
    expect(amountMatches(1000, "1000", "XAF")).toBe(true);
    expect(amountMatches(1000, 999, "XAF")).toBe(false);
    expect(amountMatches(1000, 1000, "EUR")).toBe(false);
    expect(amountMatches(1000, null, "XAF")).toBe(false);
  });
});

describe("phone helpers", () => {
  it.each(["677123456", "6 77 12 34 56", "+237 677-12-34-56", "237677123456", "00237677123456"])("%s", (s) =>
    expect(normalizeCameroonMobile(s)).toBe("+237677123456"));
  it("rejects non-mobile", () => {
    expect(normalizeCameroonMobile("222234567")).toBeNull();
    expect(normalizeCameroonMobile("12345")).toBeNull();
  });
  it("detects networks", () => {
    expect(detectNetwork("+237677123456")).toBe("mtn");
    expect(detectNetwork("+237699123456")).toBe("orange");
  });
});

describe("catalog", () => {
  it("every price meets the 100 XAF aggregator minimum and codes are unique", () => {
    expect(LAUNCH_CATALOG.every((p) => p.priceXaf >= 100)).toBe(true);
    expect(new Set(LAUNCH_CATALOG.map((p) => p.code)).size).toBe(LAUNCH_CATALOG.length);
  });
});
