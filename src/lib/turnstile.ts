/**
 * Cloudflare Turnstile on the public lead form.
 *
 * The rate limits and send budgets cap what a bot can cost; this is what stops
 * it submitting at all. It switches on once the secret key is set, so a deploy
 * without it keeps the form working instead of rejecting every reader.
 */

// The site key is public by design (it is sent to every browser), so the
// production widget's key lives here and only the secret needs configuring.
// The variable remains as an override for a preview or a second widget.
const DEFAULT_SITE_KEY = "0x4AAAAAAG4IJeHVlTDfhtx5";
const SITE_KEY = (
	import.meta.env.PUBLIC_TURNSTILE_SITE_KEY || DEFAULT_SITE_KEY
).trim();
const SECRET_KEY = (import.meta.env.TURNSTILE_SECRET_KEY || "").trim();
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export function isTurnstileEnabled(): boolean {
	return Boolean(SITE_KEY && SECRET_KEY);
}

/** The public key for the widget, or an empty string while Turnstile is off. */
export function turnstileSiteKey(): string {
	return isTurnstileEnabled() ? SITE_KEY : "";
}

export type TurnstileVerdict = "ok" | "failed" | "unavailable";

/**
 * Asks Cloudflare whether the token is genuine.
 *
 * "unavailable" is kept apart from "failed" on purpose. A token Cloudflare
 * rejects is a bot or a replay and must be refused. Cloudflare not answering
 * is our problem, not the reader's, and the caller lets those through: the
 * rate limits and send budgets behind this still hold, whereas failing closed
 * would turn a Cloudflare outage into a dead sign-up form.
 */
export async function verifyTurnstile(
	token: unknown,
	request: Request,
): Promise<TurnstileVerdict> {
	if (typeof token !== "string" || !token.trim() || token.length > 2048) {
		return "failed";
	}

	const body = new URLSearchParams({ secret: SECRET_KEY, response: token });
	const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0]?.trim();
	if (ip) body.set("remoteip", ip);

	try {
		const response = await fetch(VERIFY_URL, {
			method: "POST",
			body,
			signal: AbortSignal.timeout(5000),
		});
		if (!response.ok) return "unavailable";
		const result = (await response.json()) as { success?: boolean };
		return result.success === true ? "ok" : "failed";
	} catch (error) {
		console.warn("[turnstile] verification unreachable:", error);
		return "unavailable";
	}
}
