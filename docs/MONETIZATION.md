# Cite237 — Freemium Hybrid Monetization

Status: **implemented & tested** (87 automated tests, HTTP smoke-tested). Real aggregator adapters still need sandbox verification (§7).

> **Updated 3 Dec 2026 (DECISIONS 023):** the main offer is the **7-day Contacts subscription, 1 500 FCFA, for everyone**; **publishing costs 1 000 FCFA per listing** (no free listings); Cite237 **never holds rent money**. Everything below still applies to the other products, which are kept.

| Stream | Who pays | Model |
|---|---|---|
| **Contacts subscription** | Everyone (tenants, landlords, agents) | **1 500 FCFA for 7 days**, unlimited contacts |
| **Publishing** | Landlords & agents | **1 000 FCFA per listing, once** (plans cover their quota) |
| Featured boosts | Landlords & agents | One-off: 7 / 14 / 30 days, pinned on top of neighbourhood results and the homepage carousel |
| Contact unlocks | House hunters | Single credits (1 or 5) **or** time-bound Hunter Pass (7 / 30 days, unlimited within a daily cap) |
| Subscriptions | Landlords (Landlord Plus), agents (Pro Agent) | Monthly / quarterly: more or unlimited listings, analytics, Verified Agent badge, priority support |

Free forever: browsing all listings, photos, prices, neighbourhoods. (The earlier "2 free live listings" rule was replaced by paid publishing.)

---

## 1. Database schema (PostgreSQL · `src/server/db/schema.ts` · migration `drizzle/0000_monetization.sql`)

```
users ─┬─< properties ─< listings ─┬─< listing_media        (OCR-moderated photos)
       │                           ├─< listing_boosts >─┐    (featured periods)
       │                           ├─< contact_unlocks  │    (user × listing, unique)
       │                           └─< listing_events   │    (views, unlocks, WhatsApp clicks → analytics)
       ├─< payment_transactions >──┼── products          (catalogue + prices)
       │        │  (1 payment → at most 1 entitlement, enforced by UNIQUE payment_transaction_id)
       │        ├──── listing_boosts
       │        ├──── contact_passes
       │        ├──── contact_credits
       │        └──── user_subscriptions
       ├─< contact_violations                            (anti-bypass log, redacted)
       └─< sessions
webhook_events (provider, dedupe_key UNIQUE) · audit_log · platform_settings (tunable limits)
```

**Roles:** `tenant`, `landlord`, `agent`, `verifier`, `admin`. *Verified agent* is deliberately **not** a role: it is computed as `agent` + KYC `approved` + an active plan with `verifiedBadge`. When the subscription lapses, the badge disappears automatically, so nothing has to be cleaned up.

### Key tables

| Table | Purpose | Integrity rules |
|---|---|---|
| `products` | Every sellable item: code, kind (`listing_boost` · `contact_single` · `contact_pass` · `subscription`), audience, `price_xaf`, `regular_price_xaf` (struck-through launch price), `duration_days`, `credit_quantity`, `features` JSON | `price_xaf ≥ 100` (aggregator minimum). Prices are edited here, not in code |
| `payment_transactions` | One row per payment attempt. `status`: **pending → successful \| failed \| expired** | `reference` (our UUID, sent as external reference) unique · `(user_id, idempotency_key)` unique · `(provider, provider_reference)` unique · `amount_xaf` is a **price snapshot** · terminal states never change |
| `webhook_events` | Raw log of every callback | `(provider, dedupe_key)` unique → duplicate deliveries are no-ops. Unauthentic events stored under a random key so they can't "use up" a real event id |
| `listing_boosts` | Featured periods | `payment_transaction_id` unique · `ends_at > starts_at` · stacking: a new boost starts when the previous one ends |
| `contact_passes` | Hunter Pass periods | Same stacking rule |
| `contact_credits` | Single-contact credits | `0 ≤ remaining ≤ quantity`; decremented with `FOR UPDATE SKIP LOCKED` |
| `contact_unlocks` | Which user can see which listing's contact (forever) | `(user_id, listing_id)` unique → re-opening a listing is free; concurrent taps consume one credit |
| `user_subscriptions` | One row per paid period | Renewals/upgrades stack after the current period for the same audience |
| `contact_violations` | Anti-bypass findings | Excerpt is redacted (digits → •); the real number is never stored |
| `platform_settings` | Tunables: `freeListingLimit` (2), `maxUnlocksPerDay` (40), `reconcileWindowHours` (24), `bypassStrikesBeforeReview` (3) | Change without deploying |

---

## 2. API & webhook logic (Next.js route handlers on Node.js · `src/app/api/**`, services in `src/server/services/**`)

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /api/products` | public | Price list |
| `POST /api/payments` + `Idempotency-Key` header | user | Start a Mobile Money payment `{productCode, phone, listingId?}` → `201 {reference, status:"pending"}` |
| `GET /api/payments/{reference}` | owner | Poll while the user approves on their phone (re-checks the provider at most every 5 s) |
| `POST\|GET /api/webhooks/payments/{campay\|notchpay\|fapshi}` | signature | Aggregator callbacks |
| `GET /api/cron/reconcile-payments` | `Bearer CRON_SECRET` | Run every minute: settles payments whose webhook was lost; expires >24 h pending |
| `GET /api/listings` | public | Search: **featured first** (daily rotation among boosted), never any contact field |
| `GET /api/listings/{id}` | optional | Full details; `contact` is `{locked:true, maskedPhone}` unless entitled |
| `POST /api/listings/{id}/unlock` | user | Uses existing unlock → active pass → oldest credit → else `402 {options:[…]}` |
| `GET /api/listings/{id}/whatsapp` | user + unlock | Logs the click, `302` to `wa.me` with a "via Cite237" message |
| `POST /api/dev/mock-payments/{reference}` | dev only | Simulate approve/reject on the phone (404 in production) |

### Payment flow

```
App                     Cite237 API                          Aggregator (CamPay/Notch/Fapshi)
 │ POST /api/payments ───▶ validate product, ownership, role
 │  Idempotency-Key        INSERT payment (pending, price snapshot)  ── ON CONFLICT → return same payment
 │                         collect(reference, amount, phone) ───────▶ USSD prompt on user's phone
 │ ◀── 201 pending ───────
 │ GET /payments/{ref} (poll)                                        user enters PIN
 │                         ◀──────────── webhook (signal only) ──────
 │                         1. verify signature (HMAC / JWT / URL token) → else 401
 │                         2. INSERT webhook_events ON CONFLICT DO NOTHING → duplicate? 200
 │                         3. getStatus(providerRef) with OUR credentials ──▶ true status
 │                         4. BEGIN; SELECT payment FOR UPDATE
 │                            amount & currency & reference must match snapshot, else failed
 │                            pending → successful; grant boost/pass/credits/plan in SAME tx
 │                            COMMIT
 │ ◀── status successful, fulfilled:true
Cron every minute: same step 3–4 for pending payments (lost webhooks)
```

**Why it's safe:** the webhook body is never trusted to grant anything; only the provider's status API (called with our credentials) can. Terminal statuses never change, and every entitlement row has a unique `payment_transaction_id`. So replayed, reordered, forged or concurrent webhooks cannot double-grant. Each of these cases has a test.

### Contact-field gating
`getListingForViewer()` only reads `contact_phone`/`contact_whatsapp` into the response when `resolveContactAccess()` allows it (owner, admin, or an existing unlock). The number is **not** in the HTML or JSON otherwise; it isn't hidden with CSS. Responses are `Cache-Control: private, no-store`, so a CDN can't serve one user's unlocked page to another.

---

## 3. Anti-bypass safeguards

**Text (implemented, `src/server/domain/contact-guard.ts`).** This runs on create and edit of titles and descriptions, and on OCR text from photos.
- It catches Cameroonian numbers in every common disguise: spaces, dots, dashes and underscores between digits, `+237` and `00237`, full-width digits, keycap emoji (6️⃣7️⃣7️⃣…), letter O for 0 and l for 1, and numbers spelled out in French or English ("six sept sept…").
- It blocks WhatsApp, Telegram, Facebook and Instagram links, and e-mail addresses, including "(at)/(dot)" spellings.
- It **flags for review** without blocking: "WhatsApp" or "appelez" keywords, @handles, and unknown long digit runs.
- Rent figures like "150 000 FCFA", "25.000 x 6 (5+1)" and "150 000 000" pass. A test suite covers each of these cases.

**Account rules (implemented)**
1. A listing's contact number **must be the publisher's own OTP-verified number**. Nobody can route tenants to an unverified line.
2. Each blocked attempt records a redacted violation and a **strike**. At 3 strikes, new listings go to `pending_review` instead of going live.
3. Photos stay hidden until OCR moderation marks them `clean`. A photo showing a number is `rejected` and earns a strike.
4. Hunter Passes have a daily cap (40 unlocks/day by default), so a pass can't be used to scrape every number.
5. WhatsApp goes through a tracked redirect with a pre-filled "via Cite237" message. Landlords see that the lead came from the platform, and Pro analytics count it.

**To add with later phases**
- **OCR engine** for photos: tesseract.js in a background worker (free), or Google Cloud Vision (more accurate on stylised text). It calls `moderateMediaText(mediaId, text)`.
- **Watermark** every photo with "Cite237" plus the listing ID, so screenshots reposted elsewhere point back to us.
- **Report button**: "the landlord asked me to pay outside Cite237 / pay a visit fee". Three confirmed reports suspend the listing.
- **Terms of use** clause: contact details only via the Contact button; repeat offenders are suspended without refund.
- **Reasons to stay on the platform**: Verified badges, featured placement and analytics only work while transacting in-app. Cite237 does not handle rent or deposits (DECISIONS 023).

---

## 4. XAF pricing (launch)

Market context: rents in Yaoundé range from about 25,000 XAF/month (rooms) to 250,000–500,000 (upscale apartments). Agents commonly charge **visit fees around 10,000 FCFA per visit**. Aggregators charge **2–3%** on collections (CamPay 2%, Fapshi 3%), and Fapshi has a 100 XAF minimum.

| Product | Launch price | Later price | Logic |
|---|---|---|---|
| 1 contact | **300 XAF** | 500 | Less than a moto ride; impulse buy |
| 5-contact pack | **1,000 XAF** | 2,000 | 200/contact; a typical search contacts 3–8 owners |
| Hunter Pass 7 days | **1,000 XAF** | 1,500 | 10× cheaper than one agent visit fee |
| Hunter Pass 30 days | **2,500 XAF** | 4,000 | For people relocating to Yaoundé or Douala |
| Boost 7 days | **1,000 XAF** | 1,500 | Under 1% of a 120,000 XAF monthly rent |
| Boost 14 days | **1,800 XAF** | 2,500 | |
| Boost 30 days | **3,500 XAF** | 5,000 | |
| Landlord Plus (monthly) | **2,000 XAF** | 3,000 | Up to 10 live listings + analytics |
| Pro Agent (monthly) | **5,000 XAF** | 7,500 | Unlimited listings, Verified badge, analytics, priority support, 7 boost days included* |
| Pro Agent (quarterly) | **13,500 XAF** | 20,000 | 10% off monthly; 21 boost days included* |

*The included boost days are defined in the plan features, but granting them automatically is not built yet (next step).

The "later price" is stored in `regular_price_xaf` and shown struck through, so raising prices after launch reads as "the launch offer ended", not as a price hike. Every price must stay ≥ 100 XAF; a test enforces this.

---

## 5. Build plan (assumed item 5)

| Step | Status |
|---|---|
| Schema, migrations, seed (catalogue + Yaoundé/Douala neighbourhoods) | ✅ done |
| Domain rules (guard, entitlements, status machine) + 54 unit tests | ✅ done |
| Payment service, webhooks, reconciliation, fulfilment + integration tests | ✅ done |
| Contact gating, unlocks, quotas, featured search, analytics + integration tests | ✅ done |
| HTTP API routes + live smoke test | ✅ done |
| OTP login to issue sessions (Phase 2) | next |
| Paywall UI: unlock sheet, checkout "approve on your phone" screen, plans page, boost button (Phases 3–6) | next |
| Grant plan-included boost days; renewal reminders (WhatsApp/SMS) 3 days before expiry | next |
| OCR worker + watermarking (Phase 3) | next |
| Choose aggregator, verify adapter in sandbox, go live (§7) | before launch |
| Admin revenue dashboard: revenue by stream, active boosts/passes/plans, failed payments (Phase 8) | later |

## 6. Running it

```bash
sudo scripts/dev-env.sh        # or docker compose up -d db
pnpm db:migrate && pnpm db:seed
pnpm dev                       # PAYMENT_PROVIDER=mock by default
pnpm test                      # 87 tests (unit + integration on rentals_test)
```

## 7. Go-live checklist for payments
- [ ] Pick one aggregator (CamPay has the lowest published collection fee at 2%; Fapshi is simplest to onboard; Notch Pay if cards are wanted later).
- [ ] Run the adapter against the aggregator's **sandbox**. Field names in `campay.ts` / `notchpay.ts` follow public SDKs and docs, and must be confirmed. Fapshi Direct Pay must be enabled by Fapshi support for live mode.
- [ ] Register the webhook URL `https://<domain>/api/webhooks/payments/<provider>` (Fapshi: append `?token=FAPSHI_WEBHOOK_TOKEN`).
- [ ] Schedule the reconcile cron every minute with `CRON_SECRET`.
- [ ] Have a lawyer or accountant check the tax treatment (VAT on digital services) and the refund policy in the Terms of Use. I'm not a lawyer.
