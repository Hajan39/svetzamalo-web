// Neon Postgres over HTTP: works inside Vercel serverless functions without
// connection pooling, which a long-lived pg pool cannot do reliably there.
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

const DATABASE_URL =
	import.meta.env.DATABASE_URL || import.meta.env.POSTGRES_URL || "";

let client: NeonQueryFunction<false, false> | null = null;

export function isDbConfigured(): boolean {
	return Boolean(DATABASE_URL);
}

// Throws rather than returning null: every caller stores money or contact data,
// so failing loudly beats silently dropping a lead or an order.
export function db(): NeonQueryFunction<false, false> {
	if (!DATABASE_URL) {
		throw new Error(
			"DATABASE_URL is not set. Configure the Neon connection string in Vercel.",
		);
	}
	if (!client) {
		client =
			import.meta.env.DEV && DATABASE_URL.startsWith("pglite:")
				? pgliteClient(DATABASE_URL.slice("pglite:".length))
				: neon(DATABASE_URL);
	}
	return client;
}

/**
 * Local development only (DATABASE_URL=pglite:<data dir>): an in-process
 * Postgres (PGlite) instead of Neon, so orders can be tested without any
 * database server. db/schema.sql is applied on start; it is idempotent.
 * Callers only use the tagged-template form, which is all this emulates.
 * The import.meta.env.DEV guard lets the production build drop PGlite.
 */
function pgliteClient(dataDir: string): NeonQueryFunction<false, false> {
	const ready = (async () => {
		const [{ PGlite }, { readFile }] = await Promise.all([
			import("@electric-sql/pglite"),
			import("node:fs/promises"),
		]);
		const pg = await PGlite.create(dataDir);
		await pg.exec(await readFile("db/schema.sql", "utf8"));
		return pg;
	})();
	const query = async (strings: TemplateStringsArray, ...values: unknown[]) => {
		const text = strings.reduce((sql, part, i) => `${sql}$${i}${part}`);
		const result = await (await ready).query(text, values);
		return result.rows;
	};
	return query as unknown as NeonQueryFunction<false, false>;
}

export interface OrderRow {
	id: number;
	email: string;
	full_name: string;
	product_code: string;
	amount_minor: number;
	currency: string;
	variable_symbol: string;
	payment_method: string;
	status: string;
	locale: string;
	comgate_trans_id: string | null;
	download_token: string | null;
	note: string | null;
	created_at: string;
	paid_at: string | null;
	/** digital | physical. Digital orders carry none of the shipping columns. */
	order_kind: string;
	/** How much of amount_minor was postage. */
	shipping_minor: number;
	shipping_method: string | null;
	shipping_point_id: string | null;
	shipping_point_name: string | null;
	address_street: string | null;
	address_city: string | null;
	address_zip: string | null;
	address_country: string;
	phone: string | null;
	shipped_at: string | null;
	tracking_number: string | null;
}

export interface OrderItemRow {
	id: number;
	order_id: number;
	product_slug: string;
	variant_sku: string;
	title: string;
	variant_label: string;
	unit_minor: number;
	quantity: number;
	created_at: string;
}

export interface LeadRow {
	id: number;
	email: string;
	lead_type: string;
	source: string | null;
	locale: string;
	created_at: string;
	sequence_step: number;
	next_send_at: string | null;
	unsubscribed_at: string | null;
	unsubscribe_token: string;
}

export async function logPaymentEvent(
	orderId: number | null,
	provider: string,
	event: string,
	payload: unknown,
): Promise<void> {
	try {
		await db()`
			INSERT INTO shop_payment_events (order_id, provider, event, payload)
			VALUES (${orderId}, ${provider}, ${event}, ${JSON.stringify(payload ?? {})})
		`;
	} catch (error) {
		// The audit trail must never break the payment flow it is recording.
		console.warn("payment_events insert failed:", error);
	}
}

/**
 * Records one ebook download. Never throws: the reader getting the file
 * matters more than the statistic, so a failure here is logged and swallowed.
 */
export async function recordDownload(
	kind: "free" | "paid",
	orderId: number | null = null,
): Promise<void> {
	try {
		await db()`
			INSERT INTO shop_downloads (kind, order_id) VALUES (${kind}, ${orderId})
		`;
	} catch (error) {
		console.warn("shop_downloads insert failed:", error);
	}
}

