import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date());
const ts = (name: string) => timestamp(name, { withTimezone: true });

/* ───────────────────────── Enums ───────────────────────── */

/** "Verified agent" is not a role: it is an agent with approved KYC + an active Pro Agent plan. */
export const userRole = pgEnum("user_role", ["tenant", "landlord", "agent", "verifier", "admin"]);
export const kycStatus = pgEnum("kyc_status", ["not_submitted", "pending", "approved", "rejected"]);
export const userStatus = pgEnum("user_status", ["active", "suspended"]);
export const listingStatus = pgEnum("listing_status", [
  "draft",
  "pending_review",
  "published",
  "paused",
  "rented",
  "archived",
  "blocked",
]);
export const productKind = pgEnum("product_kind", [
  "listing_boost",
  "contact_single",
  "contact_pass",
  "subscription",
]);
export const audience = pgEnum("audience", ["tenant", "landlord", "agent"]);
export const paymentStatus = pgEnum("payment_status", ["pending", "successful", "failed", "expired"]);
export const paymentProvider = pgEnum("payment_provider", ["mock", "campay", "notchpay", "fapshi"]);
export const mobileNetwork = pgEnum("mobile_network", ["mtn", "orange", "unknown"]);
export const subscriptionStatus = pgEnum("subscription_status", ["active", "expired", "cancelled"]);
export const unlockSource = pgEnum("unlock_source", ["pass", "credit", "owner", "admin"]);
export const moderationStatus = pgEnum("moderation_status", ["pending", "clean", "flagged", "rejected"]);
export const violationAction = pgEnum("violation_action", ["blocked", "redacted", "flagged_for_review"]);
export const verificationStatus = pgEnum("verification_status", [
  "requested",
  "assigned",
  "submitted",
  "approved",
  "rejected",
  "cancelled",
]);
export const protectedStatus = pgEnum("protected_status", ["pending_payment", "failed", "held", "disputed", "settling", "settled"]);
export const protectedResolution = pgEnum("protected_resolution", ["released", "refunded", "partial"]);
export const releaseTrigger = pgEnum("release_trigger", ["move_in", "auto", "admin"]);
export const disputeReason = pgEnum("dispute_reason", ["not_as_listed", "no_keys", "fake_landlord", "other"]);
export const payoutKind = pgEnum("payout_kind", ["release", "refund"]);
export const payoutStatus = pgEnum("payout_status", ["pending", "processing", "complete", "failed"]);
export const ledgerAccount = pgEnum("ledger_account", ["provider_clearing", "escrow_held", "landlord_payable", "platform_revenue", "tenant_refunds"]);
export const viewingStatus = pgEnum("viewing_status", ["requested", "confirmed", "declined", "cancelled", "completed", "no_show"]);
export const notifyChannel = pgEnum("notify_channel", ["whatsapp", "sms"]);
export const notificationStatus = pgEnum("notification_status", ["queued", "sent", "failed"]);
export const listingEventType = pgEnum("listing_event_type", [
  "view",
  "contact_unlock",
  "phone_reveal",
  "whatsapp_click",
  "save",
]);

/* ───────────────────────── Identity ───────────────────────── */

export const users = pgTable("users", {
  id: id(),
  phone: text("phone").notNull().unique(), // E.164: +2376XXXXXXXX
  phoneVerifiedAt: ts("phone_verified_at"),
  /** Null until onboarding is completed. */
  fullName: text("full_name"),
  email: text("email"),
  role: userRole("role").notNull().default("tenant"),
  locale: text("locale").notNull().default("fr"),
  kycStatus: kycStatus("kyc_status").notNull().default("not_submitted"),
  status: userStatus("status").notNull().default("active"),
  bypassStrikes: integer("bypass_strikes").notNull().default(0),
  /** Where confirmations and reminders go. WhatsApp first; SMS is the fallback either way. */
  notifyChannel: notifyChannel("notify_channel").notNull().default("whatsapp"),
  /** Mobile Money number where protected payments are paid out (landlords/agents). Setting it = opting in. */
  payoutPhone: text("payout_phone"),
  payoutName: text("payout_name"),
  /** Set when the user has chosen a role and given a name. */
  onboardedAt: ts("onboarded_at"),
  lastLoginAt: ts("last_login_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

/**
 * One-time login codes sent by SMS. Only an HMAC of the code is stored.
 * Rows double as the rate-limit ledger (per phone and per IP).
 */
export const otpCodes = pgTable(
  "otp_codes",
  {
    id: id(),
    phone: text("phone").notNull(),
    codeHash: text("code_hash").notNull(),
    /** HMAC of the requester IP — enough for rate limiting, not a stored IP address. */
    ipHash: text("ip_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: ts("expires_at").notNull(),
    consumedAt: ts("consumed_at"),
    /** Superseded by a newer code or locked after too many attempts. */
    invalidatedAt: ts("invalidated_at"),
    createdAt: createdAt(),
  },
  (t) => [index("otp_codes_phone_created_idx").on(t.phone, t.createdAt), index("otp_codes_ip_created_idx").on(t.ipHash, t.createdAt)],
);

/* ───────────────────────── Places & listings ───────────────────────── */

export const cities = pgTable("cities", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
});

export const neighbourhoods = pgTable(
  "neighbourhoods",
  {
    id: id(),
    cityId: uuid("city_id").notNull().references(() => cities.id),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
  },
  (t) => [uniqueIndex("neighbourhoods_city_slug_uq").on(t.cityId, t.slug)],
);

export const properties = pgTable(
  "properties",
  {
    id: id(),
    ownerId: uuid("owner_id").notNull().references(() => users.id),
    neighbourhoodId: uuid("neighbourhood_id").notNull().references(() => neighbourhoods.id),
    type: text("type").notNull(), // room | studio | apartment | house | duplex | shop
    bedrooms: integer("bedrooms").notNull().default(0),
    landmarkAddress: text("landmark_address"),
    /** GPS position recorded by the verifier on site (not entered by the owner). */
    verifiedLat: text("verified_lat"),
    verifiedLng: text("verified_lng"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("properties_owner_idx").on(t.ownerId)],
);

export const listings = pgTable(
  "listings",
  {
    id: id(),
    propertyId: uuid("property_id").notNull().references(() => properties.id),
    /** Who publishes and pays (landlord or agent). */
    publisherId: uuid("publisher_id").notNull().references(() => users.id),
    title: text("title").notNull(),
    description: text("description").notNull(),
    rentMonthly: integer("rent_monthly").notNull(),
    status: listingStatus("status").notNull().default("draft"),
    /** Sensitive: never returned to a viewer without an unlock. */
    contactPhone: text("contact_phone").notNull(),
    contactWhatsapp: text("contact_whatsapp"),
    publishedAt: ts("published_at"),
    /** Set when a field visit is approved; the badge shows while verificationExpiresAt is in the future. */
    verifiedAt: ts("verified_at"),
    verificationExpiresAt: ts("verification_expires_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("listings_publisher_status_idx").on(t.publisherId, t.status),
    index("listings_status_published_idx").on(t.status, t.publishedAt),
    check("listings_rent_positive", sql`${t.rentMonthly} > 0`),
  ],
);

export const listingMedia = pgTable(
  "listing_media",
  {
    id: id(),
    listingId: uuid("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull(),
    kind: text("kind").notNull(), // photo | video
    sortOrder: integer("sort_order").notNull().default(0),
    width: integer("width"),
    height: integer("height"),
    bytes: integer("bytes"),
    /** OCR / moderation result — media stays hidden until "clean". */
    moderationStatus: moderationStatus("moderation_status").notNull().default("pending"),
    ocrText: text("ocr_text"),
    createdAt: createdAt(),
  },
  (t) => [index("listing_media_listing_idx").on(t.listingId)],
);

/* ───────────────────────── Verification ───────────────────────── */

export const verificationTasks = pgTable(
  "verification_tasks",
  {
    id: id(),
    listingId: uuid("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
    requestedBy: uuid("requested_by").notNull().references(() => users.id),
    assignedVerifierId: uuid("assigned_verifier_id").references(() => users.id),
    assignedBy: uuid("assigned_by").references(() => users.id),
    status: verificationStatus("status").notNull().default("requested"),
    visitedAt: ts("visited_at"),
    visitLat: text("visit_lat"),
    visitLng: text("visit_lng"),
    visitAccuracyM: integer("visit_accuracy_m"),
    notes: text("notes"),
    decidedBy: uuid("decided_by").references(() => users.id),
    decidedAt: ts("decided_at"),
    rejectionReason: text("rejection_reason"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("verification_tasks_status_idx").on(t.status, t.createdAt),
    index("verification_tasks_verifier_idx").on(t.assignedVerifierId, t.status),
    // At most one open task per listing.
    uniqueIndex("verification_tasks_one_open_uq")
      .on(t.listingId)
      .where(sql`status in ('requested', 'assigned', 'submitted')`),
  ],
);

export const verificationChecks = pgTable(
  "verification_checks",
  {
    id: id(),
    taskId: uuid("task_id").notNull().references(() => verificationTasks.id, { onDelete: "cascade" }),
    itemKey: text("item_key").notNull(),
    passed: boolean("passed").notNull(),
    note: text("note"),
  },
  (t) => [uniqueIndex("verification_checks_task_item_uq").on(t.taskId, t.itemKey)],
);

/** Evidence photos taken by the verifier. Private: staff and nobody else. */
export const verificationPhotos = pgTable(
  "verification_photos",
  {
    id: id(),
    taskId: uuid("task_id").notNull().references(() => verificationTasks.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull().unique(),
    width: integer("width"),
    height: integer("height"),
    createdAt: createdAt(),
  },
  (t) => [index("verification_photos_task_idx").on(t.taskId)],
);

/* ───────────────────────── Visits ───────────────────────── */

/** A time window the owner offers for visits. Several house hunters can book the same slot (capacity). */
export const availabilitySlots = pgTable(
  "availability_slots",
  {
    id: id(),
    listingId: uuid("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    capacity: integer("capacity").notNull().default(3),
    cancelledAt: ts("cancelled_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("availability_slots_listing_idx").on(t.listingId, t.startsAt),
    check("availability_slots_order", sql`${t.endsAt} > ${t.startsAt}`),
    check("availability_slots_capacity", sql`${t.capacity} between 1 and 20`),
  ],
);

export const viewings = pgTable(
  "viewings",
  {
    id: id(),
    listingId: uuid("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
    slotId: uuid("slot_id").notNull().references(() => availabilitySlots.id, { onDelete: "cascade" }),
    tenantId: uuid("tenant_id").notNull().references(() => users.id),
    status: viewingStatus("status").notNull().default("requested"),
    tenantNote: text("tenant_note"),
    /** Who ended it and why (shown to the other side). */
    closedBy: uuid("closed_by").references(() => users.id),
    closeReason: text("close_reason"),
    confirmedAt: ts("confirmed_at"),
    closedAt: ts("closed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("viewings_slot_idx").on(t.slotId),
    index("viewings_tenant_idx").on(t.tenantId, t.createdAt),
    // One open booking per person per listing.
    uniqueIndex("viewings_one_open_uq").on(t.listingId, t.tenantId).where(sql`status in ('requested', 'confirmed')`),
  ],
);

/**
 * Outbox: every message is written here first (in the same transaction as the change that caused it),
 * then sent. Unsent ones are retried by the notifications cron. dedupeKey makes each reminder go out once.
 */
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id),
    toPhone: text("to_phone").notNull(),
    channel: notifyChannel("channel").notNull(),
    templateKey: text("template_key").notNull(),
    params: jsonb("params").notNull().default({}),
    locale: text("locale").notNull().default("fr"),
    dedupeKey: text("dedupe_key").notNull().unique(),
    status: notificationStatus("status").notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    /** Channel that actually delivered it (WhatsApp, or SMS after a WhatsApp failure). */
    sentVia: notifyChannel("sent_via"),
    providerMessageId: text("provider_message_id"),
    lastError: text("last_error"),
    nextAttemptAt: ts("next_attempt_at").defaultNow().notNull(),
    sentAt: ts("sent_at"),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_due_idx").on(t.status, t.nextAttemptAt)],
);

/* ───────────────────────── Protected payments ───────────────────────── */

/**
 * A deposit/rent paid by a house hunter through Cite237 and held until move-in.
 * Amounts: rentAmount goes to the landlord, feeAmount (3%) is Cite237's, totalAmount = what the tenant pays.
 */
export const protectedPayments = pgTable(
  "protected_payments",
  {
    id: id(),
    reference: uuid("reference").notNull().unique().defaultRandom(),
    listingId: uuid("listing_id").notNull().references(() => listings.id),
    tenantId: uuid("tenant_id").notNull().references(() => users.id),
    landlordId: uuid("landlord_id").notNull().references(() => users.id),
    covers: text("covers").notNull(),
    rentAmount: integer("rent_amount").notNull(),
    feeAmount: integer("fee_amount").notNull(),
    totalAmount: integer("total_amount").notNull(),
    provider: paymentProvider("provider").notNull(),
    providerReference: text("provider_reference"),
    idempotencyKey: text("idempotency_key").notNull(),
    payerPhone: text("payer_phone").notNull(),
    network: mobileNetwork("network").notNull().default("unknown"),
    /** Snapshot of where the landlord is paid, at payment time. */
    payoutPhone: text("payout_phone").notNull(),
    status: protectedStatus("status").notNull().default("pending_payment"),
    failureReason: text("failure_reason"),
    heldAt: ts("held_at"),
    releaseDueAt: ts("release_due_at"),
    releaseTrigger: releaseTrigger("release_trigger"),
    resolution: protectedResolution("resolution"),
    refundAmount: integer("refund_amount"),
    resolvedBy: uuid("resolved_by").references(() => users.id),
    resolutionNote: text("resolution_note"),
    reminderSentAt: ts("reminder_sent_at"),
    lastCheckedAt: ts("last_checked_at"),
    settledAt: ts("settled_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("protected_tenant_idem_uq").on(t.tenantId, t.idempotencyKey),
    index("protected_status_idx").on(t.status, t.releaseDueAt),
    index("protected_landlord_idx").on(t.landlordId, t.createdAt),
    check("protected_amounts", sql`${t.totalAmount} = ${t.rentAmount} + ${t.feeAmount} and ${t.rentAmount} > 0 and ${t.feeAmount} >= 0`),
  ],
);

export const disputes = pgTable(
  "disputes",
  {
    id: id(),
    protectedPaymentId: uuid("protected_payment_id").notNull().references(() => protectedPayments.id),
    openedBy: uuid("opened_by").notNull().references(() => users.id),
    reason: disputeReason("reason").notNull(),
    description: text("description").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("disputes_payment_uq").on(t.protectedPaymentId)],
);

/** Money sent out of Cite237's Notch Pay balance: to the landlord (release) or back to the tenant (refund). */
export const payouts = pgTable(
  "payouts",
  {
    id: id(),
    protectedPaymentId: uuid("protected_payment_id").notNull().references(() => protectedPayments.id),
    kind: payoutKind("kind").notNull(),
    /** Our reference sent to the provider; also the idempotency key there. */
    reference: uuid("reference").notNull().unique().defaultRandom(),
    recipientPhone: text("recipient_phone").notNull(),
    amount: integer("amount").notNull(),
    provider: paymentProvider("provider").notNull(),
    providerReference: text("provider_reference"),
    status: payoutStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    completedAt: ts("completed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("payouts_one_per_kind_uq").on(t.protectedPaymentId, t.kind),
    index("payouts_status_idx").on(t.status),
    check("payouts_amount", sql`${t.amount} > 0`),
  ],
);

/**
 * Double-entry ledger, append-only (a database trigger refuses UPDATE and DELETE).
 * Every posting is a pair: one debit and one credit of the same amount, so all accounts always sum to zero.
 */
export const ledgerEntries = pgTable(
  "ledger_entries",
  {
    id: id(),
    protectedPaymentId: uuid("protected_payment_id").notNull().references(() => protectedPayments.id),
    postingId: uuid("posting_id").notNull(),
    account: ledgerAccount("account").notNull(),
    /** +amount = debit, -amount = credit. */
    amount: integer("amount").notNull(),
    memo: text("memo").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("ledger_payment_idx").on(t.protectedPaymentId), index("ledger_account_idx").on(t.account)],
);

/* ───────────────────────── Catalogue ───────────────────────── */

/** Every sellable item. Prices live here (not in code) so they can change without a deploy. */
export const products = pgTable(
  "products",
  {
    id: id(),
    code: text("code").notNull().unique(), // e.g. BOOST_7D, PASS_30D, PRO_AGENT_MONTHLY
    kind: productKind("kind").notNull(),
    audience: audience("audience").notNull(),
    nameFr: text("name_fr").notNull(),
    nameEn: text("name_en").notNull(),
    priceXaf: integer("price_xaf").notNull(),
    /** Launch/regular reference price, shown struck through when higher than price. */
    regularPriceXaf: integer("regular_price_xaf"),
    durationDays: integer("duration_days"), // boosts, passes, subscriptions
    creditQuantity: integer("credit_quantity"), // contact_single bundles
    /** Plan features, e.g. {"maxActiveListings": null, "verifiedBadge": true, "analytics": true}. */
    features: jsonb("features").$type<PlanFeatures>().notNull().default({}),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [check("products_price_min", sql`${t.priceXaf} >= 100`)],
);

export type PlanFeatures = {
  /** null = unlimited */
  maxActiveListings?: number | null;
  verifiedBadge?: boolean;
  analytics?: boolean;
  prioritySupport?: boolean;
  /** free boost days granted each billing period */
  includedBoostDays?: number;
};

/* ───────────────────────── Payments ───────────────────────── */

export const paymentTransactions = pgTable(
  "payment_transactions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id),
    productId: uuid("product_id").notNull().references(() => products.id),
    /** Listing being boosted (boost purchases only). */
    targetListingId: uuid("target_listing_id").references(() => listings.id),
    /** Price snapshot at purchase time — never re-read from products. */
    amountXaf: integer("amount_xaf").notNull(),
    currency: text("currency").notNull().default("XAF"),
    provider: paymentProvider("provider").notNull(),
    /** Our reference, sent to the aggregator as external_reference. Unique per attempt. */
    reference: uuid("reference").notNull().unique().defaultRandom(),
    /** The aggregator's own transaction id. */
    providerReference: text("provider_reference"),
    /** Client-supplied key so a double-tap on "Pay" never creates two transactions. */
    idempotencyKey: text("idempotency_key").notNull(),
    payerPhone: text("payer_phone").notNull(),
    network: mobileNetwork("network").notNull().default("unknown"),
    status: paymentStatus("status").notNull().default("pending"),
    failureReason: text("failure_reason"),
    /** Set once when the purchase is fulfilled (boost/pass/subscription created). */
    fulfilledAt: ts("fulfilled_at"),
    lastCheckedAt: ts("last_checked_at"),
    completedAt: ts("completed_at"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("payment_tx_user_idem_uq").on(t.userId, t.idempotencyKey),
    uniqueIndex("payment_tx_provider_ref_uq").on(t.provider, t.providerReference),
    index("payment_tx_status_created_idx").on(t.status, t.createdAt),
    check("payment_tx_amount_min", sql`${t.amountXaf} >= 100`),
  ],
);

/** Raw webhook log. The unique key makes duplicate deliveries a no-op. */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: id(),
    provider: paymentProvider("provider").notNull(),
    /** Provider event id, or a hash of the raw body when the provider sends none. */
    dedupeKey: text("dedupe_key").notNull(),
    reference: text("reference"),
    signatureValid: boolean("signature_valid").notNull(),
    payload: jsonb("payload").notNull(),
    receivedAt: ts("received_at").defaultNow().notNull(),
    processedAt: ts("processed_at"),
    processingError: text("processing_error"),
  },
  (t) => [uniqueIndex("webhook_events_provider_dedupe_uq").on(t.provider, t.dedupeKey)],
);

/* ───────────────────────── Entitlements ───────────────────────── */

export const listingBoosts = pgTable(
  "listing_boosts",
  {
    id: id(),
    listingId: uuid("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
    purchasedBy: uuid("purchased_by").notNull().references(() => users.id),
    /** null when granted by a plan's included boost days or by an admin. */
    paymentTransactionId: uuid("payment_transaction_id")
      .unique()
      .references(() => paymentTransactions.id),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("listing_boosts_active_idx").on(t.listingId, t.endsAt),
    check("listing_boosts_period", sql`${t.endsAt} > ${t.startsAt}`),
  ],
);

export const userSubscriptions = pgTable(
  "user_subscriptions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id),
    productId: uuid("product_id").notNull().references(() => products.id),
    paymentTransactionId: uuid("payment_transaction_id")
      .unique()
      .references(() => paymentTransactions.id),
    status: subscriptionStatus("status").notNull().default("active"),
    currentPeriodStart: ts("current_period_start").notNull(),
    currentPeriodEnd: ts("current_period_end").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("user_subscriptions_user_end_idx").on(t.userId, t.currentPeriodEnd)],
);

/** Time-bound unlimited contact access for house hunters. */
export const contactPasses = pgTable(
  "contact_passes",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id),
    paymentTransactionId: uuid("payment_transaction_id")
      .unique()
      .references(() => paymentTransactions.id),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("contact_passes_user_end_idx").on(t.userId, t.endsAt)],
);

/** Single-contact credits. One row per purchase; `remaining` is decremented atomically. */
export const contactCredits = pgTable(
  "contact_credits",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id),
    paymentTransactionId: uuid("payment_transaction_id")
      .unique()
      .references(() => paymentTransactions.id),
    quantity: integer("quantity").notNull(),
    remaining: integer("remaining").notNull(),
    expiresAt: ts("expires_at"),
    createdAt: createdAt(),
  },
  (t) => [
    index("contact_credits_user_idx").on(t.userId),
    check("contact_credits_remaining", sql`${t.remaining} >= 0 AND ${t.remaining} <= ${t.quantity}`),
  ],
);

/** A user may see one listing's contact forever once unlocked (unique pair). */
export const contactUnlocks = pgTable(
  "contact_unlocks",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id),
    listingId: uuid("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
    source: unlockSource("source").notNull(),
    contactPassId: uuid("contact_pass_id").references(() => contactPasses.id),
    contactCreditId: uuid("contact_credit_id").references(() => contactCredits.id),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("contact_unlocks_user_listing_uq").on(t.userId, t.listingId),
    index("contact_unlocks_user_created_idx").on(t.userId, t.createdAt),
  ],
);

/* ───────────────────────── Anti-bypass & analytics ───────────────────────── */

export const contactViolations = pgTable(
  "contact_violations",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id),
    listingId: uuid("listing_id").references(() => listings.id, { onDelete: "cascade" }),
    field: text("field").notNull(), // title | description | media:<id>
    rule: text("rule").notNull(), // phone_number | spelled_number | whatsapp_link | email | handle
    /** Redacted excerpt only — never store the full number we are trying to keep off-platform. */
    excerpt: text("excerpt").notNull(),
    action: violationAction("action").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("contact_violations_user_idx").on(t.userId)],
);

export const listingEvents = pgTable(
  "listing_events",
  {
    id: id(),
    listingId: uuid("listing_id").notNull().references(() => listings.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id),
    type: listingEventType("type").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("listing_events_listing_type_created_idx").on(t.listingId, t.type, t.createdAt)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    actorId: uuid("actor_id").references(() => users.id),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [index("audit_log_entity_idx").on(t.entityType, t.entityId)],
);

export const platformSettings = pgTable("platform_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: updatedAt(),
});
