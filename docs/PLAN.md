# Cite237 — Phase 0 Plan

Status: **Draft for approval** · Stack: Next.js 16 (App Router) · TypeScript strict · PostgreSQL 16 + Drizzle · Tailwind + shadcn/ui · next-intl (FR default, EN) · Vitest · Playwright

---

## 1. Architecture at a glance

```
Phone browser (PWA, FR/EN)
        │
        ▼
Next.js 16 app
  ├─ proxy.ts ............ locale detection + optimistic auth redirects only (no DB, no real authorization)
  ├─ app/[locale]/... ..... pages (Server Components by default, small client islands)
  ├─ Server Actions ...... all mutations (forms) → validate (Zod) → authorize (DAL) → domain service
  ├─ app/api/... ......... only for things that can't be Server Actions: payment webhooks, cron jobs, health, media upload URLs
  └─ src/server/
       ├─ dal/ ........... Data Access Layer: getCurrentUser(), requireRole() — the ONLY place sessions are trusted
       ├─ domain/ ........ pure business logic: state machines, fee calculation, policies (fully unit-tested, no I/O)
       ├─ services/ ...... orchestrates domain + db + providers inside DB transactions
       ├─ db/ ............ Drizzle schema, client, migrations, seed
       └─ providers/ ..... interfaces + mock/real adapters: payments, messaging, storage, OTP
        │
        ▼
PostgreSQL ── ledger (append-only), audit log, everything else
Object storage (R2 / local disk in dev) ── photos, videos, KYC docs (private)
Payment aggregator (MoMo / Orange Money) ── collections, payouts, refunds, webhooks
WhatsApp / SMS provider ── OTP + notifications
```

**Rules:**
- Authorization is enforced in the DAL/services on every request, never only in `proxy.ts` or the UI.
- Business rules live in `domain/` as pure functions so they can be tested exhaustively.
- Every status change goes through a state-machine transition function that writes an audit-log row.
- Every money movement writes ledger entries inside the same DB transaction as the status change.

## 2. Folder structure

```
cite237/
├─ src/
│  ├─ app/
│  │  ├─ [locale]/
│  │  │  ├─ (public)/                 home, search, listing/[slug], about, how-it-works, legal
│  │  │  ├─ (auth)/                   login, verify-otp, onboarding (choose role)
│  │  │  ├─ (tenant)/account/         saved, viewings, payments, disputes, profile
│  │  │  ├─ (landlord)/dashboard/     properties, listings, viewings & availability, payouts, kyc
│  │  │  ├─ (verifier)/tasks/         task list, task/[id] checklist
│  │  │  └─ (admin)/admin/            overview, kyc, verifications, listings, payments, disputes, users, settings
│  │  ├─ api/
│  │  │  ├─ webhooks/payments/[provider]/route.ts
│  │  │  ├─ cron/[job]/route.ts       auto-release, verification-expiry, reminders, reconciliation
│  │  │  ├─ uploads/route.ts          signed upload URLs
│  │  │  └─ health/route.ts
│  │  ├─ manifest.ts                  PWA manifest
│  │  └─ globals.css
│  ├─ proxy.ts
│  ├─ i18n/                           next-intl config, routing, request
│  ├─ messages/                       fr.json, en.json
│  ├─ components/                     ui/ (shadcn), listing/, search/, forms/, layout/
│  ├─ lib/                            money, phone (+237), dates, slug, env (Zod-validated)
│  └─ server/
│     ├─ dal/  domain/  services/  db/  providers/  jobs/
├─ drizzle/                           SQL migrations
├─ tests/  unit/ integration/ e2e/
├─ scripts/                           dev-env.sh, seed
├─ docs/                              PLAN.md, DECISIONS.md (moved here), runbooks
└─ .github/workflows/ci.yml
```

## 3. Data model

All tables: `id uuid pk`, `created_at`, `updated_at` (timestamptz). Money = `integer` XAF. Enums are Postgres enums.

### Identity & access
| Table | Key columns |
|---|---|
| **users** | phone (unique, E.164 +2376…), full_name, email?, role (`tenant`·`landlord`·`agent`·`verifier`·`admin`), locale (`fr`·`en`), kyc_status, status (`active`·`suspended`), last_login_at |
| **otp_codes** | phone, code_hash, purpose, expires_at, attempts, consumed_at |
| **sessions** | user_id, token_hash, expires_at, user_agent, ip_hash |
| **kyc_submissions** | user_id, status, id_front_key, id_back_key, selfie_key, id_number_last4, reviewed_by, reviewed_at, rejection_reason |

### Places & properties
| Table | Key columns |
|---|---|
| **cities** | name_fr, name_en, slug, region, is_active |
| **neighbourhoods** | city_id, name, slug, water_note, power_note, road_note (curated, shared by listings) |
| **properties** | owner_id (landlord), managed_by_agent_id?, owner_approved_at (if agent-managed), type (`room`·`studio`·`apartment`·`house`·`duplex`·`shop`), bedrooms, bathrooms, furnished, neighbourhood_id, landmark_address, lat, lng, amenities (jsonb), water_source, power_notes, road_access |
| **listings** | property_id, slug, title_fr, title_en, description_fr, description_en, rent_monthly, advance_months, deposit_amount, available_from, status, verified_at, verification_expires_at, published_at, views_count |
| **media** | owner_type (`property`·`kyc`·`verification`), owner_id, kind (`photo`·`video`·`document`), storage_key, width, height, bytes, sort_order, geo_lat, geo_lng, taken_at, is_private |

### Verification
| Table | Key columns |
|---|---|
| **verification_tasks** | listing_id, requested_by, assigned_verifier_id, status (`open`·`assigned`·`in_progress`·`submitted`·`approved`·`rejected`), scheduled_for, visited_at, visit_lat, visit_lng, distance_from_pin_m, notes, decided_by, decided_at |
| **verification_checks** | task_id, item_key (e.g. `photos_match`, `owner_present`, `water_working`, `access_road`), passed, note |

### Viewings
| Table | Key columns |
|---|---|
| **availability_slots** | listing_id, starts_at, ends_at, capacity |
| **viewings** | listing_id, tenant_id, slot_id, status, fee_amount, fee_payment_id?, tenant_note, cancelled_reason |

### Money
| Table | Key columns |
|---|---|
| **payments** | type (`viewing_fee`·`protected_deposit`), payer_id, payee_id?, listing_id, amount, platform_fee, provider, provider_ref, phone_used, network (`mtn`·`orange`), status, held_at, release_due_at, released_at, idempotency_key (unique) |
| **ledger_entries** | payment_id, account (`tenant_wallet`·`escrow_held`·`landlord_payable`·`platform_revenue`·`refunds`), direction (`debit`·`credit`), amount, memo — **append-only** (no UPDATE/DELETE grants) |
| **payouts** | payment_id, recipient_id, amount, provider_ref, status (`pending`·`sent`·`failed`) |
| **webhook_events** | provider, provider_event_id (unique), payload, signature_valid, processed_at — guarantees idempotency |
| **disputes** | payment_id, opened_by, reason (`not_as_listed`·`no_keys`·`fake_landlord`·`other`), description, status (`open`·`under_review`·`resolved`), resolution (`release`·`partial_refund`·`full_refund`), refund_amount, resolved_by, resolution_note |

### Platform
| Table | Key columns |
|---|---|
| **saved_listings** | user_id, listing_id |
| **notifications** | user_id, channel (`in_app`·`whatsapp`·`sms`), template_key, params (jsonb), status, sent_at, provider_ref |
| **audit_log** | actor_id, entity_type, entity_id, action, from_status, to_status, reason, metadata (jsonb) |
| **platform_settings** | key, value (jsonb) — fees, viewing fee, auto-release days, verification validity |

**Future-ready (not built in MVP):** `leases`, `rent_schedules`, `reviews`, `featured_slots`, `agent_subscriptions` slot in without changing the tables above.

**Indexes for search:** `listings(status, verification_expires_at)`, `listings(rent_monthly)`, `properties(neighbourhood_id, type, bedrooms)`, GIN on `amenities`, `cities.slug`, `neighbourhoods(city_id, slug)`.

## 4. State machines

Each lives in `src/server/domain/<entity>-machine.ts` as `transition(current, event, actor) → next | error`, with a test for **every allowed and every forbidden** transition.

**Listing**
```
DRAFT ──submit──▶ PENDING_VERIFICATION ──approve──▶ VERIFIED ──publish──▶ PUBLISHED ⇄ PAUSED
  ▲                      │                                                    │
  └────edit──── REJECTED ◀┘reject                              mark_rented ──▶ RENTED ──▶ ARCHIVED
VERIFIED / PUBLISHED / PAUSED ──(90 days)──▶ VERIFICATION_EXPIRED ──resubmit──▶ PENDING_VERIFICATION
```

**KYC:** `NOT_SUBMITTED → PENDING → APPROVED | REJECTED → PENDING`

**Viewing:** `REQUESTED → CONFIRMED → COMPLETED | NO_SHOW | CANCELLED` (fee refunded if the landlord cancels)

**Protected payment**
```
INITIATED → PENDING_PROVIDER → HELD → MOVE_IN_CONFIRMED → RELEASED
                  │             │  └─(N days, no dispute)→ AUTO_RELEASED
                  ▼             └─dispute→ DISPUTED → RELEASED | PARTIALLY_REFUNDED | REFUNDED
               FAILED
```
Ledger postings per step, for example: `HELD` = debit tenant_wallet / credit escrow_held; `RELEASED` = debit escrow_held → credit landlord_payable (rent part) + platform_revenue (fee). Balances must always sum to zero (tested).

## 5. Routes & server actions

**Public pages:** `/` · `/recherche` (search) · `/logement/[slug]` (listing) · `/comment-ca-marche` · `/legal/*`. URLs in French by default, with English equivalents under `/en/...`.

| Area | Server actions |
|---|---|
| Auth | `requestOtp`, `verifyOtp`, `logout`, `completeOnboarding` |
| Tenant | `saveListing`, `bookViewing`, `cancelViewing`, `startProtectedPayment`, `confirmMoveIn`, `openDispute` |
| Landlord / agent | `submitKyc`, `createProperty`, `updateProperty`, `createListing`, `updateListing`, `submitForVerification`, `publishListing`, `pauseListing`, `markRented`, `setAvailability`, `confirmViewing`, `approveAgentListing` |
| Verifier | `startTask`, `submitChecklist`, `uploadVerificationMedia` |
| Admin | `reviewKyc`, `assignVerifier`, `decideVerification`, `moderateListing`, `releasePayment`, `refundPayment`, `resolveDispute`, `suspendUser`, `updateSettings` |

**API routes:** `POST /api/webhooks/payments/[provider]` · `POST /api/uploads` · `GET /api/cron/[job]` (secret-protected) · `GET /api/health`

## 6. Provider interfaces (mock first)

```ts
PaymentProvider  { initiateCollection, checkStatus, verifyWebhook, parseWebhook, payout, refund }
MessagingProvider{ sendWhatsApp, sendSms }          // templated FR/EN
OtpProvider      { send(phone, code) }              // built on MessagingProvider
StorageProvider  { createUploadUrl, getSignedUrl, delete }
```
Mock adapters run the full app locally. The mock payment provider can simulate success, failure, delay and duplicate webhooks for testing.

## 7. Key screens (mobile-first)

1. Home: search bar, city picker, verified listings, "How it works"
2. Search results: filters sheet, list/map toggle, verified badge
3. Listing detail: gallery, video, price breakdown (rent, advance, deposit, fee), neighbourhood notes, trust panel, Book viewing
4. Book viewing: pick slot, pay fee (if any), confirmation
5. Protected payment: amount summary, MoMo/Orange choice, waiting-for-approval screen, success
6. Move-in confirmation and dispute form
7. Login with phone number, then OTP, then choose role
8. Landlord dashboard: properties, listing editor (step-by-step wizard with photo upload), verification status, viewings, payouts, KYC
9. Verifier: today's tasks, checklist with camera capture and GPS
10. Admin: queues (KYC, verification, disputes), payments ledger, settings, metrics

## 8. Testing plan

- **Unit:** state machines (every transition), fee and ledger maths, validators, phone/money formatting, permissions policy.
- **Integration:** services against the real `rentals_test` database (each test in a rolled-back transaction); webhook idempotency; reconciliation.
- **E2E (Playwright, phone viewport):** OTP login · landlord listing → verified → published · tenant search → viewing → protected payment → move-in → payout · dispute → refund · admin KYC review.
- **Gate per phase:** `pnpm check` + relevant E2E + the screenshots/output shown to you.

## 9. Delivery phases

| # | Phase | Main output |
|---|---|---|
| 0 | Plan *(this document)* | Approved plan |
| 1 | Foundation | i18n FR/EN, design system, layout, env validation, full DB schema + seed, CI, health check |
| 2 | Auth & roles | OTP login, sessions, DAL, proxy redirects, onboarding |
| 3 | Properties, listings & KYC | Landlord wizard, media upload + compression, KYC |
| 4 | Verification | Verifier flow, admin assignment, badge, expiry job |
| 5 | Search & listing page | Filters, map, gallery, PWA caching |
| 6 | Viewings & notifications | Booking, reminders, WhatsApp/SMS templates |
| 7 | ~~Protected payments & disputes~~ → replaced (DECISIONS 023) | Notch Pay chosen; Contacts subscription 1 500 FCFA / 7 days; publishing 1 000 FCFA per listing |
| 8 | Admin dashboard | Queues, ledger view, metrics, settings |
| 9 | Hardening & launch | Security, performance, accessibility review, deployment, backups |

## 10. Monetization

Freemium hybrid model (boosts, contact unlock passes, subscriptions) is implemented. See `docs/MONETIZATION.md`.

## 11. Decisions needing your input

Recorded in `docs/DECISIONS.md` (005–007): launch city Yaoundé; 3% tenant fee; free viewings; 7-day auto-release; aggregator chosen before Phase 7.
