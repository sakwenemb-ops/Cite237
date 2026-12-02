# Cite237

A verified real estate house listing for Cameroonians in all cities — built with Next.js, TypeScript, PostgreSQL (Drizzle ORM), Tailwind, next-intl, Vitest and Playwright.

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
See `docs/PLAN.md` and `docs/DECISIONS.md` for stack decisions.
