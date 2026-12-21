/**
 * Cloudflare Turnstile on the public lead form.
 *
 * The rate limits and send budgets cap what a bot can cost; this is what stops
 * it submitting at all. It switches on once the secret is set, so a deploy
 * without it keeps the form working instead of rejecting every reader.
 */

// The site key is public by design (it is sent to every browser), so the
// production widget's key lives here and only the secret needs configuring.
// The variable remains as an override for a preview or a second widget.
const DEFAULT_SITE_KEY = "0x4AAAAAAG4IJeHVlTDfhtx5";
const SITE_KEY = (
	import.meta.env.PUBLIC_TURNSTILE_SITE_KEY || DEFAULT_SITE_KEY
).trim();
// TURNSTILE_SECRET is the name Cloudflare's own setup uses; the longer one is
// accepted too so an earlier configuration keeps working.
const SECRET = (
	import.meta.env.TURNSTILE_SECRET ||
	import.meta.env.TURNSTILE_SECRET_KEY ||
	""
).trim();
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** The action the lead form's widget is rendered with, and the only one accepted here. */
export const LEAD_ACTION = "lead";

/** The action for the shop checkout. A lead token must not buy an order. */
export const SHOP_ORDER_ACTION = "shop_order";

/**
 * Hostnames a token may have been issued on. A token solved on someone else's
 * page with this site key must not pass here, so the hostname Cloudflare
 * reports is compared against this list. TURNSTILE_HOSTNAMES overrides it;
 * otherwise it is the site's own host, with and without "www".
 */
function expectedHostnames(): Set<string> {
	const configured = (import.meta.env.TURNSTILE_HOSTNAMES || "")
		.split(",")
		.map((hostname: string) => hostname.trim().toLowerCase())
		.filter(Boolean);
	if (configured.length > 0) return new Set(configured);

	const siteUrl =
		import.meta.env.SITE_URL ||
		import.meta.env.PUBLIC_SITE_URL ||
		"https://svetzamalo.cz";
	try {
		const host = new URL(siteUrl).hostname.toLowerCase();
		const bare = host.replace(/^www\./, "");
		return new Set([bare, `www.${bare}`]);
	} catch {
		return new Set();
	}
}

export function isTurnstileEnabled(): boolean {
	return Boolean(SITE_KEY && SECRET);
}

/** The public key for the widget, or an empty string while Turnstile is off. */
export function turnstileSiteKey(): string {
	return isTurnstileEnabled() ? SITE_KEY : "";
}

export type TurnstileVerdict = "ok" | "failed" | "unavailable";

/**
 * Asks Cloudflare whether the token is genuine, was issued for this action and
 * on this site. A bare `success` is not enough: it only says the token is a
 * real Turnstile token, not that it was solved for this form on this domain.
 *
 * "unavailable" (Cloudflare did not answer) is reported apart from "failed" so
 * the caller can answer with the right status, but both are refused: a check
 * that passes whenever it cannot be made is not a check.
 */
export async function verifyTurnstile(
	token: unknown,
	request: Request,
	expectedAction: string = LEAD_ACTION,
): Promise<TurnstileVerdict> {
	const hostnames = expectedHostnames();
	if (
		typeof token !== "string" ||
		!token.trim() ||
		token.length > 2048 ||
		hostnames.size === 0
	) {
		return "failed";
	}

	const body = new URLSearchParams({ secret: SECRET, response: token });
	const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0]?.trim();
	if (ip) body.set("remoteip", ip);

	let result: { success?: boolean; action?: string; hostname?: string };
	try {
		const response = await fetch(VERIFY_URL, {
			method: "POST",
			headers: { "Content-Type": "application/x-www-form-urlencoded" },
			body,
			signal: AbortSignal.timeout(10_000),
		});
		if (!response.ok) return "unavailable";
		result = await response.json();
	} catch (error) {
		console.warn("[turnstile] verification unreachable:", error);
		return "unavailable";
	}

	if (
		result.success !== true ||
		result.action !== expectedAction ||
		!hostnames.has((result.hostname || "").toLowerCase())
	) {
		return "failed";
	}
	return "ok";
}
