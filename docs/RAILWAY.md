# Deploy MEUT on Railway (Postgres)

App path: `harvestcems/modern` (this directory). Parent/ops handle `railway login` and the actual deploy; this doc is the checklist.

## Prerequisites

- Railway CLI authenticated
- This folder as the service root (or set Root Directory to `modern` if the repo root is higher)

## One-time setup

```bash
cd harvestcems/modern
railway init          # create / link a project
railway add           # add the Postgres plugin (or Add Plugin → PostgreSQL in dashboard)
```

### Environment variables

In the Railway service **Variables** tab (or `railway variables`):

| Variable | Value |
|----------|--------|
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (Railway reference to the Postgres plugin) |
| `NEXTAUTH_SECRET` | Long random string (`openssl rand -base64 32`) |
| `NEXTAUTH_URL` | Public HTTPS URL, e.g. `https://your-app.up.railway.app` |
| `AUTH_TRUST_HOST` | `true` |

Generate a secret locally:

```bash
openssl rand -base64 32
```

After the first deploy, set `NEXTAUTH_URL` to the Railway-generated domain (or custom domain).

### Build & start (already in `railway.toml`)

- **Build:** `npm ci && npx prisma generate && npm run build`
- **Start:** `sh scripts/boot.sh` (`prisma db push`, then start)
  - `db push` applies the schema, including the additive PM procedure library tables. Existing equipment and work orders are not rewritten.
  - Boot then runs `scripts/seed-pm-procedures.ts`, which only inserts missing starter templates. It does not delete data and does not overwrite procedures staff have edited.
  - `prisma/migrations/20261015120000_pm_procedure_library` is the same additive change. Do not switch this service to `migrate deploy` until a full baseline migration exists; deploy continues to use `db push`.
- **Listen:** `next start -H 0.0.0.0 -p ${PORT:-3000}` (Railway sets `PORT`)

### Deploy

```bash
railway up
# or connect GitHub and enable auto-deploy
```

Optional seed after first deploy (one-shot shell / one-off command):

```bash
railway run npm run db:seed
```

## Local Postgres (optional)

SQLite `prisma/dev.db` is left on disk for reference only; the Prisma schema is **postgresql** only.

```bash
docker compose up -d
cp .env.example .env   # edit NEXTAUTH_* as needed
npx prisma db push
npm run db:seed
npm run dev
```

See also `docs/HOSTING.md`.

## Trial reminder cron

Self-serve trials email the supervisor on day 10 and day 13, and mark an unpaid trial expired. The route is idempotent and does nothing to organizations that are not trials (including `meut-demo` and Creator).

Do not add this to the web service's start command. Schedule it as a separate Railway Cron service, or any external scheduler, once per day:

| Variable | Where |
|----------|--------|
| `CRON_SECRET` | MEUT web service **and** the cron service |
| `EMAIL_FROM` | MEUT web service. Example: `MEUT <noreply@your-domain>` |
| `RESEND_API_KEY` | MEUT web service. Leave unset to no-op email |

Cron start command (replace the host with the existing MEUT URL; do not change DNS):

```bash
curl -fsS -X POST \
  -H "Authorization: Bearer $CRON_SECRET" \
  https://<your-existing-meut-host>/api/cron/trial-reminders
```

Railway cron schedule: `0 14 * * *` (daily at 14:00 UTC). The same call is safe to repeat; each reminder is sent at most once.

## Stripe billing

See `docs/STRIPE.md` for full setup. After `npm run stripe:setup`, add to Railway Variables:

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET` (from a Dashboard webhook on `/api/webhooks/stripe`)
- `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
- `STRIPE_PRICE_STARTER_MONTHLY` / `_ANNUAL`
- `STRIPE_PRICE_PRO_MONTHLY` / `_ANNUAL`
- `STRIPE_PRICE_ENTERPRISE_MONTHLY` / `_ANNUAL`
- `STRIPE_PRICE_SEAT_MONTHLY` / `_ANNUAL`
