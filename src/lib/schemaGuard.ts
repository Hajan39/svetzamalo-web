import { db } from "./db";

/**
 * Brings an older database up to what the code needs, from inside the app.
 *
 * The lead guards read columns and a table that db/schema.sql adds. Deploying
 * the code before running that file used to mean a broken sign-up form, and the
 * order of those two steps depended on someone remembering. Now the first query
 * that trips over a missing object applies the missing pieces over the
 * connection the app already has, and is retried.
 *
 * db/schema.sql stays the source of truth; this repeats only its additive tail.
 * A test compares the two results column for column, so they cannot drift
 * apart unnoticed. Every statement is IF NOT EXISTS: running it on a current
 * database, or from two instances at once, changes nothing.
 */
const ADDITIVE_STATEMENTS = [
	`ALTER TABLE shop_leads ADD COLUMN IF NOT EXISTS send_count INTEGER NOT NULL DEFAULT 0`,
	`ALTER TABLE shop_leads ADD COLUMN IF NOT EXISTS last_send_at TIMESTAMPTZ`,
	`ALTER TABLE shop_leads ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ`,
	`CREATE TABLE IF NOT EXISTS shop_rate_limit (
		bucket TEXT NOT NULL,
		client TEXT NOT NULL,
		window_start TIMESTAMPTZ NOT NULL DEFAULT now(),
		hits INTEGER NOT NULL DEFAULT 1,
		PRIMARY KEY (bucket, client)
	)`,
	`CREATE INDEX IF NOT EXISTS shop_rate_limit_window_idx ON shop_rate_limit (window_start)`,
	`CREATE TABLE IF NOT EXISTS shop_downloads (
		id BIGSERIAL PRIMARY KEY,
		kind TEXT NOT NULL,
		order_id BIGINT REFERENCES shop_orders (id) ON DELETE SET NULL,
		created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS shop_downloads_created_idx ON shop_downloads (kind, created_at DESC)`,
	`CREATE TABLE IF NOT EXISTS shop_inbound_forwards (
		email_id TEXT PRIMARY KEY,
		created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`ALTER TABLE shop_inbound_forwards ADD COLUMN IF NOT EXISTS forwarded_at TIMESTAMPTZ`,
	// Physical goods: an order gains a kind, an address and a carrier, and its
	// lines live in their own table.
	`ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS order_kind TEXT NOT NULL DEFAULT 'digital'`,
	`ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS shipping_minor INTEGER NOT NULL DEFAULT 0`,
	`ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS shipping_method TEXT`,
	`ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS shipping_point_id TEXT`,
	`ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS shipping_point_name TEXT`,
	`ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS address_street TEXT`,
	`ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS address_city TEXT`,
	`ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS address_zip TEXT`,
	`ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS address_country TEXT NOT NULL DEFAULT 'CZ'`,
	`ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS phone TEXT`,
	`ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMPTZ`,
	`ALTER TABLE shop_orders ADD COLUMN IF NOT EXISTS tracking_number TEXT`,
	`CREATE INDEX IF NOT EXISTS shop_orders_kind_idx ON shop_orders (order_kind, status, created_at DESC)`,
	`CREATE TABLE IF NOT EXISTS shop_order_items (
		id BIGSERIAL PRIMARY KEY,
		order_id BIGINT NOT NULL REFERENCES shop_orders (id) ON DELETE CASCADE,
		product_slug TEXT NOT NULL,
		variant_sku TEXT NOT NULL,
		title TEXT NOT NULL,
		variant_label TEXT NOT NULL,
		unit_minor INTEGER NOT NULL,
		quantity INTEGER NOT NULL CHECK (quantity > 0),
		created_at TIMESTAMPTZ NOT NULL DEFAULT now()
	)`,
	`CREATE INDEX IF NOT EXISTS shop_order_items_order_idx ON shop_order_items (order_id)`,
];

/** The driver only takes tagged templates; this is a parameterless one. */
function statement(text: string): TemplateStringsArray {
	return Object.assign([text], { raw: [text] }) as unknown as TemplateStringsArray;
}

// 42703 undefined_column, 42P01 undefined_table.
function isMissingSchemaObject(error: unknown): boolean {
	const code = (error as { code?: string })?.code;
	return code === "42703" || code === "42P01";
}

let ensuring: Promise<void> | null = null;

export function ensureSchema(): Promise<void> {
	if (!ensuring) {
		ensuring = (async () => {
			const sql = db();

			// Asked before the column exists, because the backfill below must run
			// exactly once: when the column is first added.
			const had = (await sql`
				SELECT 1 FROM information_schema.columns
				WHERE table_name = 'shop_leads' AND column_name = 'send_count'
			`) as unknown[];

			for (const text of ADDITIVE_STATEMENTS) {
				await sql(statement(text));
			}

			if (had.length === 0) {
				// Leads that predate the counter have had their first mail already.
				await sql`
					UPDATE shop_leads SET send_count = 1, last_send_at = created_at
					WHERE send_count = 0 AND lead_type IN ('ebook', 'sample')
				`;
				console.warn("[schema] database upgraded in place for the lead guards");
			}
		})().catch((error) => {
			// Forgotten on failure so the next request tries again.
			ensuring = null;
			throw error;
		});
	}
	return ensuring;
}

/**
 * Runs `query`; if it fails because the database predates the lead guards,
 * upgrades the database and runs it once more. Any other error, and a second
 * failure, pass straight through.
 */
export async function withSchema<T>(query: () => Promise<T>): Promise<T> {
	try {
		return await query();
	} catch (error) {
		if (!isMissingSchemaObject(error)) throw error;
		await ensureSchema();
		return query();
	}
}

/** For tests: forget that the schema was ensured. */
export function resetSchemaGuard(): void {
	ensuring = null;
}
