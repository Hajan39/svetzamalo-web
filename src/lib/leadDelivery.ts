import { db } from "./db";
import { withSchema } from "./schemaGuard";

/**
 * How many times one address may ever be sent the free ebook, and how long it
 * must wait between sends.
 *
 * Not one-and-done: people do lose the mail and ask again, and refusing them
 * silently is its own bug. A handful of sends spread over time serves that
 * case while making the form worthless as a way to burn someone else's
 * sending quota.
 */
export const MAX_SENDS_PER_ADDRESS = 3;
export const RESEND_COOLDOWN_MINUTES = 15;

/**
 * A ceiling on everything the lead form can send in a day.
 *
 * The per-address cap handles the obvious attack. This is the backstop for the
 * one nobody thought of, including a future bug of ours: whatever happens, the
 * form cannot spend more than this before someone notices.
 */
export const DAILY_SEND_LIMIT = Number.parseInt(
	import.meta.env.LEAD_DAILY_SEND_LIMIT || "200",
	10,
);

export type LeadOutcome =
	| { stored: true; send: true; firstTime: boolean; token: string }
	| { stored: true; send: false; reason: "address_quota" | "daily_quota" };

/**
 * Records the lead and decides whether a mail is owed, in one statement.
 *
 * Doing both at once is the point. Reading the row, deciding, then updating it
 * leaves a window where concurrent submissions each read "not sent yet" and
 * each send, which is exactly the burst a bot produces. The conflict target
 * matches the unique index on (lower(email), lead_type).
 */
interface LeadInput {
	email: string;
	leadType: string;
	source: string | null;
	locale: string;
	wantsMail: boolean;
}

export function recordLeadAndClaimSend(input: LeadInput): Promise<LeadOutcome> {
	// A database from before the send budget is upgraded on the spot and the
	// write retried, so the form works whichever of code and schema lands first.
	return withSchema(() => claim(input));
}

async function claim(input: LeadInput): Promise<LeadOutcome> {
	const sql = db();

	if (!input.wantsMail) {
		await sql`
			INSERT INTO shop_leads (email, lead_type, source, locale)
			VALUES (${input.email}, ${input.leadType}, ${input.source}, ${input.locale})
			ON CONFLICT (lower(email), lead_type) DO NOTHING
		`;
		return { stored: true, send: false, reason: "address_quota" };
	}

	// Checked before the claim so a day already at its ceiling costs one cheap
	// count rather than a write.
	const [{ sent_today }] = (await sql`
		SELECT count(*)::int AS sent_today
		FROM shop_leads
		WHERE last_send_at > now() - interval '1 day'
	`) as unknown as { sent_today: number }[];

	if (sent_today >= DAILY_SEND_LIMIT) {
		await sql`
			INSERT INTO shop_leads (email, lead_type, source, locale)
			VALUES (${input.email}, ${input.leadType}, ${input.source}, ${input.locale})
			ON CONFLICT (lower(email), lead_type) DO NOTHING
		`;
		return { stored: true, send: false, reason: "daily_quota" };
	}

	// DO UPDATE ... WHERE is what makes this safe: when the existing row is out
	// of budget the update matches nothing, RETURNING is empty, and no mail is
	// owed. A new row always wins and starts at one send.
	const rows = (await sql`
		INSERT INTO shop_leads (email, lead_type, source, locale, next_send_at, send_count, last_send_at)
		VALUES (
			${input.email}, ${input.leadType}, ${input.source}, ${input.locale},
			CASE WHEN ${input.leadType} IN ('ebook', 'sample') THEN now() + interval '2 days' END,
			1, now()
		)
		ON CONFLICT (lower(email), lead_type) DO UPDATE
			SET send_count = shop_leads.send_count + 1,
			    last_send_at = now()
			WHERE shop_leads.send_count < ${MAX_SENDS_PER_ADDRESS}
			  AND (
			    shop_leads.last_send_at IS NULL
			    OR shop_leads.last_send_at < now() - make_interval(mins => ${RESEND_COOLDOWN_MINUTES}::int)
			  )
		RETURNING send_count, unsubscribe_token
	`) as unknown as { send_count: number; unsubscribe_token: string }[];

	if (rows.length === 0) {
		return { stored: true, send: false, reason: "address_quota" };
	}

	return {
		stored: true,
		send: true,
		firstTime: rows[0].send_count === 1,
		// Goes into the download link, so opening it can confirm this lead.
		token: rows[0].unsubscribe_token,
	};
}

/**
 * Gives back a send that was claimed but never went out.
 *
 * The claim is taken before the mail is attempted, so without this a provider
 * outage would tell the reader "done", deliver nothing, lock the address for
 * the cooldown and permanently use up one of its few sends.
 */
export async function releaseSend(email: string, leadType: string): Promise<void> {
	await db()`
		UPDATE shop_leads
		SET send_count = GREATEST(send_count - 1, 0), last_send_at = NULL
		WHERE lower(email) = lower(${email}) AND lead_type = ${leadType}
	`;
}
