/** Form defaults for LifeFields. Plain functions, usable on the server and in the browser. */
export type LifeDefaults = Partial<Record<"advanceMonths" | "depositMonths" | "agentFeeMonths" | "water" | "power" | "road" | "taxiMinutes", string>> &
  Partial<Record<"generator" | "gated" | "guard", boolean>>;

/** After a failed submit: put back what the owner chose. */
export function lifeDefaultsFromForm(v: Record<string, string>): LifeDefaults {
  return {
    advanceMonths: v.advanceMonths, depositMonths: v.depositMonths, agentFeeMonths: v.agentFeeMonths,
    water: v.water, power: v.power, road: v.road, taxiMinutes: v.taxiMinutes,
    generator: v.generator === "on", gated: v.gated === "on", guard: v.guard === "on",
  };
}

/** From a saved listing (nulls = not said). */
export function lifeDefaultsFromListing(l: {
  advanceMonths: number | null; depositMonths: number | null; agentFeeMonths: number | null;
  water: string | null; power: string | null; road: string | null; taxiMinutes: number | null;
  generator: boolean | null; gated: boolean | null; guard: boolean | null;
}): LifeDefaults {
  const s = (n: number | null) => (n === null ? undefined : String(n));
  return {
    advanceMonths: s(l.advanceMonths), depositMonths: s(l.depositMonths), agentFeeMonths: s(l.agentFeeMonths),
    water: l.water ?? undefined, power: l.power ?? undefined, road: l.road ?? undefined, taxiMinutes: s(l.taxiMinutes),
    generator: l.generator ?? false, gated: l.gated ?? false, guard: l.guard ?? false,
  };
}
