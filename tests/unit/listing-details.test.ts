import { describe, expect, it } from "vitest";
import { moveInCost, parseListingDetails } from "@/server/domain/listing-details";

const form = (o: Record<string, string>) => (k: string) => o[k];

describe("move-in total", () => {
  it("adds advance, deposit and agency commission", () => {
    expect(moveInCost(95_000, { advanceMonths: 6, depositMonths: 1, agentFeeMonths: 1 })).toEqual({ advance: 570_000, deposit: 95_000, agentFee: 95_000, total: 760_000 });
  });
  it("no advance still means paying the first month", () => {
    expect(moveInCost(50_000, { advanceMonths: 0, depositMonths: 0, agentFeeMonths: 0 })).toMatchObject({ advance: 50_000, total: 50_000 });
  });
  it("unknown for older listings that never said", () => {
    expect(moveInCost(50_000, { advanceMonths: null, depositMonths: null, agentFeeMonths: null })).toBeNull();
  });
});

describe("reading the form", () => {
  it("requires advance and deposit, keeps the rest optional", () => {
    expect(() => parseListingDetails(form({ depositMonths: "1" }))).toThrow("invalid_terms");
    expect(() => parseListingDetails(form({ advanceMonths: "30", depositMonths: "1" }))).toThrow("invalid_terms");
    expect(parseListingDetails(form({ advanceMonths: "6", depositMonths: "0" }))).toEqual({
      advanceMonths: 6, depositMonths: 0, agentFeeMonths: 0, water: null, power: null, road: null, generator: false, gated: false, guard: false, taxiMinutes: null,
    });
  });
  it("accepts only known answers", () => {
    const d = parseListingDetails(form({ advanceMonths: "3", depositMonths: "1", agentFeeMonths: "1", water: "borehole", power: "solar", road: "paved", generator: "on", taxiMinutes: "7" }));
    expect(d).toMatchObject({ water: "borehole", power: null, road: "paved", generator: true, taxiMinutes: null, agentFeeMonths: 1 });
  });
});
