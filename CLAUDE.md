# Cite237 — instructions for Claude

Read this first in every session. It is the hand-off from the original build conversation (Dec 2026).

@AGENTS.md

## What this is
Cite237 is a verified house and apartment listing platform for Cameroon, launching in Yaoundé. The product owner (GitHub: sakwenemb-ops) is non-technical-to-intermediate, so explain choices plainly and keep them informed.

| Doc | Read when |
|---|---|
| `docs/PRODUCT.md` | Product, users, market constraints |
| `docs/PLAN.md` | Architecture, data model, state machines, routes, 9-phase plan |
| `docs/MONETIZATION.md` | Boosts, contact unlocks, subscriptions, payments, anti-bypass, XAF pricing |
| `docs/DECISIONS.md` | **Binding** decisions (they override the older brief) |
| `docs/BUILD_PROMPT.md` | Original senior-engineer brief: quality bar and working rules |

## Current status
- ✅ Phase 0: plan approved (launch city Yaoundé).
- ✅ Foundation tooling: Next.js 16, TypeScript strict, Tailwind, Drizzle + PostgreSQL 16, Vitest, Playwright.
- ✅ Monetization backend: schema, payment adapters (mock/CamPay/Notch Pay/Fapshi), idempotent webhooks, reconciliation cron, contact gating, unlocks, quotas, featured search, analytics, anti-bypass guard. 87 tests pass.
- ✅ Phase 1: FR/EN (next-intl, `/` + `/en`), design tokens and UI primitives, header/footer, home page (search by neighbourhood, featured carousel, latest), pricing page from DB, 404, PWA manifest, `/api/health`, demo seed (`pnpm db:seed:demo`), GitHub Actions CI, 13 E2E tests.
- ✅ Redesign: "Yaoundé street" identity (DECISIONS 015).
- ✅ Phase 2: phone + SMS-code login (`/connexion`), onboarding (`/bienvenue`, name + tenant/landlord/agent), account page (`/compte`), header account button, logout. Rules in DECISIONS 016. Dev: codes are in the dev-server log or `GET /api/dev/last-sms?to=6XXXXXXXX`.
- ✅ Phase 3a: listing page with contact paywall, Mobile Money checkout + waiting screen, pricing "Acheter" buttons, owner boost purchase (DECISIONS 017). E2E: 30 tests incl. the full pay-and-unlock journey.
- ✅ Phase 3b: "Mes annonces" dashboard, new-listing form, manage page (photos, text, status, boosts), photo pipeline (client shrink → server decode/resize/WebP/strip GPS), media serving rules, photos on cards + gallery (DECISIONS 018).
- ✅ Phase 4: verification. Owner request → admin assigns (`/admin/verifications`) → verifier visit (`/verifications/[taskId]`: GPS, evidence photos, 6-point checklist) → admin approves → "Vérifiée" badge for 90 days (DECISIONS 019). Staff: `pnpm staff add|remove|list`.
- ✅ Phase 5: search page `/recherche` (filters in the URL, plain GET form, price sorts ignore boosts) and admin dashboard `/admin` (to-do, money, held listings, flagged photos, users with suspend, payments with re-check) (DECISIONS 020).
- ✅ Phase 6: visits. Owner offers times (manage page) → house hunter books on the listing page (needs the contact unlocked) → owner confirms → WhatsApp confirmation + reminders 24 h / 2 h before, SMS fallback, outbox with retries. `/mes-visites`, channel choice on `/compte`. Cron `GET /api/cron/notifications` every 5 min. WhatsApp templates to submit: `docs/WHATSAPP_TEMPLATES.md` (DECISIONS 021).
- ✅ Phase 7 (revised): **Notch Pay** is the aggregator (DECISIONS 022). **Cite237 never holds rent money**: protected payments were built then removed (DECISIONS 023). Business model now: **Contacts subscription 1 500 FCFA / 7 days for everyone** (`CONTACTS_7D`, shown first) + **1 000 FCFA to publish each listing, once** (`PUBLISH_LISTING`, `listings.publish_paid_at`, `freeListingLimit` = 0; plans still cover their quota). All older products kept.
- ✅ Phase 8: `/admin/reglages` (prices, "was" prices, on/off, 5 platform rules; seed no longer overwrites prices) and agent ID checks (`/compte/identite` upload → `/admin/identite` approve/refuse → "Agent vérifié" with Pro Agent) (DECISIONS 024).
- ✅ Phase 9: launch hardening (DECISIONS 025). Security headers (CSP, HSTS on https), payment-prompt limits, error reporting (`ERROR_ALERT_WEBHOOK_URL`, phones masked), legal pages `/conditions` + `/confidentialite` (drafts, `LEGAL_ENTITY`/`LEGAL_EMAIL`), account deletion `/compte/supprimer` (anonymise), `pnpm db:backup` (restore tested), `pnpm launch:check`, runbook `docs/OPERATIONS.md`. Slow-3G LCP ≈ 2–2.5 s.
- ✅ Login codes on WhatsApp first (Authentication template `cite237_code`), SMS as backup button; WhatsApp via **360dialog** on the owner's existing WhatsApp Business number (coexistence) (DECISIONS 026).
- ✅ Cameroon quick wins (DECISIONS 027): move-in total (advance/deposit/commission, required), everyday-life details (water, power meter, road, generator, gate, guard, taxi distance) + search filters, WhatsApp share button + link-preview image `/api/og/listing/[id]`, favourites (`/favoris`). Small-phone check runs as a 360 px Galaxy S8 with a wide font.
- ⏭ **Next:** go-live work with real accounts (see "Before launch"), then the next improvements proposed on 3 Dec: WhatsApp alerts for saved searches, landmark directions + map, rent guide per neighbourhood, student housing, scam reports, reviews after visits, short video tours, data-saver/offline mode, card payments for the diaspora.
- Not yet built: map on search, PWA offline caching.
- Before launch (`pnpm launch:check` lists them): company name/RCCM + e-mail for the legal pages, lawyer review of the legal pages, declaration/authorisation with the personal data protection authority (Law 2024/017; approval if hosting outside Cameroon), Notch Pay account (test mode first) + keys + webhook, 360dialog coexistence onboarding of the owner's WhatsApp Business number + `D360_API_KEY` + 16 approved templates (see docs/OPERATIONS.md §8), SMS provider as backup (recommended), S3/R2 storage, OCR provider, owner decision on the 7-day Hunter Pass (1 000) vs the Contacts subscription (1 500) — now changeable in /admin/reglages.
- Open business items: test every Notch Pay call in its test mode; grant plan-included boost days automatically; OCR worker and photo watermarking; legal review of terms, refunds and VAT.

## Stack and conventions
- **Next.js 16 has breaking changes.** Read `node_modules/next/dist/docs/` before writing Next code. `middleware` is now `proxy.ts`; route handler `params` is a Promise; use `RouteContext<'/path/[id]'>` (generated by `next typegen`).
- **Database:** Drizzle ORM (not Prisma; its binaries were blocked). Schema is in `src/server/db/schema.ts`. To change it, run `pnpm db:generate` then `pnpm db:migrate`, and commit the SQL in `/drizzle`.
- **Layers:** `src/server/domain` holds pure rules (unit-tested) → `services` (DB transactions) → `src/app/api` route handlers or server actions. Authorization goes in `src/server/dal`, never only in `proxy.ts` or the UI.
- **Money:** integer XAF, minimum 100 per payment. Prices live in the `products` table (seeded from `src/server/domain/catalog.ts`).
- **Payments:** a webhook is a *signal only*. Always re-read the status from the provider; never grant anything from a webhook body.
- **Contact data:** never send `contact_phone`/`contact_whatsapp` to a viewer who isn't entitled. Run listing text through `checkForContactDetails`.
- **Look:** "Yaoundé street" identity: forest green + taxi yellow, `font-sign` (Archivo, self-hosted) for headings and prices only, system fonts for body (DECISIONS 015). **Language:** French by default.
- **Local servers:** stop with `pkill -f next-server` (stopping `pnpm start` leaves the server running and Playwright will reuse a stale one).
- Errors: throw `AppError(code, message)`; route handlers use `toErrorResponse()`.
- **Cache Components:** any component reading the session or DB must sit in `<Suspense>` and call `await connection()` first; GET route handlers that must run per request also call `connection()`. Server Actions can't use `next/root-params`/`getLocale()`, so post `locale` from the form. When login state changes, call `revalidatePath("/[locale]", "layout")` (not just `refresh()`): the browser otherwise reuses pages cached as "logged out". Mock providers keep state on `globalThis` (actions and route handlers are bundled separately).

## Commands
```bash
sudo scripts/dev-env.sh          # start local Postgres (cloud workspace) — or: docker compose up -d db
cp .env.example .env              # first time
pnpm db:migrate && pnpm db:seed   # schema + catalogue + Yaoundé/Douala neighbourhoods
pnpm dev                          # http://localhost:3000 (PAYMENT_PROVIDER=mock)
pnpm check                        # typecheck → lint → tests → build  (MUST pass before every commit)
pnpm test:e2e                     # Playwright (CHROME_PATH=/usr/bin/google-chrome if browsers can't download)
```
Dev helpers: `GET /api/dev/last-sms?to=6XXXXXXXX[&channel=whatsapp|sms]` shows the last message the mock sent (login codes go to WhatsApp first); `POST /api/dev/mock-payments/{reference}` with `{"outcome":"successful"}` simulates approving a Mobile Money prompt.

## Working rules
1. Work phase by phase. At the end of each phase, run `pnpm check` and the relevant E2E tests, show the results, then commit and push to `main` on `sakwenemb-ops/Cite237`.
2. Every provider (payments, SMS/WhatsApp, storage, OCR) sits behind an interface with a mock, so the app runs with no paid accounts.
3. Record any new architectural or business decision in `docs/DECISIONS.md`.
4. Never commit `.env` or secrets. The owner enters API keys and passwords themselves.
5. Ask before anything irreversible or costly. For small choices, pick the conventional option and note it.
