// Stands in for Astro's security.checkOrigin, which had to be switched off
// because it cannot exempt a webhook route (Comgate's payment notification was
// being answered 403 before any handler ran).
//
// Lives here rather than in middleware.ts so it can be unit tested: importing
// the middleware pulls in astro:middleware, which only resolves inside a build.

// Server-to-server callers legitimately have no Origin header, so these paths
// opt out. Each authenticates its caller by other means -- the Comgate callback
// verifies the shop secret and re-checks the payment against the gateway.
// One-click unsubscribe is a server-to-server POST from the mail provider,
// exactly like the payment webhook: no Origin header, not a CSRF.
// The inbound-mail webhook is the same kind of caller, authenticated by its
// Svix signature.
export const ORIGIN_CHECK_EXEMPT = [
	"/api/comgate/callback",
	"/api/unsubscribe",
	"/api/resend/inbound",
];

/**
 * True when a POST looks like it came from another site. A browser form POST
 * carries an Origin (or at least a Referer) matching the host it was served
 * from; anything else is treated as cross-site.
 */
export function isCrossSitePost(request: Request, url: URL): boolean {
	if (request.method !== "POST") return false;
	if (ORIGIN_CHECK_EXEMPT.some((path) => url.pathname.startsWith(path))) {
		return false;
	}

	// Every content type, JSON included. A cross-site page cannot forge a JSON
	// POST, so for CSRF alone the form types would do, but the public endpoints
	// are also called directly by bots that never load a page. A browser always
	// sends Origin on a POST; a script that posts straight to the API usually
	// sends neither header. It can be faked, so this is a filter, not a proof.
	// Compared against the request's own host rather than a configured URL, so
	// apex and www hostnames both work without extra configuration.
	const source =
		request.headers.get("origin") || request.headers.get("referer");
	if (!source) return true;
	try {
		return new URL(source).host !== url.host;
	} catch {
		return true;
	}
}
