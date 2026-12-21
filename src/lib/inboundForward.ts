import { db } from "./db";
import { isOverBudget } from "./durableRateLimit";
import { withSchema } from "./schemaGuard";

/**
 * Forwards mail received on the shop's domain to the owner's own mailbox.
 *
 * The domain's MX points at Resend, which stores incoming mail and does nothing
 * else with it. Customers are told to "just reply to this e-mail", so replies,
 * complaints and talk requests landed in a dashboard nobody was watching.
 */

/** Marks a message this site forwarded, so it is never forwarded again. */
export const FORWARD_MARKER_HEADER = "X-Svetzamalo-Forwarded";

/**
 * A ceiling on forwards per day. Anyone can mail the domain, and every forward
 * is an outgoing message from the sending quota, so a flood of spam to info@
 * must not be able to spend it. Past the ceiling the mail still sits in Resend.
 */
export const DAILY_FORWARD_LIMIT = 100;

/** Where to forward. Falls back to the admin addresses, which already exist. */
export function forwardTargets(): string[] {
	const raw =
		import.meta.env.INBOUND_FORWARD_TO || import.meta.env.ADMIN_EMAILS || "";
	return raw
		.split(",")
		.map((value: string) => value.trim().toLowerCase())
		.filter((value: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value));
}

function domainOf(address: string): string {
	return address.slice(address.lastIndexOf("@") + 1).toLowerCase();
}

/** The bare address out of `Name <address>`. */
export function addressOf(value: string): string {
	const match = value.match(/<([^>]+)>/);
	return (match ? match[1] : value).trim().toLowerCase();
}

/**
 * Targets on a domain this mail was received for would be delivered straight
 * back here and forwarded again, for ever. They are dropped rather than
 * trusted to be configured sensibly.
 */
export function safeTargets(targets: string[], receivedFor: string[]): string[] {
	const receivingDomains = new Set(receivedFor.map((address) => domainOf(addressOf(address))));
	return targets.filter((target) => !receivingDomains.has(domainOf(target)));
}

export interface InboundEmail {
	id: string;
	from: string;
	to: string[];
	subject: string;
	html: string | null;
	text: string | null;
	headers: Record<string, string>;
	attachments: { filename?: string }[];
}

/**
 * Reads the message from Resend by id. The webhook carries only metadata, and
 * even that is not used: the id is the one thing taken from the request, and
 * everything that ends up in the forward comes from Resend's own answer.
 */
export async function fetchInboundEmail(id: string): Promise<InboundEmail | null> {
	const apiKey = import.meta.env.RESEND_API_KEY || "";
	if (!apiKey) return null;

	const response = await fetch(
		`https://api.resend.com/emails/receiving/${encodeURIComponent(id)}`,
		{
			headers: { Authorization: `Bearer ${apiKey}` },
			signal: AbortSignal.timeout(8000),
		},
	);
	if (!response.ok) {
		console.warn(`[inbound] could not read message ${id}: ${response.status}`);
		return null;
	}

	const data = (await response.json()) as Partial<InboundEmail>;
	if (!data.id || !data.from) return null;
	return {
		id: data.id,
		from: data.from,
		to: Array.isArray(data.to) ? data.to : [],
		subject: data.subject || "(bez předmětu)",
		html: data.html ?? null,
		text: data.text ?? null,
		headers: data.headers ?? {},
		attachments: Array.isArray(data.attachments) ? data.attachments : [],
	};
}

export type ClaimResult = "claimed" | "duplicate" | "over_budget";

/**
 * Claims a message for forwarding, exactly once.
 *
 * Webhooks are retried, and a retry of one that already went out must not send
 * a second copy. The insert is the claim: only the request whose row lands gets
 * to forward.
 */
export async function claimForward(emailId: string): Promise<ClaimResult> {
	const rows = (await withSchema(() => db()`
		INSERT INTO shop_inbound_forwards (email_id) VALUES (${emailId})
		ON CONFLICT (email_id) DO NOTHING
		RETURNING email_id
	`)) as unknown[];
	if (rows.length === 0) return "duplicate";

	if (await isOverBudget("inbound-forward", "*", DAILY_FORWARD_LIMIT, 24 * 60)) {
		return "over_budget";
	}
	return "claimed";
}

/** Lets a retry try again after a forward that did not go out. */
export async function releaseForward(emailId: string): Promise<void> {
	await db()`DELETE FROM shop_inbound_forwards WHERE email_id = ${emailId}`;
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

/** The forwarded message: who wrote, to which address, then the original. */
export function buildForward(email: InboundEmail): {
	subject: string;
	html: string;
	text: string;
	replyTo: string;
} {
	const to = email.to.join(", ");
	const attachments = email.attachments
		.map((attachment) => attachment.filename)
		.filter(Boolean)
		.join(", ");
	const attachmentNote = attachments
		? `Přílohy (zůstaly v Resendu): ${attachments}`
		: "";

	const textBody =
		email.text ||
		(email.html ? email.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "(prázdná zpráva)");

	const header = `Od: ${email.from}\nKomu: ${to}${attachmentNote ? `\n${attachmentNote}` : ""}`;
	const htmlHeader = `<div style="margin:0 0 16px;padding:10px 14px;border-left:3px solid #0f6cbd;background:#f2f7fc;font:13px/1.5 Helvetica,Arial,sans-serif;color:#1b2733;">
<strong>Od:</strong> ${escapeHtml(email.from)}<br><strong>Komu:</strong> ${escapeHtml(to)}${attachmentNote ? `<br>${escapeHtml(attachmentNote)}` : ""}
</div>`;

	return {
		subject: `Fwd: ${email.subject}`,
		html: `${htmlHeader}${email.html || `<pre style="white-space:pre-wrap;font:14px/1.5 Helvetica,Arial,sans-serif;">${escapeHtml(textBody)}</pre>`}`,
		text: `${header}\n\n${textBody}`,
		// Replying from the owner's mailbox goes to the person who wrote.
		replyTo: addressOf(email.from),
	};
}
