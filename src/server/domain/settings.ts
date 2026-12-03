import { DEFAULT_SETTINGS, type SettingKey } from "./catalog";

/** What an admin may change from the settings screen, with safe bounds. Pure, unit-tested. */
export const EDITABLE_SETTINGS = {
  freeListingLimit: { type: "int", min: 0, max: 20 },
  maxUnlocksPerDay: { type: "int", min: 5, max: 500 },
  bypassStrikesBeforeReview: { type: "int", min: 1, max: 10 },
  reconcileWindowHours: { type: "int", min: 1, max: 72 },
  viewingRequiresUnlock: { type: "bool" },
} as const satisfies Partial<Record<SettingKey, { type: "int"; min: number; max: number } | { type: "bool" }>>;

export type EditableSetting = keyof typeof EDITABLE_SETTINGS;
export const isEditableSetting = (k: string): k is EditableSetting => Object.hasOwn(EDITABLE_SETTINGS, k);

export function parseSettingValue(key: EditableSetting, raw: string): { ok: true; value: number | boolean } | { ok: false; reason: "invalid_value" | "out_of_range" } {
  const spec = EDITABLE_SETTINGS[key];
  if (spec.type === "bool") {
    if (raw === "true" || raw === "on") return { ok: true, value: true };
    if (raw === "false" || raw === "" || raw === "off") return { ok: true, value: false };
    return { ok: false, reason: "invalid_value" };
  }
  if (!/^\d{1,6}$/.test(raw.trim())) return { ok: false, reason: "invalid_value" };
  const n = Number(raw.trim());
  if (n < spec.min || n > spec.max) return { ok: false, reason: "out_of_range" };
  return { ok: true, value: n };
}

/** Prices: whole FCFA, at least the 100 FCFA Mobile Money minimum, at most 1 000 000. A "was" price must be higher. */
export const PRICE_MIN = 100;
export const PRICE_MAX = 1_000_000;
export function parsePrice(priceRaw: string, regularRaw: string): { ok: true; price: number; regular: number | null } | { ok: false; reason: "invalid_price" | "regular_not_higher" } {
  const clean = (s: string) => s.replace(/[\s  .,]/g, "");
  const p = clean(priceRaw);
  const r = clean(regularRaw);
  if (!/^\d{1,7}$/.test(p)) return { ok: false, reason: "invalid_price" };
  const price = Number(p);
  if (price < PRICE_MIN || price > PRICE_MAX) return { ok: false, reason: "invalid_price" };
  if (r === "") return { ok: true, price, regular: null };
  if (!/^\d{1,7}$/.test(r)) return { ok: false, reason: "invalid_price" };
  const regular = Number(r);
  if (regular <= price) return { ok: false, reason: "regular_not_higher" };
  return { ok: true, price, regular };
}

export const settingDefault = (key: EditableSetting) => DEFAULT_SETTINGS[key];
