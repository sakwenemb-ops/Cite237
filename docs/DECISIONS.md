# Architecture decisions

## 001 — Drizzle ORM instead of Prisma
Prisma's migration engine downloads a native binary from binaries.prisma.sh, which is blocked in the build workspace. Drizzle ORM + drizzle-kit are pure TypeScript, install from npm, generate plain SQL migrations (committed in `/drizzle`), and are lighter at runtime. Same PostgreSQL database.

## 002 — System fonts instead of Google Fonts
fonts.googleapis.com is unreachable from the build workspace, and system fonts load instantly with zero data cost — a better fit for low-bandwidth users in Cameroon.

## 003 — Playwright uses local Chrome
Playwright's browser download is blocked in the workspace; tests use the installed Chrome via `CHROME_PATH`. On your own machine, `pnpm exec playwright install chromium` works normally.

## 004 — Local Postgres without Docker in the workspace
Docker can't pull images in the workspace, so `scripts/dev-env.sh` runs PostgreSQL 16 directly. `docker-compose.yml` is provided for your own machine.

## 005 — Launch city: Yaoundé
Chosen by the product owner. Seed data, map defaults and first verifier coverage focus on Yaoundé neighbourhoods; other cities are enabled later via `cities.is_active`.

## 006 — Business defaults (all editable in `platform_settings`, no code change needed)
Not yet confirmed by the product owner; reasonable defaults chosen:
- Protected payment fee: **3% paid by the tenant** (landlord receives full amount).
- Viewings: **free** (viewing fee = 0 XAF) — contrasts with agents' visit fees.
- Auto-release to landlord: **7 days** after payment if no move-in confirmation and no dispute.
- Verification validity: **90 days**.

## 007 — Payment aggregator decided before Phase 7
Phases 1–6 use the mock payment provider. A licensed aggregator supporting MTN MoMo + Orange Money collections, delayed payouts and refunds will be chosen (and legally checked) before Phase 7.

## 008 — Freemium hybrid monetization (supersedes 006's fee model)
Requested by the product owner: keep prices low at launch, with each user type paying through a cheap subscription-style product: Hunter Pass (tenants), Landlord Plus (landlords), Pro Agent (agents), plus one-off boosts and single contact credits. Free: browsing and 2 live listings. Details and prices: `docs/MONETIZATION.md`. Protected payments (Phase 7) remain an optional, separate feature.

## 009 — Payment webhooks are signals, never sources of truth
Every webhook triggers a status re-read from the aggregator with our credentials; amount, currency and reference must match the stored price snapshot before anything is granted. Entitlement rows carry a UNIQUE payment id, and terminal payment statuses never change.

## 010 — "Verified agent" is computed, not a role
Badge = agent role + approved KYC + active plan with `verifiedBadge`. Expires automatically with the subscription.

## 011 — Listing contact number must be the publisher's own verified number
Prevents routing tenants to unverified third-party lines and makes OTP verification the anchor of trust.
