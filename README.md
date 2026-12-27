# Tool Rental App

Subscription app for tool-rental shops in India. See `TOOL-RENTAL-APP-PROMPT.md` for the full spec.
Status: **Phase 2** (Owner panel, plans, payments, shop access rules). Phase 1 = base, login, roles. Rental app screens beyond login and setup come in Phase 3.

## Requirements
- Node 22 or newer (tested on 24)
- pnpm (`npm i -g pnpm`)

## Install
```bash
pnpm install
```
`pnpm-workspace.yaml` sets `nodeLinker: hoisted` because workspace links were not created on Windows.

## Folders
`apps/api` Worker + database · `apps/rental`, `apps/owner` screens (later) · `packages/shared` rules and input checks · `tests/e2e` browser tests (later)

## Run everything locally (three terminals)
```bash
# 1. API  (http://localhost:8787)
cd apps/api && pnpm db:migrate:local && pnpm dev
# 2. Owner panel  (http://localhost:5180)
cd apps/owner && pnpm dev
# 3. Rental app: login and setup page  (http://localhost:5181)
cd apps/rental && pnpm dev
```
The two web apps pass API calls through to port 8787, so login cookies work. Create the owner first (below).
Local flow: Owner panel > New shop > open the setup link (it points to port 5181) > admin sets a password > log in at port 5181.

## Run the API locally
```bash
cd apps/api
cp .dev.vars.example .dev.vars      # then put a long random value in TOTP_ENC_KEY
pnpm db:migrate:local               # create the local database
pnpm dev                            # http://localhost:8787
```

## Create the owner (once)
```bash
cd apps/api
TOTP_ENC_KEY=<same value as .dev.vars> pnpm owner:create -- --mobile 98xxxxxxxx --name "Your Name"
```
It asks for a password (hidden) and prints the authenticator secret once. Add `--remote` for the live database.

## Test
```bash
pnpm test        # shared rules + API tests (runs inside the Workers runtime)
pnpm typecheck
```

## Database changes
Edit `apps/api/src/db/schema.ts`, then `pnpm db:generate`, then `pnpm db:migrate:local`. Remote: `pnpm --filter @tr/api db:migrate:remote`.

## Deploy / APK
Not set up yet. Deploy needs a Cloudflare account and the real D1 id in `wrangler.jsonc` (ask before deploying). APK is Phase 6.

## Secrets
Names only in `.env.example` / `.dev.vars.example`. Live: `wrangler secret put TOTP_ENC_KEY`.
