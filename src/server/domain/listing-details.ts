/**
 * Move-in conditions and everyday-life details of a listing (DECISIONS 027). Pure, unit-tested.
 * In Yaoundé the first payment is rarely one month: landlords ask several months of advance rent,
 * sometimes a deposit, and agents take a commission. Showing the total avoids surprises at the visit.
 */
import { AppError } from "@/server/errors";

export const WATER = ["running", "borehole", "tank"] as const; // eau courante (Camwater), forage, citerne/puits
export const POWER = ["own_prepaid", "own_meter", "shared"] as const; // compteur prépayé à soi, compteur à soi, partagé
export const ROAD = ["paved", "dirt", "dirt_rainy"] as const; // bitumée, piste praticable, piste difficile en saison des pluies
export const TAXI_MINUTES = [2, 5, 10, 15, 20] as const; // walking minutes to the nearest road with taxis (20 = 20 or more)

export type Water = (typeof WATER)[number];
export type Power = (typeof POWER)[number];
export type Road = (typeof ROAD)[number];

export const LIMITS = { advanceMonths: 24, depositMonths: 12, agentFeeMonths: 3 } as const;

export type ListingDetails = {
  advanceMonths: number;
  depositMonths: number;
  agentFeeMonths: number;
  water: Water | null;
  power: Power | null;
  road: Road | null;
  generator: boolean;
  gated: boolean;
  guard: boolean;
  taxiMinutes: number | null;
};

/** Same shape, as stored: older listings (before 3 Dec 2026) have nulls everywhere. */
export type StoredDetails = { [K in keyof ListingDetails]: ListingDetails[K] | null };

const oneOf = <T extends string>(list: readonly T[], v: string | undefined): T | null =>
  v && (list as readonly string[]).includes(v) ? (v as T) : null;

function months(v: string | undefined, max: number): number | null {
  if (v === undefined || !/^\d{1,2}$/.test(v.trim())) return null;
  const n = Number(v);
  return n <= max ? n : null;
}

/**
 * From form fields. Advance and deposit are required (they are what tenants ask first);
 * the everyday-life answers are optional ("je ne sais pas" stays null).
 */
export function parseListingDetails(get: (key: string) => string | undefined): ListingDetails {
  const advanceMonths = months(get("advanceMonths"), LIMITS.advanceMonths);
  const depositMonths = months(get("depositMonths"), LIMITS.depositMonths);
  const agentFeeMonths = months(get("agentFeeMonths") ?? "0", LIMITS.agentFeeMonths);
  if (advanceMonths === null || depositMonths === null || agentFeeMonths === null) {
    throw new AppError("invalid_input", "invalid_terms");
  }
  const taxi = Number(get("taxiMinutes"));
  return {
    advanceMonths,
    depositMonths,
    agentFeeMonths,
    water: oneOf(WATER, get("water")),
    power: oneOf(POWER, get("power")),
    road: oneOf(ROAD, get("road")),
    generator: get("generator") === "on",
    gated: get("gated") === "on",
    guard: get("guard") === "on",
    taxiMinutes: (TAXI_MINUTES as readonly number[]).includes(taxi) ? taxi : null,
  };
}

export type MoveInCost = { advance: number; deposit: number; agentFee: number; total: number };

/** Money due before moving in, or null when the owner hasn't said (older listings). */
export function moveInCost(rentMonthly: number, d: Pick<StoredDetails, "advanceMonths" | "depositMonths" | "agentFeeMonths">): MoveInCost | null {
  if (d.advanceMonths === null || d.depositMonths === null) return null;
  // Someone who pays "0 months of advance" still pays the first month.
  const advance = rentMonthly * Math.max(1, d.advanceMonths);
  const deposit = rentMonthly * d.depositMonths;
  const agentFee = rentMonthly * (d.agentFeeMonths ?? 0);
  return { advance, deposit, agentFee, total: advance + deposit + agentFee };
}

/** Search filter steps for "advance of at most N months". */
export const MAX_ADVANCE_STEPS = [1, 3, 6] as const;
