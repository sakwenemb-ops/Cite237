import { describe, expect, it } from "vitest";
import { formatXAF } from "@/lib/money";

describe("formatXAF", () => {
  it("formats whole amounts", () => {
    expect(formatXAF(75000)).toMatch(/75\s?000/);
  });
  it("rejects decimals", () => {
    expect(() => formatXAF(10.5)).toThrow();
  });
});
