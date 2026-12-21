import type { APIRoute } from "astro";
import { isDbConfigured } from "@/lib/db";
import {
	buildForward,
	claimForward,
	fetchInboundEmail,
	FORWARD_MARKER_HEADER,
	forwardTargets,
	markForwarded,
	releaseForward,
	safeTargets,
} from "@/lib/inboundForward";
import { isMailConfigured, sendForwardedEmail } from "@/lib/mail";
import { isValidWebhook } from "@/lib/webhookSignature";

export const prerender = false;

const WEBHOOK_SECRET = (import.meta.env.RESEND_WEBHOOK_SECRET || "").trim();

function answer(status: number, body: Record<string, unknown>) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
	});
}

/**
 * Resend calls this when mail arrives on the domain; the message is forwarded
 * to the owner's own mailbox.
 *
 * A 2xx tells Resend not to retry, so it is returned for everything that a
 * retry cannot fix (not for us, already handled, nowhere to send). Only a
 * failure that might pass next time answers with an error.
 */
export const POST: APIRoute = async ({ request }) => {
	if (!WEBHOOK_SECRET) return answer(503, { error: "not_configured" });

	// Raw text, not parsed JSON: the signature is over these exact bytes.
	const body = await request.text();
	if (!(await isValidWebhook(WEBHOOK_SECRET, request.headers, body))) {
		return answer(401, { error: "invalid_signature" });
	}

	let event: { type?: string; data?: { email_id?: string; id?: string } };
	try {
		event = JSON.parse(body);
	} catch {
		return answer(400, { error: "invalid_body" });
	}

	if (event.type !== "email.received") return answer(200, { status: "ignored" });

	const emailId = event.data?.email_id || event.data?.id;
	if (!emailId || typeof emailId !== "string") {
		return answer(200, { status: "ignored" });
	}
	if (!isDbConfigured() || !isMailConfigured()) {
		return answer(503, { error: "not_configured" });
	}

	let claim: Awaited<ReturnType<typeof claimForward>>;
	try {
		claim = await claimForward(emailId);
	} catch (error) {
		console.error("[inbound] claim failed:", error);
		return answer(502, { error: "storage_failed" });
	}
	if (claim === "duplicate") return answer(200, { status: "duplicate" });
	if (claim === "over_budget") {
		// An error on purpose: it makes Resend retry later, when the day's
		// budget has room again. A 200 would have told it the mail was handled.
		console.warn(`[inbound] daily forward limit reached, ${emailId} will be retried`);
		return answer(503, { error: "over_budget" });
	}

	try {
		const email = await fetchInboundEmail(emailId);
		if (!email) {
			await releaseForward(emailId);
			return answer(502, { error: "message_unavailable" });
		}

		// Our own forward arriving back on the domain must end here.
		const alreadyForwarded = Object.keys(email.headers).some(
			(name) => name.toLowerCase() === FORWARD_MARKER_HEADER.toLowerCase(),
		);
		const targets = safeTargets(forwardTargets(), email.receivedFor);
		if (alreadyForwarded || targets.length === 0) {
			// Final: there is nothing a retry could do differently.
			await markForwarded(emailId);
			return answer(200, { status: "skipped" });
		}

		const sent = await sendForwardedEmail(targets, buildForward(email));
		if (!sent) {
			await releaseForward(emailId);
			return answer(502, { error: "forward_failed" });
		}
		await markForwarded(emailId);
		return answer(200, { status: "forwarded" });
	} catch (error) {
		console.error("[inbound] forward failed:", error);
		await releaseForward(emailId).catch(() => {});
		return answer(502, { error: "forward_failed" });
	}
};
