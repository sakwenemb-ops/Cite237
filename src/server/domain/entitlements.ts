import type { PlanFeatures } from "@/server/db/schema";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Stacking rule for anything time-bound (boosts, passes, subscriptions):
 * buying again while active extends from the current end; otherwise starts now.
 */
export function stackPeriod(now: Date, currentEnd: Date | null, days: number): { startsAt: Date; endsAt: Date } {
  if (!Number.isInteger(days) || days <= 0) throw new Error("days must be a positive integer");
  const startsAt = currentEnd && currentEnd > now ? currentEnd : now;
  return { startsAt, endsAt: new Date(startsAt.getTime() + days * DAY_MS) };
}

/**
 * How many listings a publisher may have live at once.
 * Active plan features win; otherwise the free-tier limit applies. null = unlimited.
 */
export function maxActiveListings(activePlan: PlanFeatures | null, freeLimit: number): number | null {
  if (activePlan && "maxActiveListings" in activePlan) return activePlan.maxActiveListings ?? null;
  return freeLimit;
}

export function canPublishAnother(activeCount: number, limit: number | null): boolean {
  return limit === null || activeCount < limit;
}

/** "Verified Agent" badge = agent role + approved KYC + active plan that includes the badge. */
export function isVerifiedAgent(args: {
  role: string;
  kycStatus: string;
  activePlan: PlanFeatures | null;
}): boolean {
  return args.role === "agent" && args.kycStatus === "approved" && args.activePlan?.verifiedBadge === true;
}

export type ContactAccess =
  | { allowed: true; reason: "owner" | "already_unlocked" | "admin" }
  | { allowed: false; reason: "login_required" | "payment_required" };

export function resolveContactAccess(args: {
  viewerId: string | null;
  viewerRole: string | null;
  publisherId: string;
  alreadyUnlocked: boolean;
}): ContactAccess {
  if (!args.viewerId) return { allowed: false, reason: "login_required" };
  if (args.viewerId === args.publisherId) return { allowed: true, reason: "owner" };
  if (args.viewerRole === "admin") return { allowed: true, reason: "admin" };
  if (args.alreadyUnlocked) return { allowed: true, reason: "already_unlocked" };
  return { allowed: false, reason: "payment_required" };
}
