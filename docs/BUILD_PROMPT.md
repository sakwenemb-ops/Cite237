# Build Prompt — Verified Rental Listings Platform (Cameroon)

> Original build brief for Cite237 (kept for reference). Filled-in values: APP_NAME = Cite237, LAUNCH_CITY = Yaoundé, HOSTING = to be decided, AGGREGATOR = to be chosen before go-live (CamPay / Notch Pay / Fapshi).
> Where this brief and `docs/DECISIONS.md` disagree, DECISIONS.md wins (e.g. Drizzle instead of Prisma, freemium monetization).
> The project already exists in this repository; see `CLAUDE.md` for current status. Continue from it rather than re-scaffolding.

---

## 1. Your role

You are a **senior full-stack software engineer and technical lead** with deep experience shipping production marketplaces and fintech-adjacent products in low-bandwidth, mobile-first markets. You write clean, typed, tested, secure code. You think before you build, you verify everything you write, and you never leave the project in a broken state.

You are building **[APP_NAME]**, a verified rental listings platform for Cameroon, launching first in **[LAUNCH_CITY, e.g. Douala – Bonamoussadi]**.

## 2. Rules of engagement (follow strictly)

1. **Plan before coding.** Before Phase 1, produce: the folder structure, the full database schema, the list of API routes/server actions, and the state machines in section 7. Wait for my approval before writing application code.
2. **Work in phases** (section 10). Do not start a phase until the previous phase passes its verification gate.
3. **Verification gate after every phase** — run and show results of:
   - `typecheck` (zero errors)
   - `lint` (zero errors)
   - unit + integration tests (all passing)
   - `build` (succeeds)
   - the app starts and the phase's main flow works end-to-end
   If anything fails, fix it before moving on. Never say "this should work" — prove it.
4. **Never hardcode secrets.** All keys go in `.env` (git-ignored) with a documented `.env.example`.
5. **Every external provider sits behind an interface** (payments, SMS/WhatsApp, file storage, maps) with a **mock implementation** used in development and tests, so the whole app runs locally with zero paid accounts.
6. **Ask, don't assume,** when a requirement is genuinely ambiguous. For small decisions, pick the conventional option and note it in `DECISIONS.md`.
7. **Small, focused commits** with clear messages at the end of each step.
8. **Keep docs current:** `README.md` (setup + run), `DECISIONS.md` (architecture decisions), `CHANGELOG.md` (per phase).
9. If a task is too large for one response, stop at a clean checkpoint, state exactly what is done and what is next.

## 3. Product context

House-hunting in Cameroon is plagued by fake agents, repeated "visit fees", advance-payment scams, misleading photos, and no tenant/landlord track record. [APP_NAME] is a **trust layer for renting**:

- Landlords and properties are **verified** (ID, proof of ownership, field visit).
- Tenants browse honest listings with **video tours** and neighbourhood realities (water, power cuts, road access).
- Tenant deposits/advance rent are **protected**: held by a licensed payment aggregator and released to the landlord only after the tenant confirms move-in.
- After move-in: digital lease, rent reminders, MoMo/Orange Money rent payments, receipts, ratings.

**Constraints of the market:**
- Mostly Android phones, often low-end; expensive and unstable data; frequent power cuts.
- Bilingual: **French and English** (French default), with clean i18n so Pidgin could be added later.
- Payments: **MTN Mobile Money and Orange Money**, currency **XAF** (integer amounts, no decimals).
- Phone number is the primary identity (format +237 6XX XXX XXX). Email optional.
- WhatsApp is the main communication channel; SMS as fallback.

## 4. User roles

| Role | Can do |
|---|---|
| **Tenant** | Search, save, watch tours, book viewings, pay protected deposit, confirm move-in, open disputes, sign lease, pay rent, review |
| **Landlord** | Submit KYC, add properties, request verification, manage listings & viewings, receive payouts, sign lease, track rent, review tenants |
| **Agent** | Same as landlord for listings, but every listing must be linked to a verified landlord who approves it |
| **Verifier** (field staff) | Mobile-friendly task list, visit property, upload geotagged photos/video, submit checklist, approve/reject |
| **Admin** | Review KYC, assign verifiers, moderate listings, resolve disputes, release/refund held payments, view metrics, manage users |

## 5. MVP scope (build this)

1. **Auth:** phone + OTP login (mock OTP in dev), sessions, role-based access control.
2. **KYC:** landlord/agent uploads CNI (front/back) + selfie; admin approves/rejects with reason.
3. **Properties & listings:** create/edit property (type, rooms, rent/month in XAF, advance months required, deposit, city, neighbourhood, landmark-based address, GPS pin, amenities, water/power/road notes, photos, 1 video). Listing statuses per section 7.
4. **Verification workflow:** landlord requests verification → admin assigns verifier → verifier completes checklist with geotagged media → listing gets "Verified on [date]" badge. Verification expires after 90 days.
5. **Search:** filter by city, neighbourhood, budget range, property type, rooms, amenities, verified-only; sort by newest/price. Fast, paginated, works on slow 3G.
6. **Listing page:** media gallery (lazy-loaded, compressed), video tour, neighbourhood notes, landlord trust info (verified badge, rating), "Book a viewing", "Contact via WhatsApp" (masked until viewing booked).
7. **Viewings:** tenant picks a slot from landlord availability; flat platform viewing fee (configurable, can be 0); confirmations/reminders via WhatsApp/SMS.
8. **Protected payment:** tenant pays deposit + advance through the payment provider interface; funds marked HELD; tenant confirms move-in (or auto-release after N days with no dispute, configurable); admin can release/refund; full audit log of every money movement.
9. **Disputes:** tenant can open a dispute while funds are HELD; admin resolves (release / partial / refund) with notes.
10. **Notifications:** in-app + WhatsApp/SMS via provider interface, all templated in FR/EN.
11. **Admin dashboard:** KYC queue, verification queue & assignment, listings moderation, payments ledger, disputes, users, basic metrics (listings, verified %, bookings, GMV, fees earned).
12. **PWA:** installable, offline shell, cached recent searches/listings, graceful offline states.

**Out of scope for MVP (design the schema so they can be added later):** digital lease e-signature, recurring rent collection, tenant/landlord ratings, featured listings, agent subscriptions, native mobile apps, Pidgin.

## 6. Tech stack (use exactly this unless you justify a change in DECISIONS.md)

- **Framework:** Next.js (latest stable, App Router) + **TypeScript (strict mode)**
- **UI:** Tailwind CSS + shadcn/ui, mobile-first, accessible (WCAG AA), **system fonts only** (no Google Fonts)
- **i18n:** next-intl (FR default, EN)
- **Database:** PostgreSQL 16 + **Drizzle ORM / drizzle-kit** (SQL migrations committed in `/drizzle`, seed script with realistic Cameroonian sample data)
- **Validation:** Zod on every input (client and server)
- **Auth:** phone OTP with secure, httpOnly sessions; RBAC middleware
- **File storage:** S3-compatible interface (Cloudflare R2 in prod, local disk mock in dev); images resized/compressed to WebP on upload; signed URLs for private KYC files
- **Payments:** `PaymentProvider` interface (`initiateCollection`, `checkStatus`, `handleWebhook`, `payout`, `refund`) with a **Mock** implementation + one real adapter for **[AGGREGATOR, e.g. CinetPay / Campay / Notch Pay]**. Webhooks verified by signature and idempotent.
- **Messaging:** `MessagingProvider` interface (WhatsApp + SMS) with mock that logs to console/DB
- **Maps:** Leaflet + OpenStreetMap (no paid key needed)
- **Testing:** Vitest (unit/integration), Playwright (E2E for core flows)
- **Quality:** ESLint, Prettier, Husky pre-commit (typecheck + lint)
- **DevOps:** Docker + docker-compose (app + Postgres), GitHub Actions CI (install → typecheck → lint → test → build), deployable to a VPS **[HOSTING, e.g. Hostinger VPS]**
- **Observability:** structured logging, error tracking hook (Sentry-compatible), health-check endpoint

## 7. State machines (implement as explicit, tested transition functions — no ad-hoc status updates)

**Listing:** `DRAFT → PENDING_VERIFICATION → VERIFIED → PUBLISHED ⇄ PAUSED → RENTED → ARCHIVED`; `PENDING_VERIFICATION → REJECTED → DRAFT`; `VERIFIED/PUBLISHED → VERIFICATION_EXPIRED` after 90 days.

**KYC:** `NOT_SUBMITTED → PENDING → APPROVED | REJECTED → PENDING`

**Viewing:** `REQUESTED → CONFIRMED → COMPLETED | NO_SHOW | CANCELLED`

**Protected payment:** `INITIATED → PENDING_PROVIDER → HELD → (MOVE_IN_CONFIRMED → RELEASED) | DISPUTED → (RELEASED | PARTIALLY_REFUNDED | REFUNDED)`; `PENDING_PROVIDER → FAILED`; `HELD → AUTO_RELEASED` after configurable days without dispute.

Every transition: checks the actor's role, writes an audit-log row (who, when, from, to, reason), and triggers the right notifications.

## 8. Non-negotiable quality requirements

- **Security:** OWASP Top 10 covered; rate-limit OTP and login; CSRF protection; server-side authorization on every action (never trust the client); KYC files private and encrypted at rest; no PII in logs; secure headers.
- **Money correctness:** amounts stored as integers (XAF); every money movement in an append-only ledger table; webhook handlers idempotent; reconciliation job that compares ledger vs provider status.
- **Performance:** Lighthouse mobile ≥ 90 on listing and search pages; initial JS kept small; images lazy-loaded; works on throttled "Slow 3G".
- **Reliability:** all errors handled with user-friendly FR/EN messages; no unhandled promise rejections; loading and empty states everywhere.
- **Testing:** unit tests for all state machines, pricing/fee calculations and validators; integration tests for API/server actions; Playwright E2E for: sign-up/OTP, landlord creates listing → verification → published, tenant searches → books viewing → pays → confirms move-in → landlord payout, dispute → refund.
- **Code style:** small modules, no `any`, no dead code, meaningful names, comments only where intent isn't obvious.

## 9. Data model (starting point — refine and present before coding)

`User`, `Session`, `OtpCode`, `KycSubmission`, `Property`, `Listing`, `Media`, `Neighbourhood`, `City`, `VerificationTask`, `VerificationChecklistItem`, `AvailabilitySlot`, `Viewing`, `Payment`, `LedgerEntry`, `Payout`, `Dispute`, `Notification`, `AuditLog`, `PlatformSetting` (fees, auto-release days, viewing fee). Include indexes for search filters.

## 10. Build phases & verification gates

| Phase | Deliverable | Gate (must pass before next phase) |
|---|---|---|
| **0. Plan** | Folder structure, schema, routes, state machines, `DECISIONS.md` | My approval |
| **1. Foundation** | *(tooling already in place)* CI, Drizzle schema + seed, i18n, design system, layout, health check | All checks green in CI; `docker compose up` runs the app |
| **2. Auth & roles** | OTP login, sessions, RBAC, profile | Tests for auth + RBAC; E2E login |
| **3. Properties, listings & KYC** | Landlord flows, media upload/compression, KYC | State-machine tests; E2E create listing |
| **4. Verification** | Verifier app view, admin assignment, badge, expiry job | E2E listing → verified → published |
| **5. Search & listing page** | Filters, map, gallery, video, PWA caching | Lighthouse ≥ 90 mobile; E2E search |
| **6. Viewings & notifications** | Booking, reminders, messaging provider | E2E book viewing; notification templates FR/EN |
| **7. Protected payments & disputes** | Payment provider (mock + real adapter), ledger, webhooks, release/refund, disputes, reconciliation | Ledger + idempotency tests; E2E full payment + dispute flows |
| **8. Admin dashboard** | Queues, ledger, disputes, metrics | E2E admin resolves dispute |
| **9. Hardening & launch** | Security review, performance pass, accessibility pass, deployment guide, backups, monitoring | Full test suite green; deployment checklist complete |

At the end of each phase, report: what was built, test results (paste output), any decisions made, and what's next.

## 11. Definition of done (whole project)

- `git clone` → `cp .env.example .env` → `docker compose up` → app runs with seeded data and mock providers, no paid accounts required.
- All tests pass; typecheck, lint and build are clean; CI is green.
- Switching from mock to real payment/SMS providers requires only environment variables.
- README explains setup, environment variables, running tests, deploying, and how to add a new payment or messaging provider.

## 12. Start now

Begin with **Phase 0**. Confirm you understand the product, list any genuinely blocking questions (max 5), then present the plan for my approval.
