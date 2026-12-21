import type { APIRoute } from "astro";
import { z } from "zod";
import { isDbConfigured } from "@/lib/db";
import { isMailConfigured, sendFreeEbookEmail, sendSampleChapterEmail } from "@/lib/mail";
import { isFreeEbookLive } from "@/lib/shopConfig";
import { isHoneypotTripped, isRateLimited } from "@/lib/spamGuard";
import { isRateLimitedDurable } from "@/lib/durableRateLimit";
import { recordLeadAndClaimSend, releaseSend } from "@/lib/leadDelivery";
import { isTurnstileEnabled, verifyTurnstile } from "@/lib/turnstile";

const leadSchema = z.object({
	email: z.email(),
	leadType: z.enum(["ebook", "sample", "newsletter", "book_notify"]).default("ebook"),
	source: z.string().max(80).optional(),
});

async function parseBody(request: Request) {
	const contentType = request.headers.get("content-type") || "";
	if (contentType.includes("application/json")) return request.json();
	const form = await request.formData();
	return Object.fromEntries(form.entries());
}

function wantsJson(request: Request) {
	return (request.headers.get("content-type") || "").includes(
		"application/json",
	);
}

export const POST: APIRoute = async ({ request, redirect }) => {
	let body: unknown;
	try {
		body = await parseBody(request);
	} catch {
		return new Response(JSON.stringify({ error: "invalid_body" }), { status: 400 });
	}

	if (isHoneypotTripped(body)) {
		// Fake success: the bot must not learn it was detected.
		if (wantsJson(request)) return Response.json({ status: "accepted" });
		return redirect("/book/success?lead=ebook", 303);
	}

	// In-memory first because it is free, then the durable one, which is what
	// actually holds across cold starts and instances.
	if (
		isRateLimited(request, "leads") ||
		(await isRateLimitedDurable(request, "leads", 5))
	) {
		return new Response(JSON.stringify({ error: "rate_limited" }), {
			status: 429,
		});
	}

	// After the rate limits, so a flood is turned away before it costs a call
	// to Cloudflare. Refused when the check fails and when it cannot be made.
	if (isTurnstileEnabled()) {
		const fields = body as Record<string, unknown>;
		const verdict = await verifyTurnstile(
			fields?.turnstileToken ?? fields?.["cf-turnstile-response"],
			request,
		);
		if (verdict !== "ok") {
			return new Response(
				JSON.stringify({
					error:
						verdict === "failed"
							? "verification_failed"
							: "verification_unavailable",
				}),
				{ status: verdict === "failed" ? 403 : 503 },
			);
		}
	}

	const result = leadSchema.safeParse(body);
	if (!result.success) {
		return new Response(JSON.stringify({ error: "invalid_lead" }), {
			status: 400,
		});
	}

	const { email, leadType, source } = result.data;
	const wantsEbook = leadType === "ebook";

	if (wantsEbook && !isFreeEbookLive()) {
		return new Response(
			JSON.stringify({ error: "free_ebook_not_configured" }),
			{ status: 503 },
		);
	}

	// Postgres is the record of truth for the mailing list. Without it we would
	// hand out the ebook and lose the address, which is the whole point.
	if (!isDbConfigured()) {
		console.error("[leads] DATABASE_URL is not set — cannot store lead");
		return new Response(JSON.stringify({ error: "storage_unavailable" }), {
			status: 503,
		});
	}

	const wantsMail = wantsEbook || leadType === "sample";

	let outcome;
	try {
		outcome = await recordLeadAndClaimSend({
			email,
			leadType,
			source: source ?? null,
			locale: "cs",
			wantsMail: wantsMail && isMailConfigured(),
		});
	} catch (error) {
		console.error("[leads] insert failed:", error);
		return new Response(JSON.stringify({ error: "lead_persistence_failed" }), {
			status: 502,
		});
	}

	// The mail goes out only when the statement above claimed the right to send
	// it. Before, the row was deduplicated but the mail was not, so the same
	// address submitted repeatedly sent repeatedly.
	if (outcome.send) {
		const sent = wantsEbook
			? await sendFreeEbookEmail(email, outcome.token)
			: await sendSampleChapterEmail(email, outcome.token);
		if (!sent) {
			// The lead is stored, but nothing reached the reader. Saying "done"
			// here would leave them waiting for a mail that is not coming, with
			// their address locked out of asking again.
			await releaseSend(email, leadType).catch((error) =>
				console.error("[leads] could not release a failed send:", error),
			);
			return new Response(JSON.stringify({ error: "mail_failed" }), {
				status: 502,
			});
		}
	} else if (outcome.reason === "daily_quota") {
		console.warn(
			"[leads] daily send limit reached, lead stored without a mail",
		);
	}

	if (wantsJson(request)) return Response.json({ status: "accepted" });

	return redirect(`/book/success?lead=${encodeURIComponent(leadType)}`, 303);
};
