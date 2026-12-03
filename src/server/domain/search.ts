/** Search filters: parsed from the URL (shareable on WhatsApp) and turned back into a URL. Pure, unit-tested. */
import { MAX_ADVANCE_STEPS } from "./listing-details";

export const SEARCH_TYPES = ["room", "studio", "apartment", "house", "duplex", "shop"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];
export const SORTS = ["recent", "price_asc", "price_desc"] as const;
export type Sort = (typeof SORTS)[number];

/** Monthly rent steps that match how people in Yaoundé talk about budgets (FCFA). */
export const PRICE_STEPS = [25_000, 50_000, 75_000, 100_000, 150_000, 200_000, 300_000, 500_000, 1_000_000] as const;
export const MAX_BEDROOMS_FILTER = 4; // "4+"
export const PAGE_SIZE = 24;
export const MAX_PAGE = 200;

export type SearchFilters = {
  neighbourhood?: string;
  types: SearchType[];
  minRent?: number;
  maxRent?: number;
  minBedrooms?: number;
  verifiedOnly: boolean;
  /** Move-in and everyday-life filters (DECISIONS 027). */
  maxAdvance?: number;
  waterOk: boolean;
  ownMeter: boolean;
  paved: boolean;
  sort: Sort;
  page: number;
};

type Raw = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const all = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : v.split(","));

function int(v: string | undefined, min: number, max: number): number | undefined {
  if (!v || !/^\d{1,9}$/.test(v.trim())) return undefined;
  const n = Number(v.trim());
  return n >= min && n <= max ? n : undefined;
}

/** Never throws: anything invalid is simply ignored, so an edited or old link still shows results. */
export function parseSearchParams(raw: Raw): SearchFilters {
  const slug = first(raw.quartier)?.trim().toLowerCase();
  const types = [...new Set(all(raw.type).map((t) => t.trim()))].filter((t): t is SearchType => (SEARCH_TYPES as readonly string[]).includes(t));
  let minRent = int(first(raw.prix_min), 1, 100_000_000);
  let maxRent = int(first(raw.prix_max), 1, 100_000_000);
  if (minRent !== undefined && maxRent !== undefined && minRent > maxRent) [minRent, maxRent] = [maxRent, minRent];
  const sortRaw = first(raw.tri);
  return {
    neighbourhood: slug && /^[a-z0-9-]{1,60}$/.test(slug) ? slug : undefined,
    types: SEARCH_TYPES.filter((t) => types.includes(t)), // stable order → stable URLs
    minRent,
    maxRent,
    minBedrooms: int(first(raw.chambres), 1, MAX_BEDROOMS_FILTER),
    verifiedOnly: first(raw.verifiee) === "1",
    maxAdvance: (MAX_ADVANCE_STEPS as readonly number[]).includes(Number(first(raw.avance_max))) ? Number(first(raw.avance_max)) : undefined,
    waterOk: first(raw.eau) === "1",
    ownMeter: first(raw.compteur) === "1",
    paved: first(raw.bitume) === "1",
    sort: (SORTS as readonly string[]).includes(sortRaw ?? "") ? (sortRaw as Sort) : "recent",
    page: int(first(raw.page), 1, MAX_PAGE) ?? 1,
  };
}

/** Back to URL query, dropping defaults so links stay short. */
export function toSearchQuery(f: Partial<SearchFilters>): Record<string, string> {
  const q: Record<string, string> = {};
  if (f.neighbourhood) q.quartier = f.neighbourhood;
  if (f.types?.length) q.type = f.types.join(",");
  if (f.minRent) q.prix_min = String(f.minRent);
  if (f.maxRent) q.prix_max = String(f.maxRent);
  if (f.minBedrooms) q.chambres = String(f.minBedrooms);
  if (f.verifiedOnly) q.verifiee = "1";
  if (f.maxAdvance) q.avance_max = String(f.maxAdvance);
  if (f.waterOk) q.eau = "1";
  if (f.ownMeter) q.compteur = "1";
  if (f.paved) q.bitume = "1";
  if (f.sort && f.sort !== "recent") q.tri = f.sort;
  if (f.page && f.page > 1) q.page = String(f.page);
  return q;
}

export function activeFilterCount(f: SearchFilters): number {
  // Same number as the removable chips shown above the results (each type is its own chip).
  return [f.neighbourhood, f.minRent, f.maxRent, f.minBedrooms, f.verifiedOnly, f.maxAdvance, f.waterOk, f.ownMeter, f.paved].filter(Boolean).length + f.types.length;
}

export function pageCount(total: number): number {
  return Math.min(MAX_PAGE, Math.max(1, Math.ceil(total / PAGE_SIZE)));
}
