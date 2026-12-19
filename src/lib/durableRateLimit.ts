import { db, isDbConfigured } from "./db";
import { withSchema } from "./schemaGuard";

/**
 * Rate limiting that survives a cold start.
 *
 * The in-memory limiter in spamGuard only ever sees requests routed to the
 * same warm serverless instance, and forgets everything when that instance is
 * recycled. Against a sustained bot it counts to a few and starts over, which
 * is how one walked through it for a whole day. This keeps the counter in
 * Postgres, where every instance sees the same number.
 *
 * It stays best-effort on purpose: if the database is unreachable the request
 * is allowed through rather than failing a real visitor, because the caller's
 * own limits still cap what any single request can cost.
 */
function clientKey(request: Request): string {
	const forwarded = request.headers.get("x-forwarded-for") || "";
	return forwarded.split(",")[0]?.trim() || "unknown";
}

export async function isRateLimitedDurable(
	request: Request,
	bucket: string,
	limit: number,
	windowMinutes = 10,
): Promise<boolean> {
	const client = clientKey(request);
	// Unknown means the proxy sent no address. Counting every such request
	// against one shared key would let one bad client lock out the rest.
	if (client === "unknown") return false;
	return isOverBudget(bucket, client, limit, windowMinutes);
}

/**
 * The same counter under a key of the caller's choosing. A per-address limit
 * does nothing against a guess spread over many addresses, so the things worth
 * protecting absolutely (password attempts, mails that cost quota) also count
 * against one shared key.
 */
export async function isOverBudget(
	bucket: string,
	client: string,
	limit: number,
	windowMinutes = 10,
): Promise<boolean> {
	if (!isDbConfigured()) return false;

	try {
		// The upsert both restarts an expired window and increments a live one,
		// so two requests arriving together cannot both see a fresh window.
		// make_interval with an explicit cast, not `$1 || ' minutes'`: a bind
		// parameter next to the concatenation operator leaves Postgres unable to
		// infer its type, and the statement fails at runtime.
		const rows = (await withSchema(() => db()`
			INSERT INTO shop_rate_limit (bucket, client, window_start, hits)
			VALUES (${bucket}, ${client}, now(), 1)
			ON CONFLICT (bucket, client) DO UPDATE
				SET hits = CASE
				      WHEN shop_rate_limit.window_start < now() - make_interval(mins => ${windowMinutes}::int)
				      THEN 1
				      ELSE shop_rate_limit.hits + 1
				    END,
				    window_start = CASE
				      WHEN shop_rate_limit.window_start < now() - make_interval(mins => ${windowMinutes}::int)
				      THEN now()
				      ELSE shop_rate_limit.window_start
				    END
			RETURNING hits
		`)) as unknown as { hits: number }[];

		return (rows[0]?.hits ?? 0) > limit;
	} catch (error) {
		console.warn("[rate-limit] durable check failed, allowing:", error);
		return false;
	}
}

/** Housekeeping for the cron: rows outside any window are dead weight. */
export async function pruneRateLimits(): Promise<number> {
	if (!isDbConfigured()) return 0;
	try {
		const rows = (await db()`
			DELETE FROM shop_rate_limit
			WHERE window_start < now() - interval '1 day'
			RETURNING bucket
		`) as unknown as { bucket: string }[];
		return rows.length;
	} catch {
		return 0;
	}
}
