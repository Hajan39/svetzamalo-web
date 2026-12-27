# Svět za málo – web

Astro 6 frontend for [svetzamalo.cz](https://svetzamalo.cz): Czech budget-travel guides plus a
small shop that sells one PDF book and gives away a lead-magnet ebook.

## Stack

- **Astro 6** (`output: "server"`) on the Vercel adapter, Tailwind CSS 4
- **Sanity** – articles, destinations (`country`), continents, affiliate links, site config
- **Neon Postgres** – orders, leads, payment events, admin sessions (`db/schema.sql`)
- **Comgate** – card payments; bank transfer with QR (SPAYD) as the fallback
- **Resend** – transactional e-mail (free ebook, bank instructions, paid book link, admin login)
- Vercel Web Analytics + Speed Insights, rendered when `enableAnalytics` is on in site config

## Local setup

```sh
npm install
cp .env.example .env   # fill in at least the Sanity project and DATABASE_URL
npm run dev
```

`.env.example` documents every variable. Without `DATABASE_URL` the site renders but the shop
refuses orders and leads; without `RESEND_API_KEY` orders are stored but no mail goes out and the
download link has to be copied from `/admin`.

Run `db/schema.sql` once in the Neon SQL editor before the first order. Later additions to the schema
do not need a manual step: the first query that meets a missing column or table applies the additive
part itself (`src/lib/schemaGuard.ts`). `db/schema.sql` stays the source of truth, and a test keeps
the two in step.

## Shop flow

- `/book/kompletni-pruvodce` – sales page → `POST /api/orders`
  - `comgate` → redirect to the gateway → `POST /api/comgate/callback` marks the order paid and
    e-mails the download link (`/api/ebook/download?token=…`)
  - `bank_transfer` → `/book/success` with QR + variable symbol → marked paid manually in `/admin`
- `LeadCapture` forms → `POST /api/leads` → free ebook e-mail, then a 4-mail follow-up
  sequence (`src/lib/leadSequence.ts`) sent by the daily Vercel Cron `/api/cron/lead-sequence`
  (needs `CRON_SECRET`); `/api/unsubscribe?token=…` opts an address out
- `/admin` – orders, leads, gateway events, readiness checks. Login by e-mailed one-time link
  (`ADMIN_EMAILS`) or the fallback `ADMIN_PASSWORD`.

The paid PDF must live outside `public/` (`PAID_BOOK_FILE_URL`); `/admin` warns if it is exposed.

## Caching

Public SSR pages send `public, max-age=0, s-maxage=3600, stale-while-revalidate=86400` so the
Vercel CDN serves them. The middleware sends `no-store` for API routes, draft mode, URLs with a
query string, `/ebook/download`, `/book/success` and affiliate redirects. Published Sanity reads
go through Sanity's CDN; draft mode bypasses it.

Astro's built-in origin check is off (`checkOrigin: false`) because it rejected Comgate's
server-to-server webhook; the equivalent check lives in `src/middleware.ts` and exempts that path.

## Checks

```sh
npm run check   # astro check
npm test        # vitest
npm run build
```

The same three run in GitHub Actions as the `verify` job, on every pull request and on every push to
`main`.

## Deploying

Vercel builds every push to `main`, but the build is not put on the production domains until `verify`
has passed on that commit. This is a Deployment Check on the Vercel project (Settings, Build and
Deployment, Deployment Checks) that reads the GitHub check named `verify`. If the job is renamed in
`.github/workflows/ci.yml`, the check has to be updated to match, or production stops receiving
deployments.

A deployment held back by a failing check can be released by hand with Force Promote on its page in
Vercel. That skips the tests, so it is for emergencies.

## Trip preparation data

`/priprava-na-cestu` runs in the browser on two generated files in `src/data/trip/`:

- `visa.json`: visa requirement per passport and destination, from [Passport Index Data](https://github.com/imorte/passport-index-data) (MIT).
- `countries.json`: short verbatim quotes and links from the Czech Ministry of Foreign Affairs country pages, and monthly climate averages from the World Bank Climate Change Knowledge Portal (CC BY 4.0).
  It also carries the currency and official languages of each country (Unicode CLDR) and its time zones (IANA time zone database).

Refresh them every few months, and whenever entry rules change:

```sh
NODE_USE_ENV_PROXY=1 node scripts/trip-data.mjs
npm test
```

Rain is graded against each country's own year, so the dry season of a wet climate is not reported as rainy. `tripPlan.test.ts` holds a table of well known dry and rainy seasons checked against the generated data; extend it when a visitor reports a wrong season.

The script prints how many countries it matched. The page shows the date of each source, so stale data is visible to the visitor. The quotes are picked by keyword, not interpreted; when a pick looks off, adjust the selection rules in the script rather than editing the JSON by hand.
