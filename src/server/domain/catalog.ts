import type { PlanFeatures } from "@/server/db/schema";

export type CatalogItem = {
  code: string;
  kind: "listing_boost" | "contact_single" | "contact_pass" | "subscription" | "listing_publish";
  audience: "tenant" | "landlord" | "agent" | "all";
  nameFr: string;
  nameEn: string;
  priceXaf: number;
  regularPriceXaf?: number;
  durationDays?: number;
  creditQuantity?: number;
  features?: PlanFeatures;
  sortOrder: number;
};

/**
 * Launch pricing (XAF). Seeded into `products`; admins change prices there, not here.
 * Rationale and comparisons: docs/MONETIZATION.md §4.
 */
export const LAUNCH_CATALOG: CatalogItem[] = [
  // ── Main offer (DECISIONS 023): everyone — tenants, landlords, agents — sees owners' contacts for 7 days ──
  { code: "CONTACTS_7D", kind: "contact_pass", audience: "all", nameFr: "Abonnement Contacts 7 jours", nameEn: "7-day Contacts subscription", priceXaf: 1500, durationDays: 7, sortOrder: 1 },
  // ── Publishing: each listing costs 1 000 FCFA once (plans still cover their quota) ──
  { code: "PUBLISH_LISTING", kind: "listing_publish", audience: "all", nameFr: "Publication d'une annonce", nameEn: "Publish one listing", priceXaf: 1000, sortOrder: 2 },
  // ── House hunters (demand side) ──
  { code: "CONTACT_1", kind: "contact_single", audience: "tenant", nameFr: "1 contact", nameEn: "1 contact", priceXaf: 300, regularPriceXaf: 500, creditQuantity: 1, sortOrder: 10 },
  { code: "CONTACT_5", kind: "contact_single", audience: "tenant", nameFr: "Pack 5 contacts", nameEn: "5-contact pack", priceXaf: 1000, regularPriceXaf: 2000, creditQuantity: 5, sortOrder: 11 },
  { code: "PASS_7D", kind: "contact_pass", audience: "tenant", nameFr: "Pass Chercheur 7 jours", nameEn: "7-day Hunter Pass", priceXaf: 1000, regularPriceXaf: 1500, durationDays: 7, sortOrder: 12 },
  { code: "PASS_30D", kind: "contact_pass", audience: "tenant", nameFr: "Pass Chercheur 30 jours", nameEn: "30-day Hunter Pass", priceXaf: 2500, regularPriceXaf: 4000, durationDays: 30, sortOrder: 13 },

  // ── Listing boosts (any publisher) ──
  { code: "BOOST_7D", kind: "listing_boost", audience: "landlord", nameFr: "Mise en avant 7 jours", nameEn: "7-day Featured boost", priceXaf: 1000, regularPriceXaf: 1500, durationDays: 7, sortOrder: 20 },
  { code: "BOOST_14D", kind: "listing_boost", audience: "landlord", nameFr: "Mise en avant 14 jours", nameEn: "14-day Featured boost", priceXaf: 1800, regularPriceXaf: 2500, durationDays: 14, sortOrder: 21 },
  { code: "BOOST_30D", kind: "listing_boost", audience: "landlord", nameFr: "Mise en avant 30 jours", nameEn: "30-day Featured boost", priceXaf: 3500, regularPriceXaf: 5000, durationDays: 30, sortOrder: 22 },

  // ── Subscriptions ──
  {
    code: "LANDLORD_PLUS_MONTHLY", kind: "subscription", audience: "landlord",
    nameFr: "Propriétaire Plus (mensuel)", nameEn: "Landlord Plus (monthly)",
    priceXaf: 2000, regularPriceXaf: 3000, durationDays: 30,
    features: { maxActiveListings: 10, analytics: true, includedBoostDays: 0 }, sortOrder: 30,
  },
  {
    code: "PRO_AGENT_MONTHLY", kind: "subscription", audience: "agent",
    nameFr: "Agent Pro (mensuel)", nameEn: "Pro Agent (monthly)",
    priceXaf: 5000, regularPriceXaf: 7500, durationDays: 30,
    features: { maxActiveListings: null, verifiedBadge: true, analytics: true, prioritySupport: true, includedBoostDays: 7 },
    sortOrder: 31,
  },
  {
    code: "PRO_AGENT_QUARTERLY", kind: "subscription", audience: "agent",
    nameFr: "Agent Pro (trimestriel)", nameEn: "Pro Agent (quarterly)",
    priceXaf: 13500, regularPriceXaf: 20000, durationDays: 90,
    features: { maxActiveListings: null, verifiedBadge: true, analytics: true, prioritySupport: true, includedBoostDays: 21 },
    sortOrder: 32,
  },
];

/** Defaults for `platform_settings`; the DB value wins when present. */
export const DEFAULT_SETTINGS = {
  /** No free listings: each one costs 1 000 FCFA to publish unless a plan covers it (DECISIONS 023). */
  freeListingLimit: 0,
  maxUnlocksPerDay: 40,
  /** Pending payments are re-checked with the provider for this long, then marked expired. */
  reconcileWindowHours: 24,
  bypassStrikesBeforeReview: 3,
  /** Booking a visit counts as contacting the owner: it needs the contact unlocked (pass or credit). */
  viewingRequiresUnlock: true,
} as const;

export type SettingKey = keyof typeof DEFAULT_SETTINGS;
