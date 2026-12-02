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
