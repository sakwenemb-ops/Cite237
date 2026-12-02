/** Field-verification rules. Pure, unit-tested. */

export const VERIFICATION_POLICY = {
  validityDays: 90,
  /** Owners may ask for a renewal this many days before expiry. */
  renewWindowDays: 14,
  minEvidencePhotos: 2,
  maxEvidencePhotos: 8,
  /** GPS readings worse than this are accepted but flagged to the reviewer. */
  goodAccuracyM: 100,
} as const;

export const CHECKLIST = [
  { key: "owner_identity", critical: true },
  { key: "photos_match", critical: true },
  { key: "matches_description", critical: true },
  { key: "water", critical: false },
  { key: "electricity", critical: false },
  { key: "access", critical: false },
] as const;

export type ChecklistKey = (typeof CHECKLIST)[number]["key"];
export type ChecklistAnswers = Record<ChecklistKey, { passed: boolean; note?: string }>;

export type VerificationStatus = "requested" | "assigned" | "submitted" | "approved" | "rejected" | "cancelled";
export type VerificationAction = "assign" | "submit" | "approve" | "reject" | "cancel";
export type Actor = "owner" | "admin" | "assigned_verifier" | "other";

const RULES: Record<VerificationAction, { from: VerificationStatus[]; to: VerificationStatus; by: Actor[] }> = {
  assign: { from: ["requested", "assigned"], to: "assigned", by: ["admin"] },
  submit: { from: ["assigned"], to: "submitted", by: ["assigned_verifier"] },
  approve: { from: ["submitted"], to: "approved", by: ["admin"] },
  reject: { from: ["submitted"], to: "rejected", by: ["admin"] },
  cancel: { from: ["requested", "assigned"], to: "cancelled", by: ["owner", "admin"] },
};

export function nextVerificationStatus(
  current: VerificationStatus,
  action: VerificationAction,
  actor: Actor,
): { ok: true; status: VerificationStatus } | { ok: false; reason: "forbidden" | "invalid_transition" } {
  const rule = RULES[action];
  if (!rule.by.includes(actor)) return { ok: false, reason: "forbidden" };
  if (!rule.from.includes(current)) return { ok: false, reason: "invalid_transition" };
  return { ok: true, status: rule.to };
}

/** Every checklist item must be answered. */
export function isComplete(answers: Partial<Record<string, { passed: boolean }>>): answers is ChecklistAnswers {
  return CHECKLIST.every((c) => typeof answers[c.key]?.passed === "boolean");
}

/** Approval requires every critical item to pass (who the owner is, photos, description). */
export function canApprove(answers: ChecklistAnswers): boolean {
  return CHECKLIST.filter((c) => c.critical).every((c) => answers[c.key].passed);
}

export function isVerified(expiresAt: Date | null, now = new Date()): boolean {
  return expiresAt !== null && expiresAt > now;
}

export function canRequest(expiresAt: Date | null, now = new Date()): boolean {
  if (!isVerified(expiresAt, now)) return true;
  return expiresAt!.getTime() - now.getTime() <= VERIFICATION_POLICY.renewWindowDays * 86_400_000;
}

/** Cameroon's bounding box (with margin) — rejects obviously wrong or spoofed coordinates. */
export function isInCameroon(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= 1.5 && lat <= 13.2 && lng >= 8.3 && lng <= 16.3;
}
