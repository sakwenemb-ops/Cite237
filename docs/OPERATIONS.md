# Running Cite237 in production

A short runbook for whoever runs the servers. Business rules are in `DECISIONS.md`.

## 1. Before the first launch
Run `pnpm launch:check` on the server. It lists what is still missing and never prints secret values. Everything marked ✗ must be fixed.

Things only the owner can do:
- **Company details** for the legal pages: `LEGAL_ENTITY` (name + RCCM number) and `LEGAL_EMAIL`.
- **Lawyer review** of `/conditions` and `/confidentialite` (`src/content/legal.ts`).
- **Data protection** (Law No. 2024/017): declare/get authorisation from the personal data protection authority before opening to the public; get approval if the server or storage is outside Cameroon.
- **Notch Pay** account: test keys first, try every payment, then live keys.
- **WhatsApp (login codes and reminders):** connect the existing WhatsApp Business number through 360dialog, see section 8.
- **SMS provider** as a backup for people without WhatsApp (recommended; `SMS_PROVIDER=none` runs WhatsApp-only).
- **Photo storage** (S3 / Cloudflare R2) and an OCR provider: today photos are saved on the server's disk.

## 2. Settings (environment variables)
Copy `.env.example` to `.env` on the server and fill it in. Never commit `.env`.

| Variable | What it is |
|---|---|
| `DATABASE_URL` | PostgreSQL 16 connection |
| `APP_URL` | `https://<domain>`; turns on HSTS |
| `OTP_SECRET` | ≥ 32 random characters (`openssl rand -base64 48`) |
| `CRON_SECRET` | ≥ 16 random characters, used by the cron jobs below |
| `PAYMENT_PROVIDER=notchpay` + `NOTCHPAY_PUBLIC_KEY`, `NOTCHPAY_PRIVATE_KEY`, `NOTCHPAY_WEBHOOK_HASH` | Mobile Money |
| `WHATSAPP_PROVIDER=360dialog` + `D360_API_KEY` | WhatsApp messages and login codes (or `cloud` + `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` for Meta directly) |
| `SMS_PROVIDER` | SMS backup (`none` = WhatsApp only) |
| `ERROR_ALERT_WEBHOOK_URL` | Slack / Discord / Google Chat webhook for error alerts (optional, recommended) |
| `APP_ENV` | `production` or `staging`, shown in alerts |
| `LEGAL_ENTITY`, `LEGAL_EMAIL` | Shown in the legal pages |

## 3. Deploy
```bash
pnpm install --frozen-lockfile
pnpm db:migrate          # applies new files in /drizzle
pnpm db:seed             # adds new products/neighbourhoods; never overwrites admin prices
pnpm build
pnpm start               # behind HTTPS (Caddy / nginx / a platform)
```
Health check: `GET /api/health` returns 200 when the app and database are up.

Staff accounts: `pnpm staff add 6XXXXXXXX admin "Nom"` (or `verifier`), `pnpm staff list`, `pnpm staff remove 6XXXXXXXX`.

## 4. Scheduled jobs
Both need the header `Authorization: Bearer $CRON_SECRET`.

| Every | Call | Why |
|---|---|---|
| 1 minute | `GET /api/cron/reconcile-payments` | Re-checks pending Mobile Money payments with Notch Pay (in case a webhook is lost) |
| 5 minutes | `GET /api/cron/notifications` | Sends queued WhatsApp/SMS messages, visit reminders, expires old visit requests |
| daily | `pnpm db:backup` | Database backup |

Example crontab:
```
* * * * *   curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/reconcile-payments >/dev/null
*/5 * * * * curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/notifications >/dev/null
30 2 * * *  cd /srv/cite237 && BACKUP_DIR=/var/backups/cite237 pnpm db:backup
```

## 5. Notch Pay webhook
In the Notch Pay Business suite, set the webhook URL to `https://<domain>/api/webhooks/payments/notchpay` and copy the webhook hash to `NOTCHPAY_WEBHOOK_HASH`. A webhook is only a signal: the app always asks Notch Pay for the real status before giving anything.

## 6. Backups and restore
- `pnpm db:backup` writes `cite237-<date>.sql.gz` into `BACKUP_DIR` (default `./backups`) and deletes copies older than `KEEP_DAYS` (default 14).
- **Copy the backup folder off the server** every day (R2, S3, another machine). A backup on the same disk is lost with the disk.
- Photos and ID documents are files, not in the database: back up the storage too (or use R2/S3 with versioning).
- Restore into an empty database: `gunzip -c cite237-<date>.sql.gz | psql "$DATABASE_URL"`. Try a restore once a month.

## 7. When something goes wrong
- **Error alert received:** the message names the place (`where`) and the page. Server logs have one JSON line per error (`"level":"error"`), phone numbers masked.
- **A customer paid but got nothing:** `/admin/paiements`, find their number, press "Revérifier auprès de l'opérateur".
- **Abuse:** `/admin/utilisateurs` → suspend (logs the person out and hides their listings).
- **A person asks for their data to be deleted:** they can do it themselves at `/compte/supprimer`. Staff accounts: `pnpm staff remove` first.

## 8. Connecting the WhatsApp Business number (360dialog, "coexistence")
**Never delete the WhatsApp Business app account or "migrate" the number**: that erases the chat history. Use coexistence:
1. Update the WhatsApp Business app on the phone that holds the number.
2. Create a 360dialog account and start onboarding. When asked, choose **"Connect your existing WhatsApp Business app"** and enter the number. Sign in with the Facebook / Meta Business account of the business.
3. Confirm on the phone (WhatsApp shows a prompt / QR code). Wait until 360dialog shows the number as active.
4. In 360dialog, create an **API key** for the number and put it in `.env` as `D360_API_KEY`, with `WHATSAPP_PROVIDER=360dialog`.
5. Create the 16 templates of `WHATSAPP_TEMPLATES.md` (in 360dialog's template manager or Meta's WhatsApp Manager) and wait for approval. Login codes need `cite237_code` (category Authentication).
6. Test: sign in on the site with your own number; the code should arrive in WhatsApp from the business number.
7. Keep the phone: open the WhatsApp Business app at least every 13 days, or the connection stops.
