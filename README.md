# Verified Rentals (working name)

Verified rental listings platform for Cameroon — Next.js, TypeScript, PostgreSQL (Drizzle ORM), Tailwind, next-intl, Vitest, Playwright.

## Setup
```bash
pnpm install
cp .env.example .env
docker compose up -d db        # or: sudo scripts/dev-env.sh  (no Docker)
pnpm db:migrate
pnpm dev
```

## Checks
`pnpm check` runs typecheck → lint → unit tests → production build. `pnpm test:e2e` runs browser tests.
See `DECISIONS.md` for stack decisions.
