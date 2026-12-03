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

## 012 — Own lightweight UI primitives (no shadcn/ui for now)
Button, Card, Badge, Container and inline SVG icons in `src/components/ui`. They are smaller and have no extra dependencies or icon fonts, which suits low-bandwidth users. shadcn components can be added later if complex widgets (dialogs, sheets) need them.

## 013 — Languages: French at "/", English at "/en", browser language detected
next-intl with `localePrefix: "as-needed"` and localised paths (`/tarifs` ↔ `/en/pricing`). A phone set to English is sent to `/en` automatically; the FR/EN switch is always visible and remembered in a cookie.

## 014 — Cache Components: static shell + streamed data
`cacheComponents` is on. Pages render a static shell (header, hero, explanations) instantly. Database sections are async components inside `<Suspense>` that call `connection()` first. Builds don't need a database, and slow connections see content sooner.

## 015 — Visual identity: "Yaoundé street" (amends 002)
- Forest green (`forest-*`) = trust; taxi yellow (`taxi-*`) = featured items and main actions. The taxi-door checker stripe marks featured listings.
- Headings, prices and the logo use **Archivo** (self-hosted via `@fontsource-variable/archivo`, width axis, ~90 KB once and cached), set wide and heavy like hand-painted "À LOUER" signs (`font-sign` utility). Body text stays on system fonts, so text shows instantly and costs nothing.
- Hero: neighbourhood chips with live listing counts instead of a dropdown, since people search by quartier and tap on phones.
- Until photos exist, listing cards show the property type in large signage type.

## 016 — Login by phone number + SMS code (no passwords)
- 6-digit codes, valid 10 minutes, single use, locked after 5 wrong tries; only the newest code works. Codes are stored as HMAC(OTP_SECRET, phone:code).
- Anti-abuse (SMS costs money): Cameroonian mobile numbers only; 60 s resend cooldown; at most 5 SMS per number and 20 per IP per hour; per-number lock so parallel taps send one SMS. The same response is given whether or not an account exists.
- Account created on first successful code; onboarding asks for a name and a role (tenant / landlord / agent). Staff roles can't be self-assigned, and the role can't be changed through onboarding afterwards.
- Sessions: random 32-byte token in an httpOnly, SameSite=Lax cookie (Secure in production), 30 days, stored as SHA-256.
- **Deployment requirement:** run behind a proxy that overwrites `X-Forwarded-For`; otherwise the per-IP limit can be bypassed.
- SMS provider: mock only (`SMS_PROVIDER=mock`). Production refuses the mock unless `ALLOW_MOCK_SMS=true`, which must only be used for tests. A real provider is needed before launch.
- Server Actions can't read `next/root-params`, so forms post their `locale` (validated against the allowed list).

## 017 — Buying flow (Phase 3a)
- Listing page `/logement/[id]` (`/en/listing/[id]`). The contact box has five states: visitor (log in), owner (feature your listing), unlocked (call, WhatsApp, safety tip), has pass/credits (one-tap unlock), and no balance (paywall with the four tenant offers).
- Checkout `/paiement?produit=…&annonce=…&next=…`: the payer's own number is pre-filled and the network is detected. One Idempotency-Key per checkout screen prevents double charges. Then `/paiement/[reference]` polls every 3 s for up to 5 minutes, shows "approve on your phone", and returns to `next` on success. The reconciliation cron covers anything after that.
- A credit isn't spent automatically after buying: the user taps "Voir le numéro (1 contact utilisé)", so it's always clear what was used.
- Test mode: "Simuler la validation" only exists when `PAYMENT_PROVIDER=mock` outside production, or with `ALLOW_MOCK_PAYMENTS=true` (E2E only).
- Login and sign-up end with a **full page load** to the destination: the browser otherwise reuses pages it cached while logged out (found by E2E). Logout uses `revalidatePath("/[locale]", "layout")`.

## 018 — Publishing and photos (Phase 3b)
- `/mes-annonces` dashboard (quota, status, cover, photo count; 30-day stats only with a plan that includes analytics), `/mes-annonces/nouvelle` form, `/mes-annonces/[id]` to manage photos, text, status and boosts.
- **A listing needs at least one approved photo to go live.**
- Photos: phones shrink them to ≤2000 px JPEG before upload (saves mobile data). The server then decodes them (never trusting the file name or type), accepts JPEG/PNG/WebP only, requires at least 400×300, applies the rotation flag, resizes to ≤1600 px, re-encodes as WebP q72 and **removes all metadata including GPS**. Max 12 photos (locked against parallel uploads) and 12 MB per upload.
- Serving: `/api/media/...` is public and cached forever (immutable keys) only when the photo is moderated "clean" and the listing is published. Otherwise only the owner can see it, with no caching.
- Storage: `StorageProvider` (local disk in dev, `.data/uploads`). Production needs an S3-compatible bucket (e.g. Cloudflare R2).
- OCR: `OcrProvider` is currently `none`, so photos aren't scanned for phone numbers yet. **Choosing an OCR provider is a launch item.** The moderation path is implemented and tested with a fake OCR.
- A house hunter can switch to landlord/agent from the publish page (one-way; staff roles untouched).
- Forms re-mount from server-returned values after an error (React resets forms after actions, which would otherwise wipe selects and radios).
- Unpublished/paused listing URLs render "Page introuvable" in a streamed page (status 200 + noindex), not a 404 status.

## 019 — Verification (Phase 4)
- **Free at launch.** The owner of a live listing taps "Demander la vérification". One open request per listing (enforced by a unique index). Verification could become a paid product later; the flow already has a request step to charge at.
- Flow: requested → (admin) assigned → (verifier on site) submitted → (admin) approved or rejected. The owner can cancel until the visit is submitted. Every step is checked in `domain/verification.ts` and written to `audit_log`.
- The visit: the verifier calls the owner (number shown only to staff), goes on site, records the **phone's GPS position** (must be inside Cameroon; accuracy over 100 m is flagged to the admin), takes **2–8 evidence photos** with the camera, and answers a 6-point checklist. Three points are critical (owner identity, photos match, description matches): if any is "no", approval is impossible.
- Approval sets the **"Vérifiée" badge for 90 days**, copies the visit GPS to the property, and sends the owner an SMS. The badge disappears by itself at expiry; the owner can ask again from 14 days before.
- Evidence photos are **private**: only admins and the assigned verifier can open them, never cached. Their GPS metadata is stripped like all photos; the location kept is the one recorded by the visit form.
- Staff pages (`/verifications`, `/admin/verifications`) return "Page introuvable" to anyone without the role. Staff accounts are created from the server with `pnpm staff add 6XXXXXXXX admin|verifier "Nom"` (never through sign-up).
- Not done yet: verifier pay/tracking, automatic reminders before expiry, re-verification on big edits to a listing.

## 020 — Search and admin dashboard (Phase 5)
- **Search page** `/recherche` (`/en/search`). Filters: neighbourhood, type (several), monthly rent min/max (preset steps from 25 000 to 1 000 000 FCFA), minimum bedrooms (1+ to 4+), "Vérifiées uniquement". 24 results per page.
- Filters live in the address (`?quartier=bastos&type=studio,apartment&prix_max=100000&chambres=2&verifiee=1&tri=price_asc&page=2`) so a search can be shared on WhatsApp. Bad or old values are ignored instead of causing an error.
- The filter form is a plain GET form: it works without JavaScript, and folds behind a "Filtres" button on phones (CSS only).
- **Sorting:** "Plus récents" (default) keeps paid boosts on top, as sold. "Prix croissant / décroissant" are strictly by price: a boost doesn't override what the person asked for.
- `GET /api/listings` accepts the same filters and returns `total`.
- **Admin dashboard** `/admin` with tabs:
  - Vue d'ensemble: what's waiting, money collected (today / 7 days), key counts, last actions.
  - Annonces: held listings (approve / refuse with a reason sent by SMS), flagged photos.
  - Vérifications (Phase 4).
  - Utilisateurs: search by number or name; suspend (reason required) / reactivate; reset warnings.
  - Paiements: filter by status, search by payer number or reference; "Revérifier auprès de l'opérateur" for pending ones (asks the provider, never trusts our row).
- **Suspension:** the person is logged out everywhere, can't log in, and their listings disappear from search, listing pages and contact unlocks until reactivated (nothing is deleted). Admins can't suspend themselves or another admin.
- Every admin function re-checks the admin role in the database, and every decision is written to `audit_log`. Two admins deciding the same thing at once: the second gets "Déjà traité".

## 021 — Visits and WhatsApp reminders (Phase 6)
- **Visits are free** (confirms 006). The owner offers times (day, hour, 30–120 min, 1–20 people) between 6:00 and 19:00, from 2 hours to 60 days ahead. House hunters see the next 21 days.
- **Booking needs the owner's number to be unlocked first** (setting `viewingRequiresUnlock`, on by default). Otherwise free booking would replace the paid contact unlock. Can be switched off in `platform_settings` without a code change.
- Flow: requested → owner confirms or declines (reason sent) → confirmed. Either side can cancel before the visit; the owner records "visite faite" / "pas venu" afterwards. Requests not answered 1 hour before the visit are declined automatically and the house hunter is told.
- The exact address (landmark) and the owner's number are only shown to the house hunter once the visit is confirmed.
- Limits: one open booking per person per listing, 5 open bookings per person in total, capacity enforced with a row lock (tested with 5 simultaneous bookings).
- **Messages:** WhatsApp by default; each person can choose SMS on their account page or when booking. If WhatsApp fails (not on WhatsApp, error), the same message goes by SMS straight away.
- **Reminders** 24 h and 2 h before each confirmed visit, to both sides. A reminder is skipped if the visit was confirmed after its moment; if the job ran late, only the nearest one is sent.
- **Outbox:** every message is saved in `notifications` in the same transaction as the action, then sent. Failed sends are retried (after 1, 5 and 30 minutes, 4 tries in total). A unique `dedupe_key` guarantees each message goes out once.
- **Cron:** `GET /api/cron/notifications` every 5 minutes with `Authorization: Bearer $CRON_SECRET` (reminders, expiry, sending and retries).
- **WhatsApp provider:** Meta WhatsApp Cloud API (`WHATSAPP_PROVIDER=cloud`, `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION`, default v26.0). Messages that start a conversation must be approved templates (category Utility, FR and EN). `docs/WHATSAPP_TEMPLATES.md` lists them, generated from the code (`pnpm whatsapp:templates`; a test fails if it is out of date).
- Before launch: create the WhatsApp Business account, get the 7 templates approved, and choose an SMS provider (SMS is still the mock).

## 022 — Notch Pay, and protected payments (Phase 7)
- **Payment aggregator: Notch Pay** (product owner's choice, replaces "to be decided" in 007). It is used for all collections (contact credits, passes, boosts, plans) and for protected payments. CamPay and Fapshi adapters stay in the code but are not used.
  - Collect: `POST /payments` then `PUT /payments/{reference}` with `channel` `cm.mtn` / `cm.orange` and the phone as digits (`2376…`). Status: `GET /payments/{reference}`.
  - Payouts: `POST /transfers` (needs the private key in `X-Grant`), status `GET /transfers/{reference}`.
  - Webhooks: `POST /api/webhooks/payments/notchpay`, header `x-notch-signature` = HMAC-SHA256 of the raw body with the webhook hash. Still only a signal: we always re-read the status.
  - ⚠ Field names follow the public docs; every call must be tried in Notch Pay's test mode before going live.
- **Protected payment** (optional for each deposit or rent payment): the tenant pays amount + **3%** by Mobile Money; Cite237 holds it; it goes to the landlord when the tenant confirms move-in, or **automatically after 7 days** (reminder the day before). A tenant can report a problem before then; the money is frozen and an admin decides: pay the landlord, refund everything (fee included), or split.
- **Rules:** only after a confirmed/completed visit (never pay without visiting); only to landlords who saved a payout number on their account (that is their opt-in); 10 000 to 1 000 000 FCFA per payment (Mobile Money limits); one open payment per tenant per listing. All amounts in settings.
- **Payouts go out as Notch Pay transfers**, also refunds (sent to the number that paid), so every movement is trackable the same way. Transfer fees are paid by Cite237. Failed sends are retried 5 times, then an admin can retry with a new reference.
- **Ledger:** `ledger_entries` is double-entry and append-only (a database trigger refuses changes and deletions). Accounts: Notch Pay balance, held, owed to landlord, owed to tenant, Cite237 fees. Tests check every path ends with nothing held or owed.
- **OFF by default** (`protectedPaymentsEnabled=false`). Holding other people's money may need a licence or a specific agreement under CEMAC/COBAC rules. Turn it on only after (1) a lawyer confirms the set-up and (2) Notch Pay confirms in writing that holding and paying out marketplace funds this way is allowed on the account. Until then the admin page says it is off and listings don't show it.
- Cron: `GET /api/cron/protected-payments` every 5 minutes (pending collections, reminders, automatic release, payouts).

## 023 — Cite237 never holds rent money; 1 500 FCFA contacts subscription; 1 000 FCFA to publish (overrides 006, 022 and the "2 free listings" rule)
Product owner, 3 Dec 2026: "Cite237 does not hold the rent money. Agents, landlords and tenants pay a subscription of 1 500 to get the contacts of the landlords after viewing the properties listed. 1 500 XAF because it's less expensive and brings traffic to get more users." Answers to follow-up questions: 7 days; keep every other product; publishing is 1 000 XAF.
- **No protected payments.** Rent, deposits and advances are paid directly between tenant and landlord, never through Cite237. The Phase 7 protected-payment code, pages, tables and payouts were removed (still in git history at commit 15796e3). Notch Pay stays the aggregator for Cite237's own products.
- **Main offer: "Abonnement Contacts 7 jours", 1 500 FCFA, 7 days, open to everyone** (tenants, landlords, agents; `audience = all`). It works like a pass: unlimited contacts for 7 days (within the daily anti-abuse cap). It is shown first on the pricing page and in every contact paywall.
- **Every other product is kept** (single contacts, packs, Hunter Passes, boosts, Landlord Plus, Pro Agent). ⚠ The 7-day Hunter Pass (1 000 FCFA, tenants) is cheaper than the new subscription for the same 7 days; owner to decide whether to raise, rename or retire it.
- **Publishing: 1 000 FCFA per listing, paid once** (`PUBLISH_LISTING`, `listings.publish_paid_at`). No more free listings (`freeListingLimit` = 0; an admin can raise it). Paying puts a listing with a photo online straight away; a paid listing can be paused and resumed freely and never counts against a quota. Landlord Plus (10) and Pro Agent (unlimited) still cover their quota without the fee. Listings already online on 3 Dec 2026 count as paid.

## 024 — Admin prices & settings screen; agent ID checks (Phase 8)
- **`/admin/reglages`**: admins change each product's price, "was" price (shown crossed out with "Offre de lancement") and on/off switch, and five platform rules (free listings per account, max contacts per day, warnings before manual review, payment re-check window, visit booking needs the contact). Bounds are checked in `domain/settings.ts`; every change is in the activity log with before/after. New prices apply to the next purchases only (each payment keeps its price snapshot).
- **Re-running the seed no longer overwrites prices or on/off** set by admins (it still adds new products and refreshes names, durations and features).
- **Agent ID check (`/compte/identite`, agents only):** ID type (CNI, CNI receipt, passport), photo of the front, back (not for passports) and a selfie holding the ID, last 4 characters of the number (never the full number), optional agency name. Photos are shrunk on the phone, re-encoded on the server with location data removed, stored under `kyc/…`, visible only to the agent and admins, never cached.
- **Review (`/admin/identite`):** approve, or refuse with a reason; the agent is told by WhatsApp (SMS fallback) and can send again after a refusal. One pending submission at a time.
- **"Agent vérifié" badge** = agent + approved ID + active Pro Agent plan (unchanged rule, DECISIONS 012), now reachable without manual database edits.
- Two new WhatsApp templates (`kyc_approved`, `kyc_rejected`): 15 in total in `docs/WHATSAPP_TEMPLATES.md`.

## 025 — Launch hardening (Phase 9)
- **Security headers on every page:** a Content-Security-Policy that only allows Cite237's own files (`default-src 'self'`, no framing, `object-src 'none'`), plus `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Cross-Origin-Opener-Policy: same-origin`. HSTS and `upgrade-insecure-requests` are added only when `APP_URL` is https. The policy has no per-request nonces because nonces would turn off partial prerendering (Next docs); `script-src` therefore keeps `'unsafe-inline'`. Revisit if a third-party script is ever added.
- **Payment-prompt limits:** someone could make Cite237 send Mobile Money prompts to any number. Now at most 5 new prompts per account per 10 minutes and 6 per phone number per hour (`PROMPT_LIMITS`); retries of the same purchase don't count. Error `rate_limited`.
- **Error reporting:** every server error is logged as one JSON line with phone numbers masked, and, if `ERROR_ALERT_WEBHOOK_URL` is set (Slack, Discord or Google Chat), posted there, with the same error sent at most once per 10 minutes. No paid monitoring service is needed to start.
- **Legal pages:** `/conditions` (en `/terms`) and `/confidentialite` (en `/privacy`), linked from the footer and the login page ("By continuing, you accept…, 18+ only"). They state that Cite237 never takes rent, the refund rule for Mobile Money purchases, what personal data is kept and for how long, and the rights under **Cameroon Law No. 2024/017 of 23 Dec 2024 on personal data protection**. The company name and contact e-mail come from `LEGAL_ENTITY` / `LEGAL_EMAIL`. ⚠ These are drafts: a Cameroonian lawyer must review them before launch. ⚠ The law requires a declaration/authorisation from the personal data protection authority before processing, and approval for storing data outside Cameroon (e.g. a European or US host): to be done by the owner before launch.
- **Account deletion (right to erasure):** `/compte/supprimer`, confirmed by typing SUPPRIMER/DELETE. The account is anonymised, not deleted, so payment records stay consistent: name and phone removed (phone becomes `deleted:<id>`, so the number can sign up again), listings archived with text, contacts and photos erased, agent ID documents deleted, sessions ended, open visits cancelled with the other person told. Payment records are kept for accounting with the payer number masked (`+237•••••••56`). Staff accounts must be removed by an admin (`pnpm staff remove`).
- **Operations:** `pnpm db:backup` (compressed dump, 14 days kept; restore tested), `pnpm launch:check` (lists what is still missing for launch, never prints secrets), runbook in `docs/OPERATIONS.md`.
- **Speed:** on slow 3G with a slow phone, every main page shows its content in about 2–2.5 s, about 300 KB including 160 KB of JavaScript. The wide Archivo font (89 KB) is kept for the street-sign headings; it shows a fallback while loading and is cached afterwards.

## 026 — Login codes on WhatsApp first; the owner's number through 360dialog (coexistence)
Product owner, 3 Dec 2026: prefers WhatsApp to SMS, already has a WhatsApp Business (app) number, and chose to keep it and connect it through a partner.
- **Login codes go to WhatsApp first**, as Meta's *Authentication* template `cite237_code` (Meta writes the text; "Copy code" button; code also sent in the button as Meta requires; 10-minute expiry). Cost in Cameroon ("Rest of Africa"): about $0.0046 per delivered code (~3 FCFA), against ~190 FCFA per international SMS.
- **SMS is the backup:** used automatically when WhatsApp refuses the message on the spot, and offered on the code screen ("Pas reçu sur WhatsApp ? Recevoir le code par SMS") once the 60-second wait is over. WhatsApp usually accepts messages to numbers without WhatsApp and reports the failure later, so the button is the main backup. Same limits as before (5 codes per number per hour, 20 per network, 5 tries, 10 minutes); an SMS resend invalidates the WhatsApp code.
- `SMS_PROVIDER=none` runs WhatsApp-only (button hidden). Launching that way locks out people without WhatsApp on their number, so an SMS provider is still recommended.
- **WhatsApp provider: 360dialog** (`WHATSAPP_PROVIDER=360dialog`, `D360_API_KEY`). Meta requires a partner to use a number that is already on the WhatsApp Business app without deleting it ("coexistence"). The owner keeps chatting from the app on the phone (free); automatic messages go through 360dialog at Meta's prices plus 360dialog's fee. The phone must open the app at least every 13 days. The Meta-direct adapter (`cloud`) stays available.
- Visit reminders and ID-check messages use the same number. 16 templates to submit (15 Utility + `cite237_code`).

## 027 — Cameroon quick wins: move-in total, everyday life, WhatsApp sharing, favourites
Product owner, 3 Dec 2026: "yes start" (first group of the proposed improvements).
- **Move-in conditions on every listing:** advance (0–24 months), deposit (0–12 months), agency commission (0–3 months, agents only; forced to 0 for landlords). Advance and deposit are **required** for new and edited listings. The listing page shows **"Total à l'entrée"** with the breakdown (0 months of advance still counts the first month), and reminds that this money goes to the owner or agent, never to Cite237, and only after visiting. Listings created before this change show "Conditions d'entrée non précisées" until the owner edits them.
- **Everyday life (optional):** water (Camwater running water / borehole / tank or well), electricity (own prepaid meter / own meter / shared), access (paved / dirt road usable all year / hard in rainy season), generator, fence with gate, guard, minutes on foot to the taxi road. Shown as a "Au quotidien" block on the listing page.
- **Search filters:** maximum advance (1, 3, 6 months), reliable water (running or borehole), own electricity meter, paved road. URL keys `avance_max`, `eau`, `compteur`, `bitume`, so filtered searches can be shared on WhatsApp too. Listings that haven't said their advance are excluded by the advance filter.
- **WhatsApp sharing:** "Partager sur WhatsApp" opens WhatsApp with a ready message (title, price, neighbourhood, link) plus the phone's own share sheet or "Copier le lien". Each published listing has a link preview (Open Graph) with a generated 1200×630 picture `/api/og/listing/[id]`: cover photo, type, title, neighbourhood, rent, "Vérifiée" badge. Public fields only, never contact details; unpublished listings get no preview (404).
- **Favourites:** "Ajouter aux favoris" on the listing page (logged-out visitors log in and come back), "Mes favoris" page `/favoris` (en `/favorites`) linked from the account page, up to 200 per person. Rented or removed listings stay in the list marked "Plus disponible" and can be removed. Favourites are deleted with the account. A heart on search cards is left for later: cards are shared by everyone, the heart is per person.
