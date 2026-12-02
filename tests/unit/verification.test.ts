import { describe, expect, it } from "vitest";
import { canApprove, canRequest, CHECKLIST, isComplete, isInCameroon, isVerified, nextVerificationStatus, type ChecklistAnswers } from "@/server/domain/verification";

const all = (passed: boolean) => Object.fromEntries(CHECKLIST.map((c) => [c.key, { passed }])) as ChecklistAnswers;
const now = new Date("2026-12-02T12:00:00Z");
const day = 86_400_000;

describe("verification state machine", () => {
  it.each([
    ["requested", "assign", "admin", "assigned"],
    ["assigned", "assign", "admin", "assigned"], // re-assign
    ["assigned", "submit", "assigned_verifier", "submitted"],
    ["submitted", "approve", "admin", "approved"],
    ["submitted", "reject", "admin", "rejected"],
    ["requested", "cancel", "owner", "cancelled"],
    ["assigned", "cancel", "admin", "cancelled"],
  ] as const)("%s --%s by %s--> %s", (from, action, actor, to) => {
    expect(nextVerificationStatus(from, action, actor)).toEqual({ ok: true, status: to });
  });

  it.each([
    ["requested", "assign", "owner", "forbidden"],
    ["requested", "approve", "admin", "invalid_transition"], // can't approve without a visit
    ["assigned", "approve", "admin", "invalid_transition"],
    ["assigned", "submit", "other", "forbidden"], // only the assigned verifier
    ["submitted", "approve", "assigned_verifier", "forbidden"], // verifiers can't approve their own visit
    ["submitted", "cancel", "owner", "invalid_transition"], // can't withdraw after the visit
    ["approved", "reject", "admin", "invalid_transition"],
    ["rejected", "approve", "admin", "invalid_transition"],
  ] as const)("refuses %s --%s by %s (%s)", (from, action, actor, reason) => {
    expect(nextVerificationStatus(from, action, actor)).toEqual({ ok: false, reason });
  });
});

describe("checklist", () => {
  it("needs every item answered", () => {
    const partial: Record<string, { passed: boolean }> = { ...all(true) };
    delete partial.water;
    expect(isComplete(partial)).toBe(false);
    expect(isComplete(all(true))).toBe(true);
  });
  it("approval needs every critical item to pass; minor issues are allowed", () => {
    expect(canApprove(all(true))).toBe(true);
    expect(canApprove({ ...all(true), water: { passed: false } })).toBe(true);
    expect(canApprove({ ...all(true), owner_identity: { passed: false } })).toBe(false);
    expect(canApprove({ ...all(true), photos_match: { passed: false } })).toBe(false);
  });
});

describe("validity", () => {
  it("badge shows until expiry", () => {
    expect(isVerified(new Date(now.getTime() + day), now)).toBe(true);
    expect(isVerified(new Date(now.getTime() - 1), now)).toBe(false);
    expect(isVerified(null, now)).toBe(false);
  });
  it("renewal can be requested in the last 14 days only", () => {
    expect(canRequest(null, now)).toBe(true);
    expect(canRequest(new Date(now.getTime() + 60 * day), now)).toBe(false);
    expect(canRequest(new Date(now.getTime() + 10 * day), now)).toBe(true);
  });
  it("GPS must be in Cameroon", () => {
    expect(isInCameroon(3.848, 11.502)).toBe(true); // Yaoundé
    expect(isInCameroon(4.05, 9.7)).toBe(true); // Douala
    expect(isInCameroon(48.85, 2.35)).toBe(false); // Paris
    expect(isInCameroon(0, 0)).toBe(false);
    expect(isInCameroon(Number.NaN, 11.5)).toBe(false);
  });
});
