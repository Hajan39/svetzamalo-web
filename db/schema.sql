-- Svet za malo: application database (Neon Postgres)
--
-- Run this once in the Neon SQL editor. Safe to re-run: everything is
-- IF NOT EXISTS.
--
-- Tables are prefixed shop_ on purpose. An unprefixed "orders" turned out to
-- already exist in this database from an unrelated system, and
-- CREATE TABLE IF NOT EXISTS silently adopted it: the app then read a table
-- with none of its columns, which surfaced as "NaN Kč" rows in /admin. A
-- prefix keeps this schema from ever colliding with anything else living here.
--
-- Amounts are stored in minor units (haléře) as integers so there is no
-- floating-point rounding on money.

CREATE TABLE IF NOT EXISTS shop_leads (
  id            BIGSERIAL PRIMARY KEY,
  email         TEXT        NOT NULL,
  lead_type     TEXT        NOT NULL,
  source        TEXT,
  locale        TEXT        NOT NULL DEFAULT 'cs',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per address per magnet: re-submitting the same form must not create
-- duplicates, but the same person may take the ebook and the newsletter.
CREATE UNIQUE INDEX IF NOT EXISTS shop_leads_email_type_idx
  ON shop_leads (lower(email), lead_type);

-- Follow-up sequence after the free ebook (src/lib/leadSequence.ts, sent by
-- /api/cron/lead-sequence). sequence_step counts mails already sent;
-- next_send_at NULL means nothing more is scheduled.
ALTER TABLE shop_leads ADD COLUMN IF NOT EXISTS sequence_step     INTEGER     NOT NULL DEFAULT 0;
ALTER TABLE shop_leads ADD COLUMN IF NOT EXISTS next_send_at      TIMESTAMPTZ;
ALTER TABLE shop_leads ADD COLUMN IF NOT EXISTS unsubscribed_at   TIMESTAMPTZ;
ALTER TABLE shop_leads ADD COLUMN IF NOT EXISTS unsubscribe_token TEXT        NOT NULL UNIQUE DEFAULT gen_random_uuid()::text;

CREATE INDEX IF NOT EXISTS shop_leads_due_idx
  ON shop_leads (next_send_at) WHERE next_send_at IS NOT NULL AND unsubscribed_at IS NULL;

-- Existing ebook leads join the sequence from tomorrow; the daily batch limit
-- spreads them out.
UPDATE shop_leads SET next_send_at = now() + interval '1 day'
WHERE lead_type = 'ebook' AND sequence_step = 0 AND next_send_at IS NULL AND unsubscribed_at IS NULL;

CREATE TABLE IF NOT EXISTS shop_orders (
  id               BIGSERIAL PRIMARY KEY,
  email            TEXT        NOT NULL,
  full_name        TEXT        NOT NULL,
  product_code     TEXT        NOT NULL,
  amount_minor     INTEGER     NOT NULL,
  currency         TEXT        NOT NULL DEFAULT 'CZK',
  variable_symbol  TEXT        NOT NULL UNIQUE,
  payment_method   TEXT        NOT NULL,                   -- bank_transfer | comgate
  status           TEXT        NOT NULL DEFAULT 'pending', -- pending | paid | cancelled
  locale           TEXT        NOT NULL DEFAULT 'cs',
  comgate_trans_id TEXT,
  download_token   TEXT UNIQUE,                            -- issued when paid
  note             TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at          TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS shop_orders_created_idx ON shop_orders (created_at DESC);
CREATE INDEX IF NOT EXISTS shop_orders_status_idx  ON shop_orders (status);
CREATE INDEX IF NOT EXISTS shop_orders_comgate_idx ON shop_orders (comgate_trans_id);

-- Append-only audit of what the gateway told us. Kept separate from orders so
-- a payment dispute can be reconstructed even after the order row changed.
CREATE TABLE IF NOT EXISTS shop_payment_events (
  id          BIGSERIAL PRIMARY KEY,
  order_id    BIGINT      REFERENCES shop_orders (id) ON DELETE SET NULL,
  provider    TEXT        NOT NULL,
  event       TEXT        NOT NULL,
  payload     JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shop_payment_events_order_idx
  ON shop_payment_events (order_id, created_at DESC);

-- Admin login tokens: one-time e-mail links and the sessions they produce.
-- Only hashes are stored, so a leaked row cannot be replayed as a login.
CREATE TABLE IF NOT EXISTS shop_admin_tokens (
  token_hash  TEXT        PRIMARY KEY,
  email       TEXT        NOT NULL,
  kind        TEXT        NOT NULL,          -- login | session
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shop_admin_tokens_expiry_idx
  ON shop_admin_tokens (expires_at);

-- Ebook downloads. Deliberately holds no IP or user agent: the question is how
-- many downloads happened, and storing more than that would make this personal
-- data for no analytical gain.
CREATE TABLE IF NOT EXISTS shop_downloads (
  id          BIGSERIAL   PRIMARY KEY,
  kind        TEXT        NOT NULL,          -- free | paid
  order_id    BIGINT      REFERENCES shop_orders (id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shop_downloads_created_idx
  ON shop_downloads (kind, created_at DESC);

-- Affiliate clicks per link, so revenue can be attributed to the article that
-- sent the reader. Referer is the page on this site, never the visitor.
CREATE TABLE IF NOT EXISTS shop_affiliate_clicks (
  id          BIGSERIAL   PRIMARY KEY,
  slug        TEXT        NOT NULL,
  locale      TEXT        NOT NULL DEFAULT 'cs',
  referer     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shop_affiliate_clicks_slug_idx
  ON shop_affiliate_clicks (slug, created_at DESC);

-- Abuse guards for the public lead form.
--
-- The form posts to a public endpoint, so a bot can call it directly and never
-- sees the honeypot. Deduplicating the row was not enough: the mail went out on
-- every submission, so one address submitted repeatedly burned the whole
-- Resend quota while leaving a single row behind.
--
-- send_count and last_send_at move that budget onto the row itself, so the
-- decision to send can be made in the same statement that writes the lead.
ALTER TABLE shop_leads ADD COLUMN IF NOT EXISTS send_count  INTEGER     NOT NULL DEFAULT 0;
ALTER TABLE shop_leads ADD COLUMN IF NOT EXISTS last_send_at TIMESTAMPTZ;

-- Existing rows have had their ebook sent once already.
UPDATE shop_leads SET send_count = 1, last_send_at = created_at
WHERE send_count = 0 AND lead_type IN ('ebook', 'sample');

-- Durable rate limiting. The in-memory limiter only ever saw requests that hit
-- the same warm serverless instance and reset on every cold start, which is
-- why a sustained bot walked straight through it.
CREATE TABLE IF NOT EXISTS shop_rate_limit (
  bucket       TEXT        NOT NULL,
  client       TEXT        NOT NULL,
  window_start TIMESTAMPTZ NOT NULL DEFAULT now(),
  hits         INTEGER     NOT NULL DEFAULT 1,
  PRIMARY KEY (bucket, client)
);

CREATE INDEX IF NOT EXISTS shop_rate_limit_window_idx ON shop_rate_limit (window_start);

-- Set when the reader opens the download link from the first mail. The
-- follow-up sequence only goes to confirmed leads: the form takes any address
-- anyone types, so without this a bot (or a typo) signs a stranger up for four
-- marketing mails they never asked for.
ALTER TABLE shop_leads ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;

-- Leads from before this column existed are left unconfirmed on purpose, since
-- they include whatever the bot submitted. To keep the sequence running for
-- the genuine ones, confirm everything older than the incident by hand:
--   UPDATE shop_leads SET confirmed_at = created_at
--   WHERE confirmed_at IS NULL AND created_at < '2026-12-17';

-- Mail received on the domain and forwarded to the owner. One row per message:
-- webhooks are retried, and the insert is what makes sure a retry does not send
-- a second copy.
CREATE TABLE IF NOT EXISTS shop_inbound_forwards (
  email_id   TEXT        PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Set once the forward has actually gone out. A claim without it that is more
-- than a couple of minutes old was abandoned mid-flight and may be retried.
ALTER TABLE shop_inbound_forwards ADD COLUMN IF NOT EXISTS forwarded_at TIMESTAMPTZ;
-- Physical goods (prints, merch, the printed book). The digital shop kept one
-- product per order and delivered a token; a parcel needs an address, several
-- line items and a carrier, so orders carry a kind and the items live in their
-- own table.
--
-- amount_minor on shop_orders stays the grand total the customer pays, items
-- plus shipping. shipping_minor records how much of it was postage, so a
-- refund can tell the two apart.
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS order_kind     TEXT    NOT NULL DEFAULT 'digital'; -- digital | physical
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS shipping_minor INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS shipping_method TEXT;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS shipping_point_id   TEXT;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS shipping_point_name TEXT;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS address_street  TEXT;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS address_city    TEXT;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS address_zip     TEXT;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS address_country TEXT NOT NULL DEFAULT 'CZ';
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS phone           TEXT;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS shipped_at      TIMESTAMPTZ;
ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS tracking_number TEXT;

CREATE INDEX IF NOT EXISTS shop_orders_kind_idx ON shop_orders (order_kind, status, created_at DESC);

-- Title, variant and unit price are copied in rather than referenced: the
-- catalogue lives in Sanity and will be re-priced and re-worded, and an order
-- from last year has to still say what was bought and for how much.
CREATE TABLE IF NOT EXISTS shop_order_items (
  id            BIGSERIAL   PRIMARY KEY,
  order_id      BIGINT      NOT NULL REFERENCES shop_orders (id) ON DELETE CASCADE,
  product_slug  TEXT        NOT NULL,
  variant_sku   TEXT        NOT NULL,
  title         TEXT        NOT NULL,
  variant_label TEXT        NOT NULL,
  unit_minor    INTEGER     NOT NULL,
  quantity      INTEGER     NOT NULL CHECK (quantity > 0),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS shop_order_items_order_idx ON shop_order_items (order_id);
