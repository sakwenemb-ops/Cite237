import { describe, expect, it } from "vitest";
import { activeFilterCount, pageCount, parseSearchParams, toSearchQuery } from "@/server/domain/search";

describe("search filters from the URL", () => {
  it("defaults to everything, newest first, page 1", () => {
    expect(parseSearchParams({})).toEqual({ types: [], verifiedOnly: false, sort: "recent", page: 1, neighbourhood: undefined, minRent: undefined, maxRent: undefined, minBedrooms: undefined });
  });

  it("reads every filter, from form posts (repeated keys) and short links (commas)", () => {
    const f = parseSearchParams({ quartier: "Bastos", type: ["house", "studio"], prix_min: "50000", prix_max: "150000", chambres: "2", verifiee: "1", tri: "price_asc", page: "3" });
    expect(f).toEqual({ neighbourhood: "bastos", types: ["studio", "house"], minRent: 50000, maxRent: 150000, minBedrooms: 2, verifiedOnly: true, sort: "price_asc", page: 3 });
    expect(parseSearchParams({ type: "house,studio" }).types).toEqual(["studio", "house"]);
  });

  it("ignores junk instead of failing (old or hand-edited links still work)", () => {
    const f = parseSearchParams({ quartier: "'; drop table", type: "castle", prix_min: "-5", prix_max: "abc", chambres: "9", tri: "random", page: "0", verifiee: "yes" });
    expect(f).toEqual(parseSearchParams({}));
    expect(parseSearchParams({ page: "99999" }).page).toBe(1);
  });

  it("empty form fields are ignored", () => {
    expect(parseSearchParams({ quartier: "", prix_min: "", prix_max: "", chambres: "" })).toEqual(parseSearchParams({}));
  });

  it("swaps a reversed budget", () => {
    const f = parseSearchParams({ prix_min: "200000", prix_max: "50000" });
    expect([f.minRent, f.maxRent]).toEqual([50000, 200000]);
  });

  it("round-trips to a short URL without defaults", () => {
    const f = parseSearchParams({ quartier: "odza", type: "apartment", prix_max: "100000", tri: "recent", page: "1" });
    expect(toSearchQuery(f)).toEqual({ quartier: "odza", type: "apartment", prix_max: "100000" });
    expect(parseSearchParams(toSearchQuery(f))).toEqual(f);
    expect(activeFilterCount(f)).toBe(3);
  });

  it("counts pages, at least one", () => {
    expect(pageCount(0)).toBe(1);
    expect(pageCount(24)).toBe(1);
    expect(pageCount(25)).toBe(2);
  });
});
