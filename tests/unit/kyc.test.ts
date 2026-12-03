import { describe, expect, it } from "vitest";
import { validateKycFields } from "@/server/domain/kyc";

const base = { idType: "cni", last4: "a7k2", agencyName: " Agence Centre ", hasFront: true, hasBack: true, hasSelfie: true };

describe("agent ID check form", () => {
  it("accepts a complete CNI submission and normalises it", () => {
    expect(validateKycFields(base)).toEqual({ ok: true, idType: "cni", last4: "A7K2", agencyName: "Agence Centre" });
  });
  it("a passport has no back side", () => {
    expect(validateKycFields({ ...base, idType: "passport", hasBack: false }).ok).toBe(true);
    expect(validateKycFields({ ...base, idType: "cni", hasBack: false })).toEqual({ ok: false, reason: "photo_missing" });
  });
  it("needs the selfie and exactly 4 characters, never the full number", () => {
    expect(validateKycFields({ ...base, hasSelfie: false })).toEqual({ ok: false, reason: "photo_missing" });
    expect(validateKycFields({ ...base, last4: "123456789" })).toEqual({ ok: false, reason: "invalid_last4" });
    expect(validateKycFields({ ...base, last4: "12-4" })).toEqual({ ok: false, reason: "invalid_last4" });
    expect(validateKycFields({ ...base, idType: "driving" })).toEqual({ ok: false, reason: "invalid_id_type" });
  });
});
