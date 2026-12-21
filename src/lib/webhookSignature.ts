/**
 * Verifies a Resend webhook. Resend signs with Svix: an HMAC-SHA256 over
 * "<id>.<timestamp>.<raw body>" keyed with the base64 part of the "whsec_"
 * secret, sent as one or more space-separated "v1,<base64>" values.
 *
 * The inbound endpoint is public and turns a request into an outgoing mail, so
 * an unverified one would be exactly the quota drain the lead form was. The
 * body must be the raw text as received: re-serialising parsed JSON changes
 * the bytes and the signature no longer matches.
 */
const TOLERANCE_SECONDS = 5 * 60;

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
	const binary = atob(value);
	const bytes = new Uint8Array(new ArrayBuffer(binary.length));
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

/** Length-independent comparison, so a near miss reveals nothing by timing. */
function timingSafeEqual(a: string, b: string): boolean {
	let diff = a.length ^ b.length;
	for (let i = 0; i < Math.max(a.length, b.length); i++) {
		diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
	}
	return diff === 0;
}

export async function signWebhook(
	secret: string,
	id: string,
	timestamp: string,
	body: string,
): Promise<string> {
	const key = await crypto.subtle.importKey(
		"raw",
		base64ToBytes(secret.replace(/^whsec_/, "")),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const signature = await crypto.subtle.sign(
		"HMAC",
		key,
		new TextEncoder().encode(`${id}.${timestamp}.${body}`),
	);
	return bytesToBase64(new Uint8Array(signature));
}

export async function isValidWebhook(
	secret: string,
	headers: Headers,
	body: string,
	now: number = Date.now(),
): Promise<boolean> {
	const id = headers.get("svix-id");
	const timestamp = headers.get("svix-timestamp");
	const signatures = headers.get("svix-signature");
	if (!secret || !id || !timestamp || !signatures) return false;

	// A captured request must not be replayable for ever.
	const sentAt = Number(timestamp);
	if (!Number.isFinite(sentAt)) return false;
	if (Math.abs(now / 1000 - sentAt) > TOLERANCE_SECONDS) return false;

	let expected: string;
	try {
		expected = await signWebhook(secret, id, timestamp, body);
	} catch {
		// A secret that is not valid base64 can sign nothing.
		return false;
	}

	return signatures
		.split(" ")
		.map((entry) => entry.split(","))
		.some(([version, value]) => version === "v1" && timingSafeEqual(value ?? "", expected));
}
