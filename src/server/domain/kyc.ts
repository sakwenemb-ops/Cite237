/** Agent ID check rules. Pure, unit-tested. */
export const ID_TYPES = ["cni", "passport", "receipt"] as const;
export type IdType = (typeof ID_TYPES)[number];

/** A passport has no back side; a national ID card (CNI) and the CNI receipt (récépissé) do. */
export const needsBack = (t: IdType) => t !== "passport";

export function validateKycFields(input: { idType: string; last4: string; agencyName: string; hasFront: boolean; hasBack: boolean; hasSelfie: boolean }):
  | { ok: true; idType: IdType; last4: string; agencyName: string | null }
  | { ok: false; reason: "invalid_id_type" | "invalid_last4" | "photo_missing" | "agency_too_long" } {
  if (!(ID_TYPES as readonly string[]).includes(input.idType)) return { ok: false, reason: "invalid_id_type" };
  const idType = input.idType as IdType;
  const last4 = input.last4.trim().toUpperCase();
  if (!/^[0-9A-Z]{4}$/.test(last4)) return { ok: false, reason: "invalid_last4" };
  if (!input.hasFront || !input.hasSelfie || (needsBack(idType) && !input.hasBack)) return { ok: false, reason: "photo_missing" };
  const agency = input.agencyName.trim();
  if (agency.length > 80) return { ok: false, reason: "agency_too_long" };
  return { ok: true, idType, last4, agencyName: agency || null };
}
