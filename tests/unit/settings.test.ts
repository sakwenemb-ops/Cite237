import { describe, expect, it } from "vitest";
import { isEditableSetting, parsePrice, parseSettingValue } from "@/server/domain/settings";

describe("admin settings", () => {
  it("only known settings can be edited", () => {
    expect(isEditableSetting("freeListingLimit")).toBe(true);
    expect(isEditableSetting("protectedPaymentsEnabled")).toBe(false);
    expect(isEditableSetting("__proto__")).toBe(false);
  });
  it("numbers stay within safe bounds", () => {
    expect(parseSettingValue("freeListingLimit", "3")).toEqual({ ok: true, value: 3 });
    expect(parseSettingValue("freeListingLimit", "21")).toEqual({ ok: false, reason: "out_of_range" });
    expect(parseSettingValue("maxUnlocksPerDay", "1")).toEqual({ ok: false, reason: "out_of_range" });
    expect(parseSettingValue("maxUnlocksPerDay", "-5")).toEqual({ ok: false, reason: "invalid_value" });
    expect(parseSettingValue("maxUnlocksPerDay", "4e2")).toEqual({ ok: false, reason: "invalid_value" });
  });
  it("switches accept checkbox values", () => {
    expect(parseSettingValue("viewingRequiresUnlock", "on")).toEqual({ ok: true, value: true });
    expect(parseSettingValue("viewingRequiresUnlock", "")).toEqual({ ok: true, value: false });
    expect(parseSettingValue("viewingRequiresUnlock", "maybe")).toEqual({ ok: false, reason: "invalid_value" });
  });
});

describe("admin prices", () => {
  it("whole FCFA between 100 and 1 000 000, spaces allowed", () => {
    expect(parsePrice("1 500", "")).toEqual({ ok: true, price: 1500, regular: null });
    expect(parsePrice("1 500", "2 000")).toEqual({ ok: true, price: 1500, regular: 2000 });
    expect(parsePrice("99", "")).toEqual({ ok: false, reason: "invalid_price" });
    expect(parsePrice("12.5", "")).toEqual({ ok: true, price: 125, regular: null }); // separators are stripped
    expect(parsePrice("abc", "")).toEqual({ ok: false, reason: "invalid_price" });
    expect(parsePrice("2000000", "")).toEqual({ ok: false, reason: "invalid_price" });
  });
  it("a crossed-out 'was' price must be higher than the price", () => {
    expect(parsePrice("1500", "1500")).toEqual({ ok: false, reason: "regular_not_higher" });
  });
});
